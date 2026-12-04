use serde::Serialize;
use specta::Type;

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BatchOpResult {
    pub succeeded: u32,
    pub failed: u32,
    pub target_dir: Option<String>,
    pub errors: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ThumbnailCacheStats {
    pub cache_dir: String,
    pub exists: bool,
    pub file_count: u32,
    pub total_bytes: f64,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ClearThumbnailCacheResult {
    pub removed_files: u32,
    pub freed_bytes: f64,
}
