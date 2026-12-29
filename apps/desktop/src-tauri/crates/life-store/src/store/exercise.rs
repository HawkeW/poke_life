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
impl ExerciseRecord {
    pub fn validate(&self) -> Result<()> {
        if !self
            .action
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_lowercase)
            || self.action.len() > 40
            || !self
                .action
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
            || self.label.is_empty()
            || self.label.chars().count() > 32
            || !(1000..=300000).contains(&self.duration)
        {
            return Err("无效陪练记录".into());
        }
        Ok(())
    }
}
impl Store {
    pub fn begin_exercise(&self, record: ExerciseRecord) -> Result<Value> {
        record.validate()?;
        let mut origin = Value::Null;
        self.update(|_,db|{
            let mut scope=Self::get(db,"exerciseScope")?.unwrap_or(json!({"world":Uuid::new_v4(),"intents":{}}));
            let key=record.session.to_string();
            if let Some(prior)=scope["intents"].get(&key){if prior["record"]!=json!(record){return Err("练习标识已用于其他记录".into())}origin=prior["origin"].clone();}
            else {let binding=Self::get(db,"binding")?.map(serde_json::from_value::<life_sync::Binding>).transpose().map_err(|e|e.to_string())?;origin=json!({"world":scope["world"],"binding":binding.map(|b|json!({"server":b.server,"account":b.account}))});scope["intents"][&key]=json!({"record":record,"origin":origin});scope["rewardIntents"][&key]=json!(1);}
            db.execute("INSERT OR REPLACE INTO device VALUES('exerciseScope',?)",[scope.to_string()]).map_err(err)?;Ok(())
        })?;
        Ok(origin)
    }
    pub fn consume_exercise_open(&self) -> Result<bool> {
        let mut pending = false;
        self.update(|_, db| {
            pending = Self::get(db, "exercise_open")? == Some(json!(true));
            if pending {
                db.execute(
                    "INSERT OR REPLACE INTO device VALUES('exercise_open','false')",
                    [],
                )
                .map_err(err)?;
            }
            Ok(())
        })?;
        Ok(pending)
    }
    pub fn exercise_already_saved(&self, record: &ExerciseRecord) -> Result<bool> {
        let snapshot = self.snapshot()?;
        let id = format!("exercise/{}", record.session);
        Ok(snapshot["tasks"].as_array().is_some_and(|tasks| {
            tasks
                .iter()
                .any(|task| task["id"] == id && task["exercise"] == json!(record))
        }))
    }
    pub fn record_exercise(&self, record: ExerciseRecord, origin: Value) -> Result<()> {
        record.validate()?;
        let id = format!("exercise/{}", record.session);
        let day = record.day.to_string();
        self.update(|data,db|{
            let scope=Self::get(db,"exerciseScope")?.ok_or("练习缺少原生归属，未写入或上传")?;
            let intent=&scope["intents"][record.session.to_string()];
            if scope["world"]!=origin["world"]||intent["origin"]!=origin||intent["record"]!=json!(record){return Err("练习归属与当前存档不符".into())}
            let binding=Self::get(db,"binding")?.map(serde_json::from_value::<life_sync::Binding>).transpose().map_err(|e|e.to_string())?.map(|b|json!({"server":b.server,"account":b.account})).unwrap_or(Value::Null);
            if !origin["binding"].is_null()&&origin["binding"]!=binding{return Err("练习属于其他账号或服务，未写入或上传".into())}
            let mut tasks=data["tasks"].as_array().ok_or("无效任务列表")?.clone();
            if let Some(task)=tasks.iter().find(|t|t["id"]==id){if task["exercise"]!=json!(record){return Err("练习标识已用于其他记录".into())}return Ok(())}
            let mut task=json!({"id":id,"title":format!("陪练 · {}",record.label),"created":day,"done":day,"exercise":record,"exerciseLocal":origin["binding"].is_null(),"plan":{"mode":"check","target":1,"value":1,"xp":{"life":0}}});
            if scope["rewardIntents"][record.session.to_string()]==1 && crate::exercise_rewards::supported(&record.action) { task["exerciseReward"]=crate::exercise_rewards::marker(); }
            tasks.push(task);
            Self::write_tasks(data,db,&day,tasks,data.get("library").cloned().unwrap_or(json!({"skills":[]})))?;
            let (seq,count)=Self::revision(db)?;db.execute("INSERT OR REPLACE INTO device VALUES('cli',?)",[json!([seq+1,count]).to_string()]).map_err(err)?;Ok(())
        })?;
        Ok(())
    }
    pub fn exercise_reward(&self, session: Uuid) -> Result<Value> {
        let db = self.0.lock().map_err(|e| e.to_string())?;
        crate::exercise_rewards::reward(&db, session)
    }
}
