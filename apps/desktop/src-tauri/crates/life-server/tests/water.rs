use futures_util::StreamExt;
use life_store::store::Store;
use life_sync::{client::Remote, Batch, Login, Session};
use std::{path::Path, time::Duration};
use uuid::Uuid;
const DATE: &str = "2026-12-28";
fn sip(s: &Store) -> Uuid {
    let id = Uuid::new_v4();
    s.water(&id.to_string(), DATE, 1).unwrap();
    id
}
fn cups(s: &Store) -> i64 {
    s.cups(DATE.parse().unwrap()).unwrap()
}
fn total(s: &Store, key: &str) -> i64 {
    s.grants(0)
        .unwrap()
        .iter()
        .filter_map(|g| g["xp"][key].as_i64())
        .sum()
}
async fn flush(api: &Remote, store: &Store, auth: &Session) {
    for _ in 0..10 {
        let page = api
            .exchange(&auth.token, &store.batch().unwrap())
            .await
            .unwrap();
        store.receive(auth.device, &page).unwrap();
        if !page.more && store.pending().unwrap() == 0 {
            return;
        }
    }
    panic!("queue did not drain");
}
#[tokio::test]
async fn offline_drinks_retry_and_gift_survive_restarts() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("server.db");
    let pass = Uuid::new_v4().to_string();
    for name in ["owner", "other"] {
        life_server::add_user(&path, name, &pass).unwrap();
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let app = life_server::router(&path).unwrap();
    let handle = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let remote = Remote::new(&url).unwrap();
    let login = |name: &str| Login {
        username: name.into(),
        password: pass.clone(),
    };
    assert!(remote
        .login(Login {
            username: "owner".into(),
            password: "bad".into()
        })
        .await
        .is_err());
    let desktop = remote.login(login("owner")).await.unwrap();
    let code = remote.code(&desktop.token).await.unwrap().code;
    let mobile = remote.pair(code.clone()).await.unwrap();
    assert!(remote.pair(code).await.is_err());
    assert_ne!(desktop.device, mobile.device);
    let a = Store::open(Path::new(":memory:")).unwrap();
    let phone_path = dir.path().join("phone.db");
    let b = Store::open(&phone_path).unwrap();
    a.bind(url.clone(), desktop.clone()).unwrap();
    b.bind(url.clone(), mobile.clone()).unwrap();
    let mut socket = remote.subscribe(&desktop.token).await.unwrap();
    for _ in 0..7 {
        sip(&b);
    }
    flush(&remote, &b, &mobile).await;
    tokio::time::timeout(Duration::from_secs(4), async {
        while let Some(msg) = socket.next().await {
            if msg.unwrap().to_text().unwrap_or("") == "sync" {
                return;
            }
        }
        panic!("no websocket notification")
    })
    .await
    .unwrap();
    flush(&remote, &a, &desktop).await;
    assert_eq!(cups(&a), 7);
    sip(&a);
    let last = sip(&b);
    drop(b);
    let b = Store::open(&phone_path).unwrap();
    assert_eq!(b.pending().unwrap(), 1);
    flush(&remote, &a, &desktop).await;
    // Server committed the request but the first response was lost.
    let lost = remote
        .exchange(&mobile.token, &b.batch().unwrap())
        .await
        .unwrap();
    assert_eq!(lost.changes.len(), 2);
    // A corrupt final row must roll back both the valid first row and the ack.
    let mut bad = remote
        .exchange(&mobile.token, &b.batch().unwrap())
        .await
        .unwrap();
    bad.changes[1].xp.0 += 1;
    assert!(b.receive(mobile.device, &bad).is_err());
    assert_eq!(b.batch().unwrap().cursor, 7);
    assert_eq!(b.pending().unwrap(), 1);
    assert_eq!(cups(&b), 8);
    flush(&remote, &b, &mobile).await;
    assert!(!b.receive(mobile.device, &lost).unwrap());
    flush(&remote, &a, &desktop).await;
    for s in [&a, &b] {
        assert_eq!(cups(s), 9);
        assert_eq!(total(s, "life"), 50);
        assert_eq!(total(s, "健康"), 40);
    }
    let gift = a.snapshot().unwrap()["souvenir"].clone();
    assert_eq!(gift, b.snapshot().unwrap()["souvenir"]);
    b.present(gift["grant"].as_str().unwrap(), false).unwrap();
    for s in [&a, &b] {
        s.water_target(&Uuid::new_v4().to_string(), DATE, -1, Some(last))
            .unwrap();
    }
    flush(&remote, &b, &mobile).await;
    flush(&remote, &a, &desktop).await;
    flush(&remote, &b, &mobile).await;
    for s in [&a, &b] {
        assert_eq!(cups(s), 8);
        assert_eq!(s.snapshot().unwrap()["souvenir"]["status"], "seen");
    }
    a.water(&Uuid::new_v4().to_string(), DATE, -1).unwrap();
    flush(&remote, &a, &desktop).await;
    flush(&remote, &b, &mobile).await;
    assert_eq!(total(&b, "life"), 35);
    for _ in 0..66 {
        sip(&a);
    }
    flush(&remote, &a, &desktop).await;
    flush(&remote, &b, &mobile).await;
    assert_eq!(cups(&b), 73);
    let other = remote.login(login("other")).await.unwrap();
    assert!(remote
        .exchange(&other.token, &Batch::default())
        .await
        .unwrap()
        .changes
        .is_empty());
    assert!(b.bind(url, other).is_err());
    remote.logout(&mobile.token).await.unwrap();
    assert!(remote
        .exchange(&mobile.token, &Batch::default())
        .await
        .is_err());
    flush(&remote, &a, &desktop).await;
    handle.abort();
    let _ = handle.await;
    drop(socket);
    // Reopen the file with a new router. Verify credentials, history and revocation.
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let restarted = Remote::new(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
    let app = life_server::router(&path).unwrap();
    let handle = tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });
    let page = restarted
        .exchange(&desktop.token, &Batch::default())
        .await
        .unwrap();
    assert!(page.more);
    assert_eq!(page.changes[0].seq, 1);
    assert!(restarted
        .exchange(&mobile.token, &Batch::default())
        .await
        .is_err());
    assert!(restarted
        .exchange(&desktop.token, &a.batch().unwrap())
        .await
        .unwrap()
        .changes
        .is_empty());
    handle.abort();
}

