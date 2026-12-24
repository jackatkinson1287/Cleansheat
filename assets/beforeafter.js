/* Importoro: before/after slider on the home page.
   The "after" side is produced live by the real cleaner from the "before" file. */
(function () {
  'use strict';
  const C = window.CleanSheet;
  const box = document.getElementById('ba');
  if (!C || !box) return;

  const RAW = [
    'Posting Date,Description,Withdrawals ($),Deposits ($),Balance',
    'Opening balance,,,,"1,000.00"',
    '12/1/26,"STARBUCKS #4126   HALIFAX NS",4.75,,995.25',
    '2026-12-02,Caf\u00c3\u00a9 Lumi\u00c3\u00a8re,12.40,,982.85',
    '"Dec 3, 2026",SHOPIFY PAYOUT,,"1,250.00","2,232.85"',
    '12/04/2026,  e-TRANSFER RENT ,950.00,,"1,282.85"',
    '12/04/2026,  e-TRANSFER RENT ,950.00,,"1,282.85"',
    ',,,,',
    'Total,,"1,917.15","1,250.00",'
  ].join('\n');

  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  function table(headers, rows, cls) {
    // Fixed column grid so the date and description columns line up on both sides
    // and the money columns of the original sit over the single Amount column.
    const w = cls === 'raw' ? [26, 44, 10, 10, 10] : [26, 44, 30];
    let h = '<table class="ba-table ' + cls + '"><colgroup>' + w.map((x) => '<col style="width:' + x + '%">').join('') + '</colgroup><thead><tr>' + headers.map((x) => '<th>' + esc(x) + '</th>').join('') + '</tr></thead><tbody>';
    rows.forEach((r) => { h += '<tr>' + headers.map((_, i) => '<td>' + (r[i] == null || r[i] === '' ? '<span class="ba-blank">&nbsp;</span>' : esc(r[i])) + '</td>').join('') + '</tr>'; });
    return h + '</tbody></table>';
  }

  const raw = C.parseCSV(RAW, ',').rows;
  let res;
  try { res = C.cleanCsv(RAW, Object.assign({}, C.DEFAULTS, { preset: 'quickbooks', qbLayout: '3', dateFormat: 'MDY', qbOnly: true })); }
  catch (e) { box.hidden = true; return; }

  box.querySelector('.ba-before').innerHTML = table(raw[0], raw.slice(1), 'raw');
  box.querySelector('.ba-after').innerHTML = table(res.headers, res.rows, 'clean');

  const bc = res.stats.balanceCheck;
  const facts = [
    'Dates in 4 formats made one',
    'Broken \u201cCaf\u00e9 Lumi\u00e8re\u201d repaired',
    'Extra spaces trimmed',
    '1 duplicate removed',
    'Opening, blank and total rows dropped',
    'Two amount columns made one signed Amount'
  ];
  if (bc && bc.checked) facts.push('Every amount checked against the running balance');
  box.querySelector('.ba-facts').innerHTML = facts.map((f) => '<li>' + esc(f) + '</li>').join('');

  const range = document.getElementById('baRange');
  const stage = box.querySelector('.ba-stage');
  function set(v) {
    v = Math.max(0, Math.min(100, +v));
    stage.style.setProperty('--ba', v + '%');
    range.value = v;
    range.setAttribute('aria-valuetext', v < 50 ? 'Showing mostly the cleaned file' : 'Showing mostly the original file');
  }
  range.addEventListener('input', () => set(range.value));
  let drag = false;
  function fromEvent(e) { const r = stage.getBoundingClientRect(); set(((e.clientX - r.left) / r.width) * 100); }
  stage.addEventListener('pointerdown', (e) => { drag = true; stage.setPointerCapture(e.pointerId); fromEvent(e); });
  stage.addEventListener('pointermove', (e) => { if (drag) fromEvent(e); });
  stage.addEventListener('pointerup', () => { drag = false; });
  stage.addEventListener('pointercancel', () => { drag = false; });
  set(50);

  // A gentle hint sweep the first time the slider scrolls into view.
  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const io = new IntersectionObserver((ents) => {
      if (!ents.some((x) => x.isIntersecting)) return;
      io.disconnect();
      if (drag) return;
      const t0 = performance.now();
      (function tick(t) {
        const p = Math.min(1, (t - t0) / 1600);
        if (drag) return;
        set(50 + Math.sin(p * Math.PI * 2) * 18 * (1 - p));
        if (p < 1) requestAnimationFrame(tick);
      })(t0);
    }, { threshold: 0.5 });
    io.observe(stage);
  }
})();
