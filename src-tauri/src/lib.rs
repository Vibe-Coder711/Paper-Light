mod commands;
mod db;
mod engine;
mod scanner;
mod state;

use state::AppState;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc;
use std::sync::Arc;
use std::time::Duration;
use tauri::http::{Response, StatusCode};
use tauri::{Emitter, Manager, WindowEvent};

fn pdf_args(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .filter(|a| Path::new(a).extension().map(|e| e.to_string_lossy().eq_ignore_ascii_case("pdf")).unwrap_or(false))
        .filter(|a| Path::new(a).exists())
        .cloned()
        .collect()
}

fn find_pdfium(app: &tauri::App) -> Option<PathBuf> {
    if let Ok(p) = std::env::var("PDFIUM_PATH") {
        let p = PathBuf::from(p);
        if p.exists() {
            return Some(p);
        }
    }
    #[cfg(target_os = "android")]
    {
        // bundled inside the APK (jniLibs); the system loader finds it by name
        let _ = app;
        return Some(PathBuf::from("libpdfium.so"));
    }
    #[allow(unreachable_code)]
    let name = if cfg!(windows) { "pdfium.dll" } else { "libpdfium.so" };
    let mut dirs: Vec<PathBuf> = vec![];
    if let Ok(r) = app.path().resource_dir() {
        dirs.push(r.join("resources"));
        dirs.push(r);
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(d) = exe.parent() {
            dirs.push(d.join("resources"));
            dirs.push(d.to_path_buf());
            dirs.push(d.join("..").join("..").join("resources")); // cargo dev layout
        }
    }
    dirs.push(PathBuf::from("resources"));
    dirs.push(PathBuf::from("src-tauri/resources"));
    dirs.into_iter().map(|d| d.join(name)).find(|p| p.exists())
}

fn respond(status: u16, ctype: &str, body: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(StatusCode::from_u16(status).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR))
        .header("Content-Type", ctype)
        .header("Access-Control-Allow-Origin", "*")
        .header("Cache-Control", "private, max-age=86400")
        .body(body)
        .unwrap()
}

