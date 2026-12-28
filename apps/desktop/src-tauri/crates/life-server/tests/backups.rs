use life_store::store::Store;
use life_sync::{client::Remote, Login};
use serde_json::{json, Value};
use std::path::Path;
use uuid::Uuid;

#[test]
fn legacy_and_prebinding_cups_are_preserved_alongside_pending_water_and_ignored_undos() {
    let dir = tempfile::tempdir().unwrap();
    let source_path = dir.path().join("legacy.db");
    let old_day = "2026-12-28";
    let day = "2026-12-29";
    let db = rusqlite::Connection::open(&source_path).unwrap();
    db.execute_batch("CREATE TABLE snapshot(singleton INTEGER PRIMARY KEY,body TEXT NOT NULL); PRAGMA user_version=1;").unwrap();
    db.execute(
        "INSERT INTO snapshot VALUES(1,?)",
        [
            json!({"name":"旧存档","started":old_day,"days":{old_day:{"cups":9}},"tasks":[]})
                .to_string(),
        ],
    )
    .unwrap();
    drop(db);
    let source = Store::open(&source_path).unwrap();
    for _ in 0..3 {
        source.water(&Uuid::new_v4().to_string(), day, 1).unwrap();
    }
    source.water(&Uuid::new_v4().to_string(), day, -1).unwrap();
    let unbound_backup = dir.path().join("unbound.sqlite3");
    source.backup(&unbound_backup).unwrap();
    let restored = Store::open(&dir.path().join("restored.db")).unwrap();
    restored.restore(&unbound_backup).unwrap();
    assert_eq!(
        restored.snapshot().unwrap()["days"],
        source.snapshot().unwrap()["days"]
    );
    source
        .bind(
            "https://example.org".into(),
            life_sync::Session {
                account: Uuid::new_v4(),
                device: Uuid::new_v4(),
                username: "owner".into(),
                token: "isolated-test".into(),
            },
        )
        .unwrap();
    let target = Uuid::new_v4();
    source.water(&target.to_string(), day, 1).unwrap();
    source.water(&Uuid::new_v4().to_string(), day, 1).unwrap();
    // Older local logs retain an ineffective targeted undo as plain -1.
    source
        .water_target(&Uuid::new_v4().to_string(), day, -1, Some(Uuid::new_v4()))
        .unwrap();
    assert_eq!(source.snapshot().unwrap()["days"][day]["cups"], 4);
    source
        .water_target(&Uuid::new_v4().to_string(), day, -1, Some(target))
        .unwrap();
    let backup = dir.path().join("pending.sqlite3");
    source.backup(&backup).unwrap();
    assert_eq!(
        Store::preview_backup(&backup).unwrap()["days"][day]["cups"],
        3
    );
    restored.restore(&backup).unwrap();
    assert_eq!(restored.snapshot().unwrap()["days"][old_day]["cups"], 9);
    assert_eq!(restored.snapshot().unwrap()["days"][day]["cups"], 3);
    assert_eq!(restored.grants(0).unwrap(), source.grants(0).unwrap());
    assert_eq!(
        restored.batch().unwrap().events,
        source.batch().unwrap().events
    );
    assert_eq!(
        restored.batch().unwrap().cursor,
        source.batch().unwrap().cursor
    );
    assert_eq!(restored.pending().unwrap(), 3);
}

