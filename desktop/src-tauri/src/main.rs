#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod store;
use chrono::Local;
use serde_json::{json, Value};
use std::{sync::mpsc, time::Duration};
use store::Store;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use uuid::Uuid;

#[tauri::command]
fn snapshot(store: State<Store>) -> store::Result<Value> {
    store.snapshot()
}

#[tauri::command]
fn save_room(
    store: State<Store>,
    tasks: Vec<Value>,
    name: String,
    sound: bool,
    volume: u8,
) -> store::Result<()> {
    store.save_room(tasks, name, sound, volume)
}

#[tauri::command]
fn water(app: AppHandle, id: String, day: String, delta: i32) -> store::Result<i64> {
    let cups = app.state::<Store>().water(&id, &day, delta)?;
    let _ = app.emit(
        "water-changed",
        json!({"day":day,"cups":cups,"delta":delta}),
    );
    Ok(cups)
}

#[tauri::command]
fn drag_pet(window: WebviewWindow) -> store::Result<()> {
    if window.label() != "pet" {
        return Err("不是桌宠窗口".into());
    }
    window.start_dragging().map_err(|e| e.to_string())
}

#[tauri::command]
async fn open_room(app: AppHandle) -> store::Result<()> {
    let room = if let Some(w) = app.get_webview_window("room") {
        w
    } else {
        WebviewWindowBuilder::new(&app, "room", WebviewUrl::App("index.html".into()))
            .title("小满日常 · Poke Life")
            .inner_size(1100., 740.)
            .min_inner_size(660., 490.)
            .center()
            .build()
            .map_err(|e| e.to_string())?
    };
    let _ = room.unminimize();
    room.show()
        .and_then(|_| room.set_focus())
        .map_err(|e| e.to_string())
}

fn show_pet(app: &AppHandle, reset: bool) -> Result<(), Box<dyn std::error::Error>> {
    let pet = app.get_webview_window("pet").ok_or("找不到桌宠")?;
    let size = pet.outer_size()?;
    let store = app.state::<Store>();
    let saved = store
        .device("position")?
        .and_then(|v| serde_json::from_value::<[i32; 2]>(v).ok());
    let monitors = pet.available_monitors()?;
    let pos = saved.filter(|[x, y]| {
        !reset
            && monitors.iter().any(|m| {
                let r = m.work_area();
                *x >= r.position.x
                    && *y >= r.position.y
                    && *x + size.width as i32 <= r.position.x + r.size.width as i32
                    && *y + size.height as i32 <= r.position.y + r.size.height as i32
            })
    });
    if let Some([x, y]) = pos {
        pet.set_position(PhysicalPosition::new(x, y))?;
    } else if let Some(m) = pet.primary_monitor()? {
        let r = m.work_area();
        pet.set_position(PhysicalPosition::new(
            r.position.x + r.size.width as i32 - size.width as i32 - 24,
            r.position.y + r.size.height as i32 - size.height as i32 - 24,
        ))?;
    }
    pet.set_ignore_cursor_events(false)?;
    pet.show()?;
    Ok(())
}

fn restore(app: &AppHandle) {
    if let Err(e) = show_pet(app, false) {
        eprintln!("{e}")
    }
}

// Coalesce native move events off the UI thread. A drag can generate hundreds of them.
fn track_position(app: &AppHandle) -> tauri::Result<()> {
    let pet = app.get_webview_window("pet").expect("missing pet window");
    let (tx, rx) = mpsc::channel();
    pet.on_window_event(move |event| {
        if let WindowEvent::Moved(pos) = event {
            let _ = tx.send(*pos);
        }
    });
    let handle = app.clone();
    std::thread::Builder::new()
        .name("pet-position".into())
        .spawn(move || {
            while let Ok(mut pos) = rx.recv() {
                while let Ok(next) = rx.recv_timeout(Duration::from_millis(300)) {
                    pos = next;
                }
                let _ = handle
                    .state::<Store>()
                    .set_device("position", json!([pos.x, pos.y]));
            }
        })?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| restore(app)))
        .invoke_handler(tauri::generate_handler![
            snapshot, save_room, water, open_room, drag_pet
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            app.manage(Store::open(&dir.join("life.sqlite3"))?);
            let item =
                |id: &str, label: &str| MenuItem::with_id(app, id, label, true, None::<&str>);
            let room = item("room", "打开小屋")?;
            let drink = item("water", "喝一杯水")?;
            let show = item("show", "显示桌宠并恢复交互")?;
            let hide = item("hide", "隐藏桌宠")?;
            let reset = item("reset", "找回桌宠位置")?;
            let passthrough = item("pass", "鼠标穿透")?;
            let quit = item("exit", "退出小满日常")?;
            let reminders = CheckMenuItem::with_id(
                app,
                "remind",
                "每小时提醒喝水",
                true,
                app.state::<Store>().device("reminders")? == Some(json!(true)),
                None::<&str>,
            )?;
            let menu = Menu::with_items(
                app,
                &[
                    &room,
                    &drink,
                    &reminders,
                    &PredefinedMenuItem::separator(app)?,
                    &show,
                    &hide,
                    &passthrough,
                    &reset,
                    &PredefinedMenuItem::separator(app)?,
                    &quit,
                ],
            )?;
            TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("小满日常")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(move |app, event| {
                    let Some(pet) = app.get_webview_window("pet") else {
                        return;
                    };
                    match event.id().as_ref() {
                        "room" => {
                            tauri::async_runtime::spawn(open_room(app.clone()));
                        }
                        "water" => {
                            let _ = water(
                                app.clone(),
                                Uuid::new_v4().to_string(),
                                Local::now().date_naive().to_string(),
                                1,
                            );
                        }
                        "remind" => {
                            let _ = app.state::<Store>().set_device(
                                "reminders",
                                json!(reminders.is_checked().unwrap_or(false)),
                            );
                        }
                        "show" => restore(app),
                        "hide" => {
                            let _ = pet.hide();
                        }
                        "pass" => {
                            let _ = pet.set_ignore_cursor_events(true);
                        }
                        "reset" => {
                            let _ = show_pet(app, true);
                        }
                        "exit" => app.exit(0),
                        _ => {}
                    }
                })
                .build(app)?;
            track_position(app.handle())?;
            show_pet(app.handle(), false)?;
            let handle = app.handle().clone();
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
