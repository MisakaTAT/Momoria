use crate::dto::album::PhotoItem;
use crate::dto::lan::{CreateLanShareResult, LanServerInfo, LanShareItemInput, UidNicknameEntry};
use crate::services::lan::network::{detect_host_name, list_lan_interfaces};
use crate::services::scanner;
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::Serialize;
use sha1::{Digest, Sha1};
use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_SHARE_SESSIONS: usize = 200;

#[derive(Debug, Clone)]
pub struct RegisteredPhoto {
    pub photo_id: String,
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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobilePhotoDto {
    pub photo_id: String,
    pub name: String,
    pub album_id: String,
    pub uid: Option<String>,
    pub size: f64,
    pub modified_ms: f64,
    pub ext: String,
    pub is_video: bool,
    pub width: u32,
    pub height: u32,
    pub has_thumb: bool,
}

impl From<&RegisteredPhoto> for MobilePhotoDto {
    fn from(p: &RegisteredPhoto) -> Self {
        Self {
            photo_id: p.photo_id.clone(),
            name: p.name.clone(),
            album_id: p.album_id.clone(),
            uid: p.uid.clone(),
            size: p.size,
            modified_ms: p.modified_ms,
            ext: p.ext.clone(),
            is_video: p.is_video,
            width: p.width,
            height: p.height,
            has_thumb: !p.is_video,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileUidDto {
    pub uid: String,
    pub nickname: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileAlbumDto {
    pub id: String,
    pub name: String,
    pub category: String,
    pub requires_uid: bool,
    pub supports_decryption: bool,
    pub count: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileInfoResponse {
    pub host_name: String,
    pub has_workspace: bool,
    pub is_game_root: bool,
    pub uids: Vec<MobileUidDto>,
    pub active_uid: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileWorkspaceResponse {
    pub is_game_root: bool,
    pub uids: Vec<MobileUidDto>,
    pub active_uid: Option<String>,
    pub albums: Vec<MobileAlbumDto>,
    pub total_photos: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileShareResponse {
    pub share_id: String,
    pub album_id: Option<String>,
    pub uid: Option<String>,
    pub created_at_ms: f64,
    pub items: Vec<MobilePhotoDto>,
}

#[derive(Debug, Clone)]
pub struct ShareSession {
    pub share_id: String,
    pub album_id: Option<String>,
    pub uid: Option<String>,
    pub created_at_ms: f64,
    pub photo_ids: Vec<String>,
}

#[derive(Debug)]
struct LanHubInner {
    running: bool,
    port: u16,
    error: Option<String>,
    token: String,
    host_name: String,
    cache_root: Option<PathBuf>,
    workspace_root: Option<String>,
    active_uid: Option<String>,
    uid_nicknames: HashMap<String, Option<String>>,
    photos: HashMap<String, RegisteredPhoto>,
    shares: HashMap<String, ShareSession>,
    share_order: VecDeque<String>,
}

#[derive(Clone, Debug)]
pub struct LanHub {
    inner: Arc<RwLock<LanHubInner>>,
}

pub fn generate_random_token(byte_len: usize) -> String {
    let mut buf = vec![0u8; byte_len];
    if getrandom::fill(&mut buf).is_err() {
        let nanos = now_ms() as u128;
        for (idx, b) in buf.iter_mut().enumerate() {
            *b = ((nanos >> ((idx % 16) * 4)) as u8) ^ (idx as u8).wrapping_mul(37);
        }
    }
    URL_SAFE_NO_PAD.encode(&buf)
}

pub fn photo_id_for_path(path: &str) -> String {
    let mut hasher = Sha1::new();
    hasher.update(path.as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(20);
    for byte in &digest[..10] {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    hex
}

fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as f64)
        .unwrap_or(0.0)
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

impl LanHub {
    pub fn new(cache_root: Option<PathBuf>) -> Self {
        Self {
            inner: Arc::new(RwLock::new(LanHubInner {
                running: false,
                port: 0,
                error: None,
                token: generate_random_token(16),
                host_name: detect_host_name(),
                cache_root,
                workspace_root: None,
                active_uid: None,
                uid_nicknames: HashMap::new(),
                photos: HashMap::new(),
                shares: HashMap::new(),
                share_order: VecDeque::new(),
            })),
        }
    }

    pub fn mark_running(&self, port: u16) {
        let mut guard = self.inner.write().unwrap_or_else(|e| e.into_inner());
        guard.running = true;
        guard.port = port;
        guard.error = None;
    }

    pub fn mark_stopped(&self) {
        let mut guard = self.inner.write().unwrap_or_else(|e| e.into_inner());
        guard.running = false;
        guard.port = 0;
        guard.error = None;
    }

    pub fn mark_failed(&self, error: String) {
        let mut guard = self.inner.write().unwrap_or_else(|e| e.into_inner());
        guard.running = false;
        guard.port = 0;
        guard.error = Some(error);
    }

    pub fn cache_root(&self) -> Option<PathBuf> {
        self.inner.read().unwrap_or_else(|e| e.into_inner()).cache_root.clone()
    }

    pub fn verify_token(&self, candidate: &str) -> bool {
        if candidate.is_empty() {
            return false;
        }
        let guard = self.inner.read().unwrap_or_else(|e| e.into_inner());
        constant_time_eq(guard.token.as_bytes(), candidate.as_bytes())
    }

    pub fn rotate_token(&self) -> LanServerInfo {
        {
            let mut guard = self.inner.write().unwrap_or_else(|e| e.into_inner());
            guard.token = generate_random_token(16);
        }
        self.server_info()
    }

    pub fn server_info(&self) -> LanServerInfo {
        let interfaces = list_lan_interfaces();
        let default_ip = interfaces.first().map(|i| i.ip.clone());
        let guard = self.inner.read().unwrap_or_else(|e| e.into_inner());
        LanServerInfo {
            running: guard.running,
            port: guard.port,
            token: guard.token.clone(),
            host_name: guard.host_name.clone(),
            interfaces,
            default_ip,
            error: guard.error.clone(),
        }
    }

    pub fn sync_workspace(
        &self,
        root_path: Option<String>,
        active_uid: Option<String>,
        uid_nicknames: Vec<UidNicknameEntry>,
    ) {
        let mut guard = self.inner.write().unwrap_or_else(|e| e.into_inner());
        guard.workspace_root = root_path.filter(|s| !s.trim().is_empty());
        guard.active_uid = active_uid.filter(|s| !s.trim().is_empty());
        guard.uid_nicknames.clear();
        for entry in uid_nicknames {
            guard.uid_nicknames.insert(entry.uid, entry.nickname);
        }
    }

    pub fn create_share(
        &self,
        items: Vec<LanShareItemInput>,
        album_id: Option<String>,
        uid: Option<String>,
    ) -> Result<CreateLanShareResult, String> {
        if items.is_empty() {
            return Err("至少需要选择一张照片进行分享".to_string());
        }

        let mut registered_ids = Vec::with_capacity(items.len());
        let mut total_bytes = 0.0;

        {
            let mut guard = self.inner.write().unwrap_or_else(|e| e.into_inner());
            for item in items {
                if !Path::new(&item.path).is_file() {
                    continue;
                }
                let photo_id = photo_id_for_path(&item.path);
                total_bytes += item.size;
                guard.photos.insert(
                    photo_id.clone(),
                    RegisteredPhoto {
                        photo_id: photo_id.clone(),
                        path: item.path,
                        thumbnail_path: item.thumbnail_path,
                        name: item.name,
                        album_id: item.album_id,
                        uid: item.uid,
                        size: item.size,
                        modified_ms: item.modified_ms,
                        ext: item.ext,
                        is_video: item.is_video,
                        width: item.width,
                        height: item.height,
                    },
                );
                registered_ids.push(photo_id);
            }

            if registered_ids.is_empty() {
                return Err("所选照片文件不存在或无法读取".to_string());
            }

            let share_id = generate_random_token(6);
            let session = ShareSession {
                share_id: share_id.clone(),
                album_id,
                uid,
                created_at_ms: now_ms(),
                photo_ids: registered_ids.clone(),
            };
            guard.shares.insert(share_id.clone(), session);
            guard.share_order.push_back(share_id.clone());

            while guard.share_order.len() > MAX_SHARE_SESSIONS {
                if let Some(oldest) = guard.share_order.pop_front() {
                    guard.shares.remove(&oldest);
                }
            }

            drop(guard);

            let server = self.server_info();
            Ok(CreateLanShareResult {
                share_id,
                photo_count: registered_ids.len() as u32,
                total_bytes,
                server,
            })
        }
    }

    pub fn get_photo(&self, photo_id: &str) -> Option<RegisteredPhoto> {
        self.inner
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .photos
            .get(photo_id)
            .cloned()
    }

    pub fn get_share(&self, share_id: &str) -> Option<MobileShareResponse> {
        let guard = self.inner.read().unwrap_or_else(|e| e.into_inner());
        let session = guard.shares.get(share_id)?;
        let items = session
            .photo_ids
            .iter()
            .filter_map(|id| guard.photos.get(id))
            .filter(|p| Path::new(&p.path).is_file())
            .map(MobilePhotoDto::from)
            .collect();

        Some(MobileShareResponse {
            share_id: session.share_id.clone(),
            album_id: session.album_id.clone(),
            uid: session.uid.clone(),
            created_at_ms: session.created_at_ms,
            items,
        })
    }

    pub fn get_share_photos(&self, share_id: &str) -> Option<Vec<RegisteredPhoto>> {
        let guard = self.inner.read().unwrap_or_else(|e| e.into_inner());
        let session = guard.shares.get(share_id)?;
        let items: Vec<RegisteredPhoto> = session
            .photo_ids
            .iter()
            .filter_map(|id| guard.photos.get(id))
            .filter(|p| Path::new(&p.path).is_file())
            .cloned()
            .collect();
        if items.is_empty() { None } else { Some(items) }
    }

    pub fn mobile_info(&self) -> MobileInfoResponse {
        let (host_name, root_path, active_uid, nicknames) = {
            let guard = self.inner.read().unwrap_or_else(|e| e.into_inner());
            (
                guard.host_name.clone(),
                guard.workspace_root.clone(),
                guard.active_uid.clone(),
                guard.uid_nicknames.clone(),
            )
        };

        let Some(root) = root_path else {
            return MobileInfoResponse {
                host_name,
                has_workspace: false,
                is_game_root: false,
                uids: Vec::new(),
                active_uid: None,
            };
        };

        match scanner::scan_workspace(&root, active_uid.clone()) {
            Ok(ws) => MobileInfoResponse {
                host_name,
                has_workspace: true,
                is_game_root: ws.is_game_root,
                uids: ws
                    .uids
                    .into_iter()
                    .map(|uid| MobileUidDto {
                        nickname: nicknames.get(&uid).cloned().flatten(),
                        uid,
                    })
                    .collect(),
                active_uid: ws.active_uid,
            },
            Err(_) => MobileInfoResponse {
                host_name,
                has_workspace: false,
                is_game_root: false,
                uids: Vec::new(),
                active_uid: None,
            },
        }
    }

    pub fn mobile_workspace(&self, requested_uid: Option<String>) -> Result<MobileWorkspaceResponse, String> {
        let (root_path, default_uid, nicknames) = {
            let guard = self.inner.read().unwrap_or_else(|e| e.into_inner());
            (
                guard.workspace_root.clone(),
                guard.active_uid.clone(),
                guard.uid_nicknames.clone(),
            )
        };

        let root = root_path.ok_or_else(|| "桌面端尚未打开相册目录".to_string())?;
        let effective_uid = requested_uid.filter(|s| !s.trim().is_empty()).or(default_uid);
        let ws = scanner::scan_workspace(&root, effective_uid)?;

        let albums: Vec<MobileAlbumDto> = ws
            .albums
            .into_iter()
            .filter(|a| a.id != "recycleBin" && a.exists)
            .map(|a| MobileAlbumDto {
                id: a.id,
                name: a.name,
                category: a.category,
                requires_uid: a.requires_uid,
                supports_decryption: a.supports_decryption,
                count: a.count,
            })
            .collect();

        let total_photos = albums.iter().map(|a| a.count).sum();

        Ok(MobileWorkspaceResponse {
            is_game_root: ws.is_game_root,
            uids: ws
                .uids
                .into_iter()
                .map(|uid| MobileUidDto {
                    nickname: nicknames.get(&uid).cloned().flatten(),
                    uid,
                })
                .collect(),
            active_uid: ws.active_uid,
            albums,
            total_photos,
        })
    }

    pub fn mobile_album_photos(
        &self,
        album_id: &str,
        requested_uid: Option<String>,
    ) -> Result<Vec<MobilePhotoDto>, String> {
        if album_id == "recycleBin" {
            return Err("移动端不支持浏览回收站".to_string());
        }

        let (root_path, default_uid) = {
            let guard = self.inner.read().unwrap_or_else(|e| e.into_inner());
            (guard.workspace_root.clone(), guard.active_uid.clone())
        };

        let root = root_path.ok_or_else(|| "桌面端尚未打开相册目录".to_string())?;
        let effective_uid = requested_uid.filter(|s| !s.trim().is_empty()).or(default_uid);
        let ws = scanner::scan_workspace(&root, effective_uid)?;

        let album = ws
            .albums
            .into_iter()
            .find(|a| a.id == album_id && a.exists)
            .ok_or_else(|| "找不到指定的相册".to_string())?;

        let raw_items: Vec<PhotoItem> = scanner::list_album_photos(&album.directory, &album.id, ws.active_uid.clone())?;

        let mut dtos = Vec::with_capacity(raw_items.len());
        {
            let mut guard = self.inner.write().unwrap_or_else(|e| e.into_inner());
            for item in raw_items {
                let photo_id = photo_id_for_path(&item.path);
                let reg = RegisteredPhoto {
                    photo_id: photo_id.clone(),
                    path: item.path,
                    thumbnail_path: item.thumbnail_path,
                    name: item.name,
                    album_id: item.album_id,
                    uid: item.uid,
                    size: item.size,
                    modified_ms: item.modified_ms,
                    ext: item.ext,
                    is_video: item.is_video,
                    width: item.width,
                    height: item.height,
                };
                dtos.push(MobilePhotoDto::from(&reg));
                guard.photos.insert(photo_id, reg);
            }
        }

        Ok(dtos)
    }

    pub fn candidate_uids(&self) -> Vec<String> {
        let (root_path, active_uid) = {
            let guard = self.inner.read().unwrap_or_else(|e| e.into_inner());
            (guard.workspace_root.clone(), guard.active_uid.clone())
        };

        let mut uids = Vec::new();
        if let Some(u) = active_uid {
            uids.push(u);
        }
        if let Some(root) = root_path
            && let Ok(ws) = scanner::scan_workspace(&root, None)
        {
            for u in ws.uids {
                if !uids.contains(&u) {
                    uids.push(u);
                }
            }
        }
        uids
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn token_verification_and_rotation_work() {
        let hub = LanHub::new(None);
        let first = hub.server_info().token;
        assert!(hub.verify_token(&first));
        assert!(!hub.verify_token("wrong-token"));

        let second = hub.rotate_token().token;
        assert_ne!(first, second);
        assert!(!hub.verify_token(&first));
        assert!(hub.verify_token(&second));
    }

    #[test]
    fn create_share_registers_opaque_photo_ids() {
        let tmp = std::env::temp_dir().join("momoria_lan_share_unit.jpg");
        fs::write(&tmp, b"fake-jpeg-data").unwrap();
        let path_str = tmp.to_string_lossy().to_string();

        let hub = LanHub::new(None);
        let res = hub
            .create_share(
                vec![LanShareItemInput {
                    path: path_str.clone(),
                    thumbnail_path: None,
                    name: "unit.jpg".to_string(),
                    album_id: "screenShot".to_string(),
                    uid: None,
                    size: 14.0,
                    modified_ms: 1000.0,
                    ext: "jpg".to_string(),
                    is_video: false,
                    width: 1920,
                    height: 1080,
                }],
                Some("screenShot".to_string()),
                None,
            )
            .unwrap();

        let share = hub.get_share(&res.share_id).unwrap();
        assert_eq!(share.items.len(), 1);
        assert_ne!(share.items[0].photo_id, path_str);
        assert!(hub.get_photo(&share.items[0].photo_id).is_some());

        let _ = fs::remove_file(&tmp);
    }
}
