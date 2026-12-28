use crate::store::{Result, Store};
use futures_util::StreamExt;
use life_sync::{
    client::{Remote, Socket, DENIED},
    Login, Session,
};
use serde::Serialize;
use std::{
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::Notify;

pub struct Worker {
    wake: Notify,
    inactive: AtomicBool,
    status: Mutex<Progress>,
    login: tokio::sync::Mutex<()>,
}
impl Default for Worker {
    fn default() -> Self {
        Self {
            wake: Notify::new(),
            inactive: AtomicBool::new(cfg!(mobile)),
            status: Mutex::new(Progress::default()),
            login: tokio::sync::Mutex::new(()),
        }
    }
}

#[derive(Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Progress {
    last_sync: Option<String>,
    error: Option<String>,
    live: bool,
}
#[derive(Serialize)]
pub struct Status {
    server: String,
    username: String,
    connected: bool,
    pending: u64,
    #[serde(flatten)]
    progress: Progress,
}
#[tauri::command]
pub fn sync_status(store: State<'_, Store>, worker: State<'_, Worker>) -> Result<Status> {
    let b = store.binding()?;
    let progress = worker.status.lock().map_err(|e| e.to_string())?.clone();
    Ok(Status {
        server: b.as_ref().map(|b| b.server.clone()).unwrap_or_default(),
        username: b.as_ref().map(|b| b.username.clone()).unwrap_or_default(),
        connected: b.is_some_and(|b| b.session.is_some()),
        pending: store.pending()? + store.task_pending()?,
        progress,
    })
}
fn connection(store: &Store) -> Result<Option<(Remote, Session)>> {
    let Some(b) = store.binding()? else {
        return Ok(None);
    };
    let Some(s) = b.session else { return Ok(None) };
    Ok(Some((Remote::new(&b.server)?, s)))
}
async fn bind_session(app: &AppHandle, remote: &Remote, session: Session) -> Result<()> {
    if let Err(e) = app.state::<Store>().bind(remote.base(), session.clone()) {
        let _ = remote.logout(&session.token).await;
        return Err(e);
    }
    let worker = app.state::<Worker>();
    *worker.status.lock().map_err(|e| e.to_string())? = Progress::default();
    worker.wake.notify_one();
    Ok(())
}
#[tauri::command]
pub async fn sync_login(
    app: AppHandle,
    server: String,
    username: String,
    password: String,
    code: String,
) -> Result<()> {
    let worker = app.state::<Worker>();
    let _lock = worker.login.lock().await;
    let store = app.state::<Store>();
    if connection(&store)?.is_some() {
        return Err("请先退出当前设备".into());
    }
    let remote = Remote::new(&server)?;
    let session = if code.is_empty() {
        remote.login(Login { username, password }).await?
    } else {
        remote.pair(code).await?
    };
    bind_session(&app, &remote, session).await
}
#[tauri::command]
pub async fn sync_register(
    app: AppHandle,
    server: String,
    username: String,
    password: String,
    invite: String,
) -> Result<()> {
    let worker = app.state::<Worker>();
    let _lock = worker.login.lock().await;
    if app.state::<Store>().binding()?.is_some() {
        return Err("注册新玩家请使用未绑定的独立存档".into());
    }
    let remote = Remote::new(&server)?;
    let session = remote
        .register(life_sync::Registration {
            username,
            password,
            invite,
        })
        .await?;
    bind_session(&app, &remote, session)
        .await
        .map_err(|e| format!("账号已创建，请使用账号登录重试 · {e}"))
}
#[tauri::command]
pub async fn sync_devices(app: AppHandle) -> Result<life_sync::Devices> {
    let (remote, s) = connection(&app.state::<Store>())?.ok_or("请先登录")?;
    remote.devices(&s.token).await
}
#[tauri::command]
pub async fn sync_invite(app: AppHandle) -> Result<life_sync::Invitation> {
    let (remote, s) = connection(&app.state::<Store>())?.ok_or("请先登录")?;
    remote.invite(&s.token).await
}
#[tauri::command]
pub async fn sync_revoke(app: AppHandle, device: String) -> Result<()> {
    let worker = app.state::<Worker>();
    let _lock = worker.login.lock().await;
    let store = app.state::<Store>();
    let (remote, s) = connection(&store)?.ok_or("请先登录")?;
    let device = device.parse().map_err(|_| "无效设备标识")?;
    remote.revoke(&s.token, device).await?;
    if device == s.device {
        store.disconnect(device)?;
        worker.wake.notify_one();
    }
    Ok(())
}
#[tauri::command]
pub async fn sync_code(app: AppHandle) -> Result<String> {
    let (remote, s) = connection(&app.state::<Store>())?.ok_or("请先登录")?;
    Ok(remote.code(&s.token).await?.code)
}
#[tauri::command]
pub async fn sync_logout(app: AppHandle) -> Result<()> {
    let worker = app.state::<Worker>();
    let _lock = worker.login.lock().await;
    let store = app.state::<Store>();
    if let Some((remote, s)) = connection(&store)? {
        remote.logout(&s.token).await?;
        store.disconnect(s.device)?;
        worker.wake.notify_one();
    }
    Ok(())
}
pub fn wake(app: &AppHandle) {
    app.state::<Worker>().wake.notify_one();
}
#[tauri::command]
pub fn sync_now(app: AppHandle, active: bool) {
    if cfg!(mobile) {
        app.state::<Worker>()
            .inactive
            .store(!active, Ordering::Relaxed);
    }
    wake(&app);
}
async fn push_pull(app: &AppHandle, remote: &Remote, s: &Session, live: bool) -> Result<()> {
    let store = app.state::<Store>();
    let before = store.snapshot()?;
    let mut recent_water = false;
    loop {
        let batch = store.batch()?;
        let page = remote.exchange(&s.token, &batch).await?;
        recent_water |= page.changes.iter().any(|c| {
            c.seq > batch.cursor
                && !batch.events.iter().any(|e| e.id == c.event.id)
                && c.event.action == life_sync::Action::Drink
                && (-5..=30).contains(&(chrono::Local::now().timestamp() - c.event.at.timestamp()))
        });
        if page.changes.is_empty() && (!batch.events.is_empty() || page.more) {
            return Err("服务器没有确认打卡记录".into());
        }
        if store.receive(s.device, &page)? {
            #[cfg(desktop)]
            if let Some(at) = page.changes.iter().rev().find_map(|c| {
                if c.event.action == life_sync::Action::Drink
                    && c.event.day == chrono::Local::now().date_naive()
                {
                    Some(c.event.at.timestamp())
                } else {
                    None
                }
            }) {
                crate::scheduler::remote_drink(app, at);
            }
            let _ = app.emit("water-synced", ());
        }
        if !page.more && store.pending()? == 0 {
            break;
        }
    }
    let tasks = life_store::sync::synchronize_tasks(&store, remote, s).await?;
    if tasks.changed {
        let _ = app.emit("tasks-synced", ());
    }
    #[cfg(desktop)]
    {
        let feedback = life_sync::feedback(
            &before,
            &store.snapshot()?,
            live,
            &tasks.recent_tasks,
            recent_water,
        );
        if feedback.completed || feedback.level.is_some() {
            let _ = app.emit_to("pet", "sync-feedback", feedback);
        }
    }
    #[cfg(mobile)]
    let _ = (before, live, recent_water);
    Ok(())
}

