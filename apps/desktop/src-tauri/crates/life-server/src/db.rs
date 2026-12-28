use crate::{Error, Result};
use argon2::{password_hash::SaltString, Argon2, PasswordHash, PasswordHasher, PasswordVerifier};
use life_core::{Action, Day, Gift};
use life_sync::{Batch, Change, Login, Page, Pair, Session, LIMIT};
use rand_core::OsRng;
use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};
use std::path::Path;
use uuid::Uuid;

pub fn open(path: &Path) -> Result<Connection> {
    let db = Connection::open(path)?;
    db.execute_batch("
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS accounts(
        id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL, password TEXT NOT NULL,
        seq INTEGER NOT NULL DEFAULT 0, gift TEXT NOT NULL DEFAULT 'null');
    CREATE TABLE IF NOT EXISTS devices(
        id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(id), digest BLOB UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS pairing(
        digest BLOB PRIMARY KEY, issuer TEXT NOT NULL UNIQUE REFERENCES devices(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS days(
        owner TEXT, day TEXT, body TEXT NOT NULL, PRIMARY KEY(owner,day));
    CREATE TABLE IF NOT EXISTS changes(
        owner TEXT, seq INTEGER, event TEXT NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY(owner,seq), UNIQUE(owner,event));")?;
    crate::tasks::prepare(&db)?;
    crate::management::prepare(&db)?;
    Ok(db)
}

pub fn add_user(db: &Connection, name: &str, password: &str) -> Result<()> {
    if name.trim() != name
        || name.is_empty()
        || name.len() > 96
        || !(12..=256).contains(&password.len())
    {
        return Err(Error::Invalid);
    }
    let salt = SaltString::generate(&mut OsRng);
    let hash = Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map_err(|_| Error::Internal)?
        .to_string();
    db.execute(
        "INSERT INTO accounts(id,name,password) VALUES(?,?,?)",
        params![Uuid::new_v4().to_string(), name, hash],
    )?;
    Ok(())
}

pub fn digest(value: &str) -> Vec<u8> {
    Sha256::digest(value.as_bytes()).to_vec()
}
pub fn authorize(db: &Connection, key: &[u8]) -> Result<String> {
    db.query_row("SELECT owner FROM devices WHERE digest=?", [key], |r| {
        r.get(0)
    })
    .optional()?
    .ok_or(Error::Denied)
}
pub(crate) fn issue(db: &Connection, owner: String, username: String) -> Result<Session> {
    let device = Uuid::new_v4();
    let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
    db.execute(
        "INSERT INTO devices(id,owner,digest,created) VALUES(?,?,?,unixepoch())",
        params![device.to_string(), owner, digest(&token)],
    )?;
    Ok(Session {
        account: owner.parse().map_err(|_| Error::Internal)?,
        username,
        device,
        token,
    })
}

pub fn login(db: &Connection, input: Login) -> Result<Session> {
    let (id, hash): (String, String) = db
        .query_row(
            "SELECT id,password FROM accounts WHERE name=?",
            [&input.username],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()?
        .ok_or(Error::Denied)?;
    let parsed = PasswordHash::new(&hash).map_err(|_| Error::Internal)?;
    if input.password.len() > 256
        || Argon2::default()
            .verify_password(input.password.as_bytes(), &parsed)
            .is_err()
    {
        return Err(Error::Denied);
    }
    issue(db, id, input.username)
}

pub fn code(db: &Connection, key: &[u8]) -> Result<Pair> {
    let code = Uuid::new_v4().simple().to_string()[..16].to_owned();
    if db.execute(
        "INSERT OR REPLACE INTO pairing SELECT ?,id,unixepoch()+120 FROM devices WHERE digest=?",
        params![digest(&code), key],
    )? != 1
    {
        return Err(Error::Denied);
    }
    Ok(Pair { code })
}

pub fn pair(db: &mut Connection, input: Pair) -> Result<Session> {
    let tx = db.transaction()?;
    let key = digest(&input.code);
    let (owner,name)=tx.query_row("SELECT a.id,a.name FROM pairing p JOIN devices d ON p.issuer=d.id JOIN accounts a ON d.owner=a.id WHERE p.digest=? AND p.expires>unixepoch()",[&key],|r|Ok((r.get(0)?,r.get(1)?))).optional()?.ok_or(Error::Denied)?;
    tx.execute("DELETE FROM pairing WHERE digest=?", [key])?;
    let session = issue(&tx, owner, name)?;
    tx.commit()?;
    Ok(session)
}

// Every operation and its canonical result have one account-local sequence.
// A lost response can safely be retried before the client advances its cursor.
pub fn sync(db: &mut Connection, key: &[u8], batch: Batch) -> Result<(String, bool, Page)> {
    if batch.events.len() > LIMIT {
        return Err(Error::Invalid);
    }
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let owner = authorize(&tx, key)?;
    let (mut seq, raw): (u64, String) =
        tx.query_row("SELECT seq,gift FROM accounts WHERE id=?", [&owner], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })?;
    if batch.cursor > seq {
        return Err(Error::Invalid);
    }
    let initial = seq;
    let mut gift: Option<Gift> = serde_json::from_str(&raw)?;
    for event in batch.events {
        let id = event.id.to_string();
        let existing: Option<String> = tx
            .query_row(
                "SELECT body FROM changes WHERE owner=? AND event=?",
                params![owner, id],
                |r| r.get(0),
            )
            .optional()?;
        if let Some(body) = existing {
            if serde_json::from_str::<Change>(&body)?.event != event {
                return Err(Error::Invalid);
            }
            continue;
        }
        let day = event.day.to_string();
        let raw: Option<String> = tx
            .query_row(
                "SELECT body FROM days WHERE owner=? AND day=?",
                params![owner, day],
                |r| r.get(0),
            )
            .optional()?;
        let mut state: Day = raw
            .map(|s| serde_json::from_str(&s))
            .transpose()?
            .unwrap_or_default();
        if let Action::Undo(target) = event.action {
            let source: Option<String> = tx
                .query_row(
                    "SELECT body FROM changes WHERE owner=? AND event=?",
                    params![owner, target.to_string()],
                    |r| r.get(0),
                )
                .optional()?;
            let drink: Change = serde_json::from_str(&source.ok_or(Error::Invalid)?)?;
            if drink.event.day != event.day || drink.event.action != Action::Drink {
                return Err(Error::Invalid);
            }
        }
        if let Action::Present {
            grant: Some(target),
            ..
        } = event.action
        {
            let source: Option<String> = tx
                .query_row(
                    "SELECT body FROM changes WHERE owner=? AND event=?",
                    params![owner, target.to_string()],
                    |r| r.get(0),
                )
                .optional()?;
            let drink: Change = serde_json::from_str(&source.ok_or(Error::Invalid)?)?;
            if drink.event.action != Action::Drink || drink.event.day != event.day {
                return Err(Error::Invalid);
            }
        }
        state.apply(&event, &mut gift);
        seq += 1;
        let change = Change {
            seq,
            event,
            cups: state.count(),
            xp: state.totals(),
            gift: gift.clone(),
        };
        tx.execute(
            "INSERT INTO changes VALUES(?,?,?,?)",
            params![owner, seq, id, serde_json::to_string(&change)?],
        )?;
        tx.execute(
            "INSERT OR REPLACE INTO days VALUES(?,?,?)",
            params![owner, day, serde_json::to_string(&state)?],
        )?;
    }
    if seq != initial {
        tx.execute(
            "UPDATE accounts SET seq=?,gift=? WHERE id=?",
            params![seq, serde_json::to_string(&gift)?, owner],
        )?;
    }
    let mut changes = Vec::new();
    {
        let mut stmt =
            tx.prepare("SELECT body FROM changes WHERE owner=? AND seq>? ORDER BY seq LIMIT ?")?;
        let rows = stmt.query_map(params![owner, batch.cursor, LIMIT], |r| {
            r.get::<_, String>(0)
        })?;
        for row in rows {
            changes.push(serde_json::from_str(&row?)?);
        }
    }
    tx.commit()?;
    let more = seq > batch.cursor + changes.len() as u64;
    Ok((owner, seq != initial, Page { changes, more }))
}
