/* Importoro gold effects: page loader, the gold miner shown while a file is cleaned, a coin burst when it is ready,
   and a little gold dust behind the hero. Everything is skipped when the visitor has asked for reduced motion.
   Exposes window.ImportoroGold = { mine(label), progress(p), done(el), burst(el), active() }. */
(function () {
  'use strict';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  // Automated browsers (tests) skip the timed effects unless a page asks for them, as the demo recorder does.
  const theater = () => !reduce.matches && (!navigator.webdriver || window.__goldTheater === true);
  const $ = (id) => document.getElementById(id);

  /* ---------- page loader: first view of a visit only ---------- */
  const loader = $('gl-loader');
  if (loader) {
    let seen = false; try { seen = sessionStorage.getItem('io-seen') === '1'; sessionStorage.setItem('io-seen', '1'); } catch (e) {}
    if (seen || !theater()) loader.remove();
    else {
      // A short gold flash, then the page: the whole intro is over in under half a second.
      const go = () => { loader.classList.add('gone'); setTimeout(() => loader.remove(), 300); };
      setTimeout(go, 120);
      loader.addEventListener('click', go);
    }
  }

  /* ---------- canvas layer for coins ---------- */
  let cv, cx, W = 0, H = 0, dpr = 1, coins = [], raf = 0;
  function ensureCanvas() {
    if (cv) return;
    cv = document.createElement('canvas'); cv.id = 'gl-coins'; cv.setAttribute('aria-hidden', 'true');
    document.body.appendChild(cv); cx = cv.getContext('2d'); size();
    addEventListener('resize', size);
  }
  function size() {
    if (!cv) return;
    dpr = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight;
    cv.width = W * dpr; cv.height = H * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const rnd = (lo, hi) => lo + Math.random() * (hi - lo);
  let glints = [];
  function burst(el, count) {
    if (reduce.matches || !el) return;
    ensureCanvas();
    const r = el.getBoundingClientRect();
    const x0 = r.left + r.width / 2, y0 = r.top + Math.min(r.height, 120) * 0.4;
    const n = count || (W < 600 ? 40 : 64);
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + rnd(-1.1, 1.1), s = rnd(7, 15);
      coins.push({ x: x0 + rnd(-20, 20), y: y0, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: rnd(9, 15), spin: rnd(0, 6.28), vs: rnd(0.12, 0.32), life: -Math.floor(i / 8) * 3 });
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  // A coin with an edge, a moving highlight and the Importoro mark (ring and arrow) stamped on it.
  function drawCoin(c) {
    const k = Math.cos(c.spin), sx = Math.max(0.12, Math.abs(k)), fade = Math.min(1, Math.max(0, (170 - c.life) / 40));
    cx.save(); cx.globalAlpha = fade; cx.translate(c.x, c.y);
    cx.fillStyle = '#8f5c12'; cx.beginPath(); cx.ellipse(k > 0 ? 1.6 : -1.6, 1.2, c.r * sx, c.r, 0, 0, 6.283); cx.fill();
    cx.scale(sx, 1);
    const g = cx.createLinearGradient(-c.r, -c.r, c.r, c.r), light = 0.5 + 0.5 * Math.sin(c.spin * 2);
    g.addColorStop(0, '#fff3cc'); g.addColorStop(0.35 + light * 0.2, '#f7c25a'); g.addColorStop(1, '#a86e16');
    cx.fillStyle = g; cx.beginPath(); cx.arc(0, 0, c.r, 0, 6.283); cx.fill();
    cx.lineWidth = 1.4; cx.strokeStyle = 'rgba(143,92,18,.85)'; cx.beginPath(); cx.arc(0, 0, c.r * 0.74, 0, 6.283); cx.stroke();
    cx.strokeStyle = 'rgba(255,246,214,.9)'; cx.lineWidth = c.r * 0.13; cx.lineCap = 'round'; cx.lineJoin = 'round';
    cx.beginPath(); cx.arc(0, c.r * 0.04, c.r * 0.38, 0, 6.283); cx.stroke();
    cx.beginPath(); cx.moveTo(-c.r * 0.2, -c.r * 0.1); cx.lineTo(0, c.r * 0.1); cx.lineTo(c.r * 0.2, -c.r * 0.1); cx.stroke();
    cx.restore();
  }
  function star(x, y, s, a) {
    cx.save(); cx.globalAlpha = a; cx.translate(x, y); cx.fillStyle = '#fff8e0'; cx.beginPath();
    cx.moveTo(0, -s); cx.quadraticCurveTo(0, 0, s, 0); cx.quadraticCurveTo(0, 0, 0, s); cx.quadraticCurveTo(0, 0, -s, 0); cx.quadraticCurveTo(0, 0, 0, -s);
    cx.fill(); cx.restore();
  }
  function tick() {
    cx.clearRect(0, 0, W, H);
    const floor = H - 8;
    coins = coins.filter((c) => c.life < 170);
    for (const c of coins) {
      c.life++; if (c.life < 0) continue;
      c.vy += 0.42; c.vx *= 0.99; c.x += c.vx; c.y += c.vy; c.spin += c.vs;
      if (c.y > floor - c.r && c.vy > 0) { c.y = floor - c.r; c.vy *= -0.42; c.vx *= 0.72; c.vs *= 0.7; }
      if (c.x < c.r || c.x > W - c.r) c.vx *= -0.6;
      if (Math.random() < 0.012) glints.push({ x: c.x + rnd(-c.r, c.r) * 0.5, y: c.y - c.r * 0.4, life: 0 });
      const d = Math.max(0, 1 - (floor - c.y) / 300);
      cx.fillStyle = 'rgba(0,0,0,' + (0.25 * d).toFixed(3) + ')'; cx.beginPath(); cx.ellipse(c.x, floor + 2, c.r * (0.6 + d * 0.4), 2.5, 0, 0, 6.283); cx.fill();
      drawCoin(c);
    }
    glints = glints.filter((s) => s.life < 22);
    for (const s of glints) { s.life++; const a = Math.sin(s.life / 22 * Math.PI); star(s.x, s.y, 7 * a, a); }
    raf = coins.length || glints.length ? requestAnimationFrame(tick) : 0;
    if (!raf) cx.clearRect(0, 0, W, H);
  }

  /* ---------- the miner ---------- */
  const STEPS = ['Reading your file', 'Mapping headers', 'Fixing dates', 'Cleaning amounts', 'Removing duplicates', 'Checking the import rules', 'Packing your clean file'];
  const CRACKS = ['M398 162l16 12 6 20 -8 14', 'M428 116l12 26 -8 20', 'M500 92l-6 30 14 18', 'M566 112l-18 24 4 26', 'M612 168l-24 8 -10 26', 'M448 236l18-18 24 6', 'M520 176l-12 20 6 28', 'M600 230l-22-10 -18 12'];
  // A lantern-lit mine: timber props, a rock face with gold nuggets, and the miner with a pickaxe.
  const SCENE = '<svg viewBox="0 0 660 300" class="gl-scene" aria-hidden="true"><defs>'
    + '<linearGradient id="gl-cave" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b0f22"/><stop offset="1" stop-color="#141a33"/></linearGradient>'
    + '<linearGradient id="gl-rk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a4266"/><stop offset=".6" stop-color="#222947"/><stop offset="1" stop-color="#151a30"/></linearGradient>'
    + '<linearGradient id="gl-rk2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2c3355"/><stop offset="1" stop-color="#1a2039"/></linearGradient>'
    + '<linearGradient id="gl-wood" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6b4220"/><stop offset=".5" stop-color="#8a5a2b"/><stop offset="1" stop-color="#5a361a"/></linearGradient>'
    + '<radialGradient id="gl-lantern" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#ffd98a" stop-opacity=".45"/><stop offset="1" stop-color="#ffd98a" stop-opacity="0"/></radialGradient>'
    + '<linearGradient id="gl-beam" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff1c4" stop-opacity=".5"/><stop offset="1" stop-color="#fff1c4" stop-opacity="0"/></linearGradient>'
    + '<linearGradient id="gl-nug" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3cc"/><stop offset=".4" stop-color="#f7c25a"/><stop offset="1" stop-color="#9a6414"/></linearGradient>'
    + '<linearGradient id="gl-skin" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2c9a0"/><stop offset="1" stop-color="#d9a57a"/></linearGradient></defs>'
    + '<rect width="660" height="300" fill="url(#gl-cave)"/><path d="M0 40 Q120 10 240 34 T480 26 T660 44 V0 H0Z" fill="#090c1b"/>'
    + '<g fill="url(#gl-wood)"><rect x="40" y="30" width="16" height="232" rx="3"/><rect x="200" y="30" width="16" height="232" rx="3"/><rect x="30" y="26" width="196" height="16" rx="3"/></g>'
    + '<g class="gl-lant"><circle cx="128" cy="78" r="90" fill="url(#gl-lantern)"/><path d="M128 42v14" stroke="#3a2a14" stroke-width="2"/><rect x="119" y="56" width="18" height="24" rx="4" fill="#2a1d0c" stroke="#8a5a2b" stroke-width="2"/><rect x="123" y="61" width="10" height="14" rx="3" fill="#ffd98a"/></g>'
    + '<rect x="0" y="258" width="660" height="42" fill="#0e1328"/><path d="M0 258h660" stroke="#232b4d"/><g fill="#1b2140"><ellipse cx="120" cy="266" rx="20" ry="4"/><ellipse cx="560" cy="270" rx="30" ry="5"/></g>'
    + '<g><path d="M380 258 L388 168 L428 112 L500 88 L572 106 L622 160 L640 258 Z" fill="url(#gl-rk)" stroke="#4a5480" stroke-width="1.5"/>'
    + '<path d="M428 112 L470 150 L500 88 Z M470 150 L540 140 L572 106 Z M388 168 L470 150 L440 220 Z M540 140 L622 160 L590 220 Z" fill="url(#gl-rk2)" opacity=".7"/>'
    + '<g class="gl-nuggets" fill="url(#gl-nug)"><path d="M478 156l15-7 11 10-6 14-16 1z"/><path d="M536 198l12-5 8 9-6 11-12-1z"/><path d="M440 214l10-4 7 8-5 9-10-1z"/><path d="M560 140l9-3 6 7-4 8-9-1z"/><path d="M506 226l8-3 5 6-3 7-8-1z"/></g>'
    + '<g class="gl-cracks" stroke="#0a0e1f" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"></g></g>'
    + '<g transform="translate(262 0)"><polygon class="gl-beamp" points="74,104 160,80 160,150" fill="url(#gl-beam)" opacity=".55"/>'
    + '<ellipse cx="44" cy="258" rx="46" ry="6" fill="#000" opacity=".4"/><path d="M26 196 l-4 56 h18 l2-56z M50 196 l2 56 h18 l-4-56z" fill="#2e3354"/>'
    + '<rect x="16" y="250" width="26" height="9" rx="4" fill="#1a1d33"/><rect x="48" y="250" width="26" height="9" rx="4" fill="#1a1d33"/>'
    + '<path d="M16 140 q0-12 12-12 h32 q12 0 12 12 v60 h-56z" fill="#5b4fe0"/><path d="M26 128 v72 M62 128 v72" stroke="#4a40c4" stroke-width="5"/>'
    + '<rect x="18" y="192" width="52" height="8" rx="3" fill="#8a5a2b"/><rect x="40" y="191" width="10" height="10" rx="2" fill="#f5b544"/>'
    + '<circle cx="44" cy="108" r="20" fill="url(#gl-skin)"/><path d="M26 114 q18 26 36 0 q-4 16 -18 18 q-14 -2 -18 -18z" fill="#7a4a24"/><circle cx="52" cy="108" r="2.3" fill="#1a1d33"/>'
    + '<path d="M22 102 a22 22 0 0 1 44 0z" fill="url(#gl-nug)"/><rect x="18" y="99" width="54" height="7" rx="3.5" fill="#c98a24"/><circle cx="64" cy="96" r="5.5" fill="#fff6d6"/><circle cx="64" cy="96" r="2.5" fill="#fff"/>'
    + '<g class="gl-arm" transform="rotate(-60 48 146)"><rect x="44" y="140" width="42" height="12" rx="6" fill="#4a40c4"/><circle cx="86" cy="146" r="7" fill="url(#gl-skin)"/>'
    + '<g transform="rotate(10 84 146)"><rect x="80" y="82" width="7" height="104" rx="3.5" fill="url(#gl-wood)"/><path d="M58 84 Q 90 64 124 90 L 116 95 Q 92 78 64 93 Z" fill="#cfd5e8"/><path d="M58 84 Q 90 64 124 90" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.5"/></g></g></g></svg>';
  let m = null;
  function mine(label, host) {
    if (!theater()) return false;
    host = host || $('tool');
    if (!host) return false;
    stop();
    const el = document.createElement('div'); el.className = 'gl-mine'; el.setAttribute('role', 'status');
    el.innerHTML = '<div class="gl-box"><div class="gl-stage">' + SCENE + '<canvas class="gl-chips"></canvas></div>'
      + '<div class="gl-vein"><i></i><em></em></div><div class="gl-status"><span class="gl-step">' + STEPS[0] + '</span><b class="gl-pct">0%</b></div>'
      + '<p class="gl-file"></p></div>';
    el.querySelector('.gl-file').textContent = label || '';
    host.appendChild(el);
    requestAnimationFrame(() => el.classList.add('on'));
    const kc = el.querySelector('.gl-chips');
    m = { el, t0: performance.now(), p: 0, shown: 0, last: -1, bits: [], kc, kx: kc.getContext('2d'),
      arm: el.querySelector('.gl-arm'), cracks: el.querySelector('.gl-cracks'), nug: el.querySelector('.gl-nuggets'), scene: el.querySelector('.gl-scene'),
      beam: el.querySelector('.gl-beamp'), lant: el.querySelector('.gl-lant'), head: el.querySelector('.gl-vein em'), shake: 0,
      vein: el.querySelector('.gl-vein i'), pct: el.querySelector('.gl-pct'), step: el.querySelector('.gl-step') };
    sizeChips(); m.raf = requestAnimationFrame(frame);
    return true;
  }
  function sizeChips() { const r = m.kc.getBoundingClientRect(); m.kc.width = r.width * dpr; m.kc.height = r.height * dpr; m.kx.setTransform(dpr, 0, 0, dpr, 0, 0); m.kw = r.width; m.kh = r.height; }
  // Each strike throws sparks, rock and gold chips and a puff of dust, cracks the rock further and brightens the gold.
  function strike(p) {
    const k = m.kw / 660, x = 392 * k, y = 168 * k;
    for (let i = 0; i < 16; i++) m.bits.push({ t: 'spark', x, y, vx: rnd(-5, 1.5) * k * 1.3, vy: rnd(-5, 1) * k * 1.3, life: 0, max: rnd(10, 20) });
    for (let i = 0; i < 9; i++) m.bits.push({ t: 'chip', gold: Math.random() < 0.4 + p * 0.4, x, y, vx: rnd(-4, 0.5) * k * 1.4, vy: rnd(-5, -1) * k * 1.4, rot: rnd(0, 6), vr: rnd(-0.3, 0.3), s: rnd(2.5, 5) * k * 1.3, life: 0, max: 60 });
    for (let i = 0; i < 3; i++) m.bits.push({ t: 'puff', x: x + rnd(-6, 6), y: y + rnd(-6, 6), r: rnd(4, 8) * k, life: 0, max: 40 });
    const n = Math.min(CRACKS.length, Math.floor(p * CRACKS.length) + 1);
    m.cracks.innerHTML = CRACKS.slice(0, n).map((d) => '<path d="' + d + '"/>').join('');
    m.nug.style.filter = 'brightness(' + (1 + p * 0.6).toFixed(2) + ') drop-shadow(0 0 ' + (2 + p * 6).toFixed(1) + 'px #f5b544aa)';
    m.shake = 6;
  }
  function drawBits() {
    const kx = m.kx; kx.clearRect(0, 0, m.kw, m.kh);
    m.bits = m.bits.filter((b) => b.life < b.max);
    for (const b of m.bits) {
      b.life++; const a = 1 - b.life / b.max;
      if (b.t === 'spark') {
        b.vy += 0.12; const px = b.x, py = b.y; b.x += b.vx; b.y += b.vy;
        kx.globalCompositeOperation = 'lighter'; kx.strokeStyle = 'rgba(255,214,120,' + a.toFixed(3) + ')'; kx.lineWidth = 1.6;
        kx.beginPath(); kx.moveTo(px, py); kx.lineTo(b.x, b.y); kx.stroke(); kx.globalCompositeOperation = 'source-over';
      } else if (b.t === 'chip') {
        b.vy += 0.28; b.x += b.vx; b.y += b.vy; b.rot += b.vr;
        const fl = m.kh * 258 / 300; if (b.y > fl) { b.y = fl; b.vy *= -0.3; b.vx *= 0.6; }
        kx.save(); kx.globalAlpha = Math.min(1, a * 1.5); kx.translate(b.x, b.y); kx.rotate(b.rot);
        kx.fillStyle = b.gold ? '#f5b544' : '#566089'; kx.beginPath(); kx.moveTo(-b.s, -b.s * 0.4); kx.lineTo(b.s * 0.6, -b.s); kx.lineTo(b.s, b.s * 0.5); kx.lineTo(-b.s * 0.3, b.s); kx.closePath(); kx.fill();
        if (b.gold) { kx.fillStyle = '#fff3cc'; kx.fillRect(-b.s * 0.2, -b.s * 0.5, b.s * 0.4, b.s * 0.3); }
        kx.restore();
      } else {
        b.r += 0.5; kx.fillStyle = 'rgba(120,130,170,' + (a * 0.18).toFixed(3) + ')'; kx.beginPath(); kx.arc(b.x, b.y, b.r, 0, 6.283); kx.fill();
      }
    }
  }
  function frame(now) {
    if (!m) return;
    // The vein eases toward the real progress, so a quick file still reads as steady work.
    m.shown += (m.p - m.shown) * 0.12;
    const p = m.shown;
    m.vein.style.transform = 'scaleX(' + p.toFixed(3) + ')';
    m.head.style.left = (p * 100).toFixed(1) + '%';
    m.pct.textContent = Math.round(p * 100) + '%';
    m.step.textContent = STEPS[Math.min(STEPS.length - 1, Math.floor(p * STEPS.length))];
    // Wind up slowly, strike fast, small recoil.
    const period = 760, el = now - m.t0, ph = (el % period) / period;
    let ang;
    if (ph < 0.62) { const e = ph / 0.62; ang = -40 - 45 * (1 - Math.pow(1 - e, 3)); }
    else if (ph < 0.8) { const e = (ph - 0.62) / 0.18; ang = -85 + 120 * e * e; }
    else { const e = (ph - 0.8) / 0.2; ang = 35 - 75 * (e * (2 - e)) * 0.25; }
    m.arm.setAttribute('transform', 'rotate(' + ang.toFixed(1) + ' 48 146)');
    const swing = Math.floor(el / period);
    if (ph >= 0.8 && swing !== m.last) { m.last = swing; strike(p); }
    m.shake *= 0.82;
    m.scene.style.transform = m.shake > 0.2 ? 'translate(' + (rnd(-m.shake, m.shake) * 0.5).toFixed(2) + 'px,' + (rnd(-m.shake, m.shake) * 0.4).toFixed(2) + 'px)' : '';
    m.beam.setAttribute('opacity', (0.5 + 0.08 * Math.sin(now / 90) + 0.05 * Math.sin(now / 37)).toFixed(2));
    m.lant.style.opacity = (0.85 + 0.15 * Math.sin(now / 130)).toFixed(2);
    drawBits();
    m.raf = requestAnimationFrame(frame);
  }
  function progress(p) { if (m) m.p = Math.max(m.p, Math.min(1, p)); }
  function stop() { if (!m) return; cancelAnimationFrame(m.raf); const el = m.el; m = null; el.classList.remove('on'); setTimeout(() => el.remove(), 350); }
  // Fill the vein, lift the scene away, then burst coins from the result.
  function done(burstFrom) {
    if (!m) { burst(burstFrom); return Promise.resolve(); }
    progress(1);
    return new Promise((res) => setTimeout(() => { stop(); res(); setTimeout(() => burst(burstFrom), 120); }, 420));
  }
  // A quick file still gets a short dig: the bar runs up in steps over about a second.
  function dig(label, ms) {
    if (!mine(label)) return Promise.resolve(false);
    const t0 = performance.now(), total = ms || 1100;
    return new Promise((res) => {
      const step = () => { if (!m) return res(true); const k = (performance.now() - t0) / total; progress(Math.min(0.92, k)); if (k >= 1) res(true); else setTimeout(step, 60); };
      step();
    });
  }

  /* ---------- gold dust behind the hero ----------
     Three depths: fine dust far back, soft out-of-focus flecks up close, and a few motes that catch the light
     as a four-point glint. The layers drift a little against the pointer, so the page feels deep, not busy. */
  const hero = document.querySelector('.hero');
  if (hero && !reduce.matches) {
    const d = document.createElement('canvas'); d.className = 'gl-dust'; d.setAttribute('aria-hidden', 'true'); hero.prepend(d);
    const dx = d.getContext('2d'); let motes = [], dw = 0, dh = 0, visible = true, px = 0, py = 0, tx = 0, ty = 0;
    const mk = (z) => ({ z, x: Math.random() * dw, y: Math.random() * dh, p: Math.random() * 6.28,
      r: z === 0 ? Math.random() * 0.6 + 0.35 : z === 1 ? Math.random() * 0.8 + 0.8 : Math.random() * 2.2 + 2.2,
      v: z === 0 ? Math.random() * 0.12 + 0.04 : z === 1 ? Math.random() * 0.22 + 0.08 : Math.random() * 0.32 + 0.16, g: 0 });
    const sz = () => { const r = hero.getBoundingClientRect(); const q = Math.min(devicePixelRatio || 1, 2); dw = r.width; dh = Math.min(r.height, 900); d.width = dw * q; d.height = dh * q; dx.setTransform(q, 0, 0, q, 0, 0);
      const n = Math.round(Math.min(90, dw / 16)); motes = Array.from({ length: n }, (_, i) => mk(i % 9 === 0 ? 2 : i % 3 === 0 ? 1 : 0)); };
    sz(); addEventListener('resize', sz);
    addEventListener('pointermove', (e) => { tx = e.clientX / innerWidth - 0.5; ty = e.clientY / innerHeight - 0.5; }, { passive: true });
    new IntersectionObserver((e) => { visible = e[0].isIntersecting; }).observe(hero);
    const glint = (x, y, s, a) => {
      dx.save(); dx.globalAlpha = a; dx.translate(x, y); dx.fillStyle = '#fff6da'; dx.beginPath();
      dx.moveTo(0, -s); dx.quadraticCurveTo(0, 0, s * 0.8, 0); dx.quadraticCurveTo(0, 0, 0, s); dx.quadraticCurveTo(0, 0, -s * 0.8, 0); dx.quadraticCurveTo(0, 0, 0, -s); dx.fill(); dx.restore();
    };
    const loop = (t) => {
      if (visible && !document.hidden) {
        px += (tx - px) * 0.04; py += (ty - py) * 0.04;
        dx.clearRect(0, 0, dw, dh);
        for (const o of motes) {
          o.y -= o.v; o.x += Math.sin(t / 2200 + o.p) * 0.12 * (o.z + 1); if (o.y < -8) { o.y = dh + 8; o.x = Math.random() * dw; }
          const k = (o.z + 1) * 9, x = o.x - px * k, y = o.y - py * k;
          const tw = 0.5 + 0.5 * Math.sin(t / 900 + o.p * 3);
          if (o.z === 2) {
            const gr = dx.createRadialGradient(x, y, 0, x, y, o.r * 2.4);
            gr.addColorStop(0, 'rgba(255,214,130,' + (0.09 + 0.07 * tw).toFixed(3) + ')'); gr.addColorStop(1, 'rgba(245,181,68,0)');
            dx.fillStyle = gr; dx.beginPath(); dx.arc(x, y, o.r * 2.4, 0, 6.283); dx.fill();
          } else {
            dx.fillStyle = 'rgba(245,181,68,' + (o.z ? 0.16 + 0.22 * tw : 0.08 + 0.14 * tw).toFixed(3) + ')';
            dx.beginPath(); dx.arc(x, y, o.r, 0, 6.283); dx.fill();
            if (o.z === 1) { if (!o.g && Math.random() < 0.0009) o.g = 1; if (o.g) { o.g += 0.025; const a = Math.sin(Math.min(o.g - 1, 1) * Math.PI); glint(x, y, 5 + o.r * 2, a * 0.85); if (o.g >= 2) o.g = 0; } }
          }
        }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /* ---------- the hero file that cleans itself ----------
     A gold scan line runs down a messy bank export; each row it passes is fixed, the duplicate and the total line
     fold away, and a hallmark is struck in the corner. It repeats while the hero is on screen. Without motion
     (or without script) the card simply shows the finished file. */
  const assay = document.getElementById('assay');
  if (assay && theater()) {
    const body = assay.querySelector('.assay-body'), scan = assay.querySelector('.assay-scan');
    const rows = [...assay.querySelectorAll('.assay-row:not(.assay-th)')];
    let onScreen = false, running = false, first = true;
    new IntersectionObserver((e) => { onScreen = e[0].isIntersecting; if (onScreen && !running) run(); }, { threshold: 0.35 }).observe(assay);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    assay.classList.add('raw');
    async function run() {
      running = true;
      if (first && document.getElementById('gl-loader')) await wait(450);
      while (onScreen) {
        assay.classList.remove('stamped'); rows.forEach((r) => r.classList.remove('done')); assay.classList.add('raw');
        await wait(1100);
        assay.classList.add('scanning');
        const top = rows[0].offsetTop - 4, t0 = performance.now(), dur = 2600;
        await new Promise((res) => {
          const step = (now) => {
            const k = Math.min(1, (now - t0) / dur), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
            const end = body.offsetHeight - 6, y = top + (end - top) * e;
            scan.style.transform = 'translateY(' + y.toFixed(1) + 'px)';
            for (const r of rows) if (!r.classList.contains('done') && r.offsetTop + r.offsetHeight * 0.55 < y) r.classList.add('done');
            if (k < 1) requestAnimationFrame(step); else res();
          };
          requestAnimationFrame(step);
        });
        rows.forEach((r) => r.classList.add('done'));
        assay.classList.remove('scanning');
        await wait(220);
        assay.classList.add('stamped');
        const seal = assay.querySelector('.assay-seal');
        if (seal && onScreen && first) setTimeout(() => burst(seal, innerWidth < 600 ? 10 : 16), 160);
        first = false;
        await wait(5200);
      }
      running = false;
    }
  }


  /* ---------- the mine cart: rolls along the steps once, lighting each station ---------- */
  const track = document.getElementById('track');
  if (track && theater()) {
    track.classList.add('live');
    const lis = [...track.querySelectorAll('.steps li')];
    const io = new IntersectionObserver((e) => {
      if (!e[0].isIntersecting) return; io.disconnect();
      requestAnimationFrame(() => track.classList.add('go'));
      lis.forEach((li, i) => setTimeout(() => { li.classList.add('lit'); if (i === lis.length - 1) burst(li, innerWidth < 600 ? 8 : 12); }, 120 + i * 1150));
    }, { threshold: 0.6 });
    io.observe(track);
  }

  /* ---------- a few coins pop from the gold buttons when pressed ---------- */
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.btn-primary');
    if (b && theater() && !b.disabled) burst(b, innerWidth < 600 ? 8 : 12);
  });

  window.ImportoroGold = { mine, progress, done, burst, dig, cancel: stop, active: () => !!m, theater };
})();
