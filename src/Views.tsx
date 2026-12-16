import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { pageUrl } from "./api";
import type { Ctx } from "./ctx";
import { imgWidth, PageImg, PageView } from "./PageView";

const GAP = 14;
const PAD = 16;

export interface JumpReq { page: number; n: number; y?: number }

/** Continuous vertical scrolling. Only pages near the viewport are mounted. */
export function ContinuousView({ ctx, jump, onVisiblePage, focusKey }: { ctx: Ctx; jump: JumpReq; onVisiblePage: (p: number) => void; focusKey: number }) {
  const { sizes, scale } = ctx;
  const ref = useRef<HTMLDivElement>(null);
  const layout = useMemo(() => {
    const tops: number[] = [];
    let y = PAD;
    let maxW = 0;
    for (const s of sizes) {
      tops.push(y);
      y += s[1] * scale + GAP;
      maxW = Math.max(maxW, s[0] * scale);
    }
    return { tops, total: y - GAP + PAD, maxW };
  }, [sizes, scale]);
  const [range, setRange] = useState<[number, number]>([0, 2]);
  const prev = useRef({ layout, scale });
  const curPage = useRef(0);
  const [vw, setVw] = useState(800);

  const compute = () => {
    const el = ref.current;
    if (!el) return;
    const top = el.scrollTop, bottom = top + el.clientHeight;
    const t = layout.tops;
    let lo = 0, hi = t.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (t[mid] <= top - 300) lo = mid; else hi = mid - 1;
    }
    let a = lo;
    let b = a;
    while (b + 1 < t.length && t[b + 1] < bottom + 300) b++;
    setRange((r) => (r[0] === a && r[1] === b ? r : [a, b]));
    let cur = 0;
    const probe = top + el.clientHeight * 0.35;
    for (let i = a; i <= b; i++) if (t[i] <= probe) cur = i;
    if (cur !== curPage.current) {
      curPage.current = cur;
      onVisiblePage(cur);
    }
    setVw(el.clientWidth);
  };

  // keep the same place in the document when the zoom level changes
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const p = prev.current;
    if (p.scale !== scale) {
      const i = curPage.current;
      const oldH = (sizes[i]?.[1] ?? 842) * p.scale;
      const frac = (el.scrollTop - p.layout.tops[i]) / oldH;
      el.scrollTop = layout.tops[i] + frac * (sizes[i]?.[1] ?? 842) * scale;
    }
    prev.current = { layout, scale };
    compute();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => compute());
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layout]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const top = layout.tops[Math.min(jump.page, layout.tops.length - 1)];
    el.scrollTop = jump.y !== undefined ? Math.max(0, top + jump.y * scale - el.clientHeight * 0.3) : top - PAD;
    curPage.current = jump.page;
    compute();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump.n]);

  useEffect(() => ref.current?.focus(), [focusKey]);

  const spacerW = Math.max(layout.maxW + PAD * 2, vw - 1);
  const pages: React.ReactNode[] = [];
  for (let i = range[0]; i <= range[1] && i < sizes.length; i++) {
    const w = sizes[i][0] * scale;
    pages.push(
      <div key={i} style={{ position: "absolute", top: layout.tops[i], left: (spacerW - w) / 2 }}>
        <PageView ctx={ctx} page={i} relative />
      </div>,
    );
  }
  return (
    <div className="viewport" ref={ref} onScroll={compute} tabIndex={0} data-zoomable>
      <div style={{ width: spacerW, height: layout.total, position: "relative" }}>{pages}</div>
    </div>
  );
}

