/*
 * Importoro cleaning engine.
 * Pure functions, no DOM: runs in the browser (window.Importoro) and in Node (require) for tests.
 * Nothing here sends data anywhere.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Importoro = root.CleanSheet = factory(); // old name kept until open branches move over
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
    // Excel's "Unicode Text" export is UTF-16, with or without a byte-order mark.
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'UTF-16' };
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'UTF-16' };
    if (bytes.length >= 4) {
      let oddZero = 0, evenZero = 0; const n = Math.min(bytes.length, 2000) & ~1;
      for (let i = 0; i < n; i += 2) { if (bytes[i] === 0) evenZero++; if (bytes[i + 1] === 0) oddZero++; }
      if (oddZero > n / 4 && evenZero === 0) return { text: new TextDecoder('utf-16le').decode(bytes), encoding: 'UTF-16' };
      if (evenZero > n / 4 && oddZero === 0) return { text: new TextDecoder('utf-16be').decode(bytes), encoding: 'UTF-16' };
    }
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
    // Look at the first lines, not just the first one: exports often start with a title line.
    // The delimiter is the one that splits the most lines into the same number of columns.
    const candidates = [',', ';', '\t', '|'];
    const perLine = [];
    let counts = { ',': 0, ';': 0, '\t': 0, '|': 0 }, inQuotes = false, any = false;
    for (let i = 0; i < text.length && i < 50000 && perLine.length < 40; i++) {
      const c = text[i];
      if (c === '"') inQuotes = !inQuotes;
      else if (!inQuotes && (c === '\n' || c === '\r')) {
        if (any) perLine.push(counts);
        counts = { ',': 0, ';': 0, '\t': 0, '|': 0 }; any = false;
        if (c === '\r' && text[i + 1] === '\n') i++;
      } else {
        if (!inQuotes && counts[c] !== undefined) counts[c]++;
        if (c.trim()) any = true;
      }
    }
    if (any) perLine.push(counts);
    let best = ',', bestScore = [-1, -1];
    for (const d of candidates) {
      const tally = {};
      for (const l of perLine) if (l[d] > 0) tally[l[d]] = (tally[l[d]] || 0) + 1;
      let mode = 0, lines = 0;
      for (const [k, v] of Object.entries(tally)) if (v > lines || (v === lines && +k > mode)) { mode = +k; lines = v; }
      const score = [lines, mode];
      if (score[0] > bestScore[0] || (score[0] === bestScore[0] && score[1] > bestScore[1])) { best = d; bestScore = score; }
    }
    // European amounts ("150,00") can outvote the semicolons when rows differ in length. The header decides.
    if (perLine.length && !perLine[0][best]) {
      const fits = candidates.find((d) => perLine[0][d] >= 3 && perLine.every((l) => l[d] >= perLine[0][d]));
      if (fits) return fits;
    }
    return bestScore[0] > 0 ? best : ',';
  }

  function parseCSV(text, delimiter, literalQuotes) {
    const src = text.replace(/^﻿/, '');
    const delim = delimiter || detectDelimiter(src);
    const rows = [];
    let row = [], cur = '', inQuotes = false, openedAt = -1;
    for (let i = 0; i < src.length; i++) {
      const c = src[i], next = src[i + 1];
      if (inQuotes) {
        if (c === '"' && next === '"') { cur += '"'; i++; }
        else if (c === '"') inQuotes = false;
        else cur += c;
      } else if (c === '"' && cur === '' && !(literalQuotes && literalQuotes.has(i))) { inQuotes = true; openedAt = i; }
      else if (c === delim) { row.push(cur); cur = ''; }
      else if (c === '\r' || c === '\n') {
        if (c === '\r' && next === '\n') i++;
        row.push(cur); rows.push(row); row = []; cur = '';
      } else cur += c;
    }
    if (inQuotes) {
      // A quote that never closes would swallow the rest of the file into one cell: read it as a plain character.
      const lit = new Set(literalQuotes || []); lit.add(openedAt);
      if (lit.size <= 50) { const again = parseCSV(text, delim, lit); again.unclosedQuotes = lit.size; return again; }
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
    const t = cleanText(h, true);
    return (t.length > 1 && t.endsWith('#') ? t.slice(0, -1) + ' no' : t).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); // "Style #" is "Style no"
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
    let s = String(raw == null ? '' : raw).replace(/[\u2212\u2012\u2013\u2014]/g, '-').replace(/[\u00a0\u202f\u2009]/g, ' ').trim();
    if (!s) return null;
    let negative = false;
    if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1); }
    s = s.replace(/^([-+(]?)\s*Rs\.?\s*(?=[-\d])/i, '$1'); // Rs. 1,234.56
    if (/\b(DR|DB)\.?$/i.test(s)) { negative = true; s = s.replace(/\s*(DR|DB)\.?$/i, ''); }
    s = s.replace(/\s*CR\.?$/i, '');
    s = s.replace(/^([-+]?)\s*(?:US|CA|AU|NZ|HK|SG?|C|A)(?=\$)/i, '$1').replace(/^([-+]?)\s*[A-Z]{3}\s*/, '$1').replace(/\s*[A-Z]{3}$/, '').replace(/[$£€¥₹\s']/g, '');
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
  // The same months as French, Spanish, Dutch and German banks write them. A Canadian bank can print "02 janv. 2025".
  const OTHER_MONTHS = { janv: 1, janvier: 1, ene: 1, enero: 1, januari: 1, fev: 2, fevr: 2, fevrier: 2, febrero: 2, mars: 3, mrt: 3, maart: 3, marz: 3, maerz: 3, marzo: 3, avr: 4, avril: 4, abr: 4, abril: 4,
    mai: 5, mei: 5, mayo: 5, juin: 6, junio: 6, juil: 7, juillet: 7, julio: 7, aout: 8, ago: 8, agosto: 8, augustus: 8, septembre: 9, septiembre: 9, okt: 10, oktober: 10, octobre: 10, octubre: 10, dez: 12, dezember: 12, dic: 12, diciembre: 12, decembre: 12 };
  function monthNumber(word) {
    const w = word.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return OTHER_MONTHS[w] || MONTHS[w.slice(0, 3)];
  }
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
    s = s.replace(/(\d)\*$/, '$1'); // Amex marks the posting date with a star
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
    if ((m = s.match(/^(\d{1,2})[-\s/.]+([A-Za-zÀ-ÿ]{3,10})\.?[-\s/.,]+(\d{2}|\d{4})$/))) {
      const mon = monthNumber(m[2]);
      return mon ? validDate(fullYear(m[3]), mon, +m[1]) : null;
    }
    if ((m = s.match(/^([A-Za-zÀ-ÿ]{3,10})\.?[-\s/.]+(\d{1,2})(st|nd|rd|th)?,?[-\s/.]+(\d{2}|\d{4})$/i))) {
      const mon = monthNumber(m[1]);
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
    let mdy = 0, dmy = 0, dashed = 0, slashed = 0;
    const pairs = [];
    for (const v of values) {
      const m = String(v).trim().match(/^(?:[A-Za-z]+\.?,?\s+)?(\d{1,2})([-/.])(\d{1,2})[-/.](\d{2}|\d{4})\b/);
      if (!m) continue;
      if (+m[1] > 12) dmy++;
      else if (+m[3] > 12) mdy++;
      if (m[2] === '/') slashed++; else dashed++;
      pairs.push([+m[1], +m[3], fullYear(m[4])]);
    }
    if (dmy > mdy) return 'DMY';
    if (mdy > dmy) return 'MDY';
    // Every date is ambiguous (all days 12 or under). Statements are in date order, so pick the
    // reading that keeps them in order; failing that, dashes and dots mean day-first outside the US.
    if (pairs.length >= 3) {
      const breaks = (dayFirst) => {
        const t = pairs.map(([a, b, y]) => (dayFirst ? y * 400 + b * 32 + a : y * 400 + a * 32 + b));
        let up = 0, down = 0;
        for (let i = 1; i < t.length; i++) { if (t[i] < t[i - 1]) down++; else if (t[i] > t[i - 1]) up++; }
        return Math.min(up, down);
      };
      const bm = breaks(false), bd = breaks(true);
      if (bd < bm) return 'DMY';
      if (bm < bd) return 'MDY';
    }
    // Still a tie: a statement covers weeks, not months, so pick the reading with the shorter date range.
    if (pairs.length >= 2) {
      const span = (dayFirst) => {
        const t = pairs.map(([a, b, y]) => Date.UTC(y, (dayFirst ? b : a) - 1, dayFirst ? a : b));
        let lo = Infinity, hi = -Infinity; for (const x of t) { if (x < lo) lo = x; if (x > hi) hi = x; }
        return hi - lo;
      };
      const sm = span(false), sd = span(true);
      if (sd * 2 < sm) return 'DMY';
      if (sm * 2 < sd) return 'MDY';
    }
    if (pairs.length && dashed > slashed) return 'DMY';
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
    ['Title', ['title', 'product title', 'product name', 'name', 'item name', 'item title', 'product', 'style name', 'bezeichnung', 'artikelbezeichnung', 'artikelname', 'produktname', 'designation', 'nom', 'nom du produit', 'libelle', 'nombre', 'nombre del producto', 'producto', 'omschrijving', 'productnaam']],
    ['URL handle', ['url handle', 'handle', 'product handle', 'slug']],
    ['Description', ['description', 'body html', 'body', 'product description', 'long description', 'item description']],
    ['Vendor', ['vendor', 'brand', 'manufacturer', 'supplier', 'supplier name']],
    ['Type', ['type', 'product type']],
    ['Tags', ['tags', 'keywords']],
    ['SKU', ['sku', 'variant sku', 'item sku', 'product code', 'item code', 'item number', 'item no', 'part number', 'style number', 'model number', 'seller sku', 'product no', 'part no', 'style no', 'model no', 'catalog no', 'catalog number', 'article no', 'article number', 'mpn', 'sku code', 'stock code', 'style code', 'code', 'artikelnummer', 'artikel nr', 'art nr', 'reference', 'ref', 'referencia']],
    ['Barcodes', ['barcodes', 'barcode', 'variant barcode', 'upc', 'ean', 'gtin', 'upc code', 'upc ean', 'ean code', 'ean13', 'barcode number', 'code barre', 'code barres', 'codigo de barras']],
    ['Price', ['price', 'variant price', 'retail price', 'selling price', 'sell price', 'sale price', 'unit price', 'retail', 'price usd', 'price cad', 'price eur', 'price gbp', 'retail usd', 'retail cad', 'retail eur', 'retail gbp', 'vk preis', 'verkaufspreis', 'preis', 'prix de vente', 'prix public', 'prix ttc', 'prix', 'precio de venta', 'pvp', 'precio', 'verkoopprijs', 'prijs']],
    ['Compare-at price', ['compare at price', 'variant compare at price', 'msrp', 'rrp', 'regular price', 'list price', 'original price', 'msrp usd', 'msrp cad', 'msrp eur', 'msrp gbp', 'rrp gbp', 'suggested retail price', 'suggested retail', 'srp', 'uvp']],
    ['Cost per item', ['cost per item', 'cost', 'unit cost', 'wholesale price', 'wholesale cost', 'cost price', 'wholesale', 'wholesale usd', 'wholesale cad', 'wholesale eur', 'wholesale gbp', 'cost usd', 'cost cad', 'cost eur', 'cost gbp', 'whlsl usd', 'whlsl cad', 'whlsl', 'net price', 'net cost', 'your cost', 'your price', 'dealer price', 'dealer cost', 'trade price', 'ek preis', 'einkaufspreis', 'prix ht', 'prix d achat', 'prix achat', 'precio de compra', 'coste', 'inkoopprijs']],
    ['Inventory quantity', ['inventory quantity', 'variant inventory qty', 'inventory qty', 'qty', 'quantity', 'stock', 'stock qty', 'inventory', 'on hand', 'qty on hand', 'available', 'qty avail', 'qty available', 'available qty', 'quantity available', 'available quantity', 'stock quantity', 'stock level', 'inventory on hand', 'current quantity', 'bestand', 'lagerbestand', 'quantite', 'cantidad', 'voorraad']],
    ['Weight value (grams)', ['weight value grams', 'variant grams', 'grams', 'weight grams', 'weight g', 'weight', 'item weight', 'product weight', 'weight kg', 'weight kgs', 'weight lb', 'weight lbs', 'weight oz', 'gewicht', 'gewicht kg', 'poids', 'poids kg', 'peso', 'peso kg']],
    ['Product image URL', ['product image url', 'image src', 'image url', 'image', 'image link', 'photo url']],
    ['Status', ['status']]
  ];

  // Headers that only exist in Shopify's older export format. If we see these the file is already
  // a Shopify file, so we keep its headers as-is rather than mixing old and new names.
  const SHOPIFY_LEGACY = ['handle', 'body html', 'variant sku', 'variant price', 'variant inventory qty', 'option1 name', 'option1 value', 'image src', 'variant grams', 'variant compare at price'];

  const GRAMS = { g: 1, gr: 1, gram: 1, grams: 1, kg: 1000, kgs: 1000, kilogram: 1000, kilograms: 1000, lb: 453.59237, lbs: 453.59237, pound: 453.59237, pounds: 453.59237, oz: 28.349523, ounce: 28.349523, ounces: 28.349523 };
  const NO_PRICE = /^(n\/?a|none|tbd|tba|tbc|poa|-+|—|\?|call( for (price|pricing|quote))?|price on (request|application)|on request|contact us|ask|auf anfrage|sur demande)\.?$/i;
  // "$9.99 ea", "US $12.99", "4.50/each": the price without the words around it.
  const barePrice = (v) => v.replace(/\s*(\/|per\b)?\s*(ea|each|unit|pc|pcs|piece|item|pair|set|case|box|dozen)\.?$/i, '').replace(/^(US|CA|AU|NZ)\s+(?=\$)/i, '');
  const PER_PACK = /(\/|\bper\b)?\s*\b(case|box|dozen)\.?$/i;

  const QB_ROLES = [
    ['Date', ['date', 'transaction date', 'posting date', 'posted date', 'post date', 'posted', 'posting', 'trans date', 'txn date', 'value date', 'booking date', 'effective date',
      'created utc', 'created', 'created date', 'date completed', 'completed date', 'date time', 'datetime', 'transaction date time', 'txn posted date', 'tran date',
      'datum', 'transactiedatum', 'boekdatum', 'buchungstag', 'buchungsdatum', 'valuta', 'valutadatum', 'wertstellung',
      'date operation', 'date de l operation', 'fecha', 'fecha operacion', 'data', 'data operazione']],
    ['Description', ['description', 'full description', 'transaction description', 'original description', 'narration', 'transaction remarks', 'remarks', 'payee', 'merchant', 'name', 'details', 'transaction details', 'narrative', 'memo', 'particulars',
      'omschrijving', 'naam omschrijving', 'mededelingen', 'verwendungszweck', 'umsatztext', 'buchungstext', 'beschreibung', 'empfanger', 'auftraggeber empfanger',
      'libelle', 'libelle operation', 'concepto', 'descripcion', 'causale', 'descrizione',
      'reference', 'description 1', 'payee name', 'partner name', 'counterparty', 'counterparty name', 'merchant name', 'vendor', 'vendor name', 'supplier', 'supplier name', 'store', 'shop', 'customer', 'customer name', 'company', 'item', 'title', 'note', 'notes', 'name of sender receiver', 'purpose', 'category', 'text']],
    ['Amount', ['amount', 'transaction amount', 'amt', 'net amount', 'net total', 'total collected', 'amount total', 'total', 'value', 'net sales', 'amount usd', 'amount cad', 'amount eur', 'amount gbp',
      'cad', 'usd', 'eur', 'gbp', 'aud',
      'bedrag', 'bedrag eur', 'betrag', 'betrag eur', 'umsatz', 'montant', 'montant eur', 'importe', 'importo']],
    ['Debit', ['debit', 'debits', 'debit amount', 'withdrawal', 'withdrawals', 'withdrawal amount', 'money out', 'paid out', 'payments', 'charges', 'retrait', 'retraits', 'cheques et debits', 'soll', 'debet', 'af', 'cargo', 'uscite']],
    ['Credit', ['credit', 'credits', 'credit amount', 'deposit', 'deposits', 'deposit amount', 'money in', 'paid in', 'receipts', 'depot', 'depots', 'depots et credits', 'haben', 'bij', 'abono', 'entrate']]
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
    ['Description', /\b(description|details|narrative|particulars|transaction|payee|merchant|memo|vendor|supplier)\b/]
  ];
  function assignQbRoles(keys) {
    const res = assignRoles(keys, QB_ROLES);
    const { roleOf, indexOf } = res;
    for (const [role, re] of QB_KEYWORDS) {
      if (indexOf[role] !== undefined) continue;
      if ((role === 'Debit' || role === 'Credit') && indexOf.Amount !== undefined) continue;
      if (role === 'Amount' && (indexOf.Debit !== undefined || indexOf.Credit !== undefined)) continue;
      const idx = keys.findIndex((k, i) => roleOf[i] === null && re.test(k) && !/\bbalance\b/.test(k) &&
        !(role !== 'Date' && /\b(id|number|no|date|time|type|status)$/.test(k))); // "Transaction ID" describes nothing
      if (idx !== -1) { roleOf[idx] = role; indexOf[role] = idx; }
    }
    return res;
  }
  const NON_TXN = /^(opening|closing|starting|ending|beginning|previous|new)? ?balance\b|\bbalance (brought|carried) forward\b|\bbalance forward\b|^(sub)?totals?\b|^total (purchases|payments|credits|debits|deposits|withdrawals|fees|interest)/i;

  // On a dated row with an amount, only a line that says nothing else is a balance or total line:
  // "Total Wine & More", "Balance Gym" and "New Balance #0123" are shops.
  const LINE_WORDS = 'for|on|as|of|at|the|this|period|statement|month|year|to|from|date|account|brought|carried|forward|and|other|purchases|payments|credits|debits|deposits|withdrawals|fees|interest|charges|charged|additions|subtractions|checks|transactions|cash|advances|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
  const ONLY_BALANCE = new RegExp('^(?:(?:opening|closing|starting|ending|beginning|previous|new|final) )?(?:balance|(?:sub)?totals?)\\b(?:[\\s\\d/.,:$()-]|\\b(?:' + LINE_WORDS + ')\\b)*$', 'i');
  const LAST_BALANCE = /^(your )?(previous|last)( (statement|month)('s|’s)?)? balance$/i;
  const isBalanceLine = (text) => LAST_BALANCE.test(text) || ONLY_BALANCE.test(text) && !/^new balance\s+\d{2,}$/i.test(text);

  // Files with one unsigned amount and a column saying Debit or Credit: which column says it.
  const MONEY_OUT = /^(debits?|dr|db|d|dbit|withdrawals?|money out|paid out|out|af|debet|soll|s)\.?$/i;
  const MONEY_IN = /^(credits?|cr|c|crdt|deposits?|money in|paid in|in|bij|haben|h)\.?$/i;
  function directionColumn(keys, body) {
    return keys.findIndex((k, i) => {
      if (!/\b(type|dr|cr|debit|credit|indicator|direction|sign|d c|af bij|soll haben|s h)\b/.test(k)) return false;
      const vals = body.map((r) => cleanText(r[i] == null ? '' : r[i], true)).filter(Boolean);
      return vals.length > 0 && vals.every((v) => MONEY_OUT.test(v) || MONEY_IN.test(v)) && vals.some((v) => MONEY_OUT.test(v));
    });
  }

  const FEE = /^fees?( taxes)?$/; // Etsy: "Fees & Taxes"

  // Rows with these statuses never moved any money.
  const NEVER_HAPPENED = /^(failed|reverted|declined|denied|error|cancell?ed|void(ed)?|expired|rejected)$/i;
  const NOT_SETTLED = /^(pending|processing|in progress|authori[sz]ed)$/i;

  // Card companies (Amex, Discover, most printed card statements) list purchases as positive numbers
  // and your payments as negative ones: the opposite of a bank account. Bookkeeping software would
  // read every purchase as income. Two signs give a card away: "PAYMENT - THANK YOU" lines, or the
  // columns only those card exports have.
  const CARD_PAYMENT = /\bpayment\b.{0,24}\bthank you\b|\bthank you\b.{0,24}\bpayment\b|^autopay payment\b|^payment received\b|^directpay\b/i;
  function cardSigns(keys, items, printedCard) {
    const real = items.filter((x) => typeof x.amount === 'number' && !Number.isNaN(x.amount) && x.amount !== 0);
    const pays = real.filter((x) => CARD_PAYMENT.test(x.text)), rest = real.filter((x) => !CARD_PAYMENT.test(x.text));
    if (!rest.length) return false;
    const mostlyUp = rest.filter((x) => x.amount > 0).length > rest.length / 2;
    if (printedCard) return mostlyUp;
    if (pays.length) return mostlyUp && pays.every((x) => x.amount < 0);
    const has = (...ks) => ks.every((k) => keys.includes(k));
    // Apple Card says what each line is: purchases go up, payments go down.
    const buys = real.filter((x) => /^purchase$/i.test(x.type || ''));
    if (buys.length && buys.every((x) => x.amount > 0) && (real.some((x) => x.amount < 0) || has('clearing date'))) return true;
    return mostlyUp && (has('card member') || (has('trans date', 'post date', 'category', 'amount') && !has('type')));
  }

  // A header-less bank export: find the date column, money columns and the description from the values.
  function inferBankHeader(rows) {
    const first = rows[0].map(headerKey), isDate = (c) => !!parseDate(cleanText(c, true), 'MDY');
    // Words with no date or number among them are a header, even one worded in a way we don't know.
    if (rows[0].filter((c) => /[A-Za-z]/.test(c)).length >= 3 && !rows[0].some((c) => /\d/.test(c))) return null;
    // A data row can hold a header word too: the currency "EUR".
    if (!rows[0].some(isDate) && QB_ROLES.some(([, syns]) => syns.some((x) => first.includes(x)))) return null;
    const sample = rows.slice(0, 30).filter((r) => r.some((c) => String(c).trim() !== ''));
    const width = Math.max(...sample.map((r) => r.length));
    if (width < 2 || sample.length < 1) return null;
    const stat = [];
    for (let c = 0; c < width; c++) {
      const vals = sample.map((r) => cleanText(r[c] == null ? '' : r[c], true));
      const filled = vals.filter((v) => v !== '');
      const dates = filled.filter((v) => parseDate(v, 'MDY')).length;
      const money = filled.filter((v) => /\d[.,]\d{2}\b/.test(v) && !Number.isNaN(parseAmount(v))).length;
      const textLen = filled.reduce((t, v) => t + (/[A-Za-z]/.test(v) ? v.length : 0), 0) / Math.max(1, filled.length);
      stat.push({ c, fill: filled.length / sample.length, date: filled.length ? dates / filled.length : 0, money: filled.length ? money / filled.length : 0, textLen });
    }
    const dateCol = stat.filter((x) => x.date >= 0.8 && x.fill >= 0.8).sort((a, b) => b.date - a.date)[0];
    if (!dateCol) return null;
    const moneyCols = stat.filter((x) => x.c !== dateCol.c && x.money >= 0.8 && x.fill > 0);
    const descCol = stat.filter((x) => x.c !== dateCol.c && !moneyCols.includes(x) && x.textLen >= 3).sort((a, b) => b.textLen - a.textLen)[0];
    if (!moneyCols.length || !descCol) return null;
    const header = stat.map((x) => 'Column ' + (x.c + 1));
    header[dateCol.c] = 'Date'; header[descCol.c] = 'Description';
    const full = moneyCols.filter((x) => x.fill >= 0.9), sparse = moneyCols.filter((x) => x.fill < 0.9);
    const parts = [];
    if (sparse.length >= 2) {
      header[sparse[0].c] = 'Debit'; header[sparse[1].c] = 'Credit'; parts.push('money out, money in');
      if (full.length) { header[full[full.length - 1].c] = 'Balance'; parts.push('balance'); }
    } else if (full.length >= 2) {
      header[full[0].c] = 'Amount'; header[full[full.length - 1].c] = 'Balance'; parts.push('amount, balance');
    } else {
      header[(full[0] || sparse[0]).c] = 'Amount'; parts.push('amount');
    }
    return { header, summary: 'date, description, ' + parts.join(', ') };
  }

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

  // A faxed page can lose most of its minus signs, and then no way of adding up fits. The balances still
  // step by exactly the printed amounts, so when nearly all of them do, the steps say which way each one went.
  function lostSigns(amounts, balances, opening) {
    const n = amounts.length;
    for (const reverse of [false, true]) {
      const order = [...Array(n).keys()]; if (reverse) order.reverse();
      let prev = reverse || opening == null ? null : opening, same = 0, seen = 0;
      const ok = [], bad = [];
      for (const i of order) {
        const b = balances[i];
        if (b === null || Number.isNaN(b)) { prev = null; continue; }
        if (prev !== null) {
          seen++;
          if (Math.abs(Math.abs(b - prev) - Math.abs(amounts[i])) < 0.005) same++;
          (Math.abs(prev + amounts[i] - b) < 0.005 ? ok : bad).push(i);
        }
        prev = b;
      }
      if (seen >= 5 && same >= seen * 0.7) return { checked: seen, ok: ok.length, bad: bad.sort((a, b) => a - b), unchecked: n - seen, reverse, sign: 1 };
    }
    return null;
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
      if (Math.abs(Math.abs(a) / 100 - Math.abs(b)) < 0.001) return true;  // decimal point lost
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

  /* Shopify rows with no product name that aren't a size or colour of the product above them.
     A row belongs to a product when it shares the product's handle, or when it follows it and both say which option they are. */
  function unnamedRows(headers, rows) {
    const keys = headers.map(headerKey), at = assignRoles(keys, SHOPIFY_ROLES).indexOf, ti = at.Title, hi = at['URL handle'];
    if (ti === undefined) return rows.map(() => false);
    const text = (r, i) => (i === undefined ? '' : String(r[i] == null ? '' : r[i]).trim());
    const opts = keys.map((k, i) => (/^option ?\d value$/.test(k) ? i : -1)).filter((i) => i !== -1);
    const named = new Set(rows.filter((r) => text(r, ti)).map((r) => text(r, hi)));
    let above = false; // the row above is a product with options
    return rows.map((r) => {
      const h = text(r, hi), option = opts.some((i) => text(r, i));
      const missing = !text(r, ti) && (h ? !named.has(h) : !(above && option));
      above = option && !missing;
      return missing;
    });
  }

  /* ---------- Shopify extras ----------
     The fields Shopify fills in badly or not at all: a URL handle for every product, a search-engine
     title and description, tidy tags, and image links Shopify can actually download. */
  function shopifyExtras(headers, rows, stats) {
    if (!rows.length) return;
    const keys = headers.map(headerKey);
    // Only the old template's own names (Handle, Body (HTML), Variant …, Image Src) mean the old spelling.
    const legacy = keys.some((k) => SHOPIFY_LEGACY.includes(k) && !/^option/.test(k));
    const col = (names) => keys.findIndex((k) => names.includes(k));
    const ti = col(['title', 'product title', 'product name', 'name']);
    if (ti === -1) return;
    const strip = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim();
    const cut = (s, n) => { if (s.length <= n) return s; const t = s.slice(0, n - 1); const sp = t.lastIndexOf(' '); return (sp > n * 0.6 ? t.slice(0, sp) : t).replace(/[\s,.;:–-]+$/, '') + '…'; };
    const add = (name) => { headers.push(name); rows.forEach((r) => r.push('')); return headers.length - 1; };

    // 1. URL handles: fill the blanks. A size or colour with no title belongs to the product above it.
    let hi = col(['url handle', 'handle', 'product handle', 'slug']);
    let filled = 0;
    if (hi !== -1) {
      const used = new Set(rows.map((r) => r[hi]).filter(Boolean));
      const unnamed = unnamedRows(headers, rows);
      let last = '', lastTitle = '';
      rows.forEach((r, i) => {
        const t = String(r[ti] || '').trim();
        if (unnamed[i]) { last = lastTitle = ''; return; }
        if (r[hi]) { last = r[hi]; lastTitle = t; return; }
        if (!t || t === lastTitle) { if (last) { r[hi] = last; filled++; } return; }
        let h = slugify(t) || 'product', n = 2;
        while (used.has(h)) h = slugify(t) + '-' + n++;
        used.add(h); r[hi] = h; last = h; lastTitle = t; filled++;
      });
      if (filled) stats.notes.push('Filled in ' + plural(filled, 'missing URL handle', 'missing URL handles') + ' from the product titles, so each product gets its own web address.');
    }
    // The first row of each product carries the product-level fields; variant rows leave them blank.
    const firstOfProduct = rows.map((r, i) => {
      if (hi !== -1) return i === 0 || !r[hi] || r[hi] !== rows[i - 1][hi];
      return !!String(r[ti] || '').trim();
    });

    // 2. Search-engine title (up to 70 characters) and description (up to 320) where there are none.
    const di = col(['description', 'body html', 'body', 'product description']);
    let st = col(['seo title']), sd = col(['seo description']);
    let seoT = 0, seoD = 0;
    if (st === -1) st = add(legacy ? 'SEO Title' : 'SEO title');
    if (sd === -1 && di !== -1) sd = add(legacy ? 'SEO Description' : 'SEO description');
    rows.forEach((r, i) => {
      if (!firstOfProduct[i]) return;
      const t = strip(r[ti]);
      if (!r[st] && t) { r[st] = cut(t, 70); seoT++; }
      if (sd !== -1 && !r[sd] && di !== -1) { const d = strip(r[di]); if (d) { r[sd] = cut(d, 320); seoD++; } }
    });
    if (!seoT && headers[st] && rows.every((r) => !r[st])) { headers.splice(st, 1); rows.forEach((r) => r.splice(st, 1)); if (sd > st) sd--; }
    if (sd !== -1 && !seoD && rows.every((r) => !r[sd])) { headers.splice(sd, 1); rows.forEach((r) => r.splice(sd, 1)); }
    if (seoT || seoD) stats.notes.push('Added search-engine ' + (seoT && seoD ? 'titles and descriptions' : seoT ? 'titles' : 'descriptions') + ' for ' + plural(Math.max(seoT, seoD), 'product', 'products') + ', from the title' + (seoD ? ' and description' : '') + ', within Google’s length limits.');

    // 3. Tags: one comma-separated list, no repeats; where there are none, the vendor and product type.
    const k2 = headers.map(headerKey);
    let tg = k2.findIndex((k) => k === 'tags' || k === 'keywords');
    const vi = k2.findIndex((k) => ['vendor', 'brand', 'manufacturer'].includes(k));
    const pi = k2.findIndex((k) => ['type', 'product type'].includes(k));
    let tidied = 0, made = 0;
    if (tg === -1 && (vi !== -1 || pi !== -1)) tg = add('Tags');
    if (tg !== -1) rows.forEach((r, i) => {
      if (!firstOfProduct[i]) return;
      const before = String(r[tg] || '');
      let list = before.split(/[,;|]/).map((s) => s.trim()).filter(Boolean);
      if (!list.length) { list = [vi !== -1 ? r[vi] : '', pi !== -1 ? r[pi] : ''].map((s) => strip(s)).filter(Boolean); if (list.length) made++; }
      const seen = new Set(); list = list.filter((s) => { const k = s.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
      const after = list.join(', ');
      if (before && after !== before) tidied++;
      r[tg] = after;
    });
    if (tg !== -1 && rows.every((r) => !r[tg])) { headers.splice(tg, 1); rows.forEach((r) => r.splice(tg, 1)); }
    if (made) stats.notes.push('Tagged ' + plural(made, 'product', 'products') + ' with ' + (vi !== -1 && pi !== -1 ? 'its vendor and product type' : vi !== -1 ? 'its vendor' : 'its product type') + ', so they’re easy to filter and group into collections.');
    if (tidied) stats.notes.push('Tidied the tags on ' + plural(tidied, 'product', 'products') + ': one comma-separated list, with repeats removed.');

    // 4. Image links: Shopify downloads each one, so it has to be a public web address of an image.
    const k3 = headers.map(headerKey);
    const ii = k3.findIndex((k) => ['product image url', 'image src', 'image url', 'image', 'image link', 'photo url'].includes(k));
    if (ii !== -1) {
      let fixed = 0; const bad = [];
      rows.forEach((r, i) => {
        let u = String(r[ii] || '').trim();
        if (!u) return;
        const orig = u;
        if (/^www\./i.test(u)) u = 'https://' + u;
        if (/^https?:\/\//i.test(u)) {
          u = u.replace(/ /g, '%20');
          // Share pages, not images: Dropbox and Google Drive links can be turned into direct ones.
          if (/^https?:\/\/(www\.)?dropbox\.com\//i.test(u)) u = u.replace(/([?&])dl=0\b/, '$1raw=1').replace(/^([^?]*)$/, '$1?raw=1');
          const gd = /^https?:\/\/drive\.google\.com\/file\/d\/([\w-]+)/i.exec(u);
          if (gd) u = 'https://drive.google.com/uc?export=view&id=' + gd[1];
        }
        if (u !== orig) { r[ii] = u; fixed++; }
        if (!/^https?:\/\/[^\s/]+\.[^\s/]+\/\S+$/i.test(u)) bad.push(i + 1); // the number the preview shows
      });
      if (fixed) stats.notes.push('Repaired ' + plural(fixed, 'image link', 'image links') + ' (missing https://, spaces, or Dropbox and Google Drive share links) so Shopify can download them.');
      if (bad.length) stats.warnings.push(plural(bad.length, 'image link isn’t', 'image links aren’t') + ' a web address Shopify can download (row' + (bad.length > 1 ? 's ' : ' ') + bad.slice(0, 5).join(', ') + (bad.length > 5 ? ', …' : '') + ').');
    }
  }

  function defuse(v) {
    return typeof v === 'string' && /^[=+@\t\r]|^-[^\d.$€£(\s]/.test(v) && Number.isNaN(parseAmount(v)) ? "'" + v : v;
  }

  /* ---------- Main ---------- */

  const DEFAULTS = {
    preset: 'general',      // 'general' | 'shopify' | 'quickbooks'
    trim: true,             // remove invisible characters, odd spaces, repair broken characters
    dedupe: true,           // remove exact duplicate rows
    removedBefore: 0,       // duplicates already taken out while several files were being combined
    dropEmpty: true,        // remove rows with no values
    dateFormat: 'MDY',      // QuickBooks output date format: 'MDY' | 'DMY'
    qbLayout: '3',          // '3' = Date, Description, Amount; '4' = Date, Description, Credit, Debit; 'xero' = Date, Payee, Amount
    qbOnly: true,           // QuickBooks: keep only the columns QuickBooks reads
    categories: false,      // QuickBooks: add a suggested Category column (Starbucks → Meals)
    corrections: null,      // QuickBooks/Xero: names and categories the person has corrected before (see memory.js)
    accountCodes: null,     // Xero precoded: { category: account code }, merged over the defaults
    splitFees: false,       // QuickBooks/Xero: list the full sale and the payment fee as two lines (PayPal, Stripe, Shopify, Square files)
    card: false,            // the file is a printed credit card statement (docs.js can tell from its wording)
    swapSigns: false,       // QuickBooks/Xero: turn money in into money out and the other way round
    taxRate: '',            // Xero precoded: tax rate name for every coded line (optional)
    extras: false           // Shopify: fill in missing handles, SEO titles and descriptions, tidy tags, check image links
  };


  /* ---------- Shopify variants ----------
     Supplier sheets list each size or colour on its own row, with a "Size" or "Colour" column.
     Shopify only groups rows into one product when they share a URL handle and use Option columns,
     otherwise every size becomes a separate product. */
  const OPTION_KEYS = ['size', 'colour', 'color', 'material', 'style', 'flavor', 'flavour', 'scent', 'pattern', 'finish', 'length', 'width', 'capacity', 'pack size'];
  function shopifyVariants(headers, rows, stats) {
    const keys = headers.map(headerKey);
    if (keys.some((k) => SHOPIFY_LEGACY.includes(k) || /^option\s?\d\s?(name|value)$/.test(k))) return;
    const ti = headers.indexOf('Title');
    if (ti === -1 || !rows.length) return;
    // "T100" under Style is the style number, not something a shopper picks. It is the same on every size.
    const si = keys.indexOf('style');
    if (si !== -1) {
      const styles = {}, filled = rows.filter((r) => r[si] !== '');
      const steady = rows.every((r) => { const t = String(r[ti]).toLowerCase(); if (!(t in styles)) styles[t] = r[si]; return styles[t] === r[si]; });
      if (steady && filled.length && filled.every((r) => /^\S*\d\S*$/.test(r[si]))) {
        const name = headers.includes('SKU') ? 'Style number' : 'SKU';
        stats.headerChanges.push({ from: headers[si], to: name });
        headers[si] = name; keys[si] = headerKey(name);
      }
    }
    // 1. Size / Colour columns become Shopify options.
    const optIdx = keys.map((k, i) => (OPTION_KEYS.includes(k) ? i : -1)).filter((i) => i !== -1).slice(0, 3);
    const labels = [];
    optIdx.forEach((idx, n) => {
      const label = headers[idx].trim().replace(/^./, (c) => c.toUpperCase());
      labels.push(label);
      stats.headerChanges.push({ from: headers[idx], to: 'Option' + (n + 1) + ' value' });
      headers[idx] = 'Option' + (n + 1) + ' value';
      headers.push('Option' + (n + 1) + ' name');
      rows.forEach((r) => r.push(r[idx] ? label : ''));
    });
    if (labels.length) stats.notes.push('Turned the ' + labels.join(' and ') + ' column' + (labels.length > 1 ? 's' : '') + ' into Shopify options, so each one becomes a variant of the product.');
    // 2. Rows with the same product name share a URL handle, so Shopify groups them into one product.
    const counts = {};
    rows.forEach((r) => { const t = String(r[ti] || '').trim().toLowerCase(); if (t) counts[t] = (counts[t] || 0) + 1; });
    const repeated = Object.keys(counts).filter((t) => counts[t] > 1);
    if (!repeated.length && !optIdx.length) return;
    let hi = headers.indexOf('URL handle');
    // Nothing says how two rows called "Mug" differ, and Shopify refuses two variants without options.
    if (hi === -1 && !optIdx.length && !headers.some((h) => /^Option\s?\d (name|value)$/i.test(h))) {
      const used = new Set(rows.map((r) => slugify(String(r[ti] || '').trim()))), count = {};
      headers.push('URL handle');
      rows.forEach((r) => {
        const base = slugify(String(r[ti] || '').trim());
        count[base] = (count[base] || 0) + 1;
        let handle = base;
        if (base && count[base] > 1) { let n = count[base]; while (used.has(base + '-' + n)) n++; handle = base + '-' + n; used.add(handle); }
        r.push(handle);
      });
      stats.warnings.push(plural(repeated.length, 'product name is', 'product names are') + ' used on more than one row, like “' + rows.find((r) => counts[String(r[ti] || '').trim().toLowerCase()] > 1)[ti] + '”. They will be separate products in Shopify. If they are sizes or colours of one product, add a Size or Colour column.');
      return;
    }
    if (hi === -1) {
      headers.push('URL handle'); hi = headers.length - 1;
      const unnamed = unnamedRows(headers, rows);
      let last = '';
      rows.forEach((r, i) => { const t = String(r[ti] || '').trim(); last = t ? slugify(t) : unnamed[i] ? '' : last; r.push(last); });
      const grouped = repeated.length;
      if (grouped) stats.notes.push('Grouped rows with the same product name into ' + plural(grouped, 'product', 'products') + ' with variants, by giving them a shared URL handle.');
    }
    // 3. Two rows of one product with the same options can't both be imported.
    const optCols = headers.map((h, i) => (/^Option\d value$/.test(h) ? i : -1)).filter((i) => i !== -1);
    if (optCols.length) {
      const seen = new Map(), names = new Map(); let clash = 0; const examples = [];
      rows.forEach((r) => {
        if (!r[hi]) return; // no name: pointed out on its own
        if (r[ti] && !names.has(r[hi])) names.set(r[hi], r[ti]);
        const k = r[hi] + '|' + optCols.map((i) => String(r[i] || '').toLowerCase()).join('|');
        if (seen.has(k)) { clash++; if (examples.length < 2) examples.push('“' + (r[ti] || names.get(r[hi]) || r[hi]) + '” ' + (optCols.map((i) => r[i]).filter(Boolean).join(' / ') || 'with no size or colour')); } else seen.set(k, true);
      });
      if (clash) stats.warnings.push(plural(clash, 'row repeats', 'rows repeat') + ' the same options as another row of the same product (' + examples.join(', ') + '). Shopify rejects duplicate variants.');
    }
  }


  /* "Anything else" files: a bank can print its name above the column names. Those lines have far fewer cells
     than the table, and the real column names are words sitting above dates, numbers or email addresses. */
  function skipTitleLines(parsed, stats) {
    const count = (r) => r.filter((c) => cleanText(c, true) !== '').length;
    const sizes = {};
    parsed.slice(0, 60).forEach((r) => { const n = count(r); if (n) sizes[n] = (sizes[n] || 0) + 1; });
    const usual = Object.keys(sizes).map(Number).sort((a, b) => sizes[b] - sizes[a] || b - a)[0];
    if (!(usual >= 3) || count(parsed[0]) > usual / 2) return;
    const value = (c) => { const v = cleanText(c == null ? '' : c, true); return v !== '' && (/@/.test(v) || /^[+()\d\s.-]{6,}$/.test(v) || !!parseDate(v, 'MDY') || typeof parseAmount(v) === 'number' && !Number.isNaN(parseAmount(v))); };
    const at = parsed.slice(0, 25).findIndex((r) => count(r) >= usual - 1 && count(r) > usual / 2);
    const head = at > 0 ? parsed[at] : [], under = at > 0 ? parsed.slice(at + 1, at + 31) : [];
    const first = cleanText(parsed[0].find((c) => cleanText(c, true) !== ''), true).slice(0, 60);
    if (head.length && !head.some(value) && head.some((c, i) => cleanText(c, true) !== '' && under.some((r) => value(r[i])))) {
      const n = parsed.slice(0, at).filter(count).length;
      parsed.splice(0, at);
      stats.notes.push('Skipped ' + plural(n, 'title line', 'title lines') + ' above the column names, starting with “' + first + '”.');
    } else stats.warnings.push('The first line, “' + first + '”, was used as the column names, but the rows under it have more columns. Check the headings in the preview.');
  }

  function cleanCsv(text, userOptions) {
    const opt = Object.assign({}, DEFAULTS, userOptions || {});
    const { rows: parsed, delimiter, unclosedQuotes } = parseCSV(text);
    const stats = {
      delimiter, inputRows: 0, outputRows: 0, duplicatesRemoved: 0, blankRemoved: 0,
      cellsFixed: 0, datesFixed: 0, amountsFixed: 0, headerChanges: [], warnings: [], notes: []
    };
    if (unclosedQuotes) stats.warnings.push(plural(unclosedQuotes, 'quote mark was', 'quote marks were') + ' never closed, so ' + (unclosedQuotes > 1 ? 'they were' : 'it was') + ' kept as text. Check the rows with a " in them.');
    // Skip blank lines before the header (some bank exports start with them).
    while (parsed.length && parsed[0].every((c) => cleanText(c, true) === '')) parsed.shift();
    // Some banks put a summary block above the real header row. Find the row that looks most like a header.
    const rowMeta = new WeakMap();
    let qbOpening = null, qbClosing = null;
    if (opt.preset !== 'quickbooks' && opt.preset !== 'shopify') skipTitleLines(parsed, stats);
    const roleTable = opt.preset === 'quickbooks' ? QB_ROLES : opt.preset === 'shopify' ? SHOPIFY_ROLES : null;
    if (roleTable && parsed.length > 1) {
      const score = (r) => {
        const ks = r.map(headerKey);
        return roleTable.filter(([, syns]) => syns.some((s) => ks.includes(s))).length;
      };
      let best = 0, bestScore = score(parsed[0]);
      const look = (from, to) => {
        for (let i = from; i < Math.min(parsed.length, to); i++) {
          const sc = score(parsed[i]);
          if (sc > bestScore && sc >= 2) { best = i; bestScore = sc; }
        }
      };
      look(1, 25);
      // A card statement can open with two pages of summaries and small print before its transactions.
      if (bestScore < 2) look(25, 250);
      if (best > 0) {
        parsed.splice(0, best);
        stats.notes.push('Skipped ' + best + ' summary line' + (best > 1 ? 's' : '') + ' above the real header row.');
      }
    }
    // Some banks (Wells Fargo, TD, Scotiabank) export without a header row. Work the columns out from the data.
    if (opt.preset === 'quickbooks' && parsed.length) {
      const inferred = inferBankHeader(parsed);
      if (inferred) {
        parsed.unshift(inferred.header);
        stats.notes.push('This file has no header row, so the columns were worked out from the data (' + inferred.summary + '). Check the preview.');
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
    let body = parsed.slice(1);
    stats.inputRows = body.length;
    // Files joined together, or printed page by page, repeat the header row further down.
    if (keys.filter(Boolean).length > 1) {
      const line = keys.join('|'), before = body.length;
      body = body.filter((r) => r.slice(0, keys.length).map(headerKey).join('|') !== line);
      if (body.length < before) stats.notes.push('Removed ' + plural(before - body.length, 'repeated header row', 'repeated header rows') + ' from the middle of the file.');
    }

    if (opt.preset === 'quickbooks') {
      // Statements with several sections print a new heading for each, not always worded the same:
      // "Date | Ref Number | Amount", then "Date | Description of Transaction | Amount".
      const looksLike = (role, k) => QB_ROLES.find((x) => x[0] === role)[1].includes(k);
      const first = assignQbRoles(keys).indexOf;
      body = body.filter((r) => {
        const ks = keys.map((_, i) => headerKey(r[i] == null ? '' : r[i]));
        if (first.Date === undefined || !looksLike('Date', ks[first.Date]) || r.some((c) => /\d/.test(String(c))) || !['Amount', 'Debit', 'Credit'].some((x) => first[x] !== undefined && looksLike(x, ks[first[x]]))) return true;
        if (first.Description === undefined) {
          const i = assignQbRoles(ks).indexOf.Description;
          if (i !== undefined && !Object.values(first).includes(i)) { keys[i] = ks[i]; rawHeaders[i] = cleanText(r[i], true); first.Description = i; }
        }
        return false;
      });
      // Etsy and others write "--" where there is nothing.
      body.forEach((r) => r.forEach((c, i) => { if (/^\s*[-\u2013\u2014]+\s*$/.test(c)) r[i] = ''; }));
      // PayPal repeats a cart's items and holds as "Memo" lines. The money is on the main line.
      const im = keys.indexOf('balance impact');
      if (im !== -1) {
        const before = body.length;
        body = body.filter((r) => !/^memo$/i.test(cleanText(r[im] == null ? '' : r[im], true)));
        if (body.length < before) stats.notes.push('Left out ' + plural(before - body.length, 'PayPal memo line', 'PayPal memo lines') + ', like the items in a cart, because ' + (before - body.length > 1 ? 'they don’t' : 'it doesn’t') + ' move any money.');
      }
      const si = keys.findIndex((k) => /^(transaction )?(status|state)$/.test(k));
      if (si !== -1) {
        const status = (r) => cleanText(r[si] == null ? '' : r[si], true), before = body.length;
        body = body.filter((r) => !NEVER_HAPPENED.test(status(r)));
        const gone = before - body.length, waiting = body.filter((r) => NOT_SETTLED.test(status(r))).length;
        if (gone) stats.notes.push('Left out ' + plural(gone, 'transaction', 'transactions') + ' marked failed, declined or cancelled, because no money moved.');
        if (waiting) stats.warnings.push(plural(waiting, 'transaction is', 'transactions are') + ' still pending. ' + (waiting > 1 ? 'They' : 'It') + ' can change, and will be in your next download again, so check for doubles.');
      }
    }

    // "Smith, John" without quotes splits in two and pushes the amount along. Put it back when there is
    // exactly one text column where doing so makes the row's dates and amounts readable again.
    const isBank = opt.preset === 'quickbooks', roles = isBank ? assignQbRoles(keys) : opt.preset === 'shopify' ? assignRoles(keys, SHOPIFY_ROLES) : null;
    const at = (name) => (roles ? roles.indexOf[name] : undefined);
    const textCols = (isBank ? ['Description'] : ['Title', 'Description']).map(at).filter((i) => i !== undefined);
    const moneyCols = (isBank ? ['Amount', 'Debit', 'Credit'] : ['Price', 'Cost per item', 'Compare-at price', 'Inventory quantity']).map(at).filter((i) => i !== undefined);
    const readable = (r) => moneyCols.every((i) => { const v = cleanText(r[i] == null ? '' : r[i], true); return !v || !Number.isNaN(parseAmount(v)); }) &&
      moneyCols.some((i) => cleanText(r[i] == null ? '' : r[i], true)) && (at('Date') === undefined || !!parseDate(cleanText(r[at('Date')] || '', true), opt.dateFormat));
    const rejoinText = (r) => {
      const extra = r.length - rawHeaders.length;
      const fits = textCols.map((i) => r.slice(0, i).concat(r.slice(i, i + extra + 1).map((c) => String(c).trim()).join(', '), r.slice(i + extra + 1))).filter(readable);
      return fits.length === 1 ? fits[0] : null;
    };
    // "29,50" typed with a decimal comma splits into 29 and 50. The other rows show the column holds cents.
    const width = rawHeaders.length, centsCols = moneyCols.filter((i) => {
      const whole = body.filter((r) => r.length <= width && /\d/.test(r[i] || ''));
      return whole.length && whole.filter((r) => /\.\d{2}\s*$/.test(r[i])).length > whole.length / 2;
    });
    const rejoinCents = (r) => {
      if (r.length !== width + 1) return false;
      const hit = centsCols.filter((i) => /^\s*[-(]?[$£€]?\s*\d+$/.test(r[i] || '') && /^\d{2}\s*$/.test(r[i + 1] || ''));
      if (hit.length !== 1) return false;
      r.splice(hit[0], 2, r[hit[0]].trim() + '.' + r[hit[0] + 1].trim());
      return true;
    };
    let raggedRows = 0, rejoined = 0, rejoinedText = 0, rejoinedCents = 0;
    for (const r of body) {
      // An unquoted amount like $1,234.50 splits into "$1" and "234.50": put it back together.
      while (r.length > rawHeaders.length && r.slice(rawHeaders.length).some((c) => cleanText(c, true) !== '')) {
        const k = r.findIndex((c, i) => i < r.length - 1 && /^\s*[-(]?[$£€]?\s*\d{1,3}$/.test(c) && /^\d{3}(,\d{3})*(\.\d{1,2})?\)?\s*$/.test(r[i + 1]));
        if (k === -1) break;
        r.splice(k, 2, r[k] + ',' + r[k + 1]);
        rejoined++;
      }
      if (r.length > rawHeaders.length && r.slice(rawHeaders.length).some((c) => cleanText(c, true) !== '')) {
        if (rejoinCents(r)) { rejoinedCents++; continue; }
        const fixed = rejoinText(r);
        if (fixed) { r.splice(0, r.length, ...fixed); rejoinedText++; } else raggedRows++;
      }
    }
    if (rejoinedText) stats.notes.push('Rejoined ' + plural(rejoinedText, 'description', 'descriptions') + ' that a comma had split into two columns.');
    if (rejoinedCents) stats.notes.push('Rejoined ' + plural(rejoinedCents, 'price', 'prices') + ' like 29,50 that the comma had split into two columns.');
    if (rejoined) stats.notes.push('Rejoined ' + plural(rejoined, 'amount', 'amounts') + ' like $1,234.50 that the comma had split into two columns.');
    if (body.length === 0) stats.warnings.push('There are no rows under the header row.');
    if (raggedRows) {
      stats.warnings.push(raggedRows + ' row' + (raggedRows > 1 ? 's have' : ' has') +
        ' more values than there are headers, usually from an unquoted comma. Extra values were dropped, so check those rows.');
    }

    const track = (before, after) => { if (before !== after) stats.cellsFixed++; return after; };

    let headers, outRows;

    if (opt.preset === 'shopify') {
      const { roleOf, indexOf } = assignRoles(keys, SHOPIFY_ROLES);
      // Square names its stock column after the shop: "Current Quantity Main St".
      if (indexOf['Inventory quantity'] === undefined) {
        const q = keys.map((k, i) => i).filter((i) => roleOf[i] === null && /^current quantity\b/.test(keys[i]));
        if (q.length === 1) { roleOf[q[0]] = 'Inventory quantity'; indexOf['Inventory quantity'] = q[0]; }
      }
      // Supplier sheets often have only a short "Description" for the product name: use it as the Title.
      if (indexOf.Title === undefined && indexOf['URL handle'] === undefined && indexOf.Description !== undefined) {
        const di = indexOf.Description;
        const vals = body.map((r) => String(r[di] == null ? '' : r[di]).replace(/<[^>]+>/g, '').trim()).filter(Boolean);
        const short = vals.length && vals.every((v) => v.length <= 120 && !/[.!?]\s+\S/.test(v));
        if (short) {
          roleOf[di] = 'Title'; indexOf.Title = di; delete indexOf.Description;
          stats.notes.push('Used the "' + (rawHeaders[di] || 'Description') + '" column as the product Title, since there was no product name column.');
        }
      }
      const keepHeaders = keys.some((k) => SHOPIFY_LEGACY.includes(k));
      // Wholesalers price by the case: the cost of one is the case cost divided by the case pack.
      let packIdx = -1, casesSplit = 0;
      if (indexOf['Cost per item'] === undefined && !keepHeaders) {
        const cc = keys.findIndex((k, i) => roleOf[i] === null && /^(case|carton) (cost|price)$|^(cost|price) per (case|carton)$/.test(k));
        packIdx = keys.findIndex((k, i) => roleOf[i] === null && /^(case pack|case qty|case quantity|units per case|qty per case|pieces per case|carton qty|units per carton)$/.test(k));
        if (cc !== -1 && packIdx !== -1 && body.every((r) => { const n = Number(cleanText(r[packIdx] == null ? '' : r[packIdx], true)); return Number.isInteger(n) && n >= 0; })) { roleOf[cc] = 'Cost per item'; indexOf['Cost per item'] = cc; } else packIdx = -1;
      }
      headers = rawHeaders.map((h, i) => (keepHeaders || !roleOf[i]) ? (h || 'Column ' + (i + 1)) : roleOf[i]);
      headers.forEach((h, i) => { if (h !== rawHeaders[i]) stats.headerChanges.push({ from: rawHeaders[i] || '(blank)', to: h }); });
      if (indexOf.Title === undefined && indexOf['URL handle'] === undefined) {
        stats.warnings.push('No product title column was found. Shopify needs a "Title" column to create products. Rename your product name column to "Title".');
      }
      // Section headings ("KITCHEN") and notes ("Prices subject to change") sit alone in their row.
      if (!keepHeaders && rawHeaders.length >= 3) {
        const filled = (r) => r.filter((c) => cleanText(c, true) !== '').length;
        const lone = body.filter((r) => filled(r) === 1);
        if (body.filter((r) => filled(r) >= 3).length >= lone.length) {
          if (lone.length) {
            body = body.filter((r) => filled(r) !== 1);
            stats.notes.push('Left out ' + plural(lone.length, 'heading or note line', 'heading and note lines') + ' that ' + (lone.length > 1 ? 'aren’t products' : 'isn’t a product') + ', like “' + cleanText(lone[0].find((c) => cleanText(c, true) !== ''), true).slice(0, 40) + '”.');
          }
        }
      }
      // A weight column says its unit in the heading ("Weight (lb)") or in each cell ("2 lb").
      const wi = indexOf['Weight value (grams)'];
      const headUnit = wi === undefined ? null : (keys[wi].match(/\b(kgs?|lbs?|oz|g|grams)$/) || [])[1] || null;
      if (wi !== undefined && !headUnit && !/grams?/.test(keys[wi]) && !body.every((r) => { const v = cleanText(r[wi] == null ? '' : r[wi], true); return !v || /[a-z]/i.test(v); })) {
        // No unit anywhere: a guess could be 450 times wrong, so leave the column as it came.
        roleOf[wi] = null; delete indexOf['Weight value (grams)']; headers[wi] = rawHeaders[wi];
        stats.headerChanges = stats.headerChanges.filter((c) => c.to !== 'Weight value (grams)');
        stats.warnings.push('The “' + rawHeaders[wi] + '” column doesn’t say if it’s kilograms, pounds or ounces, so it was left as-is. Add the unit to its heading, like “Weight (lb)”, and Importoro converts it to the grams Shopify needs.');
      }
      let converted = 0, atLeast = 0, soldOut = 0, perPack = 0;
      let badPrices = 0, badQty = 0, blanked = 0;
      // Files that write prices as 4,50 also write a thousand as 1.200.
      const euro = body.some((r) => r.some((c) => /^[€$£]?\s*\d+,\d{2}\s*[€$£]?$/.test(String(c == null ? '' : c).trim())));
      outRows = body.map((r) => rawHeaders.map((_, i) => {
        const raw = r[i] == null ? '' : r[i];
        const role = roleOf[i];
        let v = opt.trim ? cleanText(raw, role !== 'Description') : String(raw);
        if (role === 'SKU' && v) v = v.toUpperCase().replace(/\s+/g, '-');
        // Titles show as plain text in Shopify: drop HTML tags and entities left over from web exports.
        if ((role === 'Title' || role === 'Vendor' || role === 'Type') && /<[a-z/][^>]*>|&(amp|nbsp|quot|#39);/i.test(v)) {
          v = v.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
        }
        if (role === 'URL handle' && v) v = slugify(v);
        if ((role === 'Price' || role === 'Compare-at price' || role === 'Cost per item') && NO_PRICE.test(v)) { blanked++; v = ''; }
        if ((role === 'Price' || role === 'Compare-at price' || role === 'Cost per item') && v) {
          let n = parseAmount(v);
          if (Number.isNaN(n)) { n = parseAmount(barePrice(v)); if (!Number.isNaN(n) && PER_PACK.test(v)) perPack++; }
          const pack = role === 'Cost per item' && packIdx !== -1 ? Number(cleanText(r[packIdx], true)) : 0;
          if (pack > 0 && !Number.isNaN(n)) { n /= pack; casesSplit++; }
          if (Number.isNaN(n)) badPrices++; else v = formatMoney(n);
        }
        if (role === 'Inventory quantity' && v) {
          let m;
          if (/^(out of stock|sold out|unavailable|not available|discontinued|oos)$/i.test(v)) { v = '0'; soldOut++; }
          else if ((m = v.match(/^>?\s*(\d[\d,]*)\s*(\+|in stock|available|left)$/i)) || (m = v.match(/^>\s*(\d[\d,]*)$/))) { v = m[1].replace(/,/g, ''); if (/[+>]/.test(String(raw))) atLeast++; }
          else if ((m = v.match(/^(-?\d[\d,]*)\s*(pcs?|pieces?|units?|ea|each|st(ü|u)ck|stk)\.?$/i))) v = m[1].replace(/,/g, '');
        }
        if (role === 'Weight value (grams)' && v) {
          const m = v.match(/^([\d.,]+)\s*([a-z]+)\.?$/i), unit = m ? m[2].toLowerCase() : headUnit;
          const n = parseAmount(m ? m[1] : v);
          if (unit && GRAMS[unit] && n !== null && !Number.isNaN(n)) { if (GRAMS[unit] !== 1) converted++; v = String(Math.round(n * GRAMS[unit])); }
        }
        if ((role === 'Inventory quantity' || role === 'Weight value (grams)') && v) {
          const n = parseAmount(euro && /^\d{1,3}(\.\d{3})+$/.test(v) ? v.replace(/\./g, '') : v);
          if (Number.isNaN(n) || (role === 'Inventory quantity' && !Number.isInteger(n))) badQty++;
          else v = String(role === 'Inventory quantity' ? n : Math.round(n));
        }
        return track(String(raw), v);
      }));
      // The price shoppers pay is "Price". A list with only an MSRP, or a sale price on some rows, leaves it empty.
      const pi = indexOf.Price;
      let ci = indexOf['Compare-at price'];
      // "Price" next to a lower "Sale price": shoppers pay the sale price, and see the other one crossed out.
      const SALE = /^(sale|special|discount|discounted|promo) price$/, money = (v) => { const n = parseAmount(v); return n === null ? NaN : n; };
      const sale = rawHeaders.findIndex((h, i) => i !== pi && SALE.test(headerKey(h)));
      if (!keepHeaders && pi !== undefined && ci === undefined && SALE.test(headerKey(rawHeaders[pi]))) {
        const usual = rawHeaders.findIndex((h, i) => !roleOf[i] && /^((unit|retail|selling|normal|full) )?price( (usd|cad|eur|gbp|aud))?$|^retail$/.test(headerKey(h)));
        if (usual !== -1) { ci = usual; headers[ci] = 'Compare-at price'; stats.headerChanges.push({ from: rawHeaders[ci], to: 'Compare-at price' });
          outRows.forEach((r) => { const n = money(r[ci]); if (!Number.isNaN(n)) r[ci] = n.toFixed(2); }); }
      }
      if (!keepHeaders && pi !== undefined && ci === undefined && sale !== -1) {
        const pairs = outRows.map((r) => [money(r[pi]), money(r[sale])]).filter((x) => !Number.isNaN(x[1]));
        if (pairs.some(([full, now]) => now < full) && pairs.every(([full, now]) => now > 0 && now <= full)) {
          outRows.forEach((r) => {
            const n = money(r[sale]);
            if (Number.isNaN(n) || n === money(r[pi])) { r[sale] = ''; return; }
            const full = r[pi]; r[pi] = n.toFixed(2); r[sale] = full;
          });
          headers[sale] = 'Compare-at price';
          stats.headerChanges.push({ from: rawHeaders[sale], to: 'Price' });
          stats.notes.push('Used the “' + rawHeaders[sale] + '” as the price shoppers pay, and your usual price as the “Compare-at price” that Shopify crosses out.');
        }
      }
      if (!keepHeaders && ci !== undefined) {
        if (pi === undefined) {
          headers[ci] = 'Price';
          stats.headerChanges = stats.headerChanges.filter((c) => c.to !== 'Compare-at price');
          if (rawHeaders[ci] !== 'Price') stats.headerChanges.push({ from: rawHeaders[ci], to: 'Price' });
          stats.notes.push('Used the “' + rawHeaders[ci] + '” column as your selling price, since there was no other price column.');
        } else {
          let moved = 0;
          outRows.forEach((r) => { if (r[pi] === '' && r[ci] !== '') { r[pi] = r[ci]; r[ci] = ''; moved++; } });
          if (moved) stats.notes.push('Used the “' + rawHeaders[ci] + '” price for ' + plural(moved, 'product that had', 'products that had') + ' no sale price.');
        }
      } else if (!keepHeaders && pi === undefined && indexOf['Cost per item'] !== undefined) {
        stats.warnings.push('This list has your cost but no selling price. Add a “Price” column before you import it, or your products won’t have a price.');
      }
      if (converted) stats.notes.push('Converted ' + plural(converted, 'weight', 'weights') + ' to grams, the unit Shopify imports.');
      if (casesSplit) stats.notes.push('Divided the case cost by the case pack for ' + plural(casesSplit, 'product', 'products') + ', so “Cost per item” is what one costs you.');
      if (soldOut) stats.notes.push('Wrote “out of stock” as 0 for ' + plural(soldOut, 'product', 'products') + '.');
      if (atLeast) stats.notes.push('Read ' + plural(atLeast, 'quantity', 'quantities') + ' like “10+” as the number given, so you never sell more than your supplier promised.');
      if (perPack) stats.warnings.push(plural(perPack, 'price is', 'prices are') + ' per case, box or dozen, not per item. Check ' + (perPack > 1 ? 'them' : 'it') + ' before you import.');
      if (badPrices) stats.warnings.push(plural(badPrices, 'price is', 'prices are') + ' not a number and ' + (badPrices > 1 ? 'were' : 'was') + ' left as-is. Shopify will reject ' + (badPrices > 1 ? 'them' : 'it') + '.');
      if (blanked) stats.notes.push('Left ' + plural(blanked, 'price', 'prices') + ' like “n/a” or “call for price” blank, because Shopify only accepts numbers there.');
      if (badQty) stats.warnings.push(plural(badQty, 'quantity or weight is', 'quantities or weights are') + ' not a whole number and ' + (badQty > 1 ? 'were' : 'was') + ' left as-is.');
      stats.lineEnding = '\n';
    } else if (opt.preset === 'quickbooks') {
      const { roleOf, indexOf } = assignQbRoles(keys);
      const giveRole = (role, i) => { if (indexOf[role] !== undefined) roleOf[indexOf[role]] = null; roleOf[i] = role; indexOf[role] = i; };
      // Brokerages describe the payment under "Action"; "Description" is the name of the fund.
      if (keys.includes('action') && keys.includes('symbol')) giveRole('Description', keys.indexOf('action'));
      // Restaurant tills list the bill, the tip and the total: the total is what was paid.
      if (keys[indexOf.Amount] === 'amount' && keys.includes('tip') && keys.includes('total')) giveRole('Amount', keys.indexOf('total'));
      // Payment apps (PayPal, Stripe) list Gross, Fee and Net: Net is what reached the balance.
      const netIdx = keys.findIndex((k) => /^(net( amount| total)?|deposited)$/.test(k));
      if (netIdx !== -1 && keys.some((k) => FEE.test(k)) && indexOf.Amount !== netIdx) {
        if (indexOf.Amount !== undefined) roleOf[indexOf.Amount] = null;
        roleOf[netIdx] = 'Amount'; indexOf.Amount = netIdx;
        stats.notes.push('Used the “' + rawHeaders[netIdx] + '” column (after fees) as the amount, because that is what reached your account.');
      }
      if (indexOf.Amount === undefined) {
        const gi = keys.findIndex((k, i) => roleOf[i] === null && /^gross( amount)?$/.test(k));
        if (gi !== -1) { roleOf[gi] = 'Amount'; indexOf.Amount = gi; }
      }
      // An unsigned amount with a Debit/Credit column: the word decides which way the money went.
      let dir = directionColumn(keys, body);
      if (dir !== -1) {
        const role = roleOf[dir];
        if (role) { delete indexOf[role]; roleOf[dir] = null; }
        if (indexOf.Amount === undefined) {
          const ai = keys.findIndex((k, i) => i !== dir && roleOf[i] === null && /\b(amount|value|sum)\b/.test(k));
          if (ai !== -1) { roleOf[ai] = 'Amount'; indexOf.Amount = ai; }
        }
        const nums = indexOf.Amount === undefined ? [] : body.map((r) => parseAmount(r[indexOf.Amount])).filter((n) => typeof n === 'number' && !Number.isNaN(n));
        if (!nums.length || nums.some((n) => n < 0)) dir = -1; // already signed
        else stats.notes.push('Used the “' + rawHeaders[dir] + '” column to tell money out from money in.');
      }
      const di = indexOf.Date, de = indexOf.Description, am = indexOf.Amount, db = indexOf.Debit, cr = indexOf.Credit;
      // A second description column ("Description 2", "Memo 2") is added to the first.
      const de2 = keys.findIndex((k, i) => i !== de && /^(description|memo|details|narrative) 2$/.test(k));
      // When the name is blank (PayPal withdrawals, fees), fall back to the transaction type.
      const ty = keys.findIndex((k, i) => i !== de && roleOf[i] === null && /^(type|transaction type)$/.test(k));
      const cu = keys.findIndex((k) => /^(currency|currency code|ccy|wahrung|devise|moneda)$/.test(k));
      if (cu !== -1) {
        const curs = [...new Set(body.map((r) => cleanText(r[cu] == null ? '' : r[cu], true).toUpperCase()).filter(Boolean))];
        if (curs.length > 1) stats.warnings.push('This file mixes currencies (' + curs.slice(0, 4).join(', ') + '). A QuickBooks bank account holds one currency, so split the rows by currency and import each into its own account.');
      }
      // Shopify Payments lists an order number instead of a description: "charge #1001".
      const od = keys.findIndex((k, i) => roleOf[i] === null && /^(order|order number|order id|invoice|invoice number)$/.test(k));
      // Other columns that describe the payment, for rows where the main one is blank.
      const alt = keys.map((k, i) => i).filter((i) => i !== de && i !== de2 && roleOf[i] === null && /^(description|full description|name|name of sender receiver|partner name|payee|merchant|merchant name|counter ?party|payment reference|reference|memo|notes?|notes and tags|bank description|narrative|details)$/.test(keys[i]));
      const payouts = keys.includes('payout date') && keys.includes('charges') && keys.includes('total'); // Shopify's list of payouts
      const describe = (r) => {
        const cell = (i) => (i === undefined || i === -1 ? '' : cleanText(r[i] == null ? '' : r[i], true));
        const main = keys[de] === 'amount description' && cell(ty) ? (cell(ty) + ': ' + cell(de)) : cell(de), more = cell(de2); // Amazon: "Order: Principal"
        if (main || more) return main && more ? main + ' ' + more : main || more;
        for (const i of alt) if (/[^\W\d_]/u.test(cell(i))) return cell(i);
        if (cell(ty) || cell(od) || payouts) return (cell(ty) + ' ' + cell(od)).trim() || 'Shopify payout';
        if (am === undefined && db === undefined && cr === undefined) return '';
        // A printed line laid out differently ("Interest charge on purchases  6.31") can put its words under another heading.
        return r.map((_, i) => (i === di || i === am || i === db || i === cr ? '' : cell(i))).filter((t) => /[A-Za-z]{3,} [A-Za-z]/.test(t)).sort((a, b) => b.length - a.length)[0] || '';
      };
      if (di === undefined) stats.warnings.push('No date column was found. QuickBooks needs a "Date" column.');
      if (de === undefined && ty === -1 && !alt.length && !payouts) stats.warnings.push('No description column was found. QuickBooks needs a "Description" column.');
      if (am === undefined && db === undefined && cr === undefined) stats.warnings.push('No amount column was found. QuickBooks needs an "Amount" column, or "Credit" and "Debit".');
      const order = di === undefined ? opt.dateFormat : detectDateOrder(body.map((r) => r[di] || ''), opt.dateFormat);
      if (di !== undefined && order !== opt.dateFormat) {
        stats.notes.push('Your file\'s dates are ' + (order === 'DMY' ? 'day-first (DD/MM)' : 'month-first (MM/DD)') +
          '. They were read that way and written as ' + (opt.dateFormat === 'DMY' ? 'DD/MM/YYYY' : 'MM/DD/YYYY') + '.');
      }
      let badDates = 0, badAmounts = 0;
      const fourCol = opt.qbLayout === '4';
      // Xero's statement import maps columns by name, and calls the description "Payee".
      const xero = opt.qbLayout === 'xero' || opt.qbLayout === 'xero-coded';
      const qbHeaders = fourCol ? ['Date', 'Description', 'Credit', 'Debit'] : xero ? ['Date', 'Payee', 'Amount'] : ['Date', 'Description', 'Amount'];
      const extraIdx = opt.qbOnly ? [] : rawHeaders.map((_, i) => i).filter((i) => !roleOf[i] || (roleOf[i] !== 'Date' && roleOf[i] !== 'Description' && roleOf[i] !== 'Amount' && roleOf[i] !== 'Debit' && roleOf[i] !== 'Credit'));
      headers = qbHeaders.concat(extraIdx.map((i) => rawHeaders[i] || 'Column ' + (i + 1)));
      if (di !== undefined && rawHeaders[di] !== 'Date') stats.headerChanges.push({ from: rawHeaders[di], to: 'Date' });
      if (de !== undefined && rawHeaders[de] !== qbHeaders[1]) stats.headerChanges.push({ from: rawHeaders[de], to: qbHeaders[1] });
      [[am, 'Amount'], [db, 'Debit'], [cr, 'Credit']].forEach(([idx, name]) => {
        if (idx !== undefined) stats.headerChanges.push({ from: rawHeaders[idx], to: fourCol ? (name === 'Amount' ? 'Credit / Debit' : name) : 'Amount' });
      });
      stats.headerChanges = stats.headerChanges.filter((c) => c.from !== c.to);

      const bi = keys.findIndex((k) => k !== 'balance impact' && /\b(balance|bal|saldo|solde|kontostand)\b/.test(k));
      // Some statements mark only money in, with "CR", and leave everything else bare: "850.00CR", "12.50".
      const amText = am === undefined ? [] : body.map((r) => cleanText(r[am] == null ? '' : r[am], true)).filter((t) => t && !Number.isNaN(parseAmount(t)));
      const crMarks = dir === -1 && amText.some((t) => /CR\.?$/i.test(t)) && amText.some((t) => !/CR\.?$/i.test(t)) && amText.every((t) => parseAmount(t) >= 0);
      // One row's signed amount: { amount: number | null, bad: unreadable cells, text: the first unreadable one }.
      const readAmount = (r) => {
        const cell = (i) => (i === undefined ? '' : cleanText(r[i] == null ? '' : r[i], true));
        const res = { amount: null, bad: 0, text: '' };
        const read = (i, sign) => {
          const t = cell(i);
          if (!t) return;
          let n = parseAmount(t);
          if (i === am && crMarks && /CR\.?$/i.test(t)) n = -n;
          if (Number.isNaN(n)) { res.bad++; res.text = res.text || t; return; }
          res.amount = (res.amount || 0) + sign * Math.abs(n) * (i === am ? Math.sign(n) || 1 : 1);
        };
        // A signed amount column wins; separate money out / money in columns fill in when it's blank.
        if (am !== undefined && cell(am) !== '') read(am, dir !== -1 && MONEY_OUT.test(cell(dir)) ? -1 : 1);
        else {
          if (db !== undefined) read(db, -1);
          if (cr !== undefined) read(cr, 1);
        }
        // Etsy writes a payout's amount only in its title: "$12.00 sent to your bank account".
        const sent = res.amount === null && !res.bad && /^(\S*\d\S*) sent to your bank account/i.exec(cell(de));
        if (sent && !Number.isNaN(parseAmount(sent[1]))) res.amount = -parseAmount(sent[1]);
        return res;
      };
      // PayPal, Stripe, Shopify and Square list the sale, the fee and what's left. Bookkeepers record the sale
      // and the fee separately, so the difference between the two is known exactly for every row.
      const grossIdx = netIdx === -1 ? -1 : [/^gross( amount)?$/, /^(total )?collected$/, /^(transaction )?amount$/].reduce((f, re) => (f !== -1 ? f : keys.findIndex((k, i) => i !== netIdx && re.test(k))), -1);
      const feeCol = keys.findIndex((k) => FEE.test(k));
      const grossOf = (r, net) => {
        if (grossIdx === -1 || am !== netIdx || feeCol === -1 || net === null) return null;
        const g = parseAmount(cleanText(r[grossIdx] == null ? '' : r[grossIdx], true)), f = parseAmount(cleanText(r[feeCol] == null ? '' : r[feeCol], true));
        // Only when sale and fee really add up to the net: a file with tax or tips in between is left alone.
        if (g === null || Number.isNaN(g) || !f || Math.abs(Math.abs(g - net) - Math.abs(f)) > 0.005) return null;
        return g;
      };
      const dated = body.filter((r) => di !== undefined && parseDate(cleanText(r[di] || '', true), order) && !isBalanceLine(describe(r)));
      // Revolut keeps the fee in its own column, on top of the amount. The balance shows whether it was charged.
      let feeIdx = am !== undefined && netIdx === -1 ? keys.findIndex((k, i) => roleOf[i] === null && /^(fee|fees|total fees)$/.test(k)) : -1;
      const feeOf = (r) => { const n = parseAmount(cleanText(r[feeIdx] == null ? '' : r[feeIdx], true)); return n ? Math.abs(n) : 0; };
      if (feeIdx !== -1) {
        const charged = dated.filter((r) => feeOf(r)).length;
        const amts = dated.map((r) => readAmount(r).amount), bals = dated.map((r) => (bi === -1 ? null : parseAmount(r[bi])));
        const fit = (list) => { const c = checkBalances(list.map((n) => (n === null ? 0 : n)), bals, null); return c ? c.ok - c.bad.length : 0; };
        const proven = bi !== -1 && fit(amts.map((n, i) => (n || 0) - feeOf(dated[i]))) > fit(amts);
        if (charged && (proven || (keys.includes('started date') && keys.includes('completed date')))) {
          stats.notes.push('Took the fee off ' + plural(charged, 'transaction', 'transactions') + ', because your bank lists fees in a separate column.');
        } else feeIdx = -1;
      }
      const signs = dated.map((r) => ({ text: describe(r), amount: readAmount(r).amount, type: ty === -1 ? '' : cleanText(r[ty] == null ? '' : r[ty], true) }));
      const isCard = am !== undefined && bi === -1 && dir === -1 && cardSigns(keys, signs, opt.card);
      const flip = (isCard || crMarks) !== !!opt.swapSigns;
      stats.cardFlipped = isCard;
      if (flip && isCard) stats.notes.push('This looks like a credit card file, where purchases are listed as positive numbers. Turned them around so purchases count as money out and payments as money in.');
      else if (crMarks && !opt.swapSigns) stats.notes.push('Counted amounts marked “CR” as money in and the rest as money out, the way your statement does.');
      else if (!isCard && !opt.swapSigns && am !== undefined && bi === -1 && dir === -1 && netIdx === -1 && signs.length >= 5 && signs.every((x) => x.amount > 0)) {
        stats.notes.push('Every amount in this file is money in. If they are really purchases, tick “Swap money in and money out”.');
      }
      const fees = { count: 0, total: 0 };
      // Files listed newest first need each pair the other way up, so the running balance still adds up.
      const netCheck = opt.splitFees && bi !== -1 ? checkBalances(dated.map((r) => readAmount(r).amount || 0), dated.map((r) => parseAmount(r[bi])), null) : null;
      let lastDate = '', carried = 0, noAmount = 0, smallPrint = 0;
      const otherDates = keys.map((k, i) => i).filter((i) => i !== di && /^(started|transaction|trans|posted|post|posting|payment|created) date$/.test(keys[i]));
      let skipped = 0, opening = null, seenTxn = false, seenDated = false;
      outRows = body.flatMap((r) => {
        const cell = (i) => (i === undefined ? '' : cleanText(r[i] == null ? '' : r[i], true));
        // Balance and total lines are not transactions: QuickBooks would import them as money moving.
        const dsc = cell(de);
        const hasAmount = [am, db, cr].some((i) => cell(i) !== '');
        const isTxn = hasAmount && !!parseDate(cell(di), order) && dsc !== '' && !isBalanceLine(dsc) && !/\bbalance (brought |carried )?forward\b/i.test(dsc);
        if (!isTxn && r.some((c) => String(c || '').trim() !== '') && (NON_TXN.test(dsc) || LAST_BALANCE.test(dsc) || (!hasAmount && NON_TXN.test(cell(di) || dsc)) || (!cell(di) && hasAmount && /\btotal\b/i.test(r.join(' '))) || NON_TXN.test(cell(di)))) {
          // An opening / brought-forward balance seeds the running-balance check.
          if (!seenTxn && opening === null && /^(opening|starting|beginning|previous)? ?balance\b|brought forward|balance forward/i.test(dsc || cell(di))) {
            const ob = parseAmount(bi !== -1 && cell(bi) ? cell(bi) : [am, cr, db].map(cell).find((t) => t) || '');
            if (!Number.isNaN(ob)) opening = ob;
          }
          if (/^(closing|ending|final|new) balance\b/i.test(dsc || cell(di))) {
            const cb = parseAmount(bi !== -1 && cell(bi) ? cell(bi) : [am, cr, db].map(cell).find((t) => t) || '');
            if (!Number.isNaN(cb)) qbClosing = cb;
          }
          skipped++; return [];
        }
        // Small print under the table ("Date downloaded ...") sits alone in the date column.
        if (rawHeaders.length > 2 && cell(di) && !/^[\d/.\s-]+$/.test(cell(di)) && !parseDate(cell(di), order) && !hasAmount && r.filter((c) => String(c || '').trim() !== '').length <= 2) { smallPrint++; return []; }
        if (r.some((c) => String(c || '').trim() !== '')) seenTxn = true;
        let date = cell(di);
        // Not settled yet, so no completed date: the day it was made is on the same line.
        if (!date && hasAmount) for (const i of otherDates) if (!date && parseDate(cell(i), order)) date = cell(i);
        // Printed statements show the date once and leave it blank for the day's other transactions.
        if (!date && hasAmount && lastDate) { date = lastDate; carried++; }
        if (date) {
          if (parseDate(date, order)) { lastDate = date; seenDated = true; }
          const p = parseDate(date, order);
          if (p) { const f = formatDate(p, opt.dateFormat); if (f !== date) stats.datesFixed++; date = f; }
          else badDates++;
        }
        const desc = describe(r);
        const got = readAmount(r);
        // The bank's name and address printed again on the next page: words where both the date and the amount go.
        if (got.bad && /[A-Za-z]{3}/.test(got.text) && di !== undefined && /[A-Za-z]{3,}.* /.test(date) && !parseDate(date, order)) { badDates--; smallPrint++; return []; }
        // Page furniture inside a printed table (a branch name, "Page 2 of 5", an interest rate box): no date of its
        // own, and nothing in the amount's place that could be money. A row with a figure in it is always kept.
        if (!parseDate(cell(di), order) && !otherDates.some((i) => parseDate(cell(i), order)) && seenDated &&
            ((got.bad && !/\d[.,]\d{2}(?!\d)/.test(got.text)) || (got.amount === 0 && cell(di) && !/\d/.test(cell(di))) || (!hasAmount && !cell(di) && /\d/.test(dsc) && !/[A-Za-z]/.test(dsc) && Number.isFinite(parseAmount(dsc))))) {
          if (cell(di)) badDates--; else if (hasAmount && date) carried--;
          smallPrint++; return [];
        }
        badAmounts += got.bad;
        if (got.amount === null && !got.bad && date && desc) noAmount++;
        const rawAmountText = got.text;
        let amount = got.amount;
        if (amount !== null && feeIdx !== -1) amount -= feeOf(r);
        if (amount !== null && flip) amount = amount === 0 ? 0 : -amount;
        const line = (text, n) => (fourCol
          ? [date, text, (n !== null && n > 0 ? formatMoney(n) : '') || (n === null ? rawAmountText : ''), n !== null && n < 0 ? formatMoney(-n) : '']
          : [date, text, n === null ? rawAmountText : formatMoney(n)]);
        const out = line(desc, amount);
        const original = [r[di], r[de], r[am], r[db], r[cr]].filter((x) => x !== undefined).map(String);
        if (out.slice(2).some((v) => v && !original.includes(v))) stats.amountsFixed++;
        const full = out.concat(extraIdx.map((i) => cleanText(r[i] == null ? '' : r[i], true)));
        const balText = bi === -1 ? '' : cell(bi);
        const bal = balText ? parseAmount(balText) : null;
        // Two identical coffees on the same day are real: compare whole source rows, balance included.
        rowMeta.set(full, { amt: amount === null ? NaN : amount, bal: bal === null || Number.isNaN(bal) ? null : bal, key: JSON.stringify(r) });
        const gross = grossOf(r, got.amount);
        if (gross === null) return [full];
        const fee = Math.round((got.amount - gross) * 100) / 100;
        fees.count++; fees.total -= fee;
        if (!opt.splitFees) return [full];
        const extra = full.slice(out.length), meta = rowMeta.get(full), s = flip ? -1 : 1;
        const sale = line(desc, s * gross).concat(extra), charge = line(('Payment processing fee: ' + desc).trim(), s * fee).concat(extra);
        rowMeta.set(sale, { amt: s * gross, bal: null, key: meta.key + '|sale' });
        rowMeta.set(charge, { amt: s * fee, bal: meta.bal, key: meta.key + '|fee' });
        return netCheck && netCheck.reverse ? [charge, sale] : [sale, charge];
      });
      if (fees.count) stats.fees = { count: fees.count, total: Math.round(fees.total * 100) / 100, split: !!opt.splitFees };
      if (fees.count && opt.splitFees) {
        stats.notes = stats.notes.filter((n) => !/column \(after fees\)/.test(n));
        stats.notes.push('Listed the full amount and the fee as two lines for ' + plural(fees.count, 'payment', 'payments') + '. Together they still add up to what reached your account.');
      }
      qbOpening = opening;
      if (skipped) stats.notes.push('Skipped ' + plural(skipped, 'balance or total line', 'balance and total lines') + ', because they aren’t transactions.');
      if (carried) stats.notes.push('Filled in the date for ' + plural(carried, 'transaction', 'transactions') + ' your statement listed under the same day.');
      if (badDates) stats.warnings.push(plural(badDates, 'date', 'dates') + ' could not be read and ' + (badDates > 1 ? 'were' : 'was') + ' left as-is. QuickBooks needs one date format for every row.');
      if (badAmounts) stats.warnings.push(plural(badAmounts, 'amount is', 'amounts are') + ' not a number and ' + (badAmounts > 1 ? 'were' : 'was') + ' left as-is.');
      if (smallPrint) stats.notes.push('Left out ' + plural(smallPrint, 'line', 'lines') + ' of small print, because ' + (smallPrint > 1 ? 'they aren’t transactions.' : 'it isn’t a transaction.'));
      if (noAmount) stats.warnings.push(plural(noAmount, 'transaction has', 'transactions have') + ' no amount in your file. Fill ' + (noAmount > 1 ? 'them' : 'it') + ' in or delete ' + (noAmount > 1 ? 'those rows' : 'that row') + ' before you import.');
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
    stats.duplicatesRemoved += opt.removedBefore;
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

    // Without a running balance, two real purchases of the same thing look exactly like a repeated row.
    if (isBank && stats.duplicatesRemoved && !finalRows.some((r) => rowMeta.has(r) && rowMeta.get(r).bal !== null)) {
      const n = stats.duplicatesRemoved;
      stats.warnings.push('Removed ' + plural(n, 'row that was', 'rows that were') + ' identical to another one. If you really made the same payment twice in a day, untick “Remove duplicate rows” to keep ' + (n > 1 ? 'them' : 'it') + '.');
    }
    if (opt.preset === 'shopify') {
      const codes = headers.map((h, i) => (/^(variant )?(barcodes?|sku)$/i.test(h) ? i : -1)).filter((i) => i !== -1);
      const lost = finalRows.filter((r) => codes.some((i) => /^\d(\.\d+)?E\+?\d+$/i.test(String(r[i])))).length;
      if (lost) stats.warnings.push('Excel shortened ' + plural(lost, 'barcode or SKU', 'barcodes or SKUs') + ' to something like 7.12E+11, and the missing digits can’t be recovered from this file. Ask your supplier for the original, or set that column to Text in Excel before saving.');
    }

    if (opt.preset === 'shopify') shopifyVariants(headers, finalRows, stats);
    if (opt.preset === 'shopify' && opt.extras) shopifyExtras(headers, finalRows, stats);

    if (opt.preset === 'shopify') {
      const unnamed = unnamedRows(headers, finalRows).map((x, i) => (x ? i + 1 : 0)).filter(Boolean), n = unnamed.length;
      if (n) stats.warnings.unshift(plural(n, 'product has', 'products have') + ' no name (row' + (n > 1 ? 's ' : ' ') + unnamed.slice(0, 5).join(', ') + (n > 5 ? ', …' : '') + '). Shopify needs a Title for every product.');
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

    let balances = null, opening = null, amounts = null;
    if (opt.preset === 'quickbooks' && finalRows.length && rowMeta.has(finalRows[0])) {
      balances = finalRows.map((r) => rowMeta.get(r).bal);
      opening = qbOpening;
      amounts = finalRows.map((r) => rowMeta.get(r).amt);
      let check = checkBalances(amounts, balances, opening);
      if (!check && opt.repairAmounts) check = lostSigns(amounts, balances, opening);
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
          check = checkBalances(amounts, balances, opening);
        }
      }
      stats.balanceCheck = check;
      if (!check) balances = null;
    }

    // The bank's own descriptions are kept, so a corrected name can be traced back and undone.
    let sources = null, items = null, nameCol = -1, catCol = -1, codeCol = -1;
    // Suggested bookkeeping categories (Starbucks → Meals). Always summarised; added as a column on request.
    if (opt.preset === 'quickbooks' && finalRows.length && rowMeta.has(finalRows[0])) {
      const Cat = (typeof self !== 'undefined' && self.ImportoroCategories) ||
        (typeof require === 'function' ? require('./categories.js') : null);
      const Mem = (typeof self !== 'undefined' && self.ImportoroMemory) ||
        (typeof require === 'function' ? require('./memory.js') : null);
      if (Cat && Mem) {
        nameCol = 1;
        sources = finalRows.map((r) => r[nameCol]);
        let used = 0;
        items = finalRows.map((r, i) => {
          const amt = rowMeta.get(r) ? rowMeta.get(r).amt : NaN;
          const x = Mem.resolve(sources[i], amt, opt.corrections, Cat);
          if (x.used) used++;
          r[nameCol] = x.name;
          return { category: x.category, amount: amt };
        });
        if (used) { stats.remembered = used; stats.notes.push('Used your saved corrections on ' + plural(used, 'transaction', 'transactions') + '.'); }
        stats.categories = Cat.summarize(items);
        if (opt.qbLayout === 'xero-coded') {
          // Xero's precoded statement: lines with a valid account code reconcile on import;
          // lines left blank wait on the Reconcile tab as usual.
          const codes = Object.assign({}, Cat.XERO_CODES, opt.accountCodes || {});
          const extra = headers.slice(3);
          headers.length = 0;
          headers.push('Date', 'Amount', 'Payee', 'Description', 'Reference', 'Account Code', 'Tax Rate', ...extra);
          nameCol = 2; codeCol = 5;
          let coded = 0;
          finalRows.forEach((r, i) => {
            const code = String(codes[items[i].category] || '').trim();
            if (code) coded++;
            const [date, payee, amount, ...rest] = r;
            // Same array object, so the running-balance bookkeeping keyed on rows still finds it.
            r.splice(0, r.length, date, amount, payee, '', '', code, code ? String(opt.taxRate || '').trim() : '', ...rest);
          });
          stats.precoded = { coded, total: finalRows.length, taxRate: !!String(opt.taxRate || '').trim() };
          stats.notes.push('Gave ' + coded + ' of ' + plural(finalRows.length, 'transaction', 'transactions') +
            ' a Xero account code from its suggested category. Lines without a code stay on Xero’s Reconcile tab for you to code.');
          // Xero only reconciles precoded lines that have a date, amount, account code and tax rate.
          if (coded && !stats.precoded.taxRate) stats.warnings.push('Xero needs a tax rate on every precoded line, and the Tax rate box is empty.');
          // Xero's own warning: precoding lines that pay invoices or bills creates duplicates.
          stats.warnings.push('Only import a precoded statement for transactions that don’t pay an invoice or bill already in Xero.');
        } else if (opt.categories) {
          catCol = headers.push('Category') - 1;
          finalRows.forEach((r, i) => r.push(items[i].category));
          const sorted = items.length - items.filter((x) => x.category === Cat.UNCATEGORIZED || x.category === Cat.OTHER_INCOME).length;
          stats.notes.push('Added a Category column: ' + sorted + ' of ' + plural(items.length, 'transaction', 'transactions') +
            ' got a suggested category from the description. Check them before you rely on them.');
        }
      }
    }

    // Cells that start like a spreadsheet formula (=, +, @) could run when the file is opened in Excel.
    // Put an apostrophe in front so they stay plain text. Real numbers like -4.50 are left alone.
    let defused = 0;
    for (const r of finalRows) {
      for (let i = 0; i < r.length; i++) {
        const v = defuse(r[i]);
        if (v !== r[i]) { r[i] = v; defused++; }
      }
    }
    if (defused) stats.notes.push('Put an apostrophe in front of ' + plural(defused, 'cell', 'cells') + ' that started like a spreadsheet formula, so ' + (defused > 1 ? 'they open' : 'it opens') + ' as plain text and can’t run.');
    stats.outputRows = finalRows.length;
    const all = [headers].concat(finalRows);
    return { headers, rows: finalRows, csv: serializeCSV(all, stats.lineEnding), stats, balances, opening, closing: qbClosing, amounts, sources, items, nameCol, catCol, codeCol };
  }

  return {
    decodeBytes, fixMojibake, detectDelimiter, parseCSV, serializeCSV, cleanText, slugify,
    parseAmount, parseDate, detectDateOrder, formatDate, cleanCsv, checkBalances, repairWithBalances, formatMoney, defuse, DEFAULTS
  };
});
