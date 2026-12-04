use tauri::Manager;

use crate::dto::file_ops::{BatchOpResult, ClearThumbnailCacheResult, ThumbnailCacheStats};
use crate::services::{file_ops, thumbnail};

#[tauri::command]
#[specta::specta]
pub fn export_photos(paths: Vec<String>, dest_dir: String) -> Result<BatchOpResult, String> {
    file_ops::export_photos(paths, &dest_dir)
}

#[tauri::command]
#[specta::specta]
pub fn backup_photos(game_root: String, uid: String, paths: Vec<String>) -> Result<BatchOpResult, String> {
    file_ops::backup_nikki_photos(&game_root, &uid, paths)
}

#[tauri::command]
#[specta::specta]
pub fn restore_photos(game_root: String, uid: String, paths: Vec<String>) -> Result<BatchOpResult, String> {
    file_ops::restore_nikki_photos(&game_root, &uid, paths)
}

#[tauri::command]
#[specta::specta]
pub fn recycle_photos(
    game_root: String,
    album_id: String,
    uid: Option<String>,
    paths: Vec<String>,
    chain_delete_low_quality: bool,
) -> Result<BatchOpResult, String> {
    file_ops::recycle_photos(&game_root, &album_id, uid, paths, chain_delete_low_quality)
}

#[tauri::command]
#[specta::specta]
pub fn restore_recycled_photos(game_root: String, paths: Vec<String>) -> Result<BatchOpResult, String> {
    file_ops::restore_recycled_photos(&game_root, paths)
}

#[tauri::command]
#[specta::specta]
pub fn delete_recycled_photos(game_root: String, paths: Vec<String>) -> Result<BatchOpResult, String> {
    file_ops::delete_recycled_photos(&game_root, paths)
}

#[tauri::command]
#[specta::specta]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    file_ops::reveal_in_explorer(&path)
}

#[tauri::command]
#[specta::specta]
pub fn set_desktop_wallpaper(path: String) -> Result<(), String> {
    file_ops::set_desktop_wallpaper(&path)
}

#[tauri::command]
#[specta::specta]
pub async fn get_thumbnail_cache_stats(app: tauri::AppHandle) -> Result<ThumbnailCacheStats, String> {
    let cache_root = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("无法获取应用缓存目录: {e}"))?;
    tauri::async_runtime::spawn_blocking(move || thumbnail::get_thumbnail_cache_stats(&cache_root))
        .await
        .map_err(|e| format!("统计缓存占用失败: {e}"))
}

#[tauri::command]
#[specta::specta]
pub async fn clear_thumbnail_cache(app: tauri::AppHandle) -> Result<ClearThumbnailCacheResult, String> {
    let cache_root = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("无法获取应用缓存目录: {e}"))?;
    tauri::async_runtime::spawn_blocking(move || thumbnail::clear_thumbnail_cache(&cache_root))
        .await
        .map_err(|e| format!("清理缓存失败: {e}"))?
}
