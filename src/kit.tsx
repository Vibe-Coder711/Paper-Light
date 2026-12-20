import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, useMorph } from "./ui";

/** True on phone-sized windows. */
export function useNarrow(max = 600) {
  const [n, setN] = useState(() => window.innerWidth <= max);
  useEffect(() => {
    const h = () => setN(window.innerWidth <= max);
    window.addEventListener("resize", h);
    return () => window.removeEventListener("resize", h);
  }, [max]);
  return n;
}

/* ---------------- Liquid tabs: a glass pill that slides (and stretches a little) to the chosen tab ---------------- */
export interface Tab<T extends string> { id: T; icon?: string; label?: string; title?: string; disabled?: boolean }
export function LiquidTabs<T extends string>({ tabs, value, onChange, size = 16, className = "" }: { tabs: Tab<T>[]; value: T; onChange: (v: T) => void; size?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; w: number } | null>(null);
  const prev = useRef<number | null>(null);
  const [flip, setFlip] = useState(0);
  const measure = () => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!el) return setPos(null);
    if (prev.current !== null && prev.current !== el.offsetLeft) setFlip((f) => f + 1);
    prev.current = el.offsetLeft;
    setPos({ x: el.offsetLeft, w: el.offsetWidth });
  };
  useLayoutEffect(measure, [value, tabs.length]);
  useEffect(() => {
    if (!ref.current || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { prev.current = null; measure(); });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const onKey = (e: React.KeyboardEvent) => {
    const i = tabs.findIndex((t) => t.id === value);
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    const nx = tabs[(i + d + tabs.length) % tabs.length];
    if (nx && !nx.disabled) { e.preventDefault(); onChange(nx.id); }
  };
  return (
    <div className={"lt " + className} ref={ref} role="tablist" onKeyDown={onKey}>
      {pos && <i className={"lt-ind " + (flip % 2 ? "a" : "b")} style={{ transform: `translateX(${pos.x}px)`, width: pos.w }} />}
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={t.id === value} className={"lt-tab" + (t.id === value ? " on" : "") + (t.label ? " has-label" : "")}
          title={t.title ?? t.label} disabled={t.disabled} tabIndex={t.id === value ? 0 : -1} onClick={() => onChange(t.id)}>
          {t.icon && <Icon n={t.icon} size={size} />}
          {t.label && <span>{t.label}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------------- Icon morph: two icons that turn into each other ---------------- */
export function IconMorph({ a, b, on, size = 18 }: { a: string; b: string; on: boolean; size?: number }) {
  return (
    <span className={"morph-ic" + (on ? " on" : "")} style={{ width: size, height: size }}>
      <span className="m-a"><Icon n={a} size={size} /></span>
      <span className="m-b"><Icon n={b} size={size} /></span>
    </span>
  );
}

/* ---------------- Dropdown menu ---------------- */
export interface Opt<T extends string> { value: T; label: string; icon?: string }
export function Dropdown<T extends string>({ value, options, onChange, label, className = "", align = "start" }: { value: T; options: Opt<T>[]; onChange: (v: T) => void; label?: string; className?: string; align?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; minW: number; up: boolean }>({ left: 0, top: 0, minW: 0, up: false });
  const m = useMorph(open, 240);
  const cur = options.find((o) => o.value === value) ?? options[0];

  const place = () => {
    const r = btn.current!.getBoundingClientRect();
    const h = Math.min(options.length * 38 + 12, 340);
    const up = window.innerHeight - r.bottom < h + 12 && r.top > h;
    const w = Math.max(r.width, 170);
    let left = align === "end" ? r.right - w : r.left;
    left = Math.max(8, Math.min(left, window.innerWidth - w - 8));
    setPos({ left, top: up ? r.top - 6 : r.bottom + 6, minW: r.width, up });
  };
  const toggle = () => { if (!open) place(); setOpen(!open); };
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !btn.current?.contains(t)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); setOpen(false); btn.current?.focus(); }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = Array.from(menu.current?.querySelectorAll<HTMLElement>(".dd-item") ?? []);
        const i = items.indexOf(document.activeElement as HTMLElement);
        items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
      }
    };
    const close = () => setOpen(false);
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    window.addEventListener("resize", close);
    return () => { document.removeEventListener("pointerdown", down, true); window.removeEventListener("keydown", key, true); window.removeEventListener("resize", close); };
  }, [open]);
  useEffect(() => { if (open) setTimeout(() => menu.current?.querySelector<HTMLElement>(".dd-item.on")?.focus(), 30); }, [open]);

  return (
    <>
      <button ref={btn} type="button" className={"dd-btn " + className + (open ? " open" : "")} aria-haspopup="listbox" aria-expanded={open} aria-label={label} onClick={toggle}>
        {cur?.icon && <Icon n={cur.icon} size={16} />}
        <span className="v">{cur?.label}</span>
        <Icon n="chevd" size={16} className="chev" />
      </button>
      {m.mounted && createPortal(
        <div ref={menu} role="listbox" className={"dd-menu glass " + m.cls}
          style={{ left: pos.left, minWidth: Math.max(pos.minW, 170), ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }), ["--o" as string]: pos.up ? "0% 100%" : "0% 0%" }}>
          {options.map((o) => (
            <button key={o.value} role="option" aria-selected={o.value === value} className={"dd-item" + (o.value === value ? " on" : "")}
              onClick={() => { onChange(o.value); setOpen(false); btn.current?.focus(); }}>
              {o.icon && <Icon n={o.icon} size={16} />}
              <span>{o.label}</span>
              {o.value === value && <Icon n="check" size={16} className="tick" />}
            </button>
          ))}
        </div>, document.body)}
    </>
  );
}

