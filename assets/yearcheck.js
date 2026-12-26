/* The year check: do these statements cover every month, and does each one start where the last one ended?
   Works on the cleaned statements, in the browser. Amounts are counted in cents so sums are exact. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ImportoroYearCheck = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 86400000;
  const cents = (n) => Math.round(n * 100);

  // Reads the dates the cleaner writes. Answers days since 1970, or null.
  function dayOf(text, dateFormat) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(text || '').trim());
    if (!m) return null;
    const [mo, d] = dateFormat === 'DMY' ? [+m[2], +m[1]] : [+m[1], +m[2]];
    const t = new Date(Date.UTC(+m[3], mo - 1, d));
    return t.getUTCMonth() === mo - 1 && t.getUTCDate() === d ? t.getTime() / DAY : null;
  }
  const monthOf = (day) => { const d = new Date(day * DAY); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };

  // One cleaned statement: its dates, totals, and opening and closing balance (null when it prints none).
  function summarise(name, r, dateFormat) {
    const di = r.headers.indexOf('Date');
    const amounts = r.amounts || [];
    const check = r.stats.balanceCheck || null;
    const days = r.rows.map((row) => dayOf(row[di], dateFormat));
    const known = days.filter((d) => d !== null);
    let moneyIn = 0, moneyOut = 0;
    amounts.forEach((a) => { if (a > 0) moneyIn += cents(a); else if (a < 0) moneyOut -= cents(a); });
    const readable = amounts.every((a) => !Number.isNaN(a));
    let opening = r.opening == null ? null : cents(r.opening);
    let closing = r.closing == null ? null : cents(r.closing);
    let adds = null; // do its own numbers add up?
    if (check && r.balances) {
      const order = r.balances.map((_, i) => i);
      if (check.reverse) order.reverse();
      const at = order.filter((i) => r.balances[i] !== null);
      const sum = (list) => list.reduce((n, i) => n + (Number.isNaN(amounts[i]) ? 0 : check.sign * cents(amounts[i])), 0);
      const first = order.indexOf(at[0]), last = order.indexOf(at[at.length - 1]);
      if (opening === null) opening = cents(r.balances[at[0]]) - sum(order.slice(0, first + 1));
      if (closing === null) closing = cents(r.balances[at[at.length - 1]]) + sum(order.slice(last + 1));
      adds = check.bad.length === 0;
    } else if (opening !== null && closing !== null && readable) {
      // Bank accounts go up with money in; card balances go up with money out.
      adds = opening + moneyIn - moneyOut === closing || opening - moneyIn + moneyOut === closing;
    }
    return {
      name, count: r.rows.length, undated: days.length - known.length, moneyIn, moneyOut, opening, closing, adds,
      badRows: check ? check.bad.length : 0,
      start: known.length ? known.reduce((a, b) => Math.min(a, b)) : null,
      end: known.length ? known.reduce((a, b) => Math.max(a, b)) : null,
      months: new Set(known.map(monthOf)),
      print: r.rows.map((row, i) => days[i] + '|' + cents(amounts[i] || 0) + '|' + String(row[di + 1]).toLowerCase()).sort().join('\n'),
    };
  }

  /* parts: [{ name, result }] from the cleaner. period: { from, to } months (year * 12 + month), or nothing for "first to last found".
     Problems: missing (whole months), break (balances don't meet), inside (a statement doesn't add up),
               copy (same statement twice), overlap, unread (no dates found). */
  function check(parts, dateFormat, period) {
    const all = parts.map((p) => summarise(p.name, p.result, dateFormat));
    const problems = [];
    all.filter((s) => s.start === null).forEach((s) => problems.push({ kind: 'unread', name: s.name }));
    const dated = all.filter((s) => s.start !== null).sort((a, b) => a.start - b.start || a.end - b.end);
    const list = [], seen = new Map();
    dated.forEach((s) => {
      if (seen.has(s.print)) problems.push({ kind: 'copy', name: s.name, other: seen.get(s.print) });
      else { seen.set(s.print, s.name); list.push(s); }
    });
    if (!list.length) return { statements: [], months: [], problems, from: null, to: null, joins: 0, joined: 0 };

    const from = period && period.from != null ? period.from : monthOf(list[0].start);
    const lastDay = Math.max(...list.map((s) => s.end));
    const to = period && period.to != null ? period.to : monthOf(lastDay);
    const active = new Set();
    list.forEach((s) => s.months.forEach((m) => active.add(m)));
    const quiet = new Set(), touched = new Set();
    let joins = 0, joined = 0;

    let a = list[0];
    for (const b of list.slice(1)) {
      const prev = a;
      if (b.end >= a.end) a = b; // a file inside another one doesn't become the one to join on
      if (b.start < prev.end) { problems.push({ kind: 'overlap', name: b.name, other: prev.name }); continue; }
      const between = [];
      for (let m = monthOf(prev.end) + 1; m < monthOf(b.start); m++) between.push(m);
      if (prev.closing === null || b.opening === null) continue; // months with nothing in them are reported below
      joins++;
      if (prev.closing === b.opening) { joined++; between.forEach((m) => quiet.add(m)); continue; }
      for (let m = monthOf(prev.end); m <= monthOf(b.start); m++) touched.add(m);
      problems.push({ kind: 'break', name: b.name, other: prev.name, closing: prev.closing, opening: b.opening, difference: b.opening - prev.closing, between, after: prev.end, before: b.start });
    }

    const months = [];
    for (let m = from; m <= to; m++) months.push({ month: m, status: !active.has(m) ? (quiet.has(m) ? 'quiet' : 'missing') : touched.has(m) ? 'check' : 'ok' });
    // Neighbouring missing months are one problem.
    let run = null;
    months.forEach(({ month, status }) => {
      if (status !== 'missing') { run = null; return; }
      if (run) run.to = month; else problems.push(run = { kind: 'missing', from: month, to: month });
    });
    list.forEach((s) => { if (s.adds === false) problems.push({ kind: 'inside', name: s.name, rows: s.badRows }); });
    const rank = ['missing', 'break', 'inside', 'overlap', 'copy', 'unread'];
    problems.sort((a, b) => rank.indexOf(a.kind) - rank.indexOf(b.kind));
    return { statements: list, months, problems, from, to, joins, joined };
  }

  // ---- Words -------------------------------------------------------------------
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const monthName = (m, short) => (short ? MONTHS[m % 12].slice(0, 3) : MONTHS[m % 12]) + ' ' + Math.floor(m / 12);
  const dayName = (day) => { const d = new Date(day * DAY); return MONTHS[d.getUTCMonth()].slice(0, 3) + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear(); };
  const money = (c) => (c < 0 ? '-' : '') + (Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Each problem as a short title and what to do about it.
  function explain(p) {
    if (p.kind === 'missing') {
      const range = p.from === p.to ? monthName(p.from) : monthName(p.from) + ' to ' + monthName(p.to);
      return { title: range + ': no transactions found', text: 'Ask for the statement' + (p.from === p.to ? '' : 's') + ' covering ' + range + ', or confirm the account had no activity.' };
    }
    if (p.kind === 'break') {
      return { title: 'Balances don’t meet between ' + dayName(p.after) + ' and ' + dayName(p.before),
        text: p.other + ' ends at ' + money(p.closing) + ', but ' + p.name + ' starts at ' + money(p.opening) + ', a difference of ' + money(Math.abs(p.difference)) + '. A statement or some transactions between those dates are probably missing.' };
    }
    if (p.kind === 'inside') return { title: p.name + ' doesn’t add up', text: (p.rows ? p.rows + (p.rows === 1 ? ' row doesn’t' : ' rows don’t') + ' match its running balance.' : 'Its transactions don’t take the opening balance to the closing balance.') + ' Open this file on its own to see which rows to check.' };
    if (p.kind === 'overlap') return { title: p.name + ' overlaps ' + p.other, text: 'Both cover some of the same dates. Check they’re from the same account, and that the same transactions aren’t counted twice.' };
    if (p.kind === 'copy') return { title: p.name + ' is a copy of ' + p.other, text: 'Both hold the same transactions, so it was left out of this check.' };
    return { title: 'No dates found in ' + p.name, text: 'It isn’t part of this check. Open it on its own to see why.' };
  }

  // ---- The one-page report -------------------------------------------------------
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const STATUS = { ok: 'Transactions found', quiet: 'No activity, balance unchanged', missing: 'Missing', check: 'Balances don’t meet' };
  function headline(r) {
    if (!r.statements.length) return 'No dated transactions found';
    if (r.problems.length) return r.problems.length + (r.problems.length === 1 ? ' thing' : ' things') + ' to check';
    // Without printed balances there's nothing to prove the months are complete, so don't claim it.
    return r.joins === r.statements.length - 1 ? 'Every month is here and every balance matches' : 'Every month has transactions';
  }
  function report(r, client, today) {
    const range = r.from === null ? '' : monthName(r.from) + ' to ' + monthName(r.to);
    const bal = (c) => (c === null ? '<i>not printed</i>' : money(c));
    const unproven = r.statements.length - 1 - r.joins;
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc((client ? client + ' ' : '') + 'statement check')}</title><style>
@page{margin:14mm}body{font:12px/1.45 -apple-system,"Segoe UI",Arial,sans-serif;color:#111827;margin:0}h1{font-size:22px;margin:0}h2{font-size:14px;margin:18px 0 6px}p{margin:2px 0}
.big{font-size:16px;font-weight:700;margin:14px 0 0}.m{display:grid;grid-template-columns:repeat(6,1fr);gap:5px}.m div{border:1px solid #d1d5db;border-radius:5px;padding:5px 7px}.m b{display:block}
.m .missing,.m .check{border:2px solid #b91c1c}table{width:100%;border-collapse:collapse;font-size:11px}th,td{text-align:left;padding:4px 6px;border-bottom:1px solid #e5e7eb;vertical-align:top}.n{text-align:right;white-space:nowrap}
li{margin-bottom:5px}ul{margin:0;padding-left:18px}tr,li{break-inside:avoid}footer{margin-top:16px;color:#6b7280;font-size:10.5px}</style></head><body>
<h1>Statement check${client ? ': ' + esc(client) : ''}</h1><p>${esc(range)}</p><p class="big">${esc(headline(r))}</p>
${r.problems.length ? '<h2>To check</h2><ul>' + r.problems.map((p) => { const e = explain(p); return `<li><b>${esc(e.title)}.</b> ${esc(e.text)}</li>`; }).join('') + '</ul>' : ''}
<h2>Months</h2><div class="m">${r.months.map((m) => `<div class="${m.status}"><b>${monthName(m.month, true)}</b>${STATUS[m.status]}</div>`).join('')}</div>
<h2>Statements</h2><table><tr><th>File</th><th>Dates</th><th class="n">Rows</th><th class="n">Opening</th><th class="n">Money in</th><th class="n">Money out</th><th class="n">Closing</th><th>Adds up</th></tr>
${r.statements.map((s) => `<tr><td>${esc(s.name)}</td><td>${dayName(s.start)} to ${dayName(s.end)}</td><td class="n">${s.count}</td><td class="n">${bal(s.opening)}</td><td class="n">${money(s.moneyIn)}</td><td class="n">${money(s.moneyOut)}</td><td class="n">${bal(s.closing)}</td><td>${s.adds === null ? 'No balances' : s.adds ? 'Yes' : 'No'}</td></tr>`).join('')}</table>
<footer>${unproven > 0 ? `${unproven} of ${r.statements.length - 1} joins between statements couldn’t be proven, because a balance wasn’t printed. ` : ''}Dates are the first and last transaction in each file. Prepared with Importoro on ${esc(today)}. Checked on this computer; the statements were not uploaded.</footer></body></html>`;
  }
  return { summarise, dayName, money, check, explain, report, headline, monthName, monthOf, dayOf, STATUS };
}));
