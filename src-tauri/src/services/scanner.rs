use crate::dto::album::{AlbumSummary, GameRootInfo, PhotoItem, ScanWorkspaceResult};
use std::collections::BTreeSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;
use walkdir::WalkDir;

struct AlbumSpec {
    id: &'static str,
    name: &'static str,
    category: &'static str,
    rel_path: &'static str,
    requires_uid: bool,
    supports_backup: bool,
    supports_decryption: bool,
    max_depth: usize,
}

const ALBUM_SPECS: &[AlbumSpec] = &[
    AlbumSpec {
        id: "nikkiPhotosHighQuality",
        name: "暖暖相册 (高清)",
        category: "primary",
        rel_path: r"X6Game\Saved\GamePlayPhotos\$uid$\NikkiPhotos_HighQuality",
        requires_uid: true,
        supports_backup: true,
        supports_decryption: true,
        max_depth: 1,
    },
    AlbumSpec {
        id: "screenShot",
        name: "游戏截图",
        category: "primary",
        rel_path: r"X6Game\ScreenShot",
        requires_uid: false,
        supports_backup: false,
        supports_decryption: true,
        max_depth: 1,
    },
    AlbumSpec {
        id: "clockInPhoto",
        name: "世界巡游",
        category: "primary",
        rel_path: r"X6Game\Saved\GamePlayPhotos\$uid$\ClockInPhoto",
        requires_uid: true,
        supports_backup: false,
        supports_decryption: true,
        max_depth: 1,
    },
    AlbumSpec {
        id: "magazinePhotos",
        name: "旅行手账",
        category: "primary",
        rel_path: r"X6Game\Saved\GamePlayPhotos\$uid$\MagazinePhotos",
        requires_uid: true,
        supports_backup: false,
        supports_decryption: true,
        max_depth: 1,
    },
    AlbumSpec {
        id: "collageHighQuality",
        name: "趣拼海报",
        category: "primary",
        rel_path: r"X6Game\Saved\GamePlayPhotos\$uid$\Collage\HighQuality",
        requires_uid: true,
        supports_backup: false,
        supports_decryption: true,
        max_depth: 1,
    },
    AlbumSpec {
        id: "collageCollagePhoto",
        name: "趣拼海报原图",
        category: "secondary",
        rel_path: r"X6Game\Saved\GamePlayPhotos\$uid$\Collage\CollagePhoto",
        requires_uid: true,
        supports_backup: false,
        supports_decryption: true,
        max_depth: 1,
    },
    AlbumSpec {
        id: "diy",
        name: "星绘图册 (DIY)",
        category: "primary",
        rel_path: r"X6Game\Saved\DIY\$uid$",
        requires_uid: true,
        supports_backup: false,
        supports_decryption: true,
        max_depth: 1,
    },
    AlbumSpec {
        id: "cloudPhotos",
        name: "云端留影缓存",
        category: "secondary",
        rel_path: r"X6Game\Saved\GamePlayPhotos\$uid$\CloudPhotos",
        requires_uid: true,
        supports_backup: false,
        supports_decryption: true,
        max_depth: 2,
    },
    AlbumSpec {
        id: "customAvatar",
        name: "自定义头像",
        category: "secondary",
        rel_path: r"X6Game\Saved\CustomAvatar\$uid$",
        requires_uid: true,
        supports_backup: false,
        supports_decryption: true,
        max_depth: 1,
    },
    AlbumSpec {
        id: "customCard",
        name: "自定义名片",
        category: "secondary",
        rel_path: r"X6Game\Saved\CustomCard\$uid$",
        requires_uid: true,
        supports_backup: false,
        supports_decryption: true,
        max_depth: 1,
    },
    AlbumSpec {
        id: "customHomeBoardPhoto",
        name: "家园路牌封面",
        category: "secondary",
        rel_path: r"X6Game\Saved\CustomHomeBoardPhoto\$uid$",
        requires_uid: true,
        supports_backup: false,
        supports_decryption: true,
        max_depth: 1,
    },
    AlbumSpec {
        id: "homeTemplatePhoto",
        name: "家园方案封面",
        category: "secondary",
        rel_path: r"X6Game\Saved\HomeTemplate\$uid$",
        requires_uid: true,
        supports_backup: false,
        supports_decryption: true,
        max_depth: 1,
    },
    AlbumSpec {
        id: "plantDyeing",
        name: "花草拓拓拓",
        category: "secondary",
        rel_path: r"X6Game\Saved\PlantDyeing",
        requires_uid: false,
        supports_backup: false,
        supports_decryption: true,
        max_depth: 1,
    },
    AlbumSpec {
        id: "xSdkQrCode",
        name: "分享二维码",
        category: "secondary",
        rel_path: r"X6Game\Saved\XSdkQrCode",
        requires_uid: false,
        supports_backup: false,
        supports_decryption: false,
        max_depth: 1,
    },
    AlbumSpec {
        id: "nikkiPhotosLowQuality",
        name: "暖暖相册 (缩略图)",
        category: "cache",
        rel_path: r"X6Game\Saved\GamePlayPhotos\$uid$\NikkiPhotos_LowQuality",
        requires_uid: true,
        supports_backup: false,
        supports_decryption: false,
        max_depth: 1,
    },
    AlbumSpec {
        id: "backupNikkiPhotos",
        name: "已移出备份",
        category: "system",
        rel_path: r"X6Game\Saved\GamePlayPhotos\$uid$\Momoria_Backup",
        requires_uid: true,
        supports_backup: true,
        supports_decryption: true,
        max_depth: 1,
    },
    AlbumSpec {
        id: "recycleBin",
        name: "相册回收站",
        category: "system",
        rel_path: r"X6Game\Momoria_RecycleBin",
        requires_uid: false,
        supports_backup: false,
        supports_decryption: true,
        max_depth: 5,
    },
];

