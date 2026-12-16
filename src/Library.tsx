import React, { useCallback, useEffect, useRef, useState } from "react";
import { api, fmtSize, thumbUrl, type Bookmark, type PdfRow, type Prefs, type ScanProgress, type StarRow } from "./api";
import { Icon } from "./ui";

export type Section = "library" | "recent" | "favorites" | "annotated" | "reading" | "folder" | "stars" | "bookmarks";
const TITLES: Record<Section, string> = { library: "Library", recent: "Recent", favorites: "Favorites", annotated: "Annotated PDFs", reading: "Continue reading", folder: "Folder", stars: "Starred sections", bookmarks: "Bookmarks" };

function Thumb({ row, w }: { row: PdfRow; w: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [vis, setVis] = useState(false);
  const [fail, setFail] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) { setVis(true); io.disconnect(); } }, { rootMargin: "300px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div className="thumb" ref={ref}>
      {vis && !fail ? <img src={thumbUrl(row.id, row.mtime, w)} alt="" loading="lazy" onError={() => setFail(true)} /> : <Icon n="file" size={34} />}
    </div>
  );
}

interface Props {
  section: Section;
  folder: string;
  search: string;
  prefs: Prefs;
  setPrefs: (p: Prefs) => void;
  scan: ScanProgress | null;
  refresh: number;
  newDrive: string | null;
  onScanDrive: (d: string) => void;
  onIgnoreDrive: () => void;
  onOpen: (path: string, page?: number) => void;
  onAddFolders: () => void;
  onOpenFile?: () => void;
  engineError: string | null;
  onDelete: (r: PdfRow) => void;
}

