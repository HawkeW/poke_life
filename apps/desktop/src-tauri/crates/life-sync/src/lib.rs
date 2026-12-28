pub use life_core::feedback::feedback;
mod management;
pub use life_core::Action;
pub use management::*;
// Protocol v1. Each account has its own contiguous server sequence.
use life_core::{Event, Gift};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[cfg(feature = "client")]
pub mod client;
pub const LIMIT: usize = 64;

#[derive(Serialize, Deserialize)]
pub struct Login {
    pub username: String,
    pub password: String,
}
#[derive(Serialize, Deserialize)]
pub struct Pair {
    pub code: String,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Session {
    pub account: Uuid,
    pub username: String,
    pub device: Uuid,
    pub token: String,
}
#[derive(Serialize, Deserialize, Clone)]
pub struct Binding {
    pub server: String,
    pub account: Uuid,
    pub username: String,
    pub session: Option<Session>,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Batch {
    pub cursor: u64,
    pub events: Vec<Event>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Change {
    pub seq: u64,
    pub event: Event,
    pub cups: i64,
    pub xp: (i64, i64),
    pub gift: Option<Gift>,
}
#[derive(Serialize, Deserialize, Debug)]
pub struct Page {
    pub changes: Vec<Change>,
    pub more: bool,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct TaskBatch {
    pub cursor: u64,
    pub events: Vec<life_core::tasks::TaskEvent>,
}
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TaskChange {
    pub seq: u64,
    pub event: life_core::tasks::TaskEvent,
    pub result: serde_json::Value,
    pub xp: std::collections::BTreeMap<String, i64>,
}
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TaskPage {
    pub changes: Vec<TaskChange>,
    pub more: bool,
}
