use crate::{
    commands::water,
    scheduler::{self, Reminder},
    store::Store,
    windows::{open_room, restore, show_pet},
};
use chrono::Local;
use serde_json::json;
use tauri::{
    menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem},
    tray::TrayIconBuilder,
    App, Emitter, Manager,
};
use uuid::Uuid;
pub fn install(app: &App) -> Result<(), Box<dyn std::error::Error>> {
    let item = |id: &str, label: &str| MenuItem::with_id(app, id, label, true, None::<&str>);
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
    let breaks = CheckMenuItem::with_id(
        app,
        "breaks",
        "每 45 分钟邀请动一动",
        true,
        app.state::<Store>().device(Reminder::Rest.key())? != Some(json!(false)),
        None::<&str>,
    )?;
    let menu = Menu::with_items(
        app,
        &[
            &room,
            &drink,
            &reminders,
            &breaks,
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
                        None,
                    );
                }
                "remind" | "breaks" => {
                    let (item, kind) = if event.id().as_ref() == "remind" {
                        (&reminders, Reminder::Water)
                    } else {
                        (&breaks, Reminder::Rest)
                    };
                    if let Ok(checked) = item.is_checked() {
                        if scheduler::enable(app, kind, checked).is_err() {
                            let _ = item.set_checked(!checked);
                        }
                    }
                }
                "show" => restore(app),
                "hide" => {
                    if pet.hide().is_ok() {
                        let _ = app.emit_to("pet", "pet-visible", false);
                    }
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
    Ok(())
}
