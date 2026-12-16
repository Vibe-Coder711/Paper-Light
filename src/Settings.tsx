import React, { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, fmtSize, type Boot, type Prefs, type ScanProgress } from "./api";
import { Icon } from "./ui";

function Switch({ on, set, disabled }: { on: boolean; set: (v: boolean) => void; disabled?: boolean }) {
  return <button className={"switch" + (on ? " on" : "")} disabled={disabled} onClick={() => set(!on)} role="switch" aria-checked={on} />;
}

interface Props {
  boot: Boot;
  prefs: Prefs;
  setPrefs: (p: Prefs) => void;
  include: string[];
  exclude: string[];
  reloadRoots: () => void;
  scan: ScanProgress | null;
  startScan: () => void;
  toast: (t: string, k?: "error" | "info") => void;
}

export default function Settings({ boot, prefs, setPrefs, include, exclude, reloadRoots, scan, startScan, toast }: Props) {
  const [cache, setCache] = useState<{ thumbnails_bytes: number; backups_bytes: number } | null>(null);
  const [drives, setDrives] = useState<string[]>([]);
  const loadCache = () => api.cacheInfo().then(setCache).catch(() => {});
  useEffect(() => { loadCache(); api.listDrives().then(setDrives).catch(() => {}); }, []);
  const up = (patch: Partial<Prefs>) => setPrefs({ ...prefs, ...patch });

  const addFolder = async (kind: "include" | "exclude") => {
    const p = await open({ directory: true, multiple: false });
    if (typeof p === "string") { await api.addRoot(p, kind, prefs.backgroundScan); reloadRoots(); }
  };
  const addDrive = async (d: string) => { await api.addRoot(d, "include", prefs.backgroundScan); reloadRoots(); };
  const rm = async (p: string) => { await api.removeRoot(p, prefs.backgroundScan); reloadRoots(); };

  return (
    <div className="settings">
      <h1>Settings</h1>

      <div className="sect"><h3>Appearance</h3>
        <div className="set-row"><div className="l">Theme</div>
          <select value={prefs.theme} onChange={(e) => up({ theme: e.target.value as Prefs["theme"] })}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></div>
        <div className="set-row"><div className="l">Reduce transparency<small>Turns off the glass blur. Saves battery and GPU on older laptops.</small></div>
          <Switch on={prefs.reduceGlass} set={(v) => up({ reduceGlass: v })} /></div>
      </div>

      <div className="sect"><h3>Reading</h3>
        <div className="set-row"><div className="l">Default reading mode</div>
          <select value={prefs.defaultMode} onChange={(e) => up({ defaultMode: e.target.value as Prefs["defaultMode"] })}><option value="continuous">Continuous</option><option value="single">Single page</option><option value="book">Book</option><option value="grid">Grid</option></select></div>
        <div className="set-row"><div className="l">Default zoom</div>
          <select value={prefs.defaultZoom} onChange={(e) => up({ defaultZoom: e.target.value as Prefs["defaultZoom"] })}><option value="fitWidth">Fit width</option><option value="fitPage">Fit page</option><option value="actual">Actual size</option></select></div>
        <div className="set-row"><div className="l">Book view: right-to-left<small>For manga and right-to-left languages.</small></div><Switch on={prefs.bookRtl} set={(v) => up({ bookRtl: v })} /></div>
        <div className="set-row"><div className="l">Book view: page spacing ({prefs.bookGap}px)</div>
          <input type="range" min={0} max={40} value={prefs.bookGap} onChange={(e) => up({ bookGap: +e.target.value })} /></div>
        <div className="set-row"><div className="l">Thumbnail size ({prefs.thumbSize}px)</div>
          <input type="range" min={110} max={320} value={prefs.thumbSize} onChange={(e) => up({ thumbSize: +e.target.value })} /></div>
      </div>

      <div className="sect"><h3>Library</h3>
        <div className="set-row"><div className="l">Scan locations<small>Only these folders and drives are scanned.</small></div>
          <button className="btn small" onClick={() => addFolder("include")}>Add folder</button>
          <button className="btn small primary" onClick={startScan} disabled={!!scan && !scan.done}>{scan && !scan.done ? "Scanning…" : "Scan now"}</button>
          <div className="chips">
            {include.length === 0 && <span style={{ color: "var(--text3)" }}>Nothing added yet</span>}
            {include.map((p) => <span key={p} className="chip">{p}<button className="icon-btn tiny" onClick={() => rm(p)}><Icon n="x" size={12} /></button></span>)}
          </div>
          {drives.length > 0 && <div className="chips"><span style={{ color: "var(--text3)", fontSize: 12 }}>Drives:</span>
            {drives.filter((d) => !include.includes(d)).map((d) => <button key={d} className="btn small" onClick={() => addDrive(d)}>+ {d}</button>)}</div>}
        </div>
        <div className="set-row"><div className="l">Excluded folders</div><button className="btn small" onClick={() => addFolder("exclude")}>Exclude folder</button>
          <div className="chips">{exclude.map((p) => <span key={p} className="chip">{p}<button className="icon-btn tiny" onClick={() => rm(p)}><Icon n="x" size={12} /></button></span>)}</div></div>
        <div className="set-row"><div className="l">Watch for new PDFs in the background<small>Uses Windows file-change events, no polling.</small></div>
          <Switch on={prefs.backgroundScan} set={(v) => { up({ backgroundScan: v }); api.setBackground(v); }} /></div>
        <div className="set-row"><div className="l">Full-text indexing<small>Not available in this version. Searching inside the open PDF works with Ctrl+F.</small></div><Switch on={false} set={() => {}} disabled /></div>
      </div>

      <div className="sect"><h3>Annotations</h3>
        <div className="set-row"><div className="l">Colors</div>
          <div style={{ display: "flex", gap: 8 }}>{prefs.colors.map((c, i) => (
            <input key={i} type="color" value={c} onChange={(e) => up({ colors: prefs.colors.map((x, j) => (j === i ? e.target.value : x)) })} style={{ width: 34, height: 28, border: 0, background: "none", padding: 0 }} />))}</div></div>
        <div className="set-row"><div className="l">Pen thickness ({prefs.penWidth})</div>
          <input type="range" min={1} max={14} step={0.5} value={prefs.penWidth} onChange={(e) => up({ penWidth: +e.target.value })} /></div>
      </div>

      <div className="sect"><h3>Keyboard shortcuts</h3>
        {[["Ctrl + O", "Open PDF"], ["Ctrl + F", "Search in PDF"], ["Ctrl + P", "Print"], ["Ctrl + Plus / Minus", "Zoom in / out"], ["Ctrl + 0", "Fit page"], ["Ctrl + S", "Save pending changes now"], ["Ctrl + D", "Bookmark page"], ["← / →", "Previous / next page"], ["F11", "Full screen"], ["Esc", "Close menus, leave full screen"]].map(([k, v]) => (
          <div className="set-row" key={k}><div className="l">{v}</div><span className="kbd">{k}</span></div>))}
      </div>

      <div className="sect"><h3>Storage</h3>
        <div className="set-row"><div className="l">Thumbnail cache<small>{cache ? fmtSize(cache.thumbnails_bytes) : "…"}</small></div>
          <button className="btn small" onClick={async () => { await api.clearCache(false); loadCache(); toast("Thumbnail cache cleared."); }}>Clear</button></div>
        <div className="set-row"><div className="l">Annotation backups<small>{cache ? fmtSize(cache.backups_bytes) : "…"} · the last 3 versions of each edited PDF are kept</small></div>
          <button className="btn small" onClick={async () => { await api.clearCache(true); loadCache(); toast("Backups cleared."); }}>Clear</button></div>
      </div>

      <div className="sect"><h3>Default PDF app</h3>
        <div className="set-row"><div className="l">Paperlight never changes your defaults silently.<small>Windows 11: Settings → Apps → Default apps → search “.pdf” → choose Paperlight. Or right-click any PDF → Open with → Choose another app → Paperlight → Always.</small></div></div>
      </div>

      <div className="sect"><h3>About</h3>
        <div className="set-row"><div className="l">Paperlight {boot.version}<small>Data folder: {boot.data_dir}</small></div></div>
      </div>
    </div>
  );
}
