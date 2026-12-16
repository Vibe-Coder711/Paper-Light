import React, { useEffect, useId, useState } from "react";

const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/**
 * Liquid-glass icons: a soft tinted glass body (with a glossy top-light) under a crisp rounded outline.
 * `f` = closed shapes that get the glass body, `l` = outline / strokes.
 */
const D: Record<string, { f?: React.ReactNode; l: React.ReactNode }> = {
  library: { f: <><rect x="3.5" y="4" width="4.5" height="16" rx="1.4" /><rect x="10" y="4" width="4.5" height="16" rx="1.4" /><path d="m16.5 5.5 3.6 1-3.2 13-3.6-1z" /></>, l: <><rect x="3.5" y="4" width="4.5" height="16" rx="1.4" /><rect x="10" y="4" width="4.5" height="16" rx="1.4" /><path d="m16.5 5.5 3.6 1-3.2 13-3.6-1z" /></> },
  clock: { f: <circle cx="12" cy="12" r="8.5" />, l: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></> },
  heart: { f: <path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.6 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" />, l: <path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.6 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" /> },
  star: { f: <path d="m12 3.6 2.6 5.3 5.8.85-4.2 4.1 1 5.8L12 16.9l-5.2 2.75 1-5.8-4.2-4.1 5.8-.85z" />, l: <path d="m12 3.6 2.6 5.3 5.8.85-4.2 4.1 1 5.8L12 16.9l-5.2 2.75 1-5.8-4.2-4.1 5.8-.85z" /> },
  bookmark: { f: <path d="M7 4h10v16l-5-3.6L7 20z" />, l: <path d="M7 4h10v16l-5-3.6L7 20z" /> },
  pen: { f: <path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" />, l: <><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19z" /><path d="m14.5 6.5 3 3" /></> },
  highlight: { f: <path d="m11 10 4.5-6 4.5 4.5-6 4.5z" />, l: <><path d="m9 12 5 5-4.5 1.5L5 19l.5-4.5z" /><path d="m11 10 4.5-6 4.5 4.5-6 4.5z" /><path d="M4 21h16" /></> },
  underline: { l: <><path d="M7 4v8a5 5 0 0 0 10 0V4" /><path d="M5 20h14" /></> },
  strike: { l: <><path d="M16.5 7.5C16 5.8 14.3 5 12 5 9.5 5 8 6.2 8 7.8c0 3.7 8.5 2.2 8.5 6.4 0 1.8-1.8 3-4.5 3-2.5 0-4.3-.9-4.7-2.8" /><path d="M4 12h16" /></> },
  note: { f: <path d="M5 4h14v11l-5 5H5z" />, l: <><path d="M5 4h14v11l-5 5H5z" /><path d="M14 20v-5h5" /></> },
  rect: { f: <rect x="4" y="6" width="16" height="12" rx="2.4" />, l: <rect x="4" y="6" width="16" height="12" rx="2.4" /> },
  circle: { f: <circle cx="12" cy="12" r="8" />, l: <circle cx="12" cy="12" r="8" /> },
  cursor: { f: <path d="m6 4 12 7.5-5.2 1.3L10.5 18z" />, l: <path d="m6 4 12 7.5-5.2 1.3L10.5 18z" /> },
  search: { f: <circle cx="11" cy="11" r="6.5" />, l: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></> },
  settings: { f: <circle cx="12" cy="12" r="3.2" />, l: <><circle cx="12" cy="12" r="3.2" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" /></> },
  folder: { f: <path d="M3.5 7a2 2 0 0 1 2-2H10l2 2.5h6.5a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />, l: <path d="M3.5 7a2 2 0 0 1 2-2H10l2 2.5h6.5a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /> },
  grid: { f: <><rect x="4" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" /></>, l: <><rect x="4" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6" /></> },
  list: { l: <><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.8" cy="6" r=".9" /><circle cx="4.8" cy="12" r=".9" /><circle cx="4.8" cy="18" r=".9" /></> },
  book: { f: <path d="M12 6.5C10 5 7 4.6 4 5v13c3-.4 6 0 8 1.5 2-1.5 5-1.9 8-1.5V5c-3-.4-6 0-8 1.5z" />, l: <><path d="M12 6.5C10 5 7 4.6 4 5v13c3-.4 6 0 8 1.5 2-1.5 5-1.9 8-1.5V5c-3-.4-6 0-8 1.5z" /><path d="M12 6.5v13" /></> },
  scroll: { f: <rect x="6" y="3.5" width="12" height="17" rx="2.4" />, l: <><rect x="6" y="3.5" width="12" height="17" rx="2.4" /><path d="M9.5 8h5M9.5 12h5" /></> },
  single: { f: <rect x="7" y="3.5" width="10" height="17" rx="2.4" />, l: <rect x="7" y="3.5" width="10" height="17" rx="2.4" /> },
  minus: { l: <path d="M5 12h14" /> },
  plus: { l: <path d="M12 5v14M5 12h14" /> },
  x: { l: <path d="m6 6 12 12M18 6 6 18" /> },
  max: { f: <rect x="5.5" y="5.5" width="13" height="13" rx="2" />, l: <rect x="5.5" y="5.5" width="13" height="13" rx="2" /> },
  restore: { l: <><rect x="4.5" y="8.5" width="11" height="11" rx="2" /><path d="M8.5 8.5v-2a1.5 1.5 0 0 1 1.5-1.5h8a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-2" /></> },
  left: { l: <path d="m14.5 5-7 7 7 7" /> },
  right: { l: <path d="m9.5 5 7 7-7 7" /> },
  sidebar: { f: <rect x="3.5" y="4.5" width="17" height="15" rx="3" />, l: <><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="M9.5 4.5v15" /></> },
  fullscreen: { l: <path d="M4 9V5h4M20 9V5h-4M4 15v4h4M20 15v4h-4" /> },
  trash: { f: <path d="M7 7l1 13h8l1-13z" />, l: <><path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" /></> },
  info: { f: <circle cx="12" cy="12" r="8.5" />, l: <><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8v.1" /></> },
  print: { f: <rect x="4" y="9" width="16" height="8" rx="2.4" />, l: <><path d="M7 9V4h10v5" /><rect x="4" y="9" width="16" height="8" rx="2.4" /><rect x="7" y="14" width="10" height="6" rx="1.4" /></> },
  open: { l: <><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" /><path d="M5 19h14" /></> },
  file: { f: <path d="M6 3.5h8l4 4V20.5H6z" />, l: <><path d="M6 3.5h8l4 4V20.5H6z" /><path d="M14 3.5v4h4" /></> },
  lock: { f: <rect x="5.5" y="11" width="13" height="9" rx="2.4" />, l: <><rect x="5.5" y="11" width="13" height="9" rx="2.4" /><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" /></> },
  save: { f: <path d="M5 4h11l3 3v13H5z" />, l: <><path d="M5 4h11l3 3v13H5z" /><path d="M8 4v5h7V4M8 20v-6h8v6" /></> },
  copy: { f: <rect x="8.5" y="8.5" width="11" height="11" rx="2.4" />, l: <><rect x="8.5" y="8.5" width="11" height="11" rx="2.4" /><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5" /></> },
  eye: { f: <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />, l: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></> },
  check: { l: <path d="m5 12.5 4.5 4.5L19 7.5" /> },
  refresh: { l: <><path d="M19.5 7.5A8 8 0 0 0 5 9" /><path d="M5 4.5V9h4.5" /><path d="M4.5 16.5A8 8 0 0 0 19 15" /><path d="M19 19.5V15h-4.5" /></> },
  undo: { l: <><path d="M9 7 4.5 11.5 9 16" /><path d="M5 11.5h8.5a5 5 0 0 1 0 10H11" transform="translate(0 -3)" /></> },
  redo: { l: <><path d="m15 7 4.5 4.5L15 16" /><path d="M19 11.5h-8.5a5 5 0 0 0 0 10H13" transform="translate(0 -3)" /></> },
  tools: { f: <rect x="3.5" y="9" width="17" height="10" rx="4" />, l: <><rect x="3.5" y="9" width="17" height="10" rx="4" /><path d="M8 9V7.5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2V9" /><path d="M8.5 14h7" /></> },
  alert: { f: <path d="M12 4 3 19.5h18z" />, l: <><path d="M12 4 3 19.5h18z" /><path d="M12 10v4.5M12 17.2v.1" /></> },
};

export function Icon({ n, size = 18, color }: { n: string; size?: number; color?: string }) {
  const id = useId().replace(/:/g, "");
  const d = D[n];
  if (!d) return null;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={color ? { color } : undefined}>
      <defs>
        <linearGradient id={"g" + id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".75" />
          <stop offset=".5" stopColor="#fff" stopOpacity=".08" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {d.f && (
        <g stroke="none">
          <g fill="currentColor" fillOpacity=".2">{d.f}</g>
          <g fill={`url(#g${id})`}>{d.f}</g>
        </g>
      )}
      <g {...S}>{d.l}</g>
    </svg>
  );
}

/**
 * Apple-style "glass grow": the surface scales up out of its button (blur and soft overshoot),
 * and shrinks back into it when closing. Keeps the element mounted until the exit animation ends.
 */
export function useMorph(open: boolean, ms = 300) {
  const [mounted, setMounted] = useState(open);
  const [phase, setPhase] = useState<"in" | "out">(open ? "in" : "out");
  useEffect(() => {
    if (open) {
      setMounted(true);
      setPhase("in");
      return;
    }
    if (!mounted) return;
    setPhase("out");
    const t = setTimeout(() => setMounted(false), ms);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return { mounted, cls: phase === "in" ? "morph-in" : "morph-out" };
}

export function Modal({ title, children, onClose, wide }: { title: string; children: React.ReactNode; onClose?: () => void; wide?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={"modal glass morph-in" + (wide ? " wide" : "")} style={{ ["--o" as string]: "50% 50%" }} role="dialog" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  );
}

export interface ToastMsg { id: number; text: string; kind?: "error" | "info"; action?: { label: string; run: () => void } }

export function Toasts({ items, dismiss }: { items: ToastMsg[]; dismiss: (id: number) => void }) {
  return (
    <div className="toasts">
      {items.map((t) => (
        <div key={t.id} className={"toast glass morph-in " + (t.kind ?? "info")} style={{ ["--o" as string]: "100% 100%" }}>
          <span>{t.text}</span>
          {t.action && (
            <button className="btn small" onClick={() => { t.action!.run(); dismiss(t.id); }}>
              {t.action.label}
            </button>
          )}
          <button className="icon-btn tiny" onClick={() => dismiss(t.id)} aria-label="Dismiss">
            <Icon n="x" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
