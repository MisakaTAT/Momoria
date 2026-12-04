use std::net::Ipv4Addr;

use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use super::ShareService;

async fn get(address: &str, path: &str) -> Vec<u8> {
    let mut socket = TcpStream::connect(address).await.unwrap();
    socket
        .write_all(format!("GET {path} HTTP/1.1\r\nHost: {address}\r\nConnection: close\r\n\r\n").as_bytes())
        .await
        .unwrap();
    let mut response = Vec::new();
    socket.read_to_end(&mut response).await.unwrap();
    response
}

#[test]
fn only_the_selected_photo_can_be_previewed_and_downloaded() {
    tauri::async_runtime::block_on(async {
        let directory = tempfile::tempdir().unwrap();
        let photo = directory.path().join("照片 & test.png");
        let sample = image::RgbImage::from_pixel(2, 2, image::Rgb([240, 120, 145]));
        sample.save(&photo).unwrap();
        let original = std::fs::read(&photo).unwrap();
        sample.save(directory.path().join("private.png")).unwrap();

        let service = ShareService::default();
        let info = service.start_photo_at(Ipv4Addr::LOCALHOST, photo, None).await.unwrap();
        assert!(info.qr_data_url.starts_with("data:image/png;base64,"));
        let (address, path) = info.url.strip_prefix("http://").unwrap().split_once('/').unwrap();
        let path = format!("/{path}");

        let page = String::from_utf8(get(address, &path).await).unwrap();
        assert!(page.starts_with("HTTP/1.1 200"));
        assert!(page.contains("照片 &amp; test.png"));
        assert!(!page.contains("private.png"));
        assert!(page.contains("cache-control: no-store"));
        assert!(get(address, "/s/wrong-token/").await.starts_with(b"HTTP/1.1 404"));
        assert!(
            get(address, &format!("{path}1/download"))
                .await
                .starts_with(b"HTTP/1.1 404")
        );

        let download = get(address, &format!("{path}0/download")).await;
        assert!(download.starts_with(b"HTTP/1.1 200"));
        let split = download.windows(4).position(|part| part == b"\r\n\r\n").unwrap();
        let headers = String::from_utf8_lossy(&download[..split]);
        assert!(headers.contains("content-disposition: attachment;"));
        assert_eq!(&download[split + 4..], original);

        service.stop_photo().await;
        assert!(TcpStream::connect(address).await.is_err());
    });
}

#[test]
fn mobile_workspace_browses_all_accounts_and_survives_stopping_photo_share() {
    tauri::async_runtime::block_on(async {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path();
        let first = root.join("X6Game/Saved/GamePlayPhotos/12345/NikkiPhotos_HighQuality");
        let second = root.join("X6Game/Saved/GamePlayPhotos/54321/ClockInPhoto");
        let shared = root.join("X6Game/ScreenShot");
        let sample = image::RgbImage::from_pixel(2, 2, image::Rgb([240, 120, 145]));
        for dir in [&first, &second, &shared] {
            std::fs::create_dir_all(dir).unwrap();
        }
        let photo_path = first.join("first.png");
        sample.save(&photo_path).unwrap();
        sample.save(second.join("second.png")).unwrap();
        sample.save(second.join("another.png")).unwrap();
        sample.save(shared.join("global.png")).unwrap();

        let service = ShareService::default();
        let mobile = service
            .start_mobile_at(
                Ipv4Addr::LOCALHOST,
                root.to_string_lossy().into_owned(),
                Some("12345".into()),
                std::collections::HashMap::from([("54321".into(), "另一个账号".into())]),
                None,
            )
            .await
            .unwrap();
        let photo = service
            .start_photo_at(Ipv4Addr::LOCALHOST, photo_path, None)
            .await
            .unwrap();

        let (address, path) = mobile.url.strip_prefix("http://").unwrap().split_once('/').unwrap();
        let path = format!("/{path}");
        let page = String::from_utf8(get(address, &path).await).unwrap();
        assert!(page.starts_with("HTTP/1.1 200"));
        assert!(page.contains("暖暖相册"));
        assert!(page.contains("游戏截图"));
        assert!(page.contains("另一个账号"));
        assert!(page.contains("first.png"));
        assert!(!page.contains("second.png"));

        let second_page = String::from_utf8(get(address, &format!("{path}?uid=1&q=second")).await).unwrap();
        assert!(second_page.contains("世界巡游"));
        assert!(second_page.contains("second.png"));
        assert!(!second_page.contains("another.png"));
        assert!(!second_page.contains("first.png"));
        let thumb = second_page
            .split("src=\"")
            .filter_map(|segment| segment.split('"').next())
            .find(|path| path.ends_with("/thumb"))
            .unwrap();
        assert!(get(address, thumb).await.starts_with(b"HTTP/1.1 200"));
        let download_path = format!("{}/download", thumb.trim_end_matches("/thumb"));
        let download = get(address, &download_path).await;
        let body = download.windows(4).position(|chunk| chunk == b"\r\n\r\n").unwrap() + 4;
        assert_eq!(&download[body..], std::fs::read(second.join("second.png")).unwrap());

        let (photo_addr, _) = photo.url.strip_prefix("http://").unwrap().split_once('/').unwrap();
        service.stop_photo().await;
        assert!(TcpStream::connect(photo_addr).await.is_err());
        assert!(get(address, &path).await.starts_with(b"HTTP/1.1 200"));
        service.stop_mobile().await;
        assert!(TcpStream::connect(address).await.is_err());
    });
}
