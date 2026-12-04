use serde::Serialize;
use specta::Type;

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GameRootInfo {
    pub path: String,
    pub source: String,
    pub channel: String,
    pub uids: Vec<String>,
    pub has_x6_game: bool,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AlbumSummary {
    pub id: String,
    pub name: String,
    pub category: String,
    pub requires_uid: bool,
    pub supports_backup: bool,
    pub supports_decryption: bool,
    pub directory: String,
    pub exists: bool,
    pub count: u32,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PhotoItem {
    pub id: String,
    pub path: String,
    pub thumbnail_path: Option<String>,
    pub name: String,
    pub album_id: String,
    pub uid: Option<String>,
    pub size: f64,
    pub modified_ms: f64,
    pub ext: String,
    pub is_video: bool,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ScanWorkspaceResult {
    pub root_path: String,
    pub is_game_root: bool,
    pub uids: Vec<String>,
    pub active_uid: Option<String>,
    pub albums: Vec<AlbumSummary>,
    pub total_photos: u32,
}
