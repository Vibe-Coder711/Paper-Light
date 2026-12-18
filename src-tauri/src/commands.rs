use crate::db::{Bookmark, FolderRow, PdfRow, Query, StarRow};
use crate::engine::*;
use crate::scanner;
use crate::state::AppState;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};

type St<'a> = State<'a, Arc<AppState>>;
type Res<T> = Result<T, String>;

#[derive(Serialize)]
pub struct Boot {
    pub nonce: u64,
    pub engine_error: Option<String>,
    pub prefs: String,
    pub include: Vec<String>,
    pub exclude: Vec<String>,
    pub startup_files: Vec<String>,
    pub data_dir: String,
    pub version: String,
    pub is_windows: bool,
    pub is_android: bool,
}

#[derive(Serialize)]
pub struct OpenResult {
    pub info: OpenInfo,
    pub row: PdfRow,
    pub path: String,
}

#[derive(Serialize)]
pub struct LibraryPage {
    pub rows: Vec<PdfRow>,
    pub total: i64,
}

#[derive(Serialize, Clone)]
struct SaveState {
    doc: u64,
    state: &'static str,
    message: String,
}

#[derive(Serialize)]
pub struct CacheInfo {
    pub thumbnails_bytes: u64,
    pub backups_bytes: u64,
}

fn dir_size(p: &Path) -> u64 {
    std::fs::read_dir(p)
        .map(|rd| rd.filter_map(|x| x.ok()).filter_map(|x| x.metadata().ok()).filter(|m| m.is_file()).map(|m| m.len()).sum())
        .unwrap_or(0)
}

pub fn do_save(app: &AppHandle, st: &Arc<AppState>, id: u64) {
    let eng = match st.eng() {
        Ok(e) => e,
        Err(_) => return,
    };
    let lib_id = eng.get(id).map(|d| d.lock().lib_id).unwrap_or(0);
    let _ = app.emit("save-state", SaveState { doc: id, state: "saving", message: String::new() });
    match eng.save_doc(id) {
        Ok(true) => {
            if let Ok(d) = eng.get(id) {
                let p = d.lock().path.clone();
                st.db.refresh_file_meta(lib_id, &p);
            }
            st.db.set_annotated(lib_id, true);
            let _ = app.emit("save-state", SaveState { doc: id, state: "saved", message: String::new() });
        }
        Ok(false) => {
            let _ = app.emit("save-state", SaveState { doc: id, state: "saved", message: String::new() });
        }
        Err(m) => {
            if m != "Document is not open" {
                let _ = app.emit("save-state", SaveState { doc: id, state: "error", message: m });
            }
        }
    }
}

pub fn save_all(app: &AppHandle, st: &Arc<AppState>) -> bool {
    let mut ok = true;
    if let Ok(eng) = st.eng() {
        for d in eng.all_docs() {
            let (id, dirty) = {
                let g = d.lock();
                (g.id, g.dirty)
            };
            if dirty {
                do_save(app, st, id);
                if d.lock().dirty {
                    ok = false;
                }
            }
        }
    }
    ok
}

#[tauri::command]
pub async fn boot(st: St<'_>) -> Res<Boot> {
    let prefs = std::fs::read_to_string(st.prefs_path()).unwrap_or_else(|_| "{}".into());
    let files = std::mem::take(&mut *st.startup_files.lock());
    Ok(Boot {
        nonce: st.nonce,
        engine_error: st.engine_error.clone(),
        prefs,
        include: st.db.roots("include"),
        exclude: st.db.roots("exclude"),
        startup_files: files,
        data_dir: st.dir.to_string_lossy().to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        is_windows: cfg!(windows),
        is_android: cfg!(target_os = "android"),
    })
}

