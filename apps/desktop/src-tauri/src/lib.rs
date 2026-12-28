mod commands;
mod scheduler;
mod store;
mod tray;
mod windows;

use store::Store;
use tauri::{Manager, WindowEvent};
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            windows::restore(app)
        }))
        .invoke_handler(tauri::generate_handler![
            commands::snapshot,
            commands::save_room,
            commands::water,
            windows::open_room,
            windows::drag_pet
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(Store::open(&dir.join("life.sqlite3"))?);
            tray::install(app)?;
            windows::track_position(app.handle())?;
            windows::show_pet(app.handle(), false)?;
            scheduler::start(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "pet" {
                return;
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .run(tauri::generate_context!())
        .expect("无法启动小满日常");
}
