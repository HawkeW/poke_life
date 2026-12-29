use life_store::store::{ExerciseRecord, Store};
use serde_json::json;
use uuid::Uuid;
fn completion() -> ExerciseRecord {
    ExerciseRecord {
        session: Uuid::new_v4(),
        action: "toe-taps".into(),
        label: "归属回归".into(),
        day: "2026-12-29".parse().unwrap(),
        duration: 26000,
    }
}
fn bind(store: &Store) {
    store
        .bind(
            "https://example.org".into(),
            life_sync::Session {
                account: Uuid::new_v4(),
                username: "isolated".into(),
                device: Uuid::new_v4(),
                token: "test-fixture".into(),
            },
        )
        .unwrap()
}
#[test]
fn failed_unbound_completion_keeps_local_origin_after_binding_restart_and_retry() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("save.db");
    let s = Store::open(&path).unwrap();
    let record = completion();
    let origin = s.begin_exercise(record.clone()).unwrap();
    assert!(origin["binding"].is_null());
    drop(s);
    let s = Store::open(&path).unwrap();
    bind(&s);
    s.record_exercise(record.clone(), origin.clone()).unwrap();
    s.record_exercise(record.clone(), origin).unwrap();
    assert_eq!(s.task_pending().unwrap(), 0);
    assert_eq!(s.snapshot().unwrap()["tasks"].as_array().unwrap().len(), 1);
    drop(s);
    let s = Store::open(&path).unwrap();
    assert_eq!(s.task_pending().unwrap(), 0);
    assert!(s.exercise_already_saved(&record).unwrap());
    let pending = s.begin_exercise(record.clone()).unwrap();
    s.record_exercise(record, pending).unwrap();
    assert_eq!(s.task_pending().unwrap(), 0);
}
#[test]
fn mismatched_world_account_or_scope_cannot_insert_records() {
    let dir = tempfile::tempdir().unwrap();
    let s = Store::open(&dir.path().join("a.db")).unwrap();
    bind(&s);
    let record = completion();
    let origin = s.begin_exercise(record.clone()).unwrap();
    let other = Store::open(&dir.path().join("b.db")).unwrap();
    assert!(other
        .record_exercise(record.clone(), origin.clone())
        .is_err());
    let mut tampered = origin.clone();
    tampered["binding"] = json!(null);
    assert!(s.record_exercise(record.clone(), tampered).is_err());
    let mut binding = s.device("binding").unwrap().unwrap();
    binding["account"] = json!(Uuid::new_v4());
    s.set_device("binding", binding).unwrap();
    assert!(s.record_exercise(record, origin).is_err());
    assert_eq!(s.snapshot().unwrap()["tasks"].as_array().unwrap().len(), 0);
}
#[test]
fn old_unscoped_pending_is_only_acknowledged_when_already_present() {
    let s = Store::open(std::path::Path::new(":memory:")).unwrap();
    let record = completion();
    assert!(!s.exercise_already_saved(&record).unwrap());
    let origin = s.begin_exercise(record.clone()).unwrap();
    s.record_exercise(record.clone(), origin).unwrap();
    assert!(s.exercise_already_saved(&record).unwrap());
    let other = Store::open(std::path::Path::new(":memory:")).unwrap();
    assert!(!other.exercise_already_saved(&record).unwrap());
}
#[test]
fn concurrent_entry_consumption_returns_true_once() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("save.db");
    let s = Store::open(&path).unwrap();
    s.set_device("exercise_open", json!(true)).unwrap();
    let workers: Vec<_> = (0..8)
        .map(|_| {
            let p = path.clone();
            std::thread::spawn(move || Store::open(&p).unwrap().consume_exercise_open().unwrap())
        })
        .collect();
    assert_eq!(
        workers
            .into_iter()
            .map(|w| w.join().unwrap())
            .filter(|value| *value)
            .count(),
        1
    );
    assert!(!s.consume_exercise_open().unwrap());
}
#[test]
fn restore_replaces_world_scope_instead_of_reusing_current_drafts() {
    let dir = tempfile::tempdir().unwrap();
    let a = Store::open(&dir.path().join("a.db")).unwrap();
    let record = completion();
    let origin = a.begin_exercise(record.clone()).unwrap();
    let b = Store::open(&dir.path().join("b.db")).unwrap();
    let different = b.begin_exercise(completion()).unwrap();
    let backup = dir.path().join("b.sqlite3");
    b.backup(&backup).unwrap();
    a.restore(&backup).unwrap();
    assert_ne!(origin["world"], different["world"]);
    assert!(a.record_exercise(record, origin).is_err());
    assert_eq!(a.snapshot().unwrap()["tasks"].as_array().unwrap().len(), 0);
}
