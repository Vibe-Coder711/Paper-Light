use crate::db::Db;
use crate::engine::Engine;
use parking_lot::Mutex;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::mpsc::Sender;

pub struct AppState {
    pub dir: PathBuf,
    pub db: Db,
    pub engine: Option<Engine>,
    pub engine_error: Option<String>,
    pub nonce: u64,
    pub startup_files: Mutex<Vec<String>>,
    pub watcher: Mutex<Option<notify::RecommendedWatcher>>,
    pub scan_cancel: AtomicBool,
    pub scanning: AtomicBool,
    pub force_close: AtomicBool,
    pub writer: Mutex<Option<Sender<u64>>>,
}

impl AppState {
    pub fn eng(&self) -> Result<&Engine, String> {
        self.engine
            .as_ref()
            .ok_or_else(|| self.engine_error.clone().unwrap_or_else(|| "PDF engine not available".into()))
    }
    pub fn thumbs_dir(&self) -> PathBuf {
        self.dir.join("cache").join("thumbnails")
    }
    pub fn recovery_dir(&self) -> PathBuf {
        self.dir.join("backups").join("annotation-recovery")
    }
    pub fn prefs_path(&self) -> PathBuf {
        self.dir.join("settings").join("preferences.json")
    }
}
