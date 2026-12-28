//! Shared transport orchestration for the native worker and standalone CLI.
use crate::store::{Result, Store};
use life_sync::{client::Remote, Session};
use std::collections::BTreeSet;
#[derive(Default)]
pub struct TaskSyncReport {
    pub changed: bool,
    pub recent_tasks: BTreeSet<String>,
}

pub async fn synchronize_tasks(
    store: &Store,
    remote: &Remote,
    session: &Session,
) -> Result<TaskSyncReport> {
    let mut report = TaskSyncReport::default();
    loop {
        let batch = store.task_batch()?;
        let page = remote.exchange_tasks(&session.token, &batch).await?;
        if page.changes.is_empty() && (!batch.events.is_empty() || page.more) {
            return Err("服务器没有确认任务记录".into());
        }
        report.changed |= store.receive_tasks(session.device, &page)?;
        for change in &page.changes {
            let age = chrono::Local::now().timestamp() - change.event.at.timestamp();
            if change.seq > batch.cursor
                && (-5..=30).contains(&age)
                && !batch.events.iter().any(|e| e.id == change.event.id)
            {
                match &change.event.action {
                    life_core::tasks::TaskOp::Progress { id, .. }
                    | life_core::tasks::TaskOp::Complete { id, .. } => {
                        report.recent_tasks.insert(id.clone());
                    }
                    _ => {}
                }
            }
        }
        if !page.more && store.task_pending()? == 0 {
            return Ok(report);
        }
    }
}
pub async fn synchronize(store: &Store) -> Result<()> {
    let Some(binding) = store.binding()? else {
        return Ok(());
    };
    let Some(session) = binding.session else {
        return Ok(());
    };
    let remote = Remote::new(&binding.server)?;
    loop {
        let batch = store.batch()?;
        let page = remote.exchange(&session.token, &batch).await?;
        if page.changes.is_empty() && (!batch.events.is_empty() || page.more) {
            return Err("服务器没有确认喝水记录".into());
        }
        store.receive(session.device, &page)?;
        if !page.more && store.pending()? == 0 {
            break;
        }
    }
    synchronize_tasks(store, &remote, &session).await?;
    Ok(())
}
