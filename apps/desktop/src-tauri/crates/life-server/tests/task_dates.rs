use life_store::store::Store;
use life_sync::{client::Remote, Login};
use serde_json::{json, Value};
use std::path::Path;
use uuid::Uuid;
fn edit(store: &Store, day: &str, change: impl FnOnce(&mut Vec<Value>)) {
    store
        .edit_tasks(day, None, |tasks, _| {
            change(tasks);
            Ok(Value::Null)
        })
        .unwrap();
}
fn xp(store: &Store) -> i64 {
    store
        .grants(0)
        .unwrap()
        .iter()
        .filter_map(|g| g["xp"]["life"].as_i64())
        .sum()
}
#[tokio::test]
async fn two_offline_completion_dates_move_one_reward_then_undo_once() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("server.db");
    let pass = Uuid::new_v4().to_string();
    life_server::add_user(&path, "owner", &pass).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let app = life_server::router(&path).unwrap();
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let api = Remote::new(&url).unwrap();
    let sa = api
        .login(Login {
            username: "owner".into(),
            password: pass,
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
    edit(&a, "2026-12-27", |tasks| {
        tasks.push(json!({"id":"once","title":"一次任务","created":"2026-12-27","done":null}))
    });
    life_store::sync::synchronize(&a).await.unwrap();
    life_store::sync::synchronize(&b).await.unwrap();
    edit(&a, "2026-12-28", |tasks| {
        tasks[0]["done"] = json!("2026-12-28")
    });
    edit(&b, "2026-12-29", |tasks| {
        tasks[0]["done"] = json!("2026-12-29")
    });
    assert_eq!(xp(&a), 15);
    assert_eq!(xp(&b), 15);
    life_store::sync::synchronize(&a).await.unwrap();
    // The upload commits; the reply is lost before the client can acknowledge it.
    api.exchange_tasks(&sb.token, &b.task_batch().unwrap())
        .await
        .unwrap();
    drop(b);
    let b = Store::open(&phone).unwrap();
    life_store::sync::synchronize(&b).await.unwrap();
    life_store::sync::synchronize(&a).await.unwrap();
    for store in [&a, &b] {
        assert_eq!(store.snapshot().unwrap()["tasks"][0]["done"], "2026-12-28");
        assert_eq!(xp(store), 15);
    }
    let grants = b.grants(0).unwrap();
    assert_eq!(grants.len(), 3);
    assert_eq!(grants[1]["reverses"], grants[0]["event"]);
    assert_eq!(grants[2]["day"], "2026-12-28");
    edit(&b, "2026-12-29", |tasks| tasks[0]["done"] = Value::Null);
    life_store::sync::synchronize(&b).await.unwrap();
    life_store::sync::synchronize(&a).await.unwrap();
    life_store::sync::synchronize(&b).await.unwrap();
    assert_eq!(xp(&a), 0);
    assert_eq!(xp(&b), 0);
    assert!(a.snapshot().unwrap()["tasks"][0]["done"].is_null());
    server.abort();
}