async fn notification(socket: &mut Option<Socket>) -> bool {
    let Some(stream) = socket else {
        return std::future::pending().await;
    };
    loop {
        match tokio::time::timeout(Duration::from_secs(75), stream.next()).await {
            Ok(Some(Ok(msg))) if msg.is_text() => return msg.to_text().ok() == Some("sync"),
            Ok(Some(Ok(msg))) if msg.is_ping() || msg.is_pong() => continue,
            _ => {
                *socket = None;
                return false;
            }
        }
    }
}

// One owner for the cursor and socket. Wakeups coalesce while an exchange is in flight.
pub async fn run(app: AppHandle) {
    let worker = app.state::<Worker>();
    let mut socket = None;
    let mut device = None;
    let mut retry = 2;
    let mut live = false;
    loop {
        let settings = connection(&app.state::<Store>());
        let Some((remote, s)) = settings
            .ok()
            .flatten()
            .filter(|_| !worker.inactive.load(Ordering::Relaxed))
        else {
            socket = None;
            device = None;
            live = false;
            worker.wake.notified().await;
            continue;
        };
        if device != Some(s.device) {
            socket = None;
            device = Some(s.device);
            live = false;
        }
        let result = push_pull(&app, &remote, &s, live).await;
        if result.is_ok() {
            retry = 2;
            if socket.is_none() {
                socket = remote.subscribe(&s.token).await.ok();
            }
        } else {
            socket = None;
            retry = (retry * 2).min(60);
            if result.as_ref().is_err_and(|err| err == DENIED) {
                let _ = app.state::<Store>().disconnect(s.device);
            }
        }
        if let Ok(mut p) = worker.status.lock() {
            p.live = socket.is_some();
            if result.is_ok() {
                p.last_sync = Some(chrono::Local::now().to_rfc3339());
            }
            p.error = result.err();
        }
        let delay = if socket.is_some() { 90 } else { retry.max(5) };
        live = tokio::select! {
            _=worker.wake.notified()=>false,
            _=tokio::time::sleep(Duration::from_secs(delay))=>false,
            value=notification(&mut socket)=>value,
        };
    }
}