/** One page at a time, arrows / buttons / wheel-at-edge move between pages. */
export function SingleView({ ctx, onNav, focusKey, jump }: { ctx: Ctx; onNav: (d: number) => void; focusKey: number; jump: JumpReq }) {
  const ref = useRef<HTMLDivElement>(null);
  const lastNav = useRef(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = 0;
    el.focus();
    if (jump.y !== undefined && jump.page === ctx.page) {
      const y = jump.y;
      requestAnimationFrame(() => { el.scrollTop = Math.max(0, y * ctx.scale - el.clientHeight * 0.3); });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.page, focusKey, jump.n]);
  const onWheel = (e: React.WheelEvent) => {
    const el = ref.current!;
    if (e.ctrlKey || Date.now() - lastNav.current < 350) return;
    if (e.deltaY > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 2) {
      lastNav.current = Date.now();
      onNav(1);
    } else if (e.deltaY < 0 && el.scrollTop <= 0) {
      lastNav.current = Date.now();
      onNav(-1);
    }
  };
  return (
    <div className="viewport" ref={ref} onWheel={onWheel} tabIndex={0} data-zoomable style={{ display: "flex" }}>
      <div style={{ margin: "auto", padding: PAD }}>
        <PageView ctx={ctx} page={ctx.page} relative />
      </div>
    </div>
  );
}

export function spreadOf(page: number) {
  return page === 0 ? 0 : Math.floor((page - 1) / 2) + 1;
}
export function spreadPages(idx: number, n: number): [number | null, number | null] {
  if (idx === 0) return [null, 0];
  const a = (idx - 1) * 2 + 1;
  return [a, a + 1 < n ? a + 1 : null];
}
export function spreadCount(n: number) {
  return 1 + Math.ceil(Math.max(0, n - 1) / 2);
}

/**
 * Two-page book. The leaf follows your finger/mouse (drag a page edge), or flips by itself
 * (arrows, buttons, tap on an edge). Motion is driven by one value `p` (0 = flat, 1 = turned) that is
 * written straight to the GPU transform each frame, with shading and a cast shadow tied to the same value,
 * so it stays smooth and can be grabbed or reversed at any moment.
 */
