use crate::{db, Error, Result};
use life_core::tasks::TaskWorld;
use life_sync::{TaskBatch, TaskChange, TaskPage, LIMIT};
use rusqlite::{params, Connection, OptionalExtension};

pub fn prepare(db: &Connection) -> Result<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS task_accounts(
        owner TEXT PRIMARY KEY REFERENCES accounts(id),seq INTEGER NOT NULL,world TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS task_changes(
        owner TEXT NOT NULL REFERENCES accounts(id),seq INTEGER NOT NULL,event TEXT NOT NULL,body TEXT NOT NULL,
        PRIMARY KEY(owner,seq),UNIQUE(owner,event));")?;
    Ok(())
}
pub fn sync(db: &mut Connection, key: &[u8], batch: TaskBatch) -> Result<(String, bool, TaskPage)> {
    if batch.events.len() > LIMIT {
        return Err(Error::Invalid);
    }
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let owner = db::authorize(&tx, key)?;
    tx.execute(
        "INSERT OR IGNORE INTO task_accounts VALUES(?,0,?)",
        params![owner, serde_json::to_string(&TaskWorld::default())?],
    )?;
    let (mut seq, raw): (u64, String) = tx.query_row(
        "SELECT seq,world FROM task_accounts WHERE owner=?",
        [&owner],
        |r| Ok((r.get(0)?, r.get(1)?)),
    )?;
    if batch.cursor > seq {
        return Err(Error::Invalid);
    }
    let initial = seq;
    let mut world: TaskWorld = serde_json::from_str(&raw)?;
    let rebuild = serde_json::from_str::<serde_json::Value>(&raw)?
        .get("records")
        .is_none();
    if rebuild {
        world = TaskWorld::default();
        let mut stmt = tx.prepare("SELECT body FROM task_changes WHERE owner=? ORDER BY seq")?;
        for row in stmt.query_map([&owner], |r| r.get::<_, String>(0))? {
            let change: TaskChange = serde_json::from_str(&row?)?;
            world.apply(&change.event).map_err(|_| Error::Internal)?;
        }
    }
    for event in batch.events {
        let prior: Option<String> = tx
            .query_row(
                "SELECT body FROM task_changes WHERE owner=? AND event=?",
                params![owner, event.id.to_string()],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(body) = prior {
            if serde_json::from_str::<TaskChange>(&body)?.event != event {
                return Err(Error::Invalid);
            }
            continue;
        }
        let result = world.apply(&event).map_err(|_| Error::Invalid)?;
        seq += 1;
        let xp = life_core::tasks::settlement(&result).map_err(|_| Error::Invalid)?;
        let change = TaskChange {
            seq,
            event,
            result,
            xp,
        };
        tx.execute(
            "INSERT INTO task_changes VALUES(?,?,?,?)",
            params![
                owner,
                seq,
                change.event.id.to_string(),
                serde_json::to_string(&change)?
            ],
        )?;
    }
    if seq != initial || rebuild {
        tx.execute(
            "UPDATE task_accounts SET seq=?,world=? WHERE owner=?",
            params![seq, serde_json::to_string(&world)?, owner],
        )?;
    }
    let mut changes = Vec::new();
    let mut bytes = 0;
    {
        let mut stmt = tx.prepare(
            "SELECT body FROM task_changes WHERE owner=? AND seq>? ORDER BY seq LIMIT ?",
        )?;
        let rows = stmt.query_map(params![owner, batch.cursor, LIMIT], |r| {
            r.get::<_, String>(0)
        })?;
        for row in rows {
            let body = row?;
            if bytes + body.len() > 400 * 1024 && !changes.is_empty() {
                break;
            }
            bytes += body.len();
            changes.push(serde_json::from_str::<TaskChange>(&body)?);
        }
    }
    let more = changes.last().map_or(batch.cursor, |c| c.seq) < seq;
    tx.commit()?;
    Ok((owner, seq != initial, TaskPage { changes, more }))
}
