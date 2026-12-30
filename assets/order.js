/* Importoro: puts bank rows in date order. Many banks list the newest payment first, so files dropped in
   together came out in blocks that each ran backwards. The bank's own order is kept alongside, because the
   running balance only adds up in that order. Runs in the browser; nothing is sent anywhere. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cleaner.js'), require('./yearcheck.js'));
  else root.ImportoroOrder = factory(root.Importoro, root.ImportoroYearCheck);
}(typeof self !== 'undefined' ? self : this, function (C, Y) {
  'use strict';

  const daysOf = (r, dateFormat) => { const di = r.headers.indexOf('Date'); return r.rows.map((row) => (di === -1 ? null : Y.dayOf(row[di], dateFormat))); };

  // The first day in a cleaned file, or null when it has no readable dates.
  const firstDay = (r, dateFormat) => daysOf(r, dateFormat).reduce((a, d) => (d !== null && (a === null || d < a) ? d : a), null);

  // Does this file list the newest payment first? A file covering a single day is told by its running balance.
  function newestFirst(r, dateFormat) {
    const days = daysOf(r, dateFormat).filter((d) => d !== null);
    let up = 0, down = 0;
    for (let i = 1; i < days.length; i++) { if (days[i] > days[i - 1]) up++; else if (days[i] < days[i - 1]) down++; }
    if (up || down) return down > up;
    return !!(r.stats.balanceCheck && r.stats.balanceCheck.reverse);
  }

  // Each account's rows are checked on their own, in the bank's order: r.ledger is a list of row numbers for each account.
  function check(r, amounts) {
    const all = { checked: 0, ok: 0, bad: [], unchecked: 0, reverse: false, sign: 1 };
    let any = false;
    r.ledger.forEach((rows) => {
      const c = C.checkBalances(rows.map((i) => amounts[i]), rows.map((i) => r.balances[i]), null);
      if (!c) { all.unchecked += rows.length; return; }
      any = true;
      all.checked += c.checked; all.ok += c.ok; all.unchecked += c.unchecked; all.sign = c.sign;
      c.bad.forEach((k) => all.bad.push(rows[k]));
    });
    all.bad.sort((a, b) => a - b);
    return any ? all : null;
  }

  /* Sorts a cleaned bank file oldest first, in place. backwards: the rows came newest first.
     from: the account each row belongs to, sorted along with the rows. Payments on one day keep the bank's order. */
  function sort(r, dateFormat, { backwards = false, from = null } = {}) {
    const days = daysOf(r, dateFormat), bank = days.map((_, i) => i);
    if (backwards) bank.reverse();
    // A row without a readable date stays next to the one before it in the bank's list.
    let last = -Infinity;
    const at = new Map(bank.map((i) => { if (days[i] !== null) last = days[i]; return [i, last]; }));
    const order = bank.slice().sort((a, b) => (at.get(a) === at.get(b) ? 0 : at.get(a) - at.get(b)));
    const now = []; order.forEach((old, i) => { now[old] = i; });
    const moved = order.some((old, i) => old !== i);

    const groups = new Map();
    bank.forEach((old) => { const g = from ? from[old] : 0; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(now[old]); });
    r.ledger = [...groups.values()];
    const put = (list) => { if (Array.isArray(list)) { const was = list.slice(); order.forEach((old, i) => { list[i] = was[old]; }); } };
    if (moved) {
      [r.rows, r.balances, r.amounts, r.sources, r.items, from].forEach(put);
      if (r.stats.repaired) { r.stats.repaired.forEach((f) => { f.row = now[f.row]; }); r.stats.repaired.sort((a, b) => a.row - b.row); }
      if (r.stats.balanceCheck) r.stats.balanceCheck.bad = r.stats.balanceCheck.bad.map((i) => now[i]).sort((a, b) => a - b);
      r.csv = C.serializeCSV([r.headers].concat(r.rows), r.stats.lineEnding);
    }
    if (backwards && r.stats.balanceCheck) r.stats.balanceCheck.reverse = false;
    // Checked as one list, the step from one account's balance to the next would look like a mistake.
    if (r.balances && groups.size > 1) { r.stats.balanceCheck = check(r, r.amounts); if (!r.stats.balanceCheck) r.balances = null; }
    return moved;
  }

  return { newestFirst, firstDay, sort, check };
}));
