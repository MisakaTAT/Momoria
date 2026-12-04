use std::collections::HashMap;
use std::io::Cursor;
use std::net::{IpAddr, Ipv4Addr, SocketAddrV4, UdpSocket};
use std::path::{Path as FilePath, PathBuf};
use std::sync::Arc;

use axum::Router;
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{StatusCode, header};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::get;
use base64::{Engine, engine::general_purpose};
use futures_util::StreamExt;
use image::{ImageFormat, Luma};
use network_interface::{NetworkInterface, NetworkInterfaceConfig};
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use qrcode::QrCode;
use serde::Deserialize;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio::net::TcpListener;
use tokio::sync::Mutex;
use tokio::task::JoinHandle;
use tokio_util::io::ReaderStream;
use tokio_util::sync::CancellationToken;

use crate::dto::lan_share::LanShareInfo;

#[cfg(test)]
mod tests;
mod web;
mod workspace;

use workspace::MobileWorkspace;

#[derive(Default)]
pub struct ShareService {
    photo: Mutex<Option<ActiveShare>>,
    mobile: Mutex<Option<ActiveShare>>,
}

struct ActiveShare {
    cancellation: CancellationToken,
    listener: JoinHandle<()>,
}

impl ActiveShare {
    async fn stop(mut self) {
        self.cancellation.cancel();
        self.listener.abort();
        let _ = (&mut self.listener).await;
    }
}

impl Drop for ActiveShare {
    fn drop(&mut self) {
        self.cancellation.cancel();
        self.listener.abort();
    }
}

struct Share {
    token: String,
    content: ShareContent,
    cache_root: Option<PathBuf>,
    cancellation: CancellationToken,
}

enum ShareContent {
    Photo(SharedPhoto),
    Mobile(MobileWorkspace),
}

struct SharedPhoto {
    path: PathBuf,
    name: String,
}

impl SharedPhoto {
    fn from_path(path: PathBuf) -> Option<Self> {
        match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
            "jpg" | "jpeg" | "png" | "gif" | "webp" | "bmp" => (),
            _ => return None,
        }
        let name = path.file_name()?.to_string_lossy().into_owned();
        let path = path.canonicalize().ok()?;
        path.is_file().then_some(Self { path, name })
    }

    async fn open(&self) -> Result<(tokio::fs::File, u64, &'static str), StatusCode> {
        let missing = |_| StatusCode::NOT_FOUND;
        if tokio::fs::canonicalize(&self.path).await.map_err(missing)? != self.path {
            return Err(StatusCode::NOT_FOUND);
        }
        if !tokio::fs::metadata(&self.path).await.map_err(missing)?.is_file() {
            return Err(StatusCode::NOT_FOUND);
        }
        let mut file = tokio::fs::File::open(&self.path).await.map_err(missing)?;
        let metadata = file.metadata().await.map_err(missing)?;
        if !metadata.is_file() {
            return Err(StatusCode::NOT_FOUND);
        }
        let mut prefix = [0; 16];
        file.read_exact(&mut prefix).await.map_err(missing)?;
        let mime = match image::guess_format(&prefix) {
            Ok(ImageFormat::Jpeg) => "image/jpeg",
            Ok(ImageFormat::Png) => "image/png",
            Ok(ImageFormat::Gif) => "image/gif",
            Ok(ImageFormat::WebP) => "image/webp",
            Ok(ImageFormat::Bmp) => "image/bmp",
            _ => return Err(StatusCode::UNSUPPORTED_MEDIA_TYPE),
        };
        file.rewind().await.map_err(missing)?;
        Ok((file, metadata.len(), mime))
    }
}

pub fn addresses() -> Result<Vec<Ipv4Addr>, String> {
    let mut addresses: Vec<_> = NetworkInterface::show()
        .map_err(|error| format!("无法读取网络地址：{error}"))?
        .into_iter()
        .filter(|interface| !interface.internal)
        .flat_map(|interface| interface.addr)
        .filter_map(|addr| match addr.ip() {
            IpAddr::V4(ip) if ip.is_private() || ip.is_link_local() => Some(ip),
            _ => None,
        })
        .collect();
    addresses.sort_unstable();
    addresses.dedup();

    // A UDP connect selects the default interface without sending a packet.
    if let Ok(default_ip) = default_ipv4()
        && let Some(index) = addresses.iter().position(|ip| *ip == default_ip)
    {
        addresses[..=index].rotate_right(1);
    }
    Ok(addresses)
}