#[tauri::command]
pub async fn set_prefs(st: St<'_>, json: String) -> Res<()> {
    let p = st.prefs_path();
    if let Some(d) = p.parent() {
        let _ = std::fs::create_dir_all(d);
    }
    std::fs::write(p, json).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_drives() -> Res<Vec<String>> {
    Ok(scanner::drives())
}

#[tauri::command]
pub async fn add_root(app: AppHandle, st: St<'_>, path: String, kind: String, background: bool) -> Res<()> {
    st.db.add_root(&path, &kind)?;
    scanner::restart_watcher(&app, &st, background);
    Ok(())
}

#[tauri::command]
pub async fn remove_root(app: AppHandle, st: St<'_>, path: String, background: bool) -> Res<()> {
    st.db.remove_root(&path)?;
    scanner::restart_watcher(&app, &st, background);
    Ok(())
}

#[tauri::command]
pub async fn start_scan(app: AppHandle, st: St<'_>, roots: Option<Vec<String>>) -> Res<()> {
    let roots = roots.unwrap_or_else(|| st.db.roots("include"));
    let st2: Arc<AppState> = st.inner().clone();
    std::thread::spawn(move || scanner::run_scan(&app, &st2, roots));
    Ok(())
}

#[tauri::command]
pub async fn cancel_scan(st: St<'_>) -> Res<()> {
    st.scan_cancel.store(true, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub async fn set_background(app: AppHandle, st: St<'_>, enabled: bool) -> Res<()> {
    scanner::restart_watcher(&app, &st, enabled);
    Ok(())
}

#[tauri::command]
pub async fn query_library(st: St<'_>, q: Query) -> Res<LibraryPage> {
    let (rows, total) = st.db.query(&q)?;
    Ok(LibraryPage { rows, total })
}

#[tauri::command]
pub async fn list_folders(st: St<'_>) -> Res<Vec<FolderRow>> {
    Ok(st.db.folders())
}

#[tauri::command]
pub async fn list_stars(st: St<'_>) -> Res<Vec<StarRow>> {
    Ok(st.db.stars())
}

#[tauri::command]
pub async fn list_bookmarks(st: St<'_>, pdf_id: Option<i64>) -> Res<Vec<Bookmark>> {
    Ok(st.db.bookmarks(pdf_id))
}

#[tauri::command]
pub async fn toggle_bookmark(st: St<'_>, pdf_id: i64, page: i64, label: String) -> Res<bool> {
    Ok(st.db.toggle_bookmark(pdf_id, page, &label))
}

#[tauri::command]
pub async fn set_favorite(st: St<'_>, id: i64, fav: bool) -> Res<()> {
    st.db.set_favorite(id, fav);
    Ok(())
}

#[tauri::command]
pub async fn set_progress(st: St<'_>, id: i64, page: i64, pages: i64) -> Res<()> {
    st.db.set_progress(id, page, pages);
    Ok(())
}

#[tauri::command]
pub async fn open_pdf(st: St<'_>, path: String, password: Option<String>) -> Res<OpenResult> {
    let eng = st.eng()?;
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Err("This file no longer exists (it may have been moved, deleted or its drive is disconnected).".into());
    }
    let row = st.db.ensure_pdf(&p)?;
    let info = eng.open(&p, password.as_deref(), row.id)?;
    st.db.mark_opened(row.id);
    st.db.set_pages(row.id, info.pages as i64);
    let row = st.db.by_id(row.id).unwrap_or(row);
    Ok(OpenResult { info, row, path })
}

#[tauri::command]
pub async fn close_pdf(app: AppHandle, st: St<'_>, id: u64) -> Res<()> {
    let st2: Arc<AppState> = st.inner().clone();
    do_save(&app, &st2, id);
    st.eng()?.close(id).or_else(|e| if e == "Document is not open" { Ok(()) } else { Err(e) })
}

#[tauri::command]
pub async fn save_now(app: AppHandle, st: St<'_>, id: u64) -> Res<()> {
    let st2: Arc<AppState> = st.inner().clone();
    do_save(&app, &st2, id);
    Ok(())
}

#[tauri::command]
pub async fn page_image_b64(st: St<'_>, id: u64, page: u16, width: i32) -> Res<String> {
    use base64::Engine as _;
    let bytes = st.eng()?.render_jpeg(id, page, width)?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[tauri::command]
pub async fn page_text(st: St<'_>, id: u64, page: u16) -> Res<String> {
    st.eng()?.page_text(id, page)
}

#[tauri::command]
pub async fn page_data(st: St<'_>, id: u64, page: u16) -> Res<PageData> {
    st.eng()?.page_data(id, page)
}

#[tauri::command]
pub async fn doc_info(st: St<'_>, id: u64) -> Res<DocInfo> {
    st.eng()?.doc_info(id)
}

#[tauri::command]
pub async fn search_doc(st: St<'_>, id: u64, query: String, match_case: bool) -> Res<Vec<SearchHit>> {
    if query.trim().is_empty() {
        return Ok(vec![]);
    }
    st.eng()?.search(id, &query, match_case, 500)
}

#[tauri::command]
pub async fn add_annot(st: St<'_>, id: u64, page: u16, spec: AnnotSpec) -> Res<Hist> {
    let eng = st.eng()?;
    let hist = eng.add_annot(id, page, spec.clone())?;
    if let Ok(d) = eng.get(id) {
        let lib = d.lock().lib_id;
        st.db.set_annotated(lib, true);
        if spec.kind == "star" {
            st.db.add_star(lib, page as i64, spec.snippet.as_deref().unwrap_or(""));
        }
    }
    if let Some(w) = st.writer.lock().as_ref() {
        let _ = w.send(id);
    }
    Ok(hist)
}

#[tauri::command]
pub async fn delete_annot(st: St<'_>, id: u64, page: u16, index: u16) -> Res<Hist> {
    let h = st.eng()?.delete_annot(id, page, index)?;
    if let Some(w) = st.writer.lock().as_ref() {
        let _ = w.send(id);
    }
    Ok(h)
}

#[tauri::command]
pub async fn undo_annot(st: St<'_>, id: u64) -> Res<Hist> {
    let h = st.eng()?.undo(id)?;
    if let Some(w) = st.writer.lock().as_ref() {
        let _ = w.send(id);
    }
    Ok(h)
}

#[tauri::command]
pub async fn redo_annot(st: St<'_>, id: u64) -> Res<Hist> {
    let h = st.eng()?.redo(id)?;
    if let Some(w) = st.writer.lock().as_ref() {
        let _ = w.send(id);
    }
    Ok(h)
}

/// Moves the PDF to the Recycle Bin and removes it from the library.
#[tauri::command]
pub async fn delete_pdf(st: St<'_>, path: String) -> Res<()> {
    // Windows' Recycle Bin only accepts plain backslash paths (no "/" and no "\\?\\" prefix)
    let mut clean = path.clone();
    if cfg!(windows) {
        clean = clean.trim_start_matches("\\\\?\\").replace('/', "\\");
    }
    let file = PathBuf::from(&clean);
    if !file.exists() {
        // already gone from disk: just forget it
        st.db.delete_paths(&[path])?;
        return Ok(());
    }
    #[cfg(not(target_os = "android"))]
    trash::delete(&file).map_err(|e| format!("Could not delete the file: {e}"))?;
    #[cfg(target_os = "android")]
    std::fs::remove_file(&file).map_err(|e| format!("Could not delete the file: {e}"))?;
    st.db.delete_paths(&[path])?;
    Ok(())
}

#[tauri::command]
pub async fn list_annots(st: St<'_>, id: u64) -> Res<Vec<AnnotInfo>> {
    let eng = st.eng()?;
    let list = eng.list_annots(id)?;
    if let Ok(d) = eng.get(id) {
        let lib = d.lock().lib_id;
        let stars: Vec<(i64, String)> = list.iter().filter(|a| a.star).map(|a| (a.page as i64, a.contents.trim_start_matches('★').trim().to_string())).collect();
        st.db.sync_stars(lib, &stars);
        st.db.set_annotated(lib, !list.is_empty());
    }
    Ok(list)
}

#[tauri::command]
pub async fn recover_apply(st: St<'_>, id: u64) -> Res<usize> {
    let n = st.eng()?.recover(id)?;
    if n > 0 {
        if let Some(w) = st.writer.lock().as_ref() {
            let _ = w.send(id);
        }
    }
    Ok(n)
}

#[tauri::command]
pub async fn recover_discard(st: St<'_>, path: String) -> Res<()> {
    st.eng()?.discard_recovery(Path::new(&path));
    Ok(())
}

#[tauri::command]
pub async fn cache_info(st: St<'_>) -> Res<CacheInfo> {
    Ok(CacheInfo { thumbnails_bytes: dir_size(&st.thumbs_dir()), backups_bytes: dir_size(&st.recovery_dir()) })
}

#[tauri::command]
pub async fn clear_cache(st: St<'_>, include_backups: bool) -> Res<()> {
    let _ = std::fs::remove_dir_all(st.thumbs_dir());
    let _ = std::fs::create_dir_all(st.thumbs_dir());
    if include_backups {
        // only backups, never pending journals
        if let Ok(rd) = std::fs::read_dir(st.recovery_dir()) {
            for f in rd.flatten() {
                if f.path().extension().map(|e| e == "pdf").unwrap_or(false) {
                    let _ = std::fs::remove_file(f.path());
                }
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn reveal_file(path: String) -> Res<()> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer").arg("/select,").arg(&path).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        let _ = path;
    }
    Ok(())
}