/* ---------------- Shortcut recorder ---------------- */
const MODS = ["Control", "Shift", "Alt", "Meta", "AltGraph", "CapsLock"];
/** Turns a key press into a text like "Ctrl+Shift+K" (null while only modifier keys are held). */
export function eventCombo(e: KeyboardEvent): string | null {
  if (MODS.includes(e.key)) return null;
  let key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (e.key === " ") key = "Space";
  if (key === "+") key = "=";
  if (key === "_") key = "-";
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  const named = key.length > 1;
  if (e.shiftKey && (named || /^[A-Z]$/.test(key))) parts.push("Shift");
  parts.push(key);
  return parts.join("+");
}
const SHOW: Record<string, string> = { "=": "+", "-": "−", ArrowRight: "→", ArrowLeft: "←", ArrowUp: "↑", ArrowDown: "↓" };
export const prettyCombo = (c: string) => c.split("+").map((k) => SHOW[k] ?? k);

export function ShortcutRecorder({ value, def, onChange }: { value: string; def: string; onChange: (combo: string | null) => void }) {
  const [rec, setRec] = useState(false);
  useEffect(() => {
    if (!rec) return;
    const h = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === "Escape") return setRec(false);
      if ((e.key === "Backspace" || e.key === "Delete") && !e.ctrlKey) { onChange(null); return setRec(false); }
      const c = eventCombo(e);
      if (!c) return;
      onChange(c);
      setRec(false);
    };
    const stop = () => setRec(false);
    window.addEventListener("keydown", h, true);
    window.addEventListener("blur", stop);
    return () => { window.removeEventListener("keydown", h, true); window.removeEventListener("blur", stop); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec]);
  return (
    <span className="sc-wrap">
      <button type="button" className={"sc-rec" + (rec ? " rec" : "")} onClick={() => setRec(!rec)} onBlur={() => setRec(false)} title="Click, then press the keys you want. Esc cancels, Backspace resets.">
        {rec ? <span className="sc-hint">Press keys…</span> : prettyCombo(value).map((k, i) => <kbd key={i}>{k}</kbd>)}
      </button>
      {value !== def && !rec && <button type="button" className="icon-btn tiny" title="Reset to default" onClick={() => onChange(null)}><Icon n="refresh" size={16} /></button>}
    </span>
  );
}
