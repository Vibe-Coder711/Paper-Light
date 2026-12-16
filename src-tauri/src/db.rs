//! SQLite metadata store: library index, bookmarks, starred sections.
use parking_lot::Mutex;
use rusqlite::{params, params_from_iter, Connection};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

pub struct Db {
    pub conn: Mutex<Connection>,
}

#[derive(Serialize, Clone, Debug)]
pub struct PdfRow {
    pub id: i64,
    pub path: String,
    pub name: String,
    pub folder: String,
    pub size: i64,
    pub mtime: i64,
    pub pages: i64,
    pub last_opened: i64,
    pub last_page: i64,
    pub progress: f64,
    pub favorite: bool,
    pub annotated: bool,
}

#[derive(Deserialize, Default, Debug)]
pub struct Query {
    pub search: Option<String>,
    pub filter: Option<String>, // all | recent | favorites | annotated | reading
    pub folder: Option<String>,
    pub sort: Option<String>, // name | modified | opened | size | added
    pub desc: Option<bool>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

#[derive(Serialize)]
pub struct Bookmark {
    pub id: i64,
    pub pdf_id: i64,
    pub page: i64,
    pub label: String,
    pub name: String,
    pub path: String,
}

#[derive(Serialize)]
pub struct StarRow {
    pub pdf_id: i64,
    pub page: i64,
    pub snippet: String,
    pub name: String,
    pub path: String,
}

#[derive(Serialize)]
pub struct FolderRow {
    pub folder: String,
    pub count: i64,
}

pub fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn like_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_")
}

const COLS: &str = "id,path,name,folder,size,mtime,pages,last_opened,last_page,progress,favorite,annotated";

fn row_to_pdf(r: &rusqlite::Row) -> rusqlite::Result<PdfRow> {
    Ok(PdfRow {
        id: r.get(0)?,
        path: r.get(1)?,
        name: r.get(2)?,
        folder: r.get(3)?,
        size: r.get(4)?,
        mtime: r.get(5)?,
        pages: r.get(6)?,
        last_opened: r.get(7)?,
        last_page: r.get(8)?,
        progress: r.get(9)?,
        favorite: r.get::<_, i64>(10)? != 0,
        annotated: r.get::<_, i64>(11)? != 0,
    })
}

impl Db {
    pub fn open(path: &Path) -> Result<Db, String> {
        let conn = Connection::open(path).map_err(|e| e.to_string())?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;
             CREATE TABLE IF NOT EXISTS roots(path TEXT PRIMARY KEY, kind TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS pdfs(
                id INTEGER PRIMARY KEY, path TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
                folder TEXT NOT NULL, size INTEGER DEFAULT 0, mtime INTEGER DEFAULT 0,
                pages INTEGER DEFAULT 0, last_opened INTEGER DEFAULT 0, last_page INTEGER DEFAULT 0,
                progress REAL DEFAULT 0, favorite INTEGER DEFAULT 0, annotated INTEGER DEFAULT 0,
                thumb TEXT, added INTEGER DEFAULT 0);
             CREATE INDEX IF NOT EXISTS idx_pdfs_folder ON pdfs(folder);
             CREATE INDEX IF NOT EXISTS idx_pdfs_opened ON pdfs(last_opened);
             CREATE TABLE IF NOT EXISTS bookmarks(
                id INTEGER PRIMARY KEY, pdf_id INTEGER NOT NULL REFERENCES pdfs(id) ON DELETE CASCADE,
                page INTEGER NOT NULL, label TEXT DEFAULT '', created INTEGER DEFAULT 0, UNIQUE(pdf_id,page));
             CREATE TABLE IF NOT EXISTS stars(
                id INTEGER PRIMARY KEY, pdf_id INTEGER NOT NULL REFERENCES pdfs(id) ON DELETE CASCADE,
                page INTEGER NOT NULL, snippet TEXT DEFAULT '');",
        )
        .map_err(|e| e.to_string())?;
        Ok(Db { conn: Mutex::new(conn) })
    }

