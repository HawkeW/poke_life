use crate::{db, Error, Result};
use life_sync::{Device, Devices, Invitation, Registration, Session};
use rusqlite::{params, Connection, OptionalExtension};
use uuid::Uuid;

pub fn prepare(db: &Connection) -> Result<()> {
    let admin: i64 = db.query_row(
        "SELECT COUNT(*) FROM pragma_table_info('accounts') WHERE name='admin'",
        [],
        |r| r.get(0),
    )?;
    // Before invitations, every account was created by the server operator.
    if admin == 0 {
        db.execute_batch("ALTER TABLE accounts ADD COLUMN admin INTEGER NOT NULL DEFAULT 1;")?;
    }
    let created: i64 = db.query_row(
        "SELECT COUNT(*) FROM pragma_table_info('devices') WHERE name='created'",
        [],
        |r| r.get(0),
    )?;
    if created == 0 {
        db.execute_batch("ALTER TABLE devices ADD COLUMN created INTEGER NOT NULL DEFAULT 0;")?;
    }
    db.execute_batch("CREATE TABLE IF NOT EXISTS invitations(digest BLOB PRIMARY KEY,issuer TEXT UNIQUE NOT NULL REFERENCES accounts(id),expires INTEGER NOT NULL);")?;
    Ok(())
}
pub fn devices(db: &Connection, key: &[u8]) -> Result<Devices> {
    let owner = db::authorize(db, key)?;
    let admin = db.query_row("SELECT admin FROM accounts WHERE id=?", [&owner], |r| {
        r.get(0)
    })?;
    let mut stmt =
        db.prepare("SELECT id,digest=?,created FROM devices WHERE owner=? ORDER BY created,id")?;
    let rows = stmt.query_map(params![key, owner], |r| {
        Ok((
            r.get::<_, String>(0)?,
            r.get::<_, bool>(1)?,
            r.get::<_, i64>(2)?,
        ))
    })?;
    let mut devices = Vec::new();
    for row in rows {
        let (id, current, created) = row?;
        devices.push(Device {
            id: id.parse().map_err(|_| Error::Internal)?,
            current,
            created,
        });
    }
    Ok(Devices { admin, devices })
}
pub fn invite(db: &Connection, key: &[u8]) -> Result<Invitation> {
    let owner = db::authorize(db, key)?;
    let admin: bool = db.query_row("SELECT admin FROM accounts WHERE id=?", [&owner], |r| {
        r.get(0)
    })?;
    if !admin {
        return Err(Error::Denied);
    }
    let code = format!(
        "invite_{}{}",
        Uuid::new_v4().simple(),
        Uuid::new_v4().simple()
    );
    let expires = db.query_row("SELECT unixepoch()+86400", [], |r| r.get(0))?;
    db.execute(
        "INSERT OR REPLACE INTO invitations VALUES(?,?,?)",
        params![db::digest(&code), owner, expires],
    )?;
    Ok(Invitation { code, expires })
}
pub fn register(db: &mut Connection, input: Registration) -> Result<Session> {
    if !input.invite.starts_with("invite_") || input.invite.len() != 71 {
        return Err(Error::Denied);
    }
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let exists: Option<i64> = tx
        .query_row(
            "SELECT 1 FROM invitations WHERE digest=? AND expires>unixepoch()",
            [db::digest(&input.invite)],
            |r| r.get(0),
        )
        .optional()?;
    if exists.is_none() {
        return Err(Error::Denied);
    }
    let taken: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM accounts WHERE name=?)",
        [&input.username],
        |r| r.get(0),
    )?;
    if taken {
        return Err(Error::Invalid);
    }
    db::add_user(&tx, &input.username, &input.password)?;
    tx.execute(
        "UPDATE accounts SET admin=0 WHERE name=?",
        [&input.username],
    )?;
    let owner = tx.query_row(
        "SELECT id FROM accounts WHERE name=?",
        [&input.username],
        |r| r.get(0),
    )?;
    tx.execute(
        "DELETE FROM invitations WHERE digest=?",
        [db::digest(&input.invite)],
    )?;
    let session = db::issue(&tx, owner, input.username)?;
    tx.commit()?;
    Ok(session)
}
pub fn revoke(db: &Connection, key: &[u8], device: Uuid) -> Result<String> {
    let owner = db::authorize(db, key)?;
    if db.execute(
        "DELETE FROM devices WHERE id=? AND owner=?",
        params![device.to_string(), owner],
    )? != 1
    {
        return Err(Error::Denied);
    }
    Ok(owner)
}
