use super::*;
use rusqlite::{OpenFlags, MAIN_DB};
const WORLD_KEYS: [&str; 7] = [
    "exerciseScope",
    "binding",
    "syncGift",
    "legacyGift",
    "taskConfirmed",
    "taskProjected",
    "cli",
];
const MAX_BYTES: u64 = 64 * 1024 * 1024;
fn invalid() -> String {
    "备份格式无效或来自不支持的版本".into()
}
fn date(value: &Value) -> bool {
    value
        .as_str()
        .is_some_and(|s| s.len() == 10 && s.parse::<chrono::NaiveDate>().is_ok())
}
fn inspect(path: &Path) -> Result<()> {
    if std::fs::metadata(path).map_err(|e| e.to_string())?.len() > MAX_BYTES {
        return Err("备份不能超过 64 MiB".into());
    }
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(err)?;
    let mut stmt = db
        .prepare("SELECT type,name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%'")
        .map_err(err)?;
    let objects = stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })
        .map_err(err)?;
    for object in objects {
        let (kind, name, sql) = object.map_err(err)?;
        if !matches!(kind.as_str(), "table" | "index")
            || sql.to_uppercase().contains("VIRTUAL")
            || kind == "table"
                && ![
                    "events",
                    "snapshot",
                    "device",
                    "grants",
                    "water_ops",
                    "task_ops",
                ]
                .contains(&name.as_str())
        {
            return Err(invalid());
        }
    }
    let check: String = db
        .query_row("PRAGMA quick_check", [], |r| r.get(0))
        .map_err(err)?;
    if check != "ok" {
        return Err(invalid());
    }
    Ok(())
}
fn validate(snapshot: &Value) -> Result<()> {
    if !date(&snapshot["started"]) || !snapshot["name"].is_string() {
        return Err(invalid());
    }
    for (day, record) in snapshot["days"].as_object().ok_or_else(invalid)? {
        if !date(&json!(day)) || record["cups"].as_i64().is_none_or(|n| n < 0) {
            return Err(invalid());
        }
    }
    for task in snapshot["tasks"].as_array().ok_or_else(invalid)? {
        if task["id"].as_str().is_none_or(str::is_empty)
            || !task["title"].is_string()
            || !date(&task["created"])
            || !task["done"].is_null() && !date(&task["done"])
            || task.get("deleted").is_some_and(|v| !v.is_boolean())
        {
            return Err(invalid());
        }
        if let Some(plan) = task.get("plan") {
            if !matches!(plan["mode"].as_str(), Some("check" | "count" | "minutes"))
                || !plan["target"]
                    .as_i64()
                    .is_some_and(|v| (1..=10000).contains(&v))
                || !plan["value"]
                    .as_i64()
                    .is_some_and(|v| (0..=life_core::tasks::MAX_PROGRESS).contains(&v))
                || plan
                    .get("series")
                    .is_some_and(|v| v.as_str().is_none_or(|s| s.parse::<Uuid>().is_err()))
                || plan["xp"].as_object().is_none_or(|v| {
                    v.values()
                        .any(|n| !n.as_i64().is_some_and(|n| (0..=100000).contains(&n)))
                })
            {
                return Err(invalid());
            }
        }
    }
    if let Some(library) = snapshot.get("library") {
        let mut rules = life_core::tasks::TaskWorld::default();
        for (key, op) in [
            (
                "skills",
                life_core::tasks::TaskOp::Skill as fn(Value) -> life_core::tasks::TaskOp,
            ),
            ("templates", life_core::tasks::TaskOp::Template),
        ] {
            if key == "skills" && !library[key].is_array() {
                return Err(invalid());
            }
            if let Some(items) = library.get(key) {
                for value in items.as_array().ok_or_else(invalid)? {
                    rules.apply(&life_core::tasks::TaskEvent {
                        id: Uuid::new_v4(),
                        day: Local::now().date_naive(),
                        at: Local::now().fixed_offset(),
                        action: op(value.clone()),
                    })?;
                }
            }
        }
    }
    if let Some(g) = snapshot.get("souvenir") {
        if g["rule"] != "first-eight/1"
            || !matches!(g["status"].as_str(), Some("pending" | "seen" | "skipped"))
            || !g["grant"].is_string()
            || !date(&g["memory"]["day"])
            || g["memory"]["id"]
                .as_str()
                .is_none_or(|s| s.parse::<Uuid>().is_err())
            || g["item"]["id"]
                .as_str()
                .is_none_or(|s| s.parse::<Uuid>().is_err())
            || g["item"]["kind"] != "water-drop"
            || g["item"]["position"] != "office/desk"
        {
            return Err(invalid());
        }
    }
    for grant in snapshot["grants"].as_array().ok_or_else(invalid)? {
        if !date(&grant["day"])
            || !grant["seq"].as_i64().is_some_and(|n| n > 0)
            || ["source", "event", "at", "label", "rule"]
                .iter()
                .any(|k| !grant[k].is_string())
            || !grant["reverses"].is_null() && !grant["reverses"].is_string()
            || grant["xp"]
                .as_object()
                .is_none_or(|xp| xp.values().any(|n| !n.is_i64()))
        {
            return Err(invalid());
        }
    }
    Ok(())
}
// Sync only owns post-binding cups. Legacy migration and local-only water are
// an additive baseline, not missing server events. Older ignored targeted undos
// were logged as plain -1 without their target, so retain a conservative range.
fn validate_water(
    db: &Connection,
    snapshot: &Value,
    projected: std::collections::BTreeMap<String, life_core::Day>,
) -> Result<()> {
    let migration: i64 = db
        .query_row(
            "SELECT COALESCE(MAX(rowid),0) FROM events WHERE kind='migration'",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    let mut bounds = std::collections::BTreeMap::<String, (i64, i64)>::new();
    let mut stmt = db
        .prepare("SELECT local_day,payload FROM events WHERE kind='migration'")
        .map_err(err)?;
    for row in stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(err)?
    {
        let (day, raw) = row.map_err(err)?;
        let slot: String = serde_json::from_str(&raw).map_err(|_| invalid())?;
        if slot.starts_with(&format!("water/{day}/")) {
            let range = bounds.entry(day).or_default();
            range.0 += 1;
            range.1 += 1;
        }
    }
    let mut stmt = db.prepare("SELECT local_day,payload FROM events WHERE kind='water' AND rowid>? AND id NOT IN (SELECT id FROM water_ops)").map_err(err)?;
    for row in stmt
        .query_map([migration], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .map_err(err)?
    {
        let (day, raw) = row.map_err(err)?;
        let delta: i64 = serde_json::from_str(&raw).map_err(|_| invalid())?;
        let range = bounds.entry(day).or_default();
        match delta {
            1 => {
                range.0 += 1;
                range.1 += 1;
            }
            -1 => range.0 -= 1,
            _ => return Err(invalid()),
        }
    }
    for (day, state) in projected {
        let range = bounds.entry(day).or_default();
        range.0 += state.count();
        range.1 += state.count();
    }
    for (day, (min, max)) in bounds {
        let cups = snapshot["days"][&day]["cups"].as_i64().unwrap_or(0);
        if cups < min.max(0) || cups > max.max(0) {
            return Err("备份杯数与历史记录及待上传操作不一致".into());
        }
    }
    Ok(())
}
fn validate_candidate(candidate: &Store) -> Result<()> {
    let snapshot = candidate.snapshot()?;
    validate(&snapshot)?;
    candidate.binding()?;
    let (gift, confirmed, projected) = {
        let db = candidate.0.lock().map_err(|e| e.to_string())?;
        let mut days = std::collections::BTreeMap::<String, life_core::Day>::new();
        let mut projected_days = std::collections::BTreeMap::<String, life_core::Day>::new();
        let mut gift = None;
        let mut cursor = 0;
        let mut stmt = db
            .prepare("SELECT id,day,body,seq FROM water_ops ORDER BY seq IS NULL,seq,rowid")
            .map_err(err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, Option<u64>>(3)?,
                ))
            })
            .map_err(err)?;
        for row in rows {
            let (id, day, body, seq) = row.map_err(err)?;
            let event: life_core::Event = serde_json::from_str(&body).map_err(|_| invalid())?;
            if id != event.id.to_string() || day != event.day.to_string() {
                return Err(invalid());
            }
            projected_days
                .entry(day.clone())
                .or_default()
                .apply(&event, &mut None);
            if let Some(seq) = seq {
                if seq != cursor + 1 {
                    return Err(invalid());
                }
                cursor = seq;
                days.entry(day).or_default().apply(&event, &mut gift);
            }
        }
        validate_water(&db, &snapshot, projected_days)?;
        let mut confirmed = life_core::tasks::TaskWorld::default();
        let mut pending = Vec::new();
        let mut cursor = 0;
        let mut stmt = db
            .prepare("SELECT id,body,seq FROM task_ops ORDER BY seq IS NULL,seq,rowid")
            .map_err(err)?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<u64>>(2)?,
                ))
            })
            .map_err(err)?;
        for row in rows {
            let (id, body, seq) = row.map_err(err)?;
            let event: life_core::tasks::TaskEvent =
                serde_json::from_str(&body).map_err(|_| invalid())?;
            if id != event.id.to_string() {
                return Err(invalid());
            }
            if let Some(seq) = seq {
                if seq != cursor + 1 {
                    return Err(invalid());
                }
                cursor = seq;
                confirmed.apply(&event)?;
            } else {
                pending.push(event);
            }
        }
        let mut projected = confirmed.clone();
        for event in pending {
            projected.apply(&event)?;
        }
        for task in projected.tasks.values() {
            if snapshot["tasks"]
                .as_array()
                .ok_or_else(invalid)?
                .iter()
                .find(|t| t["id"] == task["id"])
                != Some(task)
            {
                return Err(invalid());
            }
        }
        (gift, confirmed, projected)
    };
    candidate.update(|_, db| {
        for (key, value) in [
            ("syncGift", json!(gift)),
            ("taskConfirmed", json!(confirmed)),
            ("taskProjected", json!(projected)),
        ] {
            db.execute(
                "INSERT OR REPLACE INTO device VALUES(?,?)",
                params![key, value.to_string()],
            )
            .map_err(err)?;
        }
        Ok(())
    })?;
    Ok(())
}
impl Store {
    pub fn backup(&self, path: &Path) -> Result<()> {
        if path.exists() {
            return Err("备份文件已存在，请选择新文件名".into());
        }
        {
            let db = self.0.lock().map_err(|e| e.to_string())?;
            db.backup(MAIN_DB, path, None).map_err(err)?;
        }
        let backup = Store::open(path)?;
        {
            let db = backup.0.lock().map_err(|e| e.to_string())?;
            db.execute_batch("PRAGMA secure_delete=ON;").map_err(err)?;
        }
        if let Some(binding) = backup.binding()? {
            if let Some(session) = binding.session {
                backup.disconnect(session.device)?;
            }
        }
        let db = backup.0.lock().map_err(|e| e.to_string())?;
        db.execute_batch("VACUUM;").map_err(err)?;
        Ok(())
    }
    pub fn preview_backup(path: &Path) -> Result<Value> {
        inspect(path)?;
        let copy = tempfile::NamedTempFile::new().map_err(|e| e.to_string())?;
        std::fs::copy(path, copy.path()).map_err(|e| e.to_string())?;
        let candidate = Store::open(copy.path())?;
        validate_candidate(&candidate)?;
        candidate.snapshot()
    }
    pub fn restore(&self, path: &Path) -> Result<()> {
        Self::preview_backup(path)?;
        let copy = tempfile::NamedTempFile::new().map_err(|e| e.to_string())?;
        std::fs::copy(path, copy.path()).map_err(|e| e.to_string())?;
        let candidate = Store::open(copy.path())?;
        validate_candidate(&candidate)?;
        let mut current = self.0.lock().map_err(|e| e.to_string())?;
        let old_binding = Self::get(&current, "binding")?
            .map(serde_json::from_value::<life_sync::Binding>)
            .transpose()
            .map_err(|e| e.to_string())?;
        let mut imported = candidate.binding()?;
        if let Some(old) = old_binding {
            if imported
                .as_ref()
                .is_none_or(|b| b.account != old.account || b.server != old.server)
            {
                return Err("备份属于其他账号或服务，不能覆盖本机世界".into());
            }
            imported = Some(old);
        } else if let Some(binding) = &mut imported {
            binding.session = None;
        }
        let (revision, count) = Self::revision(&current)?;
        let mut preferences = Vec::new();
        {
            let mut stmt = current
                .prepare("SELECT key,value FROM device")
                .map_err(err)?;
            for row in stmt
                .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
                .map_err(err)?
            {
                let pair = row.map_err(err)?;
                if !WORLD_KEYS.contains(&pair.0.as_str()) {
                    preferences.push(pair);
                }
            }
        }
        candidate.update(|_,db| {
            db.execute("DELETE FROM device WHERE key NOT IN ('binding','syncGift','legacyGift','taskConfirmed','taskProjected','cli','exerciseScope')",[]).map_err(err)?;
            for (key,value) in preferences {db.execute("INSERT INTO device VALUES(?,?)",params![key,value]).map_err(err)?;}
            db.execute("DELETE FROM device WHERE key='binding'",[]).map_err(err)?;
            if let Some(binding)=imported {db.execute("INSERT INTO device VALUES('binding',?)",[json!(binding).to_string()]).map_err(err)?;}
            let imported_revision=Self::revision(db)?.0;
            db.execute("INSERT OR REPLACE INTO device VALUES('cli',?)",[json!([revision.max(imported_revision)+1,count]).to_string()]).map_err(err)?;
            Ok(())
        })?;
        drop(candidate);
        current
            .restore(MAIN_DB, copy.path(), None::<fn(rusqlite::backup::Progress)>)
            .map_err(err)
    }
}
