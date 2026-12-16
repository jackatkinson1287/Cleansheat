// Generates random messy bank exports with a known right answer and checks the cleaner gets it.
const C = require('../assets/cleaner.js');
function run(seedIn, N) { let seed = seedIn; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const pick = (a) => a[Math.floor(rnd() * a.length)];

const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const fails = {};
function fail(kind, info) { (fails[kind] = fails[kind] || []).push(info); }
for (let it = 0; it < N; it++) {
  const n = 2 + Math.floor(rnd() * 12);
  const style = { date: pick(['iso','us','usdash','dmyDot','mon','monday','longus']), amt: pick(['signed','paren','drcr','trail','split','currency','euro']),
    delim: pick([',',',',';','\t']), quoteAll: rnd() < .3, crlf: rnd() < .4, bom: rnd() < .2, junk: rnd() < .4, totals: rnd() < .4, bal: rnd() < .5 };
  if (style.amt === 'euro' && style.delim === ',') style.delim = ';';
  const year = 2025; let bal = 1000;
  const txns = [];
  let day = 1, month = 1 + Math.floor(rnd() * 11);
  for (let i = 0; i < n; i++) {
    day += Math.floor(rnd() * 3); if (day > 28) { day = 1; month = Math.min(12, month + 1); }
    let a = Math.round((rnd() * 2000 - 1000) * 100) / 100; if (a === 0) a = 1.11;
    bal = Math.round((bal + a) * 100) / 100;
    const descs = ['Coffee', 'RENT, UNIT 4', 'Payroll "Dec"', 'Café Olé', 'AMAZON.CA*AB12', 'E-transfer from J. Smith', 'Fee', 'Shopify payout #1234'];
    txns.push({ m: month, d: day, a, bal, desc: pick(descs) + (rnd() < .2 ? '  ' : '') });
  }
  // day-first needs a day > 12 somewhere for unambiguity unless dot style; ensure one
  const fmtDate = (t) => {
    const mm = String(t.m).padStart(2, '0'), dd = String(t.d).padStart(2, '0');
    switch (style.date) {
      case 'iso': return `${year}-${mm}-${dd}`; case 'us': return `${mm}/${dd}/${year}`; case 'usdash': return `${t.m}-${t.d}-${year}`;
      case 'dmyDot': return `${dd}.${mm}.${year}`; case 'mon': return `${t.d} ${MON[t.m - 1]} ${year}`; case 'monday': return `${MON[t.m - 1]} ${t.d}, ${year}`; case 'longus': return `${t.m}/${t.d}/${year}`;
    }
  };
  const money = (x) => x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const euro = (x) => x.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  let header, rows;
  if (style.amt === 'split') {
    header = ['Date', 'Description', 'Withdrawals', 'Deposits'];
    rows = txns.map((t) => [fmtDate(t), t.desc, t.a < 0 ? money(-t.a) : '', t.a > 0 ? money(t.a) : '']);
  } else {
    header = ['Date', 'Description', 'Amount'];
    rows = txns.map((t) => {
      const v = Math.abs(t.a); let s;
      switch (style.amt) {
        case 'signed': s = (t.a < 0 ? '-' : '') + money(v); break;
        case 'paren': s = t.a < 0 ? `(${money(v)})` : money(v); break;
        case 'drcr': s = money(v) + (t.a < 0 ? ' DR' : ' CR'); break;
        case 'trail': s = money(v) + (t.a < 0 ? '-' : ''); break;
        case 'currency': s = (t.a < 0 ? '-$' : '$') + money(v); break;
        case 'euro': s = (t.a < 0 ? '-' : '') + euro(v); break;
      }
      return [fmtDate(t), t.desc, s];
    });
  }
  if (style.bal) { header.push('Balance'); rows.forEach((r, i) => r.push(style.amt === 'euro' ? euro(txns[i].bal) : money(txns[i].bal))); }
  const q = (c) => (style.quoteAll || c.includes(style.delim) || c.includes('"') || c.includes('\n')) ? '"' + c.replace(/"/g, '""') + '"' : c;
  let lines = [];
  if (style.junk) lines.push('Account Statement', 'Account: ****1234', '');
  lines.push(header.map(q).join(style.delim));
  rows.forEach((r) => lines.push(r.map(q).join(style.delim)));
  if (style.totals) { const tr = new Array(header.length).fill(''); tr[0] = 'Total'; tr[header.length - (style.bal ? 2 : 1)] = style.amt === 'euro' ? euro(txns.reduce((s, t) => s + t.a, 0)) : money(txns.reduce((s, t) => s + t.a, 0)); lines.push(tr.map(q).join(style.delim)); }
  let text = lines.join(style.crlf ? '\r\n' : '\n') + (rnd() < .5 ? '\n' : '');
  if (style.bom) text = '﻿' + text;
  let r;
  try { r = C.cleanCsv(text, { preset: 'quickbooks' }); } catch (e) { fail('crash', { style, e: e.message, text }); continue; }
  const got = r.rows;
  if (got.length !== n) { fail('rowcount', { style, want: n, got: got.length, text, csv: r.csv }); continue; }
  for (let i = 0; i < n; i++) {
    const t = txns[i], g = got[i];
    const wantDate = `${String(t.m).padStart(2, '0')}/${String(t.d).padStart(2, '0')}/${year}`;
    const ambiguous = ['dmyDot'].includes(style.date) ? false : false;
    if (g[0] !== wantDate && new Set(txns.map(t=>t.m+'-'+t.d)).size > 1 && txns.every(t=>t.d<=12)) { /* genuinely ambiguous? */ }
    if (g[0] !== wantDate && !(new Set(txns.map(t=>t.m+'-'+t.d)).size === 1 && t.d <= 12)) { fail('date:' + style.date, { style, want: wantDate, got: g[0], text: text.slice(0, 400) }); break; }
    if (Math.abs(Number(g[2]) - t.a) > 0.001) { fail('amount:' + style.amt, { style, want: t.a, got: g[2], text: text.slice(0, 400) }); break; }
    if (g[1] !== t.desc.trim().replace(/\s+/g, ' ')) { fail('desc', { want: t.desc, got: g[1] }); break; }
  }
  if (r.stats.warnings.length) fail('warning', { style, w: r.stats.warnings, text: text.slice(0, 300) });
}
  return fails;
}
module.exports = { run };
