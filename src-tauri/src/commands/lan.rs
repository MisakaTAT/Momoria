use crate::dto::lan::{CreateLanShareResult, LanServerInfo, LanShareItemInput, UidNicknameEntry};
use crate::services::lan::state::LanHub;
use tauri::State;

#[tauri::command]
#[specta::specta]
pub fn get_lan_server_info(hub: State<'_, LanHub>) -> LanServerInfo {
    hub.server_info()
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