export default function Library({ section, folder, search, prefs, setPrefs, scan, refresh, newDrive, onScanDrive, onIgnoreDrive, onOpen, onAddFolders, onOpenFile, engineError, onDelete }: Props) {
  const [rows, setRows] = useState<PdfRow[]>([]);
  const [total, setTotal] = useState(0);
  const [stars, setStars] = useState<StarRow[]>([]);
  const [bms, setBms] = useState<Bookmark[]>([]);
  const [sort, setSort] = useState("name");
  const [desc, setDesc] = useState(false);
  const [limit, setLimit] = useState(400);
  const seq = useRef(0);

  const load = useCallback(async () => {
    const my = ++seq.current;
    if (section === "stars") { const s = await api.listStars().catch(() => []); if (my === seq.current) setStars(s); return; }
    if (section === "bookmarks") { const b = await api.listBookmarks(null).catch(() => []); if (my === seq.current) setBms(b); return; }
    const filter = section === "folder" || section === "library" ? "all" : section;
    const sortBy = section === "recent" ? "opened" : sort;
    const r = await api.queryLibrary({ search, filter, folder: section === "folder" ? folder : undefined, sort: sortBy, desc: section === "recent" ? true : desc, limit }).catch(() => null);
    if (r && my === seq.current) { setRows(r.rows); setTotal(r.total); }
  }, [section, folder, search, sort, desc, limit]);

  useEffect(() => {
    const t = setTimeout(load, search ? 160 : 0);
    return () => clearTimeout(t);
  }, [load, refresh, search]);

  const toggleFav = async (e: React.MouseEvent, r: PdfRow) => {
    e.stopPropagation();
    await api.setFavorite(r.id, !r.favorite);
    setRows((rs) => rs.map((x) => (x.id === r.id ? { ...x, favorite: !x.favorite } : x)));
  };

  const title = section === "folder" ? folder.split(/[\\/]/).filter(Boolean).slice(-1)[0] || "Folder" : TITLES[section];
  const empty = rows.length === 0 && section !== "stars" && section !== "bookmarks";
  const none = prefs.scanAsked === false && total === 0;

  return (
    <div className="lib">
      <div className="lib-head">
        <h1>{title}</h1>
        {section !== "stars" && section !== "bookmarks" && (
          <>
            <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort by">
              <option value="name">Name</option><option value="modified">Modified</option><option value="opened">Last opened</option><option value="size">Size</option><option value="added">Date added</option>
            </select>
            <button className="icon-btn" title={desc ? "Descending" : "Ascending"} onClick={() => setDesc(!desc)}><span style={{ fontWeight: 700 }}>{desc ? "↓" : "↑"}</span></button>
            <div className="seg">
              <button className={"icon-btn" + (prefs.libraryLayout === "grid" ? " on" : "")} title="Grid" onClick={() => setPrefs({ ...prefs, libraryLayout: "grid" })}><Icon n="grid" size={16} /></button>
              <button className={"icon-btn" + (prefs.libraryLayout === "list" ? " on" : "")} title="List" onClick={() => setPrefs({ ...prefs, libraryLayout: "list" })}><Icon n="list" size={16} /></button>
            </div>
          </>
        )}
        {onOpenFile && <button className="btn" onClick={onOpenFile}>Open PDF…</button>}
      </div>

      {engineError && <div className="banner err"><Icon n="alert" /> <span>{engineError} Reinstall Paperlight to fix this.</span></div>}
      {newDrive && (
        <div className="banner"><Icon n="folder" /> <span style={{ flex: 1 }}>New drive detected: <b>{newDrive}</b>. Add its PDFs to your library?</span>
          <button className="btn small primary" onClick={() => onScanDrive(newDrive)}>Scan it</button><button className="btn small" onClick={onIgnoreDrive}>Not now</button></div>
      )}
      {scan && !scan.done && (
        <div className="scanbar"><span>Scanning… {scan.found.toLocaleString()} PDFs found</span><span className="ellipsis">{scan.current}</span>
          <button className="btn small" onClick={() => api.cancelScan()}>Stop</button></div>
      )}

      <div className="lib-scroll">
        {section === "stars" && (stars.length === 0 ? <div className="empty"><Icon n="star" size={36} /><h2>No starred sections yet</h2><span>Select text in a PDF and tap the star to mark important parts.</span></div> :
          <div className="rows">{stars.map((s, i) => (
            <div key={i} className="row" onClick={() => onOpen(s.path, s.page)}>
              <span style={{ color: "#FFB800" }}><Icon n="star" /></span>
              <div className="nm">{s.snippet || "Starred section"}<span className="fold">{s.name} · page {s.page + 1}</span></div>
            </div>))}</div>)}
        {section === "bookmarks" && (bms.length === 0 ? <div className="empty"><Icon n="bookmark" size={36} /><h2>No bookmarks yet</h2><span>Press Ctrl+D while reading to bookmark a page.</span></div> :
          <div className="rows">{bms.map((b) => (
            <div key={b.id} className="row" onClick={() => onOpen(b.path, b.page)}>
              <Icon n="bookmark" />
              <div className="nm">{b.name}<span className="fold">Page {b.page + 1}</span></div>
            </div>))}</div>)}

        {empty && (
          <div className="empty">
            <Icon n="library" size={40} />
            <h2>{section === "library" || section === "folder" ? (none || total === 0 ? "No PDFs yet" : "Nothing found") : "Nothing here yet"}</h2>
            <span>{section === "library" ? "Choose folders or drives to scan, or open a PDF directly." : "Open some PDFs and they will show up here."}</span>
            {section === "library" && <button className="btn primary" onClick={onAddFolders}>Choose what to scan</button>}
          </div>
        )}

        {!empty && section !== "stars" && section !== "bookmarks" && (prefs.libraryLayout === "grid" ? (
          <div className="cards" style={{ ["--card-w" as string]: prefs.thumbSize + "px" }}>
            {rows.map((r) => (
              <div key={r.id} className="card" onClick={() => onOpen(r.path)} title={r.path}>
                <Thumb row={r} w={prefs.thumbSize > 220 ? 384 : 256} />
                <button className="icon-btn tiny del" onClick={(e) => { e.stopPropagation(); onDelete(r); }} title="Delete PDF" style={{ width: 28, height: 28 }}><Icon n="trash" size={15} /></button>
                <button className={"icon-btn tiny fav" + (r.favorite ? " on" : "")} onClick={(e) => toggleFav(e, r)} title="Favorite" style={{ width: 28, height: 28 }}><Icon n="heart" size={15} /></button>
                {r.progress > 0 && <div className="bar"><i style={{ width: Math.round(r.progress * 100) + "%" }} /></div>}
                <div className="meta">
                  <div className="nm">{r.name.replace(/\.pdf$/i, "")}</div>
                  <div className="sub">{r.pages ? r.pages + " pages · " : ""}{fmtSize(r.size)}{r.annotated ? " · ✎" : ""}</div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rows">
            {rows.map((r) => (
              <div key={r.id} className="row" onClick={() => onOpen(r.path)} title={r.path}>
                <Icon n="file" />
                <div className="nm">{r.name}<span className="fold">{r.folder}</span></div>
                <span className="meta2">{r.pages ? r.pages + " p · " : ""}{fmtSize(r.size)}</span>
                <span className="meta2">{new Date(r.mtime * 1000).toLocaleDateString()}</span>
                <button className={"icon-btn tiny" + (r.favorite ? " on" : "")} onClick={(e) => toggleFav(e, r)} title="Favorite"><Icon n="heart" size={15} /></button>
                <button className="icon-btn tiny" onClick={(e) => { e.stopPropagation(); onDelete(r); }} title="Delete PDF"><Icon n="trash" size={15} /></button>
              </div>
            ))}
          </div>
        ))}
        {!empty && total > rows.length && section !== "stars" && section !== "bookmarks" && (
          <div style={{ textAlign: "center", padding: 16 }}><button className="btn" onClick={() => setLimit(limit + 400)}>Show more ({total - rows.length} left)</button></div>
        )}
      </div>
    </div>
  );
}
