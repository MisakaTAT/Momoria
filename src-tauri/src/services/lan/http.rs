use crate::services::codec::photo::decode_photo_file;
use crate::services::lan::state::LanHub;
use crate::services::metadata;
use crate::services::thumbnail::load_or_generate_thumbnail;
use axum::Router;
use axum::body::Body;
use axum::extract::{Path, Query, Request, State};
use axum::http::header::{self, HeaderValue};
use axum::http::{StatusCode, Uri};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Json, Response};
use axum::routing::get;
use percent_encoding::{NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use serde::Deserialize;
use serde_json::json;
use std::collections::HashSet;
use std::fs;
use std::io::{Cursor, Write};
use std::path::Path as FsPath;
use tauri::AppHandle;
use tower::ServiceExt;
use tower_http::services::ServeFile;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

const MAX_ARCHIVE_BYTES: u64 = 512 * 1024 * 1024;
#[cfg(debug_assertions)]
const DEV_VITE_ADDR: &str = "127.0.0.1:1420";

#[derive(Clone)]
pub struct HttpAppState {
    pub hub: LanHub,
    pub app_handle: Option<AppHandle>,
}

#[derive(Debug, Deserialize)]
struct UidQuery {
    uid: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawQuery {
    download: Option<String>,
}

fn extract_query_param(query: &str, key: &str) -> Option<String> {
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=')
            && k == key
        {
            return percent_decode_str(v).decode_utf8().ok().map(|s| s.into_owned());
        }
    }
    None
}

fn extract_request_token(req: &Request) -> Option<String> {
    if let Some(auth) = req.headers().get(header::AUTHORIZATION).and_then(|v| v.to_str().ok())
        && let Some(bearer) = auth.strip_prefix("Bearer ")
    {
        let trimmed = bearer.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }
    req.uri().query().and_then(|q| extract_query_param(q, "t"))
}

async fn require_token(State(state): State<HttpAppState>, req: Request, next: Next) -> Response {
    match extract_request_token(&req) {
        Some(token) if state.hub.verify_token(&token) => next.run(req).await,
        _ => (
            StatusCode::UNAUTHORIZED,
            Json(json!({ "error": "invalid_token", "message": "访问令牌无效或已过期，请在电脑端重新扫码" })),
        )
            .into_response(),
    }
}

async fn api_metadata() -> Response {
    Json(metadata::snapshot()).into_response()
}

async fn api_info(State(state): State<HttpAppState>) -> Response {
    let hub = state.hub.clone();
    match tokio::task::spawn_blocking(move || hub.mobile_info()).await {
        Ok(info) => Json(info).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": format!("内部错误: {err}") })),
        )
            .into_response(),
    }
}

async fn api_workspace(State(state): State<HttpAppState>, Query(query): Query<UidQuery>) -> Response {
    let hub = state.hub.clone();
    let uid = query.uid;
    match tokio::task::spawn_blocking(move || hub.mobile_workspace(uid)).await {
        Ok(Ok(ws)) => Json(ws).into_response(),
        Ok(Err(err)) => (StatusCode::NOT_FOUND, Json(json!({ "error": err }))).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": format!("内部错误: {err}") })),
        )
            .into_response(),
    }
}

async fn api_album_photos(
    State(state): State<HttpAppState>,
    Path(album_id): Path<String>,
    Query(query): Query<UidQuery>,
) -> Response {
    let hub = state.hub.clone();
    let uid = query.uid;
    match tokio::task::spawn_blocking(move || hub.mobile_album_photos(&album_id, uid)).await {
        Ok(Ok(photos)) => Json(photos).into_response(),
        Ok(Err(err)) => (StatusCode::NOT_FOUND, Json(json!({ "error": err }))).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": format!("内部错误: {err}") })),
        )
            .into_response(),
    }
}

async fn api_share_detail(State(state): State<HttpAppState>, Path(share_id): Path<String>) -> Response {
    match state.hub.get_share(&share_id) {
        Some(share) => Json(share).into_response(),
        None => (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "share_not_found", "message": "分享记录已失效或不存在" })),
        )
            .into_response(),
    }
}

