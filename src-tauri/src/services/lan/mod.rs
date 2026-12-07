pub mod http;
pub mod network;
pub mod state;

use crate::services::lan::http::build_router;
use crate::services::lan::state::LanHub;
use std::net::SocketAddr;
use tauri::AppHandle;
use tokio::net::TcpListener;

const PREFERRED_PORT_START: u16 = 18923;
const PREFERRED_PORT_END: u16 = 18943;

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

pub fn spawn_lan_server(hub: LanHub, app_handle: AppHandle) {
    tauri::async_runtime::spawn(async move {
        match bind_lan_listener().await {
            Ok((listener, port)) => {
                hub.mark_running(port);
                let router = build_router(hub.clone(), Some(app_handle));
                if let Err(err) = axum::serve(listener, router).await {
                    hub.mark_failed(format!("局域网服务异常退出: {err}"));
                }
            }
            Err(err) => {
                hub.mark_failed(err);
            }
        }
    });
}
