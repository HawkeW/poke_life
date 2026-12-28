use crate::tasks::FIELDS;
use life_store::store::Result;
use serde_json::{json, Value};
use std::collections::HashMap;

fn progress(xp: i64, initial: i64, base: i64, step: i64) -> Value {
    let mut level = initial;
    let mut current = xp.max(0);
    let mut needed = base + (initial - 1) * step;
    while current >= needed {
        level += 1;
        current -= needed;
        needed += step;
    }
    json!({"xp":xp,"level":level,"current":current,"needed":needed})
}

pub fn describe(snapshot: &Value, day: &str, skills_only: bool) -> Result<Value> {
    let mut totals = HashMap::<&str, i64>::new();
    let mut today = 0;
    for g in snapshot["grants"].as_array().ok_or("缺少经验流水")? {
        for (name, value) in g["xp"].as_object().ok_or("无效经验流水")? {
            let amount = value.as_i64().ok_or("无效经验值")?;
            *totals.entry(name).or_default() += amount;
            if name == "life" && g["day"] == day && g["rule"] != "v0.2" {
                today += amount;
            }
        }
    }
    let xp = |key: &str| totals.get(key).copied().unwrap_or_default();
    if skills_only {
        let mut skills = vec![];
        for skill in snapshot["library"]["skills"]
            .as_array()
            .into_iter()
            .flatten()
        {
            let id = skill["id"].as_str().ok_or("无效技能标识")?;
            let earned = xp(&format!("skill/{id}"));
            let discovered = earned > 0 || skill["initial"].is_number();
            let mut info = skill.clone();
            info["discovered"] = json!(discovered);
            if discovered {
                info["progress"] = progress(earned, skill["initial"].as_i64().unwrap_or(1), 50, 10);
            }
            skills.push(info);
        }
        return Ok(json!({"skills":skills}));
    }
    let mut attributes = json!({});
    for field in FIELDS {
        attributes[field] = progress(xp(field), 1, 80, 15);
    }
    Ok(
        json!({"day":day,"name":snapshot["name"],"life":progress(xp("life"),1,100,20),
        "todayXP":today,"attributes":attributes,"cups":snapshot["days"][day]["cups"].as_u64().unwrap_or(0)}),
    )
}