async fn api_photo_meta(State(state): State<HttpAppState>, Path(photo_id): Path<String>) -> Response {
    let Some(photo) = state.hub.get_photo(&photo_id) else {
        return (
            StatusCode::NOT_FOUND,
            Json(json!({ "error": "photo_not_found", "message": "照片不存在" })),
        )
            .into_response();
    };

    if photo.is_video {
        return Json(json!({
            "hasParams": false,
            "notContained": true,
            "matchedUid": null,
            "error": "视频文件不包含拍摄参数",
            "camera": null,
            "photography": null,
            "nikki": null,
            "dressing": null,
            "interactions": null,
            "multiPlayer": null,
            "rawPhotoJson": null,
            "rawCameraJson": null
        }))
        .into_response();
    }

    let hub = state.hub.clone();
    match tokio::task::spawn_blocking(move || {
        let candidates = hub.candidate_uids();
        decode_photo_file(&photo.path, photo.uid, candidates)
    })
    .await
    {
        Ok(res) => Json(res).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": format!("解析参数失败: {err}") })),
        )
            .into_response(),
    }
}

async fn api_photo_thumb(State(state): State<HttpAppState>, Path(photo_id): Path<String>) -> Response {
    let Some(photo) = state.hub.get_photo(&photo_id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if photo.is_video {
        return StatusCode::NOT_FOUND.into_response();
    }

    let source_path = photo.thumbnail_path.unwrap_or(photo.path);
    let cache_root = state.hub.cache_root();

    match tokio::task::spawn_blocking(move || {
        load_or_generate_thumbnail(FsPath::new(&source_path), cache_root.as_deref())
    })
    .await
    {
        Ok(Ok((bytes, mime))) => Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime)
            .header(header::CACHE_CONTROL, "private, max-age=3600")
            .body(Body::from(bytes))
            .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response()),
        _ => StatusCode::NOT_FOUND.into_response(),
    }
}

fn mime_for_ext(ext: &str) -> &'static str {
    match ext.to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mkv" => "video/x-matroska",
        _ => "application/octet-stream",
    }
}

fn build_content_disposition(filename: &str) -> String {
    let ascii_fallback: String = filename
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let safe_ascii = if ascii_fallback.is_empty() {
        "photo".to_string()
    } else {
        ascii_fallback
    };
    let encoded = utf8_percent_encode(filename, NON_ALPHANUMERIC).to_string();
    format!("attachment; filename=\"{safe_ascii}\"; filename*=UTF-8''{encoded}")
}

async fn api_photo_raw(
    State(state): State<HttpAppState>,
    Path(photo_id): Path<String>,
    Query(query): Query<RawQuery>,
    req: Request,
) -> Response {
    let Some(photo) = state.hub.get_photo(&photo_id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if !FsPath::new(&photo.path).is_file() {
        return StatusCode::NOT_FOUND.into_response();
    }

    let serve = ServeFile::new(&photo.path);
    match serve.oneshot(req).await {
        Ok(res) => {
            let mut response = res.into_response();
            let mime = mime_for_ext(&photo.ext);
            if let Ok(val) = HeaderValue::from_str(mime) {
                response.headers_mut().insert(header::CONTENT_TYPE, val);
            }
            response
                .headers_mut()
                .insert(header::CACHE_CONTROL, HeaderValue::from_static("private, max-age=3600"));
            if query.download.as_deref() == Some("1")
                && let Ok(disp) = HeaderValue::from_str(&build_content_disposition(&photo.name))
            {
                response.headers_mut().insert(header::CONTENT_DISPOSITION, disp);
            }
            response
        }
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

fn unique_zip_entry_name(name: &str, used: &mut HashSet<String>) -> String {
    let safe_name = name.replace(['/', '\\'], "_");
    if used.insert(safe_name.to_ascii_lowercase()) {
        return safe_name;
    }
    let path = FsPath::new(&safe_name);
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("photo");
    let ext = path.extension().and_then(|s| s.to_str());
    for idx in 2..10_000 {
        let candidate = match ext {
            Some(e) if !e.is_empty() => format!("{stem} ({idx}).{e}"),
            _ => format!("{stem} ({idx})"),
        };
        if used.insert(candidate.to_ascii_lowercase()) {
            return candidate;
        }
    }
    format!("{safe_name}_{}", used.len())
}

async fn api_share_archive(State(state): State<HttpAppState>, Path(share_id): Path<String>) -> Response {
    let Some(photos) = state.hub.get_share_photos(&share_id) else {
        return StatusCode::NOT_FOUND.into_response();
    };

    let estimated_bytes: u64 = photos.iter().map(|p| p.size.max(0.0) as u64).sum();
    if estimated_bytes > MAX_ARCHIVE_BYTES {
        return (
            StatusCode::PAYLOAD_TOO_LARGE,
            Json(json!({ "error": "批量打包总大小超过 512MB 限制，请分批下载或逐张保存" })),
        )
            .into_response();
    }

    let zip_result = tokio::task::spawn_blocking(move || -> Result<Vec<u8>, String> {
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut writer = ZipWriter::new(&mut buffer);
            let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
            let mut used_names = HashSet::new();
            for photo in photos {
                let bytes = match fs::read(&photo.path) {
                    Ok(b) => b,
                    Err(_) => continue,
                };
                let entry_name = unique_zip_entry_name(&photo.name, &mut used_names);
                writer
                    .start_file(entry_name, options)
                    .map_err(|e| format!("写入压缩包失败: {e}"))?;
                writer
                    .write_all(&bytes)
                    .map_err(|e| format!("写入压缩包内容失败: {e}"))?;
            }
            writer.finish().map_err(|e| format!("封装压缩包失败: {e}"))?;
        }
        Ok(buffer.into_inner())
    })
    .await;

    match zip_result {
        Ok(Ok(bytes)) => {
            let filename = format!("Momoria-{share_id}.zip");
            let mut builder = Response::builder()
                .status(StatusCode::OK)
                .header(header::CONTENT_TYPE, "application/zip")
                .header(header::CACHE_CONTROL, "no-store");
            if let Ok(disp) = HeaderValue::from_str(&build_content_disposition(&filename)) {
                builder = builder.header(header::CONTENT_DISPOSITION, disp);
            }
            builder
                .body(Body::from(bytes))
                .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
        }
        Ok(Err(err)) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "error": err }))).into_response(),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "error": format!("打包失败: {err}") })),
        )
            .into_response(),
    }
}

