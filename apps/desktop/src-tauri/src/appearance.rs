use crate::store::{Result, Store};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Appearance {
    version: u8,
    person: String,
    style: String,
    room: String,
}
impl Default for Appearance {
    fn default() -> Self {
        Self {
            version: 1,
            person: "official.sunny".into(),
            style: "official.a2".into(),
            room: "official.sunset".into(),
        }
    }
}
impl Appearance {
    fn valid(&self) -> bool {
        self.version == 1
            && ["official.sunny", "official.river"].contains(&self.person.as_str())
            && ["official.a1", "official.a2"].contains(&self.style.as_str())
            && ["official.sunset", "official.moon"].contains(&self.room.as_str())
    }
}
fn preference(store: &Store, value: Option<Appearance>) -> Result<Appearance> {
    if let Some(value) = value {
        if !value.valid() {
            return Err("外观配置无效或资源尚未安装".into());
        }
        store.set_device(
            "appearance.v1",
            serde_json::to_value(&value).map_err(|e| e.to_string())?,
        )?;
        return Ok(value);
    }
    Ok(store
        .device("appearance.v1")?
        .and_then(|v| serde_json::from_value::<Appearance>(v).ok())
        .filter(Appearance::valid)
        .unwrap_or_default())
}
#[tauri::command]
pub fn appearance_preferences(app: AppHandle, value: Option<Appearance>) -> Result<Appearance> {
    let changed = value.is_some();
    let result = preference(&app.state::<Store>(), value)?;
    if changed {
        let _ = app.emit("appearance-changed", &result);
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn old_save_and_sync_are_untouched_and_selection_survives_restart() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("life.sqlite3");
        let store = Store::open(&path).unwrap();
        store
            .bind(
                "http://127.0.0.1:9".into(),
                life_sync::Session {
                    account: uuid::Uuid::new_v4(),
                    username: "isolated-qa".into(),
                    device: uuid::Uuid::new_v4(),
                    token: "synthetic-offline-only".into(),
                },
            )
            .unwrap();
        for _ in 0..8 {
            store
                .water(&uuid::Uuid::new_v4().to_string(), "2026-12-31", 1)
                .unwrap();
        }
        let revision = store.snapshot().unwrap()["cliRevision"].as_u64().unwrap();
        store.save_room(vec![json!({"id":"legacy-active","title":"旧版进行中任务","created":"2026-12-30","done":null})], "原有身份".into(), false, 0, json!({"skills":[]}), revision).unwrap();
        let pending = store.pending().unwrap();
        assert!(pending >= 8);
        let batch = serde_json::to_value(store.batch().unwrap()).unwrap();
        let before = std::fs::read(&path).unwrap();
        assert_eq!(preference(&store, None).unwrap(), Appearance::default());
        assert_eq!(std::fs::read(&path).unwrap(), before);
        let snapshot = store.snapshot().unwrap();
        let value = Appearance {
            person: "official.river".into(),
            style: "official.a1".into(),
            room: "official.moon".into(),
            ..Appearance::default()
        };
        assert_eq!(preference(&store, Some(value.clone())).unwrap(), value);
        assert_eq!(store.snapshot().unwrap(), snapshot);
        assert_eq!(store.pending().unwrap(), pending);
        assert_eq!(serde_json::to_value(store.batch().unwrap()).unwrap(), batch);
        drop(store);
        let reopened = Store::open(&path).unwrap();
        assert_eq!(preference(&reopened, None).unwrap(), value);
        assert_eq!(reopened.snapshot().unwrap(), snapshot);
        reopened
            .set_device("appearance.v1", json!({"version":99}))
            .unwrap();
        assert_eq!(preference(&reopened, None).unwrap(), Appearance::default());
    }
    #[test]
    fn invalid_selection_does_not_replace_saved_preference() {
        let store = Store::open(std::path::Path::new(":memory:")).unwrap();
        assert!(preference(
            &store,
            Some(Appearance {
                style: "scripts.bad".into(),
                ..Appearance::default()
            })
        )
        .is_err());
        assert_eq!(preference(&store, None).unwrap(), Appearance::default());
    }
}
