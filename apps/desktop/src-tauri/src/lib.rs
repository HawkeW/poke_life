mod commands;
mod scheduler;
use life_store::store;
mod tray;
mod windows;

use store::Store;
use tauri::{Emitter, Manager, WindowEvent};
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            windows::restore(app)
        }))
        .invoke_handler(tauri::generate_handler![
            commands::snapshot,
            commands::grants,
            commands::present,
            commands::daily_cups,
            commands::save_room,
            commands::water,
            windows::open_room,
            windows::drag_pet,
            scheduler::snooze,
            scheduler::rest_started
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(Store::open(&dir.join("life.sqlite3"))?);
            scheduler::start(app.handle())?;
            tray::install(app)?;
            windows::track_position(app.handle())?;
            windows::show_pet(app.handle(), false)?;
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "pet" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if window.hide().is_ok() {
                    let _ = window.emit_to("pet", "pet-visible", false);
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("无法启动小满日常");
}
