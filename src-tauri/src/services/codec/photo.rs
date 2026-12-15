use super::CodecError;
use super::crypto::{
    CAMERA_KEY, decrypt_camera_cipher, decrypt_jpeg_ciphertext, extract_jpeg_ciphertext_candidates, uid_key,
};
use crate::dto::codec::{
    ClothItem, DressingParams, EditPhotoState, EurekaItem, GameTime, InteractionParams, LocationInfo, MomoActionParams,
    MultiPlayerInfo, NamedStrength, NikkiParams, NikkiPoseInfo, ObjectParams, PhotoDecryptionResult, PhotographyInfo,
    RichCameraParams, Rot3, TaskInfo, Vec3,
};
use crate::services::metadata;
use crate::services::scanner::is_numeric_uid;
use serde_json::Value;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

const TAIL_READ_BYTES: u64 = 2 * 1024 * 1024;
const MAX_FULL_READ_BYTES: u64 = 64 * 1024 * 1024;
const CAMERA_PARAM_KEYS: &[&str] = &["CameraParams", "camera_params", "cameraParams"];

fn failed_decryption(error: String, not_contained: bool) -> PhotoDecryptionResult {
    PhotoDecryptionResult {
        has_params: false,
        not_contained,
        matched_uid: None,
        error: Some(error),
        camera: None,
        photography: None,
        nikki: None,
        dressing: None,
        interactions: None,
        multi_player: None,
        raw_photo_json: None,
        raw_camera_json: None,
    }
}

pub fn decompose_cloth_id(raw_id: i64) -> ClothItem {
    let outfit_feature = raw_id % 10000;
    let cloth_type = ((raw_id / 10000) % 100) as u8;
    let state = ((raw_id / 1_000_000) % 10) as u8;
    let species = ((raw_id / 10_000_000) % 1000) as u16;

    let outfit = metadata::resolve_cloth_outfit(outfit_feature, state);

    ClothItem {
        id: raw_id as f64,
        outfit: outfit.map(|v| v as f64),
        species,
        cloth_type,
        state,
        outfit_feature: outfit_feature as i32,
    }
}

pub fn decompose_eureka_id(raw_id: i64) -> EurekaItem {
    EurekaItem {
        id: raw_id as f64,
        outfit: (raw_id / 1000) as f64,
        attachment_point: ((raw_id / 100) % 10) as u8,
        level: ((raw_id / 10) % 10) as u8,
        color: (raw_id % 10) as u8,
    }
}

fn find_matching_bracket(bytes: &[u8], open_idx: usize) -> Option<usize> {
    let mut depth = 0usize;
    let mut in_string = false;
    let mut escape = false;

    for (i, &b) in bytes.iter().enumerate().skip(open_idx) {
        if in_string {
            if escape {
                escape = false;
            } else if b == b'\\' {
                escape = true;
            } else if b == b'"' {
                in_string = false;
            }
            continue;
        }
        match b {
            b'"' => in_string = true,
            b'[' | b'{' => depth += 1,
            b']' | b'}' => {
                depth = depth.checked_sub(1)?;
                if depth == 0 {
                    return (b == b']').then_some(i);
                }
            }
            _ => {}
        }
    }
    None
}

fn split_top_level(s: &str, sep: u8) -> Vec<&str> {
    let bytes = s.as_bytes();
    let mut parts = Vec::new();
    let mut start = 0usize;
    let mut depth = 0usize;
    let mut in_string = false;
    let mut escape = false;

    for (i, &b) in bytes.iter().enumerate() {
        if in_string {
            if escape {
                escape = false;
            } else if b == b'\\' {
                escape = true;
            } else if b == b'"' {
                in_string = false;
            }
            continue;
        }
        match b {
            b'"' => in_string = true,
            b'[' | b'{' => depth += 1,
            b']' | b'}' => depth = depth.saturating_sub(1),
            _ if b == sep && depth == 0 => {
                parts.push(&s[start..i]);
                start = i + 1;
            }
            _ => {}
        }
    }
    parts.push(&s[start..]);
    parts
}

fn split_first_top_level_colon(s: &str) -> Option<(&str, &str)> {
    let bytes = s.as_bytes();
    let mut depth = 0usize;
    let mut in_string = false;
    let mut escape = false;

    for (i, &b) in bytes.iter().enumerate() {
        if in_string {
            if escape {
                escape = false;
            } else if b == b'\\' {
                escape = true;
            } else if b == b'"' {
                in_string = false;
            }
            continue;
        }
        match b {
            b'"' => in_string = true,
            b'[' | b'{' => depth += 1,
            b']' | b'}' => depth = depth.saturating_sub(1),
            b':' if depth == 0 => return Some((&s[..i], &s[i + 1..])),
            _ => {}
        }
    }
    None
}

fn is_valid_unquoted_map_key(k: &str) -> bool {
    !k.is_empty()
        && k.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
}

fn is_plausible_json_value(v: &str) -> bool {
    if v.is_empty() {
        return false;
    }
    if matches!(v, "true" | "false" | "null") || v.parse::<f64>().is_ok() {
        return true;
    }
    (v.starts_with('"') && v.ends_with('"') && v.len() >= 2)
        || (v.starts_with('{') && v.ends_with('}'))
        || (v.starts_with('[') && v.ends_with(']'))
}

