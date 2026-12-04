use std::{collections::HashMap, net::Ipv4Addr};

use tauri::Manager;

use crate::dto::lan_share::LanShareInfo;
use crate::services::lan_share::{self, ShareService};

#[tauri::command]
#[specta::specta]
pub fn lan_share_addresses() -> Result<Vec<String>, String> {
    Ok(lan_share::addresses()?.into_iter().map(|ip| ip.to_string()).collect())
}

fn share_address(address: &str) -> Result<Ipv4Addr, String> {
    let ip = address.parse().map_err(|_| "局域网地址无效")?;
    if !lan_share::addresses()?.contains(&ip) {
        return Err("此局域网地址已不可用，请刷新列表后重试".into());
    }
    Ok(ip)
}

#[tauri::command]
#[specta::specta]
pub async fn start_photo_share(
    app: tauri::AppHandle,
    state: tauri::State<'_, ShareService>,
    address: String,
    path: String,
) -> Result<LanShareInfo, String> {
    state
        .start_photo_at(share_address(&address)?, path.into(), app.path().app_cache_dir().ok())
        .await
}

#[tauri::command]
#[specta::specta]
pub async fn start_mobile_momoria(
    app: tauri::AppHandle,
    state: tauri::State<'_, ShareService>,
    address: String,
    root: String,
    uid: Option<String>,
    names: HashMap<String, String>,
) -> Result<LanShareInfo, String> {
    state
        .start_mobile_at(
            share_address(&address)?,
            root,
            uid,
            names,
            app.path().app_cache_dir().ok(),
        )
        .await
}

#[tauri::command]
#[specta::specta]
pub async fn stop_photo_share(state: tauri::State<'_, ShareService>) -> Result<(), String> {
    state.stop_photo().await;
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn stop_mobile_momoria(state: tauri::State<'_, ShareService>) -> Result<(), String> {
    state.stop_mobile().await;
    Ok(())
}
