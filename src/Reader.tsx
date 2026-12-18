import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, errText, fmtSize, hexToRgb, pageUrl, SHORTCUTS, shortcutOf, type AnnotInfo, type AnnotSpec, type Bookmark, type DocInfo, type Hist, type PageData, type Prefs, type SearchHit } from "./api";
import type { Ctx, Mode, OpenDoc, Rect4, Tool } from "./ctx";
import { BookView, ContinuousView, GridView, SingleView, spreadCount, spreadOf, spreadPages, type JumpReq } from "./Views";
import { imgWidth } from "./PageView";
import { Icon, useMorph } from "./ui";
import { LiquidTabs, eventCombo } from "./kit";
import AiChat, { type AiSel } from "./AiChat";

type Panel = null | "annots" | "search" | "bookmarks" | "info";
type ZoomMode = "fitWidth" | "fitPage" | "actual" | "custom";
const BASE = 96 / 72;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const KIND_LABEL: Record<string, string> = { highlight: "Highlight", underline: "Underline", strike: "Strikethrough", star: "Starred", pen: "Drawing", note: "Note", rect: "Rectangle", circle: "Circle", stamp: "Stamp", text: "Text" };

interface Props {
  doc: OpenDoc;
  prefs: Prefs;
  mode: Mode;
  setMode: (m: Mode) => void;
  toast: (t: string, kind?: "error" | "info") => void;
  onPage: (p: number) => void;
  zen: boolean;
  setZen: (z: boolean) => void;
  fullscreen: boolean;
  toggleFullscreen: () => void;
  dialogOpen: boolean;
  onOpenSettings: () => void;
  onPrefs: (p: Partial<Prefs>) => void;
}