pub fn normalize_id_maps(input: &str) -> String {
    if !input.contains("[:") {
        return input.to_string();
    }
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(input.len() + 32);
    let mut last_flush = 0usize;
    let mut i = 0usize;
    let mut in_string = false;
    let mut escape = false;

    while i < bytes.len() {
        let b = bytes[i];
        if in_string {
            if escape {
                escape = false;
            } else if b == b'\\' {
                escape = true;
            } else if b == b'"' {
                in_string = false;
            }
            i += 1;
            continue;
        }
        if b == b'"' {
            in_string = true;
            i += 1;
            continue;
        }
        if b == b'['
            && i + 1 < bytes.len()
            && bytes[i + 1] == b':'
            && let Some(end) = find_matching_bracket(bytes, i)
        {
            out.push_str(&input[last_flush..i]);
            let raw_body = input[i + 2..end].trim();
            if raw_body.is_empty() {
                out.push_str("{}");
            } else {
                let normalized_body = normalize_id_maps(raw_body);
                let mut entries = Vec::new();
                let mut valid = true;
                for part in split_top_level(&normalized_body, b',') {
                    let part = part.trim();
                    if part.is_empty() {
                        continue;
                    }
                    if let Some((raw_k, raw_v)) = split_first_top_level_colon(part) {
                        let (k, v) = (raw_k.trim(), raw_v.trim());
                        let formatted_key = if k.starts_with('"') && k.ends_with('"') && k.len() >= 2 {
                            Some(k.to_string())
                        } else if is_valid_unquoted_map_key(k) {
                            Some(format!("\"{k}\""))
                        } else {
                            None
                        };
                        if let Some(fk) = formatted_key
                            && is_plausible_json_value(v)
                        {
                            entries.push(format!("{fk}:{v}"));
                            continue;
                        }
                    }
                    valid = false;
                    break;
                }
                if valid && !entries.is_empty() {
                    out.push('{');
                    out.push_str(&entries.join(","));
                    out.push('}');
                } else {
                    out.push_str(&input[i..=end]);
                }
            }
            last_flush = end + 1;
            i = end + 1;
            continue;
        }
        i += 1;
    }

    out.push_str(&input[last_flush..]);
    out
}

fn pick<'a>(obj: &'a Value, keys: &[&str]) -> Option<&'a Value> {
    let map = obj.as_object()?;
    keys.iter().find_map(|k| map.get(*k))
}

fn as_f64_opt(v: Option<&Value>) -> Option<f64> {
    match v? {
        Value::Number(n) => n.as_f64().filter(|x| x.is_finite()),
        Value::String(s) => s.trim().parse::<f64>().ok().filter(|x| x.is_finite()),
        _ => None,
    }
}

fn as_i64_opt(v: Option<&Value>) -> Option<i64> {
    match v? {
        Value::Number(n) => n
            .as_i64()
            .or_else(|| n.as_f64().filter(|x| x.fract() == 0.0).map(|x| x as i64)),
        Value::String(s) => s.trim().parse::<i64>().ok(),
        _ => None,
    }
}

fn as_f64(v: Option<&Value>) -> f64 {
    as_f64_opt(v).unwrap_or(0.0)
}

fn as_i64(v: Option<&Value>) -> i64 {
    as_i64_opt(v).unwrap_or(0)
}

fn as_bool(v: Option<&Value>) -> bool {
    match v {
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_i64() == Some(1),
        Some(Value::String(s)) => s == "1" || s.eq_ignore_ascii_case("true"),
        _ => false,
    }
}

fn normalize_param_id(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.trim().trim_matches(|c| c == '"' || c == '\'').trim().to_string(),
        Some(Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn is_none_param(v: Option<&Value>) -> bool {
    let s = normalize_param_id(v);
    s.is_empty() || s.eq_ignore_ascii_case("none")
}

fn pick_owned<'a>(obj: &'a Value, keys: &[String]) -> Option<&'a Value> {
    let map = obj.as_object()?;
    keys.iter().find_map(|k| map.get(k.as_str()))
}

fn parse_momo_disable(
    arr: &[Value],
    pose_time: Option<f64>,
    layout: metadata::CameraArrayLayout,
    scaling: metadata::CameraScaling,
) -> Option<MomoActionParams> {
    Some(MomoActionParams {
        pose_id: as_i64_opt(arr.get(layout.momo_pose_id))? as f64,
        pose_time,
        horizontal: as_f64_opt(arr.get(layout.momo_horizontal))? * scaling.momo_axis_scale,
        distance: as_f64_opt(arr.get(layout.momo_distance))? * scaling.momo_axis_scale,
        height: as_f64_opt(arr.get(layout.momo_height))? * scaling.momo_axis_scale,
        rotate_momo: as_f64_opt(arr.get(layout.momo_rotate))? * scaling.momo_rotate_scale,
        auto_ground_snap: as_i64_opt(arr.get(layout.momo_auto_ground_snap))? == 1,
        floating_effect: as_i64_opt(arr.get(layout.momo_floating_effect))? == 1,
        pose_with_nikki: as_i64_opt(arr.get(layout.momo_pose_with_nikki))? == 1,
    })
}

fn parse_nikki_pose(arr: &[Value], layout: metadata::CameraArrayLayout) -> Option<NikkiPoseInfo> {
    Some(NikkiPoseInfo {
        pose_id: as_i64_opt(arr.get(layout.nikki_pose_id))? as f64,
        playing_percent: as_f64_opt(arr.get(layout.nikki_pose_playing_percent)),
        in_idle: as_i64_opt(arr.get(layout.nikki_pose_in_idle))? == 1,
    })
}

