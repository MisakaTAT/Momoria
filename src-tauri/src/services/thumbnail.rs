use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::UNIX_EPOCH;

use fast_image_resize::{FilterType, ResizeAlg, ResizeOptions, Resizer};
use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageReader};
use percent_encoding::percent_decode_str;
use sha1::{Digest, Sha1};

use crate::dto::file_ops::{ClearThumbnailCacheResult, ThumbnailCacheStats};

const MAX_THUMB_EDGE: u32 = 640;
const PASSTHROUGH_MAX_EDGE: u32 = 760;
const PASSTHROUGH_MAX_BYTES: u64 = 512 * 1024;
const JPEG_QUALITY: u8 = 84;
const MAX_CONCURRENT_DECODES: usize = 4;

struct DecodeSemaphore {
    active: Mutex<usize>,
    cv: Condvar,
}

struct DecodePermit(&'static DecodeSemaphore);

impl DecodeSemaphore {
    fn global() -> &'static Self {
        static SEM: OnceLock<DecodeSemaphore> = OnceLock::new();
        SEM.get_or_init(|| DecodeSemaphore {
            active: Mutex::new(0),
            cv: Condvar::new(),
        })
    }

    fn acquire(&'static self) -> DecodePermit {
        let mut guard = self.active.lock().unwrap_or_else(|e| e.into_inner());
        while *guard >= MAX_CONCURRENT_DECODES {
            guard = self.cv.wait(guard).unwrap_or_else(|e| e.into_inner());
        }
        *guard += 1;
        DecodePermit(self)
    }
}

impl Drop for DecodePermit {
    fn drop(&mut self) {
        let mut guard = self.0.active.lock().unwrap_or_else(|e| e.into_inner());
        *guard = guard.saturating_sub(1);
        self.0.cv.notify_one();
    }
}

pub fn decode_protocol_path(uri_path: &str) -> Result<PathBuf, String> {
    let trimmed = uri_path.strip_prefix('/').unwrap_or(uri_path);
    let decoded = percent_decode_str(trimmed)
        .decode_utf8()
        .map_err(|e| format!("无效路径编码: {e}"))?;

    let normalized = strip_leading_slash_before_drive(&decoded);
    if normalized.is_empty() {
        return Err("路径为空".to_string());
    }
    Ok(PathBuf::from(normalized))
}

fn strip_leading_slash_before_drive(path: &str) -> &str {
    let bytes = path.as_bytes();
    if bytes.len() >= 3 && bytes[0] == b'/' && bytes[1].is_ascii_alphabetic() && bytes[2] == b':' {
        &path[1..]
    } else {
        path
    }
}

fn web_image_mime(ext: &str) -> Option<&'static str> {
    match ext.to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

fn is_supported_image_ext(ext: &str) -> bool {
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "jpg" | "jpeg" | "png" | "webp" | "bmp" | "gif"
    )
}

fn fit_dimensions(src_w: u32, src_h: u32, max_edge: u32) -> (u32, u32) {
    let longest = src_w.max(src_h);
    if longest == 0 || longest <= max_edge {
        return (src_w.max(1), src_h.max(1));
    }
    let scale = max_edge as f64 / longest as f64;
    let dst_w = ((src_w as f64 * scale).round() as u32).max(1);
    let dst_h = ((src_h as f64 * scale).round() as u32).max(1);
    (dst_w, dst_h)
}

fn compute_cache_path(cache_root: &Path, canonical: &Path, file_len: u64, modified_ns: u128) -> PathBuf {
    let mut hasher = Sha1::new();
    hasher.update(canonical.to_string_lossy().as_bytes());
    hasher.update(b"|");
    hasher.update(file_len.to_le_bytes());
    hasher.update(modified_ns.to_le_bytes());
    hasher.update(MAX_THUMB_EDGE.to_le_bytes());
    let digest = hasher.finalize();

    let mut hex = String::with_capacity(40);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    cache_root.join("thumbnails").join(&hex[..2]).join(format!("{hex}.jpg"))
}

fn encode_jpeg(img: &DynamicImage) -> Result<Vec<u8>, String> {
    let rgb = img.to_rgb8();
    let mut out = Vec::with_capacity(32 * 1024);
    let mut encoder = JpegEncoder::new_with_quality(&mut out, JPEG_QUALITY);
    encoder
        .encode(rgb.as_raw(), rgb.width(), rgb.height(), image::ExtendedColorType::Rgb8)
        .map_err(|e| format!("缩略图编码失败: {e}"))?;
    Ok(out)
}

