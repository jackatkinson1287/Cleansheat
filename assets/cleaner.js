/*
 * CleanSheet cleaning engine.
 * Pure functions, no DOM: runs in the browser (window.CleanSheet) and in Node (require) for tests.
 * Nothing here sends data anywhere.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CleanSheet = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- Decoding & broken characters ---------- */

  // Windows-1252 characters in 0x80-0x9F that differ from Latin-1.
  const CP1252 = {
    '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86,
    '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8A, '‹': 0x8B, 'Œ': 0x8C,
    'Ž': 0x8E, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95,
    '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9A, '›': 0x9B,
    'œ': 0x9C, 'ž': 0x9E, 'Ÿ': 0x9F
  };

  /** Turn raw file bytes into text. Tries UTF-8 first, then Windows-1252 (old Excel exports). */
  function decodeBytes(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' };
    } catch (e) {
      return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'Windows-1252' };
    }
  }

  /** Repair "mojibake" such as "Donâ€™t" or "CafÃ©" (UTF-8 that was read as Windows-1252). */
  function fixMojibake(str) {
    if (!/[Â-ô]/.test(str)) return str;
    // Repair each suspicious run separately so one odd character can't block the rest.
    return str.replace(/[Â-ô][\u0080-¿ŒœŠšŸŽžƒˆ˜–—‘-„†-•…‰‹›€™]{1,3}/g, (run) => {
      const bytes = [];
      for (const ch of run) {
        const code = ch.charCodeAt(0);
        if (code <= 0xFF) bytes.push(code);
        else if (CP1252[ch] !== undefined) bytes.push(CP1252[ch]);
        else return run;
      }
      try {
        const fixed = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
        return fixed.length < run.length ? fixed : run;
      } catch (e) {
        return run;
      }
    });
  }

  /* ---------- CSV parsing ---------- */

  function detectDelimiter(text) {
    const candidates = [',', ';', '\t', '|'];
    const counts = { ',': 0, ';': 0, '\t': 0, '|': 0 };
    let inQuotes = false;
    for (let i = 0; i < text.length && i < 20000; i++) {
      const c = text[i];
      if (c === '"') inQuotes = !inQuotes;
      else if (!inQuotes && (c === '\n' || c === '\r')) break;
      else if (!inQuotes && counts[c] !== undefined) counts[c]++;
    }
    let best = ',';
    for (const d of candidates) if (counts[d] > counts[best]) best = d;
    return best;
  }

  function parseCSV(text, delimiter) {
    const src = text.replace(/^﻿/, '');
    const delim = delimiter || detectDelimiter(src);
    const rows = [];
    let row = [], cur = '', inQuotes = false;
    for (let i = 0; i < src.length; i++) {
      const c = src[i], next = src[i + 1];
      if (inQuotes) {
        if (c === '"' && next === '"') { cur += '"'; i++; }
        else if (c === '"') inQuotes = false;
        else cur += c;
      } else if (c === '"' && cur === '') inQuotes = true;
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\r' || c === '\n') {
        if (c === '\r' && next === '\n') i++;
        row.push(cur); rows.push(row); row = []; cur = '';
      } else cur += c;
    }
    if (cur.length || row.length) { row.push(cur); rows.push(row); }
    return { rows, delimiter: delim };
  }

  function serializeCSV(rows, lineEnding) {
    return rows.map((r) => r.map((cell) => {
      const s = String(cell == null ? '' : cell);
      return /[",\r\n]/.test(s) || /^\s|\s$/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(',')).join(lineEnding || '\r\n') + (lineEnding || '\r\n');
  }

  /* ---------- Cell cleaning ---------- */

  const INVISIBLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F​-‍⁠﻿]/g;
  const ODD_SPACES = /[   -   　]/g;

  function cleanText(value, collapse) {
    let s = fixMojibake(String(value == null ? '' : value)).replace(INVISIBLE, '').replace(ODD_SPACES, ' ');
    if (collapse) s = s.replace(/\s+/g, ' ');
    else s = s.replace(/[ \t]+\n/g, '\n');
    return s.trim();
  }

  function headerKey(h) {
    return cleanText(h, true).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function slugify(s) {
    return String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  /**
   * Parse a money string. Handles $1,234.56  (45.00)  -12  12.50-  12.50 DR  1.234,56  USD 9.99
   * Returns a Number, null for blank, or NaN when it is not a number.
   */
  function parseAmount(raw) {
    let s = String(raw == null ? '' : raw).trim();
    if (!s) return null;
    let negative = false;
    if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
    if (/\b(DR|DB)\.?$/i.test(s)) { negative = true; s = s.replace(/\s*(DR|DB)\.?$/i, ''); }
    s = s.replace(/\s*CR\.?$/i, '');
    s = s.replace(/^[A-Z]{3}\s*|\s*[A-Z]{3}$/g, '').replace(/[$£€¥₹\s']/g, '');
    if (/^-/.test(s)) { negative = !negative; s = s.slice(1); }
    if (/^\+/.test(s)) s = s.slice(1);
    if (/-$/.test(s)) { negative = !negative; s = s.slice(0, -1); }
    if (/^\(.*\)$/.test(s)) { negative = !negative; s = s.slice(1, -1); }
    if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s) || /^\d+,\d{1,2}$/.test(s)) {
      s = s.replace(/\./g, '').replace(',', '.'); // European 1.234,56
    } else {
      s = s.replace(/,/g, '');
    }
    if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
    const n = parseFloat(s);
    return negative ? -n : n;
  }

  function formatMoney(n) {
    const r = Math.round(n * 100) / 100;
    return (Object.is(r, -0) ? 0 : r).toFixed(2);
  }

  /* ---------- Dates ---------- */

  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  const WEEKDAY = /\b(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(day|nesday|sday|urday)?\b\.?,?/gi;

  function fullYear(y) {
    const n = parseInt(y, 10);
    if (y.length <= 2) return n < 70 ? 2000 + n : 1900 + n;
    return n;
  }

  function validDate(y, m, d) {
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 1900 && y <= 2200)) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCMonth() === m - 1 ? { y, m, d } : null;
  }

  /**
   * Parse one date. order is 'MDY' or 'DMY' and only decides ambiguous numeric dates like 03/04/2026.
   * Returns {y,m,d} or null.
   */
  function parseDate(raw, order) {
    let s = String(raw == null ? '' : raw).replace(WEEKDAY, ' ').trim();
    if (!s) return null;
    s = s.replace(/T\d{1,2}:\d{2}.*$/, '').replace(/\s+\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\s*(am|pm)?\s*([A-Z]{2,4}|[+-]\d{2}:?\d{2}|Z)?$/i, '').trim();
    let m;
    if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) return validDate(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{4})(\d{2})(\d{2})$/))) return validDate(+m[1], +m[2], +m[3]);
    if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/))) {
      const a = +m[1], b = +m[2], y = fullYear(m[3]);
      if (a > 12) return validDate(y, b, a);
      if (b > 12) return validDate(y, a, b);
      return order === 'DMY' ? validDate(y, b, a) : validDate(y, a, b);
    }
    if ((m = s.match(/^(\d{1,2})[-\s/.]+([A-Za-z]{3,9})\.?[-\s/.,]+(\d{2}|\d{4})$/))) {
      const mon = MONTHS[m[2].toLowerCase().slice(0, 3)];
      return mon ? validDate(fullYear(m[3]), mon, +m[1]) : null;
    }
    if ((m = s.match(/^([A-Za-z]{3,9})\.?[-\s/.]+(\d{1,2})(st|nd|rd|th)?,?[-\s/.]+(\d{2}|\d{4})$/i))) {
      const mon = MONTHS[m[1].toLowerCase().slice(0, 3)];
      return mon ? validDate(fullYear(m[4]), mon, +m[2]) : null;
    }
    if ((m = s.match(/^(\d{5})(\.\d+)?$/))) { // Excel serial date
      const serial = +m[1];
      if (serial > 20000 && serial < 80000) {
        const dt = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
        return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
      }
    }
    return null;
  }

  /** Decide whether a column of numeric dates is month-first or day-first. */
  function detectDateOrder(values, fallback) {
    let mdy = 0, dmy = 0;
    for (const v of values) {
      const m = String(v).trim().match(/^(?:[A-Za-z]+\.?,?\s+)?(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})\b/);
      if (!m) continue;
      if (+m[1] > 12) dmy++;
      else if (+m[2] > 12) mdy++;
    }
    if (dmy > mdy) return 'DMY';
    if (mdy > dmy) return 'MDY';
    return fallback;
  }

  function formatDate(p, outFormat) {
    const mm = String(p.m).padStart(2, '0'), dd = String(p.d).padStart(2, '0');
    if (outFormat === 'DMY') return dd + '/' + mm + '/' + p.y;
    if (outFormat === 'YMD') return p.y + '-' + mm + '-' + dd;
    return mm + '/' + dd + '/' + p.y;
  }

  /* ---------- Column roles ---------- */

  const SHOPIFY_ROLES = [
    ['Title', ['title', 'product title', 'product name', 'name', 'item name', 'item title', 'product']],
    ['URL handle', ['url handle', 'handle', 'product handle', 'slug']],
    ['Description', ['description', 'body html', 'body', 'product description', 'long description', 'item description']],
    ['Vendor', ['vendor', 'brand', 'manufacturer', 'supplier', 'supplier name']],
    ['Type', ['type', 'product type']],
    ['Tags', ['tags', 'keywords']],
    ['SKU', ['sku', 'variant sku', 'item sku', 'product code', 'item code', 'item number', 'item no', 'part number', 'style number', 'model number']],
    ['Barcodes', ['barcodes', 'barcode', 'variant barcode', 'upc', 'ean', 'gtin', 'upc code']],
    ['Price', ['price', 'variant price', 'retail price', 'selling price', 'sell price', 'sale price', 'unit price']],
    ['Compare-at price', ['compare at price', 'variant compare at price', 'msrp', 'rrp', 'list price', 'original price']],
    ['Cost per item', ['cost per item', 'cost', 'unit cost', 'wholesale price', 'wholesale cost', 'cost price']],
    ['Inventory quantity', ['inventory quantity', 'variant inventory qty', 'inventory qty', 'qty', 'quantity', 'stock', 'stock qty', 'inventory', 'on hand', 'qty on hand', 'available']],
    ['Weight value (grams)', ['weight value grams', 'variant grams', 'grams', 'weight grams', 'weight g']],
    ['Product image URL', ['product image url', 'image src', 'image url', 'image', 'image link', 'photo url']],
    ['Status', ['status']]
  ];

  // Headers that only exist in Shopify's older export format. If we see these the file is already
  // a Shopify file, so we keep its headers as-is rather than mixing old and new names.
  const SHOPIFY_LEGACY = ['handle', 'body html', 'variant sku', 'variant price', 'variant inventory qty', 'option1 name', 'option1 value', 'image src', 'variant grams', 'variant compare at price'];

  const QB_ROLES = [
    ['Date', ['date', 'transaction date', 'posting date', 'posted date', 'post date', 'posted', 'posting', 'trans date', 'txn date', 'value date', 'booking date', 'effective date']],
    ['Description', ['description', 'transaction description', 'payee', 'merchant', 'name', 'details', 'transaction details', 'narrative', 'memo', 'reference', 'particulars']],
    ['Amount', ['amount', 'transaction amount', 'amt', 'net amount', 'total', 'value', 'amount usd']],
    ['Debit', ['debit', 'debits', 'debit amount', 'withdrawal', 'withdrawals', 'withdrawal amount', 'money out', 'paid out', 'payments', 'charges']],
    ['Credit', ['credit', 'credits', 'credit amount', 'deposit', 'deposits', 'deposit amount', 'money in', 'paid in', 'receipts']]
  ];

  /** For each role, find the best matching column index (earlier synonyms win). */
  function assignRoles(keys, roleTable) {
    const roleOf = new Array(keys.length).fill(null);
    const indexOf = {};
    for (const [role, synonyms] of roleTable) {
      for (const syn of synonyms) {
        const idx = keys.findIndex((k, i) => k === syn && roleOf[i] === null);
        if (idx !== -1) { roleOf[idx] = role; indexOf[role] = idx; break; }
      }
    }
    return { roleOf, indexOf };
  }

  /** Second pass for QuickBooks: headers that contain a keyword, like "Payment type and details". */
  const QB_KEYWORDS = [
    ['Date', /\b(date|posted|posting|dated)\b/],
    ['Debit', /\b(debit|debits|withdrawals?|paid out|money out|charges?)\b/],
    ['Credit', /\b(credit|credits|deposits?|paid in|money in|receipts?)\b/],
    ['Amount', /\bamount\b/],
    ['Description', /\b(description|details|narrative|particulars|transaction|payee|merchant|memo)\b/]
  ];
  function assignQbRoles(keys) {
    const res = assignRoles(keys, QB_ROLES);
    const { roleOf, indexOf } = res;
    for (const [role, re] of QB_KEYWORDS) {
      if (indexOf[role] !== undefined) continue;
      if ((role === 'Debit' || role === 'Credit') && indexOf.Amount !== undefined) continue;
      if (role === 'Amount' && (indexOf.Debit !== undefined || indexOf.Credit !== undefined)) continue;
      const idx = keys.findIndex((k, i) => roleOf[i] === null && re.test(k) && !/\bbalance\b/.test(k));
      if (idx !== -1) { roleOf[idx] = role; indexOf[role] = idx; }
    }
    return res;
  }
  const NON_TXN = /^(opening|closing|starting|ending|previous|new)? ?balance\b|\bbalance (brought|carried) forward\b|\bbalance forward\b|^(sub)?totals?\b|^total (purchases|payments|credits|debits|deposits|withdrawals|fees|interest)/i;

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  // Prove amounts against the statement's own running balance.
  // amounts[i]: signed amount (NaN if unreadable); balances[i]: printed balance or null.
  // Tries oldest-first and newest-first order, and both sign conventions, and keeps the best fit.
  // Returns null when the file has no usable balance column.
  function checkBalances(amounts, balances, opening) {
    const n = amounts.length;
    if (balances.filter((b) => b !== null && !Number.isNaN(b)).length < 2) return null;
    let best = null;
    for (const reverse of [false, true]) {
      for (const sign of [1, -1]) {
        const order = [...Array(n).keys()];
        if (reverse) order.reverse();
        let prev = reverse || opening == null ? null : opening;
        let pending = 0, group = [];
        const ok = new Set(), bad = new Set();
        for (const i of order) {
          pending += sign * amounts[i];
          group.push(i);
          const b = balances[i];
          if (b === null || Number.isNaN(b)) continue;
          if (prev !== null) {
            const good = Math.abs(prev + pending - b) < 0.005;
            group.forEach((g) => (good ? ok : bad).add(g));
          }
          prev = b; pending = 0; group = [];
        }
        const score = ok.size - bad.size;
        if (!best || score > best.score) best = { score, ok, bad, reverse, sign };
      }
    }
    if (best.ok.size < 2 || best.ok.size < best.bad.size * 2) return null;
    return { checked: best.ok.size + best.bad.size, ok: best.ok.size, bad: [...best.bad].sort((a, b) => a - b), unchecked: n - best.ok.size - best.bad.size, reverse: best.reverse, sign: best.sign };
  }

  // When a photo or scan misreads a digit, the statement's own balances say what it should be.
  // Only fixes that change one digit (or a lost minus sign) are made, and only when the balances
  // on both sides of the row are themselves consistent. Returns [{ row, from, to }] and, for a
  // misread balance, fixes the balance list in place.
  function repairWithBalances(amounts, balances, opening, check) {
    if (!check || !check.bad.length) return [];
    const n = amounts.length, s = check.sign;
    const order = [...Array(n).keys()];
    if (check.reverse) order.reverse();
    const pos = order.filter((i) => balances[i] !== null);           // rows that carry a balance, in time order
    const fixes = [];
    const oneOff = (a, b) => {
      const x = Math.abs(a).toFixed(2), y = Math.abs(b).toFixed(2);
      if (Math.sign(a) !== Math.sign(b) && x === y) return true;      // minus sign lost
      if (Math.sign(a) !== Math.sign(b) || x.length !== y.length) return false;
      let d = 0; for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) d++;
      return d === 1;
    };
    for (let k = 0; k < pos.length; k++) {
      const i = pos[k];
      if (!check.bad.includes(i)) continue;
      const prevBal = k > 0 ? balances[pos[k - 1]] : (check.reverse ? null : opening);
      if (prevBal === null || prevBal === undefined) continue;
      // The rows between the previous balance and this one (usually just this row).
      const group = order.slice(order.indexOf(k > 0 ? pos[k - 1] : -1) + 1, order.indexOf(i) + 1);
      const sum = group.reduce((t, g) => t + s * amounts[g], 0);
      const diff = balances[i] - (prevBal + sum);
      if (Math.abs(diff) < 0.005) continue;
      // A misread balance: the next balance agrees with this row's amount.
      const nxt = pos[k + 1];
      if (nxt !== undefined) {
        const g2 = order.slice(order.indexOf(i) + 1, order.indexOf(nxt) + 1);
        const want = prevBal + sum + g2.reduce((t, g) => t + s * amounts[g], 0);
        if (Math.abs(want - balances[nxt]) < 0.005) { balances[i] = Math.round((prevBal + sum) * 100) / 100; continue; }
      }
      if (group.length !== 1) continue;
      const g = group[0];
      const needed = Math.round(s * (balances[i] - prevBal) * 100) / 100;
      if (!Number.isNaN(amounts[g]) && oneOff(amounts[g], needed)) { fixes.push({ row: g, from: amounts[g], to: needed }); amounts[g] = needed; }
    }
    return fixes;
  }

  /* ---------- Main ---------- */

  const DEFAULTS = {
    preset: 'general',      // 'general' | 'shopify' | 'quickbooks'
    trim: true,             // remove invisible characters, odd spaces, repair broken characters
    dedupe: true,           // remove exact duplicate rows
    dropEmpty: true,        // remove rows with no values
    dateFormat: 'MDY',      // QuickBooks output date format: 'MDY' | 'DMY'
    qbLayout: '3',          // '3' = Date, Description, Amount; '4' = Date, Description, Credit, Debit
    qbOnly: true            // QuickBooks: keep only the columns QuickBooks reads
  };

  function cleanCsv(text, userOptions) {
    const opt = Object.assign({}, DEFAULTS, userOptions || {});
    const { rows: parsed, delimiter } = parseCSV(text);
    const stats = {
      delimiter, inputRows: 0, outputRows: 0, duplicatesRemoved: 0, blankRemoved: 0,
      cellsFixed: 0, datesFixed: 0, amountsFixed: 0, headerChanges: [], warnings: [], notes: []
    };
    // Skip blank lines before the header (some bank exports start with them).
    while (parsed.length && parsed[0].every((c) => cleanText(c, true) === '')) parsed.shift();
    // Some banks put a summary block above the real header row. Find the row that looks most like a header.
    const rowMeta = new WeakMap();
    let qbOpening = null;
    const roleTable = opt.preset === 'quickbooks' ? QB_ROLES : opt.preset === 'shopify' ? SHOPIFY_ROLES : null;
    if (roleTable && parsed.length > 1) {
      const score = (r) => {
        const ks = r.map(headerKey);
        return roleTable.filter(([, syns]) => syns.some((s) => ks.includes(s))).length;
      };
      let best = 0, bestScore = score(parsed[0]);
      for (let i = 1; i < Math.min(parsed.length, 25); i++) {
        const sc = score(parsed[i]);
        if (sc > bestScore && sc >= 2) { best = i; bestScore = sc; }
      }
      if (best > 0) {
        parsed.splice(0, best);
        stats.notes.push('Skipped ' + best + ' summary line' + (best > 1 ? 's' : '') + ' above the real header row.');
      }
    }
    if (!parsed.length) {
      stats.warnings.push('The file is empty.');
      return { headers: [], rows: [], csv: '', stats };
    }

    const rawHeaders = parsed[0].map((h) => cleanText(h, true));
    while (rawHeaders.length > 1 && rawHeaders[rawHeaders.length - 1] === '' &&
      parsed.slice(1).every((r) => cleanText(r[rawHeaders.length - 1] || '', true) === '')) rawHeaders.pop();
    const keys = rawHeaders.map(headerKey);
    const body = parsed.slice(1);
    stats.inputRows = body.length;

    let raggedRows = 0;
    for (const r of body) {
      if (r.length > rawHeaders.length && r.slice(rawHeaders.length).some((c) => cleanText(c, true) !== '')) raggedRows++;
    }
    if (raggedRows) {
      stats.warnings.push(raggedRows + ' row' + (raggedRows > 1 ? 's have' : ' has') +
        ' more values than there are headers, usually from an unquoted comma. Extra values were dropped, so check those rows.');
    }

    const track = (before, after) => { if (before !== after) stats.cellsFixed++; return after; };

    let headers, outRows;

    if (opt.preset === 'shopify') {
      const { roleOf, indexOf } = assignRoles(keys, SHOPIFY_ROLES);
      const keepHeaders = keys.some((k) => SHOPIFY_LEGACY.includes(k));
      headers = rawHeaders.map((h, i) => (keepHeaders || !roleOf[i]) ? (h || 'Column ' + (i + 1)) : roleOf[i]);
      headers.forEach((h, i) => { if (h !== rawHeaders[i]) stats.headerChanges.push({ from: rawHeaders[i] || '(blank)', to: h }); });
      if (indexOf.Title === undefined && indexOf['URL handle'] === undefined) {
        stats.warnings.push('No product title column was found. Shopify needs a "Title" column to create products. Rename your product name column to "Title".');
      }
      let badPrices = 0, badQty = 0;
      outRows = body.map((r) => rawHeaders.map((_, i) => {
        const raw = r[i] == null ? '' : r[i];
        const role = roleOf[i];
        let v = opt.trim ? cleanText(raw, role !== 'Description') : String(raw);
        if (role === 'SKU' && v) v = v.toUpperCase().replace(/\s+/g, '-');
        if (role === 'URL handle' && v) v = slugify(v);
        if ((role === 'Price' || role === 'Compare-at price' || role === 'Cost per item') && v) {
          const n = parseAmount(v);
          if (Number.isNaN(n)) badPrices++; else v = formatMoney(n);
        }
        if ((role === 'Inventory quantity' || role === 'Weight value (grams)') && v) {
          const n = parseAmount(v);
          if (Number.isNaN(n) || (role === 'Inventory quantity' && !Number.isInteger(n))) badQty++;
          else v = String(role === 'Inventory quantity' ? n : Math.round(n));
        }
        return track(String(raw), v);
      }));
      if (badPrices) stats.warnings.push(plural(badPrices, 'price is', 'prices are') + ' not a number and ' + (badPrices > 1 ? 'were' : 'was') + ' left as-is. Shopify will reject ' + (badPrices > 1 ? 'them' : 'it') + '.');
      if (badQty) stats.warnings.push(plural(badQty, 'quantity or weight is', 'quantities or weights are') + ' not a whole number and ' + (badQty > 1 ? 'were' : 'was') + ' left as-is.');
      stats.lineEnding = '\n';
    } else if (opt.preset === 'quickbooks') {
      const { roleOf, indexOf } = assignQbRoles(keys);
      const di = indexOf.Date, de = indexOf.Description, am = indexOf.Amount, db = indexOf.Debit, cr = indexOf.Credit;
      if (di === undefined) stats.warnings.push('No date column was found. QuickBooks needs a "Date" column.');
      if (de === undefined) stats.warnings.push('No description column was found. QuickBooks needs a "Description" column.');
      if (am === undefined && db === undefined && cr === undefined) stats.warnings.push('No amount column was found. QuickBooks needs an "Amount" column, or "Credit" and "Debit".');
      const order = di === undefined ? opt.dateFormat : detectDateOrder(body.map((r) => r[di] || ''), opt.dateFormat);
      if (di !== undefined && order !== opt.dateFormat) {
        stats.notes.push('Your file\'s dates are ' + (order === 'DMY' ? 'day-first (DD/MM)' : 'month-first (MM/DD)') +
          '. They were read that way and written as ' + (opt.dateFormat === 'DMY' ? 'DD/MM/YYYY' : 'MM/DD/YYYY') + '.');
      }
      let badDates = 0, badAmounts = 0;
      const fourCol = opt.qbLayout === '4';
      const qbHeaders = fourCol ? ['Date', 'Description', 'Credit', 'Debit'] : ['Date', 'Description', 'Amount'];
      const extraIdx = opt.qbOnly ? [] : rawHeaders.map((_, i) => i).filter((i) => !roleOf[i] || (roleOf[i] !== 'Date' && roleOf[i] !== 'Description' && roleOf[i] !== 'Amount' && roleOf[i] !== 'Debit' && roleOf[i] !== 'Credit'));
      headers = qbHeaders.concat(extraIdx.map((i) => rawHeaders[i] || 'Column ' + (i + 1)));
      if (di !== undefined && rawHeaders[di] !== 'Date') stats.headerChanges.push({ from: rawHeaders[di], to: 'Date' });
      if (de !== undefined && rawHeaders[de] !== 'Description') stats.headerChanges.push({ from: rawHeaders[de], to: 'Description' });
      [[am, 'Amount'], [db, 'Debit'], [cr, 'Credit']].forEach(([idx, name]) => {
        if (idx !== undefined) stats.headerChanges.push({ from: rawHeaders[idx], to: fourCol ? (name === 'Amount' ? 'Credit / Debit' : name) : 'Amount' });
      });
      stats.headerChanges = stats.headerChanges.filter((c) => c.from !== c.to);

      const bi = keys.findIndex((k) => /\bbalance\b/.test(k));
      let skipped = 0, opening = null, seenTxn = false;
      outRows = body.map((r) => {
        const cell = (i) => (i === undefined ? '' : cleanText(r[i] == null ? '' : r[i], true));
        // Balance and total lines are not transactions: QuickBooks would import them as money moving.
        const dsc = cell(de);
        const hasAmount = [am, db, cr].some((i) => cell(i) !== '');
        if (r.some((c) => String(c || '').trim() !== '') && (NON_TXN.test(dsc) || (!hasAmount && NON_TXN.test(cell(di) || dsc)) || (!cell(di) && hasAmount && /\btotal\b/i.test(r.join(' '))))) {
          // An opening / brought-forward balance seeds the running-balance check.
          if (!seenTxn && opening === null && /^(opening|starting|previous)? ?balance\b|brought forward|balance forward/i.test(dsc || cell(di))) {
            const ob = parseAmount(bi !== -1 && cell(bi) ? cell(bi) : [am, cr, db].map(cell).find((t) => t) || '');
            if (!Number.isNaN(ob)) opening = ob;
          }
          skipped++; return null;
        }
        if (r.some((c) => String(c || '').trim() !== '')) seenTxn = true;
        let date = cell(di);
        if (date) {
          const p = parseDate(date, order);
          if (p) { const f = formatDate(p, opt.dateFormat); if (f !== date) stats.datesFixed++; date = f; }
          else badDates++;
        }
        const desc = cell(de);
        let amount = null, rawAmountText = '';
        const read = (i, sign) => {
          const t = cell(i);
          if (!t) return;
          const n = parseAmount(t);
          if (Number.isNaN(n)) { badAmounts++; rawAmountText = rawAmountText || t; return; }
          amount = (amount || 0) + sign * Math.abs(n) * (i === am ? Math.sign(n) || 1 : 1);
        };
        if (am !== undefined) read(am, 1);
        if (db !== undefined) read(db, -1);
        if (cr !== undefined) read(cr, 1);
        let out;
        if (fourCol) {
          const credit = amount !== null && amount > 0 ? formatMoney(amount) : '';
          const debit = amount !== null && amount < 0 ? formatMoney(-amount) : '';
          out = [date, desc, credit || (amount === null ? rawAmountText : ''), debit];
        } else {
          out = [date, desc, amount === null ? rawAmountText : formatMoney(amount)];
        }
        const original = [r[di], r[de], r[am], r[db], r[cr]].filter((x) => x !== undefined).map(String);
        if (out.slice(2).some((v) => v && !original.includes(v))) stats.amountsFixed++;
        const full = out.concat(extraIdx.map((i) => cleanText(r[i] == null ? '' : r[i], true)));
        const balText = bi === -1 ? '' : cell(bi);
        const bal = balText ? parseAmount(balText) : null;
        // Two identical coffees on the same day are real: compare whole source rows, balance included.
        rowMeta.set(full, { amt: amount === null ? NaN : amount, bal: bal === null || Number.isNaN(bal) ? null : bal, key: JSON.stringify(r) });
        return full;
      }).filter((r) => r !== null);
      qbOpening = opening;
      if (skipped) stats.notes.push('Skipped ' + plural(skipped, 'balance or total line', 'balance and total lines') + ', because they aren’t transactions.');
      if (badDates) stats.warnings.push(plural(badDates, 'date', 'dates') + ' could not be read and ' + (badDates > 1 ? 'were' : 'was') + ' left as-is. QuickBooks needs one date format for every row.');
      if (badAmounts) stats.warnings.push(plural(badAmounts, 'amount is', 'amounts are') + ' not a number and ' + (badAmounts > 1 ? 'were' : 'was') + ' left as-is.');
      stats.lineEnding = '\r\n';
    } else {
      headers = rawHeaders.map((h, i) => h || 'Column ' + (i + 1));
      outRows = body.map((r) => rawHeaders.map((_, i) => {
        const raw = r[i] == null ? '' : String(r[i]);
        return track(raw, opt.trim ? cleanText(raw, true) : raw);
      }));
      stats.lineEnding = '\r\n';
    }

    // Blank rows and duplicates
    const seen = new Set();
    const finalRows = [];
    for (const row of outRows) {
      if (opt.dropEmpty && row.every((c) => String(c).trim() === '')) { stats.blankRemoved++; continue; }
      if (opt.dedupe) {
        const meta = rowMeta.get(row);
        const key = meta ? meta.key : JSON.stringify(row);
        if (seen.has(key)) { stats.duplicatesRemoved++; continue; }
        seen.add(key);
      }
      finalRows.push(row);
    }

    if (opt.preset === 'shopify') {
      const si = headers.findIndex((h, i) => assignRoles([headerKey(h)], SHOPIFY_ROLES).roleOf[0] === 'SKU');
      if (si !== -1) {
        const counts = {};
        finalRows.forEach((r) => { if (r[si]) counts[r[si]] = (counts[r[si]] || 0) + 1; });
        const dupes = Object.keys(counts).filter((k) => counts[k] > 1);
        if (dupes.length) {
          stats.warnings.push(dupes.length + ' SKU' + (dupes.length > 1 ? 's appear' : ' appears') + ' on more than one row (' +
            dupes.slice(0, 3).join(', ') + (dupes.length > 3 ? ', …' : '') + '). Shopify will treat them as separate items.');
        }
      }
    }

    let balances = null, opening = null;
    if (opt.preset === 'quickbooks' && finalRows.length && rowMeta.has(finalRows[0])) {
      balances = finalRows.map((r) => rowMeta.get(r).bal);
      opening = qbOpening;
      const amounts = finalRows.map((r) => rowMeta.get(r).amt);
      let check = checkBalances(amounts, balances, opening);
      if (check && check.bad.length && opt.repairAmounts) {
        const fixes = repairWithBalances(amounts, balances, opening, check);
        {
          const ai = headers.indexOf('Amount'), ci = headers.indexOf('Credit'), di2 = headers.indexOf('Debit');
          fixes.forEach((f) => {
            const row = finalRows[f.row];
            if (ai !== -1) row[ai] = formatMoney(f.to);
            else { row[ci] = f.to > 0 ? formatMoney(f.to) : ''; row[di2] = f.to < 0 ? formatMoney(-f.to) : ''; }
          });
          stats.repaired = fixes;
          check = checkBalances(amounts, balances, opening) || check;
        }
      }
      stats.balanceCheck = check;
      if (!check) balances = null;
    }

    stats.outputRows = finalRows.length;
    const all = [headers].concat(finalRows);
    return { headers, rows: finalRows, csv: serializeCSV(all, stats.lineEnding), stats, balances, opening };
  }

  return {
    decodeBytes, fixMojibake, detectDelimiter, parseCSV, serializeCSV, cleanText, slugify,
    parseAmount, parseDate, detectDateOrder, formatDate, cleanCsv, checkBalances, repairWithBalances, formatMoney, DEFAULTS
  };
});
