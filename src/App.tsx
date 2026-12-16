import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { open } from "@tauri-apps/plugin-dialog";
import { api, DEFAULT_PREFS, errText, setImageBase, type Boot, type FolderRow, type Prefs, type SaveState, type ScanProgress } from "./api";
import type { Mode, OpenDoc } from "./ctx";
import Library, { type Section } from "./Library";
import Reader from "./Reader";
import Settings from "./Settings";
import { Icon, Modal, Toasts, type ToastMsg } from "./ui";

const NAVC: Record<string, string> = { library: "#0A84FF", recent: "#FF9F0A", favorites: "#FF375F", reading: "#30D158", bookmarks: "#FF9500", annotated: "#BF5AF2", folder: "#64D2FF", settings: "#8E8E93" };

type View = "library" | "reader" | "settings";
let keySeq = 1;
let toastSeq = 1;

export default function App() {
  const [boot, setBoot] = useState<Boot | null>(null);
  const [prefs, setPrefsState] = useState<Prefs>(DEFAULT_PREFS);
  const [view, setView] = useState<View>("library");
  const [section, setSection] = useState<Section>("library");
  const [folder, setFolder] = useState("");
  const [folders, setFolders] = useState<FolderRow[]>([]);
  const [search, setSearch] = useState("");
  const [docs, setDocs] = useState<OpenDoc[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>("continuous");
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const [include, setInclude] = useState<string[]>([]);
  const [exclude, setExclude] = useState<string[]>([]);
  const [scan, setScan] = useState<ScanProgress | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [zen, setZen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [maximized, setMaximized] = useState(false);
  const [dropping, setDropping] = useState(false);
  const [save, setSave] = useState<SaveState | null>(null);
  const [showSave, setShowSave] = useState(false);
  const [pw, setPw] = useState<{ path: string; wrong: boolean; page?: number } | null>(null);
  const [pwText, setPwText] = useState("");
  const [scanDialog, setScanDialog] = useState(false);
  const [drivesList, setDrivesList] = useState<string[]>([]);
  const [pickDrives, setPickDrives] = useState<string[]>([]);
  const [newDrive, setNewDrive] = useState<string | null>(null);
  const [narrowSidebar, setNarrowSidebar] = useState(false);
  const win = useMemo(() => getCurrentWindow(), []);
  const progressTimer = useRef<number>();
  const docsRef = useRef<OpenDoc[]>([]);
  docsRef.current = docs;
  const activeRef = useRef<number | null>(null);
  activeRef.current = active;
  const [del, setDel] = useState<{ path: string; name: string } | null>(null);
  const androidRef = useRef(false);
  const includeRef = useRef<string[]>([]);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const toast = useCallback((text: string, kind: "error" | "info" = "info", action?: ToastMsg["action"]) => {
    const id = toastSeq++;
    setToasts((t) => [...t.slice(-3), { id, text, kind, action }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 9000 : 4500);
  }, []);

  const setPrefs = useCallback((p: Prefs) => {
    setPrefsState(p);
    api.setPrefs(JSON.stringify(p)).catch(() => {});
  }, []);

  // ---------- theme ----------
  useEffect(() => {
    const apply = () => {
      const dark = prefs.theme === "dark" || (prefs.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
    };
    apply();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [prefs.theme]);
  useEffect(() => { document.body.classList.toggle("reduce", prefs.reduceGlass); }, [prefs.reduceGlass]);
  useEffect(() => { document.body.classList.toggle("zen", zen && view === "reader"); }, [zen, view]);

  const reloadRoots = useCallback(async () => {
    const b = await api.boot();
    setInclude(b.include);
    setExclude(b.exclude);
  }, []);
  const loadFolders = useCallback(() => api.listFolders().then(setFolders).catch(() => {}), []);

  // ---------- opening documents ----------
  const openPath = useCallback(async (path: string, page?: number, password?: string) => {
    const existing = docsRef.current.find((d) => d.path.toLowerCase() === path.toLowerCase());
    if (existing) {
      if (page !== undefined) setDocs((ds) => ds.map((d) => (d.key === existing.key ? { ...d, page } : d)));
      setActive(existing.key);
      setView("reader");
      return;
    }
    try {
      const r = await api.openPdf(path, password);
      const start = page ?? (r.row.last_page > 0 && r.row.last_page < r.info.pages ? r.row.last_page : 0);
      const doc: OpenDoc = { key: keySeq++, docId: r.info.id, path: r.path, name: r.row.name, libId: r.row.id, info: r.info, page: start, favorite: r.row.favorite };
      setDocs((ds) => [...ds, doc]);
      setActive(doc.key);
      setView("reader");
      setPw(null);
      setPwText("");
      setRefresh((x) => x + 1);
    } catch (e) {
      const m = errText(e);
      if (m === "PASSWORD_REQUIRED" || m === "PASSWORD_WRONG") setPw({ path, wrong: m === "PASSWORD_WRONG", page });
      else toast(m, "error");
    }
  }, [toast]);

  const closeDoc = useCallback(async (key: number) => {
    const d = docsRef.current.find((x) => x.key === key);
    if (!d) return;
    const wasActive = activeRef.current === key;
    const idx = docsRef.current.findIndex((x) => x.key === key);
    // remove only this one tab from the screen right away
    setDocs((ds) => ds.filter((x) => x.key !== key));
    const rest = docsRef.current.filter((x) => x.key !== key);
    if (wasActive) {
      if (rest.length) setActive(rest[Math.min(idx, rest.length - 1)].key);
      else { setActive(null); setView("library"); setZen(false); }
    }
    await api.closePdf(d.docId).catch((e) => toast(errText(e), "error"));
    setRefresh((x) => x + 1);
  }, [toast]);

  const confirmDelete = useCallback(async () => {
    if (!del) return;
    const d = docsRef.current.find((x) => x.path.toLowerCase() === del.path.toLowerCase());
    setDel(null);
    if (d) await closeDoc(d.key);
    try {
      await api.deletePdf(del.path);
      toast(boot?.is_android ? `Deleted "${del.name}".` : `Moved "${del.name}" to the Recycle Bin.`);
    } catch (e) {
      toast(errText(e), "error");
    }
    setRefresh((x) => x + 1);
    loadFolders();
  }, [del, closeDoc, toast, loadFolders, boot]);

  const pickFiles = useCallback(async () => {
    const r = await open({ multiple: true, filters: [{ name: "PDF", extensions: ["pdf"] }] });
    const list = Array.isArray(r) ? r : r ? [r] : [];
    for (const p of list) await openPath(p);
  }, [openPath]);

  const onPage = useCallback((p: number) => {
    const d = docsRef.current.find((x) => x.key === active);
    if (!d) return;
    d.page = p;
    window.clearTimeout(progressTimer.current);
    progressTimer.current = window.setTimeout(() => api.setProgress(d.libId, p, d.info.pages).catch(() => {}), 700);
  }, [active]);

  // ---------- scan ----------
  const startScan = useCallback(async (roots?: string[]) => { await api.startScan(roots); }, []);

  // ---------- boot + events ----------
  useEffect(() => {
    (async () => {
      const b = await api.boot();
      setImageBase(b);
      setBoot(b);
      androidRef.current = b.is_android;
      setInclude(b.include);
      setExclude(b.exclude);
      let p = DEFAULT_PREFS;
      try { p = { ...DEFAULT_PREFS, ...JSON.parse(b.prefs || "{}") }; } catch { /* first run */ }
      setPrefsState(p);
      setMode(p.defaultMode);
      loadFolders();
      const dr = await api.listDrives().catch(() => []);
      setDrivesList(dr);
      setPickDrives(dr.filter((d) => /^c:/i.test(d) || d === "/" || d.startsWith("/storage/emulated")));
      localStorage.setItem("pl_drives", JSON.stringify(dr));
      if (!p.scanAsked && b.include.length === 0) setScanDialog(true);
      for (const f of b.startup_files) await openPath(f);
    })();
    const un: Promise<() => void>[] = [
      listen<string[]>("open-files", (e) => e.payload.forEach((f) => openPath(f))),
      listen<ScanProgress>("scan-progress", (e) => setScan(e.payload)),
      listen("library-changed", () => { setRefresh((x) => x + 1); loadFolders(); }),
      listen<SaveState>("save-state", (e) => setSave(e.payload)),
      listen("close-blocked", () => toast("Some annotations could not be written. They are kept in the recovery queue. Close again to quit anyway.", "error")),
      getCurrentWebview().onDragDropEvent((e) => {
        const t = e.payload.type;
        if (t === "over" || t === "enter") setDropping(true);
        else if (t === "leave") setDropping(false);
        else if (t === "drop") {
          setDropping(false);
          e.payload.paths.filter((p) => /\.pdf$/i.test(p)).forEach((p) => openPath(p));
        }
      }),
    ];
    return () => { un.forEach((u) => u.then((f) => f())); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // window state + new drive detection (checked only when the window gains focus, no polling)
  useEffect(() => {
    const upd = () => win.isMaximized().then(setMaximized).catch(() => {});
    upd();
    const u1 = win.onResized(upd);
    const u2 = win.onFocusChanged(async ({ payload }) => {
      if (!payload) return;
      const now = await api.listDrives().catch(() => []);
      let known: string[] = [];
      try { known = JSON.parse(localStorage.getItem("pl_drives") || "[]"); } catch { /* ignore */ }
      const fresh = now.find((d) => !known.includes(d));
      localStorage.setItem("pl_drives", JSON.stringify(now));
      if (fresh && !prefsRef.current.scanAsked === false) setNewDrive(fresh);
    });
    return () => { u1.then((f) => f()); u2.then((f) => f()); };
  }, [win]);

  // Android has no folder watcher: look for new PDFs whenever the app comes back to the screen
  useEffect(() => {
    const h = () => { if (androidRef.current && document.visibilityState === "visible" && includeRef.current.length) api.startScan().catch(() => {}); };
    document.addEventListener("visibilitychange", h);
    return () => document.removeEventListener("visibilitychange", h);
  }, []);
  includeRef.current = include;

  // save indicator: show only if saving takes a moment, or on error
  useEffect(() => {
    if (!save) return;
    if (save.state === "saving") { const t = setTimeout(() => setShowSave(true), 400); return () => clearTimeout(t); }
    if (save.state === "saved") { const t = setTimeout(() => setShowSave(false), 700); return () => clearTimeout(t); }
    setShowSave(true);
  }, [save]);

  // ---------- global keys ----------
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "o") { e.preventDefault(); pickFiles(); }
      if (e.key === "F11") { e.preventDefault(); toggleFullscreen(); }
      if (e.key === "Escape" && fullscreen) toggleFullscreen();
      if (e.key === "Escape" && zen) setZen(false);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickFiles, fullscreen, zen]);

  const toggleFullscreen = useCallback(async () => {
    const f = await win.isFullscreen();
    await win.setFullscreen(!f);
    setFullscreen(!f);
  }, [win]);

  const activeDoc = docs.find((d) => d.key === active) ?? null;
  const goSection = (s: Section, f = "") => { setSection(s); setFolder(f); setView("library"); setSearch(""); setNarrowSidebar(false); };
  const navOn = (s: Section) => view === "library" && section === s;

  const finishScanDialog = async (go: boolean) => {
    setPrefs({ ...prefs, scanAsked: true });
    setScanDialog(false);
    if (go && pickDrives.length) {
      for (const d of pickDrives) await api.addRoot(d, "include", prefs.backgroundScan);
      await reloadRoots();
      startScan(pickDrives);
    }
  };
  const addFolderAndScan = async () => {
    const p = await open({ directory: true, multiple: false });
    if (typeof p === "string") { await api.addRoot(p, "include", prefs.backgroundScan); await reloadRoots(); setPrefs({ ...prefs, scanAsked: true }); startScan([p]); }
  };

  const topFolders = useMemo(() => folders.slice().sort((a, b) => b.count - a.count).slice(0, 12), [folders]);
  const collapsed = prefs.sidebarCollapsed;

  if (!boot) return <div className="app" />;

  return (
    <div className="app">
      <div className="topbar" data-tauri-drag-region>
        <button className="icon-btn" title="Toggle sidebar" onClick={() => { if (window.innerWidth <= 600) setNarrowSidebar((x) => !x); else setPrefs({ ...prefs, sidebarCollapsed: !collapsed }); }}><Icon n="sidebar" /></button>
        <div className="brand" data-tauri-drag-region><div className="logo"><Icon n="file" size={13} /></div><span className="nm">Paperlight</span></div>
        {docs.length > 1 ? (
          <div className="tabs">{docs.map((d) => (
            <div key={d.key} className={"tab" + (view === "reader" && d.key === active ? " on" : "")}>
              <button className="tn" onClick={() => { setActive(d.key); setView("reader"); }}>{d.name.replace(/\.pdf$/i, "")}</button>
              <button className="icon-btn tiny" title="Close this tab" onClick={() => closeDoc(d.key)}><Icon n="x" size={12} /></button>
            </div>))}</div>
        ) : view === "reader" && activeDoc ? (
          <span className="doc-title" data-tauri-drag-region>{activeDoc.info.title || activeDoc.name}</span>
        ) : null}
        <div className="drag" data-tauri-drag-region />
        {view === "library" && !["stars", "bookmarks"].includes(section) && (
          <div className="search-box"><Icon n="search" size={16} /><input className="input" placeholder="Search your PDFs" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        )}
        {view === "reader" && activeDoc && (
          <>
            <div className="seg">
              {([["continuous", "scroll", "Continuous"], ["single", "single", "Single page"], ["book", "book", "Book"], ["grid", "grid", "Grid"]] as const).map(([m, ic, t]) => (
                <button key={m} className={"icon-btn" + (mode === m ? " on" : "")} title={t} onClick={() => setMode(m)}><Icon n={ic} size={16} /></button>))}
            </div>
            <button className="icon-btn" title="Delete this PDF" onClick={() => setDel({ path: activeDoc.path, name: activeDoc.name })}><Icon n="trash" /></button>
            <button className="icon-btn" title="Close this document" onClick={() => closeDoc(activeDoc.key)}><Icon n="x" /></button>
          </>
        )}
        {view === "reader" && activeDoc && (
          <button className={"icon-btn" + (activeDoc.favorite ? " on" : "")} title="Favorite" onClick={async () => {
            await api.setFavorite(activeDoc.libId, !activeDoc.favorite);
            setDocs((ds) => ds.map((d) => (d.key === activeDoc.key ? { ...d, favorite: !d.favorite } : d)));
          }}><Icon n="heart" /></button>
        )}
        {!boot.is_android && <div className="winctl">
          <button className="icon-btn" title="Minimize" onClick={() => win.minimize()}><Icon n="minus" size={16} /></button>
          <button className="icon-btn" title={maximized ? "Restore" : "Maximize"} onClick={() => win.toggleMaximize()}><Icon n={maximized ? "restore" : "max"} size={15} /></button>
          <button className="icon-btn close" title="Close" onClick={() => win.close()}><Icon n="x" size={16} /></button>
        </div>}
      </div>

      <div className="body">
        <nav className={"sidebar glass" + (collapsed ? " collapsed" : "") + (narrowSidebar ? "" : " hide-narrow")}>
          <button className={"nav" + (navOn("library") ? " on" : "")} onClick={() => goSection("library")}><Icon n="library" color={NAVC.library} /><span className="lbl">Library</span></button>
          <button className={"nav" + (navOn("recent") ? " on" : "")} onClick={() => goSection("recent")}><Icon n="clock" color={NAVC.recent} /><span className="lbl">Recent</span></button>
          <button className={"nav" + (navOn("favorites") ? " on" : "")} onClick={() => goSection("favorites")}><Icon n="heart" color={NAVC.favorites} /><span className="lbl">Favorites</span></button>
          <button className={"nav" + (navOn("reading") ? " on" : "")} onClick={() => goSection("reading")}><Icon n="book" color={NAVC.reading} /><span className="lbl">Continue reading</span></button>
          <button className={"nav" + (navOn("bookmarks") ? " on" : "")} onClick={() => goSection("bookmarks")}><Icon n="bookmark" color={NAVC.bookmarks} /><span className="lbl">Bookmarks</span></button>
          <button className={"nav" + (navOn("annotated") ? " on" : "")} onClick={() => goSection("annotated")}><Icon n="highlight" color={NAVC.annotated} /><span className="lbl">Annotated PDFs</span></button>
          {topFolders.length > 0 && <div className="grp">Folders</div>}
          {topFolders.map((f) => (
            <button key={f.folder} className={"nav sub" + (navOn("folder") && folder === f.folder ? " on" : "")} title={f.folder} onClick={() => goSection("folder", f.folder)}>
              <Icon n="folder" size={15} color={NAVC.folder} /><span className="lbl">{f.folder.split(/[\\/]/).filter(Boolean).slice(-1)[0] || f.folder}</span><span className="cnt">{f.count}</span>
            </button>))}
          <div className="spacer" />
          <button className={"nav" + (view === "settings" ? " on" : "")} onClick={() => { setView("settings"); setNarrowSidebar(false); }}><Icon n="settings" color={NAVC.settings} /><span className="lbl">Settings</span></button>
          {docs.length > 0 && view !== "reader" && <button className="nav" onClick={() => setView("reader")}><Icon n="file" /><span className="lbl">Back to reading</span></button>}
        </nav>

        <main className={"main"}>
          {view === "library" && (
            <Library section={section} folder={folder} search={search} prefs={prefs} setPrefs={setPrefs} scan={scan} refresh={refresh}
              newDrive={newDrive} onScanDrive={async (d) => { setNewDrive(null); await api.addRoot(d, "include", prefs.backgroundScan); await reloadRoots(); startScan([d]); }}
              onIgnoreDrive={() => setNewDrive(null)} onOpen={(p, pg) => openPath(p, pg)} onAddFolders={() => setScanDialog(true)} onOpenFile={boot.is_android ? undefined : pickFiles} onDelete={(r) => setDel({ path: r.path, name: r.name })} engineError={boot.engine_error} />
          )}
          {view === "settings" && <Settings boot={boot} prefs={prefs} setPrefs={setPrefs} include={include} exclude={exclude} reloadRoots={reloadRoots} scan={scan} startScan={() => startScan()} toast={toast} />}
          {docs.map((d) => (
            <div key={d.key} style={{ display: view === "reader" && d.key === active ? "block" : "none", position: "absolute", inset: 0 }}>
              {d.key === active && view === "reader" && (
                <Reader doc={d} prefs={prefs} mode={mode} setMode={setMode} toast={toast} onPage={onPage} zen={zen} setZen={setZen}
                  fullscreen={fullscreen} toggleFullscreen={toggleFullscreen} dialogOpen={!!pw || scanDialog} />
              )}
            </div>
          ))}
        </main>
      </div>

      {showSave && save && (
        <div className={"savepill glass " + save.state}>
          {save.state === "saving" && <><Icon n="refresh" size={14} /> Saving…</>}
          {save.state === "saved" && <><Icon n="check" size={14} /> Saved</>}
          {save.state === "error" && (
            <><Icon n="alert" size={16} /><span style={{ flex: 1 }}>{save.message}</span>
              <button className="btn small" onClick={() => api.saveNow(save.doc)}>Retry</button>
              <button className="icon-btn tiny" onClick={() => setShowSave(false)}><Icon n="x" size={12} /></button></>
          )}
        </div>
      )}

      {pw && (
        <Modal title="This PDF is password protected" onClose={() => { setPw(null); setPwText(""); }}>
          <span>{pw.wrong ? "That password was not correct. Try again." : "Enter the password to open it."}</span>
          <input className="input" type="password" autoFocus value={pwText} onChange={(e) => setPwText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && openPath(pw.path, pw.page, pwText)} />
          <div className="actions"><button className="btn" onClick={() => { setPw(null); setPwText(""); }}>Cancel</button><button className="btn primary" onClick={() => openPath(pw.path, pw.page, pwText)}>Open</button></div>
        </Modal>
      )}

      {scanDialog && (
        <Modal title="Find your PDFs" onClose={() => finishScanDialog(false)}>
          <span>Paperlight can scan your {boot.is_android ? "phone" : "computer"} to build a searchable library. It only looks at file names and sizes (never inside your files), and keeps working while it scans. Choose where to look:</span>
          {drivesList.map((d) => (
            <label key={d} style={{ display: "flex", gap: 8, alignItems: "center", color: "var(--text)" }}>
              <input type="checkbox" checked={pickDrives.includes(d)} onChange={(e) => setPickDrives(e.target.checked ? [...pickDrives, d] : pickDrives.filter((x) => x !== d))} /> {boot.is_android ? "Phone storage" : "Drive " + d}
            </label>))}
          {!boot.is_android && <button className="btn small" style={{ alignSelf: "flex-start" }} onClick={() => { setScanDialog(false); addFolderAndScan(); }}>Pick a specific folder instead…</button>}
          <div className="actions"><button className="btn" onClick={() => finishScanDialog(false)}>Not now</button><button className="btn primary" onClick={() => finishScanDialog(true)} disabled={!pickDrives.length}>Scan selected</button></div>
        </Modal>
      )}

      {del && (
        <Modal title="Delete this PDF?" onClose={() => setDel(null)}>
          <span><b>{del.name}</b> {boot.is_android ? "will be deleted from your phone." : "will be moved to the Recycle Bin."}</span>
          <div className="actions"><button className="btn" onClick={() => setDel(null)}>Cancel</button><button className="btn primary" style={{ background: "var(--danger)" }} onClick={confirmDelete}>Delete</button></div>
        </Modal>
      )}

      {dropping && <div className="dropveil">Drop PDF files to open</div>}
      <Toasts items={toasts} dismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </div>
  );
}
