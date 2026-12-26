/* Importoro: matches receipts to payments. Finds the total, date and shop in the text of a receipt, then the
   payment for that amount. Receipts are read in the browser; nothing is sent anywhere. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./yearcheck.js'), require('./memory.js'));
  else root.ImportoroReceipts = factory(root.ImportoroYearCheck, root.ImportoroMemory);
}(typeof self !== 'undefined' ? self : this, function (Y, M) {
  'use strict';
  const MONEY = /(?<![\d.,])(\d{1,3}(?:[, ]\d{3})+|\d+) ?[.,] ?(\d{2})(?![\d%]|[.,]\d)/g;
  const TOTAL = /\b(grand total|total due|amount due|balance due|total paid|amount paid|total charged|(balance )?to (be )?pa(y|id)|net am(oun)?t|due|ttl|total|summe|gesamt(betrag)?|zu zahlen|montant|à payer|importe)\b/i;
  const NOT_TOTAL = /sub-?\s?total|total (savings|saved|discount|tax|items|qty|points)|you saved|(loyalty|rewards?|points?|club|member) total|\btax total|total (included|gst|vat|ex)|exclud|due date|date due|change due/i;
  // The last word on a receipt, after tax, discounts and rounding.
  const FINAL = /grand total|nett? (total|am(oun)?t)|payable|after (adj|r(ou)?nd|disc)|to be paid|amount (due|paid|charged)|total (due|paid|charged)|balance (due|to pay)/i;
  const CASH = /\b(cash|tender(ed)?|received|paid|pay|payment)\b/i, CHANGE = /\b(change|r[üu]ckgeld|monnaie)\b/i, ROUND = /\b(round(ing|ed)?|rnd|ttl)\b/i;
  const PAID = /\b(visa|mastercard|master card|amex|american express|debit|credit|card|discover|payment|charged?)\b/i;
  const NOT_PAID = /change|cash back|tender|auth|points|rückgeld|monnaie/i;
  // A restaurant's first slip leaves room for the tip, so the card is charged more than the total on it.
  const TIP = /\b(tip|gratuity)\b/i, MOST_TIP = 1.35;
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

  /* "16 204.20" is 16 items for 204.20, or 16,204.20 written with a space. It's the first when 204.20 is on the receipt by itself. */
  const money = (line, alone) => [...line.matchAll(MONEY)].map((m) => {
    const end = m[1].split(' ').pop() + '.' + m[2];
    return Math.round(parseFloat(m[1].includes(' ') && alone && alone.has(end) ? end : m[1].replace(/[, ]/g, '') + '.' + m[2]) * 100);
  });
  function day(y, m, d) {
    if (y < 100) y += 2000;
    const t = new Date(Date.UTC(y, m - 1, d));
    return y >= 2000 && y < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.getTime() / 86400000 : null;
  }
  // Every day a receipt could be from. 03/04/26 can be read two ways, so both are kept, the usual one first.
  function dates(text, dateFormat) {
    const out = [], add = (d) => { if (d !== null && !out.includes(d)) out.push(d); };
    for (const m of text.matchAll(/(?<!\d)(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g)) add(day(+m[1], +m[2], +m[3]));
    const name = '(' + MONTHS.join('|') + ')[a-z]*';
    for (const m of text.matchAll(new RegExp('\\b' + name + '\\.? ?(\\d{1,2})(?:st|nd|rd|th)?(?:,? ?\'|, ?| )(20\\d\\d|\\d\\d)(?!\\d|:)', 'gi'))) add(day(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]));
    for (const m of text.matchAll(new RegExp('(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?[ -]?' + name + '\\.?,?[ -]?\'?(20\\d\\d|\\d\\d)(?!\\d|:)', 'gi'))) add(day(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]));
    for (const m of text.matchAll(/(?<![\d/.-])(\d{1,2})([-/.])(\d{1,2})\2(20\d\d|\d\d)(?!\d)/g)) {
      const mdy = day(+m[4], +m[1], +m[3]), dmy = day(+m[4], +m[3], +m[1]);
      (dateFormat === 'DMY' ? [dmy, mdy] : [mdy, dmy]).forEach(add);
    }
    return out;
  }
  // A photo's text can turn 29/01/2018 into 29/01/7018 or @1/O9/2017. Only pieces shaped like a date are touched.
  const DIGITS = { O: '0', o: '0', '@': '0', Q: '0', u: '0', l: '1', I: '1', i: '1', '|': '1', Z: '2', S: '5', B: '8' };
  const mend = (text) => text.replace(/(?<![\w@|])[\dOo@QlIi|ZSB]{1,2}([\/.-])[\dOo@QlIi|ZSB]{1,2}\1[\dOo@QulIi|ZSB]{2,4}(?!\w)/g, (m) =>
    (/\d.*\d.*\d/.test(m) ? m.replace(/[^\d\/.-]/g, (c) => DIGITS[c] || c).replace(/([\/.-])7(0\d\d)$/, '$12$2') : m));
  /* text: the receipt's words, line by line. Two readings of one photo have a form feed between them:
     the first is used, and the second fills in what it's missing. */
  function read(text, dateFormat) {
    const tries = String(text || '').split('\f').map((t) => readOnce(t, dateFormat));
    return tries.reduce((a, b) => Object.assign({}, a.sure || !b.sure ? a : b, {
      amounts: [...new Set((a.sure || !b.sure ? a : b).amounts.concat(a.amounts, b.amounts))], days: a.days.length ? a.days : b.days,
      shop: a.shop || b.shop, words: new Set([...a.words, ...b.words]), tip: a.tip || b.tip }));
  }
  function readOnce(text, dateFormat) {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const totals = [], final = [], paid = [], all = [], given = [], back = [], rounded = [];
    const alone = new Set((String(text || '').match(/(?<!\d[ ,.]?)\d{1,3}\.\d{2}(?![\d.,])/g) || []));
    lines.forEach((l, i) => {
      const here = money(l, alone), last = here[here.length - 1];
      if (CHANGE.test(l)) { back.push(...(here.length ? [last] : money(lines[i + 1] || '').slice(0, 1))); return; }
      if (CASH.test(l) && here.length) given.push(last); else all.push(...here);
      if (ROUND.test(l) && last) rounded.push(last);
      if (NOT_TOTAL.test(l)) return;
      if (TOTAL.test(l)) {
        // The figure can sit on the line below its label, or on its own just above.
        const above = /^\D{0,4}[\d., ]+$/.test(lines[i - 1] || '') ? money(lines[i - 1]) : [];
        const v = here.length ? here : above.length ? above : CASH.test(lines[i + 1] || '') ? [] : money(lines[i + 1] || '');
        if (v.length) { totals.push(v[v.length - 1]); if (FINAL.test(l)) final.push(v[v.length - 1]); }
      } else if (PAID.test(l) && !NOT_PAID.test(l) && here.length) paid.push(here[here.length - 1]);
    });
    const figures = all.filter((v) => v > 0);
    let total = totals.length ? Math.max(...totals) : figures.length ? Math.max(...figures) : null;
    // Cash handed over less the change is what was paid. It settles which figure is the total, and any rounding.
    const spent = [];
    given.forEach((g) => back.forEach((b) => { if (b > 0 && g > b && (all.includes(g - b) || totals.some((v) => Math.abs(v - g + b) <= 5))) spent.push(g - b); }));
    // Cash totals are rounded to the nearest 5 cents in some countries, with the rounded figure on its own line.
    const near = rounded.find((v) => total && v !== total && Math.abs(v - total) <= 5 && v > 5);
    const charged = totals.filter((v) => paid.includes(v));
    if (spent.length) total = spent[0];
    else if (charged.length) total = Math.max(...charged);
    else if (final.some((v) => v > 0)) total = final.filter((v) => v > 0).pop();
    else if (near) total = near;
    const shop = lines.find((l) => (l.match(/[a-z]/gi) || []).length >= 3 && !/receipt|invoice|welcome|thank|order|www\.|\d{4}/i.test(l)) || '';
    return { total, sure: totals.length > 0 || spent.length > 0, tip: lines.some((l) => TIP.test(l)), amounts: [...new Set([total].concat(totals, paid).filter((v) => v))], days: dates(mend(text), dateFormat), shop: shop.slice(0, 60), words: new Set(M.key(lines.slice(0, 8).join(' ')).split(' ').filter((w) => w.length > 2)) };
  }

  const EARLY = 2, LATE = 7; // a card payment can reach the statement a week after the receipt
  function score(receipt, p) {
    const at = receipt.amounts.indexOf(-p.cents);
    const tipped = at === -1 && receipt.tip && receipt.sure && -p.cents > receipt.total && -p.cents <= receipt.total * MOST_TIP;
    if (at === -1 && !tipped) return null;
    const words = M.key(p.text).split(' ').filter((w) => w.length > 2);
    const same = words.some((w) => receipt.words.has(w) || (w.length > 4 && [...receipt.words].some((v) => v.length > 4 && (v.startsWith(w) || w.startsWith(v)))));
    if (tipped && !(same && receipt.days.length)) return null; // a different amount needs the shop and the day to agree
    if (!receipt.days.length) return { points: (same ? 6 : 1) - at, same, dated: false };
    const gaps = receipt.days.map((d) => p.day - d).filter((g) => g >= -EARLY && g <= LATE).map(Math.abs);
    if (!gaps.length) return null;
    return { points: 10 - Math.min(...gaps) + (same ? 6 : 0) - (tipped ? 6 : at), same, dated: true };
  }
  /* receipts: [{ read }], payments: [{ day, cents, text }] with money out below zero.
     Answers, for each receipt, the index of its payment or null. chosen: matches the person made or refused. */
  function match(receipts, payments, chosen) {
    // A day years away from every payment was misread, so the receipt counts as having no date.
    const known = payments.map((p) => p.day).filter((d) => d !== null), from = Math.min(...known) - 400, to = Math.max(...known) + 400;
    receipts = receipts.map((x) => ({ read: Object.assign({}, x.read, { days: x.read.days.filter((d) => d >= from && d <= to) }) }));
    const out = receipts.map(() => null), taken = new Set(), options = [];
    (chosen || []).forEach((c, r) => { if (typeof c === 'number') { out[r] = c; taken.add(c); } });
    receipts.forEach((x, r) => {
      if (chosen && chosen[r] !== undefined) return;
      const mine = [];
      payments.forEach((p, i) => { if (p.cents < 0 && !taken.has(i)) { const s = score(x.read, p); if (s) mine.push(Object.assign({ r, i }, s)); } });
      // With no date and no shop name to go by, only a one-of-a-kind amount is safe.
      options.push(...mine.filter((o) => o.dated || o.same || mine.length === 1));
    });
    options.sort((a, b) => b.points - a.points || a.r - b.r || a.i - b.i).forEach((o) => {
      if (out[o.r] !== null || taken.has(o.i)) return;
      out[o.r] = o.i; taken.add(o.i);
    });
    return out;
  }
  // Nobody gets a receipt for a bank fee or for moving their own money.
  const NO_RECEIPT = new Set(['Bank fees', 'Payment processing fees', 'Credit card payment', 'Loan payment', 'Payroll', 'Transfer']);
  function needs(p) { return p.cents < 0 && !p.own && !NO_RECEIPT.has(p.category); }
  // "2026-11-04 Office Depot 19.99.jpg", so receipts sort by date and can be found by shop or amount.
  function fileName(p, original) {
    const ext = (/\.[a-z0-9]{2,5}$/i.exec(original) || [''])[0].toLowerCase();
    const date = p.day === null ? 'no date' : new Date(p.day * 86400000).toISOString().slice(0, 10);
    const shop = String(p.name || p.text).replace(/[\\/:*?"<>|\u0000-\u001f.]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 50).trim();
    return date + ' ' + shop + ' ' + (Math.abs(p.cents) / 100).toFixed(2) + ext;
  }
  return { read, dates, match, needs, fileName };
}));
