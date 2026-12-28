//! Operation-based task rules shared by the local store and server.
use chrono::{DateTime, FixedOffset, NaiveDate};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use uuid::Uuid;

pub const MAX_PROGRESS: i64 = 1_000_000_000;
const FIELDS: [&str; 6] = ["工作", "健康", "学识", "创造", "社交", "生活"];
type Result<T> = std::result::Result<T, String>;

pub fn settlement(task: &Value) -> Result<BTreeMap<String, i64>> {
    if task["done"].is_null() {
        return Ok(BTreeMap::new());
    }
    let fallback = json!({"life":15});
    let source = task["plan"]
        .get("xp")
        .unwrap_or(&fallback)
        .as_object()
        .ok_or_else(invalid)?;
    if !source.contains_key("life") || source.values().any(|v| !amount(v, 100000)) {
        return Err(invalid());
    }
    source
        .iter()
        .map(|(key, value)| Ok((key.clone(), value.as_i64().ok_or_else(invalid)?)))
        .collect()
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct TaskEvent {
    pub id: Uuid,
    pub day: NaiveDate,
    pub at: DateTime<FixedOffset>,
    pub action: TaskOp,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum TaskOp {
    Create(Value),
    Rename { id: String, title: String },
    Progress { id: String, delta: i64 },
    Complete { id: String, done: bool },
    Delete { id: String, deleted: bool },
    Skill(Value),
    Template(Value),
}
#[derive(Clone, Default, Debug, Serialize, Deserialize)]
pub struct TaskWorld {
    pub tasks: BTreeMap<String, Value>,
    pub skills: BTreeMap<String, Value>,
    pub templates: BTreeMap<String, Value>,
}
fn invalid() -> String {
    "无效任务变更".into()
}
fn text<'a>(value: &'a Value, key: &str, max: usize) -> Result<&'a str> {
    value[key]
        .as_str()
        .filter(|s| !s.trim().is_empty() && s.encode_utf16().count() <= max)
        .ok_or_else(invalid)
}
fn date(value: &Value, key: &str) -> Result<()> {
    text(value, key, 10)?
        .parse::<NaiveDate>()
        .map(|_| ())
        .map_err(|_| invalid())
}
fn amount(value: &Value, max: i64) -> bool {
    value.as_i64().is_some_and(|n| (0..=max).contains(&n))
}
fn rewards(value: &Value) -> Result<()> {
    let xp = value.as_object().ok_or_else(invalid)?;
    if !xp.contains_key("life")
        || xp.len() > 32
        || xp.iter().any(|(key, n)| {
            !amount(n, 100000)
                || !(key == "life"
                    || FIELDS.contains(&key.as_str())
                    || key
                        .strip_prefix("skill/")
                        .is_some_and(|id| id.parse::<Uuid>().is_ok()))
        })
    {
        return Err(invalid());
    }
    Ok(())
}
pub fn validate_task(task: &Value) -> Result<()> {
    if task.get("done").is_none() {
        return Err(invalid());
    }
    text(task, "id", 160)?;
    text(task, "title", 48)?;
    date(task, "created")?;
    if !task["done"].is_null() {
        date(task, "done")?;
    }
    if task.get("deleted").is_some_and(|v| !v.is_boolean()) {
        return Err(invalid());
    }
    if let Some(plan) = task.get("plan") {
        if !matches!(plan["mode"].as_str(), Some("check" | "count" | "minutes"))
            || !plan["target"]
                .as_i64()
                .is_some_and(|n| (1..=10000).contains(&n))
            || !amount(&plan["value"], MAX_PROGRESS)
            || plan["mode"] == "check" && plan["target"] != 1
            || plan
                .get("series")
                .is_some_and(|v| v.as_str().is_none_or(|id| id.parse::<Uuid>().is_err()))
        {
            return Err(invalid());
        }
        rewards(&plan["xp"])?;
    }
    Ok(())
}
pub fn task_key(task: &Value) -> Result<String> {
    validate_task(task)?;
    Ok(if let Some(series) = task["plan"]["series"].as_str() {
        format!(
            "daily/{series}/{}",
            task["created"].as_str().ok_or_else(invalid)?
        )
    } else {
        text(task, "id", 160)?.into()
    })
}
fn skill(value: &Value) -> Result<String> {
    let id = text(value, "id", 36)?;
    id.parse::<Uuid>().map_err(|_| invalid())?;
    text(value, "name", 32)?;
    let fields = value["fields"].as_array().ok_or_else(invalid)?;
    if fields.len() > 6
        || fields
            .iter()
            .any(|f| f.as_str().is_none_or(|s| !FIELDS.contains(&s)))
        || value
            .get("initial")
            .is_some_and(|v| !v.as_i64().is_some_and(|n| (1..=9999).contains(&n)))
    {
        return Err(invalid());
    }
    Ok(id.into())
}
fn template(value: &Value) -> Result<String> {
    const KEYS: [&str; 7] = [
        "title",
        "repeat",
        "mode",
        "target",
        "life",
        "attributes",
        "skills",
    ];
    if value
        .as_object()
        .is_none_or(|v| v.len() != KEYS.len() || v.keys().any(|k| !KEYS.contains(&k.as_str())))
    {
        return Err(invalid());
    }
    let key = text(value, "title", 48)?.to_owned();
    if !matches!(value["repeat"].as_str(), Some("once" | "daily"))
        || !matches!(value["mode"].as_str(), Some("check" | "count" | "minutes"))
        || !value["target"]
            .as_i64()
            .is_some_and(|n| (1..=10000).contains(&n))
        || value["mode"] == "check" && value["target"] != 1
        || !amount(&value["life"], 100000)
    {
        return Err(invalid());
    }
    let attrs = value["attributes"].as_object().ok_or_else(invalid)?;
    if attrs
        .iter()
        .any(|(k, v)| !FIELDS.contains(&k.as_str()) || !amount(v, 100000))
    {
        return Err(invalid());
    }
    let skills = value["skills"].as_array().ok_or_else(invalid)?;
    if skills.len() > 12 {
        return Err(invalid());
    }
    let mut names = std::collections::HashSet::new();
    for s in skills {
        let name = text(s, "name", 32)?;
        let normalized = icu_normalizer::ComposingNormalizer::new_nfkc()
            .normalize(name.trim())
            .to_lowercase();
        if !names.insert(normalized)
            || s.as_object()
                .is_none_or(|v| v.len() != 2 || !v.contains_key("name") || !v.contains_key("xp"))
        {
            return Err(invalid());
        }
        if !s["xp"].as_i64().is_some_and(|n| (1..=100000).contains(&n)) {
            return Err(invalid());
        }
    }
    Ok(key)
}
impl TaskWorld {
    pub fn apply(&mut self, event: &TaskEvent) -> Result<Value> {
        if serde_json::to_vec(event).map_err(|_| invalid())?.len() > 24 * 1024 {
            return Err(invalid());
        }
        match &event.action {
            TaskOp::Create(task) => {
                let key = task_key(task)?;
                if !task["done"].is_null() || task["plan"].is_object() && task["plan"]["value"] != 0
                {
                    return Err(invalid());
                }
                let mut created = task.clone();
                created["id"] = json!(key);
                if let Some(existing) = self.tasks.get(&key) {
                    // Two devices can independently instantiate one series/day.
                    if task["plan"]["series"].is_null()
                        || existing["plan"]["series"] != task["plan"]["series"]
                        || existing["created"] != task["created"]
                    {
                        return Err(invalid());
                    }
                    return Ok(existing.clone());
                }
                self.tasks.insert(key, created.clone());
                Ok(created)
            }
            TaskOp::Skill(value) => {
                let id = skill(value)?;
                let mut merged = value.clone();
                if let Some(old) = self.skills.get(&id) {
                    if !old["initial"].is_null() {
                        merged["initial"] = old["initial"].clone();
                    }
                    let fields = merged["fields"].as_array_mut().ok_or_else(invalid)?;
                    for f in old["fields"].as_array().ok_or_else(invalid)? {
                        if !fields.contains(f) {
                            fields.push(f.clone());
                        }
                    }
                }
                self.skills.insert(id, merged.clone());
                Ok(merged)
            }
            TaskOp::Template(value) => {
                let key = template(value)?;
                self.templates.insert(key, value.clone());
                Ok(value.clone())
            }
            action => {
                let id = match action {
                    TaskOp::Rename { id, .. }
                    | TaskOp::Progress { id, .. }
                    | TaskOp::Complete { id, .. }
                    | TaskOp::Delete { id, .. } => id,
                    _ => unreachable!(),
                };
                let task = self.tasks.get_mut(id).ok_or_else(invalid)?;
                match action {
                    TaskOp::Rename { title, .. } => {
                        if title.trim().is_empty() || title.encode_utf16().count() > 48 {
                            return Err(invalid());
                        }
                        task["title"] = json!(title);
                    }
                    TaskOp::Delete { deleted, .. } => task["deleted"] = json!(deleted),
                    TaskOp::Progress { delta, .. } => {
                        if *delta == 0 || delta.unsigned_abs() > MAX_PROGRESS as u64 {
                            return Err(invalid());
                        }
                        if !task["plan"]["series"].is_null()
                            && task["created"] != event.day.to_string()
                        {
                            return Err(invalid());
                        }
                        let plan = task.get_mut("plan").ok_or_else(invalid)?;
                        let value = plan["value"]
                            .as_i64()
                            .ok_or_else(invalid)?
                            .checked_add(*delta)
                            .ok_or_else(invalid)?
                            .max(0);
                        if value > MAX_PROGRESS {
                            return Err(invalid());
                        }
                        plan["value"] = json!(value);
                        task["done"] = if value >= plan["target"].as_i64().ok_or_else(invalid)? {
                            task["done"]
                                .as_str()
                                .map_or_else(|| json!(event.day), |s| json!(s))
                        } else {
                            Value::Null
                        };
                    }
                    TaskOp::Complete { done, .. } => {
                        if let Some(plan) = task.get_mut("plan") {
                            let value = plan["value"].as_i64().ok_or_else(invalid)?;
                            plan["value"] = if *done {
                                json!(value.max(plan["target"].as_i64().ok_or_else(invalid)?))
                            } else {
                                json!(0)
                            };
                        }
                        task["done"] = if *done {
                            task["done"]
                                .as_str()
                                .map_or_else(|| json!(event.day), |s| json!(s))
                        } else {
                            Value::Null
                        };
                    }
                    _ => unreachable!(),
                }
                Ok(task.clone())
            }
        }
    }
}
