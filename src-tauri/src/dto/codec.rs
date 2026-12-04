use serde::Serialize;
use specta::Type;

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Vec3 {
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct Rot3 {
    pub yaw: f64,
    pub pitch: f64,
    pub roll: f64,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NamedStrength {
    pub id: String,
    pub strength: f64,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NikkiPoseInfo {
    pub pose_id: f64,
    pub playing_percent: Option<f64>,
    pub in_idle: bool,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MomoActionParams {
    pub pose_id: f64,
    pub pose_time: Option<f64>,
    pub horizontal: f64,
    pub distance: f64,
    pub height: f64,
    pub rotate_momo: f64,
    pub auto_ground_snap: bool,
    pub floating_effect: bool,
    pub pose_with_nikki: bool,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RichCameraParams {
    pub focal_length: f64,
    pub aperture_section: u8,
    pub brightness: f64,
    pub exposure: f64,
    pub contrast: f64,
    pub saturation: f64,
    pub vibrance: f64,
    pub highlights: f64,
    pub shadows: f64,
    pub vignette_intensity: f64,
    pub bloom_intensity: f64,
    pub bloom_threshold: f64,
    pub portrait_mode: bool,
    pub filter: Option<NamedStrength>,
    pub light: Option<NamedStrength>,
    pub camera_version: String,
    pub momo_action: Option<MomoActionParams>,
    pub nikki_pose_info: Option<NikkiPoseInfo>,
    pub raw_params: String,
    pub cipher_code: Option<String>,
    pub zoom: f64,
    pub rotation: f64,
    pub camera_yaw: f64,
    pub camera_pitch: f64,
    pub camera_loc: Option<Vec3>,
    pub pose: f64,
    pub framed_moment: f64,
    pub momo_hidden: Option<String>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct EditPhotoState {
    pub enabled: bool,
    pub has_sticker: bool,
    pub has_text: bool,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct GameTime {
    pub day: i32,
    pub hour: i32,
    pub minute: i32,
    pub second: i32,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LocationInfo {
    pub pos: Vec3,
    pub world_id: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TaskInfo {
    pub task_type: String,
    pub tag: i32,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PhotographyInfo {
    pub edit: EditPhotoState,
    pub game_time: Option<GameTime>,
    pub location: Option<LocationInfo>,
    pub weather: Option<i32>,
    pub photo_mode: Option<i32>,
    pub wind_intensity: Option<i32>,
    pub wind_direction: Option<i32>,
    pub photo_wall: Vec<f64>,
    pub tasks: Vec<TaskInfo>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NikkiParams {
    pub giant_state: bool,
    pub hidden: bool,
    pub loc: Option<Vec3>,
    pub rot: Option<Rot3>,
    pub scale: Option<Vec3>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ClothItem {
    pub id: f64,
    pub outfit: Option<f64>,
    pub species: u16,
    pub cloth_type: u8,
    pub state: u8,
    pub outfit_feature: i32,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct EurekaItem {
    pub id: f64,
    pub outfit: f64,
    pub attachment_point: u8,
    pub level: u8,
    pub color: u8,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DressingParams {
    pub clothes: Vec<ClothItem>,
    pub eureka: Vec<EurekaItem>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ObjectParams {
    pub id: String,
    pub loc: Vec3,
    pub rot: Rot3,
    pub scale: Vec3,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct InteractionParams {
    pub mount: Option<ObjectParams>,
    pub carrier: Option<ObjectParams>,
    pub interactions: Vec<ObjectParams>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct MultiPlayerInfo {
    pub role_id: Option<f64>,
    pub pose_id: Option<f64>,
    pub pose_playing_percent: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PhotoDecryptionResult {
    pub has_params: bool,
    pub not_contained: bool,
    pub matched_uid: Option<String>,
    pub error: Option<String>,
    pub camera: Option<RichCameraParams>,
    pub photography: Option<PhotographyInfo>,
    pub nikki: Option<NikkiParams>,
    pub dressing: Option<DressingParams>,
    pub interactions: Option<InteractionParams>,
    pub multi_player: Option<MultiPlayerInfo>,
    pub raw_photo_json: Option<String>,
    pub raw_camera_json: Option<String>,
}