pub fn parse_camera_params_text(text: &str, cipher_code: Option<String>) -> Option<RichCameraParams> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }

    let arr: Vec<Value> = if trimmed.starts_with('{') {
        let obj: Value = serde_json::from_str(trimmed).ok()?;
        pick(
            &obj,
            &["camera", "Camera", "camera_params", "cameraParams", "CameraParams"],
        )?
        .as_array()?
        .clone()
    } else if trimmed.starts_with('[') && trimmed.ends_with(']') {
        serde_json::from_str(trimmed).ok()?
    } else {
        trimmed
            .split(',')
            .map(|s| Value::String(s.trim().to_string()))
            .collect()
    };

    let layout = metadata::camera_array_layout();
    if arr.len() < layout.min_base_len {
        return None;
    }

    let filter = (!is_none_param(arr.get(layout.filter_id))).then(|| NamedStrength {
        id: normalize_param_id(arr.get(layout.filter_id)),
        strength: as_f64(arr.get(layout.filter_strength)),
    });
    let light = (!is_none_param(arr.get(layout.light_id))).then(|| NamedStrength {
        id: normalize_param_id(arr.get(layout.light_id)),
        strength: as_f64(arr.get(layout.light_strength)),
    });

    let scaling = metadata::camera_scaling();
    let flag = as_i64_opt(arr.get(layout.momo_flag));
    let nikki_pose_info = if arr.len() >= layout.min_nikki_pose_len {
        parse_nikki_pose(&arr, layout)
    } else {
        None
    };

    let momo_action = if arr.len() >= layout.min_momo_len && flag == Some(1) {
        let pose_time = if arr.len() >= layout.min_momo_pose_time_len {
            as_f64_opt(arr.get(layout.momo_pose_time))
        } else {
            None
        };
        parse_momo_disable(&arr, pose_time, layout, scaling)
    } else {
        None
    };

    let len = arr.len();
    let camera_version = if len == layout.min_base_len {
        "v1"
    } else if len == layout.min_base_len + 1 {
        if flag.is_some_and(|f| f != 1) { "v2" } else { "unknown" }
    } else if len == layout.min_momo_len {
        if momo_action.is_some() {
            "v2"
        } else if flag.is_some() {
            "v2+"
        } else {
            "unknown"
        }
    } else if len == layout.min_momo_pose_time_len {
        if flag.is_some() && (flag != Some(1) || momo_action.is_some()) {
            "v3"
        } else {
            "v3+"
        }
    } else if len > layout.min_momo_pose_time_len {
        "v3+"
    } else {
        "v2+"
    }
    .to_string();

    Some(RichCameraParams {
        focal_length: as_f64(arr.get(layout.focal_length)),
        aperture_section: as_i64(arr.get(layout.aperture_section)).clamp(0, 255) as u8,
        brightness: (as_f64(arr.get(layout.brightness)) - scaling.brightness_offset) / scaling.brightness_scale,
        exposure: as_f64(arr.get(layout.exposure)),
        contrast: (as_f64(arr.get(layout.contrast)) - scaling.contrast_offset) / scaling.contrast_scale,
        saturation: as_f64(arr.get(layout.saturation)),
        vibrance: as_f64(arr.get(layout.vibrance)) * scaling.vibrance_scale,
        highlights: as_f64(arr.get(layout.highlights)),
        shadows: as_f64(arr.get(layout.shadows)),
        vignette_intensity: as_f64(arr.get(layout.vignette_intensity)),
        bloom_intensity: as_f64(arr.get(layout.bloom_intensity)) / scaling.bloom_intensity_divisor,
        bloom_threshold: as_f64(arr.get(layout.bloom_threshold)),
        portrait_mode: as_i64(arr.get(layout.portrait_mode)) == 1,
        filter,
        light,
        camera_version,
        momo_action,
        nikki_pose_info,
        raw_params: trimmed.to_string(),
        cipher_code,
        zoom: 0.0,
        rotation: 0.0,
        camera_yaw: 0.0,
        camera_pitch: 0.0,
        camera_loc: None,
        pose: 0.0,
        framed_moment: 0.0,
        momo_hidden: None,
    })
}

fn get_social_photo(root: &Value) -> Option<&Value> {
    pick(root, &["social_photo", "socialPhoto", "SocialPhoto"]).filter(|v| v.is_object())
}

fn get_photo_info(social: &Value) -> Option<&Value> {
    pick(social, &["photo_info", "photoInfo", "PhotoInfo"]).filter(|v| v.is_object())
}

fn parse_photography(root: &Value) -> PhotographyInfo {
    let social = get_social_photo(root);
    let photo_info = social.and_then(get_photo_info);

    let edit_obj =
        pick(root, &["edit_photo_handler", "editPhotoHandler", "EditPhotoHandler"]).filter(|v| v.is_object());
    let edit = EditPhotoState {
        enabled: edit_obj.is_some(),
        has_sticker: edit_obj
            .map(|o| as_bool(pick(o, &["has_sticker", "hasSticker", "HasSticker"])))
            .unwrap_or(false),
        has_text: edit_obj
            .map(|o| as_bool(pick(o, &["has_text", "hasText", "HasText"])))
            .unwrap_or(false),
    };

    let game_time = social
        .and_then(|s| pick(s, &["time", "Time"]))
        .filter(|v| v.is_object())
        .map(|t| GameTime {
            day: as_i64(pick(t, &["day", "Day"])) as i32,
            hour: as_i64(pick(t, &["hour", "Hour"])) as i32,
            minute: as_i64(pick(t, &["min", "minute", "Min", "Minute"])) as i32,
            second: as_i64(pick(t, &["sec", "second", "Sec", "Second"])) as i32,
        });

    let world_id = social
        .and_then(|s| pick(s, &["TrackInfo", "track_info", "trackInfo"]))
        .and_then(|t| as_i64_opt(pick(t, &["WorldID", "world_id", "worldId"])))
        .filter(|id| *id > 0)
        .map(|id| id as i32);

    let location = photo_info.map(|pi| LocationInfo {
        pos: Vec3 {
            x: as_f64(pick(pi, &["nikki_loc_x", "nikkiLocX", "NikkiLocX"])),
            y: as_f64(pick(pi, &["nikki_loc_y", "nikkiLocY", "NikkiLocY"])),
            z: as_f64(pick(pi, &["nikki_loc_z", "nikkiLocZ", "NikkiLocZ"])),
        },
        world_id,
    });

    let weather = social
        .and_then(|s| as_i64_opt(pick(s, &["weather_type", "weatherType", "WeatherType"])))
        .map(|v| v as i32);

    let normal_photo =
        pick(root, &["normal_photo_info", "normalPhotoInfo", "NormalPhotoInfo"]).filter(|v| v.is_object());
    let photo_mode = normal_photo
        .and_then(|n| as_i64_opt(pick(n, &["photo_mode", "photoMode", "PhotoMode"])))
        .map(|v| v as i32);
    let wind_intensity = normal_photo
        .and_then(|n| as_i64_opt(pick(n, &["wind_intensity", "windIntensity", "WindIntensity"])))
        .map(|v| v as i32);
    let wind_direction = normal_photo
        .and_then(|n| as_i64_opt(pick(n, &["wind_direction", "windDirection", "WindDirection"])))
        .map(|v| v as i32);

    let photo_wall = pick(root, &["photo_wall_plugin", "photoWallPlugin", "PhotoWallPlugin"])
        .and_then(|pw| pick(pw, &["photo_id", "photoId", "PhotoId"]))
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| as_i64_opt(Some(v)).map(|n| n as f64))
                .collect()
        })
        .unwrap_or_default();

    let mut tasks = Vec::new();
    for plugin in metadata::task_plugins() {
        if let Some(obj) = pick_owned(root, &plugin.keys).filter(|v| v.is_object()) {
            let tag = if plugin.tag_keys.is_empty() {
                0
            } else {
                as_i64(pick_owned(obj, &plugin.tag_keys)) as i32
            };
            if plugin.tag_keys.is_empty() || !plugin.ignore_tags.contains(&tag) {
                tasks.push(TaskInfo {
                    task_type: plugin.task_type,
                    tag,
                });
            }
        }
    }

    PhotographyInfo {
        edit,
        game_time,
        location,
        weather,
        photo_mode,
        wind_intensity,
        wind_direction,
        photo_wall,
        tasks,
    }
}

