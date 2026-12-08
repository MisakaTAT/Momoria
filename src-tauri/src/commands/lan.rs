use crate::dto::lan::{CreateLanShareResult, LanServerInfo, LanShareItemInput, UidNicknameEntry};
use crate::services::lan::LanServerManager;
use crate::services::lan::state::LanHub;
use tauri::{AppHandle, State};

#[tauri::command]
#[specta::specta]
pub fn get_lan_server_info(hub: State<'_, LanHub>) -> LanServerInfo {
    hub.server_info()
}

#[tauri::command]
#[specta::specta]
pub async fn start_lan_server(
    app: AppHandle,
    hub: State<'_, LanHub>,
    manager: State<'_, LanServerManager>,
) -> Result<LanServerInfo, String> {
    manager.start(&hub, Some(app)).await
}

#[tauri::command]
#[specta::specta]
pub async fn stop_lan_server(
    hub: State<'_, LanHub>,
    manager: State<'_, LanServerManager>,
) -> Result<LanServerInfo, String> {
    Ok(manager.stop(&hub).await)
}

#[tauri::command]
#[specta::specta]
pub fn sync_lan_workspace(
    hub: State<'_, LanHub>,
    root_path: Option<String>,
    active_uid: Option<String>,
    uid_nicknames: Vec<UidNicknameEntry>,
) {
    hub.sync_workspace(root_path, active_uid, uid_nicknames);
}

#[tauri::command]
#[specta::specta]
pub fn create_lan_share(
    hub: State<'_, LanHub>,
    items: Vec<LanShareItemInput>,
    album_id: Option<String>,
    uid: Option<String>,
) -> Result<CreateLanShareResult, String> {
    hub.create_share(items, album_id, uid)
}

#[tauri::command]
#[specta::specta]
pub fn rotate_lan_token(hub: State<'_, LanHub>) -> LanServerInfo {
    hub.rotate_token()
}
