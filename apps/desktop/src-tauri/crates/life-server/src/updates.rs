use axum::extract::ws::Message;
use futures_util::{Sink, SinkExt, Stream, StreamExt};
use std::{future::Future, time::Duration};
use tokio::sync::{broadcast, watch};

pub(super) async fn run<S, E, A, F>(
    mut socket: S,
    mut changes: broadcast::Receiver<String>,
    owner: &str,
    mut stopping: watch::Receiver<bool>,
    mut authorize: A,
) where
    S: Sink<Message, Error = E> + Stream<Item = Result<Message, E>> + Unpin,
    A: FnMut() -> F,
    F: Future<Output = bool>,
{
    // Race the complete connection lifecycle, not just the receive loop: a
    // transport flush or authorization can stay pending while a peer is idle.
    let shutting_down = tokio::select! {
        biased;
        _=async { let _ = stopping.wait_for(|v| *v).await; }=>true,
        _=async {
            if socket.send(Message::Text("ready".into())).await.is_err() { return; }
            let mut heartbeat = tokio::time::interval(Duration::from_secs(30));
            loop {
                let message = tokio::select! {
                    request=socket.next()=>match request {
                        Some(Ok(Message::Pong(_) | Message::Ping(_)))=>continue,
                        _=>break,
                    },
                    _=heartbeat.tick()=>Message::Ping(Default::default()),
                    signal=changes.recv()=>match signal {
                        Ok(id) if id!=owner=>continue,
                        Err(broadcast::error::RecvError::Closed)=>break,
                        _=>Message::Text("sync".into()),
                    },
                };
                if !authorize().await || socket.send(message).await.is_err() { break; }
            }
        }=>false,
    };
    if shutting_down {
        // Cancellation may leave a partial write. Try a normal close, but do
        // not let the same backpressure pin the connection guard indefinitely.
        let _ = tokio::time::timeout(Duration::from_secs(1), async {
            socket.send(Message::Close(None)).await?;
            while let Some(message) = socket.next().await {
                if matches!(message, Ok(Message::Close(_))) {
                    break;
                }
            }
            Ok::<_, E>(())
        })
        .await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        pin::Pin,
        sync::Arc,
        task::{Context, Poll},
    };
    use tokio::sync::Notify;

    #[derive(Clone, Copy)]
    enum Block {
        Ready(usize),
        Flush(usize),
    }
    struct Backpressure {
        sent: usize,
        block: Block,
        blocked: Arc<Notify>,
    }
    impl Stream for Backpressure {
        type Item = Result<Message, ()>;
        fn poll_next(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<Option<Self::Item>> {
            Poll::Pending
        }
    }
    impl Sink<Message> for Backpressure {
        type Error = ();
        fn poll_ready(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<Result<(), ()>> {
            if matches!(self.block, Block::Ready(n) if n==self.sent) {
                self.blocked.notify_one();
                Poll::Pending
            } else {
                Poll::Ready(Ok(()))
            }
        }
        fn start_send(mut self: Pin<&mut Self>, _: Message) -> Result<(), ()> {
            self.sent += 1;
            Ok(())
        }
        fn poll_flush(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<Result<(), ()>> {
            if matches!(self.block, Block::Flush(n) if n+1==self.sent) {
                self.blocked.notify_one();
                Poll::Pending
            } else {
                Poll::Ready(Ok(()))
            }
        }
        fn poll_close(self: Pin<&mut Self>, _: &mut Context<'_>) -> Poll<Result<(), ()>> {
            Poll::Ready(Ok(()))
        }
    }
    #[tokio::test]
    async fn shutdown_cancels_initial_and_regular_sends_under_controlled_backpressure() {
        for block in [
            Block::Ready(0),
            Block::Flush(0),
            Block::Ready(1),
            Block::Flush(1),
        ] {
            let blocked = Arc::new(Notify::new());
            let socket = Backpressure {
                sent: 0,
                block,
                blocked: blocked.clone(),
            };
            let (_changes, rx) = broadcast::channel(8);
            let (stop, stopping) = watch::channel(false);
            let task = tokio::spawn(run(socket, rx, "owner", stopping, || {
                std::future::ready(true)
            }));
            tokio::time::timeout(Duration::from_secs(2), blocked.notified())
                .await
                .unwrap();
            stop.send_replace(true);
            tokio::time::timeout(Duration::from_secs(2), task)
                .await
                .expect("shutdown must cancel a blocked send")
                .unwrap();
        }
    }
    #[tokio::test]
    async fn shutdown_cancels_a_pending_authorization() {
        let entered = Arc::new(Notify::new());
        let socket = Backpressure {
            sent: 0,
            block: Block::Ready(usize::MAX),
            blocked: Arc::new(Notify::new()),
        };
        let (_changes, rx) = broadcast::channel(8);
        let (stop, stopping) = watch::channel(false);
        let pending = entered.clone();
        let task = tokio::spawn(run(socket, rx, "owner", stopping, move || {
            let entered = pending.clone();
            async move {
                entered.notify_one();
                std::future::pending::<bool>().await
            }
        }));
        tokio::time::timeout(Duration::from_secs(2), entered.notified())
            .await
            .unwrap();
        stop.send_replace(true);
        tokio::time::timeout(Duration::from_secs(2), task)
            .await
            .expect("shutdown must cancel pending authorization")
            .unwrap();
    }
}
