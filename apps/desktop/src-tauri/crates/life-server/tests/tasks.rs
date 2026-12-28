use life_store::store::Store;
use life_sync::{client::Remote, Login, Session};
use serde_json::{json, Value};
use std::path::Path;
use uuid::Uuid;

const DAY: &str = "2026-12-29";
async fn flush(api: &Remote, store: &Store, auth: &Session) {
    for _ in 0..20 {
        let page = api
            .exchange_tasks(&auth.token, &store.task_batch().unwrap())
            .await
            .unwrap();
        store.receive_tasks(auth.device, &page).unwrap();
        if !page.more && store.task_pending().unwrap() == 0 {
            return;
        }
    }
    panic!("task queue did not drain");
}
fn edit(s: &Store, change: impl FnOnce(&mut Vec<Value>, &mut Value)) {
    s.edit_tasks(DAY, None, |tasks, library| {
        change(tasks, library);
        Ok(Value::Null)
    })
    .unwrap();
}
fn xp(s: &Store) -> i64 {
    s.grants(0)
        .unwrap()
        .iter()
        .filter_map(|g| g["xp"]["life"].as_i64())
        .sum()
}

#[tokio::test]
async fn offline_daily_progress_and_library_converge_without_rewriting_rewards() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("server.db");
    let password = Uuid::new_v4().to_string();
    life_server::add_user(&path, "owner", &password).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let app = life_server::router(&path).unwrap();
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let api = Remote::new(&url).unwrap();
    let sa = api
        .login(Login {
            username: "owner".into(),
            password,
        })
        .await
        .unwrap();
    let sb = api
        .pair(api.code(&sa.token).await.unwrap().code)
        .await
        .unwrap();
    let a = Store::open(Path::new(":memory:")).unwrap();
    let phone = dir.path().join("phone.db");
    let b = Store::open(&phone).unwrap();
    a.bind(url.clone(), sa.clone()).unwrap();
    b.bind(url, sb.clone()).unwrap();
    let series = Uuid::new_v4().to_string();
    let skill = Uuid::new_v4().to_string();
    let task = json!({"id":format!("daily/{series}/{DAY}"),"title":"学习","created":DAY,"done":null,
        "plan":{"series":series,"mode":"minutes","target":60,"value":0,"xp":{"life":30,format!("skill/{skill}"):15}}});
    let template = json!({"title":"学习模板","repeat":"daily","mode":"minutes","target":60,"life":30,"attributes":{},"skills":[]});
    for s in [&a, &b] {
        edit(s, |tasks, library| {
            tasks.push(task.clone());
            *library = json!({"skills":[{"id":skill,"name":"阅读","fields":["学识"]}],"templates":[template.clone()]});
        });
    }
    edit(&a, |tasks, _| tasks[0]["plan"]["value"] = json!(40));
    edit(&b, |tasks, _| tasks[0]["plan"]["value"] = json!(35));
    drop(b);
    let b = Store::open(&phone).unwrap();
    flush(&api, &a, &sa).await;
    let lost = api
        .exchange_tasks(&sb.token, &b.task_batch().unwrap())
        .await
        .unwrap();
    assert!(!lost.changes.is_empty());
    flush(&api, &b, &sb).await;
    flush(&api, &a, &sa).await;
    for s in [&a, &b] {
        let snapshot = s.snapshot().unwrap();
        assert_eq!(snapshot["tasks"].as_array().unwrap().len(), 1);
        assert_eq!(snapshot["tasks"][0]["plan"]["value"], 75);
        assert_eq!(snapshot["tasks"][0]["done"], DAY);
        assert_eq!(xp(s), 30);
        assert_eq!(snapshot["library"]["skills"][0]["id"], skill);
    }
    edit(&b, |_, library| library["templates"][0]["life"] = json!(99));
    flush(&api, &b, &sb).await;
    flush(&api, &a, &sa).await;
    assert_eq!(a.snapshot().unwrap()["library"]["templates"][0]["life"], 99);
    assert_eq!(xp(&a), 30);
    assert_eq!(xp(&b), 30);
    server.abort();
}

