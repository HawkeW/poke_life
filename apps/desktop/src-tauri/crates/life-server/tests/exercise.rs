use life_store::store::{ExerciseRecord, Store};
use life_sync::{client::Remote, Login};
use uuid::Uuid;
fn persist(store: &Store, value: ExerciseRecord) {
    let origin = store.begin_exercise(value.clone()).unwrap();
    store.record_exercise(value, origin).unwrap();
}
#[tokio::test]
async fn exercise_records_survive_reopen_lost_response_and_two_devices_without_rewards() {
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("server.db");
    let pass = Uuid::new_v4().to_string();
    life_server::add_user(&db, "isolated", &pass).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let app = life_server::router(&db).unwrap();
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let api = Remote::new(&url).unwrap();
    let sa = api
        .login(Login {
            username: "isolated".into(),
            password: pass,
        })
        .await
        .unwrap();
    let sb = api
        .pair(api.code(&sa.token).await.unwrap().code)
        .await
        .unwrap();
    let a_path = dir.path().join("a.db");
    let a = Store::open(&a_path).unwrap();
    a.water("legacy", "2026-12-28", 1).unwrap();
    persist(
        &a,
        ExerciseRecord {
            session: Uuid::new_v4(),
            action: "hand-flow".into(),
            label: "绑定前练习".into(),
            day: "2026-12-28".parse().unwrap(),
            duration: 30000,
        },
    );
    let original = a.snapshot().unwrap();
    a.bind(url.clone(), sa.clone()).unwrap();
    let b = Store::open(&dir.path().join("b.db")).unwrap();
    b.bind(url, sb).unwrap();
    let record = ExerciseRecord {
        session: Uuid::new_v4(),
        action: "toe-taps".into(),
        label: "坐姿勾脚尖".into(),
        day: "2026-12-29".parse().unwrap(),
        duration: 26000,
    };
    persist(&a, record.clone());
    persist(&a, record.clone());
    let backup = dir.path().join("exercise-backup.sqlite3");
    a.backup(&backup).unwrap();
    let restored = Store::open(&dir.path().join("restored.db")).unwrap();
    restored.restore(&backup).unwrap();
    assert_eq!(
        restored.snapshot().unwrap()["tasks"],
        a.snapshot().unwrap()["tasks"]
    );
    let mut conflict = record.clone();
    conflict.action = "hand-flow".into();
    assert!(a
        .record_exercise(conflict, a.begin_exercise(record.clone()).unwrap())
        .is_err());
    api.exchange_tasks(&sa.token, &a.task_batch().unwrap())
        .await
        .unwrap();
    drop(a);
    let a = Store::open(&a_path).unwrap();
    persist(&a, record.clone());
    life_store::sync::synchronize(&a).await.unwrap();
    life_store::sync::synchronize(&b).await.unwrap();
    life_store::sync::synchronize(&a).await.unwrap();
    for store in [&a, &b] {
        let snapshot = store.snapshot().unwrap();
        assert_eq!(
            snapshot["tasks"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|t| t.get("exercise").is_some())
                .count(),
            if std::ptr::eq(store, &a) { 2 } else { 1 }
        );
        let xp: i64 = store
            .grants(0)
            .unwrap()
            .iter()
            .filter_map(|g| g["xp"]["life"].as_i64())
            .sum();
        assert_eq!(xp, if std::ptr::eq(store, &a) { 5 } else { 0 });
    }
    assert_eq!(a.snapshot().unwrap()["days"], original["days"]);
    assert_eq!(a.task_pending().unwrap(), 0);
    server.abort();
}
