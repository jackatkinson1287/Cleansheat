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
      const go = () => { loader.classList.add('gone'); setTimeout(() => loader.remove(), 900); };
      setTimeout(go, 1500);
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
  function burst(el, count) {
    if (reduce.matches || !el) return;
    ensureCanvas();
    const r = el.getBoundingClientRect();
    const x0 = r.left + r.width / 2, y0 = r.top + Math.min(r.height, 120) * 0.4;
    const n = count || (W < 600 ? 34 : 56);
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.3, s = 6 + Math.random() * 9;
      coins.push({ x: x0, y: y0, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: 8 + Math.random() * 7, spin: Math.random() * 6.28, vs: 0.15 + Math.random() * 0.25, life: 0 });
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function drawCoin(c) {
    const sx = Math.abs(Math.cos(c.spin)) * 0.9 + 0.1, fade = Math.max(0, 1 - Math.max(0, c.life - 100) / 40);
    cx.save(); cx.globalAlpha = fade; cx.translate(c.x, c.y); cx.scale(sx, 1);
    const g = cx.createRadialGradient(-c.r * 0.35, -c.r * 0.35, 1, 0, 0, c.r);
    g.addColorStop(0, '#fff3c9'); g.addColorStop(0.45, '#f5b544'); g.addColorStop(1, '#a66a14');
    cx.fillStyle = g; cx.beginPath(); cx.arc(0, 0, c.r, 0, 6.283); cx.fill();
    cx.strokeStyle = '#8a5a12'; cx.lineWidth = 1.5; cx.beginPath(); cx.arc(0, 0, c.r * 0.72, 0, 6.283); cx.stroke();
    // The mark on each coin: the ring of "oro".
    cx.strokeStyle = '#fff1c4'; cx.lineWidth = 1.6; cx.beginPath(); cx.arc(0, c.r * 0.08, c.r * 0.32, 0, 6.283); cx.stroke();
    cx.restore();
  }
  function tick() {
    cx.clearRect(0, 0, W, H);
    const floor = H - 8;
    coins = coins.filter((c) => c.life < 140);
    for (const c of coins) {
      c.life++; c.vy += 0.38; c.vx *= 0.992; c.x += c.vx; c.y += c.vy; c.spin += c.vs;
      if (c.y > floor - c.r && c.vy > 0) { c.y = floor - c.r; c.vy *= -0.45; c.vx *= 0.7; }
      drawCoin(c);
    }
    raf = coins.length ? requestAnimationFrame(tick) : 0;
    if (!raf) cx.clearRect(0, 0, W, H);
  }

  /* ---------- the miner ---------- */
  const STEPS = ['Reading your file', 'Mapping headers', 'Fixing dates', 'Cleaning amounts', 'Removing duplicates', 'Checking the import rules', 'Packing your clean file'];
  const CRACKS = ['M392 150l18 14 6 22', 'M420 110l10 26 -8 18', 'M500 96l-6 30 14 16', 'M560 130l-20 22 4 26', 'M590 200l-26 6 -10 24', 'M440 230l20 -16 22 4', 'M520 170l-14 18 6 26'];
  const SCENE = '<svg viewBox="0 0 640 300" class="gl-scene" aria-hidden="true"><defs>'
    + '<linearGradient id="gl-rock" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3150"/><stop offset="1" stop-color="#151a30"/></linearGradient>'
    + '<radialGradient id="gl-lamp" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff1c4" stop-opacity=".5"/><stop offset="1" stop-color="#fff1c4" stop-opacity="0"/></radialGradient>'
    + '<linearGradient id="gl-nug" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe7a3"/><stop offset=".5" stop-color="#f5b544"/><stop offset="1" stop-color="#b9781c"/></linearGradient></defs>'
    + '<rect x="0" y="252" width="640" height="48" fill="#0f1428"/><path d="M0 252h640" stroke="#1c2440"/>'
    + '<g class="gl-rockg"><path class="gl-rockp" d="M360 252 L372 150 L420 96 L500 80 L566 118 L600 190 L606 252 Z" fill="url(#gl-rock)" stroke="#323b62" stroke-width="2"/>'
    + '<g fill="url(#gl-nug)"><path d="M470 150l14-6 10 9-6 13-15 1z"/><path d="M520 196l11-4 7 8-5 10-11-1z"/><path d="M430 210l9-3 6 7-4 8-9-1z"/><path d="M548 140l8-2 5 6-4 7-8-1z"/></g>'
    + '<g class="gl-cracks" stroke="#0b0f20" stroke-width="2.5" fill="none" stroke-linecap="round"></g></g>'
    + '<ellipse cx="372" cy="150" rx="120" ry="80" fill="url(#gl-lamp)" opacity=".7"/>'
    + '<g transform="translate(250 0)"><ellipse cx="40" cy="252" rx="42" ry="6" fill="#000" opacity=".35"/>'
    + '<rect x="22" y="196" width="14" height="56" rx="6" fill="#3a3f63"/><rect x="44" y="196" width="14" height="56" rx="6" fill="#3a3f63"/>'
    + '<rect x="18" y="246" width="20" height="8" rx="3" fill="#1a1d33"/><rect x="42" y="246" width="20" height="8" rx="3" fill="#1a1d33"/>'
    + '<rect x="14" y="130" width="52" height="76" rx="16" fill="#5b4fe0"/><rect x="20" y="150" width="40" height="8" rx="4" fill="#f5b544"/>'
    + '<circle cx="40" cy="112" r="20" fill="#e9b98f"/><path d="M18 108a22 22 0 0 1 44 0z" fill="#f5b544"/><rect x="14" y="104" width="52" height="7" rx="3.5" fill="#d99a2b"/>'
    + '<circle cx="56" cy="98" r="5" fill="#fff1c4"/><circle cx="48" cy="116" r="2.2" fill="#1a1d33"/>'
    + '<g class="gl-arm" transform="rotate(-60 44 146)"><rect x="40" y="140" width="40" height="12" rx="6" fill="#4a40c4"/>'
    + '<rect x="74" y="88" width="7" height="96" rx="3.5" fill="#8a5a2b" transform="rotate(10 78 140)"/>'
    + '<path d="M64 86 Q 92 70 118 94 L 112 98 Q 92 84 68 94 Z" fill="#c7cde0" transform="rotate(10 78 140)"/></g></g></svg>';
  let m = null;
  function mine(label, host) {
    if (!theater()) return false;
    host = host || $('tool');
    if (!host) return false;
    stop();
    const el = document.createElement('div'); el.className = 'gl-mine'; el.setAttribute('role', 'status');
    el.innerHTML = '<div class="gl-box"><div class="gl-stage">' + SCENE + '<canvas class="gl-chips"></canvas></div>'
      + '<div class="gl-vein"><i></i></div><div class="gl-status"><span class="gl-step">' + STEPS[0] + '</span><b class="gl-pct">0%</b></div>'
      + '<p class="gl-file"></p></div>';
    el.querySelector('.gl-file').textContent = label || '';
    host.appendChild(el);
    requestAnimationFrame(() => el.classList.add('on'));
    const kc = el.querySelector('.gl-chips');
    m = { el, t0: performance.now(), p: 0, shown: 0, last: -1, bits: [], kc, kx: kc.getContext('2d'),
      arm: el.querySelector('.gl-arm'), rock: el.querySelector('.gl-rockp'), cracks: el.querySelector('.gl-cracks'),
      vein: el.querySelector('.gl-vein i'), pct: el.querySelector('.gl-pct'), step: el.querySelector('.gl-step') };
    sizeChips(); m.raf = requestAnimationFrame(frame);
    return true;
  }
  function sizeChips() { const r = m.kc.getBoundingClientRect(); m.kc.width = r.width * dpr; m.kc.height = r.height * dpr; m.kx.setTransform(dpr, 0, 0, dpr, 0, 0); m.kw = r.width; m.kh = r.height; }
  function strike() {
    const k = m.kw / 640, x = 372 * k, y = 160 * k;
    for (let i = 0; i < 14; i++) {
      const gold = Math.random() < 0.45;
      m.bits.push({ x, y, vx: (Math.random() * -3 - 0.5) * k * 1.6, vy: (Math.random() * -4 - 1) * k * 1.6, s: (gold ? 3 : 2.5) * k * 1.4, gold, life: 0 });
    }
    const n = Math.min(CRACKS.length, Math.floor(m.shown * CRACKS.length) + 1);
    m.cracks.innerHTML = CRACKS.slice(0, n).map((d) => '<path d="' + d + '"/>').join('');
  }
  function frame(now) {
    if (!m) return;
    // The bar eases toward the real progress, so a quick file still reads as steady work.
    m.shown += (m.p - m.shown) * 0.12;
    const p = m.shown;
    m.vein.style.transform = 'scaleX(' + p.toFixed(3) + ')';
    m.pct.textContent = Math.round(p * 100) + '%';
    m.step.textContent = STEPS[Math.min(STEPS.length - 1, Math.floor(p * STEPS.length))];
    const period = 620, ph = ((now - m.t0) % period) / period;
    const ang = ph < 0.7 ? -75 + 20 * Math.sin(ph / 0.7 * Math.PI / 2) : -55 + 85 * Math.pow((ph - 0.7) / 0.3, 2);
    m.arm.setAttribute('transform', 'rotate(' + ang.toFixed(1) + ' 44 146)');
    const swing = Math.floor((now - m.t0) / period);
    if (ph > 0.95 && swing !== m.last) { m.last = swing; strike(); }
    m.rock.setAttribute('transform', 'translate(' + (p * 18).toFixed(1) + ' ' + (p * 10).toFixed(1) + ') scale(' + (1 - p * 0.08).toFixed(3) + ')');
    m.kx.clearRect(0, 0, m.kw, m.kh);
    m.bits = m.bits.filter((b) => b.life < 60);
    for (const b of m.bits) {
      b.life++; b.vy += 0.25; b.x += b.vx; b.y += b.vy;
      m.kx.globalAlpha = 1 - b.life / 60; m.kx.fillStyle = b.gold ? '#f5b544' : '#5a6488'; m.kx.fillRect(b.x, b.y, b.s, b.s);
    }
    m.kx.globalAlpha = 1;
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

  /* ---------- gold dust behind the hero ---------- */
  const hero = document.querySelector('.hero');
  if (hero && !reduce.matches) {
    const d = document.createElement('canvas'); d.className = 'gl-dust'; d.setAttribute('aria-hidden', 'true'); hero.prepend(d);
    const dx = d.getContext('2d'); let motes = [], dw = 0, dh = 0, visible = true;
    const sz = () => { const r = hero.getBoundingClientRect(); const q = Math.min(devicePixelRatio || 1, 2); dw = r.width; dh = Math.min(r.height, 900); d.width = dw * q; d.height = dh * q; dx.setTransform(q, 0, 0, q, 0, 0);
      motes = Array.from({ length: Math.round(Math.min(60, dw / 22)) }, () => ({ x: Math.random() * dw, y: Math.random() * dh, r: Math.random() * 1.5 + 0.4, v: Math.random() * 0.22 + 0.05, p: Math.random() * 6.28 })); };
    sz(); addEventListener('resize', sz);
    new IntersectionObserver((e) => { visible = e[0].isIntersecting; }).observe(hero);
    const loop = (t) => {
      if (visible && !document.hidden) {
        dx.clearRect(0, 0, dw, dh);
        for (const o of motes) {
          o.y -= o.v; o.x += Math.sin(t / 2000 + o.p) * 0.15; if (o.y < -5) { o.y = dh + 5; o.x = Math.random() * dw; }
          dx.fillStyle = 'rgba(245,181,68,' + Math.max(0.05, 0.22 + 0.3 * Math.sin(t / 900 + o.p * 3)).toFixed(3) + ')';
          dx.beginPath(); dx.arc(o.x, o.y, o.r, 0, 6.283); dx.fill();
        }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  window.ImportoroGold = { mine, progress, done, burst, dig, cancel: stop, active: () => !!m, theater };
})();
