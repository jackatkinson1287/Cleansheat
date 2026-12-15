/* CleanSheet: read tables out of PDF and Word (.docx) files, entirely in the browser.
   PDFs are read with pdf.js (loaded only when a PDF is dropped). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CleanSheetDocs = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const sig = (b, arr) => arr.every((v, i) => b[i] === v);
  function kind(bytes, name) {
    const n = (name || '').toLowerCase();
    if (sig(bytes, [0x25, 0x50, 0x44, 0x46])) return 'pdf';                         // %PDF
    if (sig(bytes, [0xff, 0xd8, 0xff]) || sig(bytes, [0x89, 0x50, 0x4e, 0x47]) ||     // JPEG, PNG
        sig(bytes, [0x47, 0x49, 0x46, 0x38]) || /\.(heic|heif|webp|jpe?g|png|gif|tiff?|bmp)$/.test(n)) return 'image';
    if (/\.docx$/.test(n)) return 'docx';
    if (/\.(doc|pages|odt|rtf)$/.test(n)) return 'otherdoc';
    return null;
  }

  // ---- Turn positioned text into rows and columns -------------------------
  // pages: [[{ str, x, y, w, h }]] with y measured downward from the top of the page.
  function rowsFromTextItems(pages) {
    const lines = [];
    pages.forEach((items, pageIndex) => {
      const sorted = items.filter((it) => it.str.trim() !== '').sort((a, b) => a.y - b.y || a.x - b.x);
      let cur = null;
      sorted.forEach((it) => {
        const tol = Math.max(2, (it.h || 10) * 0.45);
        if (cur && Math.abs(it.y - cur.y) <= tol) cur.items.push(it);
        else { cur = { y: it.y, h: it.h || 10, page: pageIndex, items: [it] }; lines.push(cur); }
      });
    });

    // Join neighbouring pieces of text into cells.
    lines.forEach((line) => {
      line.items.sort((a, b) => a.x - b.x);
      const cells = [];
      line.items.forEach((it) => {
        const last = cells[cells.length - 1];
        const charW = it.str.length ? Math.max(1, it.w / it.str.length) : (it.h || 10) * 0.5;
        const gap = last ? it.x - (last.x + last.w) : Infinity;
        if (last && gap < (it.h || 10) * 0.31) {
          last.str += (gap > charW * 0.25 && !/\s$/.test(last.str) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
          last.w = it.x + it.w - last.x;
        } else cells.push({ str: it.str, x: it.x, w: it.w });
      });
      // Accounting-style cells put "$" at the left edge and the number at the right: join them.
      const joined = [];
      cells.map((c) => ({ str: c.str.replace(/\s+/g, ' ').trim(), x: c.x, w: c.w })).forEach((c) => {
        const last = joined[joined.length - 1];
        if (last && /^([$£€¥]|USD|CAD|EUR|GBP|AUD|NZD)$/.test(last.str) && /^[-(]?\d/.test(c.str)) {
          last.str = last.str + c.str; last.w = c.x + c.w - last.x;
        } else joined.push(c);
      });
      line.cells = joined;
    });

    const multi = lines.filter((l) => l.cells.length >= 2);
    if (!multi.length) return [];
    // Find the table's typical number of cells per line and ignore lines with far fewer
    // (summary lines like "Opening balance ... Closing balance ...") when finding columns.
    const counts = {};
    multi.forEach((l) => { counts[l.cells.length] = (counts[l.cells.length] || 0) + 1; });
    const mode = +Object.keys(counts).sort((a, b) => counts[b] - counts[a] || b - a)[0];
    const tableLines = multi.filter((l) => l.cells.length >= Math.max(2, mode - 1));

    // Column boundaries are the vertical strips that no cell crosses.
    const spans = [];
    tableLines.forEach((l) => l.cells.forEach((c) => spans.push([c.x, c.x + c.w])));
    spans.sort((a, b) => a[0] - b[0]);
    const cols = [];
    spans.forEach(([a, b]) => {
      const last = cols[cols.length - 1];
      if (last && a <= last[1] + 3) last[1] = Math.max(last[1], b);
      else cols.push([a, b]);
    });
    const colOf = (c) => {
      const mid = c.x + c.w / 2;
      let best = 0, bestD = Infinity;
      cols.forEach(([a, b], i) => { const d = mid < a ? a - mid : mid > b ? mid - b : 0; if (d < bestD) { bestD = d; best = i; } });
      return best;
    };

    // How far apart table rows usually are, to tell a wrapped line from a new row.
    const gaps = [];
    for (let k = 1; k < tableLines.length; k++) {
      const a = tableLines[k - 1], b = tableLines[k];
      if (a.page === b.page && b.y > a.y) gaps.push(b.y - a.y);
    }
    gaps.sort((a, b) => a - b);
    const pitch = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
    const wrapLimit = (h) => {
      const lineH = h * 1.22;
      if (!pitch) return h * 1.6;
      return pitch > lineH * 1.3 ? (lineH + pitch) / 2 : pitch * 1.15;
    };
    const MONEY = /\d[\d,]*\.\d{2}\b/;
    const isFooter = (l) => l.cells.some((c) => /^page\s+\d+(\s*(of|\/)\s*\d+)?$/i.test(c.str));
    const fontOf = (l) => (l.items[0] && l.items[0].font) || '';

    const rows = [];
    const meta = new Map();  // row -> { page, top, bottom, font, firstCol }
    let prev = null;         // { line, row, page, y, font }
    let lastData = null;     // the last row that has digits in it
    const singles = [];      // lone lines decided after all rows are known
    const placeInto = (row, l, front) => l.cells.forEach((c) => {
      const i = colOf(c);
      row[i] = row[i] ? (front ? c.str + ' ' + row[i] : row[i] + ' ' + c.str) : c.str;
    });
    lines.forEach((l) => {
      if (isFooter(l)) return;
      const text = l.cells.map((c) => c.str).join(' ');
      if (l.cells.length === 1) { singles.push({ line: l, after: prev ? prev.row : null }); return; }
      const close = prev && prev.page === l.page && l.y > prev.y && l.y - prev.y < wrapLimit(prev.line.h);
      const prevText = prev ? prev.row.join(' ') : '';
      const prevIsHeader = prev && !/\d/.test(prevText);
      const cont = close && ((!MONEY.test(text) && MONEY.test(prevText)) ||   // e.g. a date split over two lines
                            (!/\d/.test(text) && prevIsHeader));               // a two-line header
      if (cont) {
        placeInto(prev.row, l);
        prev = Object.assign({}, prev, { y: l.y });
        meta.get(prev.row).bottom = l.y;
        return;
      }
      const row = new Array(cols.length).fill('');
      placeInto(row, l);
      rows.push(row);
      if (/\d/.test(text)) lastData = row;
      meta.set(row, { page: l.page, top: l.y, bottom: l.y, font: fontOf(l), h: l.h, header: !/\d/.test(text) });
      prev = { line: l, row, page: l.page, y: l.y, font: fontOf(l) };
    });

    // Lone lines (wrapped descriptions, headings, titles) are grouped into blocks of lines that sit
    // a wrapped line apart. A block joins the row it sits closest to, above or below, when it's within
    // a wrapped line's distance. Headings in another font are left out.
    // The usual distance between wrapped lines: the smallest common line-to-line step.
    const steps = [];
    for (let k = 1; k < lines.length; k++) if (lines[k].page === lines[k - 1].page && lines[k].y > lines[k - 1].y) steps.push(lines[k].y - lines[k - 1].y);
    steps.sort((x, y) => x - y);
    const lineStep = steps.length ? steps[Math.floor(steps.length * 0.1)] : 0;
    const sameBlock = (gap, h) => (lineStep ? gap <= Math.max(lineStep * 1.15, h * 1.05) : gap < wrapLimit(h));
    const blocks = [];
    singles.forEach((s) => {
      const b = blocks[blocks.length - 1];
      const last = b && b.lines[b.lines.length - 1];
      if (b && b.after === s.after && last.page === s.line.page && sameBlock(s.line.y - last.y, s.line.h) && fontOf(last) === fontOf(s.line)) b.lines.push(s.line);
      else blocks.push({ after: s.after, lines: [s.line] });
    });
    blocks.forEach(({ after, lines: ls }) => {
      const top = ls[0], bottom = ls[ls.length - 1];
      const idx = after ? rows.indexOf(after) : -1;
      const above = idx >= 0 ? rows[idx] : null;
      const below = rows[idx + 1] || null;
      const ma = above && meta.get(above), mb = below && meta.get(below);
      const lim = wrapLimit(top.h);
      const ga = ma && ma.page === top.page && top.y > ma.bottom ? top.y - ma.bottom : Infinity;
      const gb = mb && mb.page === bottom.page && mb.top > bottom.y ? mb.top - bottom.y : Infinity;
      const okFont = (m) => !m.font || !fontOf(top) || m.font === fontOf(top);
      const first = ls.some((l) => colOf(l.cells[0]) === 0);
      // Wrapped cell text stays inside its column; a sentence running across columns is a note, not a row.
      const fits = ls.every((l) => { const c = l.cells[0], ci = colOf(c), col = cols[ci], tol = Math.max(3, l.h * 0.8); const limit = Math.min(cols[ci + 1] ? cols[ci + 1][0] : Infinity, col[1] + Math.max(tol, (col[1] - col[0]) * 0.6)); return c.x >= col[0] - tol && c.x <= col[1] + tol && c.x + c.w <= limit + tol; });
      if (!fits) return;
      const digits = ls.some((l) => /\d/.test(l.cells[0].str));
      const canA = ga < lim && okFont(ma) && !(ma.header && (first || digits));
      const canB = gb < lim && okFont(mb) && !mb.header;
      // Wrapped text pushed onto the next page, under that page's repeated header: it belongs to the
      // last row of the page before.
      if (ma && ma.header && idx > 0 && rows.findIndex((x) => meta.get(x).header) < idx && ga < lim && !first) {
        const before = rows.slice(0, idx).reverse().find((x) => !meta.get(x).header);
        if (before && (!meta.get(before).font || meta.get(before).font === fontOf(top))) { ls.forEach((l) => placeInto(before, l)); return; }
      }
      if (canA && (!canB || ga <= gb)) { ls.forEach((l) => placeInto(above, l)); ma.bottom = bottom.y; }
      else if (canB) { ls.slice().reverse().forEach((l) => placeInto(below, l, true)); mb.top = top.y; }
      else if (ma && ma.header && ga < lim && !first && !digits) ls.forEach((l) => placeInto(above, l));
    });
    // A wrapped line that landed under a repeated page header belongs to the last row before it.
    const firstHeader = rows.find((x) => meta.get(x).header);
    rows.forEach((r, i) => {
      if (!firstHeader || r === firstHeader || !meta.get(r).header) return;
      if (r.join('\u0001') === firstHeader.join('\u0001')) return;
      if (!r.every((c, k) => c.startsWith(firstHeader[k]))) return;
      const before = rows.slice(0, i).reverse().find((x) => !meta.get(x).header);
      if (!before) return;
      r.forEach((c, k) => { const extra = c.slice(firstHeader[k].length).trim(); if (extra) before[k] = before[k] ? before[k] + ' ' + extra : extra; });
      r.splice(0, r.length, ...firstHeader);
    });

    // Header rows (no digits) that repeat on later pages are dropped.
    const seen = new Set();
    const out = rows.filter((r) => {
      const key = r.join('\u0001');
      if (/\d/.test(key)) return true;
      if (seen.has(key)) return false;
      seen.add(key); return true;
    });
    const keep = out[0].map((_, i) => out.some((r) => r[i] !== ''));
    return out.map((r) => r.filter((_, i) => keep[i]));
  }

  // Bank statements often print dates like "Nov 03" or "11/03" with the year only in the
  // statement period. Add the year so QuickBooks gets full dates.
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function addMissingYears(rows, allText) {
    const years = {};
    (allText.match(/\b(19|20)\d{2}\b/g) || []).forEach((y) => { years[y] = (years[y] || 0) + 1; });
    const list = Object.keys(years).map(Number).sort((a, b) => a - b);
    if (!list.length) return { rows, year: null };
    const late = list[list.length - 1];
    const multiYear = list.length > 1 && late - list[0] === 1;
    const monthOf = (cell) => {
      let m = cell.match(/^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})$/);
      if (m && MONTHS.includes(m[1].toLowerCase())) return MONTHS.indexOf(m[1].toLowerCase()) + 1;
      m = cell.match(/^(\d{1,2})[\/\-](\d{1,2})$/);
      return m ? -1 : 0;
    };
    let changed = false;
    const out = rows.map((r) => r.map((cell) => {
      const mo = monthOf(cell.trim());
      if (!mo) return cell;
      changed = true;
      // A Dec-Jan statement: December dates belong to the earlier year.
      const y = multiYear && mo >= 11 ? late - 1 : late;
      return mo === -1 ? cell.trim() + '/' + y : cell.trim().replace(/\.?\s+/, ' ') + ', ' + y;
    }));
    return { rows: out, year: changed ? late : null };
  }

  // ---- PDF -----------------------------------------------------------------
  let pdfjsPromise = null;
  function loadPdfjs() {
    if (!pdfjsPromise) {
      pdfjsPromise = import('/assets/vendor/pdfjs/pdf.min.mjs').then((lib) => {
        lib.GlobalWorkerOptions.workerSrc = '/assets/vendor/pdfjs/pdf.worker.min.mjs';
        return lib;
      });
    }
    return pdfjsPromise;
  }
  async function readPdf(buffer, lib) {
    const pdfjs = lib || await loadPdfjs();
    const task = pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, disableFontFace: true });
    const doc = await task.promise;
    const pages = [];
    let chars = 0;
    const maxPages = Math.min(doc.numPages, 200);
    for (let p = 1; p <= maxPages; p++) {
      const page = await doc.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const items = [];
      tc.items.forEach((it) => {
        if (!it.str) return;
        const h = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
        items.push({ str: it.str, x: it.transform[4], y: vp.height - it.transform[5], w: it.width, h, font: it.fontName });
        chars += it.str.trim().length;
      });
      pages.push(items);
    }
    await task.destroy();
    if (chars < 20) return { rows: [], scanned: true, pageCount: doc.numPages };
    const allText = pages.map((items) => items.map((i) => i.str).join(' ')).join(' ');
    const out = addMissingYears(rowsFromTextItems(pages), allText);
    return { rows: out.rows, yearAdded: out.year, scanned: false, pageCount: doc.numPages };
  }

  // ---- Word (.docx) --------------------------------------------------------
  async function readDocx(buffer, X) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const entries = X.readZipEntries(bytes);
    const xml = await X.readEntry(bytes, entries, 'word/document.xml');
    if (!xml) throw new Error('this file has no Word document inside');
    const tables = [];
    // Outer tables only; a cell's nested table text is kept as text.
    const re = /<w:tbl>|<w:tbl\b[^>]*>|<\/w:tbl>/g;
    let depth = 0, start = -1, m;
    while ((m = re.exec(xml))) {
      if (m[0] === '</w:tbl>') { depth--; if (depth === 0) tables.push(xml.slice(start, m.index)); }
      else { if (depth === 0) start = m.index; depth++; }
    }
    const textOf = (frag) => {
      const paras = [];
      frag.replace(/<w:p\b[\s\S]*?<\/w:p>/g, (p) => {
        let t = '';
        p.replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g, (mm, s) => { t += s != null ? X.unescapeXml(s) : ' '; return mm; });
        if (t.trim()) paras.push(t.trim());
        return p;
      });
      return paras.join(' ');
    };
    const parsed = tables.map((tbl) => {
      // Walk the table's tags, keeping track of nested tables so their rows stay inside their cell.
      const rows = [];
      const re2 = /<w:tbl\b[^>]*>|<\/w:tbl>|<w:tr\b[^>]*>|<\/w:tr>|<w:tc\b[^>]*>|<\/w:tc>/g;
      let depth = 0, row = null, cellStart = -1, m2;
      while ((m2 = re2.exec(tbl))) {
        const tag = m2[0];
        if (tag.startsWith('<w:tbl')) { depth++; continue; }
        if (tag === '</w:tbl>') { depth--; continue; }
        if (depth !== 1) continue;
        if (tag.startsWith('<w:tr')) row = [];
        else if (tag === '</w:tr>') { if (row) rows.push(row); row = null; }
        else if (tag.startsWith('<w:tc')) cellStart = m2.index;
        else if (tag === '</w:tc>' && row && cellStart >= 0) {
          const tc = tbl.slice(cellStart, m2.index);
          row.push(textOf(tc));
          const span = tc.match(/<w:gridSpan w:val="(\d+)"/);
          for (let k = 1; span && k < parseInt(span[1], 10); k++) row.push('');
          cellStart = -1;
        }
      }
      return rows;
    }).filter((rows) => rows.length >= 2);
    if (!parsed.length) return { rows: [], tableCount: 0 };
    parsed.sort((a, b) => b.length - a.length);
    const rows = parsed[0];
    const width = Math.max(...rows.map((r) => r.length));
    rows.forEach((r) => { while (r.length < width) r.push(''); });
    return { rows, tableCount: parsed.length };
  }

  return { kind, rowsFromTextItems, addMissingYears, readPdf, readDocx, loadPdfjs };
}));