#[tokio::test]
async fn restored_backup_keeps_world_cursors_and_pending_ids_but_not_device_tokens_or_preferences()
{
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("server.db");
    let password = Uuid::new_v4().to_string();
    life_server::add_user(&path, "owner", &password).unwrap();
    life_server::add_user(&path, "other", &password).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let app = life_server::router(&path).unwrap();
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let api = Remote::new(&url).unwrap();
    let session = api
        .login(Login {
            username: "owner".into(),
            password: password.clone(),
        })
        .await
        .unwrap();
    let source = Store::open(&dir.path().join("source.db")).unwrap();
    source.bind(url.clone(), session.clone()).unwrap();
    let day = "2026-12-29";
    for _ in 0..8 {
        source.water(&Uuid::new_v4().to_string(), day, 1).unwrap();
    }
    source
        .edit_tasks(day, None, |tasks, _| {
            tasks.push(json!({"id":"one","title":"备份任务","created":day,"done":day}));
            Ok(Value::Null)
        })
        .unwrap();
    life_store::sync::synchronize(&source).await.unwrap();
    let gift = source.snapshot().unwrap()["souvenir"]["grant"]
        .as_str()
        .unwrap()
        .to_owned();
    source.present(&gift, false).unwrap();
    life_store::sync::synchronize(&source).await.unwrap();
    source.water(&Uuid::new_v4().to_string(), day, 1).unwrap();
    source
        .edit_tasks(day, None, |tasks, _| {
            tasks[0]["title"] = json!("恢复仍是同一任务");
            Ok(Value::Null)
        })
        .unwrap();
    source
        .set_device("sound", json!({"sound":true,"musicVolume":99}))
        .unwrap();
    let backup = dir.path().join("backup.sqlite3");
    source.backup(&backup).unwrap();
    let copied = Store::open(&backup).unwrap();
    assert!(copied.binding().unwrap().unwrap().session.is_none());
    drop(copied);
    assert!(!std::fs::read(&backup)
        .unwrap()
        .windows(session.token.len())
        .any(|b| b == session.token.as_bytes()));
    assert!(source.binding().unwrap().unwrap().session.is_some());
    api.exchange(&session.token, &source.batch().unwrap())
        .await
        .unwrap();
    api.exchange_tasks(&session.token, &source.task_batch().unwrap())
        .await
        .unwrap();
    let restored = Store::open(&dir.path().join("restored.db")).unwrap();
    let inconsistent = dir.path().join("inconsistent.sqlite3");
    std::fs::copy(&backup, &inconsistent).unwrap();
    let db = rusqlite::Connection::open(&inconsistent).unwrap();
    let raw: String = db
        .query_row("SELECT body FROM snapshot WHERE singleton=1", [], |r| {
            r.get(0)
        })
        .unwrap();
    let mut edited: Value = serde_json::from_str(&raw).unwrap();
    assert_eq!(edited["days"][day]["cups"], 9);
    edited["days"][day]["cups"] = json!(99);
    db.execute("UPDATE snapshot SET body=?", [edited.to_string()])
        .unwrap();
    drop(db);
    let before = restored.snapshot().unwrap();
    assert!(Store::preview_backup(&inconsistent).is_err());
    assert!(restored.restore(&inconsistent).is_err());
    assert_eq!(restored.snapshot().unwrap(), before);
    restored
        .set_device("sound", json!({"sound":false,"musicVolume":17}))
        .unwrap();
    restored.restore(&backup).unwrap();
    let saved = source.snapshot().unwrap();
    let recovered = restored.snapshot().unwrap();
    for key in ["tasks", "grants", "days", "souvenir"] {
        assert_eq!(saved[key], recovered[key]);
    }
    assert_eq!(recovered["musicVolume"], 17);
    assert!(restored.binding().unwrap().unwrap().session.is_none());
    assert_eq!(
        restored.batch().unwrap().cursor,
        source.batch().unwrap().cursor
    );
    assert_eq!(
        restored.task_batch().unwrap().cursor,
        source.task_batch().unwrap().cursor
    );
    let fresh = api
        .pair(api.code(&session.token).await.unwrap().code)
        .await
        .unwrap();
    assert_ne!(fresh.device, session.device);
    restored.bind(url.clone(), fresh).unwrap();
    life_store::sync::synchronize(&restored).await.unwrap();
    life_store::sync::synchronize(&restored).await.unwrap();
    assert_eq!(
        restored.pending().unwrap() + restored.task_pending().unwrap(),
        0
    );
    assert_eq!(restored.grants(0).unwrap(), source.grants(0).unwrap());
    let other = Store::open(Path::new(":memory:")).unwrap();
    other
        .bind(
            url,
            api.login(Login {
                username: "other".into(),
                password,
            })
            .await
            .unwrap(),
        )
        .unwrap();
    let before = other.snapshot().unwrap();
    assert!(other.restore(&backup).is_err());
    assert_eq!(other.snapshot().unwrap(), before);
    let broken = dir.path().join("broken.sqlite3");
    std::fs::write(&broken, b"not a database").unwrap();
    let before = restored.snapshot().unwrap();
    assert!(restored.restore(&broken).is_err());
    assert_eq!(restored.snapshot().unwrap(), before);
    let hostile = dir.path().join("hostile.sqlite3");
    std::fs::copy(&backup, &hostile).unwrap();
    let db = rusqlite::Connection::open(&hostile).unwrap();
    db.execute_batch(
        "CREATE TRIGGER unexpected_restore_trigger AFTER UPDATE ON snapshot BEGIN SELECT 1; END;",
    )
    .unwrap();
    drop(db);
    assert!(restored.restore(&hostile).is_err());
    assert_eq!(restored.snapshot().unwrap(), before);
    let future = dir.path().join("future.sqlite3");
    std::fs::copy(&backup, &future).unwrap();
    let db = rusqlite::Connection::open(&future).unwrap();
    db.execute_batch("PRAGMA user_version=99;").unwrap();
    drop(db);
    assert!(restored.restore(&future).is_err());
    assert_eq!(restored.snapshot().unwrap(), before);
    server.abort();
}
