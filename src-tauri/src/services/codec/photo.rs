use super::CodecError;
use super::crypto::{CAMERA_KEY, decrypt_camera_cipher, decrypt_jpeg_ciphertext, extract_jpeg_ciphertext, uid_key};
use crate::dto::codec::{
    ClothItem, DressingParams, EditPhotoState, EurekaItem, GameTime, InteractionParams, LocationInfo, MomoActionParams,
    MultiPlayerInfo, NamedStrength, NikkiParams, NikkiPoseInfo, ObjectParams, PhotoDecryptionResult, PhotographyInfo,
    RichCameraParams, Rot3, TaskInfo, Vec3,
};
use serde_json::Value;
use std::fs;
use std::path::Path;

const MAX_PHOTO_SIZE: u64 = 25 * 1024 * 1024;
const MOMO_AXIS_SCALE: f64 = 400.0;
const MOMO_ROTATE_SCALE: f64 = 180.0;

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

    let outfit = if outfit_feature == 9042 && state == 0 {
        Some(2018)
    } else if outfit_feature == 304 && state == 7 {
        Some(3030403)
    } else {
        match state {
            0 => Some(10000 + outfit_feature),
            2 => Some((10000 + outfit_feature) * 100 + 1),
            3 => Some((10000 + outfit_feature) * 100 + 2),
            4 => Some((10000 + outfit_feature) * 100 + 3),
            5 => Some((10000 + outfit_feature) * 100 + 4),
            6 | 7 => Some(30000 + outfit_feature),
            9 => Some(20000 + outfit_feature),
            _ => None,
        }
    };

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

