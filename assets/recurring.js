/* Importoro: finds the bills that come back, like "Adobe, every month, 59.99", and what changed about them.
   Works on the cleaned statements, in the browser. Amounts are counted in cents. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./yearcheck.js'), require('./categories.js'), require('./memory.js'), require('./transfers.js'), require('./contractors.js'));
  else root.ImportoroRecurring = factory(root.ImportoroYearCheck, root.ImportoroCategories, root.ImportoroMemory, root.ImportoroTransfers, root.ImportoroContractors);
}(typeof self !== 'undefined' ? self : this, function (Y, Cat, M, T, K) {
  'use strict';

  // tol: how many days early or late still counts. mean: the average gap, so the 3rd and 18th isn't "every 2 weeks".
  // late: how long after the next date is due before it counts as stopped. chains: how many separate bills one payee can have.
  const RHYTHMS = [
    { id: 'week', label: 'Every week', step: 7, tol: 2, mean: [6.5, 7.5], times: 52, least: 3, late: 5, chains: 1 },
    { id: '2weeks', label: 'Every 2 weeks', step: 14, tol: 3, mean: [13.3, 14.7], times: 26, least: 3, late: 7, chains: 1 },
    { id: 'month', label: 'Every month', months: 1, tol: 6, mean: [28, 33], times: 12, least: 3, late: 10, chains: 4 },
    { id: 'quarter', label: 'Every 3 months', months: 3, tol: 10, mean: [86, 97], times: 4, least: 3, late: 20, chains: 2 },
    { id: 'year', label: 'Every year', months: 12, tol: 15, mean: [350, 380], times: 1, least: 2, late: 30, chains: 2 },
  ];
  const NOT_BILLS = new Set(['Transfer', 'Credit card payment', 'Owner draw']);
  // Places people simply go back to. Only the same price every time makes these a bill.
  const SHOPS = new Set(['Meals', 'Groceries', 'Fuel & auto', 'Parking & tolls', 'Travel', 'Shipping & postage', 'Office supplies', 'Equipment']);
  // Names that only ever charge by the month or year. Two charges are enough to call these a bill.
  const BILLED = new Set(['Software & subscriptions', 'Phone & internet', 'Utilities', 'Insurance', 'Rent', 'Loan payment', 'Dues & memberships']);
  const BILLER = /\b(fitness|gym|ymca|crossfit|peloton|membership|subscription|hulu|disney ?(plus|\+)|hbo|paramount ?(plus|\+)|peacock|crunchyroll|youtube|patreon|substack|audible|siriusxm|playstation|xbox)\b/i;
  const MOST = 1500; // a payee with more charges than this is a shop, not a bill
  const DAY = 86400000;

  const similar = (a, b) => Math.abs(a - b) <= Math.max(a, b) * 0.1;
  function after(day, r, n) {
    if (r.step) return day + r.step * n;
    const d = new Date(day * DAY), at = d.getUTCDate();
    d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + r.months * n);
    const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    d.setUTCDate(Math.min(at, end));
    return d.getTime() / DAY;
  }
  const monthLabel = (day) => new Date(day * DAY).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const dayLabel = (day) => new Date(day * DAY).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });

  // "NETFLIX.COM 866-579", "CHECKCARD 1102 NETFLIX.COM" and "Netflix" are one payee.
  function payee(text) {
    const name = K.payee(String(text || '').replace(/\bcheck ?card\b/ig, ' ').replace(/^\s*(\d[\d/-]*\s+)+/, ''));
    const site = /^(?:www\.)?([a-z0-9][\w-]{2,})\.(com|net|org|io|co|ca|ai|app)\b/i.exec(name);
    return site ? site[1] : name;
  }
  const keyOf = (name) => M.key(name).replace(/( (com|llc|inc|incorporated|corp|corporation|co|ltd))+$/, '');
  // Banks print names in capitals: "ADOBE INC" reads better as "Adobe Inc".
  const tidy = (name) => (name === name.toUpperCase() ? name.replace(/\p{L}[\p{L}'’]*/gu, (w) => (w.length < 4 && !/^(inc|ltd|the|and|of)$/i.test(w) ? w : w[0] + w.slice(1).toLowerCase())) : name);
  const middle = (list) => { const s = list.slice().sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

  // The charge after list[i] is on time and for the same price, so list[i] is a new price and not an odd one.
  const settled = (list, i, r) => { const due = after(list[i].day, r, 1); return list.some((c, j) => j > i && c.cents === list[i].cents && Math.abs(c.day - due) <= r.tol); };
  // The charges that follow one another at this rhythm, starting from list[i].
  function follow(list, i, r, used) {
    const chain = [list[i]], missed = [];
    let at = i;
    for (;;) {
      const last = list[at];
      let next = -1, skipped = 0;
      for (let n = 1; n <= (r.id === 'year' ? 1 : 3) && next === -1; n++) {
        const due = after(last.day, r, n);
        let best = Infinity, others = 0, only = -1;
        for (let j = at + 1; j < list.length && list[j].day <= due + r.tol; j++) {
          if (used.has(j) || list[j].day < due - r.tol) continue;
          others++; only = j;
          if (!similar(list[j].cents, last.cents)) continue;
          const cost = (list[j].account === last.account ? 0 : 1000) + (list[j].cents === last.cents ? 0 : 100) + Math.abs(list[j].day - due);
          if (cost < best) { best = cost; next = j; }
        }
        // A bigger price change: a steady bill, and nothing else from this payee it could be.
        const steady = chain.length > 1 && chain[chain.length - 2].cents === last.cents || only !== -1 && settled(list, only, r);
        if (next === -1 && n === 1 && others === 1 && steady && list[only].cents < last.cents * 1.6 && list[only].cents > last.cents * 0.6) next = only;
        if (next !== -1) skipped = n - 1;
      }
      if (next === -1) break;
      for (let n = 1; n <= skipped; n++) missed.push(after(last.day, r, n));
      chain.push(list[next]); at = next;
    }
    return { r, chain, missed };
  }
  // Prices in the order they applied, leaving out a single odd charge between two equal ones.
  function prices(chain) {
    const runs = [];
    chain.forEach((c) => { const l = runs[runs.length - 1]; if (l && l.cents === c.cents) l.count++; else runs.push({ cents: c.cents, count: 1, day: c.day }); });
    for (let i = 1; i < runs.length - 1; i++) {
      if (runs[i].count === 1 && runs[i - 1].cents === runs[i + 1].cents) { runs[i - 1].count += runs[i + 1].count; runs.splice(i, 2); i--; }
    }
    return runs;
  }
  function regular(s) {
    const { r, chain, missed } = s, n = chain.length;
    if (n < (r.id === 'month' ? 2 : r.least) || missed.length > (n - 1) / 2) return false;
    const mean = (chain[n - 1].day - chain[0].day) / (n - 1 + missed.length);
    if (mean < r.mean[0] || mean > r.mean[1]) return false;
    s.runs = prices(chain);
    s.fixed = s.runs.length <= 1 + Math.floor(n / 3);
    if (s.runs.some((x) => x.count >= r.least)) return true;
    // A short statement: the old price twice and the new one twice, or a known biller that charged two or three times.
    if (r.months && s.runs.length === 2 && s.runs.every((x) => x.count > 1)) return true;
    if (r.id === 'month' && !missed.length && chain.every((c) => c.billed) && (n === 2 ? s.runs.length === 1 : n === 3 && s.runs.length === 2)) return true;
    let run = 1, most = 1;
    for (let i = 1; i < n; i++) { run = similar(chain[i].cents, chain[i - 1].cents) ? run + 1 : 1; most = Math.max(most, run); }
    return most >= r.least;
  }

  // Every bill one payee charges for. A shop someone visits often matches by luck, so a bill has to explain most of the charges like it.
  function billsOf(list) {
    const found = [], used = new Set();
    if (list.length > MOST) return found;
    const place = new Map(list.map((c, i) => [c, i]));
    for (let pass = 0; pass < 4; pass++) {
      let best = null;
      RHYTHMS.forEach((r) => {
        const taken = new Set(used), chains = [];
        while (chains.length < r.chains) {
          let top = null;
          for (let i = 0; i < list.length; i++) {
            if (taken.has(i) || (top && list.length - i <= top.chain.length)) continue;
            const s = follow(list, i, r, taken);
            if ((!top || s.chain.length - s.missed.length / 2 > top.chain.length - top.missed.length / 2) && regular(s)) top = s;
          }
          if (!top) break;
          chains.push(top); top.chain.forEach((c) => taken.add(place.get(c)));
        }
        const mine = new Set(chains.flatMap((s) => s.chain));
        const good = chains.filter((s) => {
          const from = s.chain[0].day, to = s.chain[s.chain.length - 1].day, sure = r.id !== 'year' && s.runs.some((x) => x.count > 2);
          if (SHOPS.has(s.chain[0].category) && (!s.fixed || r.id === 'year')) return false;
          // Never the same price three times: it has to be most of what this payee charges at all.
          const near = list.filter((c, i) => !used.has(i) && (sure ? c.day >= from && c.day <= to && s.runs.some((x) => similar(x.cents, c.cents)) : true));
          const own = SHOPS.has(s.chain[0].category) ? new Set(s.chain) : mine;
          return near.filter((c) => own.has(c)).length >= near.length * 0.7;
        });
        if (!good.length) return;
        const score = good.reduce((n, s) => n + s.chain.length - 1 - s.missed.length / 2, 0);
        if (!best || score > best.score) best = { score, good };
      });
      if (!best) break;
      best.good.forEach((s) => { found.push(s); s.chain.forEach((c) => used.add(place.get(c))); });
    }
    return found;
  }

  // A bill that stops and comes back months later is one bill with a pause.
  function rejoin(found) {
    const out = [];
    found.sort((a, b) => a.chain[0].day - b.chain[0].day).forEach((s) => {
      const from = s.chain[0], was = out.find((o) => { const l = o.chain[o.chain.length - 1]; return o.r === s.r && l.day < from.day && from.cents < l.cents * 1.6 && from.cents > l.cents * 0.6 && l.account === from.account; });
      if (!was) { out.push(s); return; }
      was.pauses = (was.pauses || []).concat([[was.chain[was.chain.length - 1].day, from.day]], s.pauses || []);
      was.chain = was.chain.concat(s.chain); was.missed = was.missed.concat(s.missed);
      was.runs = prices(was.chain); was.fixed = was.fixed && s.fixed;
    });
    return out;
  }

  /* items: [{ date, amount, source, name, answer, category, own, known, account }].
     Returns { bills, yearly }: the biggest first, the ones that stopped last. */
  function build(items, dateFormat) {
    const groups = new Map(), accounts = new Map(), names = new Map();
    items.forEach((x) => {
      const day = Y.dayOf(x.date, dateFormat), account = x.account || 0;
      if (day === null) return;
      const a = accounts.get(account) || { from: day, to: day, months: new Set() };
      a.from = Math.min(a.from, day); a.to = Math.max(a.to, day); a.months.add(Y.monthOf(day)); accounts.set(account, a);
      if (x.own || !(x.amount < 0) || NOT_BILLS.has(x.category)) return;
      const cents = Math.round(-x.amount * 100), typed = x.answer || (x.known && x.name && x.name !== x.source ? x.name : '');
      const memo = typed || x.source;
      if (!names.has(memo)) { const n = typed || payee(x.source); names.set(memo, { name: n, key: n && M.specific(n) && (typed || T.wording(x.source, -cents) < 2) ? keyOf(n) : '' }); }
      const { name, key } = names.get(memo);
      if (!key) return;
      const g = groups.get(key) || { key, names: new Map(), typed: '', list: [] };
      if (typed) g.typed = typed; else g.names.set(name, (g.names.get(name) || 0) + 1);
      g.list.push({ day, date: x.date, cents, account, category: x.category, billed: BILLED.has(x.category) || BILLER.test(name) });
      groups.set(key, g);
    });

    // "SPOTIFY" and "SPOTIFY USA" are one payee when they charge the same and never close together.
    const byLength = [...groups.values()].sort((a, b) => a.key.length - b.key.length);
    byLength.forEach((g) => {
      const words = g.key.split(' ');
      for (let n = 1; n < words.length; n++) {
        const short = groups.get(words.slice(0, n).join(' '));
        if (!short || short === g || short.list.length + g.list.length > 200 || !similar(middle(short.list.map((c) => c.cents)), middle(g.list.map((c) => c.cents)))) continue;
        if (short.list.some((c) => g.list.some((d) => Math.abs(c.day - d.day) < 6))) continue;
        short.list.push(...g.list); short.typed = short.typed || g.typed; groups.delete(g.key);
        break;
      }
    });

    const bills = [];
    groups.forEach((g) => {
      if (g.list.length < 2) return;
      g.list.sort((a, b) => a.day - b.day);
      const name = g.typed || tidy([...g.names].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0]);
      rejoin(billsOf(g.list)).forEach((s) => bills.push(describe(s, g.key, name, accounts)));
    });
    twins(bills);
    bills.sort((a, b) => a.stopped - b.stopped || b.yearly - a.yearly || (a.name < b.name ? -1 : 1));
    return { bills, yearly: bills.reduce((n, b) => n + (b.stopped ? 0 : b.yearly), 0) };
  }

  function describe(s, key, name, accounts) {
    const { r, chain, runs, missed } = s, first = chain[0], last = chain[chain.length - 1], ids = [...new Set(chain.map((c) => c.account))];
    const its = ids.map((id) => accounts.get(id)), covered = (day) => its.some((a) => a.months.has(Y.monthOf(day)));
    const from = Math.min(...its.map((a) => a.from)), to = Math.max(...its.map((a) => a.to)), flags = [];
    const now = runs[runs.length - 1], cents = s.fixed ? now.cents : middle(chain.map((c) => c.cents));
    if (s.fixed && runs.length > 1) {
      const was = runs[runs.length - 2];
      flags.push({ kind: now.cents > was.cents ? 'up' : 'down', text: (now.cents > was.cents ? 'Up' : 'Down') + ' from ' + Y.money(was.cents) + ' in ' + monthLabel(now.day) });
    }
    // A gap in the statements isn't a missed charge: the year check points those out.
    const gaps = missed.filter(covered);
    if (gaps.length) flags.push({ kind: 'missed', text: 'No charge ' + (gaps.length > 3 ? gaps.length + ' times' : r.step ? 'around ' + gaps.map(dayLabel).join(' or ') : 'in ' + gaps.map(monthLabel).join(' or ')) });
    (s.pauses || []).forEach(([a, b]) => { if (covered(after(a, r, 1))) flags.push({ kind: 'paused', text: 'Paused: nothing between ' + dayLabel(a) + ' and ' + dayLabel(b) }); });
    const before = after(first.day, r, -1), stopped = after(last.day, r, 1) + r.late < to;
    if (r.id !== 'year' && before - r.late > from && covered(before)) flags.push({ kind: 'new', text: 'New: started ' + dayLabel(first.day) });
    if (stopped) flags.push({ kind: 'stopped', text: 'Stopped: nothing after ' + dayLabel(last.day) });
    return { key, name, rhythm: r.id, every: r.label, cents, about: !s.fixed, count: chain.length, first: first.day, last: last.day, lastDate: last.date,
      yearly: cents * r.times, category: last.category === Cat.UNCATEGORIZED ? '' : last.category, accounts: ids, stopped, flags };
  }

  // Two bills for the same price, at the same time, from the same payee or one named almost the same.
  function twins(bills) {
    const byWord = new Map();
    bills.forEach((b) => { const w = b.key.split(' ')[0]; if (w.length > 3) byWord.set(w, (byWord.get(w) || []).concat(b)); else byWord.set(b.key, (byWord.get(b.key) || []).concat(b)); });
    byWord.forEach((list) => list.forEach((a) => {
      const b = list.find((x) => x !== a && similar(x.cents, a.cents) && x.rhythm === a.rhythm && x.first < a.last && a.first < x.last);
      if (!b) return;
      const other = !b.accounts.some((id) => a.accounts.includes(id));
      a.flags.push({ kind: 'twin', text: 'Might be paid twice: ' + (b.key === a.key ? 'also charged ' : b.name + ' charges ') + Y.money(b.cents) + (other ? ' on another account' : ' ' + b.every.toLowerCase()) });
    }));
  }

  const notes = (b) => b.flags.map((f) => f.text).join('. ');
  const checks = (r) => r.bills.filter((b) => b.flags.length).length;
  function sheet(r) {
    return [['Paid to', 'How often', 'Usual amount', 'Last charge', 'Cost over a year', 'Category', 'Charges found', 'Worth checking']]
      .concat(r.bills.map((b) => [b.name, b.every, (b.cents / 100).toFixed(2), b.lastDate, b.stopped ? '' : (b.yearly / 100).toFixed(2), b.category, b.count, notes(b)]));
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function report(r, client, today) {
    const on = r.bills.filter((b) => !b.stopped), off = r.bills.filter((b) => b.stopped);
    const table = (l) => `<table><tr><th>Paid to</th><th>How often</th><th class="n">Usual amount</th><th>Last charge</th><th class="n">Over a year</th></tr>${l.map((b) => `<tr><td>${esc(b.name)}<small>${esc([b.category, notes(b)].filter(Boolean).join('. '))}</small></td><td>${b.every}</td><td class="n">${b.about ? 'about ' : ''}${Y.money(b.cents)}</td><td>${dayLabel(b.last)}</td><td class="n">${b.stopped ? '' : Y.money(b.yearly)}</td></tr>`).join('')}</table>`;
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc((client ? client + ' ' : '') + 'repeating bills')}</title><style>
@page{margin:14mm}body{font:12px/1.4 -apple-system,"Segoe UI",Arial,sans-serif;color:#111827;margin:0}h1{font-size:22px;margin:0}h2{font-size:14px;margin:18px 0 4px}p{margin:2px 0}
table{width:100%;border-collapse:collapse}th{text-align:left;font-size:10.5px;color:#6b7280}td,th{padding:5px 6px;border-bottom:1px solid #e5e7eb;vertical-align:top}small{display:block;color:#6b7280}.n{text-align:right;white-space:nowrap}th+th{width:16%}tr{break-inside:avoid}footer{margin-top:18px;color:#6b7280;font-size:10.5px}</style></head><body>
<h1>Repeating bills${client ? ': ' + esc(client) : ''}</h1><p>${on.length} ${on.length === 1 ? 'bill' : 'bills'} still being paid, about ${Y.money(r.yearly)} over a year.</p>
${on.length ? `<h2>Still being paid</h2>${table(on)}` : ''}${off.length ? `<h2>Stopped</h2>${table(off)}` : ''}
<footer>Found in the payments on these statements: the same payee, at regular dates, for the same amount or within about 10%. Bills that change more than that, like electricity, may be missing. Prepared with Importoro on ${esc(today)}.</footer></body></html>`;
  }
  return { payee, build, notes, checks, sheet, report };
}));
