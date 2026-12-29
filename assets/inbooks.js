/* Importoro: finds the payments on a statement that are already in QuickBooks or Xero, so they aren't added twice.
   Reads the list those programs export for a bank account. Runs in the browser; nothing is sent anywhere.
   Leaving out a payment that isn't there is worse than asking, so a match on the amount alone is only a "maybe". */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ImportoroInBooks = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DAY = 86400000, NEAR = 3, SURE = 5, FAR = 10, CHECK_DAYS = 180; // a check can clear months after it's written
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const clean = (s) => String(s == null ? '' : s).replace(/^\uFEFF/, '').replace(/\s+/g, ' ').trim();

  function toDay(y, m, d) {
    if (y < 100) y += 2000;
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.getTime() / DAY : null;
  }
  function dayOf(text, order) {
    const s = clean(text).replace(/[ T]\d{1,2}:\d{2}.*$/, '');
    let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
    if (m) return toDay(+m[1], +m[2], +m[3]);
    m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);
    if (m) return order === 'DMY' ? toDay(+m[3], +m[2], +m[1]) : toDay(+m[3], +m[1], +m[2]);
    m = /^(\d{1,2})[ -]([a-z]{3})[a-z]*\.?,?[ -](\d{2}|\d{4})$/i.exec(s);
    if (m) return toDay(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
    m = /^([a-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/i.exec(s);
    return m ? toDay(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]) : null;
  }
  // "1,234.50", "-$12.00", "(45.00)" -> cents, or null
  function centsOf(text) {
    let s = clean(text), sign = 1;
    if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1); }
    s = s.replace(/[\s,$£€]|USD|CAD/g, '').replace(/[\u2212\u2013]/g, '-');
    if (/^-/.test(s)) { sign = -sign; s = s.slice(1); }
    return /^\d*\.?\d+$|^\d+\.$/.test(s) ? sign * Math.round(parseFloat(s) * 100) : null;
  }

  const COLUMNS = {
    date: /^(transaction |txn )?date$/i, amount: /^(amount|net( amount)?|gross)$/i, debit: /^debit/i, credit: /^credit/i,
    deposit: /^(deposit|received|increase|money in)/i, payment: /^(payment|spent|decrease|withdrawal|money out)/i, charge: /^charge/i,
    num: /^(num|no\.?|number|ref(erence)?( no\.?)?|check (no\.?|number)|doc(ument)? number)$/i, type: /^((transaction|txn) )?type$|^source$/i,
    name: /^(name|payee|contact|vendor|customer)$/i, memo: /^(memo|description)|^memo\/description$/i, split: /^(split|category|related account|item split account)/i,
    account: /^(distribution account|account( name)?)$/i,
  };
  /* table: the exported file as rows of text. Answers { entries, from, to, unsureOrder } or { error }.
     entry: { account, day, cents, num, words, type, text, date }; money into the account is positive for a bank account. */
  function read(table, order) {
    let at = -1, col = null;
    for (let i = 0; i < Math.min(table.length, 40) && at === -1; i++) {
      const c = {};
      table[i].forEach((cell, j) => { const h = clean(cell); Object.keys(COLUMNS).forEach((k) => { if (c[k] === undefined && COLUMNS[k].test(h)) c[k] = j; }); });
      if (c.date !== undefined && (c.amount !== undefined || (c.debit !== undefined && c.credit !== undefined) || (c.payment !== undefined && (c.deposit !== undefined || c.charge !== undefined)))) { at = i; col = c; }
    }
    if (at === -1) return { error: 'We couldn’t find the dates and amounts in this file. Export the account’s transactions as Excel or CSV, with the Date and Amount columns in it.' };
    const cell = (r, k) => (col[k] === undefined ? '' : clean(r[col[k]]));
    const body = table.slice(at + 1), dates = body.map((r) => /^(\d{1,2})[-/.](\d{1,2})[-/.]\d+/.exec(cell(r, 'date'))).filter(Boolean);
    const dmy = dates.some((m) => +m[1] > 12), mdy = dates.some((m) => +m[2] > 12);
    const use = dmy && !mdy ? 'DMY' : mdy && !dmy ? 'MDY' : order;
    const entries = []; let section = '';
    body.forEach((r) => {
      const filled = r.map(clean).filter(Boolean);
      const day = dayOf(cell(r, 'date'), use);
      if (day === null) {
        // A heading such as "Checking" above its transactions, but not "Total for Checking".
        if (filled.length === 1 && !/^total\b/i.test(filled[0]) && centsOf(filled[0]) === null) section = filled[0];
        return;
      }
      const n = (k) => centsOf(cell(r, k)) || 0;
      const cents = col.amount !== undefined ? n('amount') : col.debit !== undefined && col.credit !== undefined ? n('debit') - n('credit')
        : col.deposit !== undefined ? n('deposit') - Math.abs(n('payment')) : Math.abs(n('payment')) - Math.abs(n('charge'));
      if (!cents) return;
      const type = cell(r, 'type'), name = cell(r, 'name'), memo = cell(r, 'memo');
      entries.push({ account: cell(r, 'account') || section, day, cents, num: cell(r, 'num').replace(/^0+/, ''), type, date: cell(r, 'date'),
        text: [name, memo].filter(Boolean).join(' · ') || type || 'No description', bare: !name && !memo, words: words([name, memo, cell(r, 'split'), /transfer/i.test(type) ? 'transfer' : ''].join(' ')) });
    });
    if (!entries.length) return { error: 'There are no transactions in this file. Check the date range of the export, then try again.' };
    return { entries, from: entries.reduce((a, x) => Math.min(a, x.day), Infinity), to: entries.reduce((a, x) => Math.max(a, x.day), -Infinity), unsureOrder: dates.length > 0 && dmy === mdy };
  }

  // Words that say nothing about who was paid.
  const EMPTY = new Set('the and for from with inc llc ltd corp company payment payments paid purchase purchases pos debit credit card checkcard visa mastercard online mobile bank bill pay recurring autopay ach des web ppd ccd txn transaction ref deposit withdrawal check cheque expense expenses expenditure income sales account checking savings usa com www store'.split(' '));
  function words(text) {
    return [...new Set(clean(text).toLowerCase().replace(/['’]/g, '').split(/[^a-z]+/).filter((w) => w.length > 2 && !EMPTY.has(w)))];
  }
  // "amzn" is short for "amazon": the same first letter, and the rest in order.
  function short(a, b) {
    if (a.length > b.length) [a, b] = [b, a];
    if (a.length < 4 || a[0] !== b[0]) return false;
    let i = 0;
    for (const c of b) if (c === a[i]) i++;
    return i === a.length;
  }
  const alike = (a, b) => a.some((x) => b.some((y) => x === y || short(x, y)));
  const checkNumber = (text) => { const m = /\b(?:check|cheque|chq|chk|ck)\b\D{0,6}0*(\d{2,8})\b/i.exec(text); return m ? m[1] : ''; };

  // One statement account against one list of entries. sign -1: a card account, where QuickBooks counts a charge as positive.
  function pair(rows, entries, sign, taken) {
    const by = new Map(), options = [];
    entries.forEach((e) => { if (taken.has(e)) return; const k = e.cents * sign; if (by.has(k)) by.get(k).push(e); else by.set(k, [e]); });
    const same = new Map();
    rows.forEach((r) => { if (by.has(r.cents)) { if (same.has(r.cents)) same.get(r.cents).push(r); else same.set(r.cents, [r]); } });
    same.forEach((list, cents) => list.forEach((r) => by.get(cents).forEach((e) => {
      const gap = Math.abs(r.day - e.day);
      if (gap > CHECK_DAYS) return;
      const number = r.number === undefined ? (r.number = checkNumber(r.text)) : r.number, numbered = /^\d{2,8}$/.test(e.num) && /check|cheque|chq|bill payment/i.test(e.type || 'check');
      if (number && numbered) { // two different checks for the same amount are two payments
        if (number === e.num && gap <= CHECK_DAYS) options.push({ r, e, sure: true, rank: -1 });
        return;
      }
      if (gap > FAR) return;
      const alone = () => list.filter((x) => Math.abs(x.day - e.day) <= FAR).length === 1 && by.get(cents).filter((x) => Math.abs(x.day - r.day) <= FAR).length === 1;
      // The same amount to the same place a week later is probably the next payment, so that's a maybe too.
      const named = alike(r.words || (r.words = words(r.text)), e.words), sure = (named && gap <= SURE) || (e.bare && !number && gap <= NEAR && alone());
      if (named || sure || gap <= NEAR) options.push({ r, e, sure, rank: gap + (sure ? 0 : 100) });
    })));
    const done = new Set(), found = [];
    options.sort((a, b) => a.rank - b.rank || a.r.day - b.r.day || a.r.i - b.r.i).forEach((o) => {
      if (done.has(o.r) || done.has(o.e)) return;
      done.add(o.r); done.add(o.e); found.push(o);
    });
    return { found, score: found.reduce((n, o) => n + (o.sure ? 1 : 0.25), 0) };
  }

  /* rows: [{ i, day, cents, text, account }] from the statements. entries: from read().
     Answers [{ i, entry, sure }], each entry used once. */
  function match(rows, entries) {
    const lists = new Map(), groups = new Map(), taken = new Set(), used = new Set(), result = [];
    entries.forEach((e) => { if (lists.has(e.account)) lists.get(e.account).push(e); else lists.set(e.account, [e]); });
    rows.forEach((r) => { if (r.day === null || !r.cents) return; const k = r.account || 0; if (groups.has(k)) groups.get(k).push(r); else groups.set(k, [r]); });
    // Each statement account goes with the QuickBooks account it shares the most with.
    while (groups.size) {
      let best = null;
      groups.forEach((list, k) => lists.forEach((l, name) => {
        if (used.has(name) && lists.size > 1) return;
        [1, -1].forEach((sign) => { const p = pair(list, l, sign, taken); if (p.score && (!best || p.score > best.score)) best = Object.assign(p, { k, name }); });
      }));
      if (!best) break;
      best.found.forEach((o) => { taken.add(o.e); result.push({ i: o.r.i, entry: o.e, sure: o.sure }); });
      used.add(best.name); groups.delete(best.k);
    }
    return result.sort((a, b) => a.i - b.i);
  }
  return { read, match, dayOf, centsOf, words, alike, checkNumber };
}));
