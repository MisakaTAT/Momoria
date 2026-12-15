mod commands;
pub mod dto;
pub mod services;

#[cfg(debug_assertions)]
use specta_typescript::Typescript;
use tauri::http::{Response, StatusCode, header};
use tauri::{Emitter, Manager};
use tauri_specta::{Builder, ErrorHandlingMode, collect_commands};

fn build_specta() -> Builder<tauri::Wry> {
    Builder::<tauri::Wry>::new()
        .error_handling(ErrorHandlingMode::Throw)
        .commands(collect_commands![
            commands::album::discover_game_roots,
            commands::album::scan_workspace,
            commands::album::list_album_photos,
            commands::codec::decrypt_photo,
            commands::file_ops::export_photos,
            commands::file_ops::backup_photos,
            commands::file_ops::restore_photos,
            commands::file_ops::recycle_photos,
            commands::file_ops::restore_recycled_photos,
            commands::file_ops::delete_recycled_photos,
            commands::file_ops::reveal_in_explorer,
            commands::file_ops::set_desktop_wallpaper,
            commands::file_ops::get_thumbnail_cache_stats,
            commands::file_ops::clear_thumbnail_cache,
            commands::lan::get_lan_server_info,
            commands::lan::start_lan_server,
            commands::lan::stop_lan_server,
            commands::lan::sync_lan_workspace,
            commands::lan::create_lan_share,
            commands::lan::rotate_lan_token,
            commands::metadata::get_nikki_metadata,
            commands::metadata::refresh_nikki_metadata,
        ])
}

#[cfg(debug_assertions)]
pub fn export_typescript_bindings() -> Result<(), Box<dyn std::error::Error>> {
    build_specta().export(Typescript::default(), "../src/types/app-bindings.ts")?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let specta_builder = build_specta();

    #[cfg(debug_assertions)]
    if let Err(error) = export_typescript_bindings() {
        eprintln!("导出 Tauri Specta TypeScript 绑定失败: {error}");
    }

    let invoke_handler = specta_builder.invoke_handler();

    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir().ok();
            services::metadata::init(data_dir);
            let bg_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let result = services::metadata::refresh_from_remote().await;
                if result.status == "updated" {
                    let _ = bg_handle.emit("nikki-metadata-updated", &result.snapshot);
                }
            });

            let cache_root = app.path().app_cache_dir().ok();
            let lan_hub = services::lan::state::LanHub::new(cache_root);
            app.manage(lan_hub);
            app.manage(services::lan::LanServerManager::default());
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("thumb", |ctx, request, responder| {
            let uri_path = request.uri().path().to_string();
            let cache_root = ctx.app_handle().path().app_cache_dir().ok();

            tauri::async_runtime::spawn_blocking(move || {
                let response = match services::thumbnail::decode_protocol_path(&uri_path).and_then(|file_path| {
                    services::thumbnail::load_or_generate_thumbnail(&file_path, cache_root.as_deref())
                }) {
                    Ok((bytes, mime)) => Response::builder()
                        .status(StatusCode::OK)
                        .header(header::CONTENT_TYPE, mime)
                        .header(header::CACHE_CONTROL, "public, max-age=3600")
                        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                        .body(bytes),
                    Err(err) => Response::builder()
                        .status(StatusCode::NOT_FOUND)
                        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
                        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
                        .body(err.into_bytes()),
                };

                if let Ok(resp) = response {
                    responder.respond(resp);
                }
            });
        })
        .invoke_handler(invoke_handler)
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    #[test]
    fn export_bindings() {
        super::export_typescript_bindings().expect("failed to export TypeScript bindings");
    }
}
