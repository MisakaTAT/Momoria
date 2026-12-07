use serde::{Deserialize, Serialize};
use specta::Type;

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LanInterfaceInfo {
    pub name: String,
    pub ip: String,
    pub recommended: bool,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LanServerInfo {
    pub running: bool,
    pub port: u16,
    pub token: String,
    pub host_name: String,
    pub interfaces: Vec<LanInterfaceInfo>,
    pub default_ip: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LanShareItemInput {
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
pub struct CreateLanShareResult {
    pub share_id: String,
    pub photo_count: u32,
    pub total_bytes: f64,
    pub server: LanServerInfo,
}

#[derive(Debug, Clone, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct UidNicknameEntry {
    pub uid: String,
    pub nickname: Option<String>,
}