pub fn normalize_id_maps(input: &str) -> String {
    if !input.contains("[:") {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len() + 32);
    let mut i = 0;
    while i < input.len() {
        let Some(rel_start) = input[i..].find("[:") else {
            out.push_str(&input[i..]);
            break;
        };
        let start = i + rel_start;
        out.push_str(&input[i..start]);
        let Some(rel_end) = input[start + 2..].find(']') else {
            out.push_str(&input[start..start + 2]);
            i = start + 2;
            continue;
        };
        let end = start + 2 + rel_end;
        let body = input[start + 2..end].trim();
        if body.is_empty() {
            out.push_str("{}");
            i = end + 1;
            continue;
        }
        let mut entries = Vec::new();
        let mut valid = true;
        for part in body.split(',') {
            if let Some((k, v)) = part.trim().split_once(':') {
                let (k, v) = (k.trim(), v.trim());
                let k_ok = !k.is_empty() && k.trim_start_matches('-').chars().all(|c| c.is_ascii_digit());
                if k_ok && v.parse::<f64>().is_ok() {
                    entries.push(format!("\"{k}\":{v}"));
                    continue;
                }
            }
            valid = false;
            break;
        }
        if valid {
            out.push('{');
            out.push_str(&entries.join(","));
            out.push('}');
        } else {
            out.push_str(&input[start..=end]);
        }
        i = end + 1;
    }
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

fn parse_momo_disable(arr: &[Value], pose_time: Option<f64>) -> Option<MomoActionParams> {
    Some(MomoActionParams {
        pose_id: as_i64_opt(arr.get(32))? as f64,
        pose_time,
        horizontal: as_f64_opt(arr.get(33))? * MOMO_AXIS_SCALE,
        distance: as_f64_opt(arr.get(34))? * MOMO_AXIS_SCALE,
        height: as_f64_opt(arr.get(35))? * MOMO_AXIS_SCALE,
        rotate_momo: as_f64_opt(arr.get(36))? * MOMO_ROTATE_SCALE,
        auto_ground_snap: as_i64_opt(arr.get(37))? == 1,
        floating_effect: as_i64_opt(arr.get(38))? == 1,
        pose_with_nikki: as_i64_opt(arr.get(39))? == 1,
    })
}

fn parse_nikki_pose(arr: &[Value]) -> Option<NikkiPoseInfo> {
    Some(NikkiPoseInfo {
        pose_id: as_i64_opt(arr.get(40))? as f64,
        playing_percent: as_f64_opt(arr.get(41)),
        in_idle: as_i64_opt(arr.get(42))? == 1,
    })
}

pub fn parse_camera_params_text(text: &str, cipher_code: Option<String>) -> Option<RichCameraParams> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }

    let arr: Vec<Value> = if trimmed.starts_with('{') {
        let obj: Value = serde_json::from_str(trimmed).ok()?;
        obj.get("camera")?.as_array()?.clone()
    } else if trimmed.starts_with('[') && trimmed.ends_with(']') {
        serde_json::from_str(trimmed).ok()?
    } else {
        trimmed
            .split(',')
            .map(|s| Value::String(s.trim().to_string()))
            .collect()
    };

    if arr.len() < 31 {
        return None;
    }

    let filter = (!is_none_param(arr.get(29))).then(|| NamedStrength {
        id: normalize_param_id(arr.get(29)),
        strength: as_f64(arr.get(30)),
    });
    let light = (!is_none_param(arr.get(17))).then(|| NamedStrength {
        id: normalize_param_id(arr.get(17)),
        strength: as_f64(arr.get(18)),
    });

    let mut camera_version = "unknown".to_string();
    let mut momo_action = None;
    let mut nikki_pose_info = None;

    match arr.len() {
        31 => camera_version = "v1".to_string(),
        32 | 40 => {
            if let Some(flag) = as_i64_opt(arr.get(31)) {
                if flag == 1 && arr.len() == 40 {
                    if let Some(momo) = parse_momo_disable(&arr, None) {
                        camera_version = "v2".to_string();
                        momo_action = Some(momo);
                    }
                } else if flag != 1 && arr.len() == 32 {
                    camera_version = "v2".to_string();
                }
            }
        }
        44 => {
            if let Some(flag) = as_i64_opt(arr.get(31)) {
                nikki_pose_info = parse_nikki_pose(&arr);
                if flag == 1 {
                    if let Some(pose_time) = as_f64_opt(arr.get(43))
                        && let Some(momo) = parse_momo_disable(&arr, Some(pose_time))
                    {
                        camera_version = "v3".to_string();
                        momo_action = Some(momo);
                    }
                } else {
                    camera_version = "v3".to_string();
                }
            }
        }
        _ => {}
    }

    Some(RichCameraParams {
        focal_length: as_f64(arr.get(14)),
        aperture_section: as_i64(arr.get(15)).clamp(0, 255) as u8,
        brightness: (as_f64(arr.get(22)) - 0.3) / 1.2,
        exposure: as_f64(arr.get(23)),
        contrast: (as_f64(arr.get(24)) - 0.55) / 1.45,
        saturation: as_f64(arr.get(25)),
        vibrance: as_f64(arr.get(26)) * 2.0,
        highlights: as_f64(arr.get(27)),
        shadows: as_f64(arr.get(28)),
        vignette_intensity: as_f64(arr.get(19)),
        bloom_intensity: as_f64(arr.get(20)) / 8.0,
        bloom_threshold: as_f64(arr.get(21)),
        portrait_mode: as_i64(arr.get(1)) == 1,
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
    if let Some(pz) =
        pick(root, &["puzzle_game_plugin", "puzzleGamePlugin", "PuzzleGamePlugin"]).filter(|v| v.is_object())
    {
        let tag = as_i64(pick(pz, &["tag", "Tag"])) as i32;
        if tag != -1 && tag != 0 {
            tasks.push(TaskInfo {
                task_type: "puzzle".to_string(),
                tag,
            });
        }
    }
    if pick(root, &["risk_photo", "riskPhoto", "RiskPhoto"]).is_some_and(|v| v.is_object()) {
        tasks.push(TaskInfo {
            task_type: "risk".to_string(),
            tag: 0,
        });
    }
    if pick(root, &["interactive_photo", "interactivePhoto", "InteractivePhoto"]).is_some_and(|v| v.is_object()) {
        tasks.push(TaskInfo {
            task_type: "interactive".to_string(),
            tag: 0,
        });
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
        let dist = ((nx - cx).powi(2) + (ny - cy).powi(2) + (nz - cz).powi(2)).sqrt();
        camera.zoom = -0.0035 * dist + 6.45;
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

fn extract_camera_params_b64(photo_json: &str) -> Option<String> {
    let needle = "\"CameraParams\":\"";
    let start = photo_json.find(needle)? + needle.len();
    let rest = &photo_json[start..];
    let end = rest.find('"')?;
    Some(rest[..end].replace("\\/", "/"))
}

pub fn extract_uid_from_path(path: &str) -> Option<String> {
    Path::new(path).components().find_map(|c| {
        let s = c.as_os_str().to_string_lossy();
        ((6..=20).contains(&s.len()) && s.chars().all(|ch| ch.is_ascii_digit())).then(|| s.to_string())
    })
}

fn decode_ciphertext_with_uid(ciphertext: &[u8], uid: Option<&str>) -> Result<PhotoDecryptionResult, CodecError> {
    let key = match uid {
        Some(u) if !u.is_empty() => uid_key(u),
        _ => CAMERA_KEY,
    };
    let step1_text = decrypt_jpeg_ciphertext(ciphertext, &key)?;
    let normalized_json = normalize_id_maps(&step1_text);
    let parsed_root: Value = serde_json::from_str(&normalized_json).map_err(|_| CodecError::WrongKey)?;

    let mut raw_camera_json = None;
    let mut rich_camera = None;

    if let Some(cam_b64) = extract_camera_params_b64(&step1_text) {
        if let Ok(cam_text) = decrypt_camera_cipher(&cam_b64) {
            if let Some(base_cam) = parse_camera_params_text(&cam_text, Some(cam_b64)) {
                rich_camera = Some(merge_rich_camera(base_cam, &parsed_root));
            }
            raw_camera_json = Some(cam_text);
        }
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

    Ok(PhotoDecryptionResult {
        has_params: has_any,
        not_contained: !has_any,
        matched_uid: uid.map(str::to_string),
        error: None,
        camera: rich_camera,
        photography,
        nikki,
        dressing,
        interactions,
        multi_player,
        raw_photo_json: Some(step1_text),
        raw_camera_json,
    })
}

pub fn decode_photo_file(file_path: &str, uid: Option<String>, candidate_uids: Vec<String>) -> PhotoDecryptionResult {
    let meta = match fs::metadata(file_path) {
        Ok(m) => m,
        Err(e) => return failed_decryption(format!("无法读取照片文件: {e}"), false),
    };
    if meta.len() > MAX_PHOTO_SIZE {
        return failed_decryption(
            format!(
                "文件超过 25MB 解密上限 ({:.1} MB)",
                meta.len() as f64 / (1024.0 * 1024.0)
            ),
            false,
        );
    }
    let file_bytes = match fs::read(file_path) {
        Ok(b) => b,
        Err(e) => return failed_decryption(format!("读取照片内容失败: {e}"), false),
    };

    let ciphertext = match extract_jpeg_ciphertext(&file_bytes) {
        Ok(ct) => ct,
        Err(CodecError::NoPayload) => {
            return failed_decryption("这张图片没有保存拍摄参数（可能是普通截图或已被压缩）".to_string(), true);
        }
        Err(e) => return failed_decryption(e.to_string(), false),
    };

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
    push_unique(extract_uid_from_path(file_path));
    for c in candidate_uids {
        push_unique(Some(c));
    }
    push_unique(None);

    let mut last_err = CodecError::WrongKey;
    for attempt in attempts {
        match decode_ciphertext_with_uid(&ciphertext, attempt.as_deref()) {
            Ok(res) => return res,
            Err(e) => last_err = e,
        }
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
}
