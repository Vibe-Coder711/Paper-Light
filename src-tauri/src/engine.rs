//! PDF engine: PDFium wrapper that keeps documents open, renders pages,
//! reads text, writes standard PDF annotations and saves them safely.
use image::codecs::jpeg::JpegEncoder;
use parking_lot::Mutex;
use pdfium_render::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

fn e<T: std::fmt::Display>(x: T) -> String {
    x.to_string()
}

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
pub struct AnnotSpec {
    pub kind: String, // highlight | underline | strike | star | note | pen | rect | circle
    pub color: [u8; 3],
    pub quads: Option<Vec<[f32; 4]>>,       // view-space l,b,r,t (points, y up)
    pub strokes: Option<Vec<Vec<[f32; 2]>>>, // pen strokes, view-space points
    pub width: Option<f32>,
    pub rect: Option<[f32; 4]>, // l,b,r,t for rect/circle
    pub point: Option<[f32; 2]>, // note position
    pub text: Option<String>,
    pub snippet: Option<String>,
}

#[derive(Serialize, Clone, Debug)]
pub struct PageData {
    pub origin: [f32; 2],
    pub size: [f32; 2],
    pub rotation: u8,
    pub text: String,
    pub boxes: Vec<f32>, // 4 floats per char: l,b,r,t (view space)
}

#[derive(Serialize, Clone, Debug)]
pub struct AnnotInfo {
    pub page: u16,
    pub index: u16,
    pub kind: String,
    pub contents: String,
    pub snippet: String,
    pub rect: [f32; 4],
    pub star: bool,
}

#[derive(Serialize, Clone, Debug)]
pub struct SearchHit {
    pub page: u16,
    pub rects: Vec<[f32; 4]>,
}

#[derive(Serialize, Clone, Debug)]
pub struct OpenInfo {
    pub id: u64,
    pub pages: u16,
    pub sizes: Vec<[f32; 2]>,
    pub title: String,
    pub encrypted: bool,
    pub read_only: Option<String>,
    pub has_recovery: bool,
}

#[derive(Serialize, Clone, Debug)]
pub struct DocInfo {
    pub title: String,
    pub author: String,
    pub subject: String,
    pub producer: String,
    pub created: String,
    pub pages: u16,
    pub size: u64,
    pub path: String,
}

#[derive(Serialize, Clone, Debug, Default)]
pub struct Hist {
    pub undo: usize,
    pub redo: usize,
    pub page: Option<u16>,
}

pub struct Doc {
    pub id: u64,
    pub path: PathBuf,
    pub lib_id: i64,
    pub pdf: PdfDocument<'static>,
    pub password: Option<&'static str>,
    pub encrypted: bool,
    pub dirty: bool,
    pub backed_up: bool,
    pub touched: HashSet<u16>,
    pub journal: Vec<(u16, AnnotSpec)>,
    pub annots_cache: Option<Vec<AnnotInfo>>,
    pub undo: Vec<(u16, AnnotSpec)>,
    pub redo: Vec<(u16, AnnotSpec)>,
    pub held_tmp: Option<PathBuf>,
    pub tmp_seq: u64,
}

pub struct Engine {
    pub pdfium: &'static Pdfium,
    docs: Mutex<HashMap<u64, Arc<Mutex<Doc>>>>,
    next: AtomicU64,
    pub search_gen: AtomicU64,
    pub recovery_dir: PathBuf,
}

fn origin_of(page: &PdfPage) -> (f32, f32) {
    match page.boundaries().bounding() {
        Ok(b) => (b.bounds.left().value, b.bounds.bottom().value),
        Err(_) => (0.0, 0.0),
    }
}

fn rotation_of(page: &PdfPage) -> u8 {
    match page.rotation() {
        Ok(PdfPageRenderRotation::None) => 0,
        Ok(PdfPageRenderRotation::Degrees90) => 1,
        Ok(PdfPageRenderRotation::Degrees180) => 2,
        Ok(PdfPageRenderRotation::Degrees270) => 3,
        Err(_) => 0,
    }
}

fn hash_path(p: &Path) -> String {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    p.to_string_lossy().to_lowercase().hash(&mut h);
    format!("{:016x}", h.finish())
}

impl Engine {
    pub fn new(lib_path: &Path, recovery_dir: PathBuf) -> Result<Engine, String> {
        let bindings = Pdfium::bind_to_library(lib_path).map_err(|x| format!("Cannot load PDFium at {}: {}", lib_path.display(), x))?;
        let pdfium: &'static Pdfium = Box::leak(Box::new(Pdfium::new(bindings)));
        let _ = fs::create_dir_all(&recovery_dir);
        Ok(Engine { pdfium, docs: Mutex::new(HashMap::new()), next: AtomicU64::new(1), search_gen: AtomicU64::new(0), recovery_dir })
    }

    fn journal_path(&self, path: &Path) -> PathBuf {
        self.recovery_dir.join(format!("{}.journal.json", hash_path(path)))
    }

