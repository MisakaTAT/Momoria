use tauri::Manager;

use crate::dto::album::{GameRootInfo, PhotoItem, ScanWorkspaceResult};
use crate::services::scanner;

#[tauri::command]
#[specta::specta]
pub fn discover_game_roots() -> Vec<GameRootInfo> {
    scanner::discover_game_roots()
}

#[tauri::command]
#[specta::specta]
pub fn scan_workspace(
    app: tauri::AppHandle,
    root_path: String,
    uid: Option<String>,
) -> Result<ScanWorkspaceResult, String> {
    let res = scanner::scan_workspace(&root_path, uid)?;
    let _ = app.asset_protocol_scope().allow_directory(&res.root_path, true);
    Ok(res)
}

#[tauri::command]
#[specta::specta]
pub fn list_album_photos(
    app: tauri::AppHandle,
    directory: String,
    album_id: String,
    uid: Option<String>,
) -> Result<Vec<PhotoItem>, String> {
    let _ = app.asset_protocol_scope().allow_directory(&directory, true);
    scanner::list_album_photos(&directory, &album_id, uid)
}
