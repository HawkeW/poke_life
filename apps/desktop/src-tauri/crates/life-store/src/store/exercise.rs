use super::*;
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct ExerciseRecord {
    pub session: Uuid,
    pub action: String,
    pub label: String,
    pub day: chrono::NaiveDate,
    pub duration: u64,
}
impl Store {
    pub fn record_exercise(&self, record: ExerciseRecord) -> Result<()> {
        if !record
            .action
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_lowercase)
            || record.action.len() > 40
            || !record
                .action
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
            || record.label.is_empty()
            || record.label.chars().count() > 32
            || !(1000..=300000).contains(&record.duration)
        {
            return Err("无效陪练记录".into());
        }
        let id = format!("exercise/{}", record.session);
        let day = record.day.to_string();
        self.edit_tasks(&day,None,|tasks,_| {
   if let Some(task)=tasks.iter().find(|t|t["id"]==id) { if task["exercise"]!=json!(record){return Err("练习标识已用于其他记录".into())} return Ok(Value::Null) }
   tasks.push(json!({"id":id,"title":format!("陪练 · {}",record.label),"created":day,"done":day,"exercise":record,"plan":{"mode":"check","target":1,"value":1,"xp":{"life":0}}})); Ok(Value::Null)
  })?;
        Ok(())
    }
}
