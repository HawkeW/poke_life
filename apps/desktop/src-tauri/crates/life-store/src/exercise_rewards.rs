//! Reward projection from immutable completed sessions. Never synchronize grants:
//! every replica derives the same capped allocation from its visible records.
use crate::store::{err, ExerciseRecord, Result, Store};
use chrono::{DateTime, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use uuid::Uuid;

#[derive(Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
struct Marker {
    version: u8,
    at: DateTime<Utc>,
}
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Completion {
    record: ExerciseRecord,
    marker: Marker,
}
pub(crate) fn marker() -> Value {
    json!(Marker {
        version: 1,
        at: Utc::now()
    })
}
pub(crate) fn supported(action: &str) -> bool {
    matches!(action, "toe-taps" | "hand-flow" | "slow-breath")
}
fn completion(task: &Value) -> Result<Option<Completion>> {
    let Some(marker) = task.get("exerciseReward") else {
        return Ok(None);
    };
    let marker: Marker = serde_json::from_value(marker.clone()).map_err(|_| "无效运动奖励版本")?;
    let record: ExerciseRecord =
        serde_json::from_value(task["exercise"].clone()).map_err(|_| "无效运动奖励记录")?;
    record.validate()?;
    if marker.version != 1
        || !supported(&record.action)
        || task["id"] != format!("exercise/{}", record.session)
        || task["created"] != record.day.to_string()
        || task["plan"]["xp"] != json!({"life":0})
        || task["plan"]["mode"] != "check"
        || task["plan"]["target"] != 1
        || !task["done"].is_null() && task["done"] != record.day.to_string()
    {
        return Err("无效运动奖励记录".into());
    }
    if task["done"].is_null() {
        return Ok(None);
    }
    if task["plan"]["value"] != 1 {
        return Err("运动尚未完成".into());
    }
    Ok(Some(Completion { record, marker }))
}

pub(crate) fn reconcile(db: &Connection, data: &Value) -> Result<()> {
    let mut inserted = false;
    // A durable completion event also protects a private record if an older UI
    // strips the additive metadata when saving its task snapshot.
    for task in data["tasks"].as_array().ok_or("无效任务列表")? {
        let Some(done) = completion(task)? else {
            continue;
        };
        let id = format!("exercise-completion/{}", done.record.session);
        let prior: Option<String> = db
            .query_row("SELECT payload FROM events WHERE id=?", [&id], |r| r.get(0))
            .optional()
            .map_err(err)?;
        if let Some(prior) = prior {
            if serde_json::from_str::<Value>(&prior).map_err(|e| e.to_string())? != json!(done) {
                return Err("运动完成记录不可改写".into());
            }
        } else {
            Store::append(
                db,
                &id,
                &done.record.day.to_string(),
                "exercise-completion",
                &json!(done),
            )?;
            inserted = true;
        }
    }
    if !inserted {
        return Ok(());
    }
    let mut stmt = db
        .prepare("SELECT id,local_day,payload FROM events WHERE kind='exercise-completion'")
        .map_err(err)?;
    let mut records = Vec::new();
    for raw in stmt
        .query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })
        .map_err(err)?
    {
        let (id, day, raw) = raw.map_err(err)?;
        let record: Completion = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
        record.record.validate()?;
        if id != format!("exercise-completion/{}", record.record.session)
            || day != record.record.day.to_string()
            || record.marker.version != 1
            || !supported(&record.record.action)
        {
            return Err("无效运动完成流水".into());
        }
        records.push(record);
    }
    records.sort_by_key(|r| (r.record.day, r.marker.at, r.record.session));
    let mut days = BTreeMap::<_, i64>::new();
    for done in records {
        let n = days.entry(done.record.day).or_default();
        *n += 1;
        let target = life_core::reward(*n).unwrap_or((0, 0));
        let slot = format!("exercise/{}", done.record.session);
        let current: (i64, i64) = db.query_row(
            "SELECT COALESCE(SUM(json_extract(xp,'$.life')),0),COALESCE(SUM(json_extract(xp,'$.健康')),0) FROM grants WHERE slot=? AND rule='exercise/1'",
            [&slot], |r| Ok((r.get(0)?, r.get(1)?))).map_err(err)?;
        let delta = (target.0 - current.0, target.1 - current.1);
        if delta != (0, 0) {
            let id = Uuid::new_v4().to_string();
            let day = done.record.day.to_string();
            Store::append(
                db,
                &id,
                &day,
                "exercise-reconcile",
                &json!({"session":done.record.session,"from":current,"to":target}),
            )?;
            crate::ledger::grant(
                db,
                &id,
                &slot,
                &format!("运动 · {}", done.record.label),
                "exercise/1",
                &json!({"life":delta.0,"健康":delta.1}),
            )?;
        }
    }
    Ok(())
}