fn default_ipv4() -> std::io::Result<Ipv4Addr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))?;
    socket.connect((Ipv4Addr::new(192, 0, 2, 1), 9))?;
    match socket.local_addr()?.ip() {
        IpAddr::V4(ip) => Ok(ip),
        _ => Err(std::io::Error::other("no IPv4 address")),
    }
}

impl ShareService {
    pub(crate) async fn start_photo_at(
        &self,
        address: Ipv4Addr,
        path: PathBuf,
        cache_root: Option<PathBuf>,
    ) -> Result<LanShareInfo, String> {
        let mut slot = self.photo.lock().await;
        let photo = tokio::task::spawn_blocking(move || SharedPhoto::from_path(path))
            .await
            .map_err(|_| "无法准备分享文件")?
            .ok_or("找不到可分享的照片，文件可能已被移动或删除")?;
        start_listener(&mut slot, address, ShareContent::Photo(photo), cache_root).await
    }

    pub(crate) async fn start_mobile_at(
        &self,
        address: Ipv4Addr,
        root: String,
        uid: Option<String>,
        names: HashMap<String, String>,
        cache_root: Option<PathBuf>,
    ) -> Result<LanShareInfo, String> {
        let mut slot = self.mobile.lock().await;
        let workspace = tokio::task::spawn_blocking(move || MobileWorkspace::load(&root, uid, names))
            .await
            .map_err(|_| "无法读取工作区")??;
        start_listener(&mut slot, address, ShareContent::Mobile(workspace), cache_root).await
    }

    pub async fn stop_photo(&self) {
        let mut slot = self.photo.lock().await;
        if let Some(active) = slot.take() {
            active.stop().await;
        }
    }

    pub async fn stop_mobile(&self) {
        let mut slot = self.mobile.lock().await;
        if let Some(active) = slot.take() {
            active.stop().await;
        }
    }
}

async fn start_listener(
    current: &mut Option<ActiveShare>,
    address: Ipv4Addr,
    content: ShareContent,
    cache_root: Option<PathBuf>,
) -> Result<LanShareInfo, String> {
    let listener = TcpListener::bind(SocketAddrV4::new(address, 0))
        .await
        .map_err(|error| format!("无法启动局域网服务：{error}"))?;
    let address = listener.local_addr().map_err(|error| error.to_string())?;
    let mut secret = [0; 24];
    getrandom::fill(&mut secret).map_err(|error| format!("无法生成分享链接：{error}"))?;
    let token = general_purpose::URL_SAFE_NO_PAD.encode(secret);
    let url = format!("http://{address}/s/{token}/");
    let title = match &content {
        ShareContent::Photo(photo) => photo.name.clone(),
        ShareContent::Mobile(workspace) => workspace.title.clone(),
    };
    let info = LanShareInfo {
        qr_data_url: qr_data_url(&url)?,
        url,
        title,
    };
    let cancellation = CancellationToken::new();
    let share = Arc::new(Share {
        token,
        content,
        cache_root,
        cancellation: cancellation.clone(),
    });
    let active = ActiveShare {
        cancellation,
        listener: tokio::spawn(async move {
            let _ = axum::serve(listener, routes(share)).await;
        }),
    };
    if let Some(previous) = current.replace(active) {
        previous.stop().await;
    }
    Ok(info)
}

fn qr_data_url(url: &str) -> Result<String, String> {
    let code = QrCode::new(url.as_bytes()).map_err(|_| "无法生成二维码".to_string())?;
    let pixels = code.render::<Luma<u8>>().min_dimensions(288, 288).build();
    let mut png = Cursor::new(Vec::new());
    pixels
        .write_to(&mut png, ImageFormat::Png)
        .map_err(|_| "无法编码二维码".to_string())?;
    Ok(format!(
        "data:image/png;base64,{}",
        general_purpose::STANDARD.encode(png.into_inner())
    ))
}

fn routes(share: Arc<Share>) -> Router {
    Router::new()
        .route("/s/{token}/", get(home))
        .route("/s/{token}/{id}/{action}", get(single_file))
        .route("/s/{token}/album/{album}/{id}/{action}", get(mobile_file))
        .with_state(share)
}