fn parse_nikki(root: &Value) -> NikkiParams {
    let social = get_social_photo(root);
    let pi = social.and_then(get_photo_info);

    NikkiParams {
        giant_state: social
            .map(|s| as_bool(pick(s, &["giant_state", "giantState", "GiantState"])))
            .unwrap_or(false),
        hidden: pi
            .map(|p| as_bool(pick(p, &["nikki_hidden", "nikkiHidden", "NikkiHidden"])))
            .unwrap_or(false),
        loc: pi.map(|p| Vec3 {
            x: as_f64(pick(p, &["nikki_loc_x", "nikkiLocX", "NikkiLocX"])),
            y: as_f64(pick(p, &["nikki_loc_y", "nikkiLocY", "NikkiLocY"])),
            z: as_f64(pick(p, &["nikki_loc_z", "nikkiLocZ", "NikkiLocZ"])),
        }),
        rot: pi.map(|p| Rot3 {
            yaw: as_f64(pick(p, &["nikki_rot_yaw", "nikkiRotYaw", "NikkiRotYaw"])),
            pitch: as_f64(pick(p, &["nikki_rot_pitch", "nikkiRotPitch", "NikkiRotPitch"])),
            roll: as_f64(pick(p, &["nikki_rot_roll", "nikkiRotRoll", "NikkiRotRoll"])),
        }),
        scale: pi.map(|p| Vec3 {
            x: as_f64(pick(p, &["nikki_scale_x", "nikkiScaleX", "NikkiScaleX"])),
            y: as_f64(pick(p, &["nikki_scale_y", "nikkiScaleY", "NikkiScaleY"])),
            z: as_f64(pick(p, &["nikki_scale_z", "nikkiScaleZ", "NikkiScaleZ"])),
        }),
    }
}

fn parse_dressing(root: &Value) -> DressingParams {
    let pi = get_social_photo(root).and_then(get_photo_info);
    let mut clothes = Vec::new();
    let mut eureka = Vec::new();

    if let Some(p) = pi {
        if let Some(arr) = pick(p, &["nikki_clothes", "nikkiClothes", "NikkiClothes"]).and_then(|v| v.as_array()) {
            for item in arr {
                let id = as_i64_opt(Some(item))
                    .or_else(|| as_i64_opt(pick(item, &["id", "Id", "ID"])))
                    .unwrap_or(0);
                if id > 0 {
                    clothes.push(decompose_cloth_id(id));
                }
            }
        }
        if let Some(arr) =
            pick(p, &["magicball_color_ids", "magicballColorIds", "MagicballColorIds"]).and_then(|v| v.as_array())
        {
            for item in arr {
                let id = as_i64_opt(Some(item))
                    .or_else(|| as_i64_opt(pick(item, &["id", "Id", "ID"])))
                    .unwrap_or(0);
                if id > 0 {
                    eureka.push(decompose_eureka_id(id));
                }
            }
        }
    }

    DressingParams { clothes, eureka }
}

fn parse_object(raw: &Value) -> Option<ObjectParams> {
    if !raw.is_object() {
        return None;
    }
    let id = match pick(raw, &["id", "Id", "ID", "config_id", "configId", "cfg_id", "cfgId"]) {
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        _ => "0".to_string(),
    };
    Some(ObjectParams {
        id,
        loc: Vec3 {
            x: as_f64(pick(raw, &["loc_x", "locX", "LocX"])),
            y: as_f64(pick(raw, &["loc_y", "locY", "LocY"])),
            z: as_f64(pick(raw, &["loc_z", "locZ", "LocZ"])),
        },
        rot: Rot3 {
            yaw: as_f64(pick(raw, &["rot_yaw", "rotYaw", "RotYaw"])),
            pitch: as_f64(pick(raw, &["rot_pitch", "rotPitch", "RotPitch"])),
            roll: as_f64(pick(raw, &["rot_roll", "rotRoll", "RotRoll"])),
        },
        scale: Vec3 {
            x: as_f64(pick(raw, &["scale_x", "scaleX", "ScaleX"])),
            y: as_f64(pick(raw, &["scale_y", "scaleY", "ScaleY"])),
            z: as_f64(pick(raw, &["scale_z", "scaleZ", "ScaleZ"])),
        },
    })
}

fn parse_interactions(root: &Value) -> InteractionParams {
    let social = get_social_photo(root);
    let mount = social
        .and_then(|s| pick(s, &["mount_info", "mountInfo", "MountInfo"]))
        .and_then(|m| parse_object(pick(m, &["some", "Some", "value", "Value"]).unwrap_or(m)));
    let carrier = social
        .and_then(|s| pick(s, &["carrier_info", "carrierInfo", "CarrierInfo"]))
        .and_then(parse_object);
    let interactions = social
        .and_then(|s| pick(s, &["interactions", "Interactions"]))
        .and_then(|v| v.as_array())
        .map(|arr| arr.iter().filter_map(parse_object).collect())
        .unwrap_or_default();

    InteractionParams {
        mount,
        carrier,
        interactions,
    }
}