export default function Reader({ doc, prefs, mode, setMode, toast, onPage, zen, setZen, fullscreen, toggleFullscreen, dialogOpen, onOpenSettings, onPrefs }: Props) {
  const [aiOpen, setAiOpen] = useState(false);
  const [aiSel, setAiSel] = useState<AiSel | null>(null);
  const askAi = useCallback((text: string, pg: number) => { setAiSel({ text, page: pg, k: Date.now() }); setAiOpen(true); }, []);
  const n = doc.info.pages;
  const sizes = doc.info.sizes;
  const [page, setPageState] = useState(Math.min(doc.page, Math.max(0, n - 1)));
  const [zoomMode, setZoomMode] = useState<ZoomMode>(prefs.defaultZoom);
  const [zoom, setZoom] = useState(1);
  const [bookZoom, setBookZoom] = useState(1);
  const [tool, setTool] = useState<Tool>("select");
  const [color, setColor] = useState(prefs.colors[0] ?? "#FFD60A");
  const [penWidth, setPenWidth] = useState(prefs.penWidth);
  const [panel, setPanel] = useState<Panel>(null);
  const [vers, setVers] = useState<Record<number, number>>({});
  const [area, setArea] = useState({ w: 800, h: 600 });
  const [jump, setJump] = useState<JumpReq>({ page, n: 0 });
  const [focusKey, setFocusKey] = useState(0);
    const [recoveryAsk, setRecoveryAsk] = useState(doc.info.has_recovery);
  const [roNote, setRoNote] = useState(!!doc.info.read_only);
  const [thumb, setThumb] = useState(prefs.thumbSize);
  const [open, setOpen] = useState(false);
  const [starOpen, setStarOpen] = useState(false);
  const [flash, setFlash] = useState<{ page: number; rect: Rect4; k: number } | null>(null);
  const [hist, setHist] = useState<Hist>({ undo: 0, redo: 0, page: null });
  const stage = useRef<HTMLDivElement>(null);
  const dataCache = useRef(new Map<number, PageData>());
  const prevMode = useRef<Mode>(mode === "grid" ? "continuous" : mode);

  // ---------- layout ----------
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setArea({ w: Math.max(100, el.clientWidth), h: Math.max(100, el.clientHeight) }));
    ro.observe(el);
    setArea({ w: Math.max(100, el.clientWidth), h: Math.max(100, el.clientHeight) });
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (mode !== "grid") prevMode.current = mode;
  }, [mode]);

  const ref0 = mode === "single" ? sizes[Math.min(page, n - 1)] ?? sizes[0] : sizes[0];
  const fitW = (area.w - 2 * 16 - 14) / (ref0?.[0] ?? 595);
  const fitP = Math.min(fitW, (area.h - 2 * 16) / (ref0?.[1] ?? 842));
  const bookFit = Math.min((area.w - 40) / (2 * (sizes[0]?.[0] ?? 595)), (area.h - 40) / (sizes[0]?.[1] ?? 842));
  let scale = mode === "book" ? bookFit * bookZoom : zoomMode === "fitWidth" ? fitW : zoomMode === "fitPage" ? fitP : zoomMode === "actual" ? BASE : zoom * BASE;
  scale = clamp(scale, 0.08, 8);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const zoomBy = useCallback((f: number) => {
    if (modeRef.current === "book") setBookZoom((z) => clamp(z * f, 0.4, 2.5));
    else {
      setZoomMode("custom");
      setZoom(clamp((scaleRef.current * f) / BASE, 0.1, 6));
    }
  }, []);

  // ---------- navigation ----------
  const setPage = useCallback((p: number) => {
    setPageState(p);
    onPage(p);
  }, [onPage]);
  const goto = useCallback((p: number, y?: number) => {
    const t = clamp(p, 0, n - 1);
    setPage(t);
    setJump((j) => ({ page: t, n: j.n + 1, y }));
  }, [n, setPage]);
  const rtl = prefs.bookRtl;
  const step = useCallback((d: number) => {
    if (modeRef.current === "book") {
      const total = spreadCount(n);
      const s = clamp(spreadOf(page) + d, 0, total - 1);
      const [l, r] = spreadPages(s, n);
      setPage(l ?? r ?? 0);
    } else goto(page + d);
  }, [page, n, goto, setPage]);

  // ---------- data ----------
  const getData = useCallback(async (p: number) => {
    const c = dataCache.current.get(p);
    if (c) return c;
    try {
      const d = await api.pageData(doc.docId, p);
      dataCache.current.set(p, d);
      return d;
    } catch (e) {
      toast(errText(e), "error");
      return null;
    }
  }, [doc.docId, toast]);

  const [annots, setAnnots] = useState<AnnotInfo[] | null>(null);
  const refreshAnnots = useCallback(async () => {
    try {
      setAnnots(await api.listAnnots(doc.docId));
    } catch (e) {
      toast(errText(e), "error");
    }
  }, [doc.docId, toast]);
  useEffect(() => { refreshAnnots(); }, [refreshAnnots]);

  const annotate = useCallback(async (p: number, spec: AnnotSpec) => {
    try {
      const h = await api.addAnnot(doc.docId, p, spec);
      setHist(h);
      setVers((v) => ({ ...v, [p]: (v[p] ?? 0) + 1 }));
      refreshAnnots();
      return true;
    } catch (e) {
      toast(errText(e), "error");
      return false;
    }
  }, [doc.docId, refreshAnnots, toast]);

  const stepHistory = useCallback(async (dir: "undo" | "redo") => {
    try {
      const h = dir === "undo" ? await api.undoAnnot(doc.docId) : await api.redoAnnot(doc.docId);
      setHist(h);
      if (h.page !== null) {
        const pg = h.page;
        setVers((v) => ({ ...v, [pg]: (v[pg] ?? 0) + 1 }));
        refreshAnnots();
      }
    } catch (e) {
      toast(errText(e), "error");
    }
  }, [doc.docId, refreshAnnots, toast]);

  // ---------- search ----------
  const [q, setQ] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [hitIdx, setHitIdx] = useState(0);
  const [busy, setBusy] = useState(false);
  const searchSeq = useRef(0);
  const runSearch = useCallback(async (text: string, mc: boolean) => {
    const my = ++searchSeq.current;
    if (!text.trim()) {
      setHits([]);
      setBusy(false);
      return;
    }
    setBusy(true);
    try {
      const r = await api.searchDoc(doc.docId, text, mc);
      if (my === searchSeq.current) {
        setHits(r);
        setHitIdx(0);
        if (r.length) goto(r[0].page);
      }
    } catch (e) {
      if (errText(e) !== "cancelled") toast(errText(e), "error");
    } finally {
      if (my === searchSeq.current) setBusy(false);
    }
  }, [doc.docId, goto, toast]);
  useEffect(() => {
    if (panel !== "search") return;
    const t = setTimeout(() => runSearch(q, matchCase), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, matchCase, panel]);
  const hitMap = useMemo(() => {
    const m = new Map<number, Rect4[][]>();
    hits.forEach((h) => m.set(h.page, [...(m.get(h.page) ?? []), h.rects as Rect4[]]));
    return m;
  }, [hits]);
  const curHit = useMemo(() => {
    const h = hits[hitIdx];
    if (!h) return null;
    let i = 0;
    for (let k = 0; k < hitIdx; k++) if (hits[k].page === h.page) i++;
    return { page: h.page, i };
  }, [hits, hitIdx]);
  const stepHit = (d: number) => {
    if (!hits.length) return;
    const k = (hitIdx + d + hits.length) % hits.length;
    setHitIdx(k);
    goto(hits[k].page);
  };

  // ---------- bookmarks / info ----------
  const [bms, setBms] = useState<Bookmark[]>([]);
  const loadBms = useCallback(async () => setBms(await api.listBookmarks(doc.libId).catch(() => [])), [doc.libId]);
  useEffect(() => { loadBms(); }, [loadBms]);
  const isBm = bms.some((b) => b.page === page);
  const toggleBm = async () => {
    await api.toggleBookmark(doc.libId, page, "Page " + (page + 1)).catch(() => {});
    loadBms();
  };
  const [info, setInfo] = useState<DocInfo | null>(null);

  useEffect(() => {
    if (panel === "annots") refreshAnnots();
    if (panel === "info") api.docInfo(doc.docId).then(setInfo).catch(() => {});
    if (panel === "bookmarks") loadBms();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panel]);

  const openPanel = (p: Panel) => setPanel((cur) => (cur === p ? null : p));

  const stars = useMemo(
    () => (annots ?? []).filter((a) => a.star).sort((a, b) => a.page - b.page || b.rect[3] - a.rect[3]),
    [annots],
  );
  const jumpToStar = (a: AnnotInfo) => {
    const ph = sizes[a.page]?.[1] ?? 842;
    goto(a.page, Math.max(0, ph - a.rect[3]));
    setFlash({ page: a.page, rect: a.rect as Rect4, k: Date.now() });
    window.setTimeout(() => setFlash((f) => (f && Date.now() - f.k >= 1900 ? null : f)), 2000);
  };
  const removeStar = useCallback(async (a: AnnotInfo) => {
    try {
      await api.deleteAnnot(doc.docId, a.page, a.index);
      setVers((v) => ({ ...v, [a.page]: (v[a.page] ?? 0) + 1 }));
      refreshAnnots();
    } catch (e) {
      toast(errText(e), "error");
    }
  }, [doc.docId, refreshAnnots, toast]);
  const jumpStar = (d: number) => {
    if (!stars.length) return toast("No stars in this PDF yet.");
    const target = d > 0 ? stars.find((s) => s.page > page) ?? stars[0] : [...stars].reverse().find((s) => s.page < page) ?? stars[stars.length - 1];
    jumpToStar(target);
  };

  // ---------- print ----------
  const print = async () => {
    const root = document.getElementById("print-root")!;
    root.innerHTML = "";
    const last = Math.min(n, 400);
    if (n > 400) toast("Printing the first 400 pages.");
    const imgs: HTMLImageElement[] = [];
    for (let i = 0; i < last; i++) {
      const im = new Image();
      im.src = pageUrl(doc.docId, i, 1400, vers[i] ?? 0);
      root.appendChild(im);
      imgs.push(im);
    }
    await Promise.all(imgs.map((i) => i.decode().catch(() => {})));
    window.addEventListener("afterprint", () => (root.innerHTML = ""), { once: true });
    window.print();
  };

  // ---------- keyboard ----------
  const kb = useRef<(e: KeyboardEvent) => void>();
  kb.current = (e: KeyboardEvent) => {
    if (dialogOpen) return;
    const t = e.target as HTMLElement;
    const typing = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
    const ctrl = e.ctrlKey || e.metaKey;
    // user-changeable shortcuts (Settings > Keyboard shortcuts)
    const combo = eventCombo(e);
    if (combo) {
      const hit = SHORTCUTS.find((x) => shortcutOf(prefs, x.id) === combo);
      if (hit && (combo.includes("Ctrl+") || (!typing && !e.altKey))) {
        e.preventDefault();
        switch (hit.id) {
          case "find": setPanel("search"); setTimeout(() => document.getElementById("find-input")?.focus(), 30); break;
          case "print": print(); break;
          case "save": api.saveNow(doc.docId); break;
          case "bookmark": toggleBm(); break;
          case "zoomIn": zoomBy(1.15); break;
          case "zoomOut": zoomBy(1 / 1.15); break;
          case "fitPage": if (mode === "book") setBookZoom(1); else setZoomMode("fitPage"); break;
          case "nextPage": step(mode === "book" && rtl ? -1 : 1); break;
          case "prevPage": step(mode === "book" && rtl ? 1 : -1); break;
          case "tools": setOpen((v) => !v); break;
          case "stars": setStarOpen((v) => !v); break;
        }
        return;
      }
    }
    if (ctrl && !e.shiftKey && e.key.toLowerCase() === "z") { e.preventDefault(); stepHistory("undo"); return; }
    if (ctrl && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) { e.preventDefault(); stepHistory("redo"); return; }
    if (e.key === "Escape") {
      if (starOpen) setStarOpen(false);
      else if (open) setOpen(false);
      else if (panel) setPanel(null);
      else if (tool !== "select") setTool("select");
      return;
    }
    if (typing || ctrl || e.altKey) return;
    if ((e.key === "PageDown" || e.key === " ") && (mode === "single" || mode === "book")) { e.preventDefault(); step(1); }
    else if (e.key === "PageUp" && (mode === "single" || mode === "book")) { e.preventDefault(); step(-1); }
    else if (e.key === "Home") { e.preventDefault(); goto(0); }
    else if (e.key === "End") { e.preventDefault(); goto(n - 1); }
  };
  useEffect(() => {
    const h = (e: KeyboardEvent) => kb.current?.(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const h = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        zoomBy(e.deltaY < 0 ? 1.1 : 1 / 1.1);
      }
    };
    el.addEventListener("wheel", h, { passive: false });
    return () => el.removeEventListener("wheel", h);
  }, [zoomBy]);

  // clicking anywhere outside collapses the toolbar and the star list
  useEffect(() => {
    if (!open && !starOpen) return;
    const h = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (open && !t?.closest?.(".tools-zone")) setOpen(false);
      if (starOpen && !t?.closest?.(".star-zone")) setStarOpen(false);
    };
    document.addEventListener("pointerdown", h, true);
    return () => document.removeEventListener("pointerdown", h, true);
  }, [open, starOpen]);
  const tm = useMorph(open, 320);
  const sm = useMorph(starOpen, 320);
  const pm = useMorph(!!panel, 280);
  const lastPanel = useRef<Panel>(null);
  if (panel) lastPanel.current = panel;
  const pnl = panel ?? lastPanel.current;

  // ---------- context ----------
  const ctx: Ctx = {
    docId: doc.docId, sizes, scale, vers, tool, color, penWidth, readOnly: doc.info.read_only,
    colors: prefs.colors, setColor, getData, annotate, hits: hitMap, curHit, toast, page, goto,
    stars, removeStar, flash, askAi,
  };

  const recoverNow = async () => {
    setRecoveryAsk(false);
    try {
      const c = await api.recoverApply(doc.docId);
      toast(c ? `Recovered ${c} annotation${c > 1 ? "s" : ""}.` : "Nothing to recover.");
      setVers(Object.fromEntries(Array.from({ length: n }, (_, i) => [i, 1])));
      setAnnots(null);
    } catch (e) {
      toast(errText(e), "error");
    }
  };

  const pct = mode === "book" ? "Book" : Math.round((scale / BASE) * 100) + "%";
  const locked = !!doc.info.read_only;
  const toolIcon = tool === "pen" ? "pen" : tool === "rect" ? "rect" : tool === "circle" ? "circle" : tool === "note" ? "note" : "tools";

  return (
    <div className="reader">
      <div className="stage" ref={stage} style={{ position: "relative", flex: 1, minWidth: 0 }}>
        {mode === "continuous" && <ContinuousView ctx={ctx} jump={jump} onVisiblePage={setPage} focusKey={focusKey} />}
        {mode === "single" && <SingleView ctx={ctx} onNav={(d) => step(d)} focusKey={focusKey} jump={jump} />}
        {mode === "book" && <BookView ctx={ctx} rtl={rtl} gap={prefs.bookGap} onSpread={setPage} size={area} />}
        {mode === "grid" && (
          <GridView ctx={ctx} thumb={thumb} onPick={(p) => { setMode(prevMode.current); goto(p); setFocusKey((k) => k + 1); }} />
        )}

        {recoveryAsk && (
          <div className="banner" style={{ position: "absolute", top: 8, left: 8, right: 8, zIndex: 45 }}>
            <Icon n="alert" /> <span style={{ flex: 1 }}>Unsaved annotations from an earlier session were found for this file.</span>
            <button className="btn small primary" onClick={recoverNow}>Recover</button>
            <button className="btn small" onClick={() => { api.recoverDiscard(doc.path); setRecoveryAsk(false); }}>Discard</button>
          </div>
        )}
        {roNote && doc.info.read_only && (
          <div className="banner err" style={{ position: "absolute", top: recoveryAsk ? 60 : 8, left: 8, right: 8, zIndex: 44 }}>
            <Icon n="lock" /> <span style={{ flex: 1 }}>{doc.info.read_only}</span>
            <button className="icon-btn tiny" onClick={() => setRoNote(false)}><Icon n="x" size={14} /></button>
          </div>
        )}

        <AiChat ctx={ctx} docName={doc.name} prefs={prefs} open={aiOpen} setOpen={setAiOpen} sel={aiSel} onOpenSettings={onOpenSettings} onPrefs={onPrefs} />
        <div className="tools-zone">
          {tm.mounted && (
            <div className={"tools-wrap " + tm.cls}>
        {mode === "grid" && (
          <div className="dock">
            <span className="opt" style={{ color: "var(--text3)", fontSize: 12 }}>Size</span>
            <input type="range" min={90} max={360} value={thumb} onChange={(e) => setThumb(+e.target.value)} />
          </div>
        )}

        {mode !== "grid" && (
          <>
            <div className="dock">
              {locked && <span title={doc.info.read_only ?? ""} style={{ display: "grid", placeItems: "center", padding: "0 6px", color: "var(--danger)" }}><Icon n="lock" /></span>}
              <button className="icon-btn" title="Undo (Ctrl Z)" disabled={hist.undo === 0 || locked} onClick={() => stepHistory("undo")}><Icon n="undo" /></button>
              <button className="icon-btn" title="Redo (Ctrl Y)" disabled={hist.redo === 0 || locked} onClick={() => stepHistory("redo")}><Icon n="redo" /></button>
              <span className="sep" />
              <LiquidTabs
                value={tool}
                onChange={(v) => setTool(v === tool && v !== "select" ? "select" : v)}
                tabs={[
                  { id: "select", icon: "cursor", title: "Select text (highlight, underline, star…)" },
                  { id: "pen", icon: "pen", title: "Pen", disabled: locked },
                  { id: "rect", icon: "rect", title: "Rectangle", disabled: locked },
                  { id: "circle", icon: "circle", title: "Circle", disabled: locked },
                  { id: "note", icon: "note", title: "Sticky note", disabled: locked },
                ]} />
              <span className="sep" />
              {prefs.colors.map((c) => (
                <button key={c} className={"sw" + (c === color ? " on" : "")} style={{ background: c }} onClick={() => setColor(c)} aria-label={"Color " + c} />
              ))}
              {(tool === "pen" || tool === "rect" || tool === "circle") && <input className="opt" type="range" min={1} max={14} step={0.5} value={penWidth} title={"Thickness " + penWidth} onChange={(e) => setPenWidth(+e.target.value)} />}
              <span className="sep opt" />
              <button className="icon-btn opt" title="Previous starred section" onClick={() => jumpStar(-1)}><Icon n="left" size={16} /></button>
              <span style={{ color: "#FFB800", display: "grid" }}><Icon n="star" size={16} /></span>
              <button className="icon-btn opt" title="Next starred section" onClick={() => jumpStar(1)}><Icon n="right" size={16} /></button>
            </div>
          </>
        )}

        <div className="dock">
          {mode !== "grid" && (
            <>
              <button className="icon-btn" title="Previous" onClick={() => step(-1)}><Icon n="left" /></button>
              <span className="pg">
                <input
                  value={String(page + 1)}
                  onChange={(e) => { const v = parseInt(e.target.value || "0", 10); if (!isNaN(v) && v >= 1 && v <= n) goto(v - 1); }}
                  onFocus={(e) => e.target.select()}
                  aria-label="Page number"
                />
                <span>/ {n}</span>
              </span>
              <button className="icon-btn" title="Next" onClick={() => step(1)}><Icon n="right" /></button>
              <span className="sep" />
              <button className="icon-btn" title="Zoom out (Ctrl −)" onClick={() => zoomBy(1 / 1.15)}><Icon n="minus" /></button>
              <span className="zoom">{pct}</span>
              <button className="icon-btn" title="Zoom in (Ctrl +)" onClick={() => zoomBy(1.15)}><Icon n="plus" /></button>
              {mode !== "book" && (
                <>
                  <button className={"icon-btn opt" + (zoomMode === "fitWidth" ? " on" : "")} title="Fit width" onClick={() => setZoomMode("fitWidth")}><Icon n="scroll" /></button>
                  <button className={"icon-btn opt" + (zoomMode === "fitPage" ? " on" : "")} title="Fit page (Ctrl 0)" onClick={() => setZoomMode("fitPage")}><Icon n="single" /></button>
                  <button className={"icon-btn opt" + (zoomMode === "actual" ? " on" : "")} title="Actual size" onClick={() => setZoomMode("actual")}><span style={{ fontSize: 11, fontWeight: 700 }}>1:1</span></button>
                </>
              )}
              <span className="sep" />
            </>
          )}
          <button className={"icon-btn" + (isBm ? " on" : "")} title="Bookmark this page (Ctrl D)" onClick={toggleBm}><Icon n="bookmark" /></button>
          <button className={"icon-btn" + (panel === "search" ? " on" : "")} title="Find (Ctrl F)" onClick={() => openPanel("search")}><Icon n="search" /></button>
          <button className={"icon-btn" + (panel === "annots" ? " on" : "")} title="Annotations" onClick={() => openPanel("annots")}><Icon n="highlight" /></button>
          <button className={"icon-btn opt" + (panel === "info" ? " on" : "")} title="Document info" onClick={() => openPanel("info")}><Icon n="info" /></button>
          <button className="icon-btn opt" title="Print (Ctrl P)" onClick={print}><Icon n="print" /></button>
          <button className={"icon-btn" + (zen ? " on" : "")} title="Distraction-free reading" onClick={() => setZen(!zen)}><Icon n="eye" /></button>
          <button className={"icon-btn opt" + (fullscreen ? " on" : "")} title="Full screen (F11)" onClick={toggleFullscreen}><Icon n="fullscreen" /></button>
        </div>
            </div>
          )}
          <button className={"sphere glass" + (open ? " on" : "") + (tool !== "select" ? " active" : "")} title="Tools" onClick={() => setOpen(true)}><Icon n={toolIcon} size={18} /></button>
        </div>
        <div className="star-zone">
          {sm.mounted && (
            <div className={"star-win glass " + sm.cls}>
              <header><span className="st"><Icon n="star" size={16} /></span><h3>Starred in this PDF</h3><span className="cnt">{stars.length}</span></header>
              <div className="star-list">
                {stars.length === 0 && <div className="empty-s">Nothing starred yet.<br />Select text, then tap the star.</div>}
                {stars.map((a) => (
                  <div key={a.page + "-" + a.index} className="item" onClick={() => jumpToStar(a)}>
                    <span className="st"><Icon n="star" size={15} /></span>
                    <div className="t">{a.snippet || a.contents.replace("★", "").trim() || "Starred section"}<small>Page {a.page + 1}</small></div>
                    <button className="icon-btn tiny" title="Remove star" disabled={locked} onClick={(e) => { e.stopPropagation(); removeStar(a); }}><Icon n="x" size={13} /></button>
                  </div>
                ))}
              </div>
            </div>
          )}
          <button className={"sphere glass star" + (starOpen ? " on" : "")} title="Starred in this PDF" onClick={() => setStarOpen(true)}>
            <Icon n="star" size={18} />
            {stars.length > 0 && <i className="badge">{stars.length > 99 ? "99+" : stars.length}</i>}
          </button>
        </div>
      </div>

      {pm.mounted && (
        <aside className={"panel-side glass " + pm.cls}>
          <header>
            <h3>{pnl === "annots" ? "Annotations" : pnl === "search" ? "Find in document" : pnl === "bookmarks" ? "Bookmarks" : "Document info"}</h3>
            {pnl !== "bookmarks" && pnl !== "info" ? null : null}
            <button className={"icon-btn tiny" + (pnl === "bookmarks" ? " on" : "")} title="Bookmarks" onClick={() => setPanel("bookmarks")}><Icon n="bookmark" size={15} /></button>
            <button className="icon-btn tiny" title="Close" onClick={() => setPanel(null)}><Icon n="x" size={15} /></button>
          </header>
          <div className="panel-body">
            {pnl === "search" && (
              <>
                <input id="find-input" className="input" autoFocus placeholder="Search this PDF…" value={q} onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); stepHit(e.shiftKey ? -1 : 1); } }} />
                <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 2px", fontSize: 12.5 }}>
                  <label style={{ display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} /> Match case</label>
                  <span className="spacer" />
                  <span>{busy ? "Searching…" : hits.length ? `${hitIdx + 1} of ${hits.length}${hits.length >= 500 ? "+" : ""}` : q ? "No results" : ""}</span>
                  <button className="icon-btn tiny" onClick={() => stepHit(-1)} title="Previous (Shift Enter)"><Icon n="left" size={14} /></button>
                  <button className="icon-btn tiny" onClick={() => stepHit(1)} title="Next (Enter)"><Icon n="right" size={14} /></button>
                </div>
                {hits.slice(0, 200).map((h, i) => (
                  <div key={i} className="item" onClick={() => { setHitIdx(i); goto(h.page); }} style={i === hitIdx ? { background: "var(--accent-soft)" } : undefined}>
                    <div className="t">Page {h.page + 1}</div>
                  </div>
                ))}
              </>
            )}
            {pnl === "annots" && (
              <>
                {(annots ?? []).length === 0 && <div className="empty" style={{ padding: 24 }}>No annotations yet.<br />Select some text, or pick a tool in the bottom bar.</div>}
                {(annots ?? []).length > 0 && stars.length > 0 && <div style={{ padding: "2px 4px 8px", fontSize: 12.5, color: "var(--text3)" }}>★ {stars.length} starred section{stars.length > 1 ? "s" : ""}</div>}
                {(annots ?? []).map((a) => (
                  <div key={a.page + "-" + a.index} className="item" onClick={() => goto(a.page)}>
                    <span className="dot" style={{ background: a.star ? "#FFB800" : a.kind === "highlight" ? "#FFD60A" : a.kind === "note" ? "#0A84FF" : "#8E8E93" }} />
                    <div className="t">
                      {a.snippet || a.contents.replace("★", "").trim() || KIND_LABEL[a.kind] || a.kind}
                      <small>{a.star ? "★ Starred" : KIND_LABEL[a.kind] ?? a.kind} · page {a.page + 1}</small>
                    </div>
                    <button className="icon-btn tiny" title="Delete" disabled={locked} onClick={async (e) => {
                      e.stopPropagation();
                      try {
                        await api.deleteAnnot(doc.docId, a.page, a.index);
                        setVers((v) => ({ ...v, [a.page]: (v[a.page] ?? 0) + 1 }));
                        refreshAnnots();
                      } catch (err) { toast(errText(err), "error"); }
                    }}><Icon n="trash" size={14} /></button>
                  </div>
                ))}
              </>
            )}
            {pnl === "bookmarks" && (
              <>
                <button className="btn small" style={{ margin: "4px 2px 8px" }} onClick={toggleBm}>{isBm ? "Remove bookmark from this page" : "Bookmark this page"}</button>
                {bms.length === 0 && <div className="empty" style={{ padding: 24 }}>No bookmarks in this document.</div>}
                {bms.map((b) => (
                  <div key={b.id} className="item" onClick={() => goto(b.page)}>
                    <Icon n="bookmark" size={16} /><div className="t">{b.label || "Page " + (b.page + 1)}<small>Page {b.page + 1}</small></div>
                  </div>
                ))}
              </>
            )}
            {pnl === "info" && (
              <div className="kv">
                <b>Title</b><span>{info?.title || doc.name}</span>
                <b>Author</b><span>{info?.author || "—"}</span>
                <b>Subject</b><span>{info?.subject || "—"}</span>
                <b>Pages</b><span>{info?.pages ?? n}</span>
                <b>Size</b><span>{info ? fmtSize(info.size) : "—"}</span>
                <b>Producer</b><span>{info?.producer || "—"}</span>
                <b>Created</b><span>{info?.created || "—"}</span>
                <b>Location</b><span>{doc.path}</span>
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}

export { hexToRgb, imgWidth };
