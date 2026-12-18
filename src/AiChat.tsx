import React, { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, errText, openLink, type Prefs } from "./api";
import { renderMd } from "./md";
import { AiError, listModels, type AiModel, pickDefault, streamChat, type Part, type Turn } from "./ai";
import type { Ctx } from "./ctx";
import AiSetup from "./AiSetup";
import { Dropdown, LiquidTabs } from "./kit";
import { Icon, useMorph } from "./ui";

type Scope = "page" | "selection" | "doc";
interface Msg { id: number; role: "user" | "ai"; text: string; thinking?: string; label?: string; note?: string; error?: AiError | string; pending?: boolean; stopped?: boolean; code?: boolean }
export interface AiSel { text: string; page: number; k: number }

const ACK = "pl-ai-ack";
const QUICK: [string, string, boolean?][] = [
  ["Summarize", "Summarize this in simple words."],
  ["Key points", "List the key points as short bullets."],
  ["Explain simply", "Explain this in very simple words, as if I am new to the topic."],
  ["Solve the maths", "Solve every maths problem here step by step, and double-check the answers.", true],
];

function Md({ text }: { text: string }) {
  const deferred = useDeferredValue(text);
  const html = useMemo(() => renderMd(deferred), [deferred]);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // a "Copy" button on every code block
    ref.current?.querySelectorAll("pre").forEach((pre) => {
      if (pre.querySelector(".code-copy")) return;
      const b = document.createElement("button");
      b.type = "button"; b.className = "code-copy"; b.textContent = "Copy";
      pre.appendChild(b);
    });
  }, [html]);
  const click = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    const a = t.closest("a");
    if (a) { e.preventDefault(); const h = a.getAttribute("href") ?? ""; if (/^https?:/i.test(h)) openLink(h); return; }
    if (t.classList.contains("code-copy")) {
      const code = t.parentElement?.querySelector("code")?.textContent ?? "";
      navigator.clipboard?.writeText(code).then(() => { t.textContent = "Copied"; setTimeout(() => (t.textContent = "Copy"), 1200); }).catch(() => {});
    }
  };
  return <div className="md" ref={ref} onClick={click} dangerouslySetInnerHTML={{ __html: html }} />;
}

interface Props { ctx: Ctx; docName: string; prefs: Prefs; open: boolean; setOpen: (v: boolean) => void; sel: AiSel | null; onOpenSettings: () => void; onPrefs: (p: Partial<Prefs>) => void }

