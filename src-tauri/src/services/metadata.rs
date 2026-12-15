use crate::dto::metadata::{NikkiDictData, NikkiMetadataSnapshot, RefreshNikkiMetadataResult};
use reqwest::StatusCode;
use reqwest::header::{ETAG, IF_NONE_MATCH, USER_AGENT};
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const SUPPORTED_SCHEMA_VERSION: u32 = 1;
const MAX_REMOTE_METADATA_BYTES: usize = 2 * 1024 * 1024;
const REMOTE_TIMEOUT_SECS: u64 = 10;
const CACHE_FILENAME: &str = "nikki-metadata.cache.json";
const ETAG_FILENAME: &str = "nikki-metadata.etag";

const BUILTIN_METADATA_JSON: &str = include_str!("../../../metadata/nikki-metadata.json");

const METADATA_ENDPOINTS: &[&str] = &[
    "https://gh-proxy.org/https://raw.githubusercontent.com/MisakaTAT/Momoria/main/metadata/nikki-metadata.json",
    "https://raw.githubusercontent.com/MisakaTAT/Momoria/main/metadata/nikki-metadata.json",
];

// 禁止外部配置覆盖的系统相册与保留目录
const PROTECTED_SYSTEM_ALBUM_IDS: &[&str] = &["backupNikkiPhotos", "recycleBin"];
const PROTECTED_DIR_SEGMENTS: &[&str] = &["momoria_backup", "momoria_recyclebin", "nikkialbum_recyclebin"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedAlbumSpec {
    pub id: String,
    pub name: String,
    pub category: String,
    pub rel_paths: Vec<String>,
    pub paired_low_quality_dir: Option<String>,
    pub requires_uid: bool,
    pub supports_backup: bool,
    pub supports_decryption: bool,
    pub max_depth: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CameraArrayLayout {
    pub min_base_len: usize,
    pub min_momo_len: usize,
    pub min_nikki_pose_len: usize,
    pub min_momo_pose_time_len: usize,
    pub portrait_mode: usize,
    pub focal_length: usize,
    pub aperture_section: usize,
    pub light_id: usize,
    pub light_strength: usize,
    pub vignette_intensity: usize,
    pub bloom_intensity: usize,
    pub bloom_threshold: usize,
    pub brightness: usize,
    pub exposure: usize,
    pub contrast: usize,
    pub saturation: usize,
    pub vibrance: usize,
    pub highlights: usize,
    pub shadows: usize,
    pub filter_id: usize,
    pub filter_strength: usize,
    pub momo_flag: usize,
    pub momo_pose_id: usize,
    pub momo_horizontal: usize,
    pub momo_distance: usize,
    pub momo_height: usize,
    pub momo_rotate: usize,
    pub momo_auto_ground_snap: usize,
    pub momo_floating_effect: usize,
    pub momo_pose_with_nikki: usize,
    pub nikki_pose_id: usize,
    pub nikki_pose_playing_percent: usize,
    pub nikki_pose_in_idle: usize,
    pub momo_pose_time: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedTaskPlugin {
    pub task_type: String,
    pub keys: Vec<String>,
    pub tag_keys: Vec<String>,
    pub ignore_tags: Vec<i32>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CameraScaling {
    pub momo_axis_scale: f64,
    pub momo_rotate_scale: f64,
    pub brightness_offset: f64,
    pub brightness_scale: f64,
    pub contrast_offset: f64,
    pub contrast_scale: f64,
    pub vibrance_scale: f64,
    pub bloom_intensity_divisor: f64,
    pub zoom_slope: f64,
    pub zoom_intercept: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ClothStateRule {
    pub base: i64,
    pub multiplier: i64,
    pub addend: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawAlbumSpec {
    id: String,
    name: String,
    category: String,
    rel_paths: Vec<String>,
    #[serde(default)]
    paired_low_quality_dir: Option<String>,
    #[serde(default)]
    requires_uid: bool,
    #[serde(default = "default_true")]
    supports_decryption: bool,
    #[serde(default = "default_max_depth")]
    max_depth: usize,
}

fn default_true() -> bool {
    true
}

fn default_max_depth() -> usize {
    1
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct RawCameraArrayLayout {
    min_base_len: Option<usize>,
    min_momo_len: Option<usize>,
    min_nikki_pose_len: Option<usize>,
    min_momo_pose_time_len: Option<usize>,
    portrait_mode: Option<usize>,
    focal_length: Option<usize>,
    aperture_section: Option<usize>,
    light_id: Option<usize>,
    light_strength: Option<usize>,
    vignette_intensity: Option<usize>,
    bloom_intensity: Option<usize>,
    bloom_threshold: Option<usize>,
    brightness: Option<usize>,
    exposure: Option<usize>,
    contrast: Option<usize>,
    saturation: Option<usize>,
    vibrance: Option<usize>,
    highlights: Option<usize>,
    shadows: Option<usize>,
    filter_id: Option<usize>,
    filter_strength: Option<usize>,
    momo_flag: Option<usize>,
    momo_pose_id: Option<usize>,
    momo_horizontal: Option<usize>,
    momo_distance: Option<usize>,
    momo_height: Option<usize>,
    momo_rotate: Option<usize>,
    momo_auto_ground_snap: Option<usize>,
    momo_floating_effect: Option<usize>,
    momo_pose_with_nikki: Option<usize>,
    nikki_pose_id: Option<usize>,
    nikki_pose_playing_percent: Option<usize>,
    nikki_pose_in_idle: Option<usize>,
    momo_pose_time: Option<usize>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawTaskPlugin {
    task_type: String,
    keys: Vec<String>,
    #[serde(default)]
    tag_keys: Vec<String>,
    #[serde(default)]
    ignore_tags: Vec<i32>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct RawCameraScaling {
    momo_axis_scale: Option<f64>,
    momo_rotate_scale: Option<f64>,
    brightness_offset: Option<f64>,
    brightness_scale: Option<f64>,
    contrast_offset: Option<f64>,
    contrast_scale: Option<f64>,
    vibrance_scale: Option<f64>,
    bloom_intensity_divisor: Option<f64>,
    zoom_slope: Option<f64>,
    zoom_intercept: Option<f64>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawClothStateRule {
    state: u8,
    base: i64,
    multiplier: i64,
    addend: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawClothSpecialOutfit {
    outfit_feature: i32,
    state: u8,
    outfit: i64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawMetadataFile {
    schema_version: u32,
    #[serde(default)]
    data_version: String,
    #[serde(default)]
    albums: Vec<RawAlbumSpec>,
    #[serde(default)]
    camera_array_layout: Option<RawCameraArrayLayout>,
    #[serde(default)]
    camera_scaling: Option<RawCameraScaling>,
    #[serde(default)]
    task_plugins: Vec<RawTaskPlugin>,
    #[serde(default)]
    cloth_state_rules: Vec<RawClothStateRule>,
    #[serde(default)]
    cloth_special_outfits: Vec<RawClothSpecialOutfit>,
    #[serde(default)]
    dict: NikkiDictData,
}

#[derive(Debug, Clone)]
pub struct ResolvedMetadata {
    pub schema_version: u32,
    pub data_version: String,
    pub albums: Vec<ResolvedAlbumSpec>,
    pub camera_array_layout: CameraArrayLayout,
    pub camera_scaling: CameraScaling,
    pub task_plugins: Vec<ResolvedTaskPlugin>,
    pub cloth_state_rules: BTreeMap<u8, ClothStateRule>,
    pub cloth_special_outfits: BTreeMap<(i32, u8), i64>,
    pub dict: NikkiDictData,
}

#[derive(Debug, Clone)]
struct MetadataStore {
    builtin: ResolvedMetadata,
    active: ResolvedMetadata,
    source: String,
    updated_at_ms: Option<f64>,
    cache_dir: Option<PathBuf>,
    etag: Option<String>,
    last_remote_raw: Option<String>,
}

static STORE: OnceLock<RwLock<MetadataStore>> = OnceLock::new();

fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0)
}

fn builtin_system_albums() -> Vec<ResolvedAlbumSpec> {
    vec![
        ResolvedAlbumSpec {
            id: "backupNikkiPhotos".to_string(),
            name: "已移出备份".to_string(),
            category: "system".to_string(),
            rel_paths: vec!["X6Game/Saved/GamePlayPhotos/$uid$/Momoria_Backup".to_string()],
            paired_low_quality_dir: None,
            requires_uid: true,
            supports_backup: true,
            supports_decryption: true,
            max_depth: 1,
        },
        ResolvedAlbumSpec {
            id: "recycleBin".to_string(),
            name: "相册回收站".to_string(),
            category: "system".to_string(),
            rel_paths: vec!["X6Game/Momoria_RecycleBin".to_string()],
            paired_low_quality_dir: None,
            requires_uid: false,
            supports_backup: false,
            supports_decryption: true,
            max_depth: 5,
        },
    ]
}

fn is_valid_album_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 64
        && !PROTECTED_SYSTEM_ALBUM_IDS
            .iter()
            .any(|sys| sys.eq_ignore_ascii_case(id))
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn is_valid_category(category: &str) -> bool {
    matches!(category, "primary" | "secondary" | "cache")
}

// 仅允许位于 X6Game 下的安全相对路径
pub fn normalize_and_validate_rel_path(raw: &str, requires_uid: bool) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('/')
        || trimmed.starts_with('\\')
        || trimmed.contains(':')
        || trimmed.contains('\0')
    {
        return None;
    }

    let mut segments = Vec::new();
    let mut uid_placeholders = 0usize;

    for seg in trimmed.split(['/', '\\']) {
        if seg.is_empty() || seg == "." || seg == ".." {
            return None;
        }
        if PROTECTED_DIR_SEGMENTS.iter().any(|p| seg.eq_ignore_ascii_case(p)) {
            return None;
        }
        if seg == "$uid$" {
            uid_placeholders += 1;
        }
        segments.push(seg);
    }

    if segments.len() < 2 || !segments[0].eq_ignore_ascii_case("X6Game") {
        return None;
    }
    if requires_uid && uid_placeholders == 0 {
        return None;
    }
    if !requires_uid && uid_placeholders > 0 {
        return None;
    }

    segments[0] = "X6Game";
    Some(segments.join("/"))
}

fn sanitize_paired_dir_name(raw: Option<String>) -> Option<String> {
    let name = raw?.trim().to_string();
    if name.is_empty()
        || name.len() > 64
        || name == "."
        || name == ".."
        || name.contains(['/', '\\', ':', '\0'])
        || PROTECTED_DIR_SEGMENTS.iter().any(|p| name.eq_ignore_ascii_case(p))
    {
        return None;
    }
    Some(name)
}

fn sanitize_album_spec(raw: RawAlbumSpec) -> Option<ResolvedAlbumSpec> {
    let id = raw.id.trim().to_string();
    let name = raw.name.trim().to_string();
    let category = raw.category.trim().to_string();

    if !is_valid_album_id(&id) || name.is_empty() || name.len() > 64 || !is_valid_category(&category) {
        return None;
    }

    let mut rel_paths = Vec::new();
    for path in raw.rel_paths {
        if let Some(valid) = normalize_and_validate_rel_path(&path, raw.requires_uid)
            && !rel_paths.contains(&valid)
        {
            rel_paths.push(valid);
        }
    }
    if rel_paths.is_empty() {
        return None;
    }

    // 写权限由客户端内置控制，外部配置不可授予
    let supports_backup = id == "nikkiPhotosHighQuality";

    Some(ResolvedAlbumSpec {
        id,
        name,
        category,
        rel_paths,
        paired_low_quality_dir: sanitize_paired_dir_name(raw.paired_low_quality_dir),
        requires_uid: raw.requires_uid,
        supports_backup,
        supports_decryption: raw.supports_decryption,
        max_depth: raw.max_depth.clamp(1, 5),
    })
}

fn sanitize_task_plugin(raw: RawTaskPlugin) -> Option<ResolvedTaskPlugin> {
    let task_type = raw.task_type.trim().to_string();
    if task_type.is_empty()
        || task_type.len() > 64
        || !task_type
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return None;
    }
    let keys: Vec<String> = raw
        .keys
        .into_iter()
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty() && k.len() <= 64)
        .collect();
    if keys.is_empty() {
        return None;
    }
    let tag_keys: Vec<String> = raw
        .tag_keys
        .into_iter()
        .map(|k| k.trim().to_string())
        .filter(|k| !k.is_empty() && k.len() <= 64)
        .collect();

    Some(ResolvedTaskPlugin {
        task_type,
        keys,
        tag_keys,
        ignore_tags: raw.ignore_tags,
    })
}

fn apply_camera_layout_overlay(base: &mut CameraArrayLayout, overlay: &RawCameraArrayLayout) {
    let set_idx = |dst: &mut usize, src: Option<usize>| {
        if let Some(v) = src.filter(|&x| x <= 512) {
            *dst = v;
        }
    };
    let set_len = |dst: &mut usize, src: Option<usize>| {
        if let Some(v) = src.filter(|&x| (1..=512).contains(&x)) {
            *dst = v;
        }
    };
    set_len(&mut base.min_base_len, overlay.min_base_len);
    set_len(&mut base.min_momo_len, overlay.min_momo_len);
    set_len(&mut base.min_nikki_pose_len, overlay.min_nikki_pose_len);
    set_len(&mut base.min_momo_pose_time_len, overlay.min_momo_pose_time_len);
    set_idx(&mut base.portrait_mode, overlay.portrait_mode);
    set_idx(&mut base.focal_length, overlay.focal_length);
    set_idx(&mut base.aperture_section, overlay.aperture_section);
    set_idx(&mut base.light_id, overlay.light_id);
    set_idx(&mut base.light_strength, overlay.light_strength);
    set_idx(&mut base.vignette_intensity, overlay.vignette_intensity);
    set_idx(&mut base.bloom_intensity, overlay.bloom_intensity);
    set_idx(&mut base.bloom_threshold, overlay.bloom_threshold);
    set_idx(&mut base.brightness, overlay.brightness);
    set_idx(&mut base.exposure, overlay.exposure);
    set_idx(&mut base.contrast, overlay.contrast);
    set_idx(&mut base.saturation, overlay.saturation);
    set_idx(&mut base.vibrance, overlay.vibrance);
    set_idx(&mut base.highlights, overlay.highlights);
    set_idx(&mut base.shadows, overlay.shadows);
    set_idx(&mut base.filter_id, overlay.filter_id);
    set_idx(&mut base.filter_strength, overlay.filter_strength);
    set_idx(&mut base.momo_flag, overlay.momo_flag);
    set_idx(&mut base.momo_pose_id, overlay.momo_pose_id);
    set_idx(&mut base.momo_horizontal, overlay.momo_horizontal);
    set_idx(&mut base.momo_distance, overlay.momo_distance);
    set_idx(&mut base.momo_height, overlay.momo_height);
    set_idx(&mut base.momo_rotate, overlay.momo_rotate);
    set_idx(&mut base.momo_auto_ground_snap, overlay.momo_auto_ground_snap);
    set_idx(&mut base.momo_floating_effect, overlay.momo_floating_effect);
    set_idx(&mut base.momo_pose_with_nikki, overlay.momo_pose_with_nikki);
    set_idx(&mut base.nikki_pose_id, overlay.nikki_pose_id);
    set_idx(&mut base.nikki_pose_playing_percent, overlay.nikki_pose_playing_percent);
    set_idx(&mut base.nikki_pose_in_idle, overlay.nikki_pose_in_idle);
    set_idx(&mut base.momo_pose_time, overlay.momo_pose_time);
}

fn apply_camera_scaling_overlay(base: &mut CameraScaling, overlay: &RawCameraScaling) {
    if let Some(v) = overlay.momo_axis_scale.filter(|x| x.is_finite() && *x != 0.0) {
        base.momo_axis_scale = v;
    }
    if let Some(v) = overlay.momo_rotate_scale.filter(|x| x.is_finite() && *x != 0.0) {
        base.momo_rotate_scale = v;
    }
    if let Some(v) = overlay.brightness_offset.filter(|x| x.is_finite()) {
        base.brightness_offset = v;
    }
    if let Some(v) = overlay.brightness_scale.filter(|x| x.is_finite() && *x != 0.0) {
        base.brightness_scale = v;
    }
    if let Some(v) = overlay.contrast_offset.filter(|x| x.is_finite()) {
        base.contrast_offset = v;
    }
    if let Some(v) = overlay.contrast_scale.filter(|x| x.is_finite() && *x != 0.0) {
        base.contrast_scale = v;
    }
    if let Some(v) = overlay.vibrance_scale.filter(|x| x.is_finite() && *x != 0.0) {
        base.vibrance_scale = v;
    }
    if let Some(v) = overlay.bloom_intensity_divisor.filter(|x| x.is_finite() && *x != 0.0) {
        base.bloom_intensity_divisor = v;
    }
    if let Some(v) = overlay.zoom_slope.filter(|x| x.is_finite()) {
        base.zoom_slope = v;
    }
    if let Some(v) = overlay.zoom_intercept.filter(|x| x.is_finite()) {
        base.zoom_intercept = v;
    }
}

fn merge_dict_map(target: &mut BTreeMap<String, String>, overlay: &BTreeMap<String, String>) {
    for (k, v) in overlay {
        let key = k.trim();
        let val = v.trim();
        if !key.is_empty() && !val.is_empty() && key.len() <= 128 && val.len() <= 128 {
            target.insert(key.to_string(), val.to_string());
        }
    }
}

fn merge_dict(target: &mut NikkiDictData, overlay: &NikkiDictData) {
    merge_dict_map(&mut target.apertures, &overlay.apertures);
    merge_dict_map(&mut target.filters, &overlay.filters);
    merge_dict_map(&mut target.lights, &overlay.lights);
    merge_dict_map(&mut target.weathers, &overlay.weathers);
    merge_dict_map(&mut target.photo_modes, &overlay.photo_modes);
    merge_dict_map(&mut target.wind_intensities, &overlay.wind_intensities);
    merge_dict_map(&mut target.wind_directions, &overlay.wind_directions);
    merge_dict_map(&mut target.cloth_types, &overlay.cloth_types);
    merge_dict_map(&mut target.cloth_states, &overlay.cloth_states);
    merge_dict_map(&mut target.eureka_attachments, &overlay.eureka_attachments);
    merge_dict_map(&mut target.task_types, &overlay.task_types);
    merge_dict_map(&mut target.worlds, &overlay.worlds);
}

fn parse_builtin_metadata() -> ResolvedMetadata {
    let raw: RawMetadataFile =
        serde_json::from_str(BUILTIN_METADATA_JSON).expect("内置 metadata/nikki-metadata.json 格式无效");
    assert_eq!(
        raw.schema_version, SUPPORTED_SCHEMA_VERSION,
        "内置 metadata/nikki-metadata.json schemaVersion 不匹配"
    );

    let mut albums: Vec<ResolvedAlbumSpec> = raw.albums.into_iter().filter_map(sanitize_album_spec).collect();
    albums.extend(builtin_system_albums());

    let raw_layout = raw
        .camera_array_layout
        .expect("内置 metadata/nikki-metadata.json 缺少 cameraArrayLayout");
    let camera_array_layout = CameraArrayLayout {
        min_base_len: raw_layout.min_base_len.expect("缺少 minBaseLen"),
        min_momo_len: raw_layout.min_momo_len.expect("缺少 minMomoLen"),
        min_nikki_pose_len: raw_layout.min_nikki_pose_len.expect("缺少 minNikkiPoseLen"),
        min_momo_pose_time_len: raw_layout.min_momo_pose_time_len.expect("缺少 minMomoPoseTimeLen"),
        portrait_mode: raw_layout.portrait_mode.expect("缺少 portraitMode"),
        focal_length: raw_layout.focal_length.expect("缺少 focalLength"),
        aperture_section: raw_layout.aperture_section.expect("缺少 apertureSection"),
        light_id: raw_layout.light_id.expect("缺少 lightId"),
        light_strength: raw_layout.light_strength.expect("缺少 lightStrength"),
        vignette_intensity: raw_layout.vignette_intensity.expect("缺少 vignetteIntensity"),
        bloom_intensity: raw_layout.bloom_intensity.expect("缺少 bloomIntensity"),
        bloom_threshold: raw_layout.bloom_threshold.expect("缺少 bloomThreshold"),
        brightness: raw_layout.brightness.expect("缺少 brightness"),
        exposure: raw_layout.exposure.expect("缺少 exposure"),
        contrast: raw_layout.contrast.expect("缺少 contrast"),
        saturation: raw_layout.saturation.expect("缺少 saturation"),
        vibrance: raw_layout.vibrance.expect("缺少 vibrance"),
        highlights: raw_layout.highlights.expect("缺少 highlights"),
        shadows: raw_layout.shadows.expect("缺少 shadows"),
        filter_id: raw_layout.filter_id.expect("缺少 filterId"),
        filter_strength: raw_layout.filter_strength.expect("缺少 filterStrength"),
        momo_flag: raw_layout.momo_flag.expect("缺少 momoFlag"),
        momo_pose_id: raw_layout.momo_pose_id.expect("缺少 momoPoseId"),
        momo_horizontal: raw_layout.momo_horizontal.expect("缺少 momoHorizontal"),
        momo_distance: raw_layout.momo_distance.expect("缺少 momoDistance"),
        momo_height: raw_layout.momo_height.expect("缺少 momoHeight"),
        momo_rotate: raw_layout.momo_rotate.expect("缺少 momoRotate"),
        momo_auto_ground_snap: raw_layout.momo_auto_ground_snap.expect("缺少 momoAutoGroundSnap"),
        momo_floating_effect: raw_layout.momo_floating_effect.expect("缺少 momoFloatingEffect"),
        momo_pose_with_nikki: raw_layout.momo_pose_with_nikki.expect("缺少 momoPoseWithNikki"),
        nikki_pose_id: raw_layout.nikki_pose_id.expect("缺少 nikkiPoseId"),
        nikki_pose_playing_percent: raw_layout
            .nikki_pose_playing_percent
            .expect("缺少 nikkiPosePlayingPercent"),
        nikki_pose_in_idle: raw_layout.nikki_pose_in_idle.expect("缺少 nikkiPoseInIdle"),
        momo_pose_time: raw_layout.momo_pose_time.expect("缺少 momoPoseTime"),
    };

    let raw_scaling = raw
        .camera_scaling
        .expect("内置 metadata/nikki-metadata.json 缺少 cameraScaling");
    let camera_scaling = CameraScaling {
        momo_axis_scale: raw_scaling.momo_axis_scale.expect("缺少 momoAxisScale"),
        momo_rotate_scale: raw_scaling.momo_rotate_scale.expect("缺少 momoRotateScale"),
        brightness_offset: raw_scaling.brightness_offset.expect("缺少 brightnessOffset"),
        brightness_scale: raw_scaling.brightness_scale.expect("缺少 brightnessScale"),
        contrast_offset: raw_scaling.contrast_offset.expect("缺少 contrastOffset"),
        contrast_scale: raw_scaling.contrast_scale.expect("缺少 contrastScale"),
        vibrance_scale: raw_scaling.vibrance_scale.expect("缺少 vibranceScale"),
        bloom_intensity_divisor: raw_scaling.bloom_intensity_divisor.expect("缺少 bloomIntensityDivisor"),
        zoom_slope: raw_scaling.zoom_slope.expect("缺少 zoomSlope"),
        zoom_intercept: raw_scaling.zoom_intercept.expect("缺少 zoomIntercept"),
    };

    let task_plugins: Vec<ResolvedTaskPlugin> = raw.task_plugins.into_iter().filter_map(sanitize_task_plugin).collect();

    let mut cloth_state_rules = BTreeMap::new();
    for rule in raw.cloth_state_rules {
        if rule.multiplier > 0 && rule.base >= 0 {
            cloth_state_rules.insert(
                rule.state,
                ClothStateRule {
                    base: rule.base,
                    multiplier: rule.multiplier,
                    addend: rule.addend,
                },
            );
        }
    }

    let mut cloth_special_outfits = BTreeMap::new();
    for entry in raw.cloth_special_outfits {
        if entry.outfit > 0 {
            cloth_special_outfits.insert((entry.outfit_feature, entry.state), entry.outfit);
        }
    }

    let mut dict = NikkiDictData::default();
    merge_dict(&mut dict, &raw.dict);

    ResolvedMetadata {
        schema_version: raw.schema_version,
        data_version: raw.data_version.trim().to_string(),
        albums,
        camera_array_layout,
        camera_scaling,
        task_plugins,
        cloth_state_rules,
        cloth_special_outfits,
        dict,
    }
}

pub fn merge_overlay_json(baseline: &ResolvedMetadata, overlay_json: &str) -> Result<ResolvedMetadata, String> {
    if overlay_json.len() > MAX_REMOTE_METADATA_BYTES {
        return Err("元数据文件超过大小上限".to_string());
    }
    let raw: RawMetadataFile = serde_json::from_str(overlay_json).map_err(|e| format!("元数据 JSON 解析失败: {e}"))?;
    if raw.schema_version != SUPPORTED_SCHEMA_VERSION {
        return Err(format!(
            "不支持的元数据版本 schemaVersion={}（当前仅支持 {}）",
            raw.schema_version, SUPPORTED_SCHEMA_VERSION
        ));
    }

    let mut merged = baseline.clone();
    let remote_ver = raw.data_version.trim();
    if !remote_ver.is_empty() && remote_ver.len() <= 64 {
        merged.data_version = remote_ver.to_string();
    }

    for spec in raw.albums.into_iter().filter_map(sanitize_album_spec) {
        if let Some(existing) = merged
            .albums
            .iter_mut()
            .find(|a| a.id == spec.id && a.category != "system")
        {
            existing.name = spec.name;
            existing.category = spec.category;
            existing.rel_paths = spec.rel_paths;
            if spec.paired_low_quality_dir.is_some() {
                existing.paired_low_quality_dir = spec.paired_low_quality_dir;
            }
            existing.requires_uid = spec.requires_uid;
            existing.supports_decryption = spec.supports_decryption;
            existing.max_depth = spec.max_depth;
        } else {
            // 保持系统相册位于列表末尾
            let insert_idx = merged
                .albums
                .iter()
                .position(|a| a.category == "system")
                .unwrap_or(merged.albums.len());
            merged.albums.insert(insert_idx, spec);
        }
    }

    if let Some(ref layout) = raw.camera_array_layout {
        apply_camera_layout_overlay(&mut merged.camera_array_layout, layout);
    }

    if let Some(ref scaling) = raw.camera_scaling {
        apply_camera_scaling_overlay(&mut merged.camera_scaling, scaling);
    }

    for plugin in raw.task_plugins.into_iter().filter_map(sanitize_task_plugin) {
        if let Some(existing) = merged.task_plugins.iter_mut().find(|p| p.task_type == plugin.task_type) {
            *existing = plugin;
        } else {
            merged.task_plugins.push(plugin);
        }
    }

    for rule in raw.cloth_state_rules {
        if rule.multiplier > 0 && rule.base >= 0 {
            merged.cloth_state_rules.insert(
                rule.state,
                ClothStateRule {
                    base: rule.base,
                    multiplier: rule.multiplier,
                    addend: rule.addend,
                },
            );
        }
    }

    for entry in raw.cloth_special_outfits {
        if entry.outfit > 0 {
            merged
                .cloth_special_outfits
                .insert((entry.outfit_feature, entry.state), entry.outfit);
        }
    }

    merge_dict(&mut merged.dict, &raw.dict);
    Ok(merged)
}

fn get_store() -> &'static RwLock<MetadataStore> {
    STORE.get_or_init(|| {
        let builtin = parse_builtin_metadata();
        RwLock::new(MetadataStore {
            active: builtin.clone(),
            builtin,
            source: "builtin".to_string(),
            updated_at_ms: None,
            cache_dir: None,
            etag: None,
            last_remote_raw: None,
        })
    })
}

fn build_snapshot(store: &MetadataStore) -> NikkiMetadataSnapshot {
    let album_count = store.active.albums.iter().filter(|a| a.category != "system").count() as u32;
    let filter_count = store
        .active
        .dict
        .filters
        .keys()
        .filter(|k| !k.eq_ignore_ascii_case("none"))
        .count() as u32;
    let light_count = store
        .active
        .dict
        .lights
        .keys()
        .filter(|k| !k.eq_ignore_ascii_case("none"))
        .count() as u32;

    NikkiMetadataSnapshot {
        schema_version: store.active.schema_version,
        data_version: store.active.data_version.clone(),
        source: store.source.clone(),
        updated_at_ms: store.updated_at_ms,
        album_count,
        filter_count,
        light_count,
        dict: store.active.dict.clone(),
    }
}

fn cache_paths(dir: &Path) -> (PathBuf, PathBuf) {
    (dir.join(CACHE_FILENAME), dir.join(ETAG_FILENAME))
}

pub fn init(app_data_dir: Option<PathBuf>) {
    let store_lock = get_store();
    let Ok(mut store) = store_lock.write() else {
        return;
    };
    store.cache_dir = app_data_dir.clone();

    let Some(dir) = app_data_dir else {
        return;
    };
    let (cache_path, etag_path) = cache_paths(&dir);

    if let Ok(etag_text) = fs::read_to_string(&etag_path) {
        let trimmed = etag_text.trim();
        if !trimmed.is_empty() {
            store.etag = Some(trimmed.to_string());
        }
    }

    if let Ok(cached_json) = fs::read_to_string(&cache_path)
        && let Ok(merged) = merge_overlay_json(&store.builtin, &cached_json)
    {
        let updated_at = fs::metadata(&cache_path)
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as f64);
        store.active = merged;
        store.source = "cached".to_string();
        store.updated_at_ms = updated_at;
        store.last_remote_raw = Some(cached_json);
    }
}

pub fn active_album_specs() -> Vec<ResolvedAlbumSpec> {
    let Ok(store) = get_store().read() else {
        return parse_builtin_metadata().albums;
    };
    store.active.albums.clone()
}

pub fn known_uid_parent_dir_names() -> Vec<String> {
    let mut parents = BTreeSet::new();
    for spec in active_album_specs() {
        if !spec.requires_uid {
            continue;
        }
        for rel in &spec.rel_paths {
            let segs: Vec<&str> = rel.split(['/', '\\']).filter(|s| !s.is_empty()).collect();
            for (idx, seg) in segs.iter().enumerate() {
                if *seg == "$uid$" && idx > 0 {
                    parents.insert(segs[idx - 1].to_ascii_lowercase());
                }
            }
        }
    }
    parents.into_iter().collect()
}

pub fn camera_array_layout() -> CameraArrayLayout {
    let Ok(store) = get_store().read() else {
        return parse_builtin_metadata().camera_array_layout;
    };
    store.active.camera_array_layout
}

pub fn camera_scaling() -> CameraScaling {
    let Ok(store) = get_store().read() else {
        return parse_builtin_metadata().camera_scaling;
    };
    store.active.camera_scaling
}

pub fn task_plugins() -> Vec<ResolvedTaskPlugin> {
    let Ok(store) = get_store().read() else {
        return parse_builtin_metadata().task_plugins;
    };
    store.active.task_plugins.clone()
}

pub fn resolve_cloth_outfit(outfit_feature: i64, state: u8) -> Option<i64> {
    let Ok(store) = get_store().read() else {
        return None;
    };
    if let Some(&special) = store.active.cloth_special_outfits.get(&(outfit_feature as i32, state)) {
        return Some(special);
    }
    store.active.cloth_state_rules.get(&state).map(|rule| {
        (rule.base + outfit_feature)
            .saturating_mul(rule.multiplier)
            .saturating_add(rule.addend)
    })
}

pub fn snapshot() -> NikkiMetadataSnapshot {
    let Ok(store) = get_store().read() else {
        let builtin = parse_builtin_metadata();
        return NikkiMetadataSnapshot {
            schema_version: builtin.schema_version,
            data_version: builtin.data_version,
            source: "builtin".to_string(),
            updated_at_ms: None,
            album_count: 0,
            filter_count: 0,
            light_count: 0,
            dict: builtin.dict,
        };
    };
    build_snapshot(&store)
}

enum RemoteFetchOutcome {
    NotModified,
    Fetched { body: String, etag: Option<String> },
}

async fn fetch_from_endpoints(etag: Option<&str>) -> Result<RemoteFetchOutcome, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(REMOTE_TIMEOUT_SECS))
        .build()
        .map_err(|e| format!("初始化网络客户端失败: {e}"))?;

    let mut last_err = "未能连接到规则更新源".to_string();

    for url in METADATA_ENDPOINTS {
        let mut req = client.get(*url).header(USER_AGENT, "Momoria-Metadata-Updater/1.0");
        if let Some(tag) = etag {
            req = req.header(IF_NONE_MATCH, tag);
        }

        let resp = match req.send().await {
            Ok(r) => r,
            Err(e) => {
                last_err = format!("请求失败: {e}");
                continue;
            }
        };

        if resp.status() == StatusCode::NOT_MODIFIED {
            return Ok(RemoteFetchOutcome::NotModified);
        }
        if !resp.status().is_success() {
            last_err = format!("远端返回 HTTP {}", resp.status().as_u16());
            continue;
        }

        let new_etag = resp
            .headers()
            .get(ETAG)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let bytes = match resp.bytes().await {
            Ok(b) => b,
            Err(e) => {
                last_err = format!("读取响应内容失败: {e}");
                continue;
            }
        };

        if bytes.len() > MAX_REMOTE_METADATA_BYTES {
            last_err = "远端元数据体积超过上限".to_string();
            continue;
        }

        let body = match String::from_utf8(bytes.to_vec()) {
            Ok(s) => s,
            Err(_) => {
                last_err = "远端元数据不是有效的 UTF-8 文本".to_string();
                continue;
            }
        };

        return Ok(RemoteFetchOutcome::Fetched { body, etag: new_etag });
    }

    Err(last_err)
}

fn write_cache_files(dir: &Path, body: &str, etag: Option<&str>) {
    if fs::create_dir_all(dir).is_err() {
        return;
    }
    let (cache_path, etag_path) = cache_paths(dir);
    let tmp_path = dir.join(format!("{CACHE_FILENAME}.tmp"));
    if fs::write(&tmp_path, body).is_ok() {
        let _ = fs::rename(&tmp_path, &cache_path);
    }
    if let Some(tag) = etag {
        let _ = fs::write(&etag_path, tag);
    }
}

pub async fn refresh_from_remote() -> RefreshNikkiMetadataResult {
    let (current_etag, builtin_copy, cache_dir, prev_raw) = {
        let Ok(store) = get_store().read() else {
            return RefreshNikkiMetadataResult {
                status: "error".to_string(),
                message: "读取规则状态失败".to_string(),
                snapshot: snapshot(),
            };
        };
        (
            store.etag.clone(),
            store.builtin.clone(),
            store.cache_dir.clone(),
            store.last_remote_raw.clone(),
        )
    };

    match fetch_from_endpoints(current_etag.as_deref()).await {
        Ok(RemoteFetchOutcome::NotModified) => RefreshNikkiMetadataResult {
            status: "up_to_date".to_string(),
            message: "当前游戏数据规则已是最新".to_string(),
            snapshot: snapshot(),
        },
        Ok(RemoteFetchOutcome::Fetched { body, etag }) => match merge_overlay_json(&builtin_copy, &body) {
            Ok(merged) => {
                let unchanged = prev_raw.as_deref() == Some(body.as_str())
                    || (prev_raw.is_none()
                        && merged.data_version == builtin_copy.data_version
                        && merged.albums == builtin_copy.albums
                        && merged.camera_array_layout == builtin_copy.camera_array_layout
                        && merged.camera_scaling == builtin_copy.camera_scaling
                        && merged.task_plugins == builtin_copy.task_plugins
                        && merged.cloth_state_rules == builtin_copy.cloth_state_rules
                        && merged.cloth_special_outfits == builtin_copy.cloth_special_outfits
                        && merged.dict == builtin_copy.dict);

                if let Some(ref dir) = cache_dir {
                    write_cache_files(dir, &body, etag.as_deref());
                }

                let snap = {
                    let Ok(mut store) = get_store().write() else {
                        return RefreshNikkiMetadataResult {
                            status: "error".to_string(),
                            message: "写入内存规则失败".to_string(),
                            snapshot: snapshot(),
                        };
                    };
                    let now = now_ms();
                    store.active = merged;
                    store.source = "remote".to_string();
                    store.updated_at_ms = Some(now);
                    if etag.is_some() {
                        store.etag = etag;
                    }
                    store.last_remote_raw = Some(body);
                    build_snapshot(&store)
                };

                if unchanged {
                    RefreshNikkiMetadataResult {
                        status: "up_to_date".to_string(),
                        message: "当前游戏数据规则已是最新".to_string(),
                        snapshot: snap,
                    }
                } else {
                    RefreshNikkiMetadataResult {
                        status: "updated".to_string(),
                        message: format!("已更新游戏数据规则（{}）", snap.data_version),
                        snapshot: snap,
                    }
                }
            }
            Err(err) => RefreshNikkiMetadataResult {
                status: "error".to_string(),
                message: err,
                snapshot: snapshot(),
            },
        },
        Err(err) => RefreshNikkiMetadataResult {
            status: "error".to_string(),
            message: err,
            snapshot: snapshot(),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builtin_metadata_parses_with_all_expected_entries() {
        let meta = parse_builtin_metadata();
        assert_eq!(meta.schema_version, 1);
        assert!(meta.albums.iter().any(|a| {
            a.id == "nikkiPhotosHighQuality"
                && a.supports_backup
                && a.paired_low_quality_dir.as_deref() == Some("NikkiPhotos_LowQuality")
        }));
        assert!(
            meta.albums
                .iter()
                .any(|a| { a.id == "collageHighQuality" && a.paired_low_quality_dir.as_deref() == Some("LowQuality") })
        );
        assert_eq!(meta.camera_array_layout.focal_length, 14);
        assert_eq!(meta.camera_array_layout.momo_pose_time, 43);
        assert_eq!(meta.task_plugins.len(), 3);
        assert!(
            meta.albums
                .iter()
                .any(|a| a.id == "screenShot" && a.rel_paths.len() == 2)
        );
        assert!(
            meta.albums
                .iter()
                .any(|a| a.id == "backupNikkiPhotos" && a.category == "system")
        );
        assert!(
            meta.albums
                .iter()
                .any(|a| a.id == "recycleBin" && a.category == "system")
        );
        assert!((meta.camera_scaling.momo_axis_scale - 400.0).abs() < 1e-9);
        assert!((meta.camera_scaling.bloom_intensity_divisor - 8.0).abs() < 1e-9);
        assert_eq!(
            meta.cloth_state_rules.get(&2).map(|r| (r.base, r.multiplier, r.addend)),
            Some((10000, 100, 1))
        );
        assert_eq!(meta.cloth_special_outfits.get(&(9042, 0)), Some(&2018));
        assert_eq!(meta.cloth_special_outfits.get(&(304, 7)), Some(&3030403));
        assert_eq!(
            meta.dict.filters.get("Fresh_001").map(String::as_str),
            Some("清新·薄雾")
        );
        assert_eq!(meta.dict.weathers.get("7").map(String::as_str), Some("星海"));

        let uid_parents = known_uid_parent_dir_names();
        assert!(uid_parents.contains(&"gameplayphotos".to_string()));
        assert!(uid_parents.contains(&"hometemplate".to_string()));
    }

    #[test]
    fn rel_path_validation_blocks_traversal_absolute_and_protected_dirs() {
        assert_eq!(
            normalize_and_validate_rel_path(r"X6Game\Saved\NewEvent\$uid$", true).as_deref(),
            Some("X6Game/Saved/NewEvent/$uid$")
        );
        assert!(normalize_and_validate_rel_path("/etc/passwd", false).is_none());
        assert!(normalize_and_validate_rel_path(r"C:\Windows\System32", false).is_none());
        assert!(normalize_and_validate_rel_path("X6Game/Saved/../../secret", false).is_none());
        assert!(normalize_and_validate_rel_path("OtherGame/Saved/Photos", false).is_none());
        assert!(normalize_and_validate_rel_path("X6Game/Momoria_RecycleBin", false).is_none());
        assert!(normalize_and_validate_rel_path("X6Game/Saved/GamePlayPhotos/$uid$/Momoria_Backup", true).is_none());
        assert!(normalize_and_validate_rel_path("X6Game/Saved/NewEvent", true).is_none());
        assert!(normalize_and_validate_rel_path("X6Game/Saved/NewEvent/$uid$", false).is_none());
    }

    #[test]
    fn merge_overlay_adds_new_album_dict_scaling_and_cloth_without_weakening_security() {
        let baseline = parse_builtin_metadata();
        let overlay = r#"{
          "schemaVersion": 1,
          "dataVersion": "2027.01.01",
          "albums": [
            {
              "id": "starlightEvent",
              "name": "星光留影",
              "category": "secondary",
              "relPaths": ["X6Game/Saved/StarlightEvent/$uid$"],
              "pairedLowQualityDir": "StarlightEvent_Low",
              "requiresUid": true,
              "supportsDecryption": true,
              "maxDepth": 99
            },
            {
              "id": "recycleBin",
              "name": "恶意覆盖回收站",
              "category": "primary",
              "relPaths": ["X6Game/Saved/Fake"],
              "requiresUid": false
            },
            {
              "id": "badTraversal",
              "name": "越界目录",
              "category": "secondary",
              "relPaths": ["X6Game/../../etc"],
              "requiresUid": false
            }
          ],
          "cameraArrayLayout": {
            "focalLength": 16,
            "exposure": 9999
          },
          "cameraScaling": {
            "bloomIntensityDivisor": 0.0,
            "vibranceScale": 2.5
          },
          "taskPlugins": [
            {
              "taskType": "festival",
              "keys": ["FestivalPhotoPlugin"],
              "tagKeys": ["tag"],
              "ignoreTags": [0]
            }
          ],
          "clothStateRules": [
            { "state": 8, "base": 40000, "multiplier": 1, "addend": 0 }
          ],
          "clothSpecialOutfits": [
            { "outfitFeature": 9999, "state": 0, "outfit": 40999 }
          ],
          "dict": {
            "filters": { "Vibe_099": "风格·新季极光" },
            "weathers": { "8": "流星雨" },
            "worlds": { "1001": "花愿镇" }
          }
        }"#;

        let merged = merge_overlay_json(&baseline, overlay).unwrap();
        assert_eq!(merged.data_version, "2027.01.01");

        let starlight_pos = merged.albums.iter().position(|a| a.id == "starlightEvent").unwrap();
        let recycle_pos = merged.albums.iter().position(|a| a.id == "recycleBin").unwrap();
        assert!(starlight_pos < recycle_pos);
        let starlight = &merged.albums[starlight_pos];
        assert_eq!(starlight.max_depth, 5);
        assert!(!starlight.supports_backup);
        assert_eq!(starlight.paired_low_quality_dir.as_deref(), Some("StarlightEvent_Low"));

        assert!(merged.albums.iter().all(|a| a.id != "badTraversal"));
        assert_eq!(merged.albums[recycle_pos].name, "相册回收站");
        assert_eq!(merged.albums[recycle_pos].category, "system");

        assert_eq!(merged.camera_array_layout.focal_length, 16);
        assert_eq!(merged.camera_array_layout.exposure, 23);
        assert!((merged.camera_scaling.bloom_intensity_divisor - 8.0).abs() < 1e-9);
        assert!((merged.camera_scaling.vibrance_scale - 2.5).abs() < 1e-9);
        assert!(merged.task_plugins.iter().any(|p| p.task_type == "festival"));

        assert_eq!(merged.cloth_state_rules.get(&8).map(|r| r.base), Some(40000));
        assert_eq!(
            merged.dict.filters.get("Fresh_001").map(String::as_str),
            Some("清新·薄雾")
        );
        assert_eq!(
            merged.dict.filters.get("Vibe_099").map(String::as_str),
            Some("风格·新季极光")
        );
        assert_eq!(merged.dict.weathers.get("8").map(String::as_str), Some("流星雨"));
        assert_eq!(merged.dict.worlds.get("1001").map(String::as_str), Some("花愿镇"));
        assert_eq!(merged.cloth_special_outfits.get(&(9999, 0)), Some(&40999));
        assert_eq!(merged.cloth_special_outfits.get(&(9042, 0)), Some(&2018));
    }

    #[test]
    fn merge_overlay_rejects_unsupported_schema_version() {
        let baseline = parse_builtin_metadata();
        let err = merge_overlay_json(&baseline, r#"{"schemaVersion": 99}"#).unwrap_err();
        assert!(err.contains("schemaVersion"));
    }
}