fn is_media_ext(ext: &str) -> (bool, bool) {
    match ext.to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" | "png" | "webp" | "bmp" | "gif" => (true, false),
        "mp4" | "mov" | "webm" => (true, true),
        _ => (false, false),
    }
}

pub fn is_numeric_uid(name: &str) -> bool {
    name.len() >= 5 && name.len() <= 20 && name.chars().all(|c| c.is_ascii_digit())
}

pub fn resolve_game_root(input: &Path) -> Option<PathBuf> {
    if !input.exists() {
        return None;
    }

    if input.join("X6Game").is_dir() {
        return Some(input.to_path_buf());
    }

    if input
        .file_name()
        .map(|n| n.to_string_lossy().eq_ignore_ascii_case("X6Game"))
        .unwrap_or(false)
        && let Some(parent) = input.parent()
    {
        return Some(parent.to_path_buf());
    }

    for sub in &["InfinityNikki", "InfinityNikkiGlobal", "InfinityNikkiEpic", "Game"] {
        let cand = input.join(sub);
        if cand.join("X6Game").is_dir() {
            return Some(cand);
        }
    }

    if let Ok(entries) = fs::read_dir(input) {
        for entry in entries.flatten() {
            let p = entry.path();
            if p.is_dir() && p.join("X6Game").is_dir() {
                return Some(p);
            }
        }
    }

    let mut cur = input.to_path_buf();
    for _ in 0..6 {
        if cur
            .file_name()
            .map(|n| n.to_string_lossy().eq_ignore_ascii_case("X6Game"))
            .unwrap_or(false)
            && let Some(parent) = cur.parent()
        {
            return Some(parent.to_path_buf());
        }
        if !cur.pop() {
            break;
        }
    }

    None
}

pub fn discover_uids(game_root: &Path) -> Vec<String> {
    let mut uids = BTreeSet::new();
    let mut probe_dirs = BTreeSet::new();
    for spec in ALBUM_SPECS {
        if !spec.requires_uid {
            continue;
        }
        let mut dir = game_root.to_path_buf();
        let mut found_placeholder = false;
        for segment in spec.rel_path.split(['\\', '/']) {
            if segment == "$uid$" {
                found_placeholder = true;
                break;
            }
            if !segment.is_empty() {
                dir.push(segment);
            }
        }
        if found_placeholder {
            probe_dirs.insert(dir);
        }
    }
    for dir in &probe_dirs {
        if let Ok(entries) = fs::read_dir(dir) {
            for entry in entries.flatten() {
                if entry.path().is_dir() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if is_numeric_uid(&name) {
                        uids.insert(name);
                    }
                }
            }
        }
    }
    uids.into_iter().collect()
}

fn detect_channel(path: &Path) -> String {
    let lower = path.to_string_lossy().to_ascii_lowercase();
    if lower.contains("steam") {
        "Steam".to_string()
    } else if lower.contains("global") {
        "国际服".to_string()
    } else if lower.contains("epic") {
        "Epic".to_string()
    } else {
        "国服 / 官方启动器".to_string()
    }
}

