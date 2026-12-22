/* Paperlight website: downloads, tabs, number roll, menu, rail. No dependencies. */
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------- which GitHub repository? ----------
  function repoInfo() {
    const c = window.PAPERLIGHT || {};
    if (c.owner && c.repo) return { owner: c.owner, repo: c.repo };
    const h = location.hostname;
    if (h.endsWith('.github.io')) {
      const owner = h.split('.')[0];
      const repo = location.pathname.split('/').filter(Boolean)[0] || `${owner}.github.io`;
      return { owner, repo };
    }
    return { owner: 'Vibe-Coder711', repo: 'Paper-Light' };   // used for local previews
  }
  const { owner, repo } = repoInfo();
  const base = `https://github.com/${owner}/${repo}`;
  // Stable file names: every release carries these exact names, so the link never changes.
  const FILES = {
    exe:  { name: 'Paperlight-Windows-Setup.exe', match: /-setup\.exe$/i, label: 'Windows setup (.exe)' },
    msi:  { name: 'Paperlight-Windows.msi',       match: /\.msi$/i,       label: 'Windows installer (.msi)' },
    apk:  { name: 'Paperlight-Android.apk',       match: /\.apk$/i,       label: 'Android app (.apk)' },
    sums: { name: 'SHA256SUMS.txt',               match: /sha256/i,       label: 'Checksums' },
  };
  const direct = (key) => `${base}/releases/latest/download/${FILES[key].name}`;   // downloads the file directly

  $$('[data-dl]').forEach((a) => { a.href = direct(a.dataset.dl); a.setAttribute('rel', 'noopener'); });
  $$('[data-gh], #gh-link').forEach((a) => { a.href = base; a.target = '_blank'; a.rel = 'noopener'; });
  $$('[data-releases]').forEach((a) => { a.href = `${base}/releases`; a.target = '_blank'; a.rel = 'noopener'; });
  $$('[data-issues]').forEach((a) => { a.href = `${base}/issues/new/choose`; a.target = '_blank'; a.rel = 'noopener'; });
  $('#year').textContent = new Date().getFullYear();
  const linkCmd = $('#cmd-link'); if (linkCmd) linkCmd.textContent = direct('apk');

  const fmtSize = (b) => b >= 1048576 ? (b / 1048576).toFixed(b > 1e8 ? 0 : 1) + ' MB' : Math.round(b / 1024) + ' KB';
  const fmtDate = (d) => new Date(d).toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' });

  // ---------- latest release info (version, sizes). Links work even if this fails. ----------
  fetch(`https://api.github.com/repos/${owner}/${repo}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((rel) => {
      const ver = (rel.tag_name || '').replace(/^v/i, '');
      $$('[data-version]').forEach((e) => (e.textContent = 'v' + ver));
      $$('[data-date]').forEach((e) => (e.textContent = '· ' + fmtDate(rel.published_at || rel.created_at)));
      const hv = $('#hero-ver'); if (hv) hv.textContent = 'v' + ver;
      const hp = $('#hero-pill'); if (hp) hp.textContent = 'Version ' + ver + ' is out';
      for (const key of Object.keys(FILES)) {
        const f = FILES[key];
        const asset = rel.assets.find((a) => a.name === f.name) || rel.assets.find((a) => f.match.test(a.name));
        if (!asset) continue;
        $$(`[data-dl="${key}"]`).forEach((a) => (a.href = asset.browser_download_url));
        $$(`[data-size="${key}"]`).forEach((e) => (e.textContent = fmtSize(asset.size)));
        if (key === 'apk') { const c = $('#cmd-link'); if (c) c.textContent = asset.browser_download_url; }
      }
    })
    .catch(() => { $$('[data-version]').forEach((e) => (e.textContent = 'see Releases')); });

  // ---------- pick the right platform ----------
  const ua = navigator.userAgent || '';
  const isAndroid = /Android/i.test(ua), isWin = /Windows/i.test(ua);
  const heroDl = $('#hero-dl');
  if (isAndroid) { heroDl.dataset.dl = 'apk'; heroDl.href = direct('apk'); $('span', heroDl).textContent = 'Download for Android'; }
  else if (isWin) { heroDl.dataset.dl = 'exe'; heroDl.href = direct('exe'); $('span', heroDl).textContent = 'Download for Windows'; }
  else { heroDl.removeAttribute('data-dl'); heroDl.href = '#download'; $('span', heroDl).textContent = 'Get Paperlight'; }

  // ---------- liquid tabs ----------
  function initTabs(root) {
    const list = $('.tablist', root), ind = $('.lt-ind', list), tabs = $$('[role=tab]', list);
    const panels = (btn) => $('#' + btn.dataset.panel, root);
    let prevX = null, flip = 0;
    const place = () => {
      const on = tabs.find((t) => t.getAttribute('aria-selected') === 'true'); if (!on) return;
      if (prevX !== null && prevX !== on.offsetLeft) { flip++; ind.className = 'lt-ind ' + (flip % 2 ? 'a' : 'b'); }
      prevX = on.offsetLeft; ind.style.width = on.offsetWidth + 'px'; ind.style.transform = `translateX(${on.offsetLeft}px)`;
    };
    const select = (btn, focus, init) => {
      tabs.forEach((t) => { const on = t === btn; t.setAttribute('aria-selected', on); t.tabIndex = on ? 0 : -1; const p = panels(t); if (p) p.hidden = !on; });
      place();
      if (!init) { const l = btn.offsetLeft - 24, r = btn.offsetLeft + btn.offsetWidth + 24; if (l < list.scrollLeft) list.scrollTo({ left: l, behavior: reduced ? 'auto' : 'smooth' }); else if (r > list.scrollLeft + list.clientWidth) list.scrollTo({ left: r - list.clientWidth, behavior: reduced ? 'auto' : 'smooth' }); }
      if (focus) btn.focus({ preventScroll: true });
    };
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => select(t));
      t.addEventListener('keydown', (e) => {
        const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (!d) return;
        e.preventDefault(); select(tabs[(i + d + tabs.length) % tabs.length], true);
      });
    });
    new ResizeObserver(() => { prevX = null; place(); }).observe(list);
    root.selectTab = (name) => { const b = tabs.find((t) => t.dataset.panel === name); if (b) select(b); };
    select(tabs.find((t) => t.getAttribute('aria-selected') === 'true') || tabs[0], false, true);
  }
  $$('[data-tabs]').forEach(initTabs);
  if (isAndroid) { const dt = $('#dl-tabs'); dt?.selectTab('d-and'); $$('[data-tabs]').filter((e) => $('#g-apk', e))[0]?.selectTab('g-apk'); }

  // ---------- number roll ----------
  function roll(el) {
    const txt = el.dataset.to; el.textContent = '';
    [...txt].forEach((ch) => {
      if (!/\d/.test(ch)) { el.append(ch); return; }
      const d = document.createElement('span'); d.className = 'digit';
      const strip = document.createElement('span'); strip.className = 'strip';
      for (let i = 0; i <= 9; i++) { const n = document.createElement('i'); n.textContent = i; strip.append(n); }
      d.append(strip); el.append(d);
      requestAnimationFrame(() => requestAnimationFrame(() => (strip.style.transform = `translateY(${-(+ch)}em)`)));
    });
  }
  const rollObs = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { rollObs.unobserve(e.target); reduced ? null : roll(e.target); } }), { threshold: 0.6 });
  $$('.roll').forEach((el) => { if (!reduced) { el.innerHTML = ''; const d = document.createElement('span'); d.textContent = el.dataset.to; el.append(d); } rollObs.observe(el); });

  // ---------- copy buttons ----------
  const flash = (btn, text) => { const s = $('span', btn), old = s.textContent; s.textContent = text; setTimeout(() => (s.textContent = old), 1400); };
  const copy = async (text, btn) => { try { await navigator.clipboard.writeText(text); flash(btn, 'Copied'); } catch { flash(btn, 'Press Ctrl+C'); } };
  $$('[data-copy-from]').forEach((b) => b.addEventListener('click', () => copy($('#' + b.dataset.copyFrom).textContent, b)));
  $$('[data-copy-link]').forEach((b) => b.addEventListener('click', () => copy($('#cmd-link').textContent, b)));

  // ---------- menu ----------
  const menu = $('#menu'), openBtn = $('#menu-open'), closeBtn = $('#menu-close');
  const setMenu = (on) => { menu.hidden = !on; document.body.style.overflow = on ? 'hidden' : ''; (on ? closeBtn : openBtn).focus({ preventScroll: true }); };
  openBtn.addEventListener('click', () => setMenu(true)); closeBtn.addEventListener('click', () => setMenu(false));
  $$('a', menu).forEach((a) => a.addEventListener('click', () => { menu.hidden = true; document.body.style.overflow = ''; }));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) setMenu(false); });

  // ---------- nav background, rail, reveal ----------
  const nav = $('#nav'); const onScroll = () => nav.classList.toggle('solid', scrollY > 40); onScroll(); addEventListener('scroll', onScroll, { passive: true });
  const rail = $$('#rail a');
  const secObs = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) rail.forEach((a) => a.classList.toggle('on', a.dataset.s === e.target.dataset.section)); }), { rootMargin: '-45% 0px -50% 0px' });
  $$('[data-section]').forEach((s) => secObs.observe(s));
  const rv = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); rv.unobserve(e.target); } }), { threshold: 0.12 });
  $$('.card,.panel,.dl-card,.steps li,.timeline li,.shot').forEach((e) => { e.classList.add('rv'); rv.observe(e); });

  // ---------- hero pause button ----------
  const hex = $('#hex-pause');
  hex.addEventListener('click', () => { const on = hex.getAttribute('aria-pressed') !== 'true'; hex.setAttribute('aria-pressed', on); hex.setAttribute('aria-label', on ? 'Play animation' : 'Pause animation'); dispatchEvent(new Event('hero:toggle')); });
})();