    pub fn get(&self, id: u64) -> Result<Arc<Mutex<Doc>>, String> {
        self.docs.lock().get(&id).cloned().ok_or_else(|| "Document is not open".to_string())
    }

    pub fn all_docs(&self) -> Vec<Arc<Mutex<Doc>>> {
        self.docs.lock().values().cloned().collect()
    }

    pub fn open(&self, path: &Path, password: Option<&str>, lib_id: i64) -> Result<OpenInfo, String> {
        let pw: Option<&'static str> = password.filter(|p| !p.is_empty()).map(|p| &*Box::leak(p.to_string().into_boxed_str()));
        let pdf = match self.pdfium.load_pdf_from_file(path, pw) {
            Ok(d) => d,
            Err(PdfiumError::PdfiumLibraryInternalError(PdfiumInternalError::PasswordError)) => {
                return Err(if pw.is_some() { "PASSWORD_WRONG".into() } else { "PASSWORD_REQUIRED".into() });
            }
            Err(PdfiumError::PdfiumLibraryInternalError(PdfiumInternalError::FormatError)) => {
                return Err("This file is damaged or is not a valid PDF.".into());
            }
            Err(PdfiumError::IoError(x)) => return Err(format!("Cannot read the file: {x}")),
            Err(x) => return Err(format!("Cannot open this PDF: {x}")),
        };
        let encrypted = !matches!(pdf.permissions().security_handler_revision(), Ok(PdfSecurityHandlerRevision::Unprotected));
        let n = pdf.pages().len();
        let mut sizes = Vec::with_capacity(n as usize);
        for i in 0..n {
            match pdf.pages().page_size(i) {
                Ok(r) => sizes.push([r.width().value, r.height().value]),
                Err(_) => sizes.push([595.0, 842.0]),
            }
        }
        let title = pdf
            .metadata()
            .get(PdfDocumentMetadataTagType::Title)
            .map(|t| t.value().to_string())
            .filter(|t| !t.trim().is_empty())
            .unwrap_or_default();
        let read_only = if encrypted {
            Some("This PDF is password protected, so annotations are turned off to avoid removing its protection.".to_string())
        } else if fs::metadata(path).map(|m| m.permissions().readonly()).unwrap_or(false) {
            Some("This file is read-only, so annotations cannot be saved.".to_string())
        } else {
            None
        };
        let id = self.next.fetch_add(1, Ordering::SeqCst);
        let has_recovery = self.journal_path(path).exists();
        let doc = Doc {
            id,
            path: path.to_path_buf(),
            lib_id,
            pdf,
            password: pw,
            encrypted,
            dirty: false,
            backed_up: false,
            touched: HashSet::new(),
            journal: vec![],
            annots_cache: None,
            undo: vec![],
            redo: vec![],
            held_tmp: None,
            tmp_seq: 0,
        };
        self.docs.lock().insert(id, Arc::new(Mutex::new(doc)));
        Ok(OpenInfo { id, pages: n, sizes, title, encrypted, read_only, has_recovery })
    }

    pub fn close(&self, id: u64) -> Result<(), String> {
        let d = self.get(id)?;
        let res = save(self, &mut d.lock());
        self.docs.lock().remove(&id);
        res.map(|_| ())
    }

    pub fn render_jpeg(&self, id: u64, page: u16, width: i32) -> Result<Vec<u8>, String> {
        let d = self.get(id)?;
        let doc = d.lock();
        let p = doc.pdf.pages().get(page).map_err(e)?;
        let cfg = PdfRenderConfig::new().set_target_width(width.clamp(32, 4000)).render_form_data(true);
        let bmp = p.render_with_config(&cfg).map_err(e)?;
        let img = bmp.as_image().into_rgb8();
        let mut out = Vec::with_capacity(160_000);
        JpegEncoder::new_with_quality(&mut out, if cfg!(target_os = "android") { 78 } else { 86 }).encode_image(&img).map_err(e)?;
        Ok(out)
    }

    /// Render the first page of any file (not necessarily open) as a JPEG thumbnail.
    pub fn thumbnail(&self, path: &Path, width: i32) -> Result<(Vec<u8>, u16), String> {
        let doc = self.pdfium.load_pdf_from_file(path, None).map_err(e)?;
        let n = doc.pages().len();
        let p = doc.pages().get(0).map_err(e)?;
        let cfg = PdfRenderConfig::new().set_target_width(width);
        let img = p.render_with_config(&cfg).map_err(e)?.as_image().into_rgb8();
        let mut out = Vec::new();
        JpegEncoder::new_with_quality(&mut out, 80).encode_image(&img).map_err(e)?;
        Ok((out, n))
    }

