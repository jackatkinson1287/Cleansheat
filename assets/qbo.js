/* Importoro: turns a cleaned bank or card file into a QuickBooks Web Connect (.QBO) file.
   A .QBO file is an OFX 1.02 statement that QuickBooks imports as a bank feed, with no column
   mapping. Runs in the browser; nothing is sent anywhere.

   toQBO(headers, rows, options) reads the Date, Description (or Payee) and Amount columns, or
   Credit and Debit, of a file Importoro cleaned for QuickBooks or Xero, and returns
   { text, count, skipped, start, end, balance }.

   options:
     dateFormat  'MDY' or 'DMY': how the Date column is written (Importoro writes one of the two)
     accountType 'CHECKING', 'SAVINGS' or 'CREDITCARD'
     accountId   the account number, or its last digits; only digits are kept
     currency    'USD' or 'CAD'
     bankCode    the INTU.BID bank code. 3000 is the code converters use when a bank isn't listed:
                 it allows every account type. QuickBooks Online files the transactions into the
                 account the user picks, whatever the code.
     balances    optional: the statement's printed balance for each row (null where there is none)
     now         optional Date, for the file's timestamp (tests pass a fixed one) */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ImportoroQBO = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const pad = (n, w) => String(n).padStart(w || 2, '0');
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  // "1,234.50", "(45.00)", "-12" -> number; '' or unreadable -> NaN
  function num(s) {
    let t = String(s == null ? '' : s).trim();
    if (!t) return NaN;
    let neg = false;
    if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1, -1); }
    t = t.replace(/[\s,$€£]/g, '');
    if (/^-/.test(t)) { neg = !neg; t = t.slice(1); }
    if (!/^\d+(\.\d+)?$/.test(t)) return NaN;
    const v = parseFloat(t);
    return neg ? -v : v;
  }

  function ymd(s, order) {
    const m = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})$/.exec(String(s || '').trim());
    if (!m) return null;
    let y, mo, d;
    if (m[1].length === 4) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if (order === 'DMY') { d = +m[1]; mo = +m[2]; y = +m[3]; }
    else { mo = +m[1]; d = +m[2]; y = +m[3]; }
    if (y < 100) y += 2000;
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return '' + y + pad(mo) + pad(d);
  }

  // A short, stable id for each transaction, so importing the same file twice doesn't duplicate it.
  function hash(s) {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = Math.imul(h2 + c, 2246822519) >>> 0;
    }
    return h1.toString(36) + h2.toString(36);
  }

  function find(headers, re) { return headers.findIndex((h) => re.test(String(h || '').trim())); }

  function toQBO(headers, rows, options) {
    const o = Object.assign({ dateFormat: 'MDY', accountType: 'CHECKING', accountId: '', currency: 'USD', bankCode: '3000' }, options || {});
    const di = find(headers, /^date$/i);
    const de = find(headers, /^(description|payee)$/i);
    const am = find(headers, /^amount$/i);
    const cr = find(headers, /^credit$/i);
    const db = find(headers, /^debit$/i);
    if (di === -1 || (am === -1 && cr === -1 && db === -1)) throw new Error('This file has no Date and Amount columns to build a bank feed from.');

    const txns = [];
    let skipped = 0;
    const seen = new Map();
    rows.forEach((r, i) => {
      const date = ymd(r[di], o.dateFormat);
      let amt;
      if (am !== -1) amt = num(r[am]);
      else {
        const c = cr === -1 ? NaN : num(r[cr]), d = db === -1 ? NaN : num(r[db]);
        if (Number.isNaN(c) && Number.isNaN(d)) amt = NaN;
        else amt = (Number.isNaN(c) ? 0 : Math.abs(c)) - (Number.isNaN(d) ? 0 : Math.abs(d));
      }
      if (!date || Number.isNaN(amt)) { skipped++; return; }
      const desc = String(de === -1 ? '' : r[de] || '').replace(/\s+/g, ' ').trim() || 'Transaction';
      // The id comes from the bank's own wording, so correcting a name later doesn't make QuickBooks
      // see the same transaction as a new one.
      const source = String((o.sources && o.sources[i]) || desc).replace(/\s+/g, ' ').trim();
      const key = date + '|' + amt.toFixed(2) + '|' + source.toLowerCase();
      const n = (seen.get(key) || 0) + 1; seen.set(key, n);
      txns.push({ date, amt, desc, source, fitid: date + hash(key + '#' + n), row: i });
    });
    if (!txns.length) throw new Error('None of the rows has a date and an amount QuickBooks could read.');

    const dates = txns.map((t) => t.date).sort();
    const start = dates[0], end = dates[dates.length - 1];

    // The closing balance: the printed balance on the latest dated row that has one.
    let balance = null;
    if (Array.isArray(o.balances)) {
      let best = null;
      for (const t of txns) {
        const b = o.balances[t.row];
        if (b === null || b === undefined || Number.isNaN(b)) continue;
        if (!best || t.date >= best.date) best = { date: t.date, b };
      }
      if (best) balance = best.b;
    }

    const now = o.now || new Date();
    const stamp = '' + now.getUTCFullYear() + pad(now.getUTCMonth() + 1) + pad(now.getUTCDate()) + pad(now.getUTCHours()) + pad(now.getUTCMinutes()) + pad(now.getUTCSeconds());
    const cc = o.accountType === 'CREDITCARD';
    const acct = String(o.accountId || '').replace(/\D/g, '').slice(-22) || '0000';
    const cur = o.currency === 'CAD' ? 'CAD' : 'USD';

    const L = [];
    L.push('OFXHEADER:100', 'DATA:OFXSGML', 'VERSION:102', 'SECURITY:NONE', 'ENCODING:USASCII', 'CHARSET:1252', 'COMPRESSION:NONE', 'OLDFILEUID:NONE', 'NEWFILEUID:NONE', '');
    L.push('<OFX>', '<SIGNONMSGSRSV1>', '<SONRS>', '<STATUS>', '<CODE>0', '<SEVERITY>INFO', '</STATUS>',
      '<DTSERVER>' + stamp, '<LANGUAGE>ENG', '<FI>', '<ORG>Importoro', '<FID>' + esc(o.bankCode), '</FI>',
      '<INTU.BID>' + esc(o.bankCode), '</SONRS>', '</SIGNONMSGSRSV1>');
    L.push(cc ? '<CREDITCARDMSGSRSV1>' : '<BANKMSGSRSV1>', cc ? '<CCSTMTTRNRS>' : '<STMTTRNRS>', '<TRNUID>1',
      '<STATUS>', '<CODE>0', '<SEVERITY>INFO', '</STATUS>', cc ? '<CCSTMTRS>' : '<STMTRS>', '<CURDEF>' + cur);
    if (cc) L.push('<CCACCTFROM>', '<ACCTID>' + acct, '</CCACCTFROM>');
    else L.push('<BANKACCTFROM>', '<BANKID>' + esc(o.bankCode), '<ACCTID>' + acct, '<ACCTTYPE>' + (o.accountType === 'SAVINGS' ? 'SAVINGS' : 'CHECKING'), '</BANKACCTFROM>');
    L.push('<BANKTRANLIST>', '<DTSTART>' + start + '120000', '<DTEND>' + end + '120000');
    for (const t of txns) {
      // QuickBooks Desktop keeps the first 32 characters of NAME; the full text goes in MEMO.
      const name = t.desc.length > 32 ? t.desc.slice(0, 32).trim() : t.desc;
      L.push('<STMTTRN>', '<TRNTYPE>' + (t.amt < 0 ? 'DEBIT' : 'CREDIT'), '<DTPOSTED>' + t.date + '120000',
        '<TRNAMT>' + t.amt.toFixed(2), '<FITID>' + t.fitid, '<NAME>' + esc(name));
      if (t.source !== t.desc) L.push('<MEMO>' + esc(t.source.slice(0, 255)));
      else if (t.desc.length > 32) L.push('<MEMO>' + esc(t.desc.slice(0, 255)));
      L.push('</STMTTRN>');
    }
    L.push('</BANKTRANLIST>', '<LEDGERBAL>', '<BALAMT>' + (balance === null ? '0.00' : balance.toFixed(2)), '<DTASOF>' + end + '120000', '</LEDGERBAL>',
      cc ? '</CCSTMTRS>' : '</STMTRS>', cc ? '</CCSTMTTRNRS>' : '</STMTTRNRS>', cc ? '</CREDITCARDMSGSRSV1>' : '</BANKMSGSRSV1>', '</OFX>', '');
    // The header promises plain ASCII text: accents are dropped (Café -> Cafe), curly quotes and dashes
    // become plain ones, and anything else becomes "?" rather than garbling the file.
    const text = L.join('\r\n').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-')
      .replace(/[^\x00-\x7f]/g, '?');
    return { text, count: txns.length, skipped, start, end, balance };
  }

  return { toQBO };
}));
