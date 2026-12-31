mod appearance;
mod backups;
mod commands;
mod exercise;
mod packs;
#[cfg(desktop)]
mod scheduler;
mod sync;
use life_store::store;
#[cfg(desktop)]
mod tray;
#[cfg(desktop)]
mod windows;

use store::Store;
#[cfg(desktop)]
use tauri::{Emitter, WindowEvent};
use tauri::{Manager, WebviewWindowBuilder};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init());
    #[cfg(mobile)]
    let builder = builder
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![
            appearance::appearance_preferences,
            packs::packs_list,
            packs::pack_import,
            packs::pack_set_enabled,
            packs::pack_uninstall,
            packs::pack_manifest,
            packs::pack_asset,
            sync::sync_status,
            exercise::exercise_complete,
            exercise::exercise_begin,
            exercise::exercise_legacy_saved,
            exercise::exercise_preferences,
            exercise::exercise_consume_open,
            exercise::exercise_rest,
            sync::sync_register,
            sync::sync_devices,
            sync::sync_invite,
            sync::sync_revoke,
            backups::backup_export,
            backups::backup_preview,
            backups::backup_commit,
            backups::backup_cancel,
            backups::backup_check_path,
            sync::sync_now,
            sync::sync_login,
            sync::sync_logout,
            sync::sync_code,
            commands::snapshot,
            commands::grants,
            commands::present,
            commands::save_room,
            commands::water
        ]);
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            windows::restore(app)
        }))
        .invoke_handler(tauri::generate_handler![
            appearance::appearance_preferences,
            packs::packs_list,
            packs::pack_import,
            packs::pack_set_enabled,
            packs::pack_uninstall,
            packs::pack_manifest,
            packs::pack_asset,
            exercise::exercise_open,
            exercise::exercise_begin,
            exercise::exercise_legacy_saved,
            exercise::exercise_complete,
            exercise::exercise_preferences,
            exercise::exercise_consume_open,
            exercise::exercise_rest,
            sync::sync_status,
            sync::sync_register,
            sync::sync_devices,
            sync::sync_invite,
            sync::sync_revoke,
            backups::backup_export,
            backups::backup_preview,
            backups::backup_commit,
            backups::backup_cancel,
            backups::backup_check_path,
            sync::sync_now,
            sync::sync_login,
            sync::sync_logout,
            sync::sync_code,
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
        });
    builder
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(Store::open(&dir.join("life.sqlite3"))?);
            // Tauri creates config windows before this hook, so a window could call a
            // command before the store exists and abort the process. Create them here.
            let deferred: Vec<_> = app
                .config()
                .app
                .windows
                .iter()
                .filter(|w| !w.create)
                .cloned()
                .collect();
            for window in deferred {
                WebviewWindowBuilder::from_config(app.handle(), &window)?.build()?;
            }
            #[cfg(desktop)]
            {
                #[cfg(target_os = "macos")]
                app.set_activation_policy(tauri::ActivationPolicy::Accessory);
                scheduler::start(app.handle())?;
                tray::install(app)?;
                windows::track_position(app.handle())?;
                windows::show_pet(app.handle(), false)?;
            }
            app.manage(sync::Worker::default());
            app.manage(backups::Backups::default());
            tauri::async_runtime::spawn(sync::run(app.handle().clone()));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("无法启动小满日常");
}
