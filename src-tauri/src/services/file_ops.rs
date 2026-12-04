use crate::dto::file_ops::BatchOpResult;
use crate::services::scanner;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

fn unique_dest_path(dest_dir: &Path, file_name: &str) -> PathBuf {
    let candidate = dest_dir.join(file_name);
    if !candidate.exists() {
        return candidate;
    }
    let stem = Path::new(file_name)
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| file_name.to_string());
    let ext = Path::new(file_name)
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();

    for i in 1..10000 {
        let next = dest_dir.join(format!("{}_{}{}", stem, i, ext));
        if !next.exists() {
            return next;
        }
    }
    candidate
}

fn move_file_safe(src: &Path, dst: &Path) -> Result<(), String> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("创建目标目录失败: {}", e))?;
    }
    match fs::rename(src, dst) {
        Ok(_) => Ok(()),
        Err(_) => {
            fs::copy(src, dst).map_err(|e| format!("复制文件失败: {}", e))?;
            fs::remove_file(src).map_err(|e| format!("移除原文件失败: {}", e))?;
            Ok(())
        }
    }
}

pub fn export_photos(paths: Vec<String>, dest_dir: &str) -> Result<BatchOpResult, String> {
    let target = Path::new(dest_dir);
    fs::create_dir_all(target).map_err(|e| format!("无法创建导出目录: {}", e))?;

    let mut succeeded = 0u32;
    let mut failed = 0u32;
    let mut errors = Vec::new();

    for src_str in paths {
        let src = Path::new(&src_str);
        let name = match src.file_name().and_then(|n| n.to_str()) {
            Some(n) => n,
            None => {
                failed += 1;
                errors.push(format!("无效文件名: {}", src_str));
                continue;
            }
        };
        let dst = unique_dest_path(target, name);
        match fs::copy(src, &dst) {
            Ok(_) => succeeded += 1,
            Err(e) => {
                failed += 1;
                errors.push(format!("{}: {}", name, e));
            }
        }
    }

    Ok(BatchOpResult {
        succeeded,
        failed,
        target_dir: Some(target.to_string_lossy().to_string()),
        errors,
    })
}

pub fn backup_nikki_photos(game_root: &str, uid: &str, paths: Vec<String>) -> Result<BatchOpResult, String> {
    let dest = Path::new(game_root)
        .join("X6Game")
        .join("Saved")
        .join("GamePlayPhotos")
        .join(uid)
        .join("Momoria_Backup");
    fs::create_dir_all(&dest).map_err(|e| format!("无法创建备份目录: {}", e))?;

    let mut succeeded = 0;
    let mut failed = 0;
    let mut errors = Vec::new();

    for src_str in paths {
        let src = Path::new(&src_str);
        let name = match src.file_name().and_then(|n| n.to_str()) {
            Some(n) => n,
            None => {
                failed += 1;
                continue;
            }
        };
        let dst = unique_dest_path(&dest, name);
        match move_file_safe(src, &dst) {
            Ok(_) => succeeded += 1,
            Err(e) => {
                failed += 1;
                errors.push(format!("{}: {}", name, e));
            }
        }
    }

    Ok(BatchOpResult {
        succeeded,
        failed,
        target_dir: Some(dest.to_string_lossy().to_string()),
        errors,
    })
}

pub fn restore_nikki_photos(game_root: &str, uid: &str, paths: Vec<String>) -> Result<BatchOpResult, String> {
    let dest = Path::new(game_root)
        .join("X6Game")
        .join("Saved")
        .join("GamePlayPhotos")
        .join(uid)
        .join("NikkiPhotos_HighQuality");
    fs::create_dir_all(&dest).map_err(|e| format!("无法创建相册目录: {}", e))?;

    let mut succeeded = 0;
    let mut failed = 0;
    let mut errors = Vec::new();

    for src_str in paths {
        let src = Path::new(&src_str);
        let name = match src.file_name().and_then(|n| n.to_str()) {
            Some(n) => n,
            None => {
                failed += 1;
                continue;
            }
        };
        let dst = unique_dest_path(&dest, name);
        match move_file_safe(src, &dst) {
            Ok(_) => succeeded += 1,
            Err(e) => {
                failed += 1;
                errors.push(format!("{}: {}", name, e));
            }
        }
    }

    Ok(BatchOpResult {
        succeeded,
        failed,
        target_dir: Some(dest.to_string_lossy().to_string()),
        errors,
    })
}

