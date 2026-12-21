use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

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
pub struct FollowUpRecord { pub id: String, pub title: String, pub due_at_ms: Option<i64>, pub completed: bool, pub revision: u64 }
const SQLITE_REMINDER_PREFIX: &str = "sqlite-reminder:";
fn followup_status(item: &FollowUpRecord, now: i64) -> &'static str {
    if item.completed { "done" }
    else if item.due_at_ms.is_none() { "pending" }
    else if item.due_at_ms.is_some_and(|due| due <= now) { "overdue" }
    else { "scheduled" }
}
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

#[derive(Default)]
struct Diagnostics {
    requests: u64, errors: u64, max_request_us: u64, last_error_code: Option<String>,
    matches: u64, app_rejections: u64, chat_rejections: u64,
}
static DIAGNOSTICS: OnceLock<Mutex<Diagnostics>> = OnceLock::new();
fn diagnostics() -> &'static Mutex<Diagnostics> { DIAGNOSTICS.get_or_init(|| Mutex::new(Diagnostics::default())) }

fn valid_apps(apps: &[WatchedApp]) -> bool {
    apps.len() <= 256 && apps.iter().all(|app| !app.package.trim().is_empty() && app.package.len() <= 255 && !app.name.trim().is_empty() && app.name.len() <= 160)
        && apps.iter().map(|app| &app.package).collect::<HashSet<_>>().len() == apps.len()
}
fn valid_chats(chats: &[WatchedChat]) -> bool {
    chats.len() <= 256 && chats.iter().all(|chat| !chat.id.trim().is_empty() && chat.id.len() <= 128
        && !chat.app_package.trim().is_empty() && chat.app_package.len() <= 255
        && !chat.name.trim().is_empty() && chat.name.len() <= 160
        && chat.conversation_id.as_ref().is_none_or(|id| !id.trim().is_empty() && id.len() <= 255))
        && chats.iter().map(|chat| &chat.id).collect::<HashSet<_>>().len() == chats.len()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request { version: u32, id: String, command: String, #[serde(default)] args: Value }
fn error(id: Value, code: &str, message: &str) -> String { json!({"version":1,"id":id,"ok":false,"error":{"code":code,"message":message}}).to_string() }
pub fn dispatch(input: &str) -> String {
    let start = Instant::now();
    let result = dispatch_inner(input);
    let response = serde_json::from_str::<Value>(&result).ok();
    let error_code = response.as_ref().and_then(|value| {
        (value.get("ok").and_then(Value::as_bool) == Some(false))
            .then(|| value.get("error")?.get("code")?.as_str().map(str::to_owned)).flatten()
    });
    let match_reason = response.as_ref().and_then(|value| value.get("data")?.get("reason")?.as_str());
    let mut stats = diagnostics().lock().unwrap();
    stats.requests = stats.requests.saturating_add(1);
    stats.max_request_us = stats.max_request_us.max(start.elapsed().as_micros().min(u64::MAX as u128) as u64);
    if let Some(code) = error_code {
        stats.errors = stats.errors.saturating_add(1);
        stats.last_error_code = Some(code);
    }
    match match_reason {
        Some("matched") => stats.matches = stats.matches.saturating_add(1),
        Some("app_not_watched") => stats.app_rejections = stats.app_rejections.saturating_add(1),
        Some("chat_not_watched") => stats.chat_rejections = stats.chat_rejections.saturating_add(1),
        _ => {}
    }
    result
}
fn dispatch_inner(input: &str) -> String {
    if input.len() > 1_048_576 { return error(Value::Null, "invalid_input", "Request exceeds 1 MiB."); }
    let req: Request = match serde_json::from_str(input) { Ok(v) => v, Err(_) => return error(Value::Null, "invalid_input", "Malformed command request.") };
    if input.len() > 65536 && req.command != "followups.sync_sqlite" && req.command != "watch.state.restore" { return error(json!(req.id), "invalid_input", "Request exceeds 64 KiB."); }
    if req.version != 1 { return error(json!(req.id), "unsupported_version", "Supported protocol version is 1."); }
    if req.id.is_empty() || req.id.len() > 128 { return error(Value::Null, "invalid_input", "Request ID must contain 1 to 128 bytes."); }
    let data = match req.command.as_str() {
        "backend.health" => json!({"engine":"Rust","version":env!("CARGO_PKG_VERSION"),"protocol_version":1}),
        "backend.diagnostics" => {
            let state = watch_config().lock().unwrap();
            let stats = diagnostics().lock().unwrap();
            json!({"requests_total":stats.requests,"errors_total":stats.errors,"max_request_us":stats.max_request_us,
                "last_error_code":stats.last_error_code,"watched_apps":state.apps.len(),"watched_chats":state.chats.len(),
                "followups":state.followups.len(),"matches":stats.matches,"app_rejections":stats.app_rejections,
                "chat_rejections":stats.chat_rejections})
        }
        "watch.apps.get" => { let s=watch_config().lock().unwrap(); json!({"all_apps":s.all_apps,"apps":s.apps}) }
        "watch.apps.set" => {
            let apps:Vec<WatchedApp>=match serde_json::from_value(req.args.get("apps").cloned().unwrap_or(Value::Null)) { Ok(v)=>v, Err(_)=>return error(json!(req.id),"invalid_input","apps must contain valid watched apps.") };
            if !valid_apps(&apps) { return error(json!(req.id),"invalid_input","Watched apps contain empty, duplicate, or oversized fields."); }
            let all_apps=match req.args.get("all_apps") { Some(Value::Bool(value))=>*value, None=>false, _=>return error(json!(req.id),"invalid_input","all_apps must be a boolean.") };
            let mut s=watch_config().lock().unwrap(); s.all_apps=all_apps; s.apps=apps; json!({"saved":true,"all_apps":s.all_apps,"apps":s.apps})
        }
        "watch.chats.get" => { let s=watch_config().lock().unwrap(); json!({"chats":s.chats}) }
        "watch.chats.set" => {
            let chats:Vec<WatchedChat>=match serde_json::from_value(req.args.get("chats").cloned().unwrap_or(Value::Null)) { Ok(v)=>v, Err(_)=>return error(json!(req.id),"invalid_input","chats must contain valid watched chats.") };
            if !valid_chats(&chats) { return error(json!(req.id),"invalid_input","Watched chats contain empty, duplicate, or oversized fields."); }
            let mut s=watch_config().lock().unwrap(); s.chats=chats; json!({"saved":true,"chats":s.chats})
        }
        "watch.state.snapshot" => {
            let s=watch_config().lock().unwrap();
            json!({"all_apps":s.all_apps,"apps":s.apps,"chats":s.chats,"followups":s.followups})
        }
        "watch.state.persist_snapshot" => {
            let s=watch_config().lock().unwrap();
            let followups:Vec<_>=s.followups.iter().filter(|item|!item.id.starts_with(SQLITE_REMINDER_PREFIX)).collect();
            json!({"all_apps":s.all_apps,"apps":s.apps,"chats":s.chats,"followups":followups})
        }
        "watch.state.restore" => {
            let state:WatchState=match serde_json::from_value(req.args.get("state").cloned().unwrap_or(Value::Null)){Ok(v)=>v,Err(_)=>return error(json!(req.id),"invalid_input","state is invalid.")};
            let mut s=watch_config().lock().unwrap(); s.all_apps=state.all_apps; s.apps=state.apps; s.chats=state.chats; s.followups=state.followups; json!({"restored":true})
        }
        "followups.get" => { let s=watch_config().lock().unwrap(); let now=chrono_now(); json!({"items":s.followups.iter().map(|item| json!({"id":item.id,"title":item.title,"due_at_ms":item.due_at_ms,"completed":item.completed,"revision":item.revision,"status":followup_status(item,now)})).collect::<Vec<_>>()}) }
        "followups.sync_sqlite" => {
            let items:Vec<FollowUpRecord>=match serde_json::from_value(req.args.get("items").cloned().unwrap_or(Value::Null)) { Ok(v)=>v, Err(_)=>return error(json!(req.id),"invalid_input","items must be valid follow-ups.") };
            let mut seen=std::collections::HashSet::new();
            if items.iter().any(|item| !item.id.strip_prefix(SQLITE_REMINDER_PREFIX).is_some_and(|id| id.parse::<u64>().is_ok_and(|n| n>0)) || !seen.insert(item.id.clone())) {
                return error(json!(req.id),"invalid_input","SQLite reminder IDs must be unique positive numbers.");
            }
            let now=chrono_now();
            let statuses:Vec<_>=items.iter().map(|item|json!({"id":item.id,"status":followup_status(item,now)})).collect();
            let mut s=watch_config().lock().unwrap();
            s.followups.retain(|item| !item.id.starts_with(SQLITE_REMINDER_PREFIX));
            s.followups.extend(items);
            json!({"items":statuses})
        }
        "followups.upsert" => {
            let item:FollowUpRecord=match serde_json::from_value(req.args.get("item").cloned().unwrap_or(Value::Null)){Ok(v)=>v,Err(_)=>return error(json!(req.id),"invalid_input","item is invalid.")};
            let mut s=watch_config().lock().unwrap(); if let Some(existing)=s.followups.iter_mut().find(|x|x.id==item.id){*existing=item;}else{s.followups.push(item)}; json!({"saved":true})
        }
        "followups.delete" => { let id=req.args.get("id").and_then(Value::as_str).unwrap_or_default(); let mut s=watch_config().lock().unwrap(); let before=s.followups.len(); s.followups.retain(|x|x.id!=id); json!({"deleted":before!=s.followups.len()}) }
        "followups.clear" => { let ids=req.args.get("ids").and_then(Value::as_array).cloned().unwrap_or_default(); let ids=ids.iter().filter_map(Value::as_str).collect::<Vec<_>>(); let mut s=watch_config().lock().unwrap(); let before=s.followups.len(); s.followups.retain(|x|!ids.contains(&x.id.as_str())); json!({"deleted":before-s.followups.len()}) }
        "watch.notification.match" => {
            let event:NotificationEvent=match serde_json::from_value(req.args.get("event").cloned().unwrap_or(Value::Null)){Ok(v)=>v,Err(_)=>return error(json!(req.id),"invalid_input","event is invalid.")};
            let s=watch_config().lock().unwrap(); let app_allowed=s.all_apps||s.apps.iter().any(|a|a.package==event.source_app);
            let chat=s.chats.iter().find(|c|c.enabled&&c.app_package==event.source_app&&(c.conversation_id.is_some()&&c.conversation_id.as_deref()==event.conversation_id.as_deref()||c.conversation_id.is_none()&&c.name.eq_ignore_ascii_case(event.title.as_deref().unwrap_or_default())));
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
    static TEST_LOCK: Mutex<()> = Mutex::new(());
    #[test] fn health_and_errors(){assert!(dispatch(r#"{"version":1,"id":"a","command":"backend.health"}"#).contains("Rust"));assert!(dispatch(r#"{"version":2,"id":"a","command":"backend.health"}"#).contains("unsupported_version"));assert!(dispatch(r#"{"version":1,"id":"a","command":"bad"}"#).contains("unknown_command"));assert!(dispatch("{").contains("invalid_input"));assert!(dispatch(&" ".repeat(65537)).contains("invalid_input"));}
    #[test] fn matches_watched_app_and_chat(){
        let _guard=TEST_LOCK.lock().unwrap();
        dispatch(r#"{"version":1,"id":"a","command":"watch.apps.set","args":{"apps":[{"package":"com.chat","name":"Chat"}]}}"#);
        dispatch(r#"{"version":1,"id":"a","command":"watch.chats.set","args":{"chats":[{"id":"c1","app_package":"com.chat","conversation_id":"room-1","name":"Team","enabled":true},{"id":"c2","app_package":"com.chat","conversation_id":null,"name":"Family","enabled":true}]}}"#);
        let by_id:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"a","command":"watch.notification.match","args":{"event":{"source_app":"com.chat","notification_id":"n","conversation_id":"room-1","title":"Other","body":"hi","received_at_ms":1}}}"#)).unwrap();
        assert_eq!(by_id["data"]["matched"], true);
        assert_eq!(by_id["data"]["chat_id"], "c1");
        let by_name:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"a","command":"watch.notification.match","args":{"event":{"source_app":"com.chat","notification_id":"n","conversation_id":null,"title":"family","body":"hi","received_at_ms":1}}}"#)).unwrap();
        assert_eq!(by_name["data"]["matched"], true);
        assert_eq!(by_name["data"]["chat_id"], "c2");
        let unknown:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"a","command":"watch.notification.match","args":{"event":{"source_app":"com.chat","notification_id":"n","conversation_id":null,"title":"Unknown","body":"hi","received_at_ms":1}}}"#)).unwrap();
        assert_eq!(unknown["data"]["matched"], false);
    }
    #[test] fn snapshots_and_restores_watch_state(){let _guard=TEST_LOCK.lock().unwrap();let snap=dispatch(r#"{"version":1,"id":"a","command":"watch.state.snapshot"}"#);assert!(snap.contains("apps"));let restored=dispatch(r#"{"version":1,"id":"a","command":"watch.state.restore","args":{"state":{"all_apps":false,"apps":[],"chats":[],"followups":[]}}}"#);assert!(restored.contains("restored"));}
    #[test] fn invalid_watch_updates_are_atomic_and_diagnostics_redact_content() {
        let _guard=TEST_LOCK.lock().unwrap();
        dispatch(r#"{"version":1,"id":"reset","command":"watch.state.restore","args":{"state":{"all_apps":false,"apps":[],"chats":[],"followups":[]}}}"#);
        dispatch(r#"{"version":1,"id":"apps","command":"watch.apps.set","args":{"apps":[{"package":"com.chat","name":"Chat"}]}}"#);
        dispatch(r#"{"version":1,"id":"chats","command":"watch.chats.set","args":{"chats":[{"id":"c1","app_package":"com.chat","conversation_id":null,"name":"Team","enabled":true}]}}"#);
        let before:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"diag","command":"backend.diagnostics"}"#)).unwrap();
        let invalid_apps:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"bad-apps","command":"watch.apps.set","args":{"apps":[{"package":"com.chat","name":"Chat"},{"package":"com.other"}]}}"#)).unwrap();
        let invalid_flag:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"bad-flag","command":"watch.apps.set","args":{"apps":[],"all_apps":"yes"}}"#)).unwrap();
        let invalid_chats:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"bad-chats","command":"watch.chats.set","args":{"chats":[{"id":"c1","app_package":"com.chat","conversation_id":null,"name":"Team","enabled":true},{"id":"c1","app_package":"com.chat","conversation_id":null,"name":"Other","enabled":true}]}}"#)).unwrap();
        assert_eq!(invalid_apps["error"]["code"],"invalid_input");
        assert_eq!(invalid_flag["error"]["code"],"invalid_input");
        assert_eq!(invalid_chats["error"]["code"],"invalid_input");
        let apps:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"get-apps","command":"watch.apps.get"}"#)).unwrap();
        let chats:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"get-chats","command":"watch.chats.get"}"#)).unwrap();
        assert_eq!(apps["data"]["apps"].as_array().unwrap().len(),1);
        assert_eq!(apps["data"]["all_apps"],false);
        assert_eq!(chats["data"]["chats"].as_array().unwrap().len(),1);
        dispatch(r#"{"version":1,"id":"private","command":"watch.notification.match","args":{"event":{"source_app":"com.chat","notification_id":"n","conversation_id":null,"title":"Team","body":"PHASE7_PRIVATE_BODY_DO_NOT_REPORT","received_at_ms":1}}}"#);
        let diagnostic_response=dispatch(r#"{"version":1,"id":"diag","command":"backend.diagnostics"}"#);
        let after:Value=serde_json::from_str(&diagnostic_response).unwrap();
        assert!(after["data"]["requests_total"].as_u64().unwrap() > before["data"]["requests_total"].as_u64().unwrap());
        assert!(after["data"]["errors_total"].as_u64().unwrap() >= before["data"]["errors_total"].as_u64().unwrap()+3);
        assert!(after["data"]["last_error_code"].is_string());
        assert_eq!(after["data"]["watched_apps"],1);
        assert_eq!(after["data"]["watched_chats"],1);
        assert!(after["data"]["matches"].as_u64().unwrap() > before["data"]["matches"].as_u64().unwrap());
        assert!(!diagnostic_response.contains("PHASE7_PRIVATE_BODY_DO_NOT_REPORT"));
    }
    #[test] fn followups_classify_and_delete(){let _guard=TEST_LOCK.lock().unwrap();dispatch(r#"{"version":1,"id":"a","command":"followups.upsert","args":{"item":{"id":"f1","title":"Reply","due_at_ms":null,"completed":false,"revision":1}}}"#);assert!(dispatch(r#"{"version":1,"id":"a","command":"followups.get"}"#).contains("pending"));assert!(dispatch(r#"{"version":1,"id":"a","command":"followups.delete","args":{"id":"f1"}}"#).contains("true"));}
    #[test] fn sqlite_followups_reconcile_without_touching_other_records(){
        let _guard=TEST_LOCK.lock().unwrap();
        dispatch(r#"{"version":1,"id":"a","command":"watch.state.restore","args":{"state":{"all_apps":false,"apps":[],"chats":[],"followups":[]}}}"#);
        dispatch(r#"{"version":1,"id":"a","command":"followups.upsert","args":{"item":{"id":"native-rule","title":"Keep","due_at_ms":null,"completed":false,"revision":1}}}"#);
        let initial=r#"{"version":1,"id":"a","command":"followups.sync_sqlite","args":{"items":[{"id":"sqlite-reminder:42","title":"Reply","due_at_ms":null,"completed":false,"revision":1},{"id":"sqlite-reminder:43","title":"Call","due_at_ms":4102444800000,"completed":false,"revision":2},{"id":"sqlite-reminder:44","title":"Late","due_at_ms":1,"completed":false,"revision":3}]}}"#;
        let synced:Value=serde_json::from_str(&dispatch(initial)).unwrap();
        assert_eq!(synced["data"]["items"][0]["status"],"pending");
        assert_eq!(synced["data"]["items"][1]["status"],"scheduled");
        assert_eq!(synced["data"]["items"][2]["status"],"overdue");
        dispatch(initial);
        let state:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"a","command":"watch.state.snapshot"}"#)).unwrap();
        assert_eq!(state["data"]["followups"].as_array().unwrap().len(),4);
        let updated:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"a","command":"followups.sync_sqlite","args":{"items":[{"id":"sqlite-reminder:42","title":"Reply","due_at_ms":null,"completed":true,"revision":1}]}}"#)).unwrap();
        assert_eq!(updated["data"]["items"][0]["status"],"done");
        let after:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"a","command":"followups.get"}"#)).unwrap();
        let items=after["data"]["items"].as_array().unwrap();
        assert_eq!(items.len(),2);
        assert!(items.iter().any(|item|item["id"]=="native-rule"));
        assert!(items.iter().any(|item|item["id"]=="sqlite-reminder:42"&&item["status"]=="done"));
        let invalid:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"a","command":"followups.sync_sqlite","args":{"items":[{"id":"sqlite-reminder:0","title":"Bad","due_at_ms":null,"completed":false,"revision":1}]}}"#)).unwrap();
        assert_eq!(invalid["ok"],false);
        let unchanged:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"a","command":"watch.state.snapshot"}"#)).unwrap();
        assert_eq!(unchanged["data"]["followups"].as_array().unwrap().len(),2);
        let persisted:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"a","command":"watch.state.persist_snapshot"}"#)).unwrap();
        assert_eq!(persisted["data"]["followups"].as_array().unwrap().len(),1);
        let restored:Value=serde_json::from_str(&dispatch(&json!({"version":1,"id":"restore-test","command":"watch.state.restore","args":{"state":persisted["data"]}}).to_string())).unwrap();
        assert_eq!(restored["data"]["restored"],true);
        let after_restore:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"a","command":"followups.get"}"#)).unwrap();
        assert_eq!(after_restore["data"]["items"].as_array().unwrap().len(),1);
        dispatch(r#"{"version":1,"id":"a","command":"followups.sync_sqlite","args":{"items":[{"id":"sqlite-reminder:42","title":"Reply","due_at_ms":null,"completed":true,"revision":1}]}}"#);
        let rehydrated:Value=serde_json::from_str(&dispatch(r#"{"version":1,"id":"a","command":"followups.get"}"#)).unwrap();
        assert_eq!(rehydrated["data"]["items"].as_array().unwrap().len(),2);
    }
}