fn write_cache_atomic(cache_path: &Path, bytes: &[u8]) {
    if let Some(parent) = cache_path.parent()
        && fs::create_dir_all(parent).is_err()
    {
        return;
    }
    let tmp_name = format!(
        "{}.{}.tmp",
        cache_path.file_name().and_then(|n| n.to_str()).unwrap_or("thumb"),
        std::process::id()
    );
    let tmp_path = cache_path.with_file_name(tmp_name);
    if fs::write(&tmp_path, bytes).is_ok() {
        let _ = fs::rename(&tmp_path, cache_path);
        let _ = fs::remove_file(&tmp_path);
    }
}

pub fn load_or_generate_thumbnail(
    file_path: &Path,
    cache_root: Option<&Path>,
) -> Result<(Vec<u8>, &'static str), String> {
    if !file_path.is_file() {
        return Err("图片不存在".to_string());
    }

    let ext = file_path.extension().and_then(|e| e.to_str()).unwrap_or_default();
    if !is_supported_image_ext(ext) {
        return Err("不支持的图片格式".to_string());
    }

    let meta = fs::metadata(file_path).map_err(|e| format!("读取文件信息失败: {e}"))?;
    let file_len = meta.len();
    let modified_ns = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);

    // Fast path 1: already small (e.g. game-generated NikkiPhotos_LowQuality) -> direct passthrough
    if file_len <= PASSTHROUGH_MAX_BYTES
        && let Some(mime) = web_image_mime(ext)
        && let Ok(dim) = imagesize::size(file_path)
        && dim.width.max(dim.height) <= PASSTHROUGH_MAX_EDGE as usize
    {
        let raw = fs::read(file_path).map_err(|e| format!("读取图片失败: {e}"))?;
        return Ok((raw, mime));
    }

    let canonical = fs::canonicalize(file_path).unwrap_or_else(|_| file_path.to_path_buf());
    let cache_path = cache_root.map(|root| compute_cache_path(root, &canonical, file_len, modified_ns));

    // Fast path 2: disk cache hit
    if let Some(ref cp) = cache_path
        && let Ok(cached) = fs::read(cp)
        && !cached.is_empty()
    {
        return Ok((cached, "image/jpeg"));
    }

    // Slow path: bounded concurrent decode + SIMD resize + JPEG encode
    let _permit = DecodeSemaphore::global().acquire();

    // Re-check disk cache after waiting for decode slot
    if let Some(ref cp) = cache_path
        && let Ok(cached) = fs::read(cp)
        && !cached.is_empty()
    {
        return Ok((cached, "image/jpeg"));
    }

    let decoded = ImageReader::open(file_path)
        .map_err(|e| format!("打开图片失败: {e}"))?
        .with_guessed_format()
        .map_err(|e| format!("识别图片格式失败: {e}"))?
        .decode()
        .map_err(|e| format!("解码图片失败: {e}"))?;

    let src_w = decoded.width();
    let src_h = decoded.height();
    let (dst_w, dst_h) = fit_dimensions(src_w, src_h, MAX_THUMB_EDGE);

    let thumb_img = if dst_w == src_w && dst_h == src_h {
        DynamicImage::ImageRgb8(decoded.into_rgb8())
    } else {
        let src_rgb = DynamicImage::ImageRgb8(decoded.into_rgb8());
        let mut dst_rgb = DynamicImage::new_rgb8(dst_w, dst_h);
        let mut resizer = Resizer::new();
        let options = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::Bilinear));
        resizer
            .resize(&src_rgb, &mut dst_rgb, &options)
            .map_err(|e| format!("缩放缩略图失败: {e}"))?;
        dst_rgb
    };

    let bytes = encode_jpeg(&thumb_img)?;
    if let Some(ref cp) = cache_path {
        write_cache_atomic(cp, &bytes);
    }

    Ok((bytes, "image/jpeg"))
}

pub fn thumbnail_cache_dir(cache_root: &Path) -> PathBuf {
    cache_root.join("thumbnails")
}

fn collect_cache_dir_stats(dir: &Path, file_count: &mut u32, total_bytes: &mut u64) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_dir() {
            collect_cache_dir_stats(&path, file_count, total_bytes);
        } else if file_type.is_file() {
            *file_count = file_count.saturating_add(1);
            if let Ok(meta) = entry.metadata() {
                *total_bytes = total_bytes.saturating_add(meta.len());
            }
        }
    }
}

fn remove_cache_dir_contents(dir: &Path, removed_files: &mut u32, freed_bytes: &mut u64) -> Result<(), String> {
    let entries = fs::read_dir(dir).map_err(|e| format!("读取缓存目录失败: {e}"))?;
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if file_type.is_dir() {
            remove_cache_dir_contents(&path, removed_files, freed_bytes)?;
            let _ = fs::remove_dir(&path);
        } else if file_type.is_file() {
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            if fs::remove_file(&path).is_ok() {
                *removed_files = removed_files.saturating_add(1);
                *freed_bytes = freed_bytes.saturating_add(size);
            }
        }
    }
    Ok(())
}