#[test]
fn version_two_history_is_preserved_and_not_uploaded() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("legacy.sqlite3");
    let old = Store::open(&path).unwrap();
    old.water("existing", DATE, 1).unwrap();
    let before = old.snapshot().unwrap();
    drop(old);
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute_batch("DROP TABLE water_ops; PRAGMA user_version=2;")
        .unwrap();
    drop(db);
    let s = Store::open(&path).unwrap();
    s.bind(
        "https://example.org".into(),
        Session {
            account: Uuid::new_v4(),
            username: "owner".into(),
            device: Uuid::new_v4(),
            token: "test".into(),
        },
    )
    .unwrap();
    assert_eq!(s.snapshot().unwrap(), before);
    assert_eq!(s.pending().unwrap(), 0);
    sip(&s);
    assert_eq!(cups(&s), 2);
    assert_eq!(s.pending().unwrap(), 1);
}

#[tokio::test]
async fn reconnect_keeps_local_days_separate_and_rejects_changed_retries_atomically() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("server.db");
    let password = Uuid::new_v4().to_string();
    life_server::add_user(&path, "rollover", &password).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let app = life_server::router(&path).unwrap();
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let remote = Remote::new(&url).unwrap();
    let session = remote
        .login(Login {
            username: "rollover".into(),
            password,
        })
        .await
        .unwrap();
    let client_path = dir.path().join("client.db");
    let client = Store::open(&client_path).unwrap();
    client.bind(url, session.clone()).unwrap();
    let yesterday = Uuid::new_v4().to_string();
    client.water(&yesterday, DATE, 1).unwrap();
    client
        .water(&Uuid::new_v4().to_string(), "2026-12-29", 1)
        .unwrap();
    drop(client);
    let client = Store::open(&client_path).unwrap();
    assert_eq!(client.pending().unwrap(), 2);
    flush(&remote, &client, &session).await;
    assert_eq!(cups(&client), 1);
    assert_eq!(client.cups("2026-12-29".parse().unwrap()).unwrap(), 1);
    assert_eq!(total(&client, "life"), 10);
    assert_eq!(total(&client, "健康"), 10);
    let history = remote
        .exchange(&session.token, &Batch::default())
        .await
        .unwrap();
    let mut changed = history.changes[0].event.clone();
    changed.day = "2026-12-29".parse().unwrap();
    let mut fresh = changed.clone();
    fresh.id = Uuid::new_v4();
    assert!(remote
        .exchange(
            &session.token,
            &Batch {
                cursor: 0,
                events: vec![fresh, changed]
            }
        )
        .await
        .is_err());
    let unchanged = remote
        .exchange(&session.token, &Batch::default())
        .await
        .unwrap();
    assert_eq!(unchanged.changes.len(), 2);
    assert_eq!(unchanged.changes[0].event, history.changes[0].event);
    assert_eq!(unchanged.changes[1].event, history.changes[1].event);
    server.abort();
}
