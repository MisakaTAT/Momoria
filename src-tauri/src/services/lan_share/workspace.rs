use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::http::StatusCode;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use sha1::{Digest, Sha1};
use tokio::sync::Mutex;

use super::SharedPhoto;
use crate::services::scanner::{list_album_photos, resolve_album_dir_by_id, scan_workspace};

pub(super) struct MobileWorkspace {
    pub title: String,
    pub accounts: Vec<String>,
    pub default_account: Option<usize>,
    pub albums: Vec<MobileAlbum>,
}

pub(super) struct MobileAlbum {
    pub title: String,
    pub group: &'static str,
    pub account: Option<usize>,
    directory: PathBuf,
    id: String,
    uid: Option<String>,
    cache: Mutex<Option<(Instant, Arc<AlbumFiles>)>>,
}

pub(super) struct AlbumFiles {
    pub order: Vec<String>,
    pub photos: HashMap<String, MobilePhoto>,
}

pub(super) struct MobilePhoto {
    pub photo: SharedPhoto,
    pub modified: f64,
    pub size: f64,
}

fn album_directory(root: &Path, directory: PathBuf) -> Option<PathBuf> {
    let canonical = directory.canonicalize().ok()?;
    (canonical.starts_with(root) && canonical.is_dir()).then_some(canonical)
}

impl MobileWorkspace {
    pub fn load(root_input: &str, initial_uid: Option<String>, names: HashMap<String, String>) -> Result<Self, String> {
        let selected = Path::new(root_input).canonicalize().map_err(|_| "无法访问工作区目录")?;
        let source = scan_workspace(&selected.to_string_lossy(), initial_uid)?;
        let root = Path::new(&source.root_path)
            .canonicalize()
            .map_err(|_| "无法访问工作区目录")?;
        if !root.starts_with(&selected) {
            return Err("工作区目录超出已选择的范围".into());
        }
        let title = root
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("本地相册")
            .to_owned();
        let accounts = source
            .uids
            .iter()
            .map(|uid| names.get(uid).cloned().unwrap_or_else(|| format!("UID {uid}")))
            .collect();
        let default_account = source
            .active_uid
            .as_ref()
            .and_then(|uid| source.uids.iter().position(|candidate| candidate == uid));
        let mut albums = Vec::new();
        for entry in source.albums {
            let group = match (entry.category.as_str(), entry.requires_uid) {
                ("system" | "cache", _) => "备份与维护",
                (_, true) => "账号相册",
                _ => "全局相册",
            };
            let mut add = |directory, account, uid| {
                if let Some(directory) = album_directory(&root, directory) {
                    albums.push(MobileAlbum {
                        title: entry.name.clone(),
                        group,
                        account,
                        directory,
                        id: entry.id.clone(),
                        uid,
                        cache: Mutex::new(None),
                    });
                }
            };
            if entry.requires_uid {
                for (account, uid) in source.uids.iter().enumerate() {
                    if let Some(directory) = resolve_album_dir_by_id(&root, &entry.id, Some(uid)) {
                        add(directory, Some(account), Some(uid.clone()));
                    }
                }
            } else if entry.exists {
                add(PathBuf::from(&entry.directory), None, None);
            }
        }

        Ok(Self {
            title,
            accounts,
            default_account,
            albums,
        })
    }
}

impl MobileAlbum {
    pub fn is_visible(&self, account: Option<usize>) -> bool {
        self.account.is_none() || self.account == account
    }

    pub async fn files(&self, refresh: bool) -> Result<Arc<AlbumFiles>, StatusCode> {
        let mut cache = self.cache.lock().await;
        if let Some((time, files)) = &*cache
            && (!refresh || time.elapsed() < Duration::from_secs(4))
        {
            return Ok(Arc::clone(files));
        }

        let directory = self.directory.clone();
        let album_id = self.id.clone();
        let uid = self.uid.clone();
        let files = tokio::task::spawn_blocking(move || {
            if directory.canonicalize().ok().as_ref() != Some(&directory) {
                return Err(StatusCode::NOT_FOUND);
            }
            let items = list_album_photos(&directory.to_string_lossy(), &album_id, uid)
                .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
            let mut files = AlbumFiles {
                order: Vec::new(),
                photos: HashMap::new(),
            };
            for item in items.into_iter().filter(|item| !item.is_video) {
                let Some(photo) = SharedPhoto::from_path(item.path.into()) else {
                    continue;
                };
                if !photo.path.starts_with(&directory) {
                    continue;
                }
                let id = URL_SAFE_NO_PAD.encode(Sha1::digest(photo.path.as_os_str().as_encoded_bytes()));
                files.order.push(id.clone());
                files.photos.insert(
                    id,
                    MobilePhoto {
                        photo,
                        modified: item.modified_ms,
                        size: item.size,
                    },
                );
            }
            Ok(Arc::new(files))
        })
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)??;
        *cache = Some((Instant::now(), Arc::clone(&files)));
        Ok(files)
    }
}