pub(crate) fn reward(db: &Connection, session: Uuid) -> Result<Value> {
    let slot = format!("exercise/{session}");
    db.query_row("SELECT COALESCE(SUM(json_extract(xp,'$.life')),0),COALESCE(SUM(json_extract(xp,'$.健康')),0) FROM grants WHERE slot=? AND rule='exercise/1'", params![slot], |r| Ok(json!({"life":r.get::<_, i64>(0)?,"health":r.get::<_, i64>(1)?}))).map_err(err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn record(day: &str, index: usize) -> ExerciseRecord {
        ExerciseRecord {
            session: Uuid::new_v4(),
            action: ["toe-taps", "hand-flow", "slow-breath"][index % 3].into(),
            label: "隔离奖励回归".into(),
            day: day.parse().unwrap(),
            duration: 300000,
        }
    }
    fn persist(store: &Store, record: &ExerciseRecord) {
        let origin = store.begin_exercise(record.clone()).unwrap();
        store.record_exercise(record.clone(), origin).unwrap();
    }
    fn totals(store: &Store) -> (i64, i64) {
        store.grants(0).unwrap().iter().fold((0, 0), |s, g| {
            (
                s.0 + g["xp"]["life"].as_i64().unwrap_or(0),
                s.1 + g["xp"]["健康"].as_i64().unwrap_or(0),
            )
        })
    }
    #[test]
    fn three_actions_share_eight_rewards_water_is_separate_and_next_day_resets() {
        let store = Store::open(Path::new(":memory:")).unwrap();
        let mut ui_fixtures = Vec::new();
        for n in 0..9 {
            let mut r = record("2026-12-29", n);
            r.duration = 20000;
            r.label = ["坐姿勾脚尖", "握拳 · 张手", "呼吸放松"][n % 3].into();
            let before = store.snapshot().unwrap();
            persist(&store, &r);
            if [0, 7, 8].contains(&n) {
                ui_fixtures.push(json!({"round":n+1,"record":r,"origin":store.begin_exercise(r.clone()).unwrap(),"before":before,"after":store.snapshot().unwrap()}));
            }
            let expected = life_core::reward(n as i64 + 1).unwrap_or((0, 0));
            assert_eq!(
                store.exercise_reward(r.session).unwrap(),
                json!({"life":expected.0,"health":expected.1})
            );
            let grants = store.grants(0).unwrap();
            persist(&store, &r);
            assert_eq!(store.grants(0).unwrap(), grants);
        }
        assert_eq!(totals(&store), (50, 40));
        if let Ok(path) = std::env::var("EXERCISE_REWARD_UI_FIXTURE") {
            std::fs::write(path, json!(ui_fixtures).to_string()).unwrap();
        }
        for n in 0..8 {
            store.water(&format!("water-{n}"), "2026-12-29", 1).unwrap();
        }
        assert_eq!(totals(&store), (100, 80));
        persist(&store, &record("2026-12-30", 0));
        assert_eq!(totals(&store), (105, 85));
    }
    #[test]
    fn interrupted_and_legacy_rounds_do_not_reward_or_consume_quota_and_bounds_hold() {
        let store = Store::open(Path::new(":memory:")).unwrap();
        let r = record("2026-12-29", 0);
        store.begin_exercise(r.clone()).unwrap();
        assert_eq!(totals(&store), (0, 0));
        let legacy = json!({"id":format!("exercise/{}",r.session),"title":"旧无奖记录","created":r.day,"done":r.day,"exercise":r,"plan":{"mode":"check","target":1,"value":1,"xp":{"life":0}}});
        store
            .save_room(
                vec![legacy],
                "小满".into(),
                true,
                30,
                json!({"skills":[]}),
                0,
            )
            .unwrap();
        persist(&store, &r);
        assert_eq!(totals(&store), (0, 0));
        assert_eq!(
            store.exercise_reward(r.session).unwrap(),
            json!({"life":0,"health":0})
        );
        persist(&store, &record("2026-12-29", 1));
        assert_eq!(totals(&store), (5, 5));
        let mut invalid = record("2026-12-29", 2);
        invalid.duration = 300001;
        assert!(store.begin_exercise(invalid.clone()).is_err());
        assert!(store.record_exercise(invalid, Value::Null).is_err());
        assert_eq!(totals(&store), (5, 5));
    }
    #[test]
    fn reopen_backup_restore_preserve_awards_and_lost_response_retry() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("isolated.sqlite3");
        let r = record("2026-12-29", 0);
        let store = Store::open(&path).unwrap();
        persist(&store, &r);
        let grants = store.grants(0).unwrap();
        let backup = dir.path().join("backup.sqlite3");
        store.backup(&backup).unwrap();
        drop(store);
        let store = Store::open(&path).unwrap();
        persist(&store, &r);
        assert_eq!(store.grants(0).unwrap(), grants);
        let restored = Store::open(&dir.path().join("restored.sqlite3")).unwrap();
        restored.restore(&backup).unwrap();
        persist(&restored, &r);
        assert_eq!(restored.grants(0).unwrap(), grants);
    }
    #[test]
    fn older_ui_cannot_strip_provenance_drop_history_or_rewrite_completion() {
        let store = Store::open(Path::new(":memory:")).unwrap();
        let r = record("2026-12-29", 0);
        persist(&store, &r);
        let snapshot = store.snapshot().unwrap();
        let mut old = snapshot["tasks"][0].clone();
        old.as_object_mut().unwrap().remove("exerciseReward");
        old.as_object_mut().unwrap().remove("exerciseLocal");
        let save = |tasks| {
            store.save_room(
                tasks,
                "小满".into(),
                true,
                30,
                json!({"skills":[]}),
                store.snapshot().unwrap()["cliRevision"].as_u64().unwrap(),
            )
        };
        save(vec![old.clone()]).unwrap();
        assert_eq!(store.snapshot().unwrap()["tasks"], snapshot["tasks"]);
        save(vec![]).unwrap();
        assert_eq!(store.snapshot().unwrap()["tasks"], snapshot["tasks"]);
        old["done"] = Value::Null;
        assert!(save(vec![old]).is_err());
        assert_eq!(totals(&store), (5, 5));
    }
    #[test]
    fn pre_upgrade_pending_intent_is_saved_without_retroactive_reward() {
        let store = Store::open(Path::new(":memory:")).unwrap();
        let r = record("2026-12-29", 0);
        let origin = store.begin_exercise(r.clone()).unwrap();
        let mut scope = store.device("exerciseScope").unwrap().unwrap();
        assert_eq!(
            scope["intents"][r.session.to_string()],
            json!({"record":r,"origin":origin})
        );
        scope.as_object_mut().unwrap().remove("rewardIntents");
        store.set_device("exerciseScope", scope).unwrap();
        assert_eq!(store.begin_exercise(r.clone()).unwrap(), origin);
        store.record_exercise(r.clone(), origin).unwrap();
        assert_eq!(
            store.exercise_reward(r.session).unwrap(),
            json!({"life":0,"health":0})
        );
        persist(&store, &record("2026-12-29", 1));
        assert_eq!(totals(&store), (5, 5));
    }
}
