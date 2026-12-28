use life_store::store::Store;
use serde_json::{json, Value};
use std::{
    io::Write,
    path::PathBuf,
    process::{Command, Stdio},
};
use uuid::Uuid;

struct Sandbox(PathBuf);
impl Sandbox {
    fn new() -> Self {
        let path = std::env::temp_dir().join(format!("poke-cli-{}", Uuid::new_v4()));
        std::fs::create_dir(&path).unwrap();
        Self(path)
    }
    fn cli(&self, args: &[&str]) -> Command {
        let mut cmd = Command::new(env!("CARGO_BIN_EXE_poke-life-cli"));
        cmd.env("POKE_LIFE_DATA_DIR", &self.0)
            .args(args)
            .arg("--json");
        cmd
    }
    fn run(&self, args: &[&str]) -> Value {
        let out = self.cli(args).output().unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        serde_json::from_slice(&out.stdout).unwrap()
    }
    fn store(&self) -> Store {
        Store::open(&self.0.join("life.sqlite3")).unwrap()
    }
}
impl Drop for Sandbox {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).unwrap();
    }
}

#[tokio::test(flavor = "multi_thread")]
async fn standalone_cli_uploads_without_the_room_and_receives_one_phone_reward() {
    let env = Sandbox::new();
    let server_db = env.0.join("server.db");
    let password = Uuid::new_v4().to_string();
    life_server::add_user(&server_db, "owner", &password).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let app = life_server::router(&server_db).unwrap();
    let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let api = life_sync::client::Remote::new(&url).unwrap();
    let owner = api
        .login(life_sync::Login {
            username: "owner".into(),
            password,
        })
        .await
        .unwrap();
    let mobile = api
        .pair(api.code(&owner.token).await.unwrap().code)
        .await
        .unwrap();
    let store = env.store();
    store.bind(url.clone(), owner).unwrap();
    let phone = Store::open(std::path::Path::new(":memory:")).unwrap();
    phone.bind(url, mobile).unwrap();
    let file = env.0.join("template.json");
    std::fs::write(&file,r#"{"title":"CLI同步任务","repeat":"once","mode":"minutes","target":60,"life":30,"attributes":{},"skills":[]}"#).unwrap();
    let args = [
        "task",
        "create",
        "--file",
        file.to_str().unwrap(),
        "--request-id",
        "sync-create",
    ];
    let result = env.run(&args);
    let id = result["task"]["id"].as_str().unwrap();
    assert_eq!(result["sync"]["pending"], 0);
    assert_eq!(env.run(&args)["task"]["id"], id);
    life_store::sync::synchronize(&phone).await.unwrap();
    assert_eq!(
        phone.snapshot().unwrap()["tasks"].as_array().unwrap().len(),
        1
    );
    let day = chrono::Local::now().date_naive().to_string();
    phone
        .edit_tasks(&day, None, |tasks, _| {
            tasks[0]["plan"]["value"] = json!(60);
            tasks[0]["done"] = json!(day);
            Ok(Value::Null)
        })
        .unwrap();
    life_store::sync::synchronize(&phone).await.unwrap();
    let listed = env.run(&["task", "list", "--today"]);
    assert_eq!(listed["tasks"][0]["done"], day);
    assert_eq!(env.run(&args)["replayed"], true);
    let total = |s: &Store| {
        s.grants(0)
            .unwrap()
            .iter()
            .filter_map(|g| g["xp"]["life"].as_i64())
            .sum::<i64>()
    };
    assert_eq!(total(&store), 30);
    assert_eq!(total(&phone), 30);
    drop(store);
    drop(phone);
    server.abort();
    let _ = server.await;
}

#[test]
fn room_and_cli_share_one_persistent_ledger() {
    let env = Sandbox::new();
    let room = env.store();
    let id = Uuid::new_v4().to_string();
    let skills = json!({"skills":[{"id":id,"name":"Rust","fields":["工作"],"initial":10}]});
    room.save_room(vec![], "小满".to_owned(), false, 17, skills.clone(), 0)
        .unwrap();
    let t = json!({"title":"学习 Rust","repeat":"daily","mode":"minutes","target":30,"life":110,
 "attributes":{"学识":90},"skills":[{"name":"rust","xp":145}]});
    let file = env.0.join("任务.json");
    std::fs::write(&file, format!("\u{feff}{t}")).unwrap();
    let args = [
        "task",
        "create",
        "--file",
        file.to_str().unwrap(),
        "--request-id",
        "one",
    ];
    let first = env.run(&args);
    let key = first["task"]["id"].as_str().unwrap();
    assert_eq!(env.run(&args)["replayed"], true);
    assert_eq!(room.cli_revision().unwrap(), (1, 0));
    assert_eq!(
        room.save_room(vec![], "旧".into(), true, 0, skills, 0)
            .unwrap_err(),
        "STALE_ROOM"
    );
    let snapshot = room.snapshot().unwrap();
    assert_eq!(snapshot["tasks"].as_array().unwrap().len(), 1);
    assert_eq!(
        snapshot["library"]["skills"][0]["fields"],
        json!(["工作", "学识"])
    );
    assert_eq!(snapshot["musicVolume"], 17);
    assert_eq!(snapshot["sound"], false);
    let progress = [
        "task",
        "progress",
        key,
        "--add",
        "15",
        "--request-id",
        "two",
    ];
    assert_eq!(env.run(&progress)["task"]["plan"]["value"], 15);
    assert_eq!(env.run(&progress)["replayed"], true);
    assert_eq!(
        env.run(&["task", "list", "--today"])["tasks"][0]["plan"]["value"],
        15
    );
    assert!(room.grants(0).unwrap().is_empty());
    assert!(!env
        .cli(&[
            "task",
            "progress",
            key,
            "--add",
            "10",
            "--request-id",
            "two"
        ])
        .output()
        .unwrap()
        .status
        .success());
    assert!(!env
        .cli(&["task", "progress", key, "--add", "1000000000"])
        .output()
        .unwrap()
        .status
        .success());
    env.run(&["task", "progress", key, "--add", "15"]);
    assert_eq!(env.run(&["task", "complete", key])["changed"], false);
    assert_eq!(room.cli_revision().unwrap(), (3, 1));
    let status = env.run(&["character", "status"]);
    assert_eq!(status["todayXP"], 110);
    assert_eq!(
        status["life"],
        json!({"xp":110,"level":2,"current":10,"needed":120})
    );
    assert_eq!(status["attributes"]["学识"]["current"], 10);
    let list = env.run(&["skill", "list"]);
    assert_eq!(
        list["skills"][0]["progress"],
        json!({"level":11,"current":5,"needed":150,"xp":145})
    );
    assert_eq!(list["skills"].as_array().unwrap().len(), 1);
    env.run(&["task", "progress", key, "--add", "-1"]);
    assert_eq!(env.run(&["character", "status"])["life"]["xp"], 0);
    env.run(&["task", "complete", key]);
    assert_eq!(room.grants(0).unwrap().len(), 3);
    assert_eq!(env.run(&["task", "list"])["tasks"], json!([]));
    assert_eq!(env.run(&["task", "list", "--today"])["tasks"][0]["id"], key);
}

#[test]
fn legacy_and_stdin_and_parallel_writes() {
    let env = Sandbox::new();
    let room = env.store();
    room.save_room(
        vec![json!({"id":"old","created":"2026-12-20","title":"旧任务","done":null})],
        "小满".into(),
        true,
        30,
        json!({"skills":[]}),
        0,
    )
    .unwrap();
    env.run(&["task", "complete", "old"]);
    assert!(room.snapshot().unwrap()["tasks"][0].get("plan").is_none());
    let mut cmd = env
        .cli(&["task", "create", "--file", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    cmd.stdin
        .take()
        .unwrap()
        .write_all(include_bytes!(
            "../../../../../../docs/examples/sunset.json"
        ))
        .unwrap();
    let out = cmd.wait_with_output().unwrap();
    assert!(out.status.success());
    let value: Value = serde_json::from_slice(&out.stdout).unwrap();
    let id = value["task"]["id"].as_str().unwrap();
    assert_eq!(
        env.run(&["skill", "list"])["skills"][0]["discovered"],
        false
    );
    let jobs: Vec<_> = (0..5)
        .map(|_| {
            env.cli(&["task", "complete", id])
                .stdout(Stdio::null())
                .spawn()
                .unwrap()
        })
        .collect();
    for mut cmd in jobs {
        assert!(cmd.wait().unwrap().success());
    }
    assert_eq!(room.grants(0).unwrap().len(), 2);
    assert_eq!(
        env.run(&["skill", "list"])["skills"][0]["progress"]["current"],
        30
    );
    assert_eq!(env.run(&["character", "status"])["life"]["xp"], 45);
}
