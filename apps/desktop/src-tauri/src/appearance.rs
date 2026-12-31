use crate::store::{Result, Store};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
pub struct Appearance {
    version: u8,
    renderer: String,
    person: String,
    style: String,
    room: String,
}
impl Default for Appearance {
    fn default() -> Self {
        Self {
            version: 2,
            renderer: "3d".into(),
            person: "official.sunny".into(),
            style: "official.a2".into(),
            room: "official.sunset".into(),
        }
    }
}
fn safe_id(id: &str) -> bool {
    let bytes = id.as_bytes();
    (3..=96).contains(&bytes.len())
        && bytes[0].is_ascii_lowercase()
        && bytes
            .iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == b'.' || *c == b'-')
}
impl Appearance {
    fn valid(&self) -> bool {
        // Installed packs may introduce their own ids, so only the stable id
        // shape is enforced here. Renderer loading falls back when the referenced
        // pack has been uninstalled or is incompatible.
        self.version == 2
            && (self.renderer == "3d" || self.renderer == "2d")
            && safe_id(&self.person)
            && safe_id(&self.style)
            && safe_id(&self.room)
    }
}

// Version 1 preferences had no renderer. The main room is 3D again, so they
// migrate to the 3D renderer and keep the art the player chose.
fn migrate(value: &serde_json::Value) -> Option<Appearance> {
    match value.get("version").and_then(|v| v.as_u64()) {
        Some(1) => {
            let text = |key: &str| {
                value
                    .get(key)
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string())
            };
            Some(Appearance {
                version: 2,
                renderer: "3d".into(),
                person: text("person")?,
                style: text("style")?,
                room: text("room")?,
            })
        }
        _ => serde_json::from_value(value.clone()).ok(),
    }
}

fn preference(store: &Store, value: Option<Appearance>) -> Result<Appearance> {
    if let Some(value) = value {
        if !value.valid() {
            return Err("外观配置无效或资源尚未安装".into());
        }
        store.set_device(
            "appearance.v2",
            serde_json::to_value(&value).map_err(|e| e.to_string())?,
        )?;
        return Ok(value);
    }
    // Read the new key first, then migrate the old one so a v1 save keeps its art.
    if let Some(value) = store.device("appearance.v2")? {
        if let Some(current) = migrate(&value) {
            if current.valid() {
                return Ok(current);
            }
        }
    }
    if let Some(value) = store.device("appearance.v1")? {
        if let Some(current) = migrate(&value) {
            if current.valid() {
                store.set_device(
                    "appearance.v2",
                    serde_json::to_value(&current).map_err(|e| e.to_string())?,
                )?;
                return Ok(current);
            }
        }
    }
    Ok(Appearance::default())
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

    fn store() -> (tempfile::TempDir, Store) {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(&dir.path().join("life.sqlite3")).unwrap();
        (dir, store)
    }

    #[test]
    fn old_preference_migrates_to_the_3d_renderer() {
        let (_dir, store) = store();
        store
            .set_device(
                "appearance.v1",
                json!({"version":1,"person":"official.river","style":"official.a1","room":"official.moon"}),
            )
            .unwrap();
        let migrated = preference(&store, None).unwrap();
        assert_eq!(migrated.version, 2);
        assert_eq!(migrated.renderer, "3d");
        assert_eq!(migrated.person, "official.river");
        assert_eq!(migrated.style, "official.a1");
        assert_eq!(migrated.room, "official.moon");
        // The migrated value is stored under the new key for the next start.
        assert!(store.device("appearance.v2").unwrap().is_some());
    }

    #[test]
    fn old_save_and_sync_are_untouched_and_selection_survives_restart() {
        let (dir, store) = store();
        // A bound store queues water operations for sync, so the pending batch
        // proves that saving an appearance does not consume or alter sync state.
        store
            .bind(
                "https://example.test".into(),
                life_sync::Session {
                    account: uuid::Uuid::new_v4(),
                    username: "qa".into(),
                    device: uuid::Uuid::new_v4(),
                    token: "qa-token".into(),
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
        let reopened = Store::open(&dir.path().join("life.sqlite3")).unwrap();
        assert_eq!(preference(&reopened, None).unwrap(), value);
    }

    #[test]
    fn a_broken_stored_value_falls_back_to_the_default() {
        let (_dir, store) = store();
        store
            .set_device("appearance.v2", json!({"version":2,"renderer":"script"}))
            .unwrap();
        assert_eq!(preference(&store, None).unwrap(), Appearance::default());
    }

    #[test]
    fn an_installed_pack_id_is_a_valid_selection() {
        let (_dir, store) = store();
        let value = Appearance {
            version: 2,
            renderer: "2d".into(),
            person: "test.person".into(),
            style: "test.style".into(),
            room: "test.room".into(),
        };
        assert_eq!(preference(&store, Some(value.clone())).unwrap(), value);
    }

    #[test]
    fn an_invalid_selection_does_not_replace_the_saved_preference() {
        let (_dir, store) = store();
        assert!(preference(
            &store,
            Some(Appearance {
                style: "Bad Style!".into(),
                ..Appearance::default()
            })
        )
        .is_err());
        assert_eq!(preference(&store, None).unwrap(), Appearance::default());
    }
}
