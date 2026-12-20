import React, { useEffect, useRef, useState } from "react";
import { openLink } from "./api";
import { AiError, listModels, pickDefault } from "./ai";
import { Icon } from "./ui";

const KEY_PAGE = "https://aistudio.google.com/apikey";
/** Finds something that looks like a key in whatever was pasted. */
const findKey = (t: string): string => {
  const m = t.match(/AIza[0-9A-Za-z_\-]{25,}/);
  if (m) return m[0];
  const one = t.trim().replace(/^["'`]+|["'`]+$/g, "");
  return /^\S{20,}$/.test(one) ? one : "";
};

/** Three-screen, one-button-at-a-time setup for the free Gemini key. */
export default function AiSetup({ onSaved, onFinish }: { onSaved: (key: string, model: string) => void; onFinish: () => void }) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [draft, setDraft] = useState("");
  const [model, setModel] = useState("");
  const [count, setCount] = useState(0);
  const checking = useRef(false);

  const check = async (raw: string) => {
    const key = findKey(raw);
    if (!key) { setErr("That doesn't look like a key. Go back to the Google page and press the small copy icon next to your key."); return; }
    if (checking.current) return;
    checking.current = true;
    setBusy(true); setErr("");
    try {
      const ms = await listModels(key);
      if (!ms.length) throw new AiError("model", "The key works, but Google gave it no chat models. Try making a new key.");
      const m = pickDefault(ms);
      setModel(m); setCount(ms.length); setDraft(key);
      onSaved(key, m);
      setStep(3);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); checking.current = false; }
  };

  const pasteBtn = async () => {
    setErr("");
    try {
      const t = await navigator.clipboard.readText();
      if (!t.trim()) return setErr("Nothing was copied yet. Go to the Google page, press the copy icon next to your key, then come back and press Paste again.");
      setDraft(t);
      check(t);
    } catch {
      setErr("The app is not allowed to read your clipboard. Please press and hold in the box below and choose Paste.");
    }
  };

  // when you come back from the browser, quietly look at the clipboard for a key
  useEffect(() => {
    if (step !== 2) return;
    const look = async () => {
      if (document.visibilityState !== "visible" || checking.current) return;
      try { const t = await navigator.clipboard.readText(); if (/AIza[0-9A-Za-z_\-]{25,}/.test(t)) { setDraft(t); check(t); } } catch { /* not allowed: the button still works */ }
    };
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => { window.removeEventListener("focus", look); document.removeEventListener("visibilitychange", look); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  return (
    <div className="wiz">
      <div className="wiz-dots" aria-label={`Step ${step} of 3`}>{[1, 2, 3].map((n) => <i key={n} className={n === step ? "on" : n < step ? "done" : ""} />)}</div>

      {step === 1 && (
        <div className="wiz-pane" key="s1">
          <h4>Step 1 of 3<small>Get your free key</small></h4>
          <p className="big">The key is like a password that lets the app use Gemini for you. It is free and takes about one minute.</p>
          <button className="btn primary big" onClick={() => { openLink(KEY_PAGE); setOpened(true); }}>
            <Icon n="open" size={20} />{opened ? "Open the Google page again" : "Open the Google page"}
          </button>
          <ol className="steps">
            <li><span><b>Sign in</b> with your Google account, if it asks.</span></li>
            <li><span>Press the button that says <b>Create API key</b>.</span></li>
            <li><span>If it asks to choose a project, <b>pick any one</b>.</span></li>
            <li><span>Press the small <b>copy icon</b> next to your new key.</span></li>
          </ol>
          <p className="hint">Google's page may look a little different. Look for the words “API key” and a copy icon.</p>
          <button className={"btn big" + (opened ? " primary" : "")} onClick={() => setStep(2)}>I copied my key — Next</button>
          <button className="linkbtn" onClick={() => setStep(2)}>I already have a key</button>
        </div>
      )}

      {step === 2 && (
        <div className="wiz-pane" key="s2">
          <h4>Step 2 of 3<small>Paste your key</small></h4>
          <p className="big">Come back here and press the button. The app will check it for you.</p>
          <button className="btn primary big" disabled={busy} onClick={pasteBtn}>
            {busy ? <><span className="spin" />Checking…</> : <><Icon n="copy" size={20} />Paste my key</>}
          </button>
          <div className="or"><span>or paste it here</span></div>
          <input className="input" placeholder="Press and hold here, then choose Paste" value={draft} autoComplete="off" spellCheck={false}
            onChange={(e) => { setDraft(e.target.value); setErr(""); if (findKey(e.target.value).length >= 30) check(e.target.value); }} />
          {err && <div className="errbox"><Icon n="alert" size={16} /><span>{err}</span></div>}
          <button className="linkbtn" onClick={() => { setStep(1); setErr(""); }}>← Back to step 1</button>
        </div>
      )}

      {step === 3 && (
        <div className="wiz-pane done" key="s3">
          <div className="okring"><Icon n="check" size={34} /></div>
          <h4>All set!<small>Your key works</small></h4>
          <p className="big">The AI is ready. It only runs when you ask, and it only sees the part of the PDF you choose.</p>
          <p className="hint">Using {model} · {count} models found. You can change this in Settings.</p>
          <p className="hint">When you ask something, the text you choose is sent to Google. On the free plan Google may use it to improve its products, so avoid private files.</p>
          <button className="btn primary big" onClick={onFinish}>Start asking</button>
        </div>
      )}
    </div>
  );
}