#[cfg(windows)]
fn query_registry_paths() -> Vec<(PathBuf, String)> {
    use winreg::RegKey;
    use winreg::enums::*;

    let mut found = Vec::new();
    let specs: &[(winreg::HKEY, &str, &str, &str)] = &[
        (
            HKEY_CURRENT_USER,
            r"Software\InfinityNikki Launcher",
            "InstallPath",
            "registry",
        ),
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\InfinityNikki Launcher",
            "InstallPath",
            "registry",
        ),
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\WOW6432Node\InfinityNikki Launcher",
            "InstallPath",
            "registry",
        ),
        (
            HKEY_CURRENT_USER,
            r"Software\InfinityNikkiGlobal Launcher",
            "InstallPath",
            "registry",
        ),
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\InfinityNikkiGlobal Launcher",
            "InstallPath",
            "registry",
        ),
        (
            HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\CurrentVersion\Uninstall\InfinityNikki",
            "InstallLocation",
            "registry",
        ),
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\InfinityNikki",
            "InstallLocation",
            "registry",
        ),
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\InfinityNikkiGlobal",
            "InstallLocation",
            "registry",
        ),
    ];

    for &(hive, subkey, val_name, src) in specs {
        let root = RegKey::predef(hive);
        if let Ok(key) = root.open_subkey_with_flags(subkey, KEY_READ | KEY_WOW64_64KEY) {
            if let Ok(val) = key.get_value::<String, _>(val_name) {
                let p = PathBuf::from(val.trim().trim_matches('"'));
                if p.exists() {
                    found.push((p, src.to_string()));
                }
            }
        }
    }

    let steam_specs = [
        (HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath"),
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"),
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\Valve\Steam", "InstallPath"),
    ];
    for &(hive, subkey, val_name) in &steam_specs {
        let root = RegKey::predef(hive);
        if let Ok(key) = root.open_subkey(subkey) {
            if let Ok(steam_path) = key.get_value::<String, _>(val_name) {
                let steam_dir = PathBuf::from(steam_path.trim());
                let vdf = steam_dir.join("steamapps").join("libraryfolders.vdf");
                let mut libs = vec![steam_dir];
                if let Ok(txt) = fs::read_to_string(&vdf) {
                    for line in txt.lines() {
                        if line.contains("\"path\"") {
                            let parts: Vec<&str> = line.split('"').collect();
                            if parts.len() >= 4 {
                                let lib_path = parts[3].replace("\\\\", "\\");
                                libs.push(PathBuf::from(lib_path));
                            }
                        }
                    }
                }
                for lib in libs {
                    for game_name in &["Infinity Nikki", "InfinityNikki"] {
                        let cand = lib.join("steamapps").join("common").join(game_name);
                        if cand.exists() {
                            found.push((cand, "steam".to_string()));
                        }
                    }
                }
                break;
            }
        }
    }

    found
}

#[cfg(not(windows))]
fn query_registry_paths() -> Vec<(PathBuf, String)> {
    Vec::new()
}

pub fn discover_game_roots() -> Vec<GameRootInfo> {
    let mut candidates: Vec<(PathBuf, String)> = query_registry_paths();

    for drive_char in b'C'..=b'Z' {
        let drive = format!("{}:\\", drive_char as char);
        if !Path::new(&drive).exists() {
            continue;
        }
        let templates = [
            r"Program Files\InfinityNikki Launcher",
            r"Program Files\InfinityNikkiGlobal Launcher",
            r"Program Files\InfinityNikki",
            r"Program Files (x86)\InfinityNikki Launcher",
            r"InfinityNikki Launcher",
            r"InfinityNikkiGlobal Launcher",
            r"InfinityNikki",
            r"Games\InfinityNikki Launcher",
            r"Games\InfinityNikki",
            r"Game\InfinityNikki",
        ];
        for tpl in &templates {
            let p = Path::new(&drive).join(tpl);
            if p.exists() {
                candidates.push((p, "common-path".to_string()));
            }
        }
    }

    let mut seen = BTreeSet::new();
    let mut results = Vec::new();

    for (raw_path, source) in candidates {
        let resolved = resolve_game_root(&raw_path);
        if let Some(root) = resolved {
            let key = root.to_string_lossy().to_ascii_lowercase();
            if seen.insert(key) {
                let uids = discover_uids(&root);
                results.push(GameRootInfo {
                    channel: detect_channel(&root),
                    path: root.to_string_lossy().to_string(),
                    source,
                    uids,
                    has_x6_game: root.join("X6Game").is_dir(),
                });
            }
        }
    }

    results
}

