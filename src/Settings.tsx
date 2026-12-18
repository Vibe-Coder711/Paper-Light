import React, { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { api, fmtSize, SHORTCUTS, shortcutOf, type Boot, type Prefs, type ScanProgress } from "./api";
import { Dropdown, ShortcutRecorder, prettyCombo } from "./kit";
import { AiError, listModels, pickDefault, type AiModel } from "./ai";
import AiSetup from "./AiSetup";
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

  // AI assistant (Gemini)
  const [keyDraft, setKeyDraft] = useState(prefs.aiKey);
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<AiModel[]>([]);
  const [testing, setTesting] = useState(false);
  const [aiMsg, setAiMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [wizard, setWizard] = useState(false);
  useEffect(() => { if (prefs.aiKey) listModels(prefs.aiKey).then(setModels).catch(() => {}); /* eslint-disable-next-line */ }, []);
  const testKey = async () => {
    const k = keyDraft.trim();
    if (!k) return;
    setTesting(true); setAiMsg(null);
    try {
      const ms = await listModels(k);
      if (!ms.length) throw new AiError("model", "The key works, but no chat models were found for it.");
      setModels(ms);
      const model = ms.some((m) => m.id === prefs.aiModel) ? prefs.aiModel : pickDefault(ms);
      up({ aiKey: k, aiModel: model });
      setAiMsg({ ok: true, text: `Key works and is saved. ${ms.length} models found. Using ${model}.` });
    } catch (e) {
      setAiMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally { setTesting(false); }
  };
  const removeKey = () => { up({ aiKey: "", aiModel: "" }); setKeyDraft(""); setModels([]); setAiMsg(null); };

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
          <Dropdown align="end" value={prefs.theme} onChange={(v) => up({ theme: v })} options={[{ value: "system", label: "System", icon: "settings" }, { value: "light", label: "Light", icon: "sun" }, { value: "dark", label: "Dark", icon: "moon" }]} /></div>
        <div className="set-row"><div className="l">Reduce transparency<small>Turns off the glass blur. Saves battery and GPU on older laptops.</small></div>
          <Switch on={prefs.reduceGlass} set={(v) => up({ reduceGlass: v })} /></div>
      </div>

      <div className="sect"><h3>Reading</h3>
        <div className="set-row"><div className="l">Default reading mode</div>
          <Dropdown align="end" value={prefs.defaultMode} onChange={(v) => up({ defaultMode: v })} options={[{ value: "continuous", label: "Continuous", icon: "scroll" }, { value: "single", label: "Single page", icon: "single" }, { value: "book", label: "Book", icon: "book" }, { value: "grid", label: "Grid", icon: "grid" }]} /></div>
        <div className="set-row"><div className="l">Default zoom</div>
          <Dropdown align="end" value={prefs.defaultZoom} onChange={(v) => up({ defaultZoom: v })} options={[{ value: "fitWidth", label: "Fit width" }, { value: "fitPage", label: "Fit page" }, { value: "actual", label: "Actual size" }]} /></div>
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

      <div className="sect"><h3>AI assistant (Gemini)</h3>
        <p className="hint">Ask questions about your PDF, get summaries, solve maths. It only runs when you ask.</p>
        {!prefs.aiKey || wizard ? (
          <AiSetup onSaved={(k, m) => { setWizard(true); up({ aiKey: k, aiModel: m }); setKeyDraft(k); }} onFinish={() => { localStorage.setItem("pl-ai-ack", "1"); setWizard(false); listModels(prefs.aiKey || keyDraft).then(setModels).catch(() => {}); }} />
        ) : (<>
        <div className="set-row"><div className="l">API key<small>Saved only on this device.</small></div>
          <div className="keyrow">
            <input className="input" type={showKey ? "text" : "password"} placeholder="Paste your key (starts with AIza…)" value={keyDraft} autoComplete="off" spellCheck={false}
              onChange={(e) => { setKeyDraft(e.target.value); setAiMsg(null); }} onKeyDown={(e) => e.key === "Enter" && testKey()} />
            <button className="icon-btn" title={showKey ? "Hide key" : "Show key"} onClick={() => setShowKey(!showKey)}><Icon n={showKey ? "eyeOff" : "eye"} /></button>
          </div></div>
        <div className="set-row"><div className="l">{aiMsg ? <span className={aiMsg.ok ? "ok-txt" : "err-txt"}>{aiMsg.text}</span> : prefs.aiKey ? "A key is saved." : "No key yet."}</div>
          {prefs.aiKey && <button className="btn small" onClick={removeKey}>Remove key</button>}
          <button className="btn primary small" disabled={testing || !keyDraft.trim()} onClick={testKey}>{testing ? "Testing…" : "Test my key"}</button></div>
        <div className="set-row"><div className="l">Model<small>“Flash” models are fast and have bigger free limits. “Pro” can be better at hard maths but may not be free.</small></div>
          {models.length > 0
            ? <Dropdown align="end" value={prefs.aiModel} onChange={(v) => up({ aiModel: v })} options={models.map((m) => ({ value: m.id, label: m.name }))} />
            : <span className="hint">{prefs.aiModel || "Press “Test my key” to load the list."}</span>}</div>
        <div className="set-row"><div className="l">Use the calculator for maths<small>More exact answers, but slower. Off = faster answers.</small></div><Switch on={prefs.aiCalc} set={(v) => up({ aiCalc: v })} /></div>
        </>)}
      </div>

      {!boot.is_android && (
        <div className="sect"><h3>Keyboard shortcuts</h3>
          <p className="hint">Click a shortcut, then press the keys you want. Backspace goes back to the default.</p>
          {SHORTCUTS.map((x) => (
            <div className="set-row" key={x.id}><div className="l">{x.label}</div>
              <ShortcutRecorder value={shortcutOf(prefs, x.id)} def={x.def} onChange={(c) => {
                const next = { ...(prefs.shortcuts ?? {}) };
                if (c === null || c === x.def) delete next[x.id];
                else {
                  const clash = SHORTCUTS.find((o) => o.id !== x.id && shortcutOf(prefs, o.id) === c);
                  if (clash) return toast(`${prettyCombo(c).join(" + ")} is already used for "${clash.label}".`, "error");
                  next[x.id] = c;
                }
                up({ shortcuts: next });
              }} /></div>))}
          {[["Ctrl + O", "Open PDF"], ["Ctrl + Z / Y", "Undo / redo"], ["F11", "Full screen"], ["Esc", "Close menus, leave full screen"]].map(([k, v]) => (
            <div className="set-row" key={k}><div className="l">{v}</div><span className="kbd">{k}</span></div>))}
        </div>
      )}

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
