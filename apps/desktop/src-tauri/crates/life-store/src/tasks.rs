use icu_normalizer::ComposingNormalizer;
use life_store::store::Result;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};
use uuid::Uuid;

pub const FIELDS: [&str; 6] = ["工作", "健康", "学识", "创造", "社交", "生活"];

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Template {
    title: String,
    repeat: String,
    mode: String,
    target: u32,
    life: u32,
    attributes: BTreeMap<String, u32>,
    skills: Vec<Skill>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Skill {
    name: String,
    xp: u32,
}

fn key(name: &str) -> String {
    ComposingNormalizer::new_nfkc()
        .normalize(name.trim())
        .to_lowercase()
}

impl Template {
    pub fn parse(input: &str) -> Result<Self> {
        let mut t: Self = serde_json::from_str(input.trim_start_matches('\u{feff}'))
            .map_err(|e| format!("无效任务 JSON · {e}"))?;
        t.title = t.title.trim().to_string();
        if !(1..=48).contains(&t.title.encode_utf16().count()) {
            return Err("标题长度应为 1–48".into());
        }
        if !matches!(t.repeat.as_str(), "daily" | "once") {
            return Err("repeat 应为 daily 或 once".into());
        }
        match t.mode.as_str() {
            "check" if t.target == 1 => (),
            "count" | "minutes" if (1..=10000).contains(&t.target) => (),
            _ => return Err("check 目标应为 1，count / minutes 目标应为 1–10000".into()),
        }
        if t.life > 100000
            || t.attributes
                .iter()
                .any(|(name, xp)| !FIELDS.contains(&name.as_str()) || *xp > 100000)
        {
            return Err("请检查属性名称和经验值（0–100000）".into());
        }
        if t.skills.len() > 12 {
            return Err("最多关联 12 项技能".into());
        }
        let mut names = HashSet::new();
        for skill in &mut t.skills {
            skill.name = skill.name.trim().to_string();
            if !(1..=32).contains(&skill.name.encode_utf16().count())
                || !(1..=100000).contains(&skill.xp)
                || !names.insert(key(&skill.name))
            {
                return Err("技能名称不能为空或重复，最长 32，经验为 1–100000".into());
            }
        }
        Ok(t)
    }

    fn create(&self, day: &str, library: &mut Value) -> Result<Value> {
        let skills = library["skills"].as_array_mut().ok_or("无效技能库")?;
        let mut xp = json!({"life":self.life});
        let mut fields = vec![];
        for field in FIELDS {
            if let Some(&v) = self.attributes.get(field).filter(|&&n| n > 0) {
                xp[field] = json!(v);
                fields.push(json!(field));
            }
        }
        for item in &self.skills {
            let wanted = key(&item.name);
            let index = skills
                .iter()
                .position(|s| s["name"].as_str().is_some_and(|name| key(name) == wanted));
            let index = index.unwrap_or_else(|| {
                skills.push(json!({"name":item.name,"id":Uuid::new_v4().to_string(),"fields":[]}));
                skills.len() - 1
            });
            let skill = &mut skills[index];
            let links = skill["fields"].as_array_mut().ok_or("无效技能关联")?;
            for field in &fields {
                if !links.contains(field) {
                    links.push(field.clone());
                }
            }
            let id = skill["id"].as_str().ok_or("无效技能标识")?;
            xp[format!("skill/{id}")] = json!(item.xp);
        }
        let mut plan = json!({"mode":self.mode,"target":self.target,"value":0,"xp":xp});
        if self.repeat == "daily" {
            plan["series"] = json!(Uuid::new_v4().to_string());
        }
        let id = plan["series"].as_str().map_or_else(
            || Uuid::new_v4().to_string(),
            |series| format!("daily/{series}/{day}"),
        );
        Ok(json!({"id":id,"title":self.title,"created":day,"done":null,"plan":plan}))
    }
}

// Match game-core startDay, including missed days and stopped series.
fn start_day(tasks: &mut Vec<Value>, day: &str) {
    let mut recent = BTreeMap::<&str, &Value>::new();
    for t in tasks.iter() {
        if let Some(series) = t["plan"]["series"].as_str() {
            if recent
                .get(series)
                .is_none_or(|last| last["created"].as_str() < t["created"].as_str())
            {
                recent.insert(series, t);
            }
        }
    }
    let today:Vec<_>=recent.values().filter(|t|t["deleted"]!=true&&t["created"].as_str().is_some_and(|d|d<day)).map(|t|{
        let mut plan=t["plan"].clone();
        plan["value"]=json!(0);
        json!({"id":format!("daily/{}/{day}",plan["series"].as_str().unwrap()),"title":t["title"],"created":day,"done":null,"plan":plan})
    }).collect();
    tasks.extend(today);
}

fn current(t: &Value, day: &str) -> bool {
    t["deleted"] != true
        && (t["plan"]["series"].is_null() || t["created"] == day)
        && (t["done"].is_null() || t["done"] == day)
}

#[derive(Serialize)]
pub enum Action {
    Create(Template),
    List { today: bool },
    Complete(String),
    Progress(String, i32),
}

impl Action {
    pub fn apply(&self, day: &str, tasks: &mut Vec<Value>, library: &mut Value) -> Result<Value> {
        start_day(tasks, day);
        let task = match self {
            Self::List { today } => {
                let visible: Vec<_> = tasks
                    .iter()
                    .filter(|t| current(t, day) && (*today || t["done"].is_null()))
                    .collect();
                return Ok(json!({"day":day,"tasks":visible}));
            }
            Self::Create(t) => {
                let task = t.create(day, library)?;
                tasks.push(task.clone());
                return Ok(json!({"task":task,"changed":true}));
            }
            Self::Complete(id) | Self::Progress(id, _) => tasks
                .iter_mut()
                .find(|t| t["id"] == *id && current(t, day))
                .ok_or("找不到可操作的任务，请重新查询今日任务")?,
        };
        let before = task.clone();
        if let Self::Progress(_, delta) = self {
            let plan = task
                .get_mut("plan")
                .ok_or("仅计次和分钟任务支持 progress")?;
            if !matches!(plan["mode"].as_str(), Some("minutes" | "count")) {
                return Err("仅计次和分钟任务支持 progress".into());
            }
            let target = plan["target"].as_i64().ok_or("无效目标")?;
            let next = plan["value"].as_i64().ok_or("无效进度")? + i64::from(*delta);
            if !(0..=life_core::tasks::MAX_PROGRESS).contains(&next) {
                return Err("更新后的进度必须在 0–1000000000 之间".into());
            }
            plan["value"] = json!(next);
            task["done"] = if next >= target {
                json!(day)
            } else {
                Value::Null
            };
        } else {
            if let Some(plan) = task.get_mut("plan") {
                plan["value"] = json!(plan["value"]
                    .as_i64()
                    .unwrap_or(0)
                    .max(plan["target"].as_i64().ok_or("无效目标")?));
            }
            task["done"] = json!(day);
        }
        Ok(json!({"task":task,"changed":before!=*task}))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn daily_rollover_keeps_one_today_and_honors_discontinued_series() {
        let mut tasks = vec![
            json!({"id":"old","title":"学习","created":"2026-12-25","done":"2026-12-25","plan":{"mode":"minutes","series":"course","value":20,"target":20,"xp":{"life":20}}}),
        ];
        let mut library = json!({"skills":[]});
        let list = Action::List { today: true };
        let result = list.apply("2026-12-28", &mut tasks, &mut library).unwrap();
        assert_eq!(result["tasks"][0]["plan"]["value"], 0);
        assert_eq!(result["tasks"][0]["done"], Value::Null);
        assert_eq!(
            result,
            list.apply("2026-12-28", &mut tasks, &mut library).unwrap()
        );
        assert_eq!(tasks.len(), 2);
        assert!(Action::Complete("old".into())
            .apply("2026-12-28", &mut tasks, &mut library)
            .is_err());
        tasks[1]["deleted"] = json!(true);
        assert_eq!(
            list.apply("2026-12-29", &mut tasks, &mut library).unwrap()["tasks"],
            json!([])
        );
    }
    #[test]
    fn strict_template_matches_the_room() {
        let t = include_str!("../../../../../../docs/examples/sunset.json");
        assert!(Template::parse(t).is_ok());
        for (field, v) in [
            ("target", json!(2)),
            ("title", json!(" ")),
            ("repeat", json!("weekly")),
            ("life", json!(-1)),
            ("done", json!(true)),
            ("attributes", json!({"战斗":1})),
            (
                "skills",
                json!([{"name":"Ｒust","xp":5},{"name":"Rust","xp":20}]),
            ),
        ] {
            let mut invalid: Value = serde_json::from_str(t).unwrap();
            invalid[field] = v;
            assert!(Template::parse(&invalid.to_string()).is_err(), "{field}");
        }
    }
}