fn is_paired_recycled_low_quality(recycle_root: &Path, file_path: &Path) -> bool {
    let Ok(rel) = file_path.strip_prefix(recycle_root) else {
        return false;
    };
    let mut comps = rel.components();
    let (Some(Component::Normal(ts)), Some(Component::Normal(album))) = (comps.next(), comps.next()) else {
        return false;
    };
    if album != "nikkiPhotosLowQuality" {
        return false;
    }
    let mut high_path = recycle_root.join(ts).join("nikkiPhotosHighQuality");
    for comp in comps {
        if let Component::Normal(seg) = comp {
            high_path.push(seg);
        } else {
            return false;
        }
    }
    high_path.is_file()
}

fn resolve_recycled_paired_thumbnail(recycle_root: &Path, file_path: &Path) -> Option<String> {
    let rel = file_path.strip_prefix(recycle_root).ok()?;
    let mut comps = rel.components();
    let (Some(Component::Normal(ts)), Some(Component::Normal(album))) = (comps.next(), comps.next()) else {
        return None;
    };
    if album != "nikkiPhotosHighQuality" {
        return None;
    }
    let mut low_path = recycle_root.join(ts).join("nikkiPhotosLowQuality");
    for comp in comps {
        if let Component::Normal(seg) = comp {
            low_path.push(seg);
        } else {
            return None;
        }
    }
    low_path.is_file().then(|| low_path.to_string_lossy().to_string())
}

fn count_media_files(dir: &Path, max_depth: usize, skip_paired_recycled_low: bool) -> u32 {
    if !dir.is_dir() {
        return 0;
    }
    let mut count = 0u32;
    for entry in WalkDir::new(dir)
        .min_depth(1)
        .max_depth(max_depth)
        .into_iter()
        .flatten()
    {
        if entry.file_type().is_file()
            && let Some(ext) = entry.path().extension().and_then(|e| e.to_str())
        {
            let (ok, _) = is_media_ext(ext);
            if ok && !(skip_paired_recycled_low && is_paired_recycled_low_quality(dir, entry.path())) {
                count += 1;
            }
        }
    }
    count
}

fn resolve_album_dir(game_root: &Path, spec: &AlbumSpec, uid: Option<&str>) -> Option<PathBuf> {
    let raw_rel = if spec.requires_uid {
        let u = uid?;
        spec.rel_path.replace("$uid$", u)
    } else {
        spec.rel_path.to_string()
    };
    let mut path = game_root.to_path_buf();
    for segment in raw_rel.split(['\\', '/']) {
        if !segment.is_empty() {
            path.push(segment);
        }
    }
    if spec.id == "screenShot" && !path.is_dir() {
        let alt = game_root.join("X6Game").join("Saved").join("ScreenShot");
        if alt.is_dir() {
            return Some(alt);
        }
    }
    Some(path)
}

pub fn album_requires_uid(album_id: &str) -> Option<bool> {
    ALBUM_SPECS.iter().find(|s| s.id == album_id).map(|s| s.requires_uid)
}

pub fn resolve_album_dir_by_id(game_root: &Path, album_id: &str, uid: Option<&str>) -> Option<PathBuf> {
    let spec = ALBUM_SPECS.iter().find(|s| s.id == album_id)?;
    resolve_album_dir(game_root, spec, uid)
}