impl Share {
    fn authorize(&self, token: &str) -> Result<(), StatusCode> {
        if self.cancellation.is_cancelled() || token != self.token {
            return Err(StatusCode::NOT_FOUND);
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum FileAction {
    Preview,
    Download,
    Thumb,
}

fn page_response(html: String) -> Response {
    with_headers(Html(html).into_response())
}

fn with_headers(mut response: Response) -> Response {
    let headers = response.headers_mut();
    headers.insert(header::CACHE_CONTROL, "no-store".parse().unwrap());
    headers.insert(header::REFERRER_POLICY, "no-referrer".parse().unwrap());
    headers.insert(header::X_CONTENT_TYPE_OPTIONS, "nosniff".parse().unwrap());
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
            .parse()
            .unwrap(),
    );
    response
}

async fn home(
    State(share): State<Arc<Share>>,
    Path(token): Path<String>,
    Query(query): Query<web::GalleryQuery>,
) -> Result<Response, StatusCode> {
    share.authorize(&token)?;
    let base = format!("/s/{token}/");
    let html = match &share.content {
        ShareContent::Photo(photo) => web::single_photo(&base, photo),
        ShareContent::Mobile(workspace) => web::mobile(&base, workspace, &query).await?,
    };
    share.authorize(&token)?;
    Ok(page_response(html))
}

async fn single_file(
    State(share): State<Arc<Share>>,
    Path((token, id, action)): Path<(String, usize, FileAction)>,
) -> Result<Response, StatusCode> {
    share.authorize(&token)?;
    match (&share.content, id) {
        (ShareContent::Photo(photo), 0) => serve_file(&share, &token, photo, action).await,
        _ => Err(StatusCode::NOT_FOUND),
    }
}

async fn mobile_file(
    State(share): State<Arc<Share>>,
    Path((token, album, id, action)): Path<(String, usize, String, FileAction)>,
) -> Result<Response, StatusCode> {
    share.authorize(&token)?;
    let ShareContent::Mobile(workspace) = &share.content else {
        return Err(StatusCode::NOT_FOUND);
    };
    let album = workspace.albums.get(album).ok_or(StatusCode::NOT_FOUND)?;
    let files = album.files(false).await?;
    let photo = files.photos.get(&id).ok_or(StatusCode::NOT_FOUND)?;
    serve_file(&share, &token, &photo.photo, action).await
}

async fn serve_file(
    share: &Share,
    token: &str,
    photo: &SharedPhoto,
    action: FileAction,
) -> Result<Response, StatusCode> {
    share.authorize(token)?;
    if matches!(action, FileAction::Thumb) {
        return thumbnail(share, token, photo).await;
    }
    file_response(share, token, photo, matches!(action, FileAction::Download)).await
}

async fn file_response(
    share: &Share,
    token: &str,
    photo: &SharedPhoto,
    attachment: bool,
) -> Result<Response, StatusCode> {
    let (file, len, mime) = photo.open().await?;
    share.authorize(token)?;
    let mut response = Response::builder()
        .header(header::CONTENT_TYPE, mime)
        .header(header::CONTENT_LENGTH, len);
    if attachment {
        let extension = FilePath::new(&photo.name)
            .extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or("jpg");
        let name = utf8_percent_encode(&photo.name, NON_ALPHANUMERIC);
        response = response.header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"photo.{extension}\"; filename*=UTF-8''{name}"),
        );
    }
    let stream = ReaderStream::new(file.take(len)).take_until(share.cancellation.clone().cancelled_owned());
    let body = Body::from_stream(stream);
    response
        .body(body)
        .map(with_headers)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

async fn thumbnail(share: &Share, token: &str, photo: &SharedPhoto) -> Result<Response, StatusCode> {
    photo.open().await?;
    let path = photo.path.clone();
    let cache_root = share.cache_root.clone();
    let thumbnail =
        tokio::task::spawn_blocking(move || super::thumbnail::load_or_generate_thumbnail(&path, cache_root.as_deref()))
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    share.authorize(token)?;
    match thumbnail {
        Ok((bytes, mime)) => Ok(with_headers(([(header::CONTENT_TYPE, mime)], bytes).into_response())),
        Err(_) => file_response(share, token, photo, false).await,
    }
}
