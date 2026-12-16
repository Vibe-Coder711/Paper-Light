//! Background folder scanner + event-driven file watcher (no polling).
use crate::state::AppState;
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::sync::mpsc;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use walkdir::WalkDir;

#[derive(Serialize, Clone)]
pub struct ScanProgress {
    pub found: u64,
    pub dirs: u64,
    pub current: String,
    pub done: bool,
}

const SKIP_DIRS: &[&str] = &[
    "windows", "$recycle.bin", "system volume information", "program files", "program files (x86)", "programdata",
    "appdata", "node_modules", ".git", "$windows.~bt", "$windows.~ws", "recovery", "msocache", "config.msi", "target",
];

fn is_pdf(p: &Path) -> bool {
    p.extension().map(|e| e.to_string_lossy().eq_ignore_ascii_case("pdf")).unwrap_or(false)
}

fn under(p: &Path, list: &[PathBuf]) -> bool {
    list.iter().any(|x| p.starts_with(x))
}

fn mtime_of(m: &std::fs::Metadata) -> i64 {
    m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs() as i64).unwrap_or(0)
}

pub fn drives() -> Vec<String> {
    #[cfg(windows)]
    {
        (b'A'..=b'Z')
            .map(|c| format!("{}:\\", c as char))
            .filter(|p| Path::new(p).exists())
            .collect()
    }
    #[cfg(target_os = "android")]
    {
        vec!["/storage/emulated/0".to_string()]
    }
    #[cfg(all(not(windows), not(target_os = "android")))]
    {
        vec!["/".to_string()]
    }
}

pub fn run_scan(app: &AppHandle, st: &Arc<AppState>, roots: Vec<String>) {
    if st.scanning.swap(true, Ordering::SeqCst) {
        return;
    }
    st.scan_cancel.store(false, Ordering::SeqCst);
    let excludes: Vec<PathBuf> = st.db.roots("exclude").into_iter().map(PathBuf::from).collect();
    let mut found = 0u64;
    let mut dirs = 0u64;
    let mut last_emit = Instant::now();
    for root in roots {
        let root_path = PathBuf::from(&root);
        if !root_path.exists() {
            continue; // disconnected drive: keep its entries, do not delete them
        }
        let existing = st.db.existing_under(&root);
        let mut seen: HashSet<String> = HashSet::new();
        let mut batch: Vec<(String, String, String, i64, i64)> = Vec::new();
        let mut aborted = false;
        let walker = WalkDir::new(&root_path).follow_links(false).into_iter().filter_entry(|en| {
            if en.depth() == 0 {
                return true;
            }
            if en.file_type().is_dir() {
                let name = en.file_name().to_string_lossy().to_lowercase();
                if SKIP_DIRS.contains(&name.as_str()) {
                    return false;
                }
                if under(en.path(), &excludes) {
                    return false;
                }
            }
            true
        });
        for entry in walker {
            if st.scan_cancel.load(Ordering::Relaxed) {
                aborted = true;
                break;
            }
            let entry = match entry {
                Ok(x) => x,
                Err(_) => continue, // permission denied etc.
            };
            if entry.file_type().is_dir() {
                dirs += 1;
            } else if entry.file_type().is_file() && is_pdf(entry.path()) {
                let meta = match entry.metadata() {
                    Ok(m) => m,
                    Err(_) => continue,
                };
                let p = entry.path().to_string_lossy().to_string();
                seen.insert(p.clone());
                found += 1;
                let size = meta.len() as i64;
                let mt = mtime_of(&meta);
                if existing.get(&p).map(|x| *x == (size, mt)).unwrap_or(false) {
                    // unchanged
                } else {
                    let name = entry.file_name().to_string_lossy().to_string();
                    let folder = entry.path().parent().map(|x| x.to_string_lossy().to_string()).unwrap_or_default();
                    batch.push((p, name, folder, size, mt));
                    if batch.len() >= 400 {
                        let _ = st.db.upsert_many(&batch);
                        batch.clear();
                    }
                }
            }
            if last_emit.elapsed() > Duration::from_millis(300) {
                last_emit = Instant::now();
                let _ = app.emit("scan-progress", ScanProgress { found, dirs, current: entry.path().to_string_lossy().to_string(), done: false });
            }
        }
        if !batch.is_empty() {
            let _ = st.db.upsert_many(&batch);
        }
        if !aborted {
            let gone: Vec<String> = existing.keys().filter(|k| !seen.contains(*k) && !under(Path::new(k), &excludes)).cloned().collect();
            if !gone.is_empty() {
                let _ = st.db.delete_paths(&gone);
            }
        }
        if aborted {
            break;
        }
    }
    st.scanning.store(false, Ordering::SeqCst);
    let _ = app.emit("scan-progress", ScanProgress { found, dirs, current: String::new(), done: true });
    let _ = app.emit("library-changed", ());
}

/// Event-driven watching (ReadDirectoryChangesW on Windows). Idle cost is zero.
pub fn restart_watcher(app: &AppHandle, st: &Arc<AppState>, enabled: bool) {
    use notify::{RecursiveMode, Watcher};
    *st.watcher.lock() = None;
    // Android: recursive inotify over the whole phone storage is too heavy; use "Scan now" instead.
    if !enabled || cfg!(target_os = "android") {
        return;
    }
    let (tx, rx) = mpsc::channel::<PathBuf>();
    let mut w = match notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(ev) = res {
            for p in ev.paths {
                if is_pdf(&p) {
                    let _ = tx.send(p);
                }
            }
        }
    }) {
        Ok(w) => w,
        Err(_) => return,
    };
    let mut any = false;
    for r in st.db.roots("include") {
        if Path::new(&r).exists() && w.watch(Path::new(&r), RecursiveMode::Recursive).is_ok() {
            any = true;
        }
    }
    if !any {
        return;
    }
    *st.watcher.lock() = Some(w);
    let st2 = st.clone();
    let app2 = app.clone();
    std::thread::spawn(move || {
        let excludes: Vec<PathBuf> = st2.db.roots("exclude").into_iter().map(PathBuf::from).collect();
        // blocks (zero CPU) until the first event; exits when the watcher is dropped
        while let Ok(first) = rx.recv() {
            let mut set: HashSet<PathBuf> = HashSet::new();
            set.insert(first);
            while let Ok(p) = rx.recv_timeout(Duration::from_millis(800)) {
                set.insert(p);
            }
            let mut upserts = vec![];
            let mut gone = vec![];
            for p in set {
                if under(&p, &excludes) {
                    continue;
                }
                match std::fs::metadata(&p) {
                    Ok(m) if m.is_file() => {
                        let name = p.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
                        let folder = p.parent().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
                        upserts.push((p.to_string_lossy().to_string(), name, folder, m.len() as i64, mtime_of(&m)));
                    }
                    Ok(_) => {}
                    Err(_) => gone.push(p.to_string_lossy().to_string()),
                }
            }
            if !upserts.is_empty() {
                let _ = st2.db.upsert_many(&upserts);
            }
            if !gone.is_empty() {
                let _ = st2.db.delete_paths(&gone);
            }
            let _ = app2.emit("library-changed", ());
        }
    });
}