pub fn scan_workspace(root_input: &str, requested_uid: Option<String>) -> Result<ScanWorkspaceResult, String> {
    let raw_path = PathBuf::from(root_input);
    if !raw_path.exists() {
        return Err(format!("目录不存在: {}", root_input));
    }
    let input_path = if raw_path.is_file() {
        raw_path
            .parent()
            .map(Path::to_path_buf)
            .ok_or_else(|| format!("请选择有效的文件夹: {}", root_input))?
    } else if raw_path.is_dir() {
        raw_path
    } else {
        return Err(format!("请选择有效的文件夹: {}", root_input));
    };

    if let Some(game_root) = resolve_game_root(&input_path) {
        let uids = discover_uids(&game_root);
        let active_uid = requested_uid
            .filter(|u| !u.is_empty() && uids.contains(u))
            .or_else(|| uids.first().cloned());

        let mut albums = Vec::new();
        let mut total_photos = 0u32;

        for spec in ALBUM_SPECS {
            let dir_opt = resolve_album_dir(&game_root, spec, active_uid.as_deref());
            let (dir_str, exists, count) = match dir_opt {
                Some(d) => {
                    let ex = d.is_dir();
                    let cnt = if ex {
                        count_media_files(&d, spec.max_depth, spec.id == "recycleBin")
                    } else {
                        0
                    };
                    (d.to_string_lossy().to_string(), ex, cnt)
                }
                None => (String::new(), false, 0),
            };

            if spec.category == "primary" || spec.category == "secondary" {
                total_photos += count;
            }

            albums.push(AlbumSummary {
                id: spec.id.to_string(),
                name: spec.name.to_string(),
                category: spec.category.to_string(),
                requires_uid: spec.requires_uid,
                supports_backup: spec.supports_backup,
                supports_decryption: spec.supports_decryption,
                directory: dir_str,
                exists,
                count,
            });
        }

        Ok(ScanWorkspaceResult {
            root_path: game_root.to_string_lossy().to_string(),
            is_game_root: true,
            uids,
            active_uid,
            albums,
            total_photos,
        })
    } else {
        let count = count_media_files(&input_path, 4, false);
        let folder_name = input_path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "自定义文件夹".to_string());

        let albums = vec![AlbumSummary {
            id: "customFolder".to_string(),
            name: folder_name,
            category: "primary".to_string(),
            requires_uid: false,
            supports_backup: false,
            supports_decryption: true,
            directory: input_path.to_string_lossy().to_string(),
            exists: true,
            count,
        }];

        Ok(ScanWorkspaceResult {
            root_path: input_path.to_string_lossy().to_string(),
            is_game_root: false,
            uids: Vec::new(),
            active_uid: None,
            albums,
            total_photos: count,
        })
    }
}

fn read_image_dimensions(path: &Path) -> (u32, u32) {
    imagesize::size(path)
        .map(|dim| (dim.width as u32, dim.height as u32))
        .unwrap_or((0, 0))
}

fn resolve_paired_low_quality_dir(dir: &Path, album_id: &str) -> Option<PathBuf> {
    let parent = dir.parent()?;
    let candidate = match album_id {
        "nikkiPhotosHighQuality" => parent.join("NikkiPhotos_LowQuality"),
        "collageHighQuality" => parent.join("LowQuality"),
        _ => return None,
    };
    candidate.is_dir().then_some(candidate)
}