    // ---- roots ----
    pub fn roots(&self, kind: &str) -> Vec<String> {
        let c = self.conn.lock();
        let mut st = match c.prepare("SELECT path FROM roots WHERE kind=?1 ORDER BY path") {
            Ok(s) => s,
            Err(_) => return vec![],
        };
        st.query_map([kind], |r| r.get::<_, String>(0))
            .map(|it| it.filter_map(|x| x.ok()).collect())
            .unwrap_or_default()
    }
    pub fn add_root(&self, path: &str, kind: &str) -> Result<(), String> {
        self.conn
            .lock()
            .execute("INSERT OR REPLACE INTO roots(path,kind) VALUES(?1,?2)", params![path, kind])
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
    pub fn remove_root(&self, path: &str) -> Result<(), String> {
        self.conn
            .lock()
            .execute("DELETE FROM roots WHERE path=?1", params![path])
            .map(|_| ())
            .map_err(|e| e.to_string())
    }

    // ---- pdf rows ----
    pub fn existing_under(&self, prefix: &str) -> HashMap<String, (i64, i64)> {
        let c = self.conn.lock();
        let mut out = HashMap::new();
        let pat = format!("{}%", like_escape(prefix));
        if let Ok(mut st) = c.prepare("SELECT path,size,mtime FROM pdfs WHERE path LIKE ?1 ESCAPE '\\'") {
            if let Ok(it) = st.query_map([pat], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?, r.get::<_, i64>(2)?))) {
                for x in it.flatten() {
                    out.insert(x.0, (x.1, x.2));
                }
            }
        }
        out
    }

    pub fn upsert_many(&self, rows: &[(String, String, String, i64, i64)]) -> Result<(), String> {
        let mut c = self.conn.lock();
        let tx = c.transaction().map_err(|e| e.to_string())?;
        {
            let mut st = tx
                .prepare(
                    "INSERT INTO pdfs(path,name,folder,size,mtime,added) VALUES(?1,?2,?3,?4,?5,?6)
                     ON CONFLICT(path) DO UPDATE SET size=excluded.size, mtime=excluded.mtime",
                )
                .map_err(|e| e.to_string())?;
            let t = now();
            for r in rows {
                st.execute(params![r.0, r.1, r.2, r.3, r.4, t]).map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn delete_paths(&self, paths: &[String]) -> Result<(), String> {
        let mut c = self.conn.lock();
        let tx = c.transaction().map_err(|e| e.to_string())?;
        {
            let mut st = tx.prepare("DELETE FROM pdfs WHERE path=?1").map_err(|e| e.to_string())?;
            for p in paths {
                st.execute([p]).map_err(|e| e.to_string())?;
            }
        }
        tx.commit().map_err(|e| e.to_string())
    }

    /// Get (or create) the row for any file path, e.g. one opened from Explorer.
    pub fn ensure_pdf(&self, path: &Path) -> Result<PdfRow, String> {
        let p = path.to_string_lossy().to_string();
        let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
        let name = path.file_name().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        let folder = path.parent().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        let mtime = meta
            .modified()
            .ok()
            .and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        self.upsert_many(&[(p.clone(), name, folder, meta.len() as i64, mtime)])?;
        self.by_path(&p).ok_or_else(|| "row missing".to_string())
    }

    pub fn by_path(&self, path: &str) -> Option<PdfRow> {
        let c = self.conn.lock();
        c.query_row(&format!("SELECT {COLS} FROM pdfs WHERE path=?1"), [path], row_to_pdf).ok()
    }
    pub fn by_id(&self, id: i64) -> Option<PdfRow> {
        let c = self.conn.lock();
        c.query_row(&format!("SELECT {COLS} FROM pdfs WHERE id=?1"), [id], row_to_pdf).ok()
    }

    pub fn query(&self, q: &Query) -> Result<(Vec<PdfRow>, i64), String> {
        let mut wh: Vec<String> = vec!["1=1".into()];
        let mut args: Vec<String> = vec![];
        if let Some(s) = q.search.as_ref().map(|s| s.trim().to_lowercase()).filter(|s| !s.is_empty()) {
            for term in s.split_whitespace() {
                wh.push("(lower(name) LIKE ? ESCAPE '\\' OR lower(folder) LIKE ? ESCAPE '\\')".into());
                let pat = format!("%{}%", like_escape(term));
                args.push(pat.clone());
                args.push(pat);
            }
        }
        match q.filter.as_deref().unwrap_or("all") {
            "recent" => wh.push("last_opened>0".into()),
            "favorites" => wh.push("favorite=1".into()),
            "annotated" => wh.push("annotated=1".into()),
            "reading" => wh.push("progress>0 AND progress<0.98".into()),
            _ => {}
        }
        if let Some(f) = q.folder.as_ref().filter(|f| !f.is_empty()) {
            wh.push("(folder=? OR folder LIKE ? ESCAPE '\\')".into());
            args.push(f.clone());
            let sep = if f.contains('\\') { "\\" } else { "/" };
            args.push(format!("{}%", like_escape(&format!("{}{}", f.trim_end_matches(['\\', '/']), sep))));
        }
        let order = match q.sort.as_deref().unwrap_or("name") {
            "modified" => "mtime",
            "opened" => "last_opened",
            "size" => "size",
            "added" => "added",
            _ => "lower(name)",
        };
        let dir = if q.desc.unwrap_or(false) { "DESC" } else { "ASC" };
        let where_sql = wh.join(" AND ");
        let c = self.conn.lock();
        let total: i64 = c
            .query_row(&format!("SELECT COUNT(*) FROM pdfs WHERE {where_sql}"), params_from_iter(args.iter()), |r| r.get(0))
            .map_err(|e| e.to_string())?;
        let sql = format!(
            "SELECT {COLS} FROM pdfs WHERE {where_sql} ORDER BY {order} {dir} LIMIT {} OFFSET {}",
            q.limit.unwrap_or(500).clamp(1, 5000),
            q.offset.unwrap_or(0).max(0)
        );
        let mut st = c.prepare(&sql).map_err(|e| e.to_string())?;
        let rows = st
            .query_map(params_from_iter(args.iter()), row_to_pdf)
            .map_err(|e| e.to_string())?
            .filter_map(|x| x.ok())
            .collect();
        Ok((rows, total))
    }

    pub fn folders(&self) -> Vec<FolderRow> {
        let c = self.conn.lock();
        let mut st = match c.prepare("SELECT folder, COUNT(*) FROM pdfs GROUP BY folder ORDER BY folder") {
            Ok(s) => s,
            Err(_) => return vec![],
        };
        st.query_map([], |r| Ok(FolderRow { folder: r.get(0)?, count: r.get(1)? }))
            .map(|it| it.filter_map(|x| x.ok()).collect())
            .unwrap_or_default()
    }

    pub fn mark_opened(&self, id: i64) {
        let _ = self.conn.lock().execute("UPDATE pdfs SET last_opened=?1 WHERE id=?2", params![now(), id]);
    }
    pub fn set_favorite(&self, id: i64, fav: bool) {
        let _ = self.conn.lock().execute("UPDATE pdfs SET favorite=?1 WHERE id=?2", params![fav as i64, id]);
    }
    pub fn set_progress(&self, id: i64, page: i64, pages: i64) {
        let prog = if pages > 1 { (page + 1) as f64 / pages as f64 } else if pages == 1 { 1.0 } else { 0.0 };
        let _ = self.conn.lock().execute(
            "UPDATE pdfs SET last_page=?1, pages=?2, progress=?3 WHERE id=?4",
            params![page, pages, prog, id],
        );
    }
    pub fn set_pages(&self, id: i64, pages: i64) {
        let _ = self.conn.lock().execute("UPDATE pdfs SET pages=?1 WHERE id=?2", params![pages, id]);
    }
    pub fn set_annotated(&self, id: i64, v: bool) {
        let _ = self.conn.lock().execute("UPDATE pdfs SET annotated=?1 WHERE id=?2", params![v as i64, id]);
    }
    pub fn refresh_file_meta(&self, id: i64, path: &Path) {
        if let Ok(m) = std::fs::metadata(path) {
            let mtime = m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);
            let _ = self
                .conn
                .lock()
                .execute("UPDATE pdfs SET size=?1, mtime=?2 WHERE id=?3", params![m.len() as i64, mtime, id]);
        }
    }

    // ---- bookmarks ----
    pub fn toggle_bookmark(&self, pdf_id: i64, page: i64, label: &str) -> bool {
        let c = self.conn.lock();
        let exists: i64 = c
            .query_row("SELECT COUNT(*) FROM bookmarks WHERE pdf_id=?1 AND page=?2", params![pdf_id, page], |r| r.get(0))
            .unwrap_or(0);
        if exists > 0 {
            let _ = c.execute("DELETE FROM bookmarks WHERE pdf_id=?1 AND page=?2", params![pdf_id, page]);
            false
        } else {
            let _ = c.execute(
                "INSERT INTO bookmarks(pdf_id,page,label,created) VALUES(?1,?2,?3,?4)",
                params![pdf_id, page, label, now()],
            );
            true
        }
    }
    pub fn bookmarks(&self, pdf_id: Option<i64>) -> Vec<Bookmark> {
        let c = self.conn.lock();
        let sql = "SELECT b.id,b.pdf_id,b.page,b.label,p.name,p.path FROM bookmarks b JOIN pdfs p ON p.id=b.pdf_id
                   WHERE (?1 IS NULL OR b.pdf_id=?1) ORDER BY p.name, b.page";
        let mut st = match c.prepare(sql) {
            Ok(s) => s,
            Err(_) => return vec![],
        };
        st.query_map([pdf_id], |r| {
            Ok(Bookmark { id: r.get(0)?, pdf_id: r.get(1)?, page: r.get(2)?, label: r.get(3)?, name: r.get(4)?, path: r.get(5)? })
        })
        .map(|it| it.filter_map(|x| x.ok()).collect())
        .unwrap_or_default()
    }

    // ---- stars ----
    pub fn sync_stars(&self, pdf_id: i64, items: &[(i64, String)]) {
        let mut c = self.conn.lock();
        let tx = match c.transaction() {
            Ok(t) => t,
            Err(_) => return,
        };
        let _ = tx.execute("DELETE FROM stars WHERE pdf_id=?1", [pdf_id]);
        for (page, snip) in items {
            let _ = tx.execute("INSERT INTO stars(pdf_id,page,snippet) VALUES(?1,?2,?3)", params![pdf_id, page, snip]);
        }
        let _ = tx.commit();
    }
    pub fn add_star(&self, pdf_id: i64, page: i64, snippet: &str) {
        let _ = self
            .conn
            .lock()
            .execute("INSERT INTO stars(pdf_id,page,snippet) VALUES(?1,?2,?3)", params![pdf_id, page, snippet]);
    }
    pub fn stars(&self) -> Vec<StarRow> {
        let c = self.conn.lock();
        let mut st = match c.prepare(
            "SELECT s.pdf_id,s.page,s.snippet,p.name,p.path FROM stars s JOIN pdfs p ON p.id=s.pdf_id ORDER BY p.name,s.page",
        ) {
            Ok(s) => s,
            Err(_) => return vec![],
        };
        st.query_map([], |r| Ok(StarRow { pdf_id: r.get(0)?, page: r.get(1)?, snippet: r.get(2)?, name: r.get(3)?, path: r.get(4)? }))
            .map(|it| it.filter_map(|x| x.ok()).collect())
            .unwrap_or_default()
    }
}