fn is_mobile_html_route(path: &str) -> bool {
    matches!(path, "" | "/" | "/mobile" | "/mobile/" | "/mobile.html" | "/index.html")
        || (!path.contains('.')
            && !path.starts_with("/@")
            && !path.starts_with("/src/")
            && !path.starts_with("/node_modules/"))
}

fn serve_from_asset_resolver(app_handle: &AppHandle, path: &str) -> Option<Response> {
    let resolver = app_handle.asset_resolver();
    let asset_key = if is_mobile_html_route(path) {
        "mobile.html"
    } else {
        path.trim_start_matches('/')
    };

    let asset = resolver.get(asset_key.to_string())?;
    let cache = if asset_key.starts_with("assets/") {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, asset.mime_type)
        .header(header::CACHE_CONTROL, cache)
        .body(Body::from(asset.bytes))
        .ok()
}

#[cfg(debug_assertions)]
fn decode_chunked_body(raw: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut pos = 0;
    while pos < raw.len() {
        let crlf_rel = raw[pos..].windows(2).position(|w| w == b"\r\n")?;
        let size_line = std::str::from_utf8(&raw[pos..pos + crlf_rel]).ok()?;
        let size_hex = size_line.split(';').next()?.trim();
        let chunk_size = usize::from_str_radix(size_hex, 16).ok()?;
        pos += crlf_rel + 2;
        if chunk_size == 0 {
            break;
        }
        if pos + chunk_size > raw.len() {
            return None;
        }
        out.extend_from_slice(&raw[pos..pos + chunk_size]);
        pos += chunk_size;
        if pos + 2 <= raw.len() && &raw[pos..pos + 2] == b"\r\n" {
            pos += 2;
        }
    }
    Some(out)
}

