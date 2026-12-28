use crate::store::Store;
use chrono::Local;
use serde_json::json;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub fn start(app: &AppHandle) {
    let handle = app.clone();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(3600));
        let store = handle.state::<Store>();
        if store.device("reminders").ok().flatten() != Some(json!(true)) {
            continue;
        }
        let day = Local::now().date_naive().to_string();
        if let Ok(s) = store.snapshot() {
            if s["days"][&day]["cups"].as_i64().unwrap_or(0) < 8 {
                let _ = handle.emit_to("pet", "drink-reminder", ());
            }
        }
    });
}
