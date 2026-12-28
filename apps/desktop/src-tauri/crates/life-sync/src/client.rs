use super::*;
use reqwest::{Client, StatusCode, Url};
use serde::de::DeserializeOwned;
use std::time::Duration;
use tokio_tungstenite::{
    connect_async, tungstenite::client::IntoClientRequest, MaybeTlsStream, WebSocketStream,
};
pub type Socket = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;
pub const DENIED: &str = "账号、密码、配对码或设备授权无效";
pub const OFFLINE: &str = "暂时无法连接，进度已保存在本机";
type Result<T> = std::result::Result<T, String>;
#[derive(Clone)]
pub struct Remote {
    http: Client,
    base: String,
}
impl Remote {
    pub fn new(server: &str) -> Result<Self> {
        let url = Url::parse(server.trim()).map_err(|_| "请输入服务地址")?;
        let local = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        if !(url.scheme() == "https" || local && url.scheme() == "http")
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err("请使用 HTTPS 地址，本机测试可使用 http://127.0.0.1:3840".into());
        }
        let http = Client::builder()
            .timeout(Duration::from_secs(12))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|_| OFFLINE)?;
        Ok(Self {
            http,
            base: url.as_str().trim_end_matches('/').to_owned(),
        })
    }
    async fn post<T: DeserializeOwned>(
        &self,
        path: &str,
        token: Option<&str>,
        input: impl Serialize,
    ) -> Result<T> {
        let mut request = self
            .http
            .post(format!("{}/v1/{path}", self.base))
            .json(&input);
        if let Some(key) = token {
            request = request.bearer_auth(key);
        }
        let mut res = request.send().await.map_err(|_| OFFLINE)?;
        match res.status() {
            StatusCode::OK => {}
            StatusCode::UNAUTHORIZED => return Err(DENIED.into()),
            StatusCode::BAD_REQUEST => return Err("服务端拒绝变更，请检查存档和服务版本".into()),
            _ => return Err(OFFLINE.into()),
        }
        let mut body = Vec::new();
        while let Some(part) = res.chunk().await.map_err(|_| OFFLINE)? {
            if body.len() + part.len() > 512 * 1024 {
                return Err("同步响应过大".into());
            }
            body.extend_from_slice(&part);
        }
        serde_json::from_slice(&body).map_err(|_| "服务响应格式错误".into())
    }
    pub fn base(&self) -> String {
        self.base.clone()
    }
    pub async fn login(&self, input: Login) -> Result<Session> {
        self.post("login", None, input).await
    }
    pub async fn pair(&self, code: String) -> Result<Session> {
        self.post("pair", None, Pair { code }).await
    }
    pub async fn code(&self, token: &str) -> Result<Pair> {
        self.post("code", Some(token), ()).await
    }
    pub async fn logout(&self, token: &str) -> Result<()> {
        self.post("logout", Some(token), ()).await
    }
    pub async fn exchange(&self, token: &str, batch: &Batch) -> Result<Page> {
        self.post("sync", Some(token), batch).await
    }
    pub async fn exchange_tasks(&self, token: &str, batch: &TaskBatch) -> Result<TaskPage> {
        self.post("tasks", Some(token), batch).await
    }
    pub async fn devices(&self, token: &str) -> Result<Devices> {
        self.post("devices", Some(token), ()).await
    }
    pub async fn revoke(&self, token: &str, device: uuid::Uuid) -> Result<()> {
        self.post("revoke", Some(token), Revocation { device })
            .await
    }
    pub async fn invite(&self, token: &str) -> Result<Invitation> {
        self.post("invite", Some(token), ()).await
    }
    pub async fn register(&self, input: Registration) -> Result<Session> {
        self.post("register", None, input).await
    }
    pub async fn subscribe(&self, token: &str) -> Result<Socket> {
        let mut req = format!("{}/v1/updates", self.base.replacen("http", "ws", 1))
            .into_client_request()
            .map_err(|_| OFFLINE)?;
        req.headers_mut().insert(
            "Authorization",
            format!("Bearer {token}").parse().map_err(|_| DENIED)?,
        );
        let (socket, _) = tokio::time::timeout(Duration::from_secs(8), connect_async(req))
            .await
            .map_err(|_| OFFLINE)?
            .map_err(|_| OFFLINE)?;
        Ok(socket)
    }
}