fn parse_multi_player(root: &Value) -> Option<MultiPlayerInfo> {
    let raw = pick(
        root,
        &["multi_player_handler", "multiPlayerHandler", "MultiPlayerHandler"],
    )
    .filter(|v| v.is_object())?;

    Some(MultiPlayerInfo {
        role_id: as_i64_opt(pick(raw, &["role_id", "roleId", "RoleID"])).map(|v| v as f64),
        pose_id: as_i64_opt(pick(raw, &["pose_id", "poseId", "PoseID"])).map(|v| v as f64),
        pose_playing_percent: as_f64_opt(pick(
            raw,
            &["pose_playing_percent", "posePlayingPercent", "PosePlayingPercent"],
        )),
    })
}

fn merge_rich_camera(mut camera: RichCameraParams, root: &Value) -> RichCameraParams {
    let social = get_social_photo(root);
    if let Some(p) = social.and_then(get_photo_info) {
        let (nx, ny, nz) = (
            as_f64(pick(p, &["nikki_loc_x", "nikkiLocX", "NikkiLocX"])),
            as_f64(pick(p, &["nikki_loc_y", "nikkiLocY", "NikkiLocY"])),
            as_f64(pick(p, &["nikki_loc_z", "nikkiLocZ", "NikkiLocZ"])),
        );
        let (cx, cy, cz) = (
            as_f64(pick(p, &["camera_actor_loc_x", "cameraActorLocX", "CameraActorLocX"])),
            as_f64(pick(p, &["camera_actor_loc_y", "cameraActorLocY", "CameraActorLocY"])),
            as_f64(pick(p, &["camera_actor_loc_z", "cameraActorLocZ", "CameraActorLocZ"])),
        );
        camera.camera_loc = Some(Vec3 { x: cx, y: cy, z: cz });
        let scaling = metadata::camera_scaling();
        let dist = ((nx - cx).powi(2) + (ny - cy).powi(2) + (nz - cz).powi(2)).sqrt();
        camera.zoom = scaling.zoom_slope * dist + scaling.zoom_intercept;
        camera.rotation = as_f64(pick(
            p,
            &["camera_actor_rot_roll", "cameraActorRotRoll", "CameraActorRotRoll"],
        ));
        camera.camera_yaw = as_f64(pick(
            p,
            &["camera_actor_rot_yaw", "cameraActorRotYaw", "CameraActorRotYaw"],
        ));
        camera.camera_pitch = as_f64(pick(
            p,
            &["camera_actor_rot_pitch", "cameraActorRotPitch", "CameraActorRotPitch"],
        ));
        camera.pose = as_i64(pick(p, &["pose_id", "poseId", "PoseId", "PoseID"])) as f64;
        camera.framed_moment = as_i64(pick(p, &["framed_moment", "framedMoment", "FramedMoment"])) as f64;
    }

    if let Some(pm_handler) = pick(
        root,
        &["portrait_mode_handler", "portraitModeHandler", "PortraitModeHandler"],
    )
    .filter(|v| v.is_object())
        && let Some(pm) = pick(pm_handler, &["portrait_mode", "portraitMode", "PortraitMode"])
    {
        camera.portrait_mode = as_bool(Some(pm));
    }

    if let Some(dm) = social.and_then(|s| pick(s, &["da_miao_info", "daMiaoInfo", "DaMiaoInfo"])) {
        let is_empty = dm.is_null() || dm.as_object().is_some_and(|m| m.is_empty());
        camera.momo_hidden = Some(if is_empty { "enabled" } else { "disabled" }.to_string());
    }

    camera
}

fn is_camera_params_key(key: &str) -> bool {
    key.eq_ignore_ascii_case("cameraparams") || key.eq_ignore_ascii_case("camera_params")
}

