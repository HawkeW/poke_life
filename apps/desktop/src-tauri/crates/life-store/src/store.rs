use chrono::Local;
use rusqlite::TransactionBehavior;
use rusqlite::{params, Connection};
use serde_json::{json, Value};
use std::{path::Path, sync::Mutex};
use uuid::Uuid;

pub type Result<T> = std::result::Result<T, String>;
pub struct Store(Mutex<Connection>);
pub(crate) fn err(e: rusqlite::Error) -> String {
    e.to_string()
}

mod backup;
mod exercise;
pub use exercise::ExerciseRecord;
mod sync;
mod task_sync;
impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        let mut connection = Connection::open(path).map_err(err)?;
        let db = connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(err)?;
        let version: i64 = db
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(err)?;
        if version > 5 {
            return Err("存档来自更新的版本，请先升级小满日常".into());
        }
        db.execute_batch("
          CREATE TABLE IF NOT EXISTS events(
            id TEXT PRIMARY KEY, occurred_at TEXT NOT NULL, local_day TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS snapshot (
            singleton INTEGER PRIMARY KEY CHECK(singleton=1), body TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS device(key TEXT PRIMARY KEY, value TEXT NOT NULL);
          ").map_err(err)?;
        db.execute(
            "INSERT OR IGNORE INTO snapshot VALUES(1,?)",
            [json!({
                "name":"小满","started":Local::now().date_naive().to_string(),"days":{},"tasks":[]
            })
            .to_string()],
        )
        .map_err(err)?;
        if version < 2 {
            crate::ledger::migrate(&db, &Self::read(&db)?)?;
        }
        sync::prepare(&db)?;
        task_sync::prepare(&db)?;
        db.commit().map_err(err)?;
        Ok(Self(Mutex::new(connection)))
    }

    pub fn grants(&self, after: i64) -> Result<Vec<Value>> {
        let db = self.0.lock().map_err(|e| e.to_string())?;
        crate::ledger::read(&db, after)
    }

    fn read(db: &Connection) -> Result<Value> {
        let text: String = db
            .query_row("SELECT body FROM snapshot WHERE singleton=1", [], |r| {
                r.get(0)
            })
            .map_err(err)?;
        serde_json::from_str(&text).map_err(|e| e.to_string())
    }

    // The pet only needs today's count. Keep task history and settings out of its IPC payload.
    pub fn cups(&self, day: chrono::NaiveDate) -> Result<i64> {
        let db = self.0.lock().map_err(|e| e.to_string())?;
        db.query_row(
            "SELECT COALESCE(json_extract(body, ?1), 0) FROM snapshot WHERE singleton=1",
            [format!("$.days.{day}.cups")],
            |r| r.get(0),
        )
        .map_err(err)
    }

    pub fn snapshot(&self) -> Result<Value> {
        let mut guard = self.0.lock().map_err(|e| e.to_string())?;
        let db = guard.transaction().map_err(err)?;
        let mut data = Self::read(&db)?;
        data["cliRevision"] = json!(Self::revision(&db)?.0);
        data["grants"] = json!(crate::ledger::read(&db, 0)?);
        if let Some(settings) = Self::get(&db, "sound")? {
            data["musicVolume"] = settings["musicVolume"].clone();
            data["sound"] = settings["sound"].clone();
        } else {
            data["musicVolume"] = json!(30);
            data["sound"] = json!(true);
        }
        db.commit().map_err(err)?;
        Ok(data)
    }

    fn get(db: &Connection, key: &str) -> Result<Option<Value>> {
        use rusqlite::OptionalExtension;
        let value: Option<String> = db
            .query_row("SELECT value FROM device WHERE key=?", [key], |r| r.get(0))
            .optional()
            .map_err(err)?;
        value
            .map(|s| serde_json::from_str(&s).map_err(|e| e.to_string()))
            .transpose()
    }
    pub fn device(&self, key: &str) -> Result<Option<Value>> {
        let db = self.0.lock().map_err(|e| e.to_string())?;
        Self::get(&db, key)
    }
    pub fn set_device(&self, key: &str, value: Value) -> Result<()> {
        let db = self.0.lock().map_err(|e| e.to_string())?;
        db.execute(
            "INSERT OR REPLACE INTO device VALUES(?,?)",
            params![key, value.to_string()],
        )
        .map_err(err)?;
        Ok(())
    }

    // Update the event log and its materialized view in one transaction.
    fn update(&self, apply: impl FnOnce(&mut Value, &Connection) -> Result<()>) -> Result<Value> {
        let mut db = self.0.lock().map_err(|e| e.to_string())?;
        let tx = db
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(err)?;
        let mut data = Self::read(&tx)?;
        apply(&mut data, &tx)?;
        crate::exercise_rewards::reconcile(&tx, &data)?;
        tx.execute(
            "UPDATE snapshot SET body=?1 WHERE singleton=1 AND body<>?1",
            [data.to_string()],
        )
        .map_err(err)?;
        tx.commit().map_err(err)?;
        Ok(data)
    }

    pub(crate) fn append(
        db: &Connection,
        id: &str,
        day: &str,
        kind: &str,
        payload: &Value,
    ) -> Result<bool> {
        let n = db
            .execute(
                "INSERT INTO events VALUES (?,?,?,?,?) ON CONFLICT(id) DO NOTHING",
                params![
                    id,
                    Local::now().to_rfc3339(),
                    day,
                    kind,
                    payload.to_string()
                ],
            )
            .map_err(err)?;
        Ok(n == 1)
    }

    pub fn water(&self, id: &str, day: &str, delta: i32) -> Result<i64> {
        self.water_target(id, day, delta, None)
    }

    pub fn water_target(
        &self,
        id: &str,
        day: &str,
        delta: i32,
        target: Option<Uuid>,
    ) -> Result<i64> {
        if !matches!(delta, -1 | 1)
            || id.is_empty()
            || chrono::NaiveDate::parse_from_str(day, "%Y-%m-%d").is_err()
        {
            return Err("无效打卡".into());
        }
        let data = self.update(|data, db| {
            let cups = data["days"][day]["cups"].as_i64().unwrap_or(0);
            if cups == 0 && delta < 0 {
                return Ok(());
            }
            if Self::append(db, id, day, "water", &json!(delta))? {
                if !sync::queue_water(db,id,day,delta,target)? {return Ok(());}
                let after = cups + i64::from(delta);
                data["days"][day]["cups"] = json!(after);
                crate::ledger::water(db, id, day, cups, after)?;
                if delta>0 && after==8 && data["souvenir"].is_null(){
                    let gift=json!({
                      "grant":id,"rule":"first-eight/1","status":"pending",
                      "memory":{"id":Uuid::new_v4().to_string(),"day":day},
                      "item":{"id":Uuid::new_v4().to_string(),"kind":"water-drop","position":"office/desk"}
                    });
                    Self::append(db,&Uuid::new_v4().to_string(),day,"souvenir",&gift)?;
                    data["souvenir"]=gift;
                }
            }
            Ok(())
        })?;
        Ok(data["days"][day]["cups"].as_i64().unwrap_or(0))
    }

    pub fn present(&self, grant: &str, skip: bool) -> Result<()> {
        self.update(|data, db| {
            let gift = &mut data["souvenir"];
            if gift["grant"] != grant {
                return Err("找不到纪念品".into());
            }
            if gift["status"] == "pending" {
                sync::queue_presentation(db, gift, skip)?;
                gift["status"] = json!(if skip { "skipped" } else { "seen" });
                Self::append(
                    db,
                    &Uuid::new_v4().to_string(),
                    &Local::now().date_naive().to_string(),
                    "presentation",
                    gift,
                )?;
            }
            Ok(())
        })?;
        Ok(())
    }

    fn revision(db: &Connection) -> Result<(u64, u64)> {
        let marker = Self::get(db, "cli")?.unwrap_or(json!([0, 0]));
        serde_json::from_value(marker).map_err(|e| e.to_string())
    }

    pub fn cli_revision(&self) -> Result<(u64, u64)> {
        let db = self.0.lock().map_err(|e| e.to_string())?;
        Self::revision(&db)
    }

    fn write_tasks(
        data: &mut Value,
        db: &Connection,
        day: &str,
        mut tasks: Vec<Value>,
        library: Value,
    ) -> Result<bool> {
        let mut completed = false;
        // Complete exercise history and native reward provenance are immutable.
        // Older UI snapshots may omit additive metadata or hidden records.
        for old in data["tasks"]
            .as_array()
            .ok_or("无效任务列表")?
            .iter()
            .filter(|t| t.get("exercise").is_some())
        {
            if let Some(task) = tasks.iter_mut().find(|t| t["id"] == old["id"]) {
                if task["exercise"] != old["exercise"]
                    || task["done"] != old["done"]
                    || task["plan"] != old["plan"]
                    || task["deleted"] != old["deleted"]
                {
                    return Err("完整运动记录不可改写".into());
                }
                for field in ["exerciseReward", "exerciseLocal"] {
                    if let Some(value) = old.get(field) {
                        task[field] = value.clone();
                    }
                }
            } else {
                tasks.push(old.clone());
            }
        }
        task_sync::queue(db, data, day, &mut tasks, &library)?;
        let old = data["tasks"].as_array().ok_or("存档缺少任务列表")?;
        let previous: std::collections::HashMap<_, _> = old
            .iter()
            .filter_map(|t| t["id"].as_str().map(|id| (id, t)))
            .collect();
        let mut ids = std::collections::HashSet::new();
        for task in &tasks {
            let id = task["id"].as_str().ok_or("无效任务")?;
            if id.is_empty() || !ids.insert(id) {
                return Err("任务标识不能为空或重复".into());
            }
            let before = previous.get(id).copied();
            if task["done"].is_string()
                && task["deleted"] != true
                && before.is_some_and(|t| t["done"].is_null())
            {
                completed = true;
            }
            if before != Some(task) {
                let event = Uuid::new_v4().to_string();
                let date = task["done"].as_str().unwrap_or(day);
                Self::append(db, &event, date, "task", task)?;
                crate::ledger::task(db, &event, before, task)?;
            }
        }
        if !library["skills"].is_array() {
            return Err("无效技能库".into());
        }
        if data["library"] != library {
            Self::append(db, &Uuid::new_v4().to_string(), day, "library", &library)?;
            data["library"] = library;
        }

        data["tasks"] = Value::Array(tasks);
        Ok(completed)
    }

    // Read, apply and settle under one SQLite writer lock, even across processes.
    pub fn edit_tasks(
        &self,
        day: &str,
        request: Option<(&str, &Value)>,
        edit: impl FnOnce(&mut Vec<Value>, &mut Value) -> Result<Value>,
    ) -> Result<Value> {
        let mut result = Value::Null;
        self.update(|data, db| {
            if let Some((id, command)) = request {
                use rusqlite::OptionalExtension;
                let prior: Option<String> = db
                    .query_row(
                        "SELECT payload FROM events WHERE id=?",
                        [format!("cli/{id}")],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(err)?;
                if let Some(text) = prior {
                    let saved: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
                    if saved["command"] != *command {
                        return Err("请求标识已用于其他操作".into());
                    }
                    result = saved["result"].clone();
                    result["replayed"] = json!(true);
                    return Ok(());
                }
            }
            let mut tasks = data["tasks"].as_array().ok_or("存档缺少任务列表")?.clone();
            let mut library = data.get("library").cloned().unwrap_or(json!({"skills":[]}));
            let original = library.clone();
            result = edit(&mut tasks, &mut library)?;
            if Some(&tasks) != data["tasks"].as_array() || library != original {
                let completed = Self::write_tasks(data, db, day, tasks, library)?;
                let (seq, count) = Self::revision(db)?;
                let marker = json!([seq + 1, count + u64::from(completed)]);
                db.execute(
                    "INSERT OR REPLACE INTO device VALUES('cli',?)",
                    [marker.to_string()],
                )
                .map_err(err)?;
            }
            if let Some((id, command)) = request {
                Self::append(
                    db,
                    &format!("cli/{id}"),
                    day,
                    "cli",
                    &json!({"command":command,"result":result}),
                )?;
            }
            Ok(())
        })?;
        Ok(result)
    }

    pub fn save_room(
        &self,
        tasks: Vec<Value>,
        name: String,
        sound: bool,
        volume: u8,
        library: Value,
        revision: u64,
    ) -> Result<bool> {
        self.save_room_receipt(tasks, name, sound, volume, library, revision)
            .map(|(completed, _)| completed)
    }

    /// Return only ledger rows written by this successful local transaction.
    pub fn save_room_receipt(
        &self,
        tasks: Vec<Value>,
        name: String,
        sound: bool,
        volume: u8,
        library: Value,
        revision: u64,
    ) -> Result<(bool, Vec<Value>)> {
        let mut completed = false;
        let mut receipt = Vec::new();
        self.update(|data, db| {
            let cursor: i64 = db
                .query_row("SELECT COALESCE(MAX(rowid),0) FROM grants", [], |r| {
                    r.get(0)
                })
                .map_err(err)?;
            let day = Local::now().date_naive().to_string();
            if Self::revision(db)?.0 != revision {
                return Err("STALE_ROOM".into());
            }
            completed = Self::write_tasks(data, db, &day, tasks, library)?;
            receipt = crate::ledger::read(db, cursor)?;
            if data["name"] != name {
                Self::append(db, &Uuid::new_v4().to_string(), &day, "name", &json!(name))?;
            }
            data["name"] = json!(name);
            let prefs = json!({"sound":sound,"musicVolume":volume.min(100)});
            db.execute(
                "INSERT OR REPLACE INTO device VALUES('sound',?)",
                [prefs.to_string()],
            )
            .map_err(err)?;
            Ok(())
        })?;
        Ok((completed, receipt))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn gift_survives_interruption_skip_correction_and_other_days() {
        for skip in [true, false] {
            let path = std::env::temp_dir().join(format!("gift-{}.sqlite3", Uuid::new_v4()));
            let store = Store::open(&path).unwrap();
            let today = "2026-12-28";
            for i in 1..=8 {
                store.water(&i.to_string(), today, 1).unwrap();
            }
            let mut gift = store.snapshot().unwrap()["souvenir"].clone();
            assert_eq!(gift["status"], "pending");
            assert_eq!(gift["memory"]["day"], today);
            drop(store);
            let store = Store::open(&path).unwrap();
            assert_eq!(store.snapshot().unwrap()["souvenir"], gift);
            assert!(store.present("invalid", false).is_err());
            store.present("8", skip).unwrap();
            store.present("8", !skip).unwrap();
            gift["status"] = json!(if skip { "skipped" } else { "seen" });
            store.water("undo", today, -1).unwrap();
            store.water("redo", today, 1).unwrap();
            for i in 1..=8 {
                store.water(&format!("next-{i}"), "2026-12-29", 1).unwrap();
            }
            assert_eq!(store.snapshot().unwrap()["souvenir"], gift);
            assert_eq!(store.grants(0).unwrap().len(), 18);
            drop(store);
            std::fs::remove_file(path).unwrap();
        }
    }
    #[test]
    fn pet_count_matches_drinks_undo_and_rollover() {
        let store = Store::open(Path::new(":memory:")).unwrap();
        let key = "2026-12-28";
        let day = key.parse::<chrono::NaiveDate>().unwrap();
        assert_eq!(store.cups(day).unwrap(), 0);
        store.water("a", key, 1).unwrap();
        store.water("b", key, 1).unwrap();
        store.water("c", key, -1).unwrap();
        assert_eq!(store.cups(day).unwrap(), 1);
        assert_eq!(store.cups(day.succ_opt().unwrap()).unwrap(), 0);
    }

    #[test]
    fn only_newly_completed_tasks_celebrate() {
        let store = Store::open(Path::new(":memory:")).unwrap();
        let save = |task: Value| {
            store
                .save_room(vec![task], "小满".into(), true, 30, json!({"skills":[]}), 0)
                .unwrap()
        };
        let mut task = json!({"id":"a","done":null});
        assert!(!save(task.clone()));
        task["done"] = json!("2026-12-28");
        assert!(save(task.clone()));
        assert!(!save(task.clone()));
        task["title"] = json!("rename");
        assert!(!save(task.clone()));
        task["done"] = Value::Null;
        assert!(!save(task));
    }

    #[test]
    fn local_room_receipt_excludes_history_retries_and_failed_transactions() {
        let store = Store::open(Path::new(":memory:")).unwrap();
        store.water("water", "2026-12-30", 1).unwrap();
        let save = |tasks| {
            store.save_room_receipt(tasks, "小满".into(), true, 30, json!({"skills":[]}), 0)
        };
        let task = json!({"id":"local","title":"读书","created":"2026-12-30","done":"2026-12-30"});
        let (_, receipt) = save(vec![task.clone()]).unwrap();
        assert_eq!(receipt.len(), 1);
        assert_eq!(receipt[0]["source"], "task/2026-12-30/local");
        assert!(save(vec![task.clone()]).unwrap().1.is_empty());
        assert!(save(vec![task, json!({})]).is_err());
        assert_eq!(store.grants(0).unwrap().len(), 2);
    }

    #[test]
    fn reopen_preserves_progress_and_rolls_back_invalid_edits() {
        let path = std::env::temp_dir().join(format!("poke-life-{}.sqlite3", Uuid::new_v4()));
        let task = json!({"id":"t1","title":"看书","done":"2026-12-28"});
        {
            let store = Store::open(&path).unwrap();
            store
                .save_room(
                    vec![task.clone()],
                    "满满".into(),
                    false,
                    25,
                    json!({"skills":[]}),
                    0,
                )
                .unwrap();
            store.water("a", "2026-12-28", 1).unwrap();
            store.water("b", "2026-12-28", 1).unwrap();
            store.water("c", "2026-12-28", -1).unwrap();
            let invalid = vec![json!({"id":"t2"}), json!({})];
            assert!(store
                .save_room(invalid, "新名字".into(), true, 0, json!({"skills":[]}), 0)
                .is_err());
        }
        {
            let store = Store::open(&path).unwrap();
            let s = store.snapshot().unwrap();
            assert_eq!(s["tasks"], json!([task]));
            assert_eq!(s["days"]["2026-12-28"]["cups"], 1);
            assert_eq!(s["name"], "满满");
            assert_eq!(s["musicVolume"], 25);
            let db = store.0.lock().unwrap();
            let events: i64 = db
                .query_row("SELECT count(*) FROM events", [], |r| r.get(0))
                .unwrap();
            assert_eq!(events, 6);
        }
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn independent_devices_and_retry_safe_drinks() {
        let a = Store::open(Path::new(":memory:")).unwrap();
        let b = Store::open(Path::new(":memory:")).unwrap();
        for _ in 0..2 {
            assert_eq!(a.water("d1", "2026-12-28", 1).unwrap(), 1)
        }
        assert_eq!(a.water("d2", "2026-12-29", -1).unwrap(), 0);
        a.save_room(
            vec![json!({"id":"t1","title":"读书"})],
            "小满".into(),
            false,
            7,
            json!({"skills":[]}),
            0,
        )
        .unwrap();
        let s = a.snapshot().unwrap();
        assert_eq!(s["days"]["2026-12-28"]["cups"], 1);
        assert_eq!(s["musicVolume"], 7);
        assert_eq!(b.snapshot().unwrap()["days"], json!({}));
        assert_eq!(b.snapshot().unwrap()["musicVolume"], 30);
        let db = a.0.lock().unwrap();
        assert_eq!(
            db.query_row("SELECT count(*) FROM events", [], |r| r.get::<_, i32>(0))
                .unwrap(),
            3
        );
    }
}
