mod db;
mod management;
mod tasks;

use axum::{
    extract::{
        ws::{Message, WebSocketUpgrade},
        DefaultBodyLimit, State,
    },
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use life_sync::{Batch, Login, Page, Pair, Session};
use rusqlite::Connection;
use std::{
    path::Path,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::sync::{broadcast, Semaphore};

#[derive(Debug)]
pub enum Error {
    Denied,
    Invalid,
    Internal,
    Busy,
}
type Result<T> = std::result::Result<T, Error>;
impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        eprintln!("SQLite: {e}");
        Self::Internal
    }
}
impl From<serde_json::Error> for Error {
    fn from(_: serde_json::Error) -> Self {
        Self::Internal
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        match self {
            Self::Invalid => StatusCode::BAD_REQUEST,
            Self::Denied => StatusCode::UNAUTHORIZED,
            Self::Internal => StatusCode::INTERNAL_SERVER_ERROR,
            Self::Busy => StatusCode::TOO_MANY_REQUESTS,
        }
        .into_response()
    }
}

#[derive(Clone)]
struct App {
    db: Arc<Mutex<Connection>>,
    wake: broadcast::Sender<String>,
    logins: Arc<Semaphore>,
}
impl App {
    async fn run<T: Send + 'static>(
        &self,
        f: impl FnOnce(&mut Connection) -> Result<T> + Send + 'static,
    ) -> Result<T> {
        let db = self.db.clone();
        tokio::task::spawn_blocking(move || {
            let mut guard = db.lock().map_err(|_| Error::Internal)?;
            f(&mut guard)
        })
        .await
        .map_err(|_| Error::Internal)?
    }
}
fn key(headers: &HeaderMap) -> Result<Vec<u8>> {
    let token = headers
        .get("authorization")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.strip_prefix("Bearer "))
        .ok_or(Error::Denied)?;
    Ok(db::digest(token))
}

async fn login(State(app): State<App>, Json(input): Json<Login>) -> Result<Json<Session>> {
    let _permit = app.logins.try_acquire().map_err(|_| Error::Busy)?;
    app.run(move |db| db::login(db, input)).await.map(Json)
}
async fn register(
    State(app): State<App>,
    Json(input): Json<life_sync::Registration>,
) -> Result<Json<Session>> {
    let _permit = app.logins.try_acquire().map_err(|_| Error::Busy)?;
    app.run(move |db| management::register(db, input))
        .await
        .map(Json)
}
async fn devices(State(app): State<App>, headers: HeaderMap) -> Result<Json<life_sync::Devices>> {
    let key = key(&headers)?;
    app.run(move |db| management::devices(db, &key))
        .await
        .map(Json)
}
async fn invite(State(app): State<App>, headers: HeaderMap) -> Result<Json<life_sync::Invitation>> {
    let key = key(&headers)?;
    app.run(move |db| management::invite(db, &key))
        .await
        .map(Json)
}
async fn revoke(
    State(app): State<App>,
    headers: HeaderMap,
    Json(input): Json<life_sync::Revocation>,
) -> Result<Json<()>> {
    let key = key(&headers)?;
    let owner = app
        .run(move |db| management::revoke(db, &key, input.device))
        .await?;
    let _ = app.wake.send(owner);
    Ok(Json(()))
}
async fn code(State(app): State<App>, headers: HeaderMap) -> Result<Json<Pair>> {
    let key = key(&headers)?;
    app.run(move |db| db::code(db, &key)).await.map(Json)
}
async fn pair(State(app): State<App>, Json(input): Json<Pair>) -> Result<Json<Session>> {
    app.run(move |db| db::pair(db, input)).await.map(Json)
}
async fn logout(State(app): State<App>, headers: HeaderMap) -> Result<Json<()>> {
    let key = key(&headers)?;
    app.run(move |db| {
        db.execute("DELETE FROM devices WHERE digest=?", [key])?;
        Ok(())
    })
    .await
    .map(Json)
}
async fn sync(
    State(app): State<App>,
    headers: HeaderMap,
    Json(batch): Json<Batch>,
) -> Result<Json<Page>> {
    let key = key(&headers)?;
    let (owner, changed, page) = app.run(move |db| db::sync(db, &key, batch)).await?;
    if changed {
        let _ = app.wake.send(owner);
    }
    Ok(Json(page))
}
async fn sync_tasks(
    State(app): State<App>,
    headers: HeaderMap,
    Json(batch): Json<life_sync::TaskBatch>,
) -> Result<Json<life_sync::TaskPage>> {
    let key = key(&headers)?;
    let (owner, changed, page) = app.run(move |db| tasks::sync(db, &key, batch)).await?;
    if changed {
        let _ = app.wake.send(owner);
    }
    Ok(Json(page))
}

async fn listen(
    State(app): State<App>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Result<Response> {
    let key = key(&headers)?;
    let mut rx = app.wake.subscribe();
    let auth = key.clone();
    let owner = app.run(move |db| db::authorize(db, &auth)).await?;
    Ok(ws.on_upgrade(move |mut socket| async move {
        if socket.send(Message::Text("ready".into())).await.is_err() {
            return;
        }
        let mut heartbeat = tokio::time::interval(Duration::from_secs(30));
        loop {
            let message = tokio::select! {
                request=socket.recv()=>match request {
                    Some(Ok(Message::Pong(_) | Message::Ping(_)))=>continue,
                    _=>break
                },
                _=heartbeat.tick()=>Message::Ping(Default::default()),
                signal=rx.recv()=>match signal{
                    Ok(id) if id!=owner=>continue,
                    Err(broadcast::error::RecvError::Closed)=>break,
                    _=>Message::Text("sync".into())
                }
            };
            let k = key.clone();
            if app.run(move |db| db::authorize(db, &k)).await.is_err()
                || socket.send(message).await.is_err()
            {
                break;
            }
        }
    }))
}

pub fn add_user(path: &Path, name: &str, password: &str) -> Result<()> {
    db::add_user(&db::open(path)?, name, password)
}
pub fn router(path: &Path) -> Result<Router> {
    let state = App {
        db: Arc::new(Mutex::new(db::open(path)?)),
        wake: broadcast::channel(128).0,
        logins: Arc::new(Semaphore::new(2)),
    };
    Ok(Router::new()
        .route("/health", get(|| async { "ok" }))
        .route("/v1/login", post(login))
        .route("/v1/register", post(register))
        .route("/v1/devices", post(devices))
        .route("/v1/invite", post(invite))
        .route("/v1/revoke", post(revoke))
        .route("/v1/code", post(code))
        .route("/v1/pair", post(pair))
        .route("/v1/logout", post(logout))
        .route("/v1/sync", post(sync))
        .route("/v1/tasks", post(sync_tasks))
        .route("/v1/updates", get(listen))
        .layer(DefaultBodyLimit::max(64 * 1024))
        .with_state(state))
}