    pub fn page_data(&self, id: u64, page: u16) -> Result<PageData, String> {
        let d = self.get(id)?;
        let doc = d.lock();
        let p = doc.pdf.pages().get(page).map_err(e)?;
        let (ox, oy) = origin_of(&p);
        let size = p.page_size();
        let mut text = String::new();
        let mut boxes: Vec<f32> = Vec::new();
        if let Ok(t) = p.text() {
            let chars = t.chars();
            for c in chars.iter() {
                let ch = c.unicode_char().unwrap_or(' ');
                text.push(ch);
                match c.loose_bounds() {
                    Ok(b) => {
                        boxes.push(b.left().value - ox);
                        boxes.push(b.bottom().value - oy);
                        boxes.push(b.right().value - ox);
                        boxes.push(b.top().value - oy);
                    }
                    Err(_) => boxes.extend_from_slice(&[0.0, 0.0, 0.0, 0.0]),
                }
            }
        }
        Ok(PageData { origin: [ox, oy], size: [size.width().value, size.height().value], rotation: rotation_of(&p), text, boxes })
    }

    /// Just the text of a page (much faster than page_data, which also measures every letter).
    pub fn page_text(&self, id: u64, page: u16) -> Result<String, String> {
        let d = self.get(id)?;
        let doc = d.lock();
        let p = doc.pdf.pages().get(page).map_err(e)?;
        Ok(p.text().map(|t| t.all()).unwrap_or_default())
    }

    pub fn doc_info(&self, id: u64) -> Result<DocInfo, String> {
        let d = self.get(id)?;
        let doc = d.lock();
        let m = doc.pdf.metadata();
        let g = |t: PdfDocumentMetadataTagType| m.get(t).map(|x| x.value().to_string()).unwrap_or_default();
        Ok(DocInfo {
            title: g(PdfDocumentMetadataTagType::Title),
            author: g(PdfDocumentMetadataTagType::Author),
            subject: g(PdfDocumentMetadataTagType::Subject),
            producer: g(PdfDocumentMetadataTagType::Producer),
            created: g(PdfDocumentMetadataTagType::CreationDate),
            pages: doc.pdf.pages().len(),
            size: fs::metadata(&doc.path).map(|m| m.len()).unwrap_or(0),
            path: doc.path.to_string_lossy().to_string(),
        })
    }

    pub fn search(&self, id: u64, query: &str, match_case: bool, max_hits: usize) -> Result<Vec<SearchHit>, String> {
        let my = self.search_gen.fetch_add(1, Ordering::SeqCst) + 1;
        let d = self.get(id)?;
        let mut hits = Vec::new();
        let n = d.lock().pdf.pages().len();
        let opts = PdfSearchOptions::new().match_case(match_case);
        for i in 0..n {
            if self.search_gen.load(Ordering::SeqCst) != my {
                return Err("cancelled".into());
            }
            let doc = d.lock(); // lock per page so reading/rendering is not starved
            let p = match doc.pdf.pages().get(i) {
                Ok(p) => p,
                Err(_) => continue,
            };
            let (ox, oy) = origin_of(&p);
            let t = match p.text() {
                Ok(t) => t,
                Err(_) => continue,
            };
            let s = match t.search(query, &opts) {
                Ok(s) => s,
                Err(_) => continue,
            };
            for segs in s.iter(PdfSearchDirection::SearchForward) {
                let mut rects = Vec::new();
                for seg in segs.iter() {
                    let b = seg.bounds();
                    rects.push([b.left().value - ox, b.bottom().value - oy, b.right().value - ox, b.top().value - oy]);
                }
                hits.push(SearchHit { page: i, rects });
                if hits.len() >= max_hits {
                    return Ok(hits);
                }
            }
        }
        Ok(hits)
    }

    // ---------- annotations ----------
    fn write_journal(&self, doc: &Doc) {
        let jp = self.journal_path(&doc.path);
        if doc.journal.is_empty() {
            let _ = fs::remove_file(jp);
        } else {
            let _ = fs::create_dir_all(&self.recovery_dir);
            if let Ok(s) = serde_json::to_string(&doc.journal) {
                let _ = fs::write(jp, s);
            }
        }
    }

    fn hist(doc: &Doc, page: Option<u16>) -> Hist {
        Hist { undo: doc.undo.len(), redo: doc.redo.len(), page }
    }

    pub fn add_annot(&self, id: u64, page: u16, spec: AnnotSpec) -> Result<Hist, String> {
        let d = self.get(id)?;
        let mut doc = d.lock();
        if doc.encrypted {
            return Err("Annotations are turned off for password-protected PDFs.".into());
        }
        if fs::metadata(&doc.path).map(|m| m.permissions().readonly()).unwrap_or(false) {
            return Err("This file is read-only, so annotations cannot be saved.".into());
        }
        apply_spec(&doc.pdf, page, &spec)?;
        doc.undo.push((page, spec.clone()));
        doc.redo.clear();
        doc.journal.push((page, spec));
        doc.touched.insert(page);
        doc.dirty = true;
        doc.annots_cache = None;
        self.write_journal(&doc);
        Ok(Self::hist(&doc, Some(page)))
    }