#[cfg(debug_assertions)]
async fn proxy_to_vite(uri: &Uri) -> Option<Response> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    let path = uri.path();
    let target_path = if is_mobile_html_route(path) {
        "/mobile.html"
    } else {
        path
    };
    let target_uri = match uri.query() {
        Some(q) if !q.is_empty() => format!("{target_path}?{q}"),
        _ => target_path.to_string(),
    };

    let mut stream = TcpStream::connect(DEV_VITE_ADDR).await.ok()?;
    let request = format!(
        "GET {target_uri} HTTP/1.1\r\nHost: {DEV_VITE_ADDR}\r\nAccept-Encoding: identity\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).await.ok()?;

    let mut buf = Vec::new();
    stream.read_to_end(&mut buf).await.ok()?;

    let split = buf.windows(4).position(|w| w == b"\r\n\r\n")?;
    let head = std::str::from_utf8(&buf[..split]).ok()?;
    let body_raw = &buf[split + 4..];

    let mut lines = head.lines();
    let status_code = lines
        .next()?
        .split_whitespace()
        .nth(1)?
        .parse::<u16>()
        .ok()
        .and_then(|c| StatusCode::from_u16(c).ok())
        .unwrap_or(StatusCode::BAD_GATEWAY);

    let mut content_type: Option<String> = None;
    let mut is_chunked = false;
    for line in lines {
        if let Some((k, v)) = line.split_once(':') {
            let key = k.trim().to_ascii_lowercase();
            let val = v.trim();
            if key == "content-type" {
                content_type = Some(val.to_string());
            } else if key == "transfer-encoding" && val.to_ascii_lowercase().contains("chunked") {
                is_chunked = true;
            }
        }
    }

    let body_bytes = if is_chunked {
        decode_chunked_body(body_raw).unwrap_or_else(|| body_raw.to_vec())
    } else {
        body_raw.to_vec()
    };

    let mut builder = Response::builder()
        .status(status_code)
        .header(header::CACHE_CONTROL, "no-cache");
    if let Some(ct) = content_type
        && let Ok(val) = HeaderValue::from_str(&ct)
    {
        builder = builder.header(header::CONTENT_TYPE, val);
    }
    builder.body(Body::from(body_bytes)).ok()
}

async fn serve_mobile_static(State(state): State<HttpAppState>, uri: Uri) -> Response {
    let path = uri.path();

    #[cfg(debug_assertions)]
    {
        if let Some(resp) = proxy_to_vite(&uri).await {
            return resp;
        }
    }

    if let Some(ref handle) = state.app_handle
        && let Some(resp) = serve_from_asset_resolver(handle, path)
    {
        return resp;
    }

    (
        StatusCode::SERVICE_UNAVAILABLE,
        "Momoria 移动端页面暂未就绪，请先构建前端或启动开发服务器。",
    )
        .into_response()
}

