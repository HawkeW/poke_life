use life_store::store::{ExerciseRecord, Store};
use life_sync::{client::Remote, Login};
use serde_json::{json, Value};
use uuid::Uuid;

fn record(day: &str, n: usize) -> ExerciseRecord {
    ExerciseRecord {
        session: Uuid::new_v4(),
        action: ["toe-taps", "hand-flow", "slow-breath"][n % 3].into(),
        label: "双端离线".into(),
        day: day.parse().unwrap(),
        duration: 300000,
    }
}
fn persist(store: &Store, record: &ExerciseRecord) {
    let origin = store.begin_exercise(record.clone()).unwrap();
    store.record_exercise(record.clone(), origin).unwrap();
}
fn reward_totals(store: &Store, day: &str) -> (i64, i64) {
    store
        .grants(0)
        .unwrap()
        .iter()
        .filter(|g| g["rule"] == "exercise/1" && g["day"] == day)
        .fold((0, 0), |s, g| {
            (
                s.0 + g["xp"]["life"].as_i64().unwrap_or(0),
                s.1 + g["xp"]["健康"].as_i64().unwrap_or(0),
            )
        })
}

#[tokio::test]
async fn offline_concurrent_awards_converge_cap_retry_restore_and_reset() {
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
    let a = Store::open(&dir.path().join("a.db")).unwrap();
    let b = Store::open(&dir.path().join("b.db")).unwrap();
    a.bind(url.clone(), sa.clone()).unwrap();
    b.bind(url.clone(), sb).unwrap();
    let records: Vec<_> = (0..18).map(|n| record("2026-12-29", n)).collect();
    // Both replicas independently reach the cap while offline (nine rounds each).
    for (n, r) in records.iter().enumerate() {
        persist(if n % 2 == 0 { &a } else { &b }, r);
    }
    assert_eq!(reward_totals(&a, "2026-12-29"), (50, 40));
    assert_eq!(reward_totals(&b, "2026-12-29"), (50, 40));
    let backup = dir.path().join("pending-backup.sqlite3");
    a.backup(&backup).unwrap();
    let restored = Store::open(&dir.path().join("restored.db")).unwrap();
    restored.restore(&backup).unwrap();
    restored.bind(url, sa.clone()).unwrap();
    // Server commits; neither original nor restored replica consumes the response.
    api.exchange_tasks(&sa.token, &restored.task_batch().unwrap())
        .await
        .unwrap();
    for store in [&b, &a, &restored, &b, &a, &restored] {
        life_store::sync::synchronize(store).await.unwrap();
        assert_eq!(reward_totals(store, "2026-12-29"), (50, 40));
    }
    let expected: Vec<Value> = records
        .iter()
        .map(|r| a.exercise_reward(r.session).unwrap())
        .collect();
    assert_eq!(expected.iter().filter(|v| v["health"] == 5).count(), 8);
    assert_eq!(expected.iter().filter(|v| v["life"] == 15).count(), 1);
    assert_eq!(expected.iter().filter(|v| v["life"] == 0).count(), 10);
    for store in [&b, &restored] {
        assert_eq!(
            records
                .iter()
                .map(|r| store.exercise_reward(r.session).unwrap())
                .collect::<Vec<_>>(),
            expected
        );
        assert_eq!(store.task_pending().unwrap(), 0);
    }
    for store in [&a, &b] {
        let before = store.grants(0).unwrap();
        life_store::sync::synchronize(store).await.unwrap();
        assert_eq!(store.grants(0).unwrap(), before);
    }
    let next = record("2026-12-30", 0);
    persist(&b, &next);
    life_store::sync::synchronize(&b).await.unwrap();
    life_store::sync::synchronize(&a).await.unwrap();
    assert_eq!(reward_totals(&a, "2026-12-30"), (5, 5));
    assert_eq!(
        a.exercise_reward(next.session).unwrap(),
        json!({"life":5,"health":5})
    );
    // Offline allocation corrections remain visible as signed immutable rows.
    assert!(b
        .grants(0)
        .unwrap()
        .iter()
        .any(|g| g["rule"] == "exercise/1" && g["xp"]["life"].as_i64().unwrap_or(0) < 0));
    server.abort();
}
