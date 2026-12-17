import React, { useEffect, useMemo, useRef, useState } from "react";
import { hexToRgb, isAndroid, pageUrl, softHex, type AnnotSpec, type PageData } from "./api";
import type { Ctx, Rect4 } from "./ctx";
import { Icon, useMorph } from "./ui";

const STAR = "#FFB800";

/** Shows the new bitmap only after it finished loading, so zooming never flashes blank. */
export function PageImg({ src, onShown }: { src: string; onShown?: () => void }) {
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    const im = new Image();
    im.onload = () => {
      if (!dead) {
        setShown(src);
        onShown?.();
      }
    };
    im.src = src;
    return () => {
      dead = true;
      im.onload = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);
  return shown ? <img className="pg" src={shown} alt="" draggable={false} /> : null;
}

export function imgWidth(cssW: number) {
  const dpr = Math.min(window.devicePixelRatio || 1, isAndroid ? 2 : 4);
  return Math.min(isAndroid ? 1792 : 3200, Math.max(160, Math.ceil((cssW * dpr) / 128) * 128));
}

const starPts = (cx: number, cy: number, R: number) =>
  Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? R * 0.45 : R;
    return `${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`;
  }).join(" ");

const overlap = (a: Rect4, b: Rect4) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

interface Pending { kind: string; color: string; rects?: Rect4[]; pts?: [number, number][]; rect?: Rect4 }

function ensureChars(d: PageData): string[] {
  if (!d.chars) d.chars = Array.from(d.text);
  return d.chars;
}

function nearest(d: PageData, x: number, y: number): number {
  const b = d.boxes;
  let best = -1;
  let bd = Infinity;
  for (let i = 0; i < b.length / 4; i++) {
    const l = b[i * 4], bt = b[i * 4 + 1], r = b[i * 4 + 2], t = b[i * 4 + 3];
    if (r <= l || t <= bt) continue;
    const dx = Math.max(l - x, 0, x - r);
    const dy = Math.max(bt - y, 0, y - t);
    const dist = dx * dx + dy * dy * 4;
    if (dist < bd) {
      bd = dist;
      best = i;
    }
  }
  return best;
}

function selectionRects(d: PageData, a: number, b: number): Rect4[] {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const chars = ensureChars(d);
  const out: Rect4[] = [];
  let cur: Rect4 | null = null;
  for (let i = lo; i <= hi; i++) {
    const ch = chars[i];
    if (ch === "\r" || ch === "\n") continue;
    const l = d.boxes[i * 4], bt = d.boxes[i * 4 + 1], r = d.boxes[i * 4 + 2], t = d.boxes[i * 4 + 3];
    if (r <= l || t <= bt) continue;
    if (cur) {
      const ov = Math.min(cur[3], t) - Math.max(cur[1], bt);
      const h = Math.min(cur[3] - cur[1], t - bt);
      if (ov > h * 0.5) {
        cur = [Math.min(cur[0], l), Math.min(cur[1], bt), Math.max(cur[2], r), Math.max(cur[3], t)];
        out[out.length - 1] = cur;
        continue;
      }
    }
    cur = [l, bt, r, t];
    out.push(cur);
  }
  return out;
}

