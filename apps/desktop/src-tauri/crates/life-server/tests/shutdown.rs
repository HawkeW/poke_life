use futures_util::StreamExt;
use life_sync::{client::Remote, Batch, Login};
use std::{
    io::{Read, Write},
    time::Duration,
};
use uuid::Uuid;

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn shutdown_closes_idle_updates_drains_an_active_request_and_preserves_its_commit() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("server.db");
    let password = Uuid::new_v4().to_string();
    life_server::add_user(&path, "owner", &password).unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    let api = Remote::new(&format!("http://{address}")).unwrap();
    let (stop, stopped) = tokio::sync::oneshot::channel();
    let file = path.clone();
    let server = tokio::spawn(async move {
        life_server::serve(listener, &file, async {
            stopped.await.unwrap();
        })
        .await
        .unwrap()
    });
    let session = api
        .login(Login {
            username: "owner".into(),
            password,
        })
        .await
        .unwrap();
    let mut updates = api.subscribe(&session.token).await.unwrap();
    let mut silent = api.subscribe(&session.token).await.unwrap();
    updates.next().await.unwrap().unwrap();
    silent.next().await.unwrap().unwrap();
    let event = life_core::Event {
        id: Uuid::new_v4(),
        day: "2026-12-29".parse().unwrap(),
        at: "2026-12-29T08:00:00+08:00".parse().unwrap(),
        action: life_sync::Action::Drink,
    };
    let body = serde_json::to_string(&Batch {
        cursor: 0,
        events: vec![event.clone()],
    })
    .unwrap();
    let token = session.token.clone();
    let (started, ready) = tokio::sync::oneshot::channel();
    let (finish, finish_rx) = std::sync::mpsc::channel();
    let request = tokio::task::spawn_blocking(move || {
        let mut stream = std::net::TcpStream::connect(address).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        write!(stream,"POST /v1/sync HTTP/1.1\r\nHost: {address}\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nExpect: 100-continue\r\nConnection: close\r\n\r\n",body.len()).unwrap();
        let mut interim = Vec::new();
        while !interim.ends_with(b"\r\n\r\n") {
            let mut byte = [0];
            stream.read_exact(&mut byte).unwrap();
            interim.push(byte[0]);
        }
        assert!(interim.starts_with(b"HTTP/1.1 100"));
        let half = body.len() / 2;
        stream.write_all(&body.as_bytes()[..half]).unwrap();
        started.send(()).unwrap();
        finish_rx.recv_timeout(Duration::from_secs(3)).unwrap();
        stream.write_all(&body.as_bytes()[half..]).unwrap();
        let mut response = String::new();
        stream.read_to_string(&mut response).unwrap();
        assert!(response.starts_with("HTTP/1.1 200"), "{response}");
    });
    ready.await.unwrap();
    stop.send(()).unwrap();
    tokio::time::timeout(Duration::from_secs(2), async {
        loop {
            match updates.next().await {
                Some(Ok(message)) if message.is_close() => break,
                None => break,
                Some(Ok(_)) => {}
                Some(Err(error)) => panic!("unexpected update close: {error}"),
            }
        }
    })
    .await
    .unwrap();
    assert!(
        !server.is_finished(),
        "active request must finish before shutdown"
    );
    finish.send(()).unwrap();
    request.await.unwrap();
    // The second upgraded client never acknowledges its close frame.
    tokio::time::timeout(Duration::from_secs(2), server)
        .await
        .unwrap()
        .unwrap();
    drop(silent);
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let api = Remote::new(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
    let (stop, stopped) = tokio::sync::oneshot::channel();
    let server = tokio::spawn(async move {
        life_server::serve(listener, &path, async {
            stopped.await.unwrap();
        })
        .await
        .unwrap()
    });
    let page = api
        .exchange(
            &session.token,
            &Batch {
                cursor: 0,
                events: vec![event],
            },
        )
        .await
        .unwrap();
    assert_eq!(page.changes.len(), 1);
    assert_eq!(page.changes[0].cups, 1);
    stop.send(()).unwrap();
    tokio::time::timeout(Duration::from_secs(2), server)
        .await
        .unwrap()
        .unwrap();
}
