use crate::store::{self, Store};
use serde_json::json;
use std::{sync::mpsc, time::Duration};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};

#[tauri::command]
pub(crate) fn drag_pet(window: WebviewWindow) -> store::Result<()> {
    if window.label() != "pet" {
        return Err("不是桌宠窗口".into());
    }
    window.start_dragging().map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn open_room(app: AppHandle) -> store::Result<()> {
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

pub(crate) fn show_pet(app: &AppHandle, reset: bool) -> Result<(), Box<dyn std::error::Error>> {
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
    let _ = app.emit_to("pet", "pet-visible", true);
    Ok(())
}

pub(crate) fn restore(app: &AppHandle) {
    if let Err(e) = show_pet(app, false) {
        eprintln!("{e}")
    }
}

// Coalesce native move events off the UI thread. A drag can generate hundreds of them.
pub(crate) fn track_position(app: &AppHandle) -> tauri::Result<()> {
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
