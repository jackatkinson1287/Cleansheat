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
        if (last && gap < Math.max(charW * 0.9, (it.h || 10) * 0.25)) {
          last.str += (gap > charW * 0.25 && !/\s$/.test(last.str) && !/^\s/.test(it.str) ? ' ' : '') + it.str;
          last.w = it.x + it.w - last.x;
        } else cells.push({ str: it.str, x: it.x, w: it.w });
      });
      line.cells = cells.map((c) => ({ str: c.str.replace(/\s+/g, ' ').trim(), x: c.x, w: c.w }));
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

    const rows = [];
    let prev = null;
    lines.forEach((l) => {
      if (l.cells.length >= 2) {
        const row = new Array(cols.length).fill('');
        l.cells.forEach((c) => { const i = colOf(c); row[i] = row[i] ? row[i] + ' ' + c.str : c.str; });
        rows.push(row); prev = { line: l, row };
      } else if (prev && prev.line.page === l.page && l.y - prev.line.y < prev.line.h * 1.7 && rows.length > 1) {
        // A wrapped second line of a description: add it to the cell above.
        const c = l.cells[0]; const i = colOf(c);
        prev.row[i] = prev.row[i] ? prev.row[i] + ' ' + c.str : c.str;
        prev.line = Object.assign({}, prev.line, { y: l.y });
      }
    });

    // Drop repeated header rows from later pages and empty columns.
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
        items.push({ str: it.str, x: it.transform[4], y: vp.height - it.transform[5], w: it.width, h });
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
      const rows = [];
      tbl.replace(/<w:tr\b[\s\S]*?<\/w:tr>/g, (tr) => {
        const row = [];
        tr.replace(/<w:tc\b[\s\S]*?<\/w:tc>/g, (tc) => {
          row.push(textOf(tc));
          const span = tc.match(/<w:gridSpan w:val="(\d+)"/);
          for (let i = 1; span && i < parseInt(span[1], 10); i++) row.push('');
          return tc;
        });
        rows.push(row);
        return tr;
      });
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
