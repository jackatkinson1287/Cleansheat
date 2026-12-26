/* Importoro: money in and money out, month by month, as a page to send to a client.
   Transfers between the client's own accounts are left out. Amounts are counted in cents. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./yearcheck.js'), require('./categories.js'));
  else root.ImportoroSummary = factory(root.ImportoroYearCheck, root.CleanSheetCategories);
}(typeof self !== 'undefined' ? self : this, function (Y, Cat) {
  'use strict';

  /* items: [{ date, amount, category, own }] where own marks a matched transfer. */
  function build(items, dateFormat) {
    const by = new Map();
    let undated = 0, unread = 0;
    items.forEach((x) => {
      const day = Y.dayOf(x.date, dateFormat);
      if (typeof x.amount !== 'number' || Number.isNaN(x.amount)) { unread++; return; }
      if (day === null) { undated++; return; }
      const m = Y.monthOf(day), cents = Math.round(x.amount * 100);
      if (!by.has(m)) by.set(m, { month: m, moneyIn: 0, moneyOut: 0, moved: 0, count: 0, in: new Map(), out: new Map() });
      const s = by.get(m);
      if (x.own) { if (cents > 0) s.moved += cents; return; }
      if (!cents) return;
      // What's left under Transfer went to or came from someone else, or an account that isn't here.
      const side = cents > 0 ? 'in' : 'out', c = x.category === 'Transfer' ? 'Other transfers' : x.category || Cat.UNCATEGORIZED;
      s.count++; s[cents > 0 ? 'moneyIn' : 'moneyOut'] += Math.abs(cents);
      const e = s[side].get(c) || { category: c, cents: 0, count: 0 };
      e.cents += Math.abs(cents); e.count++; s[side].set(c, e);
    });
    const months = [...by.values()].sort((a, b) => a.month - b.month);
    months.forEach((s) => ['in', 'out'].forEach((k) => { s[k] = [...s[k].values()].sort((a, b) => b.cents - a.cents); }));
    const total = (k) => months.reduce((n, s) => n + s[k], 0);
    return { months, moneyIn: total('moneyIn'), moneyOut: total('moneyOut'), moved: total('moved'), undated, unread };
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LINES = 12;
  function table(list, total) {
    if (!list.length) return '<p>Nothing this month.</p>';
    const top = list.length > LINES + 1 ? list.slice(0, LINES) : list, rest = list.slice(top.length);
    const lines = top.map((e) => [e.category, e.count, e.cents]);
    if (rest.length) lines.push(['Everything else', rest.reduce((n, e) => n + e.count, 0), rest.reduce((n, e) => n + e.cents, 0)]);
    const most = Math.max(...lines.map((l) => l[2]));
    return `<table>${lines.map(([c, n, v]) => `<tr><td>${esc(c)}<i style="width:${Math.max(1, Math.round(v / most * 100))}%"></i></td><td class="n">${n}</td><td class="n">${Y.money(v)}</td></tr>`).join('')}<tr class="t"><td>Total</td><td></td><td class="n">${Y.money(total)}</td></tr></table>`;
  }
  const left = (s) => s.moneyIn - s.moneyOut;
  /* One page for each month asked for. */
  function report(r, only, client, today) {
    const pages = r.months.filter((s) => only == null || s.month === only);
    const skipped = r.undated + r.unread;
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc((client ? client + ' ' : '') + 'money in and out')}</title><style>
@page{margin:14mm}body{font:12px/1.4 -apple-system,"Segoe UI",Arial,sans-serif;color:#111827;margin:0}h1{font-size:22px;margin:0}h2{font-size:14px;margin:16px 0 4px}p{margin:2px 0}
section+section{break-before:page}.s{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:14px 0 0}.s div{border:1px solid #d1d5db;border-radius:6px;padding:8px 10px}.s b{display:block;font-size:19px}
table{width:100%;border-collapse:collapse}td{padding:4px 6px;border-bottom:1px solid #e5e7eb}.n{text-align:right;white-space:nowrap;width:1%;padding-left:18px}i{display:block;height:3px;border-radius:2px;background:#9ca3af;margin-top:2px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.t td{font-weight:700;border:0}tr{break-inside:avoid}footer{margin-top:16px;color:#6b7280;font-size:10.5px}</style></head><body>
${pages.map((s) => {
    const before = r.months.find((x) => x.month === s.month - 1);
    const than = (now, was) => (now === was ? 'the same as' : Y.money(Math.abs(now - was)) + (now > was ? ' more than' : ' less than')) + ' ' + Y.monthName(s.month - 1).split(' ')[0];
    const vs = (k) => (before ? `<span>${than(s[k], before[k])}</span>` : '');
    return `<section><h1>${esc(Y.monthName(s.month))}${client ? ': ' + esc(client) : ''}</h1><p>Money in and money out</p>
<div class="s"><div>Money in<b>${Y.money(s.moneyIn)}</b>${vs('moneyIn')}</div><div>Money out<b>${Y.money(s.moneyOut)}</b>${vs('moneyOut')}</div><div>${left(s) < 0 ? 'More went out than came in' : 'Left over'}<b>${Y.money(Math.abs(left(s)))}</b></div></div>
<h2>Where it went</h2>${table(s.out, s.moneyOut)}<h2>Where it came from</h2>${table(s.in, s.moneyIn)}
<footer>${s.moved ? `${Y.money(s.moved)} moved between your own accounts isn’t counted. ` : ''}${skipped ? `${skipped} ${skipped === 1 ? 'transaction' : 'transactions'} without a readable date or amount ${skipped === 1 ? 'is' : 'are'} left out. ` : ''}Categories are suggested from the bank’s descriptions, so check them before you rely on them. Prepared with Importoro on ${esc(today)}.</footer></section>`;
  }).join('\n')}</body></html>`;
  }
  return { build, report };
}));