#[test]
fn version_three_history_stays_local_and_first_new_task_upgrades_atomically() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("save.db");
    let store = Store::open(&path).unwrap();
    edit(&store, |tasks, _| {
        tasks.push(json!({"id":"legacy","title":"旧任务","created":DAY,"done":null}))
    });
    store
        .set_device("sound", json!({"sound":false,"musicVolume":17}))
        .unwrap();
    store
        .bind(
            "https://example.org".into(),
            Session {
                account: Uuid::new_v4(),
                username: "owner".into(),
                device: Uuid::new_v4(),
                token: "test".into(),
            },
        )
        .unwrap();
    drop(store);
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute_batch("DROP TABLE task_ops; PRAGMA user_version=3;")
        .unwrap();
    drop(db);
    let store = Store::open(&path).unwrap();
    assert_eq!(store.task_pending().unwrap(), 0);
    edit(&store, |tasks, _| tasks[0]["title"] = json!("仍在本机"));
    assert_eq!(store.task_pending().unwrap(), 0);
    edit(&store, |tasks, _| {
        tasks.push(json!({"id":"new","title":"新任务","created":DAY,"done":null}))
    });
    assert_eq!(store.task_pending().unwrap(), 1);
    drop(store);
    let store = Store::open(&path).unwrap();
    assert_eq!(store.task_pending().unwrap(), 1);
    assert_eq!(store.snapshot().unwrap()["tasks"][0]["title"], "仍在本机");
    assert_eq!(store.snapshot().unwrap()["musicVolume"], 17);
    let db = rusqlite::Connection::open(&path).unwrap();
    assert_eq!(
        db.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))
            .unwrap(),
        4
    );
}

#[tokio::test]
async fn task_conflicts_are_atomic_and_accounts_and_corrupt_pages_are_isolated() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("server.db");
    let password = Uuid::new_v4().to_string();
    for name in ["owner", "other"] {
        life_server::add_user(&path, name, &password).unwrap();
    }
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let app = life_server::router(&path).unwrap();
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let api = Remote::new(&url).unwrap();
    let owner = api
        .login(Login {
            username: "owner".into(),
            password: password.clone(),
        })
        .await
        .unwrap();
    let other = api
        .login(Login {
            username: "other".into(),
            password,
        })
        .await
        .unwrap();
    let store = Store::open(Path::new(":memory:")).unwrap();
    store.bind(url, owner.clone()).unwrap();
    edit(&store, |tasks, _| {
        tasks.push(json!({"id":"task","title":"隔离任务","created":DAY,"done":null}))
    });
    let batch = store.task_batch().unwrap();
    let page = api.exchange_tasks(&owner.token, &batch).await.unwrap();
    let mut corrupt = page.clone();
    corrupt.changes[0].result["title"] = json!("错误结果");
    assert!(store.receive_tasks(owner.device, &corrupt).is_err());
    assert_eq!(store.task_batch().unwrap().cursor, 0);
    assert_eq!(store.task_pending().unwrap(), 1);
    assert!(api
        .exchange_tasks(&other.token, &life_sync::TaskBatch::default())
        .await
        .unwrap()
        .changes
        .is_empty());
    let mut invalid = batch.events[0].clone();
    invalid.action = life_core::tasks::TaskOp::Create(
        json!({"id":"task","title":"更改内容","created":DAY,"done":null}),
    );
    let mut fresh = batch.events[0].clone();
    fresh.id = Uuid::new_v4();
    fresh.action = life_core::tasks::TaskOp::Create(
        json!({"id":"second","title":"须回滚","created":DAY,"done":null}),
    );
    assert!(api
        .exchange_tasks(
            &owner.token,
            &life_sync::TaskBatch {
                cursor: 0,
                events: vec![fresh, invalid]
            }
        )
        .await
        .is_err());
    assert_eq!(
        api.exchange_tasks(&owner.token, &life_sync::TaskBatch::default())
            .await
            .unwrap()
            .changes
            .len(),
        1
    );
    flush(&api, &store, &owner).await;
    assert_eq!(store.task_pending().unwrap(), 0);
    server.abort();
}
