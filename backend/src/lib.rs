use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::{Mutex, OnceLock};

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct NotificationEvent {
    pub source_app: String,
    pub notification_id: String,
    pub conversation_id: Option<String>,
    pub title: Option<String>,
    pub body: Option<String>,
    pub received_at_ms: i64,
}
#[derive(Debug, Serialize, Deserialize)]
pub struct FollowUp { pub id: String, pub title: String, pub due_at_ms: Option<i64>, pub completed: bool, pub revision: u32 }
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct FollowUpRecord { pub id: String, pub title: String, pub due_at_ms: Option<i64>, pub completed: bool, pub revision: u32 }
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WatchedApp { pub package: String, pub name: String }
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct WatchedChat {
    pub id: String, pub app_package: String, pub conversation_id: Option<String>, pub name: String, pub enabled: bool,
}
#[derive(Debug, Default)]
struct WatchConfig { all_apps: bool, apps: Vec<WatchedApp>, chats: Vec<WatchedChat>, followups: Vec<FollowUpRecord> }
#[derive(Debug, Serialize, Deserialize, Default)]
struct WatchState { all_apps: bool, apps: Vec<WatchedApp>, chats: Vec<WatchedChat>, #[serde(default)] followups: Vec<FollowUpRecord> }
static WATCH_CONFIG: OnceLock<Mutex<WatchConfig>> = OnceLock::new();
fn watch_config() -> &'static Mutex<WatchConfig> { WATCH_CONFIG.get_or_init(|| Mutex::new(WatchConfig::default())) }

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request { version: u32, id: String, command: String, #[serde(default)] args: Value }
fn error(id: Value, code: &str, message: &str) -> String { json!({"version":1,"id":id,"ok":false,"error":{"code":code,"message":message}}).to_string() }
pub fn dispatch(input: &str) -> String {
    if input.len() > 65536 { return error(Value::Null, "invalid_input", "Request exceeds 64 KiB."); }
    let req: Request = match serde_json::from_str(input) { Ok(v) => v, Err(_) => return error(Value::Null, "invalid_input", "Malformed command request.") };
    if req.version != 1 { return error(json!(req.id), "unsupported_version", "Supported protocol version is 1."); }
    if req.id.is_empty() || req.id.len() > 128 { return error(Value::Null, "invalid_input", "Request ID must contain 1 to 128 bytes."); }
    let data = match req.command.as_str() {
        "backend.health" => json!({"engine":"Rust","version":env!("CARGO_PKG_VERSION"),"protocol_version":1}),
        "watch.apps.get" => { let s=watch_config().lock().unwrap(); json!({"all_apps":s.all_apps,"apps":s.apps}) }
        "watch.apps.set" => {
            let apps=match req.args.get("apps").and_then(Value::as_array) { Some(v)=>v.iter().filter_map(|x|serde_json::from_value::<WatchedApp>(x.clone()).ok()).collect(), None=>return error(json!(req.id),"invalid_input","apps must be an array.") };
            let mut s=watch_config().lock().unwrap(); s.all_apps=req.args.get("all_apps").and_then(Value::as_bool).unwrap_or(false); s.apps=apps; json!({"saved":true,"all_apps":s.all_apps,"apps":s.apps})
        }
        "watch.chats.get" => { let s=watch_config().lock().unwrap(); json!({"chats":s.chats}) }
        "watch.chats.set" => {
            let chats=match req.args.get("chats").and_then(Value::as_array) { Some(v)=>v.iter().filter_map(|x|serde_json::from_value::<WatchedChat>(x.clone()).ok()).collect(), None=>return error(json!(req.id),"invalid_input","chats must be an array.") };
            let mut s=watch_config().lock().unwrap(); s.chats=chats; json!({"saved":true,"chats":s.chats})
        }
        "watch.state.snapshot" => {
            let s=watch_config().lock().unwrap();
            json!({"all_apps":s.all_apps,"apps":s.apps,"chats":s.chats,"followups":s.followups})
        }
        "watch.state.restore" => {
            let state:WatchState=match serde_json::from_value(req.args.get("state").cloned().unwrap_or(Value::Null)){Ok(v)=>v,Err(_)=>return error(json!(req.id),"invalid_input","state is invalid.")};
            let mut s=watch_config().lock().unwrap(); s.all_apps=state.all_apps; s.apps=state.apps; s.chats=state.chats; s.followups=state.followups; json!({"restored":true})
        }
        "followups.get" => { let s=watch_config().lock().unwrap(); json!({"items":s.followups.iter().map(|item| { let status=if item.completed{"done"}else if item.due_at_ms.is_none(){"pending"}else if item.due_at_ms.unwrap() <= chrono_now(){"overdue"}else{"scheduled"}; json!({"id":item.id,"title":item.title,"due_at_ms":item.due_at_ms,"completed":item.completed,"revision":item.revision,"status":status}) }).collect::<Vec<_>>()}) }
        "followups.upsert" => {
            let item:FollowUpRecord=match serde_json::from_value(req.args.get("item").cloned().unwrap_or(Value::Null)){Ok(v)=>v,Err(_)=>return error(json!(req.id),"invalid_input","item is invalid.")};
            let mut s=watch_config().lock().unwrap(); if let Some(existing)=s.followups.iter_mut().find(|x|x.id==item.id){*existing=item;}else{s.followups.push(item)}; json!({"saved":true})
        }
        "followups.delete" => { let id=req.args.get("id").and_then(Value::as_str).unwrap_or_default(); let mut s=watch_config().lock().unwrap(); let before=s.followups.len(); s.followups.retain(|x|x.id!=id); json!({"deleted":before!=s.followups.len()}) }
        "followups.clear" => { let ids=req.args.get("ids").and_then(Value::as_array).cloned().unwrap_or_default(); let ids=ids.iter().filter_map(Value::as_str).collect::<Vec<_>>(); let mut s=watch_config().lock().unwrap(); let before=s.followups.len(); s.followups.retain(|x|!ids.contains(&x.id.as_str())); json!({"deleted":before-s.followups.len()}) }
        "watch.notification.match" => {
            let event:NotificationEvent=match serde_json::from_value(req.args.get("event").cloned().unwrap_or(Value::Null)){Ok(v)=>v,Err(_)=>return error(json!(req.id),"invalid_input","event is invalid.")};
            let s=watch_config().lock().unwrap(); let app_allowed=s.all_apps||s.apps.iter().any(|a|a.package==event.source_app);
            let chat=s.chats.iter().find(|c|c.enabled&&c.app_package==event.source_app&&(c.conversation_id.as_deref()==event.conversation_id.as_deref()||c.conversation_id.is_none()&&c.name.eq_ignore_ascii_case(event.title.as_deref().unwrap_or_default())));
            json!({"matched":app_allowed&&chat.is_some(),"app_allowed":app_allowed,"chat_id":chat.map(|c|c.id.clone()),"reason":if !app_allowed{"app_not_watched"}else if chat.is_none(){"chat_not_watched"}else{"matched"}})
        }
        _ => return error(json!(req.id), "unknown_command", "Command is not supported."),
    };
    json!({"version":1,"id":req.id,"ok":true,"data":data}).to_string()
}
fn chrono_now() -> i64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as i64 }
#[cfg(target_os = "android")]
mod android {
    use jni::{JNIEnv, objects::{JObject,JString}, sys::jstring};
    #[no_mangle]
    pub extern "system" fn Java_com_priorityalerts_mobile_RustBackend_dispatchNative(mut env:JNIEnv,_this:JObject,input:JString)->jstring {
        let result=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||match env.get_string(&input){Ok(s)=>super::dispatch(&String::from(s)),Err(_)=>super::error(serde_json::Value::Null,"invalid_input","Expected a UTF-8 command.")})).unwrap_or_else(|_|super::error(serde_json::Value::Null,"internal","Backend could not complete the request."));
        match env.new_string(result){Ok(s)=>s.into_raw(),Err(_)=>{let _=env.throw_new("java/lang/RuntimeException","Could not allocate backend response.");std::ptr::null_mut()}}
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn health_and_errors(){assert!(dispatch(r#"{"version":1,"id":"a","command":"backend.health"}"#).contains("Rust"));assert!(dispatch(r#"{"version":2,"id":"a","command":"backend.health"}"#).contains("unsupported_version"));assert!(dispatch(r#"{"version":1,"id":"a","command":"bad"}"#).contains("unknown_command"));assert!(dispatch("{").contains("invalid_input"));assert!(dispatch(&" ".repeat(65537)).contains("invalid_input"));}
    #[test] fn matches_watched_app_and_chat(){dispatch(r#"{"version":1,"id":"a","command":"watch.apps.set","args":{"apps":[{"package":"com.chat","name":"Chat"}]}}"#);dispatch(r#"{"version":1,"id":"a","command":"watch.chats.set","args":{"chats":[{"id":"c1","app_package":"com.chat","conversation_id":"room-1","name":"Team","enabled":true}]}}"#);let r=dispatch(r#"{"version":1,"id":"a","command":"watch.notification.match","args":{"event":{"source_app":"com.chat","notification_id":"n","conversation_id":"room-1","title":"Other","body":"hi","received_at_ms":1}}}"#);assert!(r.contains("matched"));}
    #[test] fn snapshots_and_restores_watch_state(){let snap=dispatch(r#"{"version":1,"id":"a","command":"watch.state.snapshot"}"#);assert!(snap.contains("apps"));let restored=dispatch(r#"{"version":1,"id":"a","command":"watch.state.restore","args":{"state":{"all_apps":false,"apps":[],"chats":[],"followups":[]}}}"#);assert!(restored.contains("restored"));}
    #[test] fn followups_classify_and_delete(){dispatch(r#"{"version":1,"id":"a","command":"followups.upsert","args":{"item":{"id":"f1","title":"Reply","due_at_ms":null,"completed":false,"revision":1}}}"#);assert!(dispatch(r#"{"version":1,"id":"a","command":"followups.get"}"#).contains("pending"));assert!(dispatch(r#"{"version":1,"id":"a","command":"followups.delete","args":{"id":"f1"}}"#).contains("true"));}
}
