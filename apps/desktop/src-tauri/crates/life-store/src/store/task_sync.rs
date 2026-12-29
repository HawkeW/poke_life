use super::*;
use life_core::tasks::{TaskEvent, TaskOp, TaskWorld};
use life_sync::{TaskBatch, TaskPage, LIMIT};
use rusqlite::OptionalExtension;

pub(super) fn prepare(db: &Connection) -> Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS task_ops(id TEXT PRIMARY KEY,body TEXT NOT NULL,seq INTEGER UNIQUE);").map_err(err)
}
fn world(db: &Connection, key: &str) -> Result<TaskWorld> {
    let raw = Store::get(db, key)?;
    if raw.as_ref().is_some_and(|v| v.get("records").is_none()) {
        let mut state = TaskWorld::default();
        let mut stmt = db
            .prepare("SELECT body FROM task_ops WHERE seq IS NOT NULL ORDER BY seq")
            .map_err(err)?;
        for row in stmt.query_map([], |r| r.get::<_, String>(0)).map_err(err)? {
            state.apply(
                &serde_json::from_str::<TaskEvent>(&row.map_err(err)?)
                    .map_err(|e| e.to_string())?,
            )?;
        }
        if key == "taskProjected" {
            replay_pending(db, &mut state)?;
        }
        return Ok(state);
    }
    raw.map(serde_json::from_value)
        .transpose()
        .map_err(|e| e.to_string())
        .map(|v| v.unwrap_or_default())
}
fn put(db: &Connection, key: &str, value: impl serde::Serialize) -> Result<()> {
    db.execute(
        "INSERT OR REPLACE INTO device VALUES(?,?)",
        params![
            key,
            serde_json::to_string(&value).map_err(|e| e.to_string())?
        ],
    )
    .map_err(err)?;
    Ok(())
}
fn cursor(db: &Connection) -> Result<u64> {
    db.query_row("SELECT COALESCE(MAX(seq),0) FROM task_ops", [], |r| {
        r.get(0)
    })
    .map_err(err)
}
fn emit(db: &Connection, state: &mut TaskWorld, day: &str, action: TaskOp) -> Result<()> {
    let event = TaskEvent {
        id: Uuid::new_v4(),
        day: day.parse().map_err(|_| "无效日期")?,
        at: Local::now().fixed_offset(),
        action,
    };
    state.apply(&event)?;
    db.execute(
        "INSERT INTO task_ops(id,body) VALUES(?,?)",
        params![event.id.to_string(), json!(event).to_string()],
    )
    .map_err(err)?;
    db.execute_batch("PRAGMA user_version=5;").map_err(err)
}
fn correct(
    db: &Connection,
    state: &mut TaskWorld,
    day: &str,
    id: &str,
    mut amount: i64,
) -> Result<()> {
    let records: Vec<_> = state
        .records
        .iter()
        .rev()
        .filter(|r| r.task == id && r.value > 0)
        .cloned()
        .collect();
    for record in records {
        let remove = amount.min(record.value);
        emit(
            db,
            state,
            day,
            TaskOp::Correct {
                id: id.into(),
                target: record.id,
                value: record.value - remove,
            },
        )?;
        amount -= remove;
        if amount == 0 {
            return Ok(());
        }
    }
    Err("找不到待更正的原始进度记录".into())
}
fn differences(
    db: &Connection,
    state: &mut TaskWorld,
    day: &str,
    before: &Value,
    after: &Value,
) -> Result<()> {
    let id = after["id"].as_str().ok_or("无效任务标识")?.to_owned();
    if before["title"] != after["title"] {
        emit(
            db,
            state,
            day,
            TaskOp::Rename {
                id: id.clone(),
                title: after["title"].as_str().ok_or("无效任务名")?.into(),
            },
        )?;
    }
    if before["deleted"].as_bool().unwrap_or(false) != after["deleted"].as_bool().unwrap_or(false) {
        emit(
            db,
            state,
            day,
            TaskOp::Delete {
                id: id.clone(),
                deleted: after["deleted"] == true,
            },
        )?;
    }
    if after["plan"].is_object() {
        let mut a = before["plan"].clone();
        let mut b = after["plan"].clone();
        a.as_object_mut().ok_or("无效任务配置")?.remove("value");
        b.as_object_mut().ok_or("无效任务配置")?.remove("value");
        if a != b {
            return Err("已同步任务的目标和奖励配置不可修改，请创建新任务".into());
        }
        let delta = after["plan"]["value"].as_i64().ok_or("无效进度")?
            - before["plan"]["value"].as_i64().ok_or("无效进度")?;
        if delta != 0 {
            if delta < 0 {
                correct(db, state, day, &id, -delta)?;
            } else if after["plan"]["mode"] == "check" {
                emit(
                    db,
                    state,
                    day,
                    TaskOp::Complete {
                        id,
                        done: after["plan"]["value"] != 0,
                    },
                )?;
            } else {
                emit(db, state, day, TaskOp::Progress { id, delta })?;
            }
        }
    } else if before["done"] != after["done"] {
        if after["done"].is_null() {
            correct(db, state, day, &id, 1)?;
        } else {
            emit(
                db,
                state,
                day,
                TaskOp::Complete {
                    id,
                    done: !after["done"].is_null(),
                },
            )?;
        }
    }
    Ok(())
}
pub(super) fn queue(
    db: &Connection,
    data: &Value,
    day: &str,
    tasks: &mut [Value],
    library: &Value,
) -> Result<()> {
    if Store::get(db, "binding")?.is_none() {
        return Ok(());
    }
    let mut state = world(db, "taskProjected")?;
    for (field, op) in [
        ("skills", TaskOp::Skill as fn(Value) -> TaskOp),
        ("templates", TaskOp::Template),
    ] {
        for item in library[field].as_array().unwrap_or(&Vec::new()) {
            let key = if field == "skills" { "id" } else { "title" };
            let old = data["library"][field]
                .as_array()
                .and_then(|items| items.iter().find(|x| x[key] == item[key]));
            if old != Some(item) {
                emit(db, &mut state, day, op(item.clone()))?;
            }
        }
    }
    let old = data["tasks"].as_array().ok_or("无效任务列表")?;
    for task in tasks {
        if task["exerciseLocal"] == true {
            continue;
        }
        let id = task["id"].as_str().ok_or("无效任务标识")?.to_owned();
        let previous = old.iter().find(|t| t["id"] == id);
        if let Some(previous) = previous {
            if state.tasks.contains_key(&id) {
                differences(db, &mut state, day, previous, task)?;
            }
        } else {
            life_core::tasks::validate_task(task)?;
            if life_core::tasks::task_key(task)? != id {
                return Err("日常任务标识需要按系列和日期生成".into());
            }
            // Referenced pre-existing skills may be reused, without uploading history.
            if let Some(xp) = task["plan"]["xp"].as_object() {
                for key in xp.keys() {
                    if let Some(skill) = key.strip_prefix("skill/") {
                        if !state.skills.contains_key(skill) {
                            if let Some(item) = library["skills"]
                                .as_array()
                                .and_then(|items| items.iter().find(|x| x["id"] == skill))
                            {
                                emit(db, &mut state, day, TaskOp::Skill(item.clone()))?;
                            }
                        }
                    }
                }
            }
            let mut base = task.clone();
            base["done"] = Value::Null;
            if base["plan"].is_object() {
                base["plan"]["value"] = json!(0);
            }
            emit(db, &mut state, day, TaskOp::Create(base.clone()))?;
            differences(db, &mut state, day, &base, task)?;
        }
        if let Some(current) = state.tasks.get(&id) {
            *task = current.clone();
        }
    }
    put(db, "taskProjected", state)
}
fn replay_pending(db: &Connection, state: &mut TaskWorld) -> Result<()> {
    let mut stmt = db
        .prepare("SELECT body FROM task_ops WHERE seq IS NULL ORDER BY rowid")
        .map_err(err)?;
    for row in stmt.query_map([], |r| r.get::<_, String>(0)).map_err(err)? {
        let event: TaskEvent =
            serde_json::from_str(&row.map_err(err)?).map_err(|e| e.to_string())?;
        state.apply(&event)?;
    }
    Ok(())
}
fn materialize(db: &Connection, data: &mut Value, state: &TaskWorld) -> Result<bool> {
    let tasks = data["tasks"].as_array_mut().ok_or("无效任务列表")?;
    let mut changed = false;
    for task in state.tasks.values() {
        let index = tasks.iter().position(|t| t["id"] == task["id"]);
        let previous = index.map(|i| &tasks[i]);
        if previous == Some(task) {
            continue;
        }
        let event = Uuid::new_v4().to_string();
        let day = task["done"]
            .as_str()
            .or_else(|| task["created"].as_str())
            .ok_or("无效日期")?;
        Store::append(db, &event, day, "task-sync", task)?;
        crate::ledger::task(db, &event, previous, task)?;
        if let Some(i) = index {
            tasks[i] = task.clone();
        } else {
            tasks.push(task.clone());
        }
        changed = true;
    }
    if !data["library"].is_object() {
        data["library"] = json!({"skills":[]});
    }
    for (field, values, key) in [
        ("skills", &state.skills, "id"),
        ("templates", &state.templates, "title"),
    ] {
        if values.is_empty() {
            continue;
        }
        if !data["library"][field].is_array() {
            data["library"][field] = json!([]);
        }
        let items = data["library"][field].as_array_mut().ok_or("无效技能库")?;
        for value in values.values() {
            if let Some(i) = items.iter().position(|x| x[key] == value[key]) {
                if items[i] != *value {
                    items[i] = value.clone();
                    changed = true;
                }
            } else {
                items.push(value.clone());
                changed = true;
            }
        }
    }
    if changed {
        let (revision, count) = Store::revision(db)?;
        put(db, "cli", json!([revision + 1, count]))?;
    }
    Ok(changed)
}
impl Store {
    pub fn task_pending(&self) -> Result<u64> {
        let db = self.0.lock().map_err(|e| e.to_string())?;
        db.query_row("SELECT COUNT(*) FROM task_ops WHERE seq IS NULL", [], |r| {
            r.get(0)
        })
        .map_err(err)
    }
    pub fn task_batch(&self) -> Result<TaskBatch> {
        let db = self.0.lock().map_err(|e| e.to_string())?;
        let mut events = Vec::new();
        let mut bytes = 0;
        let mut stmt = db
            .prepare("SELECT body FROM task_ops WHERE seq IS NULL ORDER BY rowid LIMIT ?")
            .map_err(err)?;
        for row in stmt
            .query_map([LIMIT], |r| r.get::<_, String>(0))
            .map_err(err)?
        {
            let body = row.map_err(err)?;
            if bytes + body.len() > 48 * 1024 && !events.is_empty() {
                break;
            }
            bytes += body.len();
            events.push(serde_json::from_str(&body).map_err(|e| e.to_string())?);
        }
        Ok(TaskBatch {
            cursor: cursor(&db)?,
            events,
        })
    }
    pub fn receive_tasks(&self, device: Uuid, page: &TaskPage) -> Result<bool> {
        if page.changes.len() > LIMIT {
            return Err("同步数据超出范围".into());
        }
        if page.changes.is_empty() {
            return Ok(false);
        }
        let mut changed = false;
        self.update(|data, db| {
            let binding: life_sync::Binding =
                serde_json::from_value(Store::get(db, "binding")?.ok_or("尚未连接")?)
                    .map_err(|e| e.to_string())?;
            if binding.session.map(|s| s.device) != Some(device) {
                return Err("设备授权已变更".into());
            }
            let mut state = world(db, "taskConfirmed")?;
            let mut seq = cursor(db)?;
            for change in &page.changes {
                if change.seq <= seq {
                    continue;
                }
                if change.seq != seq + 1 {
                    return Err("同步序号不连续".into());
                }
                if state.apply(&change.event)? != change.result {
                    return Err("两端任务规则不一致".into());
                }
                if life_core::tasks::settlement(&change.result)? != change.xp {
                    return Err("两端任务结算不一致".into());
                }
                let id = change.event.id.to_string();
                let prior: Option<String> = db
                    .query_row("SELECT body FROM task_ops WHERE id=?", [&id], |r| r.get(0))
                    .optional()
                    .map_err(err)?;
                if let Some(body) = prior {
                    if serde_json::from_str::<TaskEvent>(&body).map_err(|e| e.to_string())?
                        != change.event
                    {
                        return Err("同步事件冲突".into());
                    }
                    db.execute(
                        "UPDATE task_ops SET seq=? WHERE id=?",
                        params![change.seq, id],
                    )
                    .map_err(err)?;
                } else {
                    db.execute(
                        "INSERT INTO task_ops VALUES(?,?,?)",
                        params![id, json!(change.event).to_string(), change.seq],
                    )
                    .map_err(err)?;
                }
                seq = change.seq;
            }
            put(db, "taskConfirmed", &state)?;
            replay_pending(db, &mut state)?;
            changed = materialize(db, data, &state)?;
            put(db, "taskProjected", state)?;
            db.execute_batch("PRAGMA user_version=5;").map_err(err)
        })?;
        Ok(changed)
    }
}
