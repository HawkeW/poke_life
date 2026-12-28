//! Local operations and outbox share the same SQLite transaction. An event stays
//! pending until its exact echo arrives in the ordered stream, even after a POST.
use super::*;
use life_core::{Action, Day, Event, Gift};
use life_sync::{Batch, Binding, Page, Session, LIMIT};
use rusqlite::OptionalExtension;
use serde::{de::DeserializeOwned, Serialize};
use std::collections::BTreeMap;

pub(super) fn prepare(db: &Connection) -> Result<()> {
    db.execute_batch(
        "CREATE TABLE IF NOT EXISTS water_ops(
        id TEXT PRIMARY KEY, day TEXT NOT NULL, body TEXT NOT NULL, seq INTEGER UNIQUE);
        CREATE INDEX IF NOT EXISTS water_day ON water_ops(day,seq);",
    )
    .map_err(err)
}
fn decode<T: DeserializeOwned>(s: &str) -> Result<T> {
    serde_json::from_str(s).map_err(|e| e.to_string())
}
fn put(db: &Connection, key: &str, value: impl Serialize) -> Result<()> {
    let body = serde_json::to_string(&value).map_err(|e| e.to_string())?;
    db.execute(
        "INSERT OR REPLACE INTO device VALUES(?,?)",
        params![key, body],
    )
    .map_err(err)?;
    Ok(())
}
fn cursor(db: &Connection) -> Result<u64> {
    db.query_row("SELECT COALESCE(MAX(seq),0) FROM water_ops", [], |r| {
        r.get(0)
    })
    .map_err(err)
}
fn day_state(db: &Connection, day: &str, confirmed: bool) -> Result<Day> {
    let mut stmt = db
        .prepare(
            "SELECT body FROM water_ops WHERE day=? AND (seq IS NOT NULL OR ?)
        ORDER BY seq IS NULL,seq,rowid",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map(params![day, !confirmed], |r| r.get::<_, String>(0))
        .map_err(err)?;
    let mut state = Day::default();
    for row in rows {
        state.apply(&decode(&row.map_err(err)?)?, &mut None);
    }
    Ok(state)
}
fn queue(db: &Connection, event: Event) -> Result<()> {
    db.execute(
        "INSERT INTO water_ops(id,day,body) VALUES(?,?,?)",
        params![
            event.id.to_string(),
            event.day.to_string(),
            json!(event).to_string()
        ],
    )
    .map_err(err)?;
    Ok(())
}
pub(super) fn queue_water(
    db: &Connection,
    id: &str,
    day: &str,
    delta: i32,
    target: Option<Uuid>,
) -> Result<bool> {
    if Store::get(db, "binding")?.is_none() {
        return Ok(true);
    }
    let action = if delta > 0 {
        Action::Drink
    } else {
        let state = day_state(db, day, false)?;
        let Some(key) = target.or_else(|| state.active.last().copied()) else {
            // A pre-binding cup is local only.
            return Ok(true);
        };
        if !state.active.contains(&key) {
            return Ok(false);
        }
        Action::Undo(key)
    };
    queue(
        db,
        Event {
            id: id.parse().map_err(|_| "无效打卡标识")?,
            day: day.parse().map_err(|_| "无效日期")?,
            at: Local::now().fixed_offset(),
            action,
        },
    )?;
    Ok(true)
}
pub(super) fn queue_presentation(db: &Connection, gift: &Value, skip: bool) -> Result<()> {
    if Store::get(db, "binding")?.is_none() || Store::get(db, "legacyGift")?.is_some() {
        return Ok(());
    }
    queue(
        db,
        Event {
            id: Uuid::new_v4(),
            day: decode(&gift["memory"]["day"].to_string())?,
            at: Local::now().fixed_offset(),
            action: Action::Present {
                skip,
                grant: Some(decode(&gift["grant"].to_string())?),
            },
        },
    )
}

impl Store {
    pub fn binding(&self) -> Result<Option<Binding>> {
        self.device("binding")?
            .map(|v| decode(&v.to_string()))
            .transpose()
    }
    pub fn bind(&self, server: String, session: Session) -> Result<()> {
        self.update(|data, db| {
            if let Some(value) = Self::get(db, "binding")? {
                let old: Binding = decode(&value.to_string())?;
                if old.account != session.account || old.server != server {
                    return Err("本机存档已绑定其他账号或服务".into());
                }
            } else {
                if !data["souvenir"].is_null() {
                    put(db, "legacyGift", true)?;
                }
                db.execute_batch("PRAGMA user_version=3;").map_err(err)?;
            }
            put(
                db,
                "binding",
                Binding {
                    server,
                    account: session.account,
                    username: session.username.clone(),
                    session: Some(session),
                },
            )
        })?;
        Ok(())
    }
    pub fn disconnect(&self, device: Uuid) -> Result<()> {
        self.update(|_, db| {
            if let Some(v) = Self::get(db, "binding")? {
                let mut b: Binding = decode(&v.to_string())?;
                if b.session.as_ref().is_some_and(|s| s.device == device) {
                    b.session = None;
                    put(db, "binding", b)?;
                }
            }
            Ok(())
        })?;
        Ok(())
    }
    pub fn pending(&self) -> Result<u64> {
        let db = self.0.lock().map_err(|e| e.to_string())?;
        db.query_row(
            "SELECT COUNT(*) FROM water_ops WHERE seq IS NULL",
            [],
            |r| r.get(0),
        )
        .map_err(err)
    }
    pub fn batch(&self) -> Result<Batch> {
        let db = self.0.lock().map_err(|e| e.to_string())?;
        let mut stmt = db
            .prepare("SELECT body FROM water_ops WHERE seq IS NULL ORDER BY rowid LIMIT ?")
            .map_err(err)?;
        let mut events = Vec::new();
        for row in stmt
            .query_map([LIMIT], |r| r.get::<_, String>(0))
            .map_err(err)?
        {
            events.push(decode(&row.map_err(err)?)?);
        }
        Ok(Batch {
            cursor: cursor(&db)?,
            events,
        })
    }

    pub fn receive(&self, device: Uuid, page: &Page) -> Result<bool> {
        if page.changes.is_empty() {
            return Ok(false);
        }
        if page.changes.len() > LIMIT {
            return Err("同步数据超出范围".into());
        }
        let mut changed = false;
        self.update(|data, db| {
            changed = merge(db, data, device, page)?;
            Ok(())
        })?;
        Ok(changed)
    }
}

fn merge(db: &Connection, data: &mut Value, device: Uuid, page: &Page) -> Result<bool> {
    let mut changed = false;
    let binding: Binding = decode(&Store::get(db, "binding")?.ok_or("尚未连接")?.to_string())?;
    if binding.session.map(|s| s.device) != Some(device) {
        return Err("设备授权已变更".into());
    }
    let mut seq = cursor(db)?;
    let mut states = BTreeMap::new();
    let mut gift: Option<Gift> = decode(
        &Store::get(db, "syncGift")?
            .unwrap_or(Value::Null)
            .to_string(),
    )?;
    for change in &page.changes {
        if change.seq <= seq {
            continue;
        }
        if change.seq != seq + 1 {
            return Err("同步序号不连续".into());
        }
        let event = &change.event;
        let day = event.day.to_string();
        let id = event.id.to_string();
        let existing: Option<String> = db
            .query_row("SELECT body FROM water_ops WHERE id=?", [&id], |r| r.get(0))
            .optional()
            .map_err(err)?;
        let state = match states.entry(day.clone()) {
            std::collections::btree_map::Entry::Occupied(e) => e.into_mut(),
            std::collections::btree_map::Entry::Vacant(e) => e.insert(day_state(db, &day, true)?),
        };
        state.apply(event, &mut gift);
        if state.count() != change.cups || state.totals() != change.xp || gift != change.gift {
            return Err("两端结算规则不一致".into());
        }
        if let Some(body) = existing {
            if decode::<Event>(&body)? != *event {
                return Err("同步事件冲突".into());
            }
            db.execute(
                "UPDATE water_ops SET seq=? WHERE id=? AND seq IS NULL",
                params![change.seq, id],
            )
            .map_err(err)?;
        } else {
            let before = day_state(db, &day, false)?.count();
            db.execute(
                "INSERT INTO water_ops VALUES(?,?,?,?)",
                params![id, day, json!(event).to_string(), change.seq],
            )
            .map_err(err)?;
            let delta = day_state(db, &day, false)?.count() - before;
            let source = id;
            db.execute(
                "INSERT INTO events VALUES(?,?,?,?,?)",
                params![
                    source,
                    event.at.to_rfc3339(),
                    day,
                    "water-sync",
                    json!(event.action).to_string()
                ],
            )
            .map_err(err)?;
            if delta != 0 {
                let cups = data["days"][&day]["cups"].as_i64().unwrap_or(0);
                crate::ledger::water(db, &source, &day, cups, cups + delta)?;
                data["days"][&day]["cups"] = json!(cups + delta);
                changed = true;
            }
        }
        seq = change.seq;
    }
    put(db, "syncGift", &gift)?;
    if let Some(g) = gift.filter(|g| {
        g.earned && (data["souvenir"].is_null() || data["souvenir"]["rule"] == "first-eight/1")
    }) {
        if Store::get(db, "legacyGift")?.is_some() {
            return Ok(changed);
        }
        let old = &data["souvenir"];
        let status = match g.skipped {
            Some(true) => "skipped",
            Some(false) => "seen",
            None => old["status"].as_str().unwrap_or("pending"),
        };
        let gift = json!({"grant":g.grant,"status":status,"rule":"first-eight/1",
                    "memory":{"day":g.day,"id":Uuid::new_v5(&g.grant,b"memory")},
                    "item":{"id":Uuid::new_v5(&g.grant,b"item"),"kind":"water-drop","position":"office/desk"}});
        if *old != gift {
            data["souvenir"] = gift;
            changed = true;
        }
    }
    Ok(changed)
}