    pub fn undo(&self, id: u64) -> Result<Hist, String> {
        let d = self.get(id)?;
        let mut doc = d.lock();
        let Some((page, spec)) = doc.undo.pop() else { return Ok(Self::hist(&doc, None)) };
        {
            let mut p = doc.pdf.pages().get(page).map_err(e)?;
            let n = p.annotations().len();
            if n == 0 {
                return Err("Nothing to undo on that page".into());
            }
            let a = p.annotations().get(n - 1).map_err(e)?;
            p.annotations_mut().delete_annotation(a).map_err(e)?;
        }
        if let Some(pos) = doc.journal.iter().rposition(|(pg, _)| *pg == page) {
            doc.journal.remove(pos);
        }
        doc.redo.push((page, spec));
        doc.touched.insert(page);
        doc.dirty = true;
        doc.annots_cache = None;
        self.write_journal(&doc);
        Ok(Self::hist(&doc, Some(page)))
    }

    pub fn redo(&self, id: u64) -> Result<Hist, String> {
        let d = self.get(id)?;
        let mut doc = d.lock();
        let Some((page, spec)) = doc.redo.pop() else { return Ok(Self::hist(&doc, None)) };
        apply_spec(&doc.pdf, page, &spec)?;
        doc.undo.push((page, spec.clone()));
        doc.journal.push((page, spec));
        doc.touched.insert(page);
        doc.dirty = true;
        doc.annots_cache = None;
        self.write_journal(&doc);
        Ok(Self::hist(&doc, Some(page)))
    }

    pub fn delete_annot(&self, id: u64, page: u16, index: u16) -> Result<Hist, String> {
        let d = self.get(id)?;
        let mut doc = d.lock();
        if doc.encrypted {
            return Err("Annotations are turned off for password-protected PDFs.".into());
        }
        {
            let mut p = doc.pdf.pages().get(page).map_err(e)?;
            let a = p.annotations().get(index as usize).map_err(e)?;
            p.annotations_mut().delete_annotation(a).map_err(e)?;
        }
        // indexes changed: the undo history is no longer reliable
        doc.undo.clear();
        doc.redo.clear();
        doc.touched.insert(page);
        doc.dirty = true;
        doc.annots_cache = None;
        Ok(Self::hist(&doc, Some(page)))
    }

    pub fn list_annots(&self, id: u64) -> Result<Vec<AnnotInfo>, String> {
        let d = self.get(id)?;
        let mut doc = d.lock();
        if let Some(c) = &doc.annots_cache {
            return Ok(c.clone());
        }
        let mut out = Vec::new();
        let n = doc.pdf.pages().len();
        for pi in 0..n {
            let page = match doc.pdf.pages().get(pi) {
                Ok(p) => p,
                Err(_) => continue,
            };
            if page.annotations().len() == 0 {
                continue;
            }
            let (ox, oy) = origin_of(&page);
            for (idx, a) in page.annotations().iter().enumerate() {
                let kind = match a.annotation_type() {
                    PdfPageAnnotationType::Highlight => "highlight",
                    PdfPageAnnotationType::Underline => "underline",
                    PdfPageAnnotationType::Strikeout => "strike",
                    PdfPageAnnotationType::Ink => "pen",
                    PdfPageAnnotationType::Text => "note",
                    PdfPageAnnotationType::Square => "rect",
                    PdfPageAnnotationType::Circle => "circle",
                    PdfPageAnnotationType::Stamp => "stamp",
                    PdfPageAnnotationType::FreeText => "text",
                    _ => continue,
                };
                let b = match a.bounds() {
                    Ok(b) => b,
                    Err(_) => continue,
                };
                let rect = [b.left().value - ox, b.bottom().value - oy, b.right().value - ox, b.top().value - oy];
                let contents = a.contents().unwrap_or_default();
                let star = contents.starts_with('★');
                let mut snippet = String::new();
                if matches!(kind, "highlight" | "underline" | "strike") {
                    if let Ok(t) = page.text() {
                        snippet = t.inside_rect(b).trim().chars().take(140).collect();
                    }
                }
                out.push(AnnotInfo {
                    page: pi,
                    index: idx as u16,
                    kind: if star { "star".into() } else { kind.into() },
                    contents,
                    snippet,
                    rect,
                    star,
                });
            }
        }
        doc.annots_cache = Some(out.clone());
        Ok(out)
    }

    pub fn recover(&self, id: u64) -> Result<usize, String> {
        let d = self.get(id)?;
        let mut doc = d.lock();
        let jp = self.journal_path(&doc.path);
        let raw = fs::read_to_string(&jp).map_err(e)?;
        let items: Vec<(u16, AnnotSpec)> = serde_json::from_str(&raw).map_err(e)?;
        let mut n = 0;
        for (page, spec) in items {
            if apply_spec(&doc.pdf, page, &spec).is_ok() {
                doc.journal.push((page, spec));
                doc.touched.insert(page);
                n += 1;
            }
        }
        doc.dirty = n > 0;
        doc.annots_cache = None;
        Ok(n)
    }

    pub fn discard_recovery(&self, path: &Path) {
        let _ = fs::remove_file(self.journal_path(path));
    }

