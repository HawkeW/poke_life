//! One immutable grant per source event shared by the room and CLI.
use crate::store::{err, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};

pub fn migrate(db: &Connection, data: &Value) -> Result<()> {
    db.execute_batch(
        "
    CREATE TABLE grants (
      event TEXT PRIMARY KEY, slot TEXT NOT NULL, day TEXT NOT NULL,
      at TEXT NOT NULL, label TEXT NOT NULL, rule TEXT NOT NULL,
      xp TEXT NOT NULL, reverses TEXT UNIQUE REFERENCES grants(event)
    );
    CREATE INDEX grants_slot ON grants(slot);
    PRAGMA user_version=2;",
    )
    .map_err(err)?;
    let mut total = 0_i64;
    for (day, record) in data["days"].as_object().ok_or("无效历史日期")? {
        let count = record["cups"].as_u64().ok_or("无效历史杯数")?;
        for cup in 1..=count {
            let slot = format!("water/{day}/{cup}");
            legacy(db, &slot, day, "喝水", json!({"life":5,"健康":5}))?;
            total += 5;
        }
    }
    for task in data["tasks"].as_array().ok_or("无效历史任务")? {
        if let Some(day) = task["done"].as_str() {
            let id = task["id"].as_str().ok_or("无效历史任务")?;
            legacy(
                db,
                &format!("task/{day}/{id}"),
                day,
                task["title"].as_str().unwrap_or("待办"),
                json!({"life":15}),
            )?;
            total += 15;
        }
    }
    let levels = total / 100;
    let bonus = 10 * levels * (levels - 1);
    if bonus > 0 {
        legacy(
            db,
            "migration",
            data["started"].as_str().ok_or("缺少开始日期")?,
            "保级补差",
            json!({"life":bonus}),
        )?;
    }
    Ok(())
}

// Legacy saves have no reliable link between a completion and its original event.
fn legacy(db: &Connection, slot: &str, day: &str, label: &str, xp: Value) -> Result<()> {
    let id = format!("legacy/{slot}");
    crate::store::Store::append(db, &id, day, "migration", &json!(slot))?;
    grant(db, &id, slot, label, "v0.2", &xp)
}

pub(crate) fn grant(
    db: &Connection,
    id: &str,
    slot: &str,
    label: &str,
    rule: &str,
    xp: &Value,
) -> Result<()> {
    db.execute("INSERT INTO grants SELECT id,?2,local_day,occurred_at,?3,?4,?5,NULL FROM events WHERE id=?1",
        params![id,slot,label,rule,xp.to_string()]).map_err(err)?;
    Ok(())
}

fn reverse(db: &Connection, id: &str, slot: &str) -> Result<()> {
    let last:Option<(String,String,String,String)>=db.query_row(
        "SELECT event,label,rule,xp FROM grants WHERE slot=? AND reverses IS NULL
         AND NOT EXISTS(SELECT 1 FROM grants r WHERE r.reverses=grants.event) ORDER BY rowid DESC LIMIT 1",
        [slot],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?))).optional().map_err(err)?;
    if let Some((original, label, rule, raw)) = last {
        let mut xp: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
        for amount in xp.as_object_mut().ok_or("无效奖励")?.values_mut() {
            *amount = json!(-amount.as_i64().ok_or("无效经验")?);
        }
        db.execute("INSERT INTO grants SELECT id,?2,local_day,occurred_at,?3,?4,?5,?6 FROM events WHERE id=?1",
            params![id,slot,label,rule,xp.to_string(),original]).map_err(err)?;
    }
    Ok(())
}

pub fn water(db: &Connection, id: &str, day: &str, before: i64, after: i64) -> Result<()> {
    let cup = before.max(after);
    let slot = format!("water/{day}/{cup}");
    if after < before {
        return reverse(db, id, &slot);
    }
    let Some((life, health)) = life_core::reward(cup) else {
        return Ok(());
    };
    let label = if cup == life_core::GOAL {
        "喝水 · 八杯达标"
    } else {
        "喝水"
    };
    grant(
        db,
        id,
        &slot,
        label,
        "water/1",
        &json!({"life":life,"健康":health}),
    )
}

pub fn task(db: &Connection, id: &str, previous: Option<&Value>, task: &Value) -> Result<()> {
    let old = previous.and_then(|t| t["done"].as_str());
    let new = task["done"].as_str();
    if old == new {
        return Ok(());
    }
    let key = task["id"].as_str().ok_or("无效任务")?;
    if let Some(day) = new {
        let mut xp = json!(life_core::tasks::settlement(task)?);
        if let Some(previous_day) = old {
            let slot = format!("task/{previous_day}/{key}");
            let prior:Option<String>=db.query_row(
                "SELECT xp FROM grants WHERE slot=? AND reverses IS NULL AND NOT EXISTS(SELECT 1 FROM grants r WHERE r.reverses=grants.event) ORDER BY rowid DESC LIMIT 1",
                [&slot],|r|r.get(0)).optional().map_err(err)?;
            let Some(prior) = prior else {
                return Ok(());
            };
            // Moving the canonical completion date reallocates the original
            // reward. Keep both the original row and its linked correction.
            let correction = format!("{id}/completion-date");
            crate::store::Store::append(
                db,
                &correction,
                previous_day,
                "task-date-correction",
                &json!({"task":key,"from":previous_day,"to":day}),
            )?;
            reverse(db, &correction, &slot)?;
            xp = serde_json::from_str(&prior).map_err(|e| e.to_string())?;
        }
        grant(
            db,
            id,
            &format!("task/{day}/{key}"),
            task["title"].as_str().unwrap_or("待办"),
            "task/1",
            &xp,
        )
    } else if let Some(day) = old {
        reverse(db, id, &format!("task/{day}/{key}"))
    } else {
        Ok(())
    }
}