export default function AiChat({ ctx, docName, prefs, open, setOpen, sel, onOpenSettings, onPrefs }: Props) {
  const [justSetup, setJustSetup] = useState(false);
  const [models, setModels] = useState<AiModel[]>([]);
  const [secs, setSecs] = useState(0);
  const [wide, setWide] = useState(false);
  const m = useMorph(open, 300);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [scope, setScope] = useState<Scope>("page");
  const [ack, setAck] = useState(() => localStorage.getItem(ACK) === "1");
  const abort = useRef<AbortController | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const inp = useRef<HTMLTextAreaElement>(null);
  const idc = useRef(1);

  useEffect(() => { if (open && prefs.aiKey && models.length === 0) listModels(prefs.aiKey).then(setModels).catch(() => {}); /* eslint-disable-next-line */ }, [open, prefs.aiKey]);
  useEffect(() => {
    if (!busy) { setSecs(0); return; }
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [busy]);
  useEffect(() => { setMsgs([]); setScope("page"); abort.current?.abort(); }, [ctx.docId]);
  useEffect(() => { if (sel) { setScope("selection"); setTimeout(() => inp.current?.focus(), 350); } }, [sel?.k]);
  useEffect(() => { body.current?.scrollTo({ top: body.current.scrollHeight }); }, [msgs, status]);
  useEffect(() => { const el = inp.current; if (el) { el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight, 110) + "px"; } }, [input]);

  const addMsg = (x: Omit<Msg, "id">) => { const id = idc.current++; setMsgs((ms) => [...ms, { ...x, id }]); return id; };
  const patch = (id: number, p: Partial<Msg> | ((x: Msg) => Partial<Msg>)) => setMsgs((ms) => ms.map((x) => (x.id === id ? { ...x, ...(typeof p === "function" ? p(x) : p) } : x)));

  const buildContext = async (signal: AbortSignal): Promise<{ label: string; text: string; images: string[]; note?: string } | null> => {
    if (scope === "selection") {
      if (!sel?.text.trim()) { addMsg({ role: "ai", text: "Select some text on the page first, then tap the ✨ button in the little bar that appears." }); return null; }
      return { label: `Selected text (page ${sel.page + 1})`, text: sel.text, images: [] };
    }
    if (scope === "page") {
      const d = await ctx.getData(ctx.page);
      const t = (d?.text ?? "").replace(/\r\n/g, "\n").trim();
      if (t.length < 40) {
        setStatus("Taking a picture of the page…");
        const b64 = await api.pageImageB64(ctx.docId, ctx.page, 1400);
        return { label: `Page ${ctx.page + 1} (as a picture)`, text: "", images: [b64], note: "This page has no selectable text, so I sent a picture of it." };
      }
      return { label: `Page ${ctx.page + 1}`, text: t, images: [] };
    }
    const n = ctx.sizes.length, MAX = 120_000, parts: string[] = [];
    let chars = 0, last = -1, empty = 0;
    for (let s = 0; s < n && chars < MAX; s += 8) {
      if (signal.aborted) throw new DOMException("aborted", "AbortError");
      setStatus(`Reading pages ${s + 1}–${Math.min(n, s + 8)} of ${n}…`);
      const idx = Array.from({ length: Math.min(8, n - s) }, (_, k) => s + k);
      const ds = await Promise.all(idx.map((p) => api.pageText(ctx.docId, p).catch(() => "")));
      for (let k = 0; k < idx.length && chars < MAX; k++) {
        const t = (ds[k] ?? "").replace(/\r\n/g, "\n").trim();
        if (t.length < 20) empty++;
        parts.push(`[Page ${idx[k] + 1}]\n${t}`);
        chars += t.length; last = idx[k];
      }
    }
    const note = last < n - 1 ? `Only pages 1–${last + 1} of ${n} fit in one go. Ask about a page or a selection for the rest.` : empty > n / 2 ? "Many pages have no selectable text (a scan?). Use “Page” to send a picture instead." : undefined;
    return { label: last < n - 1 ? `Pages 1–${last + 1} of ${n}` : `Whole PDF (${n} pages)`, text: parts.join("\n\n"), images: [], note };
  };

  const send = async (prompt: string, opts?: { deep?: boolean; calc?: boolean }) => {
    prompt = prompt.trim();
    if (!prompt || busy) return;
    const key = prefs.aiKey.trim();
    setInput("");
    addMsg({ role: "user", text: prompt, label: scope === "page" ? `Page ${ctx.page + 1}` : scope === "selection" ? "Selection" : "Whole PDF" });
    setBusy(true);
    const ac = new AbortController();
    abort.current = ac;
    let aiId = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    let firstText = false;
    try {
      const c = await buildContext(ac.signal);
      if (!c) return;
      const sent = c.text.length + prompt.length;
      setStatus(c.images.length ? "Sent a picture of the page to Google. Waiting for the first words…" : `Sent ${sent.toLocaleString()} characters to Google. Waiting for the first words…`);
      // only a very long safety limit (8 minutes), so slow big models are never cut off early
      timer = setTimeout(() => { timedOut = true; ac.abort(); }, 480_000);
      let model = prefs.aiModel;
      if (!model) model = pickDefault(await listModels(key));
      if (!model) throw new AiError("model", "No usable model was found for this key.");
      const history: Turn[] = msgs.filter((x) => !x.error && !x.pending && x.text).slice(-8).map((x) => ({ role: x.role === "user" ? "user" : "model", parts: [{ text: x.text }] }));
      const cur: Part[] = [{ text: `PDF: "${docName}" — ${c.label}\n${c.text ? `"""\n${c.text}\n"""\n` : ""}\nUser: ${prompt}` }, ...c.images.map((data) => ({ inline_data: { mime_type: "image/jpeg", data } }))];
      aiId = addMsg({ role: "ai", text: "", pending: true, note: c.note });
      let code = opts?.calc ?? prefs.aiCalc;
      const fast = !(opts?.deep ?? prefs.aiDeep);
      const run = () => streamChat({ key, model: model!, turns: [...history, { role: "user", parts: cur }], code, fast, signal: ac.signal, onThought: (t) => { setStatus(""); patch(aiId, (x) => ({ thinking: (x.thinking ?? "") + t })); }, onText: (t) => { if (!firstText) { firstText = true; setStatus(""); } if (timer) { clearTimeout(timer); timer = undefined; } patch(aiId, (x) => ({ text: x.text + t })); } });
      let res;
      try { res = await run(); } catch (e) { if (e instanceof AiError && e.kind === "tool" && code) { code = false; res = await run(); } else throw e; }
      patch(aiId, (x) => ({ pending: false, code: res.usedCode, text: x.text || "(The AI sent an empty answer. Try asking again.)" }));
    } catch (e) {
      if (timedOut) { const msg = new AiError("other", "Google took more than 8 minutes, so I stopped waiting. Try “Page” or “Selection” instead of the whole PDF, or switch to Fast mode or a “Lite” model."); if (aiId) patch(aiId, { pending: false, error: msg }); else addMsg({ role: "ai", text: "", error: msg }); }
      else if ((e as Error)?.name === "AbortError") { if (aiId) patch(aiId, { pending: false, stopped: true }); else addMsg({ role: "ai", text: "Stopped.", stopped: true }); }
      else if (aiId) patch(aiId, (x) => ({ pending: false, error: e instanceof AiError ? e : errText(e), text: x.text }));
      else addMsg({ role: "ai", text: "", error: e instanceof AiError ? e : errText(e) });
    } finally {
      if (timer) clearTimeout(timer);
      setBusy(false); setStatus(""); abort.current = null;
    }
  };

  const stop = () => abort.current?.abort();
  const copy = (t: string) => { navigator.clipboard?.writeText(t).then(() => ctx.toast("Copied")).catch(() => {}); };
  const noKey = !prefs.aiKey.trim();

  return (
    <div className="ai-zone">
      <button className={"ai-fab glass" + (open ? " on" : "")} title="Ask AI about this PDF" onClick={() => setOpen(!open)}>
        <Icon n="sparkles" size={16} /><span>AI</span>
      </button>
      {m.mounted && (
        <div className={"ai-win glass " + m.cls + (wide ? " wide" : "")}>
          <header>
            <span className="ic"><Icon n="sparkles" size={18} /></span>
            <div className="ttl"><h3>Ask AI</h3>
              {noKey ? <small>Not set up yet</small> : models.length > 0
                ? <Dropdown className="dd-mini" label="Choose the AI model" value={prefs.aiModel || models[0].id} onChange={(v) => onPrefs({ aiModel: v })}
                    options={(models.some((m) => m.id === prefs.aiModel) || !prefs.aiModel ? models : [{ id: prefs.aiModel, name: prefs.aiModel }, ...models]).map((m) => ({ value: m.id, label: m.name }))} />
                : <small>{prefs.aiModel || "Gemini"}</small>}
            </div>
            <button className="icon-btn tiny" title={wide ? "Make the window smaller" : "Make the window bigger (good for tables)"} onClick={() => setWide(!wide)}><Icon n={wide ? "restore" : "fullscreen"} size={16} /></button>
            {!noKey && !justSetup && <button className={"chip-btn mini" + (prefs.aiDeep ? " on" : "")} title={prefs.aiDeep ? "Deep: thinks longer. Better for hard maths, but slower. Tap for Fast." : "Fast: thinks only a little. Tap for Deep (better for hard maths, slower)."} onClick={() => onPrefs({ aiDeep: !prefs.aiDeep })}><Icon n={prefs.aiDeep ? "brain" : "zap"} size={14} />{prefs.aiDeep ? "Deep" : "Fast"}</button>}
            {msgs.length > 0 && <button className="icon-btn tiny" title="Clear chat" onClick={() => { stop(); setMsgs([]); }}><Icon n="trash" size={16} /></button>}
            <button className="icon-btn tiny" title="Close" onClick={() => setOpen(false)}><Icon n="x" size={16} /></button>
          </header>

          {noKey || justSetup ? (
            <div className="ai-wiz">
              <AiSetup onSaved={(k, m) => { setJustSetup(true); onPrefs({ aiKey: k, aiModel: m }); }}
                onFinish={() => { localStorage.setItem(ACK, "1"); setAck(true); setJustSetup(false); setTimeout(() => inp.current?.focus(), 200); }} />
            </div>
          ) : !ack ? (
            <div className="ai-setup">
              <Icon n="info" size={28} />
              <h4>Before you start</h4>
              <p>When you ask something, the text (or a picture) of the part you choose is sent to Google to get the answer. Nothing is sent until you ask. On the free plan Google may use it to improve its products, so avoid private files.</p>
              <button className="btn primary" onClick={() => { localStorage.setItem(ACK, "1"); setAck(true); }}>OK, I understand</button>
            </div>
          ) : (
            <>
              <div className="ai-body" ref={body}>
                {msgs.length === 0 && (
                  <div className="ai-empty">
                    <p>Ask about <b>{scope === "page" ? `page ${ctx.page + 1}` : scope === "selection" ? "your selected text" : "the whole PDF"}</b>. Pick what to send below.</p>
                    <div className="ai-chips">{QUICK.map(([l, q, hard]) => <button key={l} className="chip-btn" onClick={() => send(q, hard ? { deep: true, calc: true } : undefined)}>{l}</button>)}</div>
                    {scope === "selection" && !sel?.text && <p className="hint">Select text on the page, then tap ✨ in the little bar.</p>}
                  </div>
                )}
                {msgs.map((x) => (
                  <div key={x.id} className={"msg " + x.role + (x.error ? " err" : "")}>
                    {x.role === "user" ? (
                      <><div className="bub">{x.text}</div>{x.label && <small>{x.label}</small>}</>
                    ) : (
                      <>
                        {x.note && <div className="note"><Icon n="info" size={14} />{x.note}</div>}
                        {x.thinking && <details className="thought" open={x.pending && !x.text}><summary>{x.pending && !x.text ? <>Thinking… {secs}s</> : "Show how it thought"}</summary><Md text={x.thinking} /></details>}
                        {x.pending && !x.text && !x.thinking && <div className="waiting"><div className="dots"><i /><i /><i /></div>{secs >= 3 && <span>Working… {secs}s</span>}{secs >= 30 && <small>Big models can take a while on hard questions. You can wait, or press Stop and try Fast mode or a “Lite” model.</small>}</div>}
                        {x.text && <Md text={x.text} />}
                        {x.error && (
                          <div className="errbox"><Icon n="alert" size={16} /><span>{typeof x.error === "string" ? x.error : x.error.message}</span>
                            {typeof x.error !== "string" && (x.error.kind === "key" || x.error.kind === "model") && <button className="btn small" onClick={() => { setOpen(false); onOpenSettings(); }}>Settings</button>}
                          </div>
                        )}
                        {x.stopped && <small className="mut">Stopped</small>}
                        {!x.pending && x.text && !x.error && (
                          <div className="acts">{x.code && <span className="calc"><Icon n="check" size={14} />Checked with the calculator</span>}<button className="icon-btn tiny" title="Copy" onClick={() => copy(x.text)}><Icon n="copy" size={16} /></button></div>
                        )}
                      </>
                    )}
                  </div>
                ))}
                {status && <div className="ai-status">{status}</div>}
              </div>
              <footer>
                <LiquidTabs value={scope} onChange={setScope} className="ai-scope" size={15} tabs={[
                  { id: "page", icon: "file", label: "Page", title: "Send the page you are on" },
                  { id: "selection", icon: "highlight", label: "Selection", title: "Send the text you selected" },
                  { id: "doc", icon: "book", label: "Whole PDF", title: "Send the whole PDF (long PDFs are cut)" },
                ]} />
                <div className="ai-input">
                  <textarea ref={inp} rows={1} value={input} placeholder="Ask about this PDF…" onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input); } e.stopPropagation(); }} />
                  {busy
                    ? <button className="icon-btn send on" title="Stop" onClick={stop}><Icon n="stop" size={20} /></button>
                    : <button className="icon-btn send" title="Send" disabled={!input.trim()} onClick={() => send(input)}><Icon n="send" size={18} /></button>}
                </div>
              </footer>
            </>
          )}
        </div>
      )}
    </div>
  );
}