export function BookView({ ctx, rtl, gap, onSpread, size }: { ctx: Ctx; rtl: boolean; gap: number; onSpread: (page: number) => void; size: { w: number; h: number } }) {
  type Turn = { from: number; to: number; flipRight: boolean };
  const n = ctx.sizes.length;
  const total = spreadCount(n);
  const cur = spreadOf(ctx.page);
  const [turn, setTurn] = useState<Turn | null>(null);
  const turnRef = useRef<Turn | null>(null);
  turnRef.current = turn;
  const shown = turn ? turn.from : cur;
  const reduce = useMemo(() => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches, []);
  const [pw, ph] = ctx.sizes[0] ?? [595, 842];
  const w = pw * ctx.scale, h = ph * ctx.scale;
  const disp = (idx: number): [number | null, number | null] => {
    const [l, r] = spreadPages(idx, n);
    return rtl ? [r, l] : [l, r];
  };

  const pRef = useRef(0);
  const raf = useRef(0);
  const pending = useRef<{ commit: boolean } | null>(null);
  const bookRef = useRef<HTMLDivElement>(null);
  const leafRef = useRef<HTMLDivElement>(null);
  const shF = useRef<HTMLDivElement>(null);
  const shB = useRef<HTMLDivElement>(null);
  const castL = useRef<HTMLDivElement>(null);
  const castR = useRef<HTMLDivElement>(null);
  const prevSpread = useRef(cur);
  const dims = useRef({ w, gap });
  dims.current = { w, gap };

  const apply = (p: number) => {
    const t = turnRef.current;
    if (!t) return;
    const ang = p * 180;
    const s = Math.sin(p * Math.PI);
    if (leafRef.current) {
      leafRef.current.style.transform = `rotateY(${t.flipRight ? -ang : ang}deg)`;
      leafRef.current.style.boxShadow = `0 0 ${Math.round(s * 34)}px rgba(0,0,0,${(s * 0.32).toFixed(3)})`;
    }
    if (shF.current) shF.current.style.opacity = String(p < 0.5 ? p * 2 * 0.3 : 0.3);
    if (shB.current) shB.current.style.opacity = String(p > 0.5 ? (1 - p) * 2 * 0.3 : 0.3);
    const c = (s * 0.5).toFixed(3);
    if (castL.current) castL.current.style.opacity = c;
    if (castR.current) castR.current.style.opacity = c;
  };
  useLayoutEffect(() => {
    if (!turn) return;
    apply(pRef.current);
    if (pending.current) {
      const a = pending.current;
      pending.current = null;
      animate(1, a.commit);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turn]);

  const finish = (done: boolean, commit: boolean) => {
    const t = turnRef.current;
    if (done && commit && t) {
      prevSpread.current = t.to; // already animated: do not animate again when the page number updates
      const [l, r] = spreadPages(t.to, n);
      onSpread(l ?? r ?? 0);
    }
    pRef.current = 0;
    setTurn(null);
  };
  const animate = (target: 0 | 1, commit: boolean, base = 680) => {
    cancelAnimationFrame(raf.current);
    const p0 = pRef.current;
    const dur = Math.max(140, base * Math.abs(target - p0));
    const t0 = performance.now();
    const ease = target === 1 ? (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2) : (k: number) => 1 - Math.pow(1 - k, 3);
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      pRef.current = p0 + (target - p0) * ease(k);
      apply(pRef.current);
      if (k < 1) raf.current = requestAnimationFrame(step);
      else finish(target === 1, commit);
    };
    raf.current = requestAnimationFrame(step);
  };
  const mk = (from: number, to: number): Turn => {
    const fwd = to > from;
    return { from, to, flipRight: rtl ? !fwd : fwd };
  };

  // page changed from outside (arrows, buttons, page box): flip by itself
  useEffect(() => {
    if (prevSpread.current === cur) return;
    const from = prevSpread.current;
    prevSpread.current = cur;
    cancelAnimationFrame(raf.current);
    if (reduce || Math.abs(cur - from) !== 1) {
      setTurn(null);
      return;
    }
    pRef.current = 0;
    pending.current = { commit: false };
    setTurn(mk(from, cur));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur, reduce]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  // look-ahead: decode neighbouring spreads so a turn never shows a blank page
  useEffect(() => {
    for (const idx of [cur - 1, cur + 1]) {
      if (idx < 0 || idx >= total) continue;
      for (const p of spreadPages(idx, n)) if (p !== null) { const im = new Image(); im.src = pageUrl(ctx.docId, p, imgWidth(w), ctx.vers[p] ?? 0); im.decode?.().catch(() => {}); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur, w]);

  // grab a page edge: drag to turn, or just tap to flip
  const grab = (side: "l" | "r", e: React.PointerEvent) => {
    if (turnRef.current || e.button > 0) return;
    const d = side === "r" ? (rtl ? -1 : 1) : rtl ? 1 : -1;
    const to = cur + d;
    if (to < 0 || to >= total) return;
    e.preventDefault();
    const rc = bookRef.current!.getBoundingClientRect();
    const cx = rc.left + rc.width / 2;
    const t = mk(cur, to);
    cancelAnimationFrame(raf.current);
    pRef.current = 0;
    setTurn(t);
    const sx = e.clientX;
    let moved = false, lastP = 0, lastT = performance.now(), vel = 0;
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - sx) > 6) moved = true;
      const dx = ev.clientX - cx;
      const c = Math.max(-1, Math.min(1, (t.flipRight ? dx : -dx) / dims.current.w));
      const p = Math.acos(c) / Math.PI;
      const now = performance.now();
      if (now > lastT) vel = (p - lastP) / (now - lastT);
      lastP = p;
      lastT = now;
      pRef.current = p;
      apply(p);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (!moved) return animate(1, true);
      const p = pRef.current;
      animate(vel > 0.0012 ? 1 : vel < -0.0012 ? 0 : p > 0.5 ? 1 : 0, true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const slot = (p: number | null, interactive: boolean, cast?: { ref: React.RefObject<HTMLDivElement>; side: "l" | "r" }) => (
    <div className={"leaf-slot" + (p === null ? " empty-slot" : "")} style={{ width: w, height: h }}>
      {p !== null && (interactive ? <PageView ctx={ctx} page={p} relative /> : <img src={pageUrl(ctx.docId, p, imgWidth(w), ctx.vers[p] ?? 0)} style={{ width: w, height: h, display: "block" }} alt="" />)}
      {cast && p !== null && <div ref={cast.ref} className={"cast " + cast.side} />}
    </div>
  );
  const strips = (
    <>
      <div className={"edge l" + (cur + (rtl ? 1 : -1) < 0 || cur + (rtl ? 1 : -1) >= total ? " off" : "")} style={{ width: Math.max(30, w * 0.14), height: h }} onPointerDown={(e) => grab("l", e)} />
      <div className={"edge r" + (cur + (rtl ? -1 : 1) < 0 || cur + (rtl ? -1 : 1) >= total ? " off" : "")} style={{ width: Math.max(30, w * 0.14), height: h }} onPointerDown={(e) => grab("r", e)} />
    </>
  );

  let content: React.ReactNode;
  if (!turn) {
    const [l, r] = disp(shown);
    content = (
      <div className="spread" style={{ gap }}>
        {slot(l, true)}
        {slot(r, true)}
        {gap < 6 && <div className="spine" />}
        {strips}
      </div>
    );
  } else {
    const [fl, fr] = disp(turn.from);
    const [tl, tr] = disp(turn.to);
    const fr_ = turn.flipRight;
    const underL = fr_ ? fl : tl;
    const underR = fr_ ? tr : fr;
    const front = fr_ ? fr : fl;
    const back = fr_ ? tl : tr;
    const leafStyle: React.CSSProperties = fr_
      ? { left: w + gap, width: w, height: h, transformOrigin: "left center" }
      : { left: 0, width: w, height: h, transformOrigin: "right center" };
    const img = (p: number | null) => (p === null ? null : <img src={pageUrl(ctx.docId, p, imgWidth(w), ctx.vers[p] ?? 0)} alt="" draggable={false} />);
    const crease = (left: boolean) => `linear-gradient(${left ? "to right" : "to left"}, rgba(0,0,0,.20), rgba(0,0,0,0) 14%)`;
    content = (
      <div className="spread" style={{ gap }}>
        {slot(underL, false, { ref: castL, side: "l" })}
        {slot(underR, false, { ref: castR, side: "r" })}
        <div className="leaf" ref={leafRef} style={leafStyle}>
          <div className="face">
            {img(front)}
            <div className="crease" style={{ background: crease(fr_) }} />
            <div className="shade" ref={shF} />
          </div>
          <div className="face back">
            {img(back)}
            <div className="crease" style={{ background: crease(!fr_) }} />
            <div className="shade" ref={shB} />
          </div>
        </div>
        {gap < 6 && <div className="spine" />}
      </div>
    );
  }
  void size;
  return <div className="book" ref={bookRef} style={{ perspective: Math.max(1400, w * 3.4) }}>{content}</div>;
}

/** Thumbnail grid; only cells near the viewport hold an image. */
export function GridView({ ctx, thumb, onPick }: { ctx: Ctx; thumb: number; onPick: (p: number) => void }) {
  return (
    <div className="gridv">
      <div className="g" style={{ ["--tw" as string]: thumb + "px" }}>
        {ctx.sizes.map((s, i) => (
          <Cell key={i} ctx={ctx} i={i} aspect={s[1] / s[0]} thumb={thumb} onPick={onPick} />
        ))}
      </div>
    </div>
  );
}

function Cell({ ctx, i, aspect, thumb, onPick }: { ctx: Ctx; i: number; aspect: number; thumb: number; onPick: (p: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [vis, setVis] = useState(i < 12);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => setVis(e.isIntersecting)), { rootMargin: "900px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const px = imgWidth(thumb) > 400 ? 384 : 256;
  return (
    <div ref={ref} className={"gcell" + (i === ctx.page ? " cur" : "")} onClick={() => onPick(i)}>
      <div className="box" style={{ aspectRatio: `1 / ${aspect}` }}>
        {vis && <PageImg src={pageUrl(ctx.docId, i, px, ctx.vers[i] ?? 0)} />}
      </div>
      <div style={{ marginTop: 4 }}>{i + 1}</div>
    </div>
  );
}
