//! Shared transport orchestration for the native worker and standalone CLI.
use crate::store::{Result, Store};
use life_sync::{client::Remote, Session};

pub async fn synchronize_tasks(store: &Store, remote: &Remote, session: &Session) -> Result<bool> {
    let mut changed = false;
    loop {
        let batch = store.task_batch()?;
        let page = remote.exchange_tasks(&session.token, &batch).await?;
        if page.changes.is_empty() && (!batch.events.is_empty() || page.more) {
            return Err("服务器没有确认任务记录".into());
        }
        changed |= store.receive_tasks(session.device, &page)?;
        if !page.more && store.task_pending()? == 0 {
            return Ok(changed);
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