    pub fn save_doc(&self, id: u64) -> Result<bool, String> {
        let d = self.get(id)?;
        let mut doc = d.lock();
        save(self, &mut doc)
    }
}

fn apply_spec(pdf: &PdfDocument<'static>, pageno: u16, spec: &AnnotSpec) -> Result<(), String> {
    let mut page = pdf.pages().get(pageno).map_err(e)?;
    let (ox, oy) = origin_of(&page);
    // Highlights and stars are drawn as a soft, light tint (the PDF multiplies it over the text).
    let soft = matches!(spec.kind.as_str(), "highlight" | "star");
    let mix = |c: u8| -> u8 { if soft { (c as f32 + (255.0 - c as f32) * 0.58).round() as u8 } else { c } };
    let col = PdfColor::new(mix(spec.color[0]), mix(spec.color[1]), mix(spec.color[2]), 255);
    let creator = "Paperlight";
    match spec.kind.as_str() {
        "highlight" | "underline" | "strike" | "star" => {
            let quads = spec.quads.clone().unwrap_or_default();
            if quads.is_empty() {
                return Err("Nothing selected".into());
            }
            let l = quads.iter().map(|q| q[0]).fold(f32::MAX, f32::min) + ox;
            let b = quads.iter().map(|q| q[1]).fold(f32::MAX, f32::min) + oy;
            let r = quads.iter().map(|q| q[2]).fold(f32::MIN, f32::max) + ox;
            let t = quads.iter().map(|q| q[3]).fold(f32::MIN, f32::max) + oy;
            let bounds = PdfRect::new_from_values(b, l, t, r);
            let qp: Vec<PdfQuadPoints> = quads
                .iter()
                .map(|q| PdfQuadPoints::new_from_values(q[0] + ox, q[1] + oy, q[2] + ox, q[1] + oy, q[0] + ox, q[3] + oy, q[2] + ox, q[3] + oy))
                .collect();
            let star = spec.kind == "star";
            let contents = if star { Some(format!("★ {}", spec.snippet.clone().unwrap_or_default())) } else { None };
            macro_rules! fill {
                ($a:expr) => {{
                    let a = &mut $a;
                    a.set_stroke_color(col).map_err(e)?;
                    a.set_bounds(bounds).map_err(e)?;
                    for q in qp.iter() {
                        a.attachment_points_mut().create_attachment_point_at_end(*q).map_err(e)?;
                    }
                    if let Some(c) = &contents {
                        a.set_contents(c).map_err(e)?;
                    }
                    let _ = a.set_creator(creator);
                }};
            }
            match spec.kind.as_str() {
                "underline" => {
                    let mut a = page.annotations_mut().create_underline_annotation().map_err(e)?;
                    fill!(a);
                }
                "strike" => {
                    let mut a = page.annotations_mut().create_strikeout_annotation().map_err(e)?;
                    fill!(a);
                }
                _ => {
                    let mut a = page.annotations_mut().create_highlight_annotation().map_err(e)?;
                    fill!(a);
                }
            }
        }
        "note" => {
            let pt = spec.point.ok_or("No position")?;
            let text = spec.text.clone().unwrap_or_default();
            let mut a = page.annotations_mut().create_text_annotation(&text).map_err(e)?;
            let x = pt[0] + ox;
            let y = pt[1] + oy;
            a.set_bounds(PdfRect::new_from_values(y - 20.0, x, y, x + 20.0)).map_err(e)?;
            let _ = a.set_stroke_color(col);
            let _ = a.set_creator(creator);
        }
        "pen" | "rect" | "circle" => {
            let w = spec.width.unwrap_or(2.0).clamp(0.5, 40.0);
            let stroke = Some(col);
            let width = Some(PdfPoints::new(w));
            let (mut l, mut b, mut r, mut t) = (f32::MAX, f32::MAX, f32::MIN, f32::MIN);
            let mut objs: Vec<PdfPagePathObject> = Vec::new();
            if spec.kind == "pen" {
                let strokes = spec.strokes.clone().unwrap_or_default();
                for s in strokes.iter().filter(|s| !s.is_empty()) {
                    let first = s[0];
                    let mut p = PdfPagePathObject::new(pdf, PdfPoints::new(first[0] + ox), PdfPoints::new(first[1] + oy), stroke, width, None).map_err(e)?;
                    for pt in s.iter().skip(1) {
                        p.line_to(PdfPoints::new(pt[0] + ox), PdfPoints::new(pt[1] + oy)).map_err(e)?;
                    }
                    if s.len() == 1 {
                        p.line_to(PdfPoints::new(first[0] + ox + 0.1), PdfPoints::new(first[1] + oy)).map_err(e)?;
                    }
                    let _ = p.set_line_cap(PdfPageObjectLineCap::Round);
                    let _ = p.set_line_join(PdfPageObjectLineJoin::Round);
                    for pt in s {
                        l = l.min(pt[0] + ox);
                        r = r.max(pt[0] + ox);
                        b = b.min(pt[1] + oy);
                        t = t.max(pt[1] + oy);
                    }
                    objs.push(p);
                }
                if objs.is_empty() {
                    return Err("Empty stroke".into());
                }
            } else {
                let rc = spec.rect.ok_or("No shape")?;
                l = rc[0] + ox;
                b = rc[1] + oy;
                r = rc[2] + ox;
                t = rc[3] + oy;
                let rect = PdfRect::new_from_values(b, l, t, r);
                let p = if spec.kind == "rect" {
                    PdfPagePathObject::new_rect(pdf, rect, stroke, width, None).map_err(e)?
                } else {
                    PdfPagePathObject::new_ellipse(pdf, rect, stroke, width, None).map_err(e)?
                };
                objs.push(p);
            }
            let pad = w + 1.0;
            let mut a = page.annotations_mut().create_ink_annotation().map_err(e)?;
            a.set_bounds(PdfRect::new_from_values(b - pad, l - pad, t + pad, r + pad)).map_err(e)?;
            for o in objs {
                a.objects_mut().add_path_object(o).map_err(e)?;
            }
            let _ = a.set_creator(creator);
        }
        other => return Err(format!("Unknown annotation type: {other}")),
    }
    Ok(())
}