pub fn get_thumbnail_cache_stats(cache_root: &Path) -> ThumbnailCacheStats {
    let thumb_dir = thumbnail_cache_dir(cache_root);
    let exists = thumb_dir.is_dir();
    let mut file_count = 0u32;
    let mut total_bytes = 0u64;

    if exists {
        collect_cache_dir_stats(&thumb_dir, &mut file_count, &mut total_bytes);
    }

    ThumbnailCacheStats {
        cache_dir: thumb_dir.to_string_lossy().into_owned(),
        exists,
        file_count,
        total_bytes: total_bytes as f64,
    }
}

pub fn clear_thumbnail_cache(cache_root: &Path) -> Result<ClearThumbnailCacheResult, String> {
    let thumb_dir = thumbnail_cache_dir(cache_root);
    if !thumb_dir.is_dir() {
        return Ok(ClearThumbnailCacheResult {
            removed_files: 0,
            freed_bytes: 0.0,
        });
    }

    let mut removed_files = 0u32;
    let mut freed_bytes = 0u64;
    remove_cache_dir_contents(&thumb_dir, &mut removed_files, &mut freed_bytes)?;

    Ok(ClearThumbnailCacheResult {
        removed_files,
        freed_bytes: freed_bytes as f64,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgb};

    #[test]
    fn decode_protocol_path_handles_unix_and_windows_paths() {
        assert_eq!(
            decode_protocol_path("/%2FUsers%2Fzero%2Fphoto%201.jpg").unwrap(),
            PathBuf::from("/Users/zero/photo 1.jpg")
        );
        assert_eq!(
            decode_protocol_path("/C%3A%5CGames%5C%E6%97%A0%E9%99%90%E6%9A%96%E6%9A%96%5Cshot.png").unwrap(),
            PathBuf::from(r"C:\Games\无限暖暖\shot.png")
        );
        assert_eq!(
            decode_protocol_path("/%2FC%3A%2FGames%2Fshot.jpg").unwrap(),
            PathBuf::from("C:/Games/shot.jpg")
        );
    }

    #[test]
    fn generates_and_caches_downscaled_jpeg_and_passthroughs_small_images() {
        let root = std::env::temp_dir().join(format!(
            "momoria_thumb_test_{}",
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let cache = root.join("cache");
        fs::create_dir_all(&root).unwrap();

        let empty_stats = get_thumbnail_cache_stats(&cache);
        assert!(!empty_stats.exists);
        assert_eq!(empty_stats.file_count, 0);
        assert_eq!(empty_stats.total_bytes, 0.0);

        // Large 1600x900 PNG -> downscaled to 640x360 JPEG and cached
        let large_path = root.join("large.png");
        let large_img: ImageBuffer<Rgb<u8>, Vec<u8>> = ImageBuffer::from_pixel(1600, 900, Rgb([200, 120, 150]));
        large_img.save(&large_path).unwrap();

        let (bytes1, mime1) = load_or_generate_thumbnail(&large_path, Some(&cache)).unwrap();
        assert_eq!(mime1, "image/jpeg");
        let dim = imagesize::blob_size(&bytes1).unwrap();
        assert_eq!((dim.width, dim.height), (640, 360));

        // Second call hits cache and returns identical bytes
        let (bytes2, mime2) = load_or_generate_thumbnail(&large_path, Some(&cache)).unwrap();
        assert_eq!(mime2, "image/jpeg");
        assert_eq!(bytes1, bytes2);

        // Stats reflect cached thumbnail
        let populated_stats = get_thumbnail_cache_stats(&cache);
        assert!(populated_stats.exists);
        assert_eq!(populated_stats.file_count, 1);
        assert_eq!(populated_stats.total_bytes, bytes1.len() as f64);

        // Small 400x300 PNG -> direct zero-reencode passthrough
        let small_path = root.join("small.png");
        let small_img: ImageBuffer<Rgb<u8>, Vec<u8>> = ImageBuffer::from_pixel(400, 300, Rgb([80, 140, 210]));
        small_img.save(&small_path).unwrap();

        let (small_bytes, small_mime) = load_or_generate_thumbnail(&small_path, Some(&cache)).unwrap();
        assert_eq!(small_mime, "image/png");
        assert_eq!(small_bytes, fs::read(&small_path).unwrap());

        // Clearing cache removes cached file and resets stats to zero
        let cleared = clear_thumbnail_cache(&cache).unwrap();
        assert_eq!(cleared.removed_files, 1);
        assert_eq!(cleared.freed_bytes, bytes1.len() as f64);

        let after_clear = get_thumbnail_cache_stats(&cache);
        assert_eq!(after_clear.file_count, 0);
        assert_eq!(after_clear.total_bytes, 0.0);

        let _ = fs::remove_dir_all(&root);
    }
}