pub fn recycle_photos(
    game_root: &str,
    album_id: &str,
    uid: Option<String>,
    paths: Vec<String>,
    chain_delete_low_quality: bool,
) -> Result<BatchOpResult, String> {
    if album_id == "recycleBin" {
        return Err("照片已在回收站中".to_string());
    }

    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    let mut dest = Path::new(game_root)
        .join("X6Game")
        .join("Momoria_RecycleBin")
        .join(ts.to_string())
        .join(album_id);
    if let Some(ref u) = uid
        && !u.is_empty()
    {
        dest = dest.join(u);
    }
    fs::create_dir_all(&dest).map_err(|e| format!("无法创建回收站目录: {}", e))?;

    let mut succeeded = 0;
    let mut failed = 0;
    let mut errors = Vec::new();

    for src_str in paths {
        let src = Path::new(&src_str);
        let name = match src.file_name().and_then(|n| n.to_str()) {
            Some(n) => n,
            None => {
                failed += 1;
                continue;
            }
        };
        let dst = unique_dest_path(&dest, name);
        match move_file_safe(src, &dst) {
            Ok(_) => {
                succeeded += 1;
                if chain_delete_low_quality
                    && album_id == "nikkiPhotosHighQuality"
                    && let Some(ref u) = uid
                {
                    let low_src = Path::new(game_root)
                        .join("X6Game")
                        .join("Saved")
                        .join("GamePlayPhotos")
                        .join(u)
                        .join("NikkiPhotos_LowQuality")
                        .join(name);
                    if low_src.is_file() {
                        let low_dst = Path::new(game_root)
                            .join("X6Game")
                            .join("Momoria_RecycleBin")
                            .join(ts.to_string())
                            .join("nikkiPhotosLowQuality")
                            .join(u)
                            .join(name);
                        let _ = move_file_safe(&low_src, &low_dst);
                    }
                }
            }
            Err(e) => {
                failed += 1;
                errors.push(format!("{}: {}", name, e));
            }
        }
    }

    Ok(BatchOpResult {
        succeeded,
        failed,
        target_dir: Some(dest.to_string_lossy().to_string()),
        errors,
    })
}

fn prune_empty_dirs(start_dir: Option<&Path>, stop_at: &Path) {
    let Some(mut cur) = start_dir.map(Path::to_path_buf) else {
        return;
    };
    while cur != stop_at && cur.starts_with(stop_at) {
        if fs::remove_dir(&cur).is_err() {
            break;
        }
        if !cur.pop() {
            break;
        }
    }
}

struct RecycledMeta {
    ts: String,
    album_id: String,
    uid: Option<String>,
    rel_sub: Vec<String>,
    file_name: String,
}

fn parse_recycled_path(recycle_root: &Path, src: &Path) -> Result<RecycledMeta, String> {
    let rel = src
        .strip_prefix(recycle_root)
        .map_err(|_| "文件不在相册回收站目录内".to_string())?;

    let mut parts = Vec::new();
    for comp in rel.components() {
        match comp {
            Component::Normal(s) => parts.push(s.to_string_lossy().to_string()),
            _ => return Err("无效的回收站文件路径".to_string()),
        }
    }

    if parts.len() < 3 {
        return Err("无法识别原相册路径".to_string());
    }

    let ts = parts[0].clone();
    let album_id = parts[1].clone();
    let requires_uid = scanner::album_requires_uid(&album_id).ok_or_else(|| format!("未知的原相册类型: {album_id}"))?;

    let (uid, file_slice) = if requires_uid {
        if parts.len() < 4 {
            return Err("缺少原账号 UID 信息".to_string());
        }
        (Some(parts[2].clone()), &parts[3..])
    } else {
        (None, &parts[2..])
    };

    let file_name = file_slice.last().cloned().ok_or_else(|| "无效文件名".to_string())?;
    let rel_sub = file_slice[..file_slice.len() - 1].to_vec();

    Ok(RecycledMeta {
        ts,
        album_id,
        uid,
        rel_sub,
        file_name,
    })
}

