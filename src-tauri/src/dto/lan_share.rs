use serde::Serialize;
use specta::Type;

#[derive(Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LanShareInfo {
    pub url: String,
    pub qr_data_url: String,
    pub title: String,
}
