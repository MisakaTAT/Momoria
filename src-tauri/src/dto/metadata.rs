use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, Serialize, Deserialize, Type, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct NikkiDictData {
    pub apertures: BTreeMap<String, String>,
    pub filters: BTreeMap<String, String>,
    pub lights: BTreeMap<String, String>,
    pub weathers: BTreeMap<String, String>,
    pub photo_modes: BTreeMap<String, String>,
    pub wind_intensities: BTreeMap<String, String>,
    pub wind_directions: BTreeMap<String, String>,
    pub cloth_types: BTreeMap<String, String>,
    pub cloth_states: BTreeMap<String, String>,
    pub eureka_attachments: BTreeMap<String, String>,
    pub task_types: BTreeMap<String, String>,
    pub worlds: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NikkiMetadataSnapshot {
    pub schema_version: u32,
    pub data_version: String,
    pub source: String,
    pub updated_at_ms: Option<f64>,
    pub album_count: u32,
    pub filter_count: u32,
    pub light_count: u32,
    pub dict: NikkiDictData,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RefreshNikkiMetadataResult {
    pub status: String,
    pub message: String,
    pub snapshot: NikkiMetadataSnapshot,
}