pub fn restore_recycled_photos(game_root: &str, paths: Vec<String>) -> Result<BatchOpResult, String> {
    let root = Path::new(game_root);
    let recycle_root = root.join("X6Game").join("Momoria_RecycleBin");
    if !recycle_root.is_dir() {
        return Err("回收站目录不存在".to_string());
    }

    let mut succeeded = 0u32;
    let mut failed = 0u32;
    let mut errors = Vec::new();

    for src_str in paths {
        let src = Path::new(&src_str);
        if !src.is_file() {
            failed += 1;
            errors.push(format!("文件不存在: {src_str}"));
            continue;
        }

        let meta = match parse_recycled_path(&recycle_root, src) {
            Ok(m) => m,
            Err(e) => {
                failed += 1;
                errors.push(format!("{src_str}: {e}"));
                continue;
            }
        };

        let Some(mut target_dir) = scanner::resolve_album_dir_by_id(root, &meta.album_id, meta.uid.as_deref()) else {
            failed += 1;
            errors.push(format!("{}: 无法解析原相册目录", meta.file_name));
            continue;
        };
        for seg in &meta.rel_sub {
            target_dir.push(seg);
        }

        if let Err(e) = fs::create_dir_all(&target_dir) {
            failed += 1;
            errors.push(format!("{}: 创建原相册目录失败: {e}", meta.file_name));
            continue;
        }

        let dst = unique_dest_path(&target_dir, &meta.file_name);
        match move_file_safe(src, &dst) {
            Ok(_) => {
                succeeded += 1;
                prune_empty_dirs(src.parent(), &recycle_root);

                if meta.album_id == "nikkiPhotosHighQuality"
                    && let Some(ref u) = meta.uid
                {
                    let low_src = recycle_root
                        .join(&meta.ts)
                        .join("nikkiPhotosLowQuality")
                        .join(u)
                        .join(&meta.file_name);
                    if low_src.is_file()
                        && let Some(low_dir) = scanner::resolve_album_dir_by_id(root, "nikkiPhotosLowQuality", Some(u))
                        && fs::create_dir_all(&low_dir).is_ok()
                    {
                        let low_dst = unique_dest_path(&low_dir, &meta.file_name);
                        if move_file_safe(&low_src, &low_dst).is_ok() {
                            prune_empty_dirs(low_src.parent(), &recycle_root);
                        }
                    }
                }
            }
            Err(e) => {
                failed += 1;
                errors.push(format!("{}: {e}", meta.file_name));
            }
        }
    }

    Ok(BatchOpResult {
        succeeded,
        failed,
        target_dir: None,
        errors,
    })
}

pub fn delete_recycled_photos(game_root: &str, paths: Vec<String>) -> Result<BatchOpResult, String> {
    let recycle_root = Path::new(game_root).join("X6Game").join("Momoria_RecycleBin");
    if !recycle_root.is_dir() {
        return Err("回收站目录不存在".to_string());
    }
    let canon_root = fs::canonicalize(&recycle_root).map_err(|e| format!("无法访问回收站目录: {e}"))?;

    let mut succeeded = 0u32;
    let mut failed = 0u32;
    let mut errors = Vec::new();

    for src_str in paths {
        let src = Path::new(&src_str);
        if !src.is_file() {
            failed += 1;
            errors.push(format!("文件不存在: {src_str}"));
            continue;
        }

        let canon_src = match fs::canonicalize(src) {
            Ok(p) => p,
            Err(e) => {
                failed += 1;
                errors.push(format!("{src_str}: {e}"));
                continue;
            }
        };
        if !canon_src.starts_with(&canon_root) {
            failed += 1;
            errors.push(format!("拒绝删除回收站之外的文件: {src_str}"));
            continue;
        }

        let meta_opt = parse_recycled_path(&recycle_root, src).ok();
        match fs::remove_file(src) {
            Ok(_) => {
                succeeded += 1;
                prune_empty_dirs(src.parent(), &recycle_root);

                if let Some(meta) = meta_opt
                    && meta.album_id == "nikkiPhotosHighQuality"
                    && let Some(ref u) = meta.uid
                {
                    let low_src = recycle_root
                        .join(&meta.ts)
                        .join("nikkiPhotosLowQuality")
                        .join(u)
                        .join(&meta.file_name);
                    if low_src.is_file() && fs::remove_file(&low_src).is_ok() {
                        prune_empty_dirs(low_src.parent(), &recycle_root);
                    }
                }
            }
            Err(e) => {
                failed += 1;
                errors.push(format!("{src_str}: {e}"));
            }
        }
    }

    Ok(BatchOpResult {
        succeeded,
        failed,
        target_dir: Some(recycle_root.to_string_lossy().to_string()),
        errors,
    })
}