fn annot_count(pdf: &PdfDocument<'static>, page: u16) -> Option<usize> {
    pdf.pages().get(page).ok().map(|p| p.annotations().len())
}

fn backup_original(eng: &Engine, path: &Path) -> Result<(), String> {
    let _ = fs::create_dir_all(&eng.recovery_dir);
    let stamp = crate::db::now();
    let stem = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "document".into());
    let h = hash_path(path);
    let dest = eng.recovery_dir.join(format!("{h}-{stamp}-{stem}.pdf"));
    fs::copy(path, &dest).map_err(|x| format!("Could not create a backup before saving: {x}"))?;
    // keep only the 3 newest backups per file
    let mut mine: Vec<PathBuf> = fs::read_dir(&eng.recovery_dir)
        .map(|rd| rd.filter_map(|x| x.ok()).map(|x| x.path()).filter(|p| p.file_name().map(|n| n.to_string_lossy().starts_with(&format!("{h}-"))).unwrap_or(false) && p.extension().map(|x| x == "pdf").unwrap_or(false)).collect())
        .unwrap_or_default();
    mine.sort();
    while mine.len() > 3 {
        let old = mine.remove(0);
        let _ = fs::remove_file(old);
    }
    Ok(())
}

/// Save pending annotation changes into the ORIGINAL pdf file (temp file -> verify -> replace -> reload).
/// Returns Ok(true) when something was written.
pub fn save(eng: &Engine, doc: &mut Doc) -> Result<bool, String> {
    if !doc.dirty {
        return Ok(false);
    }
    let path = doc.path.clone();
    let meta = fs::metadata(&path).map_err(|x| format!("The file is missing or unreachable: {x}"))?;
    if meta.permissions().readonly() {
        return Err("This file is read-only. Your annotations are kept in the recovery queue.".into());
    }
    if !doc.backed_up {
        backup_original(eng, &path)?;
        doc.backed_up = true;
    }
    doc.tmp_seq += 1;
    let mut tmp_name = path.file_name().map(|s| s.to_os_string()).unwrap_or_default();
    tmp_name.push(format!(".paperlight-tmp{}", doc.tmp_seq));
    let tmp = path.with_file_name(tmp_name);
    let write_res: Result<(), String> = (|| {
        let f = File::create(&tmp).map_err(|x| format!("Cannot write next to the PDF: {x}"))?;
        let mut w = BufWriter::new(f);
        doc.pdf.save_to_writer(&mut w).map_err(|x| format!("PDF write failed: {x}"))?;
        w.flush().map_err(e)?;
        let f = w.into_inner().map_err(|x| x.to_string())?;
        f.sync_all().map_err(e)?;
        Ok(())
    })();
    if let Err(m) = write_res {
        let _ = fs::remove_file(&tmp);
        return Err(m);
    }
    // verify the temp file before touching the original
    let verified: Result<PdfDocument<'static>, String> = (|| {
        let check = eng.pdfium.load_pdf_from_file(&tmp, doc.password).map_err(|x| format!("Verification failed: {x}"))?;
        if check.pages().len() != doc.pdf.pages().len() {
            return Err("Verification failed: page count changed".into());
        }
        for p in doc.touched.iter() {
            if annot_count(&check, *p) != annot_count(&doc.pdf, *p) {
                return Err(format!("Verification failed on page {}", p + 1));
            }
        }
        Ok(check)
    })();
    let check = match verified {
        Ok(c) => c,
        Err(m) => {
            let _ = fs::remove_file(&tmp);
            return Err(m);
        }
    };
    // Let go of the original file first (Windows will not replace a file that is still open),
    // while keeping the annotated document alive in memory.
    let old = std::mem::replace(&mut doc.pdf, check);
    drop(old);
    let mut res: Result<(), String> = Err(String::new());
    for _ in 0..4 {
        match fs::rename(&tmp, &path) {
            Ok(_) => {
                res = Ok(());
                break;
            }
            Err(x) => {
                res = Err(x.to_string());
                std::thread::sleep(std::time::Duration::from_millis(300));
            }
        }
    }
    if res.is_err() {
        // fallback: overwrite the original in place (verified copy + backup exist)
        res = fs::copy(&tmp, &path).map(|_| ()).map_err(|x| x.to_string());
    }
    if let Err(x) = res {
        let stem = path.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_else(|| "document".into());
        let keep = eng.recovery_dir.join(format!("{}-annotated-{}.pdf", stem, crate::db::now()));
        let saved_copy = fs::copy(&tmp, &keep).is_ok();
        doc.held_tmp = Some(tmp);
        return Err(format!(
            "Could not write to the PDF ({x}). It may be open in another program. {}",
            if saved_copy { format!("A safe copy of your annotated PDF is at: {}", keep.display()) } else { "Your changes are kept in memory; press Retry.".into() }
        ));
    }
    // reload from the real file so the document matches disk exactly
    if let Ok(fresh) = eng.pdfium.load_pdf_from_file(&path, doc.password) {
        doc.pdf = fresh;
    }
    let _ = fs::remove_file(&tmp);
    if let Some(h) = doc.held_tmp.take() {
        let _ = fs::remove_file(h);
    }
    doc.dirty = false;
    doc.touched.clear();
    doc.journal.clear();
    doc.annots_cache = None;
    let _ = fs::remove_file(eng.journal_path(&path));
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    static ENG: once_cell::sync::OnceCell<Engine> = once_cell::sync::OnceCell::new();
    fn engine(tag: &str) -> (&'static Engine, PathBuf) {
        let eng = ENG.get_or_init(|| {
            let lib = std::env::var("PDFIUM_PATH").expect("set PDFIUM_PATH");
            Engine::new(Path::new(&lib), std::env::temp_dir().join("paperlight-test-rec")).unwrap()
        });
        let dir = std::env::temp_dir().join(format!("paperlight-test-{tag}"));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        (eng, dir)
    }

    #[test]
    fn annotations_roundtrip_and_save() {
        let (eng, dir) = engine("rt");
        let pdf = dir.join("doc.pdf");
        fs::copy(std::env::var("TEST_PDF").expect("set TEST_PDF"), &pdf).unwrap();
        let info = eng.open(&pdf, None, 1).unwrap();
        assert_eq!(info.pages, 3);
        let data = eng.page_data(info.id, 0).unwrap();
        assert!(data.text.starts_with("Hello page 1"));
        let q: [f32; 4] = [data.boxes[0], data.boxes[1], data.boxes[4 * 11 + 2], data.boxes[3]];
        for kind in ["highlight", "underline", "strike", "star"] {
            eng.add_annot(info.id, 0, AnnotSpec { kind: kind.into(), color: [255, 200, 0], quads: Some(vec![q]), snippet: Some("Hello page".into()), ..Default::default() }).unwrap();
        }
        eng.add_annot(info.id, 0, AnnotSpec { kind: "pen".into(), color: [255, 0, 0], strokes: Some(vec![vec![[100.0, 100.0], [150.0, 160.0], [200.0, 100.0]]]), width: Some(4.0), ..Default::default() }).unwrap();
        eng.add_annot(info.id, 1, AnnotSpec { kind: "rect".into(), color: [0, 0, 255], rect: Some([50.0, 50.0, 150.0, 120.0]), width: Some(2.0), ..Default::default() }).unwrap();
        eng.add_annot(info.id, 1, AnnotSpec { kind: "circle".into(), color: [0, 128, 0], rect: Some([200.0, 200.0, 300.0, 260.0]), width: Some(2.0), ..Default::default() }).unwrap();
        eng.add_annot(info.id, 2, AnnotSpec { kind: "note".into(), color: [255, 200, 0], point: Some([100.0, 500.0]), text: Some("hello note".into()), ..Default::default() }).unwrap();
        assert!(eng.recovery_dir.read_dir().unwrap().any(|e| e.unwrap().file_name().to_string_lossy().ends_with(".journal.json")));
        assert!(eng.save_doc(info.id).unwrap());
        // journal gone, one backup exists, no temp file left behind
        let names: Vec<String> = fs::read_dir(&eng.recovery_dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().to_string()).collect();
        assert!(!names.iter().any(|n| n.ends_with(".journal.json")), "{names:?}");
        assert!(names.iter().any(|n| n.ends_with(".pdf")), "{names:?}");
        assert!(!dir.join("doc.pdf.paperlight-tmp").exists());
        let list = eng.list_annots(info.id).unwrap();
        println!("{:#?}", list.iter().map(|a| (a.page, a.kind.clone(), a.snippet.clone(), a.contents.clone())).collect::<Vec<_>>());
        assert_eq!(list.len(), 8);
        assert!(list.iter().any(|a| a.star));
        // delete one and save again
        eng.delete_annot(info.id, 2, list.iter().find(|a| a.kind == "note").unwrap().index).unwrap();
        assert!(eng.save_doc(info.id).unwrap());
        assert_eq!(eng.list_annots(info.id).unwrap().len(), 7);
        // render still works after reload
        assert!(eng.render_jpeg(info.id, 0, 600).unwrap().len() > 1000);
        eng.close(info.id).unwrap();
        // reopen from disk: persisted
        let again = eng.open(&pdf, None, 1).unwrap();
        assert_eq!(eng.list_annots(again.id).unwrap().len(), 7);
        let hits = eng.search(again.id, "sentence", false, 50).unwrap();
        assert_eq!(hits.len(), 3);
    }

    #[test]
    fn recovery_after_crash() {
        let (eng, dir) = engine("rec");
        let pdf = dir.join("doc.pdf");
        fs::copy(std::env::var("TEST_PDF").unwrap(), &pdf).unwrap();
        let info = eng.open(&pdf, None, 1).unwrap();
        eng.add_annot(info.id, 0, AnnotSpec { kind: "note".into(), color: [1, 2, 3], point: Some([100.0, 400.0]), text: Some("unsaved".into()), ..Default::default() }).unwrap();
        // simulate crash: never save, drop the engine's doc without saving
        eng.docs.lock().remove(&info.id);
        let eng2 = eng;
        let info2 = eng2.open(&pdf, None, 1).unwrap();
        assert!(info2.has_recovery);
        assert_eq!(eng2.list_annots(info2.id).unwrap().len(), 0);
        assert_eq!(eng2.recover(info2.id).unwrap(), 1);
        assert!(eng2.save_doc(info2.id).unwrap());
        assert_eq!(eng2.list_annots(info2.id).unwrap().len(), 1);
    }

    #[test]
    fn a_readonly_file_is_refused_cleanly() {
        let (eng, dir) = engine("ro");
        let pdf = dir.join("doc.pdf");
        fs::copy(std::env::var("TEST_PDF").unwrap(), &pdf).unwrap();
        let mut perm = fs::metadata(&pdf).unwrap().permissions();
        perm.set_readonly(true);
        fs::set_permissions(&pdf, perm).unwrap();
        let info = eng.open(&pdf, None, 1).unwrap();
        assert!(info.read_only.is_some());
        assert!(eng.add_annot(info.id, 0, AnnotSpec { kind: "note".into(), color: [1, 2, 3], point: Some([1.0, 1.0]), text: Some("x".into()), ..Default::default() }).is_err());
    }

    #[test]
    fn cross_thread_use_does_not_deadlock() {
        let (eng, dir) = engine("xt");
        let pdf = dir.join("doc.pdf");
        fs::copy(std::env::var("TEST_PDF").unwrap(), &pdf).unwrap();
        let info = eng.open(&pdf, None, 1).unwrap();
        let id = info.id;
        let (tx, rx) = std::sync::mpsc::channel();
        for t in 0..4 {
            let tx = tx.clone();
            std::thread::spawn(move || {
                let r = eng.render_jpeg(id, (t % 3) as u16, 500 + t * 10).map(|b| b.len());
                let d = eng.page_data(id, 0).map(|d| d.text.len());
                let _ = tx.send((r.is_ok(), d.is_ok()));
            });
        }
        for _ in 0..4 {
            let r = rx.recv_timeout(std::time::Duration::from_secs(20)).expect("deadlock");
            assert_eq!(r, (true, true));
        }
    }

    #[test]
    fn undo_redo_roundtrip() {
        let (eng, dir) = engine("undo");
        let pdf = dir.join("doc.pdf");
        fs::copy(std::env::var("TEST_PDF").unwrap(), &pdf).unwrap();
        let info = eng.open(&pdf, None, 1).unwrap();
        let mk = |k: &str| AnnotSpec { kind: k.into(), color: [255, 0, 0], rect: Some([50.0, 50.0, 120.0, 90.0]), width: Some(2.0), ..Default::default() };
        eng.add_annot(info.id, 0, mk("rect")).unwrap();
        eng.add_annot(info.id, 0, mk("circle")).unwrap();
        assert_eq!(eng.list_annots(info.id).unwrap().len(), 2);
        let h = eng.undo(info.id).unwrap();
        assert_eq!((h.undo, h.redo), (1, 1));
        assert_eq!(eng.list_annots(info.id).unwrap().len(), 1);
        assert!(eng.save_doc(info.id).unwrap());
        let h = eng.redo(info.id).unwrap();
        assert_eq!((h.undo, h.redo), (2, 0));
        assert!(eng.save_doc(info.id).unwrap());
        assert_eq!(eng.list_annots(info.id).unwrap().len(), 2);
        eng.undo(info.id).unwrap();
        eng.undo(info.id).unwrap();
        assert!(eng.save_doc(info.id).unwrap());
        assert_eq!(eng.list_annots(info.id).unwrap().len(), 0);
        // no stray copies next to the original
        let files: Vec<_> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().to_string()).collect();
        assert_eq!(files, vec!["doc.pdf".to_string()]);
    }
}