fn handle_image(st: &AppState, path: &str) -> Response<Vec<u8>> {
    let parts: Vec<&str> = path.trim_matches('/').split('/').collect();
    let eng = match st.eng() {
        Ok(e) => e,
        Err(_) => return respond(503, "text/plain", vec![]),
    };
    let num = |i: usize| parts.get(i).and_then(|s| s.parse::<i64>().ok());
    match parts.first().copied() {
        // /r/{nonce}/{doc}/{page}/{width}
        Some("r") => match (num(2), num(3), num(4)) {
            (Some(doc), Some(page), Some(w)) => match eng.render_jpeg(doc as u64, page as u16, w as i32) {
                Ok(b) => respond(200, "image/jpeg", b),
                Err(_) => respond(404, "text/plain", vec![]),
            },
            _ => respond(400, "text/plain", vec![]),
        },
        // /t/{nonce}/{libid}/{mtime}/{width}
        Some("t") => match (num(2), num(3), num(4)) {
            (Some(id), Some(mt), Some(w)) => {
                let cache = st.thumbs_dir().join(format!("{id}_{mt}_{w}.jpg"));
                if let Ok(b) = std::fs::read(&cache) {
                    return respond(200, "image/jpeg", b);
                }
                let row = match st.db.by_id(id) {
                    Some(r) => r,
                    None => return respond(404, "text/plain", vec![]),
                };
                match eng.thumbnail(Path::new(&row.path), w as i32) {
                    Ok((b, pages)) => {
                        st.db.set_pages(id, pages as i64);
                        let _ = std::fs::create_dir_all(st.thumbs_dir());
                        let _ = std::fs::write(&cache, &b);
                        respond(200, "image/jpeg", b)
                    }
                    Err(_) => respond(404, "text/plain", vec![]),
                }
            }
            _ => respond(400, "text/plain", vec![]),
        },
        _ => respond(404, "text/plain", vec![]),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(tauri_plugin_dialog::init()).plugin(tauri_plugin_opener::init());
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let files = pdf_args(&argv);
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
            if !files.is_empty() {
                let _ = app.emit("open-files", files);
            }
        }));
    let result = builder
        .register_asynchronous_uri_scheme_protocol("pl", |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let path = request.uri().path().to_string();
            tauri::async_runtime::spawn_blocking(move || {
                let st = app.state::<Arc<AppState>>();
                responder.respond(handle_image(&st, &path));
            });
        })
        .setup(|app| {
            #[cfg(target_os = "android")]
            let dir = app.path().app_local_data_dir().unwrap_or_else(|_| PathBuf::from("."));
            #[cfg(not(target_os = "android"))]
            let dir = dirs::data_local_dir().unwrap_or_else(|| PathBuf::from(".")).join("Paperlight");
            for sub in ["database", "cache/thumbnails", "backups/annotation-recovery", "settings"] {
                let _ = std::fs::create_dir_all(dir.join(sub));
            }
            let db = db::Db::open(&dir.join("database").join("library.db"))?;
            let rec = dir.join("backups").join("annotation-recovery");
            let (engine, engine_error) = match find_pdfium(app) {
                Some(p) => match engine::Engine::new(&p, rec) {
                    Ok(e) => (Some(e), None),
                    Err(m) => (None, Some(m)),
                },
                None => (None, Some("PDFium library (pdfium.dll) was not found next to the app.".to_string())),
            };
            let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(1);
            let args: Vec<String> = std::env::args().collect();
            let st = Arc::new(AppState {
                dir,
                db,
                engine,
                engine_error,
                nonce,
                startup_files: parking_lot::Mutex::new(pdf_args(&args)),
                watcher: parking_lot::Mutex::new(None),
                scan_cancel: AtomicBool::new(false),
                scanning: AtomicBool::new(false),
                force_close: AtomicBool::new(false),
                writer: parking_lot::Mutex::new(None),
            });
            // autosave writer: sleeps on a channel (no polling), batches edits for ~1.2s
            let (tx, rx) = mpsc::channel::<u64>();
            *st.writer.lock() = Some(tx);
            {
                let st2 = st.clone();
                let app2 = app.handle().clone();
                std::thread::spawn(move || {
                    while let Ok(first) = rx.recv() {
                        let mut pending = std::collections::HashSet::new();
                        pending.insert(first);
                        loop {
                            match rx.recv_timeout(Duration::from_millis(1200)) {
                                Ok(i) => {
                                    pending.insert(i);
                                }
                                Err(mpsc::RecvTimeoutError::Timeout) => break,
                                Err(mpsc::RecvTimeoutError::Disconnected) => return,
                            }
                        }
                        for id in pending {
                            commands::do_save(&app2, &st2, id);
                        }
                    }
                });
            }
            // watch the user's folders for new/removed PDFs (event-driven)
            let prefs = std::fs::read_to_string(st.prefs_path()).unwrap_or_default();
            let bg = !prefs.contains("\"backgroundScan\":false");
            scanner::restart_watcher(app.handle(), &st, bg);
            app.manage(st);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle().clone();
                let st = app.state::<Arc<AppState>>().inner().clone();
                if st.force_close.load(Ordering::SeqCst) {
                    return;
                }
                api.prevent_close();
                std::thread::spawn(move || {
                    let ok = commands::save_all(&app, &st);
                    if !ok {
                        // Could not write something: keep recovery data, allow the next close to proceed.
                        st.force_close.store(true, Ordering::SeqCst);
                        let _ = app.emit("close-blocked", ());
                        return;
                    }
                    st.force_close.store(true, Ordering::SeqCst);
                    app.exit(0);
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::boot,
            commands::set_prefs,
            commands::list_drives,
            commands::add_root,
            commands::remove_root,
            commands::start_scan,
            commands::cancel_scan,
            commands::set_background,
            commands::query_library,
            commands::list_folders,
            commands::list_stars,
            commands::list_bookmarks,
            commands::toggle_bookmark,
            commands::set_favorite,
            commands::set_progress,
            commands::open_pdf,
            commands::close_pdf,
            commands::save_now,
            commands::page_data,
            commands::page_text,
            commands::page_image_b64,
            commands::doc_info,
            commands::search_doc,
            commands::add_annot,
            commands::delete_annot,
            commands::undo_annot,
            commands::redo_annot,
            commands::delete_pdf,
            commands::list_annots,
            commands::recover_apply,
            commands::recover_discard,
            commands::cache_info,
            commands::clear_cache,
            commands::reveal_file,
        ])
        .run(tauri::generate_context!());
    if let Err(e) = result {
        eprintln!("Paperlight failed to start: {e}");
    }
}
