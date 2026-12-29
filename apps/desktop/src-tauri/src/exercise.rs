use crate::store::{ExerciseRecord, Result, Store};
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};
#[tauri::command]
pub fn exercise_complete(app: AppHandle, record: ExerciseRecord) -> Result<()> {
    app.state::<Store>().record_exercise(record)?;
    crate::sync::wake(&app);
    let _ = app.emit("tasks-synced", ());
    Ok(())
}
#[tauri::command]
pub fn exercise_preferences(app: AppHandle, enabled: Option<bool>) -> Result<bool> {
    if let Some(enabled) = enabled {
        app.state::<Store>()
            .set_device("rest_reminders", json!(enabled))?;
        #[cfg(desktop)]
        crate::scheduler::enable(&app, crate::scheduler::Reminder::Rest, enabled)?;
        #[cfg(mobile)]
        let _ = app.emit("exercise-preferences", enabled);
    }
    Ok(app.state::<Store>().device("rest_reminders")? != Some(json!(false)))
}
#[tauri::command]
pub fn exercise_consume_open(app: AppHandle) -> Result<bool> {
    let store = app.state::<Store>();
    let pending = store.device("exercise_open")? == Some(json!(true));
    if pending {
        store.set_device("exercise_open", json!(false))?;
    }
    Ok(pending)
}
#[cfg(desktop)]
#[tauri::command]
pub async fn exercise_open(app: AppHandle) -> Result<()> {
    app.state::<Store>()
        .set_device("exercise_open", json!(true))?;
    crate::scheduler::rest_started(app.clone());
    crate::windows::open_room(app.clone()).await?;
    let _ = app.emit_to("room", "exercise-open", ());
    Ok(())
}
#[tauri::command]
pub fn exercise_rest(app: AppHandle) {
    #[cfg(desktop)]
    crate::scheduler::rest_started(app);
    #[cfg(mobile)]
    let _ = app;
}