export function PageView({ ctx, page, relative }: { ctx: Ctx; page: number; relative?: boolean }) {
  const [pw, ph] = ctx.sizes[page] ?? [595, 842];
  const s = ctx.scale;
  const cssW = pw * s, cssH = ph * s;
  const ver = ctx.vers[page] ?? 0;
  const src = pageUrl(ctx.docId, page, imgWidth(cssW), ver);
  const wrap = useRef<HTMLDivElement>(null);
  const dataRef = useRef<PageData | null>(null);
  const [sel, setSel] = useState<{ a: number; b: number } | null>(null);
  const [showBar, setShowBar] = useState(false);
  const [pending, setPending] = useState<Pending[]>([]);
  const [live, setLive] = useState<{ kind: string; pts: [number, number][]; rect?: Rect4 } | null>(null);
  const [noteAt, setNoteAt] = useState<[number, number] | null>(null);
  const [noteText, setNoteText] = useState("");
  const drag = useRef<{ x: number; y: number; anchor: number | null; moved: boolean; pts: [number, number][] } | null>(null);
  const locked = !!ctx.readOnly;
  const lp = useRef<{ t: number; x: number; y: number; id: number } | null>(null);
  const touchSel = useRef(false);
  const selMorph = useMorph(showBar, 240);

  const rects = useMemo(() => (sel && dataRef.current ? selectionRects(dataRef.current, sel.a, sel.b) : []), [sel]);

  // clear selection when the tool changes or the page is re-rendered at a different zoom
  useEffect(() => {
    setSel(null);
    setShowBar(false);
    setNoteAt(null);
  }, [ctx.tool]);

  const toPt = (e: React.PointerEvent | PointerEvent): [number, number] => {
    const r = wrap.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / s, ph - (e.clientY - r.top) / s];
  };

  const loadData = async (): Promise<PageData | null> => {
    if (dataRef.current) return dataRef.current;
    const d = await ctx.getData(page);
    if (d) {
      if (d.rotation !== 0) {
        ctx.toast("Selecting and drawing on rotated pages is not supported yet.", "error");
        return null;
      }
      dataRef.current = d;
    }
    return d && d.rotation === 0 ? d : null;
  };

  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest(".selbar,.notebox")) return;
    if (locked && ctx.tool !== "select") {
      ctx.toast(ctx.readOnly!, "error");
      return;
    }
    const [x, y] = toPt(e);
    if (e.pointerType === "touch" && ctx.tool === "select") {
      // touch: a quick swipe scrolls, press-and-hold starts selecting text
      setNoteAt(null);
      setShowBar(false);
      setSel(null);
      const id = e.pointerId;
      window.clearTimeout(lp.current?.t);
      lp.current = {
        id, x: e.clientX, y: e.clientY,
        t: window.setTimeout(() => {
          lp.current = null;
          touchSel.current = true;
          navigator.vibrate?.(12);
          try { wrap.current?.setPointerCapture(id); } catch { /* ignore */ }
          drag.current = { x, y, anchor: null, moved: false, pts: [[x, y]] };
          loadData().then((d) => {
            if (d && drag.current) {
              const i = nearest(d, drag.current.x, drag.current.y);
              drag.current.anchor = i >= 0 ? i : null;
              if (i >= 0) setSel({ a: i, b: i });
            }
          });
        }, 380),
      };
      return;
    }
    wrap.current!.setPointerCapture(e.pointerId);
    drag.current = { x, y, anchor: null, moved: false, pts: [[x, y]] };
    setNoteAt(null);
    if (ctx.tool === "select") {
      setShowBar(false);
      setSel(null);
      loadData().then((d) => {
        if (d && drag.current) {
          const i = nearest(d, drag.current.x, drag.current.y);
          drag.current.anchor = i >= 0 ? i : null;
        }
      });
    } else if (ctx.tool === "pen") {
      setLive({ kind: "pen", pts: [[x, y]] });
    } else if (ctx.tool === "rect" || ctx.tool === "circle") {
      setLive({ kind: ctx.tool, pts: [], rect: [x, y, x, y] });
    }
  };

  const onMove = (e: React.PointerEvent) => {
    if (lp.current && Math.hypot(e.clientX - lp.current.x, e.clientY - lp.current.y) > 10) {
      window.clearTimeout(lp.current.t);
      lp.current = null;
    }
    const g = drag.current;
    if (!g) return;
    const [x, y] = toPt(e);
    if (Math.abs(x - g.x) + Math.abs(y - g.y) > 2) g.moved = true;
    if (ctx.tool === "select") {
      const d = dataRef.current;
      if (d && g.anchor !== null && g.moved) {
        const i = nearest(d, x, y);
        if (i >= 0) setSel({ a: g.anchor, b: i });
      }
    } else if (ctx.tool === "pen") {
      const last = g.pts[g.pts.length - 1];
      if (Math.hypot(x - last[0], y - last[1]) > 0.7) {
        g.pts.push([x, y]);
        setLive({ kind: "pen", pts: g.pts.slice() });
      }
    } else if (ctx.tool === "rect" || ctx.tool === "circle") {
      setLive({ kind: ctx.tool, pts: [], rect: [Math.min(g.x, x), Math.min(g.y, y), Math.max(g.x, x), Math.max(g.y, y)] });
    }
  };

  const onUp = async (e: React.PointerEvent) => {
    if (lp.current) {
      window.clearTimeout(lp.current.t);
      lp.current = null;
    }
    const wasTouchSel = touchSel.current;
    touchSel.current = false;
    const g = drag.current;
    drag.current = null;
    if (!g) return;
    try {
      wrap.current?.releasePointerCapture(e.pointerId);
    } catch { /* already released */ }
    const [x, y] = toPt(e);
    const rgb = hexToRgb(ctx.color);
    if (ctx.tool === "select") {
      if ((g.moved || wasTouchSel) && sel) setShowBar(true);
      else {
        setSel(null);
        setShowBar(false);
      }
    } else if (ctx.tool === "pen") {
      setLive(null);
      const pts = g.pts.length ? g.pts : [[x, y] as [number, number]];
      setPending((p) => [...p, { kind: "pen", color: ctx.color, pts }]);
      const ok = await ctx.annotate(page, { kind: "pen", color: rgb, strokes: [pts], width: ctx.penWidth });
      if (!ok) setPending([]);
    } else if (ctx.tool === "rect" || ctx.tool === "circle") {
      setLive(null);
      const r: Rect4 = [Math.min(g.x, x), Math.min(g.y, y), Math.max(g.x, x), Math.max(g.y, y)];
      if (r[2] - r[0] < 3 || r[3] - r[1] < 3) return;
      setPending((p) => [...p, { kind: ctx.tool, color: ctx.color, rect: r }]);
      const ok = await ctx.annotate(page, { kind: ctx.tool, color: rgb, rect: r, width: ctx.penWidth });
      if (!ok) setPending([]);
    } else if (ctx.tool === "note") {
      setNoteAt([g.x, g.y]);
      setNoteText("");
    }
  };

  const applyMarkup = async (kind: "highlight" | "underline" | "strike" | "star") => {
    const d = dataRef.current;
    if (!d || !sel || rects.length === 0) return;
    const chars = ensureChars(d);
    const lo = Math.min(sel.a, sel.b), hi = Math.max(sel.a, sel.b);
    const snippet = chars.slice(lo, hi + 1).join("").replace(/\s+/g, " ").trim().slice(0, 160);
    if (kind === "star") {
      // starring something that is already starred removes the star (works like a flag)
      const sr: Rect4 = [Math.min(...rects.map((r) => r[0])), Math.min(...rects.map((r) => r[1])), Math.max(...rects.map((r) => r[2])), Math.max(...rects.map((r) => r[3]))];
      const hit = ctx.stars.find((a) => a.page === page && overlap(a.rect as Rect4, sr));
      if (hit) {
        setSel(null);
        setShowBar(false);
        ctx.removeStar(hit);
        return;
      }
    }
    const color = kind === "star" ? STAR : ctx.color;
    const spec: AnnotSpec = { kind, color: hexToRgb(color), quads: rects, snippet };
    const r = rects;
    setPending((p) => [...p, { kind, color: kind === "highlight" || kind === "star" ? softHex(color) : color, rects: r }]);
    setSel(null);
    setShowBar(false);
    const ok = await ctx.annotate(page, spec);
    if (!ok) setPending([]);
  };

  const selText = () => {
    const d = dataRef.current;
    if (!d || !sel) return "";
    const chars = ensureChars(d);
    const lo = Math.min(sel.a, sel.b), hi = Math.max(sel.a, sel.b);
    return chars.slice(lo, hi + 1).join("").replace(/\r\n/g, "\n");
  };
  const copySel = () => {
    const t = selText();
    if (!t) return;
    navigator.clipboard?.writeText(t).catch(() => {});
    setSel(null);
    setShowBar(false);
  };
  const askSel = () => {
    const t = selText();
    if (!t) return;
    setSel(null);
    setShowBar(false);
    ctx.askAi(t, page);
  };

  const saveNote = async (at: [number, number], text: string) => {
    setNoteAt(null);
    if (!text.trim()) return;
    const ok = await ctx.annotate(page, { kind: "note", color: hexToRgb(ctx.color), point: at, text: text.trim() });
    if (!ok) ctx.toast("Could not add the note", "error");
  };

  // while a touch text-selection is in progress the page must not scroll
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const h = (e: TouchEvent) => { if (touchSel.current && e.cancelable) e.preventDefault(); };
    el.addEventListener("touchmove", h, { passive: false });
    return () => el.removeEventListener("touchmove", h);
  }, []);

  // Ctrl+C copies the selection
  useEffect(() => {
    if (!sel) return;
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        e.preventDefault();
        copySel();
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);

  const pageHits = ctx.hits.get(page);
  const lastRect = rects[rects.length - 1];
  const barLeft = lastRect ? Math.max(0, Math.min(cssW - 340, ((rects[0][0] + lastRect[2]) / 2) * s - 170)) : 0;
  const barTop = lastRect ? (ph - lastRect[1]) * s + 8 : 0;

  const renderMarks = (m: Pending, key: string | number, ghost?: boolean) => {
    const op = ghost ? 0.5 : 1;
    if (m.rects) {
      return m.rects.map((r, i) => {
        const x = r[0], y = ph - r[3], w = r[2] - r[0], h = r[3] - r[1];
        if (m.kind === "underline") return <line key={key + "-" + i} x1={x} x2={x + w} y1={y + h - 1} y2={y + h - 1} stroke={m.color} strokeWidth={1.2} />;
        if (m.kind === "strike") return <line key={key + "-" + i} x1={x} x2={x + w} y1={y + h / 2} y2={y + h / 2} stroke={m.color} strokeWidth={1.2} />;
        return <rect key={key + "-" + i} x={x} y={y} width={w} height={h} fill={m.color} opacity={0.95 * op} style={{ mixBlendMode: "multiply" }} />;
      });
    }
    if (m.pts) {
      return <polyline key={key} points={m.pts.map((p) => `${p[0]},${ph - p[1]}`).join(" ")} fill="none" stroke={m.color} strokeWidth={ctx.penWidth} strokeLinecap="round" strokeLinejoin="round" />;
    }
    if (m.rect) {
      const [l, b, r, t] = m.rect;
      return m.kind === "circle" ? (
        <ellipse key={key} cx={(l + r) / 2} cy={ph - (b + t) / 2} rx={(r - l) / 2} ry={(t - b) / 2} fill="none" stroke={m.color} strokeWidth={ctx.penWidth} />
      ) : (
        <rect key={key} x={l} y={ph - t} width={r - l} height={t - b} fill="none" stroke={m.color} strokeWidth={ctx.penWidth} />
      );
    }
    return null;
  };

  return (
    <div
      ref={wrap}
      className={"pagewrap tool-" + ctx.tool + (relative ? " relative" : "")}
      style={{ width: cssW, height: cssH }}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={() => { drag.current = null; touchSel.current = false; if (lp.current) { window.clearTimeout(lp.current.t); lp.current = null; } }}
      data-page={page}
    >
      <PageImg src={src} onShown={() => setPending([])} />
      <svg className="ov" viewBox={`0 0 ${pw} ${ph}`}>
        {pageHits?.map((hr, i) =>
          hr.map((r, j) => (
            <rect key={i + "-" + j} x={r[0]} y={ph - r[3]} width={r[2] - r[0]} height={r[3] - r[1]}
              fill={ctx.curHit && ctx.curHit.page === page && ctx.curHit.i === i ? "#FF9F0A" : "#FFD60A"} opacity={ctx.curHit && ctx.curHit.page === page && ctx.curHit.i === i ? 0.65 : 0.4} style={{ mixBlendMode: "multiply" }} />
          )),
        )}
        {rects.map((r, i) => (
          <rect key={"s" + i} x={r[0]} y={ph - r[3]} width={r[2] - r[0]} height={r[3] - r[1]} fill="#0A84FF" opacity={0.28} />
        ))}
        {ctx.stars.filter((a) => a.page === page).map((a) => (
          <polygon key={"st" + a.index} className="star-badge" points={starPts(Math.max(7, a.rect[0] - 7), ph - a.rect[3] + 6, 6.5)} />
        ))}
        {ctx.flash && ctx.flash.page === page && (
          <rect key={"fl" + ctx.flash.k} className="flash" rx={3} x={ctx.flash.rect[0] - 3} y={ph - ctx.flash.rect[3] - 3} width={ctx.flash.rect[2] - ctx.flash.rect[0] + 6} height={ctx.flash.rect[3] - ctx.flash.rect[1] + 6} />
        )}
        {pending.map((m, i) => renderMarks(m, "p" + i))}
        {live && live.kind === "pen" && renderMarks({ kind: "pen", color: ctx.color, pts: live.pts }, "live")}
        {live && live.rect && renderMarks({ kind: live.kind, color: ctx.color, rect: live.rect }, "live")}
      </svg>
      {selMorph.mounted && rects.length > 0 && (
        <div className={"selbar glass " + selMorph.cls} style={{ left: barLeft, top: barTop, ["--o" as string]: "50% 0%" }} onPointerDown={(e) => e.stopPropagation()}>
          {ctx.colors.map((c) => (
            <button key={c} className={"sw" + (c === ctx.color ? " on" : "")} style={{ background: c }} onClick={() => ctx.setColor(c)} aria-label={"Color " + c} />
          ))}
          <span className="sep" />
          <button className="icon-btn" title="Highlight" onClick={() => applyMarkup("highlight")} disabled={locked}><Icon n="highlight" /></button>
          <button className="icon-btn" title="Underline" onClick={() => applyMarkup("underline")} disabled={locked}><Icon n="underline" /></button>
          <button className="icon-btn" title="Strikethrough" onClick={() => applyMarkup("strike")} disabled={locked}><Icon n="strike" /></button>
          <button className="icon-btn" title="Star" onClick={() => applyMarkup("star")} disabled={locked} style={{ color: STAR }}><Icon n="star" /></button>
          <button className="icon-btn" title="Add note" disabled={locked} onClick={() => { setNoteAt([rects[0][0], rects[0][3]]); setNoteText(""); setShowBar(false); setSel(null); }}><Icon n="note" /></button>
          <button className="icon-btn" title="Copy" onClick={copySel}><Icon n="copy" /></button>
          <button className="icon-btn" title="Ask AI about this" onClick={askSel}><Icon n="sparkles" /></button>
        </div>
      )}
      {noteAt && (
        <div className="notebox glass morph-in" style={{ left: Math.min(cssW - 240, Math.max(0, noteAt[0] * s)), top: (ph - noteAt[1]) * s + 6, ["--o" as string]: "0% 0%" }} onPointerDown={(e) => e.stopPropagation()}>
          <textarea autoFocus value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Write a note…"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); saveNote(noteAt, noteText); } if (e.key === "Escape") setNoteAt(null); }} />
          <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
            <button className="btn small" onClick={() => setNoteAt(null)}>Cancel</button>
            <button className="btn small primary" onClick={() => saveNote(noteAt, noteText)}>Add</button>
          </div>
        </div>
      )}
    </div>
  );
}
