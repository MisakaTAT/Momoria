use crate::dto::metadata::{NikkiMetadataSnapshot, RefreshNikkiMetadataResult};
use crate::services::metadata;

#[tauri::command]
#[specta::specta]
pub fn get_nikki_metadata() -> NikkiMetadataSnapshot {
    metadata::snapshot()
}

#[tauri::command]
#[specta::specta]
pub async fn refresh_nikki_metadata() -> RefreshNikkiMetadataResult {
    metadata::refresh_from_remote().await
}
