import React, { useEffect, useId, useState } from "react";
import { H } from "./hairline";

/**
 * Hairline icons (MIT, https://github.com/Hairline-UI/hairline-icons).
 * Drawn for 16 and 20 px. Every icon fills in (outline -> solid) when it sits inside an element with
 * the class "on" (selected tab, pressed button) or when `active` is set.
 */
export function Icon({ n, size = 18, color, active, className }: { n: string; size?: number; color?: string; active?: boolean; className?: string }) {
  const id = useId().replace(/:/g, "");
  const d = H[n];
  if (!d) return null;
  const small = size < 18;
  const o = small ? d.o16 : d.o;
  const s = (small ? d.s16 : d.s).split("__ID__").join(id + "-");
  const box = small ? 16 : 20;
  return (
    <svg
      className={"hl" + (active ? " act" : "") + (className ? " " + className : "")}
      width={size} height={size} viewBox={`0 0 ${box} ${box}`} aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth={small ? 1.5 : 1.75} strokeLinecap="round" strokeLinejoin="round"
      style={color ? { color } : undefined}
    >
      <g className="hl-o" dangerouslySetInnerHTML={{ __html: o }} />
      <g className="hl-s" dangerouslySetInnerHTML={{ __html: s }} />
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
