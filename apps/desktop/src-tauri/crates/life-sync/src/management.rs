use serde::{Deserialize, Serialize};
use uuid::Uuid;
#[derive(Debug, Serialize, Deserialize)]
pub struct Device {
    pub id: Uuid,
    pub current: bool,
    pub created: i64,
}
#[derive(Debug, Serialize, Deserialize)]
pub struct Devices {
    pub admin: bool,
    pub devices: Vec<Device>,
}
#[derive(Serialize, Deserialize)]
pub struct Invitation {
    pub code: String,
    pub expires: i64,
}
#[derive(Serialize, Deserialize)]
pub struct Registration {
    pub username: String,
    pub password: String,
    pub invite: String,
}
#[derive(Serialize, Deserialize)]
pub struct Revocation {
    pub device: Uuid,
}
