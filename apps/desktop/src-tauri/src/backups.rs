use crate::store::{Result, Store};
use base64::{engine::general_purpose::STANDARD, Engine};
use serde::Serialize;
use serde_json::Value;
use std::{
    sync::Mutex,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager};
use uuid::Uuid;
const MAX_BYTES: usize = 64 * 1024 * 1024;
struct Prepared {
    id: String,
    file: tempfile::NamedTempFile,
    at: Instant,
}
#[derive(Default)]
pub struct Backups(Mutex<Option<Prepared>>);
#[derive(Serialize)]
pub struct Preview {
    id: String,
    snapshot: Value,
}

#[tauri::command]
pub fn backup_check_path(app: AppHandle, path: String) -> Result<()> {
    if path.starts_with("content://") {
        return Ok(());
    }
    let selected = std::path::PathBuf::from(&path);
    let live = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("life.sqlite3");
    if let (Ok(parent), Ok(root)) = (
        selected
            .parent()
            .unwrap_or(std::path::Path::new(""))
            .canonicalize(),
        live.parent()
            .unwrap_or(std::path::Path::new(""))
            .canonicalize(),
    ) {
        if parent == root
            && selected.file_name().is_some_and(|name| {
                name.to_string_lossy()
                    .to_lowercase()
                    .starts_with("life.sqlite3")
            })
        {
            return Err("不能覆盖当前存档及其事务文件".into());
        }
    }
    if let (Ok(selected), Ok(live)) = (selected.canonicalize(), live.canonicalize()) {
        if selected == live {
            return Err("不能用正在使用的存档作为导入或导出目标".into());
        }
    }
    Ok(())
}
#[tauri::command]
pub async fn backup_export(app: AppHandle) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
        let dir = tempfile::tempdir_in(cache).map_err(|e| e.to_string())?;
        let path = dir.path().join("export.sqlite3");
        app.state::<Store>().backup(&path)?;
        if std::fs::metadata(&path).map_err(|e| e.to_string())?.len() > MAX_BYTES as u64 {
            return Err("备份不能超过 64 MiB".into());
        }
        Ok(STANDARD.encode(std::fs::read(path).map_err(|e| e.to_string())?))
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn backup_preview(app: AppHandle, data: String) -> Result<Preview> {
    if data.len() > MAX_BYTES * 4 / 3 + 4 {
        return Err("备份不能超过 64 MiB".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = STANDARD.decode(data).map_err(|_| "备份编码无效")?;
        if bytes.len() > MAX_BYTES {
            return Err("备份不能超过 64 MiB".into());
        }
        let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
        std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
        let file = tempfile::NamedTempFile::new_in(cache).map_err(|e| e.to_string())?;
        std::fs::write(file.path(), bytes).map_err(|e| e.to_string())?;
        let snapshot = Store::preview_backup(file.path())?;
        let id = Uuid::new_v4().to_string();
        *app.state::<Backups>().0.lock().map_err(|e| e.to_string())? = Some(Prepared {
            id: id.clone(),
            file,
            at: Instant::now(),
        });
        Ok(Preview { id, snapshot })
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn backup_cancel(app: AppHandle, id: String) -> Result<()> {
    let state = app.state::<Backups>();
    let mut pending = state.0.lock().map_err(|e| e.to_string())?;
    if pending.as_ref().is_some_and(|p| p.id == id) {
        pending.take();
    }
    Ok(())
}
#[tauri::command]
pub async fn backup_commit(app: AppHandle, id: String) -> Result<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<Backups>();
        let prepared = {
            let mut pending = state.0.lock().map_err(|e| e.to_string())?;
            if pending
                .as_ref()
                .is_none_or(|p| p.id != id || p.at.elapsed() > Duration::from_secs(300))
            {
                return Err("恢复预览已过期，请重新选择备份".into());
            }
            pending.take().ok_or("没有待恢复的备份")?
        };
        let folder = app
            .path()
            .app_data_dir()
            .map_err(|e| e.to_string())?
            .join("backups");
        std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
        let rollback = folder.join(format!("before-restore-{}.sqlite3", Uuid::new_v4()));
        let store = app.state::<Store>();
        store.backup(&rollback)?;
        store.restore(prepared.file.path())?;
        crate::sync::wake(&app);
        let _ = app.emit("water-synced", ());
        let _ = app.emit("tasks-synced", ());
        Ok(rollback.to_string_lossy().into_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}
