use futures_util::StreamExt;
use life_sync::{client::Remote, Batch, Login, Registration};
use std::time::Duration;
use uuid::Uuid;
#[tokio::test]
async fn invitations_create_isolated_players_and_revocation_only_removes_one_device() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("server.db");
    let password = Uuid::new_v4().to_string();
    life_server::add_user(&path, "admin", &password).unwrap();
    let legacy = rusqlite::Connection::open(&path).unwrap();
    legacy.execute_batch("DROP TABLE invitations; ALTER TABLE accounts DROP COLUMN admin; ALTER TABLE devices DROP COLUMN created;").unwrap();
    drop(legacy);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let app = life_server::router(&path).unwrap();
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let api = Remote::new(&url).unwrap();
    let admin = api
        .login(Login {
            username: "admin".into(),
            password: password.clone(),
        })
        .await
        .unwrap();
    let pair = api.code(&admin.token).await.unwrap().code;
    assert!(api
        .register(Registration {
            username: "other".into(),
            password: password.clone(),
            invite: pair.clone()
        })
        .await
        .is_err());
    let old = api.invite(&admin.token).await.unwrap();
    let fresh = api.invite(&admin.token).await.unwrap();
    assert!(api.pair(fresh.code.clone()).await.is_err());
    assert!(api
        .register(Registration {
            username: "other".into(),
            password: password.clone(),
            invite: old.code
        })
        .await
        .is_err());
    assert!(api
        .register(Registration {
            username: "other".into(),
            password: "short".into(),
            invite: fresh.code.clone()
        })
        .await
        .is_err());
    let other = api
        .register(Registration {
            username: "other".into(),
            password: password.clone(),
            invite: fresh.code.clone(),
        })
        .await
        .unwrap();
    assert!(api
        .register(Registration {
            username: "third".into(),
            password: password.clone(),
            invite: fresh.code
        })
        .await
        .is_err());
    assert_ne!(admin.account, other.account);
    assert!(!api.devices(&other.token).await.unwrap().admin);
    assert!(api.invite(&other.token).await.is_err());
    let second = api.pair(pair).await.unwrap();
    let list = api.devices(&admin.token).await.unwrap();
    assert!(list.admin);
    assert_eq!(list.devices.len(), 2);
    assert_eq!(list.devices.iter().filter(|d| d.current).count(), 1);
    assert!(api.revoke(&other.token, second.device).await.is_err());
    let mut socket = api.subscribe(&second.token).await.unwrap();
    socket.next().await.unwrap().unwrap();
    api.revoke(&admin.token, second.device).await.unwrap();
    tokio::time::timeout(Duration::from_secs(3), async {
        while let Some(message) = socket.next().await {
            match message {
                Ok(message) if message.is_close() => return,
                Ok(message) if message.is_ping() || message.is_pong() => continue,
                Err(_) => return,
                _ => panic!("revoked socket received an update"),
            }
        }
    })
    .await
    .unwrap();
    assert!(api
        .exchange(&second.token, &Batch::default())
        .await
        .is_err());
    assert!(api
        .exchange_tasks(&second.token, &life_sync::TaskBatch::default())
        .await
        .is_err());
    assert_eq!(api.devices(&admin.token).await.unwrap().devices.len(), 1);
    assert!(api.exchange(&admin.token, &Batch::default()).await.is_ok());
    assert!(api
        .exchange(&other.token, &Batch::default())
        .await
        .unwrap()
        .changes
        .is_empty());
    let expired = api.invite(&admin.token).await.unwrap();
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute("UPDATE invitations SET expires=0", []).unwrap();
    drop(db);
    assert!(api
        .register(Registration {
            username: "late".into(),
            password,
            invite: expired.code
        })
        .await
        .is_err());
    server.abort();
    let _ = server.await;
    let listener = tokio::net::TcpListener::bind(url.trim_start_matches("http://"))
        .await
        .unwrap();
    let app = life_server::router(&path).unwrap();
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    assert!(!api.devices(&other.token).await.unwrap().admin);
    assert!(api.devices(&second.token).await.is_err());
    assert!(api.devices(&admin.token).await.unwrap().admin);
    server.abort();
}
