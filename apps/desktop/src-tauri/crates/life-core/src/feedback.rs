use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeSet;

#[derive(Default, Clone, Debug, Serialize)]
pub struct Feedback {
    pub completed: bool,
    pub level: Option<u64>,
}
fn level(snapshot: &Value) -> u64 {
    let mut xp = snapshot["grants"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|g| g["xp"]["life"].as_i64())
        .fold(0i64, i64::saturating_add)
        .max(0) as u64;
    let (mut level, mut next) = (1, 100);
    while xp >= next {
        xp -= next;
        level += 1;
        next += 20;
    }
    level
}
pub fn feedback(
    before: &Value,
    after: &Value,
    live: bool,
    recent_tasks: &BTreeSet<String>,
    recent_water: bool,
) -> Feedback {
    if !live {
        return Feedback::default();
    }
    let completed = after["tasks"].as_array().into_iter().flatten().any(|task| {
        let id = task["id"].as_str().unwrap_or("");
        recent_tasks.contains(id)
            && !task["done"].is_null()
            && task["deleted"] != true
            && before["tasks"]
                .as_array()
                .into_iter()
                .flatten()
                .find(|t| t["id"] == id)
                .is_none_or(|t| t["done"].is_null())
    });
    let upgraded = level(after) > level(before);
    Feedback {
        completed,
        level: ((completed || recent_water) && upgraded).then(|| level(after)),
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn catchup_duplicates_and_old_changes_do_not_replay_live_feedback() {
        let before = json!({"tasks":[{"id":"one","done":null}],"grants":[]});
        let after =
            json!({"tasks":[{"id":"one","done":"2026-12-29"}],"grants":[{"xp":{"life":110}}]});
        let ids = BTreeSet::from(["one".into()]);
        assert!(!feedback(&before, &after, false, &ids, false).completed);
        assert!(!feedback(&before, &after, true, &BTreeSet::new(), false).completed);
        let live = feedback(&before, &after, true, &ids, false);
        assert!(live.completed);
        assert_eq!(live.level, Some(2));
        let duplicate = feedback(&after, &after, true, &ids, false);
        assert!(!duplicate.completed);
        assert_eq!(duplicate.level, None);
    }
}