pub fn reveal_in_explorer(path: &str) -> Result<(), String> {
    let target = Path::new(path);
    if !target.exists() {
        return Err(format!("路径不存在: {}", path));
    }

    if target.is_dir() {
        tauri_plugin_opener::open_path(target, None::<&str>).map_err(|e| format!("打开目录失败: {e}"))
    } else {
        tauri_plugin_opener::reveal_item_in_dir(target).map_err(|e| format!("在文件管理器中定位失败: {e}"))
    }
}

fn is_supported_wallpaper_ext(ext: &str) -> bool {
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "jpg" | "jpeg" | "png" | "bmp" | "webp" | "gif" | "heic" | "tiff" | "tif"
    )
}

pub fn set_desktop_wallpaper(path: &str) -> Result<(), String> {
    let target = Path::new(path);
    if !target.is_file() {
        return Err("照片文件不存在".to_string());
    }

    let ext = target.extension().and_then(|e| e.to_str()).unwrap_or_default();
    if !is_supported_wallpaper_ext(ext) {
        return Err("暂不支持将该文件格式设为电脑壁纸".to_string());
    }

    let canonical = fs::canonicalize(target).map_err(|e| format!("无法读取照片路径: {e}"))?;

    #[cfg(target_os = "macos")]
    {
        let script = r#"on run argv
            set imgPath to POSIX file (item 1 of argv)
            tell application "System Events"
                tell every desktop
                    set picture to imgPath
                end tell
            end tell
        end run"#;
        let output = std::process::Command::new("osascript")
            .args(["-e", script, "--"])
            .arg(&canonical)
            .output()
            .map_err(|e| format!("无法调用系统壁纸服务: {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if stderr.is_empty() {
                "设置电脑壁纸失败".to_string()
            } else {
                format!("设置电脑壁纸失败: {stderr}")
            });
        }
        Ok(())
    }

    #[cfg(target_os = "windows")]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            SPI_SETDESKWALLPAPER, SPIF_SENDCHANGE, SPIF_UPDATEINIFILE, SystemParametersInfoW,
        };

        let display = canonical.to_string_lossy();
        let clean = display.strip_prefix(r"\\?\").unwrap_or(&display);
        let wide: Vec<u16> = OsStr::new(clean).encode_wide().chain(std::iter::once(0)).collect();
        let ok = unsafe {
            SystemParametersInfoW(
                SPI_SETDESKWALLPAPER,
                0,
                wide.as_ptr().cast_mut().cast(),
                SPIF_UPDATEINIFILE | SPIF_SENDCHANGE,
            )
        };
        if ok == 0 {
            return Err("设置电脑壁纸失败".to_string());
        }
        Ok(())
    }

    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        let uri = format!("file://{}", canonical.to_string_lossy());
        let light = std::process::Command::new("gsettings")
            .args(["set", "org.gnome.desktop.background", "picture-uri", &uri])
            .status();
        let dark = std::process::Command::new("gsettings")
            .args(["set", "org.gnome.desktop.background", "picture-uri-dark", &uri])
            .status();
        match (light, dark) {
            (Ok(s), _) if s.success() => Ok(()),
            (_, Ok(s)) if s.success() => Ok(()),
            _ => Err("当前桌面环境暂不支持自动设置壁纸".to_string()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_temp_root(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "nikki_recycle_test_{}_{}",
            tag,
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn recycle_and_restore_roundtrip_with_paired_low_quality() {
        let root = make_temp_root("restore");
        let uid = "100000001";
        let hq_dir = scanner::resolve_album_dir_by_id(&root, "nikkiPhotosHighQuality", Some(uid)).unwrap();
        let lq_dir = scanner::resolve_album_dir_by_id(&root, "nikkiPhotosLowQuality", Some(uid)).unwrap();
        let ss_dir = scanner::resolve_album_dir_by_id(&root, "screenShot", None).unwrap();
        fs::create_dir_all(&hq_dir).unwrap();
        fs::create_dir_all(&lq_dir).unwrap();
        fs::create_dir_all(&ss_dir).unwrap();

        let hq_file = hq_dir.join("photo_01.jpg");
        let lq_file = lq_dir.join("photo_01.jpg");
        let ss_file = ss_dir.join("shot_01.png");
        fs::write(&hq_file, b"hq-bytes").unwrap();
        fs::write(&lq_file, b"lq-bytes").unwrap();
        fs::write(&ss_file, b"ss-bytes").unwrap();

        let rec_hq = recycle_photos(
            root.to_str().unwrap(),
            "nikkiPhotosHighQuality",
            Some(uid.to_string()),
            vec![hq_file.to_string_lossy().to_string()],
            true,
        )
        .unwrap();
        assert_eq!(rec_hq.succeeded, 1);
        assert!(!hq_file.exists());
        assert!(!lq_file.exists());

        let rec_ss = recycle_photos(
            root.to_str().unwrap(),
            "screenShot",
            None,
            vec![ss_file.to_string_lossy().to_string()],
            false,
        )
        .unwrap();
        assert_eq!(rec_ss.succeeded, 1);
        assert!(!ss_file.exists());

        let recycled_hq = PathBuf::from(rec_hq.target_dir.unwrap()).join("photo_01.jpg");
        let recycled_ss = PathBuf::from(rec_ss.target_dir.unwrap()).join("shot_01.png");
        assert!(recycled_hq.is_file());
        assert!(recycled_ss.is_file());

        let restored = restore_recycled_photos(
            root.to_str().unwrap(),
            vec![
                recycled_hq.to_string_lossy().to_string(),
                recycled_ss.to_string_lossy().to_string(),
            ],
        )
        .unwrap();
        assert_eq!(restored.succeeded, 2);
        assert_eq!(restored.failed, 0);
        assert!(hq_file.is_file());
        assert!(lq_file.is_file());
        assert!(ss_file.is_file());
        assert!(!recycled_hq.exists());
        assert!(!recycled_ss.exists());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn delete_recycled_removes_files_and_rejects_outside_paths() {
        let root = make_temp_root("delete");
        let uid = "100000001";
        let hq_dir = scanner::resolve_album_dir_by_id(&root, "nikkiPhotosHighQuality", Some(uid)).unwrap();
        let lq_dir = scanner::resolve_album_dir_by_id(&root, "nikkiPhotosLowQuality", Some(uid)).unwrap();
        fs::create_dir_all(&hq_dir).unwrap();
        fs::create_dir_all(&lq_dir).unwrap();

        let hq_file = hq_dir.join("del_01.jpg");
        let lq_file = lq_dir.join("del_01.jpg");
        let outside_file = hq_dir.join("keep_me.jpg");
        fs::write(&hq_file, b"hq").unwrap();
        fs::write(&lq_file, b"lq").unwrap();
        fs::write(&outside_file, b"keep").unwrap();

        let rec = recycle_photos(
            root.to_str().unwrap(),
            "nikkiPhotosHighQuality",
            Some(uid.to_string()),
            vec![hq_file.to_string_lossy().to_string()],
            true,
        )
        .unwrap();
        let recycled_hq = PathBuf::from(rec.target_dir.unwrap()).join("del_01.jpg");

        let res = delete_recycled_photos(
            root.to_str().unwrap(),
            vec![
                recycled_hq.to_string_lossy().to_string(),
                outside_file.to_string_lossy().to_string(),
            ],
        )
        .unwrap();
        assert_eq!(res.succeeded, 1);
        assert_eq!(res.failed, 1);
        assert!(!recycled_hq.exists());
        assert!(outside_file.is_file());

        // Guard against nested recycleBin
        assert!(recycle_photos(root.to_str().unwrap(), "recycleBin", None, vec![], false).is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn set_desktop_wallpaper_rejects_missing_and_video_files() {
        let root = make_temp_root("wallpaper");
        let missing = root.join("nope.jpg");
        assert!(set_desktop_wallpaper(missing.to_str().unwrap()).is_err());

        let video = root.join("clip.mp4");
        fs::write(&video, b"fake-mp4").unwrap();
        assert!(set_desktop_wallpaper(video.to_str().unwrap()).is_err());

        let _ = fs::remove_dir_all(&root);
    }
}