pub fn build_router(hub: LanHub, app_handle: Option<AppHandle>) -> Router {
    let state = HttpAppState { hub, app_handle };

    let api_routes = Router::new()
        .route("/info", get(api_info))
        .route("/metadata", get(api_metadata))
        .route("/workspace", get(api_workspace))
        .route("/albums/{album_id}/photos", get(api_album_photos))
        .route("/shares/{share_id}", get(api_share_detail))
        .route("/shares/{share_id}/archive.zip", get(api_share_archive))
        .route("/photos/{photo_id}/meta", get(api_photo_meta))
        .route("/photos/{photo_id}/thumb", get(api_photo_thumb))
        .route("/photos/{photo_id}/raw", get(api_photo_raw))
        .route_layer(middleware::from_fn_with_state(state.clone(), require_token));

    Router::new()
        .nest("/api", api_routes)
        .fallback(get(serve_mobile_static))
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::dto::lan::LanShareItemInput;
    use axum::http::Request as HttpRequest;

    #[tokio::test]
    async fn api_requires_valid_token_and_serves_share() {
        let tmp = std::env::temp_dir().join("momoria_lan_http_test.jpg");
        fs::write(&tmp, b"hello-photo-bytes").unwrap();

        let hub = LanHub::new(None);
        let share = hub
            .create_share(
                vec![LanShareItemInput {
                    path: tmp.to_string_lossy().to_string(),
                    thumbnail_path: None,
                    name: "hello.jpg".to_string(),
                    album_id: "screenShot".to_string(),
                    uid: None,
                    size: 17.0,
                    modified_ms: 1000.0,
                    ext: "jpg".to_string(),
                    is_video: false,
                    width: 800,
                    height: 600,
                }],
                Some("screenShot".to_string()),
                None,
            )
            .unwrap();
        let token = share.server.token.clone();

        let app = build_router(hub, None);

        // Unauthorized without token
        let res = app
            .clone()
            .oneshot(HttpRequest::builder().uri("/api/info").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::UNAUTHORIZED);

        // Authorized via Bearer header
        let res = app
            .clone()
            .oneshot(
                HttpRequest::builder()
                    .uri(format!("/api/shares/{}", share.share_id))
                    .header(header::AUTHORIZATION, format!("Bearer {token}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);

        let meta_res = app
            .clone()
            .oneshot(
                HttpRequest::builder()
                    .uri("/api/metadata")
                    .header(header::AUTHORIZATION, format!("Bearer {token}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(meta_res.status(), StatusCode::OK);

        // Authorized via query param for archive.zip
        let res = app
            .clone()
            .oneshot(
                HttpRequest::builder()
                    .uri(format!("/api/shares/{}/archive.zip?t={token}", share.share_id))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::OK);
        assert_eq!(
            res.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()),
            Some("application/zip")
        );

        let _ = fs::remove_file(&tmp);
    }

    #[tokio::test]
    async fn raw_endpoint_supports_http_range_and_download_disposition() {
        let tmp = std::env::temp_dir().join("momoria_lan_range_test.mp4");
        fs::write(&tmp, b"0123456789abcdef").unwrap();

        let hub = LanHub::new(None);
        let share = hub
            .create_share(
                vec![LanShareItemInput {
                    path: tmp.to_string_lossy().to_string(),
                    thumbnail_path: None,
                    name: "暖暖视频.mp4".to_string(),
                    album_id: "screenShot".to_string(),
                    uid: None,
                    size: 16.0,
                    modified_ms: 1000.0,
                    ext: "mp4".to_string(),
                    is_video: true,
                    width: 1920,
                    height: 1080,
                }],
                Some("screenShot".to_string()),
                None,
            )
            .unwrap();
        let token = share.server.token.clone();
        let photo_id = hub.get_share(&share.share_id).unwrap().items[0].photo_id.clone();

        let app = build_router(hub, None);

        // Range request returns 206 Partial Content
        let range_res = app
            .clone()
            .oneshot(
                HttpRequest::builder()
                    .uri(format!("/api/photos/{photo_id}/raw?t={token}"))
                    .header(header::RANGE, "bytes=0-3")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(range_res.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(
            range_res
                .headers()
                .get(header::CONTENT_TYPE)
                .and_then(|v| v.to_str().ok()),
            Some("video/mp4")
        );

        // Download query sets Content-Disposition attachment
        let dl_res = app
            .clone()
            .oneshot(
                HttpRequest::builder()
                    .uri(format!("/api/photos/{photo_id}/raw?t={token}&download=1"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(dl_res.status(), StatusCode::OK);
        let disp = dl_res
            .headers()
            .get(header::CONTENT_DISPOSITION)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("");
        assert!(disp.starts_with("attachment;"));

        let _ = fs::remove_file(&tmp);
    }

    #[tokio::test]
    async fn mobile_workspace_excludes_recycle_bin_and_supports_uid_switching() {
        let root = std::env::temp_dir().join(format!(
            "momoria_lan_ws_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let uid_a_dir = root
            .join("X6Game")
            .join("Saved")
            .join("GamePlayPhotos")
            .join("100000001")
            .join("NikkiPhotos_HighQuality");
        let uid_b_dir = root
            .join("X6Game")
            .join("Saved")
            .join("GamePlayPhotos")
            .join("100000002")
            .join("NikkiPhotos_HighQuality");
        let recycle_dir = root.join("X6Game").join("Momoria_RecycleBin");
        fs::create_dir_all(&uid_a_dir).unwrap();
        fs::create_dir_all(&uid_b_dir).unwrap();
        fs::create_dir_all(&recycle_dir).unwrap();
        fs::write(uid_a_dir.join("a.jpg"), b"aaa").unwrap();
        fs::write(uid_b_dir.join("b.jpg"), b"bbb").unwrap();
        fs::write(recycle_dir.join("deleted.jpg"), b"xxx").unwrap();

        let hub = LanHub::new(None);
        hub.sync_workspace(
            Some(root.to_string_lossy().to_string()),
            Some("100000001".to_string()),
            vec![crate::dto::lan::UidNicknameEntry {
                uid: "100000001".to_string(),
                nickname: Some("大喵号".to_string()),
            }],
        );

        let ws_a = hub.mobile_workspace(None).unwrap();
        assert_eq!(ws_a.active_uid.as_deref(), Some("100000001"));
        assert!(ws_a.albums.iter().all(|a| a.id != "recycleBin"));
        assert_eq!(ws_a.uids.len(), 2);
        assert_eq!(
            ws_a.uids
                .iter()
                .find(|u| u.uid == "100000001")
                .and_then(|u| u.nickname.as_deref()),
            Some("大喵号")
        );

        let photos_b = hub
            .mobile_album_photos("nikkiPhotosHighQuality", Some("100000002".to_string()))
            .unwrap();
        assert_eq!(photos_b.len(), 1);
        assert_eq!(photos_b[0].name, "b.jpg");

        // Recycle bin must be blocked on mobile API
        assert!(hub.mobile_album_photos("recycleBin", None).is_err());

        let _ = fs::remove_dir_all(&root);
    }
}