pub fn read(db: &Connection, after: i64) -> Result<Vec<Value>> {
    let mut stmt = db
        .prepare(
            "SELECT json_object('seq',rowid,'source',slot,'event',event,'day',day,'at',at,'label',label,
        'rule',rule,'xp',json(xp),'reverses',reverses) FROM grants WHERE rowid>? ORDER BY rowid",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([after], |r| r.get::<_, String>(0))
        .map_err(err)?;
    rows.map(|r| serde_json::from_str(&r.map_err(err)?).map_err(|e| e.to_string()))
        .collect()
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Store;
    use std::path::Path;
    const DAY: &str = "2026-12-28";
    fn total(store: &Store, key: &str) -> i64 {
        store
            .grants(0)
            .unwrap()
            .iter()
            .filter_map(|g| g["xp"][key].as_i64())
            .sum()
    }
    #[test]
    fn task_grant_is_immutable_and_reversible() {
        let store = Store::open(Path::new(":memory:")).unwrap();
        let save = |task: &Value| {
            store.save_room(
                vec![task.clone()],
                "小满".into(),
                true,
                30,
                json!({"skills":[]}),
                0,
            )
        };
        let mut t = json!({"id":"x","title":"拍日落","done":null,"plan":{"xp":{"life":30,"创造":20,"skill/photo":30}}});
        save(&t).unwrap();
        t["done"] = json!(DAY);
        assert!(save(&t).unwrap());
        t["plan"]["xp"]["life"] = json!(100);
        assert!(!save(&t).unwrap());
        assert_eq!(total(&store, "life"), 30);
        assert_eq!(total(&store, "skill/photo"), 30);
        t["done"] = Value::Null;
        save(&t).unwrap();
        assert_eq!(total(&store, "life"), 0);
        assert_eq!(total(&store, "创造"), 0);
        assert_eq!(total(&store, "skill/photo"), 0);
        t["done"] = json!(DAY);
        t["plan"]["xp"]["life"] = json!(-1);
        assert!(save(&t).is_err());
        assert!(store.snapshot().unwrap()["tasks"][0]["done"].is_null());
    }
    #[test]
    fn water_limits_retries_and_corrections() {
        let store = Store::open(Path::new(":memory:")).unwrap();
        for (i, (delta, life, health)) in [
            (1, 5, 5),
            (1, 10, 10),
            (1, 15, 15),
            (1, 20, 20),
            (1, 25, 25),
            (1, 30, 30),
            (1, 35, 35),
            (1, 50, 40),
            (1, 50, 40),
            (-1, 50, 40),
            (-1, 35, 35),
            (1, 50, 40),
        ]
        .into_iter()
        .enumerate()
        {
            for _ in 0..2 {
                store.water(&i.to_string(), DAY, delta).unwrap();
            }
            assert_eq!(
                (total(&store, "life"), total(&store, "健康")),
                (life, health)
            );
        }
        assert_eq!(store.grants(8).unwrap()[0]["reverses"], "7");
        store.water("tomorrow", "2026-12-29", 1).unwrap();
        assert_eq!(total(&store, "life"), 55);
    }
    #[test]
    fn migrates_legacy_once_including_deleted_history_and_uncapped_cups() {
        let path = std::env::temp_dir().join(format!("old-{}.sqlite3", uuid::Uuid::new_v4()));
        let tasks:Vec<_>=(0..40).map(|i|json!({"id":i.to_string(),"done":DAY,"title":"读书","created":DAY,"deleted":i==0})).collect();
        let db = Connection::open(&path).unwrap();
        db.execute_batch("PRAGMA user_version=1; CREATE TABLE snapshot(singleton INTEGER PRIMARY KEY,body TEXT NOT NULL);").unwrap();
        let body = json!({"days":{(DAY):{"cups":80}},"started":DAY,"name":"满满","tasks":tasks});
        db.execute("INSERT INTO snapshot VALUES(1,?)", [body.to_string()])
            .unwrap();
        drop(db);
        for _ in 0..2 {
            let store = Store::open(&path).unwrap();
            assert_eq!(total(&store, "life"), 1900);
            assert_eq!(total(&store, "健康"), 400);
            assert_eq!(store.snapshot().unwrap()["tasks"], json!(tasks));
        }
        let store = Store::open(&path).unwrap();
        store.water("undo", DAY, -1).unwrap();
        assert_eq!(total(&store, "life"), 1895);
        drop(store);
        std::fs::remove_file(path).unwrap();
    }
}