pub fn list_album_photos(directory: &str, album_id: &str, uid: Option<String>) -> Result<Vec<PhotoItem>, String> {
    let dir = Path::new(directory);
    if !dir.is_dir() {
        return Ok(Vec::new());
    }

    let max_depth = ALBUM_SPECS
        .iter()
        .find(|s| s.id == album_id)
        .map(|s| s.max_depth)
        .unwrap_or(4);

    let paired_low_dir = resolve_paired_low_quality_dir(dir, album_id);

    let mut items = Vec::new();
    for entry in WalkDir::new(dir)
        .min_depth(1)
        .max_depth(max_depth)
        .into_iter()
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let ext = match path.extension().and_then(|e| e.to_str()) {
            Some(e) => e.to_ascii_lowercase(),
            None => continue,
        };
        let (ok, is_video) = is_media_ext(&ext);
        if !ok {
            continue;
        }
        if album_id == "recycleBin" && is_paired_recycled_low_quality(dir, path) {
            continue;
        }
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        let path_str = path.to_string_lossy().to_string();
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();

        let (width, height) = if is_video { (0, 0) } else { read_image_dimensions(path) };
        let thumbnail_path = if is_video {
            None
        } else if album_id == "recycleBin" {
            resolve_recycled_paired_thumbnail(dir, path)
        } else if let Some(ref low_dir) = paired_low_dir {
            let low_file = low_dir.join(&name);
            low_file.is_file().then(|| low_file.to_string_lossy().to_string())
        } else {
            None
        };

        items.push(PhotoItem {
            id: path_str.clone(),
            path: path_str,
            thumbnail_path,
            name,
            album_id: album_id.to_string(),
            uid: uid.clone(),
            size: meta.len() as f64,
            modified_ms: modified_ms as f64,
            ext,
            is_video,
            width,
            height,
        });
    }

    items.sort_by(|a, b| {
        b.modified_ms
            .total_cmp(&a.modified_ms)
            .then_with(|| a.name.cmp(&b.name))
    });
    Ok(items)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_album_dir_uses_native_path_separators() {
        let root = Path::new("/tmp/fake-nikki");
        let hq = ALBUM_SPECS.iter().find(|s| s.id == "nikkiPhotosHighQuality").unwrap();
        let resolved = resolve_album_dir(root, hq, Some("100000001")).unwrap();
        assert_eq!(
            resolved,
            root.join("X6Game")
                .join("Saved")
                .join("GamePlayPhotos")
                .join("100000001")
                .join("NikkiPhotos_HighQuality")
        );
    }

    #[test]
    fn recycle_bin_folds_paired_low_quality_into_high_quality_thumbnail() {
        let root = std::env::temp_dir().join(format!(
            "momoria_recycle_scan_test_{}",
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let recycle = root.join("X6Game").join("Momoria_RecycleBin");
        let paired_hq_dir = recycle.join("1000").join("nikkiPhotosHighQuality").join("101437429");
        let paired_lq_dir = recycle.join("1000").join("nikkiPhotosLowQuality").join("101437429");
        let standalone_lq_dir = recycle.join("2000").join("nikkiPhotosLowQuality").join("101437429");
        fs::create_dir_all(&paired_hq_dir).unwrap();
        fs::create_dir_all(&paired_lq_dir).unwrap();
        fs::create_dir_all(&standalone_lq_dir).unwrap();

        let paired_hq = paired_hq_dir.join("photo_a.jpg");
        let paired_lq = paired_lq_dir.join("photo_a.jpg");
        let standalone_lq = standalone_lq_dir.join("only_low.jpg");
        fs::write(&paired_hq, b"hq-bytes").unwrap();
        fs::write(&paired_lq, b"lq-bytes").unwrap();
        fs::write(&standalone_lq, b"standalone-lq").unwrap();

        // Count collapses paired low-quality (1 paired + 1 standalone = 2, not 3)
        assert_eq!(count_media_files(&recycle, 5, true), 2);

        let items = list_album_photos(&recycle.to_string_lossy(), "recycleBin", None).unwrap();
        assert_eq!(items.len(), 2);

        let hq_item = items.iter().find(|i| i.name == "photo_a.jpg").unwrap();
        assert_eq!(hq_item.path, paired_hq.to_string_lossy());
        assert_eq!(
            hq_item.thumbnail_path.as_deref(),
            Some(paired_lq.to_string_lossy().as_ref())
        );

        let standalone_item = items.iter().find(|i| i.name == "only_low.jpg").unwrap();
        assert_eq!(standalone_item.path, standalone_lq.to_string_lossy());
        assert_eq!(standalone_item.thumbnail_path, None);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn scan_workspace_falls_back_to_parent_dir_when_given_file_path() {
        let root = std::env::temp_dir().join(format!(
            "momoria_file_drop_test_{}",
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        fs::create_dir_all(&root).unwrap();
        let photo = root.join("sample.jpg");
        fs::write(&photo, b"fake-jpg").unwrap();

        let res = scan_workspace(&photo.to_string_lossy(), None).unwrap();
        assert!(!res.is_game_root);
        assert_eq!(res.root_path, root.to_string_lossy());
        assert_eq!(res.total_photos, 1);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn scan_workspace_errors_on_missing_path() {
        let missing = std::env::temp_dir().join("momoria_definitely_missing_path_xyz");
        let err = scan_workspace(&missing.to_string_lossy(), None).unwrap_err();
        assert!(err.contains("目录不存在"));
    }

    #[test]
    fn discover_uids_scans_all_album_spec_uid_directories() {
        let root = std::env::temp_dir().join(format!(
            "momoria_uid_discover_test_{}",
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let home_board = root
            .join("X6Game")
            .join("Saved")
            .join("CustomHomeBoardPhoto")
            .join("123456789");
        let home_tpl = root.join("X6Game").join("Saved").join("HomeTemplate").join("987654321");
        fs::create_dir_all(&home_board).unwrap();
        fs::create_dir_all(&home_tpl).unwrap();

        let uids = discover_uids(&root);
        assert_eq!(uids, vec!["123456789".to_string(), "987654321".to_string()]);

        let _ = fs::remove_dir_all(&root);
    }
}
