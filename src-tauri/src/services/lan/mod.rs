pub mod http;
pub mod network;
pub mod state;

use crate::dto::lan::LanServerInfo;
use crate::services::lan::http::build_router;
use crate::services::lan::state::LanHub;
use std::net::SocketAddr;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use tauri::AppHandle;
use tokio::net::TcpListener;
use tokio::sync::{Mutex, oneshot};

const PREFERRED_PORT_START: u16 = 18923;
const PREFERRED_PORT_END: u16 = 18943;

struct RunningServer {
    id: u64,
    shutdown_tx: oneshot::Sender<()>,
}

#[derive(Clone, Default)]
pub struct LanServerManager {
    active: Arc<Mutex<Option<RunningServer>>>,
    next_id: Arc<AtomicU64>,
}

async fn bind_lan_listener() -> Result<(TcpListener, u16), String> {
    for port in PREFERRED_PORT_START..=PREFERRED_PORT_END {
        let addr = SocketAddr::from(([0, 0, 0, 0], port));
        if let Ok(listener) = TcpListener::bind(addr).await {
            return Ok((listener, port));
        }
    }

    let fallback = TcpListener::bind(SocketAddr::from(([0, 0, 0, 0], 0)))
        .await
        .map_err(|e| format!("无法绑定局域网端口: {e}"))?;
    let port = fallback
        .local_addr()
        .map(|a| a.port())
        .map_err(|e| format!("无法读取局域网端口: {e}"))?;
    Ok((fallback, port))
}

impl LanServerManager {
    pub async fn start(&self, hub: &LanHub, app_handle: Option<AppHandle>) -> Result<LanServerInfo, String> {
        let mut active = self.active.lock().await;
        if active.is_some() {
            let info = hub.server_info();
            if info.running {
                return Ok(info);
            }
            if let Some(stale) = active.take() {
                let _ = stale.shutdown_tx.send(());
            }
        }

        let (listener, port) = match bind_lan_listener().await {
            Ok(pair) => pair,
            Err(err) => {
                hub.mark_failed(err.clone());
                return Err(err);
            }
        };

        let id = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;
        let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
        hub.mark_running(port);
        *active = Some(RunningServer { id, shutdown_tx });
        drop(active);

        let router = build_router(hub.clone(), app_handle);
        let active_ref = self.active.clone();
        let hub_ref = hub.clone();

        tokio::spawn(async move {
            let serve_result = axum::serve(listener, router)
                .with_graceful_shutdown(async move {
                    let _ = shutdown_rx.await;
                })
                .await;

            let mut guard = active_ref.lock().await;
            if guard.as_ref().is_some_and(|srv| srv.id == id) {
                guard.take();
                match serve_result {
                    Ok(()) => hub_ref.mark_stopped(),
                    Err(err) => hub_ref.mark_failed(format!("局域网服务异常退出: {err}")),
                }
            }
        });

        Ok(hub.server_info())
    }

    pub async fn stop(&self, hub: &LanHub) -> LanServerInfo {
        let mut active = self.active.lock().await;
        if let Some(running) = active.take() {
            let _ = running.shutdown_tx.send(());
        }
        hub.mark_stopped();
        hub.server_info()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn manager_starts_stops_and_restarts_cleanly() {
        let hub = LanHub::new(None);
        let manager = LanServerManager::default();

        assert!(!hub.server_info().running);

        let started = manager.start(&hub, None).await.unwrap();
        assert!(started.running);
        assert!(started.port > 0);

        // Idempotent start returns the same running server
        let again = manager.start(&hub, None).await.unwrap();
        assert!(again.running);
        assert_eq!(again.port, started.port);

        let stopped = manager.stop(&hub).await;
        assert!(!stopped.running);
        assert_eq!(stopped.port, 0);

        // Restart succeeds cleanly
        let restarted = manager.start(&hub, None).await.unwrap();
        assert!(restarted.running);
        assert!(restarted.port > 0);

        let _ = manager.stop(&hub).await;
    }
}
