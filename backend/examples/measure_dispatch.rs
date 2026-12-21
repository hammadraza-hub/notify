use priority_backend::dispatch;
use std::time::Instant;

fn main() {
    dispatch(r#"{"version":1,"id":"apps","command":"watch.apps.set","args":{"apps":[{"package":"com.example.chat","name":"Test chat"}]}}"#);
    dispatch(r#"{"version":1,"id":"chats","command":"watch.chats.set","args":{"chats":[{"id":"test","app_package":"com.example.chat","conversation_id":"room","name":"Test room","enabled":true}]}}"#);
    let event = r#"{"version":1,"id":"match","command":"watch.notification.match","args":{"event":{"source_app":"com.example.chat","notification_id":"synthetic","conversation_id":"room","title":"Test room","body":"Synthetic test only","received_at_ms":1}}}"#;
    let mut samples = Vec::with_capacity(10_000);
    for _ in 0..10_000 {
        let start = Instant::now();
        let response = dispatch(event);
        assert!(response.contains("\"matched\":true"));
        samples.push(start.elapsed().as_micros());
    }
    samples.sort_unstable();
    println!("Rust core: {} synthetic matches; median={} us, p95={} us, p99={} us, max={} us",
        samples.len(), samples[samples.len() / 2], samples[samples.len() * 95 / 100],
        samples[samples.len() * 99 / 100], samples[samples.len() - 1]);
}