fn find_camera_params_recursive(val: &Value, depth: usize) -> Option<&Value> {
    if depth == 0 {
        return None;
    }
    match val {
        Value::Object(map) => {
            for (k, v) in map {
                if is_camera_params_key(k) {
                    return Some(v);
                }
            }
            for v in map.values() {
                if let Some(found) = find_camera_params_recursive(v, depth - 1) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(arr) => arr
            .iter()
            .find_map(|item| find_camera_params_recursive(item, depth - 1)),
        _ => None,
    }
}

fn find_camera_params_value(root: &Value) -> Option<&Value> {
    if let Some(social) = get_social_photo(root) {
        if let Some(v) = pick(social, CAMERA_PARAM_KEYS) {
            return Some(v);
        }
        if let Some(pi) = get_photo_info(social)
            && let Some(v) = pick(pi, CAMERA_PARAM_KEYS)
        {
            return Some(v);
        }
    }
    if let Some(v) = pick(root, CAMERA_PARAM_KEYS) {
        return Some(v);
    }
    find_camera_params_recursive(root, 8)
}

fn decode_camera_from_value(
    cam_val: &Value,
    root: &Value,
) -> (Option<RichCameraParams>, Option<String>, Option<String>) {
    match cam_val {
        Value::Null => (None, None, None),
        Value::String(raw) => {
            let trimmed = raw.trim();
            if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("none") {
                return (None, None, None);
            }
            match decrypt_camera_cipher(trimmed) {
                Ok(cam_text) => {
                    if let Some(base_cam) = parse_camera_params_text(&cam_text, Some(trimmed.to_string())) {
                        (Some(merge_rich_camera(base_cam, root)), Some(cam_text), None)
                    } else {
                        (
                            None,
                            Some(cam_text),
                            Some("相机参数已解密，但参数结构为未适配的新版本".to_string()),
                        )
                    }
                }
                Err(_) => {
                    if let Some(base_cam) = parse_camera_params_text(trimmed, None) {
                        (Some(merge_rich_camera(base_cam, root)), Some(trimmed.to_string()), None)
                    } else {
                        (
                            None,
                            None,
                            Some("相机参数解密失败，可能是游戏更新了相机参数编码格式".to_string()),
                        )
                    }
                }
            }
        }
        Value::Array(_) | Value::Object(_) => {
            let Ok(cam_text) = serde_json::to_string(cam_val) else {
                return (None, None, Some("相机参数序列化失败".to_string()));
            };
            if let Some(base_cam) = parse_camera_params_text(&cam_text, None) {
                (Some(merge_rich_camera(base_cam, root)), Some(cam_text), None)
            } else {
                (None, Some(cam_text), Some("相机参数为未适配的新版本结构".to_string()))
            }
        }
        _ => (None, None, None),
    }
}

pub fn extract_uids_from_path(path: &str) -> Vec<String> {
    let components: Vec<String> = Path::new(path)
        .components()
        .map(|c| c.as_os_str().to_string_lossy().to_string())
        .collect();

    // 排除文件名，仅从目录分段提取 UID
    let dir_end = if components
        .last()
        .is_some_and(|last| last.contains('.') || !is_numeric_uid(last))
    {
        components.len().saturating_sub(1)
    } else {
        components.len()
    };

    let known_uid_parents = metadata::known_uid_parent_dir_names();
    let mut prioritized = Vec::new();
    let mut others = Vec::new();

    for i in (0..dir_end).rev() {
        let seg = &components[i];
        if !is_numeric_uid(seg) {
            continue;
        }
        let parent_is_known = i > 0
            && known_uid_parents
                .iter()
                .any(|known| components[i - 1].eq_ignore_ascii_case(known));
        if parent_is_known {
            if !prioritized.contains(seg) {
                prioritized.push(seg.clone());
            }
        } else if !others.contains(seg) {
            others.push(seg.clone());
        }
    }

    for uid in others {
        if !prioritized.contains(&uid) {
            prioritized.push(uid);
        }
    }
    prioritized
}

pub fn extract_uid_from_path(path: &str) -> Option<String> {
    extract_uids_from_path(path).into_iter().next()
}

enum DecodeOutcome {
    Parsed(PhotoDecryptionResult),
    Degraded(PhotoDecryptionResult),
}

fn decode_ciphertext_with_uid(ciphertext: &[u8], uid: Option<&str>) -> Result<DecodeOutcome, CodecError> {
    let key = match uid {
        Some(u) if !u.is_empty() => uid_key(u),
        _ => CAMERA_KEY,
    };
    let step1_text = decrypt_jpeg_ciphertext(ciphertext, &key)?;
    let normalized_json = normalize_id_maps(&step1_text);
    let parsed_root: Value = match serde_json::from_str(&normalized_json) {
        Ok(val) => val,
        Err(_) => {
            return Ok(DecodeOutcome::Degraded(PhotoDecryptionResult {
                has_params: false,
                not_contained: false,
                matched_uid: uid.map(str::to_string),
                error: Some("已解密照片数据，但参数格式为未适配的新版本，可在「原始数据」中查看".to_string()),
                camera: None,
                photography: None,
                nikki: None,
                dressing: None,
                interactions: None,
                multi_player: None,
                raw_photo_json: Some(step1_text),
                raw_camera_json: None,
            }));
        }
    };

    let mut raw_camera_json = None;
    let mut rich_camera = None;
    let mut camera_warning = None;

    if let Some(cam_val) = find_camera_params_value(&parsed_root) {
        let (cam, raw_cam, warn) = decode_camera_from_value(cam_val, &parsed_root);
        rich_camera = cam;
        raw_camera_json = raw_cam;
        camera_warning = warn;
    } else if parsed_root.is_array()
        && let Some(cam) = parse_camera_params_text(&step1_text, None)
    {
        raw_camera_json = Some(step1_text.clone());
        rich_camera = Some(cam);
    }

    let photography = parsed_root.is_object().then(|| parse_photography(&parsed_root));
    let nikki = parsed_root.is_object().then(|| parse_nikki(&parsed_root));
    let dressing = parsed_root.is_object().then(|| parse_dressing(&parsed_root));
    let interactions = parsed_root.is_object().then(|| parse_interactions(&parsed_root));
    let multi_player = parsed_root
        .is_object()
        .then(|| parse_multi_player(&parsed_root))
        .flatten();

    let has_any =
        rich_camera.is_some() || photography.is_some() || dressing.as_ref().is_some_and(|d| !d.clothes.is_empty());

    Ok(DecodeOutcome::Parsed(PhotoDecryptionResult {
        has_params: has_any,
        not_contained: !has_any,
        matched_uid: uid.map(str::to_string),
        error: camera_warning,
        camera: rich_camera,
        photography,
        nikki,
        dressing,
        interactions,
        multi_player,
        raw_photo_json: Some(step1_text),
        raw_camera_json,
    }))
}

fn read_photo_tail_bytes(file_path: &str, max_tail: u64) -> Result<(Vec<u8>, u64, bool), String> {
    let mut file = File::open(file_path).map_err(|e| format!("无法读取照片文件: {e}"))?;
    let file_len = file.metadata().map_err(|e| format!("无法读取照片元数据: {e}"))?.len();

    if file_len <= max_tail {
        let mut buf = Vec::with_capacity(file_len as usize);
        file.read_to_end(&mut buf)
            .map_err(|e| format!("读取照片内容失败: {e}"))?;
        Ok((buf, file_len, true))
    } else {
        file.seek(SeekFrom::End(-(max_tail as i64)))
            .map_err(|e| format!("定位照片尾部失败: {e}"))?;
        let mut buf = Vec::with_capacity(max_tail as usize);
        file.read_to_end(&mut buf)
            .map_err(|e| format!("读取照片尾部失败: {e}"))?;
        Ok((buf, file_len, false))
    }
}

pub fn decode_photo_file(file_path: &str, uid: Option<String>, candidate_uids: Vec<String>) -> PhotoDecryptionResult {
    let (tail_bytes, file_len, is_full) = match read_photo_tail_bytes(file_path, TAIL_READ_BYTES) {
        Ok(res) => res,
        Err(msg) => return failed_decryption(msg, false),
    };

    let mut ciphertexts = extract_jpeg_ciphertext_candidates(&tail_bytes);
    if ciphertexts.is_empty() && !is_full && file_len <= MAX_FULL_READ_BYTES {
        match fs::read(file_path) {
            Ok(full_bytes) => ciphertexts = extract_jpeg_ciphertext_candidates(&full_bytes),
            Err(e) => return failed_decryption(format!("读取照片内容失败: {e}"), false),
        }
    }

    if ciphertexts.is_empty() {
        return failed_decryption("这张图片没有保存拍摄参数（可能是普通截图或已被压缩）".to_string(), true);
    }

    let mut attempts: Vec<Option<String>> = Vec::new();
    let mut push_unique = |val: Option<String>| {
        if let Some(ref s) = val
            && (s.is_empty() || s == "default")
        {
            return;
        }
        if !attempts.contains(&val) {
            attempts.push(val);
        }
    };

    push_unique(uid);
    for path_uid in extract_uids_from_path(file_path) {
        push_unique(Some(path_uid));
    }
    for c in candidate_uids {
        push_unique(Some(c));
    }
    push_unique(None);

    let mut last_err = CodecError::WrongKey;
    let mut best_degraded: Option<PhotoDecryptionResult> = None;

    for ciphertext in &ciphertexts {
        for attempt in &attempts {
            match decode_ciphertext_with_uid(ciphertext, attempt.as_deref()) {
                Ok(DecodeOutcome::Parsed(res)) => return res,
                Ok(DecodeOutcome::Degraded(res)) => {
                    if best_degraded.is_none() {
                        best_degraded = Some(res);
                    }
                }
                Err(e) => last_err = e,
            }
        }
    }

    if let Some(degraded) = best_degraded {
        return degraded;
    }

    failed_decryption(
        match last_err {
            CodecError::WrongKey => "无法读取拍摄参数，请在右上角切换到对应的账号 UID".to_string(),
            other => other.to_string(),
        },
        false,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::codec::crypto::{Aes256, b64_encode, encrypt_camera_plain};

    const SYNTHETIC_CAMERA_PLAIN: &str = r#"[0,0,0,0,0,0,0,0,0,0,0,0,0,0,35,5,0,"DirectionLight_L",0.5,0.15,1.6,0.5,0.9,0.25,1.275,0.1,0.05,-0.2,0.15,"Fresh_001",0.8]"#;

    #[test]
    fn camera_vector_roundtrip_and_parse() {
        let cipher = encrypt_camera_plain(SYNTHETIC_CAMERA_PLAIN);
        let raw = decrypt_camera_cipher(&cipher).unwrap();
        assert_eq!(raw, SYNTHETIC_CAMERA_PLAIN);

        let cam = parse_camera_params_text(&raw, Some(cipher)).unwrap();
        assert_eq!(cam.camera_version, "v1");
        assert!((cam.focal_length - 35.0).abs() < 1e-6);
        assert_eq!(cam.aperture_section, 5);
        assert!((cam.highlights - (-0.2)).abs() < 1e-6);
        assert!((cam.shadows - 0.15).abs() < 1e-6);
        assert_eq!(cam.filter.as_ref().map(|f| f.id.as_str()), Some("Fresh_001"));
        assert_eq!(cam.light.as_ref().map(|l| l.id.as_str()), Some("DirectionLight_L"));
    }

    #[test]
    fn candidate_uid_fallback_recovers_after_wrong_uid() {
        let right_uid = "100000001";
        let sample_cipher = encrypt_camera_plain(SYNTHETIC_CAMERA_PLAIN);
        let payload_json = format!(
            r#"{{"SocialPhoto":{{"WeatherType":0,"CameraParams":"{}"}}}}"#,
            sample_cipher
        );
        let ct = Aes256::new(&uid_key(right_uid)).encrypt_ecb_zero_padded(payload_json.as_bytes());
        let mut fake_jpg = b"\xFF\xD8fake-jpeg\xFF\xD9".to_vec();
        fake_jpg.extend_from_slice(b64_encode(&ct).as_bytes());
        fake_jpg.extend_from_slice(b"\xFF\xD9");

        let tmp = std::env::temp_dir().join("nikki_test_fallback.jpg");
        fs::write(&tmp, &fake_jpg).unwrap();
        let res = decode_photo_file(
            tmp.to_str().unwrap(),
            Some("999999999".to_string()), // wrong primary UID
            vec!["111111111".to_string(), right_uid.to_string()],
        );
        let _ = fs::remove_file(&tmp);

        assert!(res.has_params, "should fall back to right UID: {:?}", res.error);
        assert_eq!(res.matched_uid.as_deref(), Some(right_uid));
        assert!(res.camera.is_some());
    }

    #[test]
    fn cloth_eureka_and_id_map_normalization() {
        let cloth = decompose_cloth_id(1000600001);
        assert_eq!(
            (cloth.species, cloth.state, cloth.cloth_type, cloth.outfit_feature),
            (100, 0, 60, 1)
        );

        let eureka = decompose_eureka_id(100123);
        assert_eq!(
            (eureka.outfit, eureka.attachment_point, eureka.level, eureka.color),
            (100.0, 1, 2, 3)
        );

        let raw = r#"{"patternData":[:1000600001:0,1000610002:1],"empty":[:]}"#;
        let v: Value = serde_json::from_str(&normalize_id_maps(raw)).unwrap();
        assert_eq!(v["patternData"]["1000600001"], 0);
        assert_eq!(v["patternData"]["1000610002"], 1);
        assert!(v["empty"].as_object().unwrap().is_empty());
    }

    #[test]
    fn normalize_id_maps_preserves_strings_and_supports_nested_and_typed_values() {
        let raw =
            r#"{"note":"literal [:1:2] in string","typed":[:101:"hello,[:3:4]",102:true,103:[1,2],104:[:201:3.5]]}"#;
        let normalized = normalize_id_maps(raw);
        let v: Value = serde_json::from_str(&normalized).unwrap();
        assert_eq!(v["note"], "literal [:1:2] in string");
        assert_eq!(v["typed"]["101"], "hello,[:3:4]");
        assert_eq!(v["typed"]["102"], true);
        assert_eq!(v["typed"]["103"][1], 2);
        assert_eq!(v["typed"]["104"]["201"], 3.5);
    }

    #[test]
    fn camera_params_forward_compatible_beyond_v3_length() {
        let future_v4 = r#"[0,1,0,0,0,0,0,0,0,0,0,0,0,0,50,4,0,"DirectionLight_L",0.6,0.1,1.6,0.5,0.9,0.2,1.275,0.1,0.05,-0.1,0.1,"Fresh_001",0.7,1,9001,0.25,0.5,0.1,0.5,1,0,1,8801,0.75,0,1.25,"extra1",99,true,null]"#;
        let cam = parse_camera_params_text(future_v4, None).unwrap();
        assert_eq!(cam.camera_version, "v3+");
        assert!((cam.focal_length - 50.0).abs() < 1e-6);
        assert!(cam.portrait_mode);
        let momo = cam.momo_action.expect("v3+ should still preserve momo_action");
        assert_eq!(momo.pose_id, 9001.0);
        assert_eq!(momo.pose_time, Some(1.25));
        assert!((momo.rotate_momo - 90.0).abs() < 1e-6);
        let pose = cam.nikki_pose_info.expect("v3+ should still preserve nikki_pose_info");
        assert_eq!(pose.pose_id, 8801.0);
        assert_eq!(pose.playing_percent, Some(0.75));
    }

    #[test]
    fn ast_camera_extraction_handles_whitespace_case_and_plaintext_array() {
        let uid = "100000001";
        let sample_cipher = encrypt_camera_plain(SYNTHETIC_CAMERA_PLAIN);

        let pretty_json = format!(
            "{{\n  \"social_photo\": {{\n    \"weather_type\": 3,\n    \"camera_params\": \"{}\"\n  }}\n}}",
            sample_cipher
        );
        let ct = Aes256::new(&uid_key(uid)).encrypt_ecb_zero_padded(pretty_json.as_bytes());
        let outcome = decode_ciphertext_with_uid(&ct, Some(uid)).unwrap();
        let DecodeOutcome::Parsed(res) = outcome else {
            panic!("expected parsed outcome");
        };
        assert!(res.has_params);
        assert!(res.camera.is_some());
        assert_eq!(res.photography.as_ref().and_then(|p| p.weather), Some(3));

        let plaintext_json = format!(r#"{{"SocialPhoto":{{"cameraParams":{SYNTHETIC_CAMERA_PLAIN}}}}}"#);
        let ct2 = Aes256::new(&uid_key(uid)).encrypt_ecb_zero_padded(plaintext_json.as_bytes());
        let DecodeOutcome::Parsed(res2) = decode_ciphertext_with_uid(&ct2, Some(uid)).unwrap() else {
            panic!("expected parsed outcome for plaintext camera array");
        };
        assert!(res2.camera.is_some());
        assert_eq!(res2.camera.as_ref().unwrap().camera_version, "v1");
    }

    #[test]
    fn degraded_json_preserves_matched_uid_and_raw_payload_instead_of_wrong_key() {
        let uid = "100000001";
        let future_non_json = r#"{"SocialPhoto":<unsupported-future-syntax>}"#;
        let ct = Aes256::new(&uid_key(uid)).encrypt_ecb_zero_padded(future_non_json.as_bytes());
        let mut fake_jpg = b"\xFF\xD8fake-jpeg\xFF\xD9".to_vec();
        fake_jpg.extend_from_slice(b64_encode(&ct).as_bytes());
        fake_jpg.extend_from_slice(b"\xFF\xD9");

        let tmp = std::env::temp_dir().join("nikki_test_degraded.jpg");
        fs::write(&tmp, &fake_jpg).unwrap();
        let res = decode_photo_file(tmp.to_str().unwrap(), Some(uid.to_string()), vec![]);
        let _ = fs::remove_file(&tmp);

        assert!(!res.has_params);
        assert!(!res.not_contained);
        assert_eq!(res.matched_uid.as_deref(), Some(uid));
        assert_eq!(res.raw_photo_json.as_deref(), Some(future_non_json));
        assert!(res.error.as_deref().is_some_and(|e| e.contains("新版本")));
    }

    #[test]
    fn extract_uids_from_path_prioritizes_known_parent_over_date_dir() {
        let path = "/Users/player/20261215/X6Game/Saved/GamePlayPhotos/100000001/NikkiPhotos_HighQuality/photo.jpg";
        let uids = extract_uids_from_path(path);
        assert_eq!(uids, vec!["100000001".to_string(), "20261215".to_string()]);
        assert_eq!(extract_uid_from_path(path).as_deref(), Some("100000001"));
    }

    #[test]
    fn tail_read_decodes_large_photo_exceeding_tail_window() {
        let uid = "100000001";
        let sample_cipher = encrypt_camera_plain(SYNTHETIC_CAMERA_PLAIN);
        let payload_json = format!(
            r#"{{"SocialPhoto":{{"WeatherType":1,"CameraParams":"{}"}}}}"#,
            sample_cipher
        );
        let ct = Aes256::new(&uid_key(uid)).encrypt_ecb_zero_padded(payload_json.as_bytes());

        let mut large_jpg = vec![0xAAu8; (TAIL_READ_BYTES as usize) + 64 * 1024];
        large_jpg[0] = 0xFF;
        large_jpg[1] = 0xD8;
        large_jpg.extend_from_slice(&[0xFF, 0xD9]);
        large_jpg.extend_from_slice(b64_encode(&ct).as_bytes());
        large_jpg.extend_from_slice(&[0xFF, 0xD9]);

        let tmp = std::env::temp_dir().join("nikki_test_large_tail.jpg");
        fs::write(&tmp, &large_jpg).unwrap();
        let res = decode_photo_file(tmp.to_str().unwrap(), Some(uid.to_string()), vec![]);
        let _ = fs::remove_file(&tmp);

        assert!(res.has_params, "large tail photo should decode: {:?}", res.error);
        assert_eq!(res.matched_uid.as_deref(), Some(uid));
        assert!(res.camera.is_some());
    }
}
