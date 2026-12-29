use crate::store::{self, Store};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};

// Keep extension fields when a newer task is edited by this version.
#[derive(Serialize, Deserialize)]
pub(crate) struct Task {
    id: String,
    title: String,
    created: String,
    done: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    deleted: Option<bool>,
    #[serde(flatten)]
    extra: serde_json::Map<String, Value>,
}

#[tauri::command]
pub(crate) fn snapshot(store: State<Store>) -> store::Result<Value> {
    store.snapshot()
}

#[tauri::command]
pub(crate) fn grants(store: State<Store>, after: i64) -> store::Result<Vec<Value>> {
    store.grants(after)
}

#[cfg(desktop)]
#[tauri::command]
pub(crate) fn daily_cups(store: State<Store>, day: String) -> store::Result<i64> {
    store.cups(day.parse().map_err(|_| "无效日期".to_owned())?)
}

#[derive(Deserialize)]
pub(crate) struct RoomUpdate {
    tasks: Vec<Task>,
    library: Value,
    name: String,
    sound: bool,
    volume: u8,
    revision: u64,
}

#[tauri::command]
pub(crate) fn save_room(
    app: AppHandle,
    store: State<Store>,
    update: RoomUpdate,
) -> store::Result<Vec<Value>> {
    let RoomUpdate {
        tasks,
        library,
        name,
        sound,
        volume,
        revision,
    } = update;
    let tasks = tasks
        .into_iter()
        .map(serde_json::to_value)
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| e.to_string())?;
    let (completed, receipt) =
        store.save_room_receipt(tasks, name, sound, volume, library, revision)?;
    if completed {
        #[cfg(desktop)]
        let _ = app.emit_to("pet", "task-completed", ());
    }
    crate::sync::wake(&app);
    Ok(receipt)
}

#[tauri::command]
pub(crate) fn water(
    app: AppHandle,
    id: String,
    day: String,
    delta: i32,
    target: Option<uuid::Uuid>,
) -> store::Result<i64> {
    let cups = app
        .state::<Store>()
        .water_target(&id, &day, delta, target)?;
    crate::sync::wake(&app);
    #[cfg(desktop)]
    if delta > 0 && day == chrono::Local::now().date_naive().to_string() {
        crate::scheduler::recorded(&app, crate::scheduler::Reminder::Water);
    }
    let _ = app.emit(
        "water-changed",
        json!({"day":day,"cups":cups,"delta":delta}),
    );
    Ok(cups)
}
#[tauri::command]
pub(crate) fn present(
    app: AppHandle,
    store: State<Store>,
    grant: String,
    skip: bool,
) -> store::Result<()> {
    store.present(&grant, skip)?;
    crate::sync::wake(&app);
    Ok(())
}
