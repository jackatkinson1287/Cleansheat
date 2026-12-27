/* Importoro: read tables out of PDF and Word (.docx) files, entirely in the browser.
   PDFs are read with pdf.js (loaded only when a PDF is dropped). */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ImportoroDocs = root.CleanSheetDocs = api; // old name kept until open branches move over
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const sig = (b, arr) => arr.every((v, i) => b[i] === v);
  function kind(bytes, name) {
    const n = (name || '').toLowerCase();
    if (sig(bytes, [0x25, 0x50, 0x44, 0x46])) return 'pdf';                         // %PDF
    if (/\.pdf$/.test(n)) return 'badpdf';                                          // named .pdf but isn't one
    if (sig(bytes, [0xff, 0xd8, 0xff]) || sig(bytes, [0x89, 0x50, 0x4e, 0x47]) ||     // JPEG, PNG
        sig(bytes, [0x47, 0x49, 0x46, 0x38]) || /\.(heic|heif|webp|jpe?g|png|gif|tiff?|bmp)$/.test(n)) return 'image';
    if (/\.docx$/.test(n)) return 'docx';
    if (/\.(doc|pages|odt|rtf)$/.test(n)) return 'otherdoc';
    return null;
  }

  const STARTS_WITH_DATE = /^(\d{1,2}[\/.-]\d{1,2}([\/.-]\d{2,4})?\*?|\d{4}-\d{1,2}-\d{1,2}|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|f[ée]v|avr|mai|mei|juin|juil|ao[uû]|mrt|okt|d[ée]c)[a-zéû]*\.? \d{1,2}(,? \d{2,4})?|\d{1,2} (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|f[ée]v|avr|mai|mei|juin|juil|ao[uû]|mrt|okt|d[ée]c)[a-zéû]*\.?( \d{2,4})?)(\s|$)/i;
  const AMOUNT_CELL = /^[-(]?\s*(?:[$£€₹]|Rs\.?|INR)?\s*-?(?:\d[\d,]*\.\d{2}|\d{1,3}(?:[ .]?\d{3})*,\d{2}(?:\s?[$€])?)\)?-?$/;
  // Which way money goes in a statement section, from its heading: 'in', 'out' or null.
  function sectionWay(text) {
    if (text.length > 70 || /^(sub)?totals?\b|summary/i.test(text)) return null;
    const into = /\b(deposits?|additions|credits|payments received|refunds?|interest (paid|earned)|money in|paid in)\b/i.test(text);
    const out = /\b(withdrawals?|subtractions|purchases|charges|checks( paid)?|cheques( paid)?|fees|debits|electronic payments|money out|paid out)\b/i.test(text);
    return into === out ? null : into ? 'in' : 'out';
  }
  // Words only a credit card statement has. Card statements list purchases as positive numbers.
  function isCardStatement(text) {
    return [/minimum payment( due)?/i, /payment due date/i, /credit (limit|line|access line)/i, /available credit/i, /cash advances?/i, /total amount due/i]
      .filter((re) => re.test(text)).length >= 2;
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
          if (last.parts || it.parts) last.parts = (last.parts || [{ str: last.str, x: last.x, w: last.w }]).concat(it.parts || [{ str: it.str, x: it.x, w: it.w }]);
        } else cells.push({ str: it.str, x: it.x, w: it.w, parts: it.parts });
      });
      // Accounting-style cells put "$" at the left edge and the number at the right: join them.
      const joined = [];
      cells.map((c) => ({ str: c.str.replace(/\s+/g, ' ').trim(), x: c.x, w: c.w, parts: c.parts })).forEach((c) => {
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
    // A summary block above the transactions ("Deposits and Additions 700.00") and total lines are laid out
    // differently, and would run two columns of the real table together.
    const firstDated = multi.findIndex((l) => STARTS_WITH_DATE.test(l.cells[0].str));
    const dated = multi.filter((l) => STARTS_WITH_DATE.test(l.cells[0].str)).length;
    const layout = dated < 3 ? multi : multi.filter((l, i) => i >= firstDated - 1 && !(l.cells.length < mode && /^(sub)?totals?\b/i.test(l.cells[0].str)));
    const tableLines = layout.filter((l) => l.cells.length >= Math.max(2, mode - 1));

    // Column boundaries are the vertical strips that no cell crosses.
    const strips = (from) => {
      const spans = [], found = [];
      from.forEach((l) => l.cells.forEach((c) => spans.push([c.x, c.x + c.w])));
      spans.sort((a, b) => a[0] - b[0]);
      spans.forEach(([a, b]) => {
        const last = found[found.length - 1];
        if (last && a <= last[1] + 3) last[1] = Math.max(last[1], b);
        else found.push([a, b]);
      });
      return found;
    };
    let cols = strips(tableLines);
    const colOf = (c) => {
      const mid = c.x + c.w / 2;
      let best = 0, bestD = Infinity;
      cols.forEach(([a, b], i) => { const d = mid < a ? a - mid : mid > b ? mid - b : 0; if (d < bestD) { bestD = d; best = i; } });
      return best;
    };
    // An address block or a summary box can run two columns of the real table together. When that happened,
    // find the columns again from the table's own header and the rows under it.
    const isHeading = (l) => l.cells.length >= 3 && l.cells.every((c) => !/\d/.test(c.str)) && l.cells.some((c) => /\bdate\b/i.test(c.str)) &&
      l.cells.some((c) => /\b(amount|debits?|credits?|withdrawals?|deposits?|paid (in|out)|balance)\b/i.test(c.str));
    lines.map((l, i) => (isHeading(l) ? i : -1)).filter((i) => i !== -1).slice(0, 5).some((headAt) => {
      const head = lines[headAt], isMoney = (c) => AMOUNT_CELL.test(c.str.replace(/\s*(CR|DR)$/i, ''));
      const ruined = (among) => new Set(head.cells.map(colOf)).size < head.cells.length ||
        among.filter((l) => l.cells.some((c) => isMoney(c) && l.cells.some((d) => d !== c && !isMoney(d) && colOf(d) === colOf(c)))).length >= 3;
      if (ruined(lines)) {
        const over = (c, h) => c.x < h.x + h.w && c.x + c.w > h.x;
        const under = lines.slice(headAt + 1).filter((l) => l.cells.length >= 2 && l.cells.some(isMoney) &&
          l.cells.every((c) => head.cells.filter((h) => over(c, h)).length < 2) &&
          (STARTS_WITH_DATE.test(l.cells[0].str) || head.cells.some((h) => Math.abs(h.x - l.cells[0].x) <= 4)));
        const before = cols;
        if (under.length >= 3) {
          cols = strips([head].concat(under));
          // "SINGAPORE" and "SG" in strips of their own, with no heading: part of the description before them.
          for (let i = cols.length - 1; i > 0; i--) {
            const mine = under.flatMap((l) => l.cells).filter((c) => colOf(c) === i);
            if (!head.cells.some((h) => colOf(h) === i) && !mine.some(isMoney)) cols.splice(i - 1, 2, [cols[i - 1][0], cols[i][1]]);
          }
          // Only the table itself has to come out right: summary boxes on other pages are laid out their own way.
          if (ruined(under)) cols = before;
          return cols !== before;
        }
      }
      return false;
    });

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
    const MONEY = /\d[\d,]*\.\d{2}\b|\d,\d{2}(?!\d)/;
    const isFooter = (l) => l.cells.some((c) => /^page\s+\d+(\s*(of|\/)\s*\d+)?($|\s)/i.test(c.str)) && l.cells.length <= 2 || (/\bpage \d+ of \d+$/i.test(l.cells[l.cells.length - 1].str) && !l.cells.some((c) => AMOUNT_CELL.test(c.str)));
    const fontOf = (l) => (l.items[0] && l.items[0].font) || '';

    const rows = [];
    const meta = new Map();  // row -> { page, top, bottom, font, firstCol }
    let way = null;          // the section we're in: money 'in' or 'out'
    let prev = null;         // { line, row, page, y, font }
    let lastData = null;     // the last row that has digits in it
    const singles = [];      // lone lines decided after all rows are known
    // A photographed header can run its labels together ("Transaction Posting Description"):
    // split such a cell word by word into the columns the words sit over.
    const pieces = (c) => {
      if (!c.parts || c.parts.length < 2) return [c];
      const out = [];
      c.parts.forEach((p) => {
        const last = out[out.length - 1];
        if (last && colOf(last) === colOf(p)) { last.str += ' ' + p.str; last.w = p.x + p.w - last.x; }
        else out.push({ str: p.str, x: p.x, w: p.w });
      });
      return out;
    };
    const placeInto = (row, l, front) => l.cells.flatMap(pieces).forEach((c) => {
      const i = colOf(c);
      row[i] = row[i] ? (front ? c.str + ' ' + row[i] : row[i] + ' ' + c.str) : c.str;
    });
    let aside = false;       // inside a table that repeats what the transactions already said
    lines.forEach((l) => {
      if (isFooter(l)) return;
      const text = l.cells.map((c) => c.str).join(' ');
      if (l.cells.length === 1 && /^(daily (ending |ledger |closing )?balances?( summary)?|balance summary|summary (by|of) checks?( number)?)$/i.test(text)) { aside = true; return; }
      if (aside && (l.cells.length === 1 ? sectionWay(text) || /\b(transactions?|activity|history|details?)\b/i.test(text) : !/\d/.test(text) && /\bdate\b/i.test(text) && /\bdescription|details\b/i.test(text))) aside = false;
      if (aside) return;
      if (l.cells.length === 1) { way = sectionWay(text) || way; singles.push({ line: l, after: prev ? prev.row : null }); return; }
      const close = prev && prev.page === l.page && l.y > prev.y && l.y - prev.y < wrapLimit(prev.line.h);
      const prevText = prev ? prev.row.join(' ') : '';
      const prevIsHeader = prev && !/\d/.test(prevText);
      const DATE = /^(\d{1,2}[\/.-]\d{1,2}([\/.-]\d{2,4})?|\d{4}-\d{1,2}-\d{1,2}|[A-Za-z]{3,9}\.? \d{1,2}(,? \d{4})?|\d{1,2} [A-Za-z]{3,9}\.?( \d{4})?)$/;
      const freshDate = DATE.test(l.cells[0].str) && colOf(l.cells[0]) === 0 && DATE.test(prev ? prev.row[0] || '' : '');
      // From a photo, a wrapped description can come out as two pieces; only a short piece under
      // the date (like "2026") counts as the rest of a split date there.
      const dateTail = fontOf(l) !== 'ocr' || (colOf(l.cells[0]) === 0 && l.cells[0].str.length <= 6);
      const cont = close && !freshDate && ((!MONEY.test(text) && MONEY.test(prevText) && dateTail) ||   // e.g. a date split over two lines
                            (!/\d/.test(text) && prevIsHeader));               // a two-line header
      if (cont) {
        placeInto(prev.row, l);
        prev = Object.assign({}, prev, { y: l.y });
        meta.get(prev.row).bottom = l.y;
        return;
      }
      // Card statements can print more about a purchase on a line of its own, with "0.00" as its amount.
      if (prev && prev.page === l.page && l.y > prev.y && l.y - prev.y < l.h * 4.5 && l.cells.length === 2 && /^[$£€]?0\.00$/.test(l.cells[1].str) && !STARTS_WITH_DATE.test(l.cells[0].str) && colOf(l.cells[0]) > 0 && STARTS_WITH_DATE.test(prev.row[0] || '') && MONEY.test(prevText)) {
        const i = colOf(l.cells[0]);
        prev.row[i] = prev.row[i] ? prev.row[i] + ' ' + l.cells[0].str : l.cells[0].str;
        return;
      }
      const row = new Array(cols.length).fill('');
      placeInto(row, l);
      rows.push(row);
      if (/\d/.test(text)) lastData = row;
      meta.set(row, { page: l.page, top: l.y, bottom: l.y, font: fontOf(l), h: l.h, header: !/\d/.test(text), way });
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
      // Photos carry no font names, so a heading can't be told apart by font. A wrapped line sits one
      // line-step from its row; a section heading has extra space around it.
      const ocr = fontOf(top) === 'ocr';
      const near = (g) => !ocr || !first || digits || ls.length > 1 || g <= Math.min(lineStep * 1.2, top.h * 1.35);
      const canA = ga < lim && near(ga) && okFont(ma) && !(ma.header && (first || digits));
      const canB = gb < lim && near(gb) && okFont(mb) && !mb.header;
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
    // Some statements (Chase, many credit unions) print every amount without a sign and only say
    // "Withdrawals" or "Deposits" above the section. Put the minus signs in.
    const moneyIn = (r) => r.map((c, i) => (AMOUNT_CELL.test(c.trim()) ? i : -1)).filter((i) => i !== -1);
    const txns = out.filter((r) => STARTS_WITH_DATE.test(r[0]) && moneyIn(r).length);
    let signed = false;
    if (txns.length && txns.every((r) => meta.get(r).way && moneyIn(r).length === 1 && !/[-(]/.test(r[moneyIn(r)[0]])) && txns.some((r) => meta.get(r).way === 'out')) {
      txns.forEach((r) => { if (meta.get(r).way === 'out') { const i = moneyIn(r)[0]; r[i] = '-' + r[i].trim(); } });
      signed = true;
    }
    // A left-aligned heading over right-aligned numbers can land in a column of its own: join the two.
    const isHead = (r) => !/\d/.test(r.join(''));
    const head = out.find(isHead);
    if (head) {
      // A branch name printed on every page may sit in either column, so go by the transactions when there are some.
      const real = out.filter((r) => STARTS_WITH_DATE.test(r[0])), body = real.length >= 3 ? real : out;
      for (let i = 0; i + 1 < head.length; i++) {
        const lone = head[i] !== '' && head[i + 1] === '' && body.every((r) => isHead(r) || r[i] === '') && out.every((r) => !isHead(r) || r[i + 1] === '');
        if (lone && out.some((r) => r[i + 1] !== '')) out.forEach((r) => { r[i] = [r[i], r[i + 1]].filter(Boolean).join(' '); r[i + 1] = ''; });
      }
    }
    const keep = out[0].map((_, i) => out.some((r) => r[i] !== ''));
    const result = out.map((r) => r.filter((_, i) => keep[i]));
    if (signed) result.signed = true;
    return result;
  }

  // Bank statements often print dates like "Nov 03" or "11/03" with the year only in the
  // statement period. Add the year so QuickBooks gets full dates.
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const OTHER_MONTHS = { fev: 1, avr: 3, mai: 4, mei: 4, juin: 5, juil: 6, aou: 7, mrt: 2, okt: 9, dez: 11 };
  const monthAt = (word) => {
    const w = word.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const k = [w.slice(0, 4), w.slice(0, 3)].find((x) => x in OTHER_MONTHS);
    return k ? OTHER_MONTHS[k] : MONTHS.indexOf(w.slice(0, 3));
  };
  function addMissingYears(rows, allText) {
    const years = {};
    (allText.match(/\b(19|20)\d{2}\b/g) || []).forEach((y) => { years[y] = (years[y] || 0) + 1; });
    // "09/01/2025 - 09/30/2025": the statement's own period. A later year can be small print ("offer ends 01/2026").
    const day = '(?:\\d{1,2}[\\/.-]\\d{1,2}[\\/.-]|[A-Za-z]{3,9}\\.? \\d{1,2},? |\\d{1,2} [A-Za-z]{3,9}\\.? )(20\\d{2})\\b';
    const period = new RegExp(day + '\\s*(?:-|–|—|to|through|thru)\\s*' + day, 'i').exec(allText.replace(/\s+/g, ' '));
    // Only when the latest year is mentioned just once: "from 1 Sep 2024 to 30 Nov 2024" can be about a fee.
    const latest = Math.max(0, ...Object.keys(years).map(Number));
    if (period && +period[2] < latest && +period[2] - +period[1] <= 1 && years[latest] === 1 && years[period[2]] >= 2) delete years[latest];
    const list = Object.keys(years).map(Number).sort((a, b) => a - b);
    if (!list.length) return { rows, year: null };
    const late = list[list.length - 1];
    const multiYear = list.length > 1 && late - list[0] === 1;
    const monthOf = (cell) => {
      let m = cell.match(/^([A-Za-zÀ-ÿ]{3,10})\.?\s+(\d{1,2})$/);
      if (m && monthAt(m[1]) !== -1) return monthAt(m[1]) + 1;
      m = cell.match(/^(\d{1,2})[\s-]?([A-Za-zÀ-ÿ]{3,10})\.?$/);           // 5 Jan
      if (m && +m[1] <= 31 && monthAt(m[2]) !== -1) return monthAt(m[2]) + 1;
      m = cell.match(/^(\d{1,2})[\/\-](\d{1,2})\*?$/);
      return m ? -1 : 0;
    };
    let changed = false;
    const out = rows.map((r) => r.map((cell) => {
      const mo = monthOf(cell.trim());
      if (!mo) return cell;
      changed = true;
      // A Dec-Jan statement: December dates belong to the earlier year.
      const y = multiYear && mo >= 11 ? late - 1 : late;
      const dm = cell.trim().match(/^(\d{1,2})[\s-]?([A-Za-zÀ-ÿ]{3,10})\.?$/);
      if (dm) return dm[1] + ' ' + MONTHS[mo - 1] + ' ' + y;
      return mo === -1 ? cell.trim().replace(/\*$/, '') + '/' + y : cell.trim().replace(/\.?\s+/, ' ') + ', ' + y;
    }));
    return { rows: out, year: changed ? late : null };
  }

  // ---- Photos and scans: text recognition, entirely in the browser --------
  // Tesseract (Apache-2.0) runs in a Web Worker from files served by this site.
  // Nothing is uploaded. The engine (~3 MB) and English data (~3 MB) load on first use.
  const OCR_BASE = '/assets/vendor/tesseract/';
  let ocrWorkerPromise = null, ocrProgress = null;
  function loadScript(src) {
    return new Promise((res, rej) => {
      if (typeof Tesseract !== 'undefined') return res();
      const el = document.createElement('script');
      el.src = src; el.onload = () => res(); el.onerror = () => rej(new Error('Could not load the text reader.'));
      document.head.appendChild(el);
    });
  }
  function getOcr() {
    if (!ocrWorkerPromise) {
      ocrWorkerPromise = loadScript(OCR_BASE + 'tesseract.min.js').then(async () => {
        const w = await Tesseract.createWorker('eng', 1, {
          workerPath: OCR_BASE + 'worker.min.js', corePath: OCR_BASE + 'core', langPath: OCR_BASE + 'lang',
          workerBlobURL: false, cacheMethod: 'none',
          logger: (m) => { if (ocrProgress && m.status === 'recognizing text') ocrProgress(m.progress); }
        });
        // Sparse-text mode finds every word in a table instead of guessing paragraphs.
        await w.setParameters({ tessedit_pageseg_mode: '11', preserve_interword_spaces: '1', user_defined_dpi: '300' });
        return w;
      }).catch((e) => { ocrWorkerPromise = null; throw e; });
    }
    return ocrWorkerPromise;
  }

  // Draw a picture onto a canvas big enough for small print to be readable.
  function toCanvas(source, w, h, across) {
    // About 2,400–2,800 pixels across reads well: small screenshots are enlarged, and big phone
    // photos are reduced so a phone doesn't run out of memory.
    const scale = across ? Math.min(3, across / Math.max(w, 1)) : w < 2400 ? Math.min(3, 2400 / Math.max(w, 1)) : Math.max(0.25, 2800 / w);
    const c = document.createElement('canvas');
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(source, 0, 0, c.width, c.height);
    return c;
  }

  // Common look-alike mistakes inside numbers: O for 0, l or I for 1, and "120z" for "12oz".
  function fixOcrWord(t) {
    // A minus sign read as a squiggle: "~18.72", "»121.63", "—48.39".
    t = t.replace(/^[~»«—–_=](?=[$£€]?\d[\d,]*\.\d{2}$)/, '-');
    // A currency sign read as a letter: "E2,225.62" or "f2,225.62" for £, "S12.50" for $.
    t = t.replace(/^([-(]?)[EfF](?=\d{1,3}(,\d{3})*\.\d{2}\)?-?$)/, '$1£').replace(/^([-(]?)S(?=\d{1,3}(,\d{3})*\.\d{2}\)?-?$)/, '$1$');
    if (/^[-(]?[$£€]?[\dOoIl,.]+\)?-?$/.test(t) && (t.match(/\d/g) || []).length >= 2) t = t.replace(/[Oo]/g, '0').replace(/[Il]/g, '1');
    return t.replace(/(\d)0z\b/g, '$1oz');
  }

  // Turn recognised words into positioned text. In sparse-text mode the reader groups
  // words into short phrases that already stop at column gaps, so each phrase is a cell.
  // A photo taken from an angle can have level rows and still lean: the left and right edges of the table drift
  // sideways down the page, and the columns run into each other. The dates mark one edge and the last figure of
  // each row the other, so the words between are moved back in proportion.
  function squareUp(lines) {
    const words = [];
    lines.forEach((l) => (l.words || []).forEach((w) => { if (w.text && w.text.trim()) words.push(w); }));
    const mid = (a) => a.slice().sort((x, y) => x - y)[Math.floor(a.length / 2)];
    const first = words.filter((w) => /^\d{1,4}[\/.-]\d{1,2}([\/.-]\d{2,4})?$/.test(w.text.trim()));
    if (first.length < 6) return;
    const x0 = mid(first.map((w) => w.l)), wide = mid(first.map((w) => w.r - w.l));
    const starts = first.filter((w) => Math.abs(w.l - x0) < wide);
    const fit = (pts, room) => {                                     // the middle of all the slopes between pairs
      const slopes = [];
      pts.forEach((p, i) => pts.slice(i + 1).forEach((q) => { if (Math.abs(q.y - p.y) > room * 3) slopes.push((q.x - p.x) / (q.y - p.y)); }));
      if (pts.length < 6 || slopes.length < 6) return null;
      const b = mid(slopes), a = mid(pts.map((p) => p.x - b * p.y));
      return mid(pts.map((p) => Math.abs(p.x - a - b * p.y))) < room * 0.4 && Math.abs(b) < 0.2 ? (y) => a + b * y : null;
    };
    const high = mid(starts.map((w) => w.bbox.y1 - w.bbox.y0)) || 1;
    const left = fit(starts.map((w) => ({ x: w.l, y: w.bbox.y1 })), high);
    const ends = starts.map((s) => words.filter((w) => Math.abs(w.bbox.y1 - s.bbox.y1) < high * 0.6 && /\d/.test(w.text)).reduce((m, w) => (w.r > m.r ? w : m), s)).filter((w) => !starts.includes(w));
    const right = fit(ends.map((w) => ({ x: w.r, y: w.bbox.y1 })), high);
    if (!left || !right) return;
    const top = Math.min(...starts.map((w) => w.bbox.y1)), end = Math.max(...starts.map((w) => w.bbox.y1)), y0 = (top + end) / 2;
    const drift = Math.max(Math.abs(left(top) - left(end)), Math.abs(right(top) - right(end)));
    if (drift < high * 0.5) return;
    words.forEach((w) => {
      const y = w.bbox.y1, L = left(y), k = (right(y0) - left(y0)) / (right(y) - L);
      if (!(k > 0.5 && k < 2)) return;
      w.l = left(y0) + (w.l - L) * k; w.r = left(y0) + (w.r - L) * k;
    });
  }

  // Typewriter print leaves so much room around a point or comma that one figure comes back in pieces that look
  // like columns of their own: "-91" and "72", or "1," and "210" and "40". Put them back together. Two digits on
  // their own are only taken for cents where the same column also shows ".00", or "03", which no quantity does.
  function joinFigures(items) {
    const after = (a) => items.filter((b) => b !== a && Math.abs(b.y - a.y) < a.h * 0.45 && b.x >= a.x + a.w - 2 && b.x - a.x - a.w < a.h * 0.95).sort((p, q) => p.x - q.x)[0];
    const join = (a, b, mark) => { a.str += mark + b.str; a.w = b.x + b.w - a.x; a.parts = undefined; items.splice(items.indexOf(b), 1); };
    items.slice().forEach((a) => {
      const b = items.includes(a) && /^[-(+]?[$£€]?\d{1,3}(,\d{3})*,$/.test(a.str) && after(a);
      if (b && /^\d{3}(,\d{3})*(\.(\d{2}[-)]?)?)?$/.test(b.str)) join(a, b, '');
    });
    const pairs = [];
    items.forEach((a) => {
      const b = /^[-(+]?[$£€]?(\d+|\d{1,3}(,\d{3})+)\.?$/.test(a.str) && after(a);
      if (b && /^\d{2}[-)]?$/.test(b.str)) pairs.push([a, b]);
    });
    pairs.map(([a, b]) => {
      const column = items.filter((i) => Math.abs(i.x + i.w - b.x - b.w) < b.h * 0.6 && /^[-(+]?[$£€]?\d[\d.,]*[-)]?$/.test(i.str));
      return /\.$/.test(a.str) || (column.length >= 3 && column.every((i) => /(^|[.])\d{2}[-)]?$/.test(i.str)) && column.some((i) => /\.\d{2}[-)]?$|^0\d/.test(i.str)));
    }).forEach((yes, i) => { if (yes) join(pairs[i][0], pairs[i][1], /\.$/.test(pairs[i][0].str) ? '' : '.'); });
    return items;
  }

  function itemsFromOcr(data) {
    const lines = [];
    (data.blocks || []).forEach((b) => (b.paragraphs || []).forEach((p) => (p.lines || []).forEach((l) => lines.push(l))));
    const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
    // Straighten the page. A phone held at an angle makes the tilt change from top to bottom
    // (keystone), so fit the tilt as a straight line over the height of the page.
    const pts = lines.filter((l) => l.baseline && l.baseline.x1 - l.baseline.x0 > 150)
      .map((l) => ({ y: (l.baseline.y0 + l.baseline.y1) / 2, s: (l.baseline.y1 - l.baseline.y0) / (l.baseline.x1 - l.baseline.x0) }))
      .filter((p) => Math.abs(p.s) < 0.1);
    const s0 = med(pts.map((p) => p.s));
    let tiltAt = () => s0;
    if (pts.length >= 6) {
      const my = pts.reduce((a, p) => a + p.y, 0) / pts.length, ms = pts.reduce((a, p) => a + p.s, 0) / pts.length;
      const vy = pts.reduce((a, p) => a + (p.y - my) ** 2, 0);
      if (vy > 0) {
        const b = pts.reduce((a, p) => a + (p.y - my) * (p.s - ms), 0) / vy;
        const a = ms - b * my;
        // Keep the fit only when it explains the tilts better than one tilt for the whole page.
        const errFit = pts.reduce((e, p) => e + Math.abs(a + b * p.y - p.s), 0), errOne = pts.reduce((e, p) => e + Math.abs(s0 - p.s), 0);
        if (errFit < errOne * 0.8) tiltAt = (y) => a + b * y;
      }
    }
    // Gutters: vertical strips of the page that (almost) no word crosses. When columns sit only a
    // space apart, the reader runs them together; a gutter between two words splits them again.
    let maxX = 0;
    // Measured on the straightened page: on a tilted photo the raw columns drift sideways and hide the gutters.
    const shift = (w) => tiltAt(w.bbox.y1) * w.bbox.y1;
    lines.forEach((l) => (l.words || []).forEach((w) => { const d = shift(w); w.l = w.bbox.x0 + d; w.r = w.bbox.x1 + d; }));
    squareUp(lines);
    lines.forEach((l) => (l.words || []).forEach((w) => { maxX = Math.max(maxX, w.r); }));
    const cover = new Uint16Array(Math.ceil(maxX) + 2);
    let nLines = 0;
    lines.forEach((l) => {
      const ws = (l.words || []).filter((w) => w.text && w.text.trim());
      if (ws.length) nLines++;
      ws.forEach((w) => { for (let x = Math.max(0, Math.floor(w.l)); x < Math.ceil(w.r); x++) cover[x]++; });
    });
    const thr = Math.max(1, Math.round(nLines * 0.03));
    // Column left edges: x positions where many words start.
    const allWords = [];
    lines.forEach((l) => (l.words || []).forEach((w) => { if (w.text && w.text.trim()) allWords.push(w); }));
    const startsNear = (x, tol) => allWords.reduce((n, w) => n + (Math.abs(w.l - x) <= tol ? 1 : 0), 0);
    const endsNear = (x, tol) => allWords.reduce((n, w) => n + (Math.abs(w.r - x) <= tol ? 1 : 0), 0);
    const firstStarts = lines.map((l) => (l.words || []).find((w) => w.text && w.text.trim())).filter(Boolean);
    const leftEdge = firstStarts.length ? Math.min(...firstStarts.map((w) => w.l)) : 0;
    const rowsGuess = Math.max(1, startsNear(leftEdge, 12));
    const gutterBetween = (a, b, minW) => {
      let run = 0;
      for (let x = Math.max(0, Math.ceil(a.r)); x < Math.floor(b.l); x++) { run = cover[x] <= thr ? run + 1 : 0; if (run >= minW) return true; }
      return false;
    };
    const items = [], unsure = [];
    lines.forEach((l) => {
      const words = (l.words || []).filter((w) => w.text && w.text.trim());
      if (!words.length) return;
      const rh = (l.rowAttributes && l.rowAttributes.rowHeight) || med(words.map((w) => w.bbox.y1 - w.bbox.y0)) / 0.8;
      const h = Math.max(6, rh * 1.1);
      // Split the phrase at table rules ("|") and at gaps wider than a normal word space.
      const groups = [];
      let cur = [];
      words.forEach((w, i) => {
        const t = w.text.trim();
        if (/^[|¦]+$/.test(t)) { if (cur.length) groups.push(cur); cur = []; return; }
        const prev = cur[cur.length - 1];
        if (prev && (w.bbox.x0 - prev.bbox.x1 > rh * 1.1 || (nLines >= 8 && gutterBetween(prev, w, Math.max(2, rh * 0.3)) && Math.max(startsNear(w.l, rh * 0.4), endsNear(prev.r, rh * 0.4)) >= Math.max(4, rowsGuess * 0.25)))) { groups.push(cur); cur = []; }
        cur.push(w);
      });
      if (cur.length) groups.push(cur);
      groups.forEach((g) => {
        g.forEach((w) => { w.text = fixOcrWord(w.text.trim().replace(/^[|]+|[|]+$/g, '')); });
        const str = g.map((w) => w.text).filter(Boolean).join(' ');
        if (!str) return;
        const x = g[0].bbox.x0, end = g[g.length - 1], base = med(g.map((w) => w.bbox.y1)), slope = tiltAt(base);
        const parts = g.length > 1 ? g.map((w) => ({ str: w.text, x: w.l, w: w.r - w.l })).filter((p) => p.str && !/^[|]+$/.test(p.str)) : undefined;
        items.push({ str, x: g[0].l, y: base - slope * x, w: end.r - g[0].l, h, font: 'ocr', parts });
        g.forEach((w) => { if (w.confidence < 75 && /\d/.test(w.text)) unsure.push(w.text.replace(/[^\d]/g, '')); });
      });
    });
    return { items: joinFigures(items), unsure, text: data.text || '' };
  }

  // Even out lighting (shadows, a phone's flash falloff) so dark corners don't swallow the print:
  // divide each pixel by a blurred copy of the page, then stretch the contrast.
  function flatten(c) {
    if (typeof self !== 'undefined' && self.OCR_NO_FLATTEN) return c;
    const w = c.width, h = c.height, g = c.getContext('2d', { willReadFrequently: true });
    // Blur by shrinking the page to a small thumbnail and stretching it back: this works in every
    // browser (canvas "filter" is missing in older Safari).
    const sw = Math.max(8, Math.round(w / 48)), sh = Math.max(8, Math.round(h / 48));
    const small = document.createElement('canvas'); small.width = sw; small.height = sh;
    const sc = small.getContext('2d'); sc.imageSmoothingQuality = 'high'; sc.drawImage(c, 0, 0, sw, sh);
    // Ink is dark: take the brightest of each pixel's neighbours so text doesn't darken the background.
    const sd = sc.getImageData(0, 0, sw, sh), sp = sd.data, mx = new Uint8ClampedArray(sp.length);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      let m = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const yy = Math.min(sh - 1, Math.max(0, y + dy)), xx = Math.min(sw - 1, Math.max(0, x + dx));
        const k = (yy * sw + xx) * 4, v = 0.299 * sp[k] + 0.587 * sp[k + 1] + 0.114 * sp[k + 2];
        if (v > m) m = v;
      }
      const k = (y * sw + x) * 4; mx[k] = mx[k + 1] = mx[k + 2] = m; mx[k + 3] = 255;
    }
    sc.putImageData(new ImageData(mx, sw, sh), 0, 0);
    const bg = document.createElement('canvas'); bg.width = w; bg.height = h;
    const bgc = bg.getContext('2d', { willReadFrequently: true });
    bgc.imageSmoothingQuality = 'high';
    bgc.drawImage(small, 0, 0, w, h);
    const a = g.getImageData(0, 0, w, h), b = bgc.getImageData(0, 0, w, h).data, d = a.data;
    for (let i = 0; i < d.length; i += 4) {
      const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const by = Math.max(40, 0.299 * b[i] + 0.587 * b[i + 1] + 0.114 * b[i + 2]);
      let v = Math.min(1, y / by);
      v = Math.max(0, Math.min(255, (v - 0.35) / 0.55 * 255));
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    g.putImageData(a, 0, 0);
    small.width = small.height = bg.width = bg.height = 0;
    return c;
  }

  // Typewriter print leaves so much room around the point that it's read as a gap ("180 76", "90. 71"), and on
  // a poor scan a thousands comma is read as a point ("2.526.09"). Only cells in a column of amounts are mended.
  const LOOSE_MONEY = /^([-(+]?\s?[$£€]?\s?)(\d{1,3}(?:\s?[.,\s]\s?\d{3})+|\d+)\s?[.,\s]\s?(\d{2})(\)|-|\s?CR|\s?DR)?$/i;
  const SOUND_MONEY = /^[-(+]?\s?[$£€]?\s?(\d+([.,]\d{2})?|\d{1,3}(,\d{3})+(\.\d{2})?|\d{1,3}(\.\d{3})+(,\d{2})?|\d{1,3}( \d{3})+([.,]\d{2})?)(\)|-|\s?CR|\s?DR)?$/i;
  function mendMoney(rows) {
    const wide = rows.reduce((n, r) => Math.max(n, r.length), 0);
    for (let c = 0; c < wide; c++) {
      const cells = rows.map((r) => String(r[c] || '').trim()).filter((v) => /\d/.test(v));
      const money = cells.filter((v) => LOOSE_MONEY.test(v)).length;
      if (money < 3 || money < cells.length * 0.6) continue;
      // 1.234,56 or 1,234.56: whichever way the rest of the column is written.
      const comma = cells.filter((v) => /(^\D*|\.)\d{1,3},\d{2}\D*$/.test(v)).length > cells.filter((v) => /(^\D*|,)\d{1,3}\.\d{2}\D*$/.test(v)).length;
      rows.forEach((r) => {
        const v = String(r[c] || '').trim(), m = LOOSE_MONEY.exec(v);
        if (!m || SOUND_MONEY.test(v)) return;
        r[c] = m[1].replace(/\s/g, '') + m[2].replace(/[.,\s]+/g, comma ? '.' : ',') + (comma ? ',' : '.') + m[3] + (m[4] || '');
      });
    }
    return rows;
  }
  // The general reader knows when it's guessing: on faint and faxed pages it is unsure of half the figures.
  function guessing(data) {
    const all = [];
    (data.blocks || []).forEach((b) => (b.paragraphs || []).forEach((p) => (p.lines || []).forEach((l) => all.push(...(l.words || [])))));
    const figures = all.filter((w) => /\d/.test(w.text));
    if (all.length < 8 || !figures.length) return true;
    return figures.filter((w) => w.confidence < 75).length > figures.length * 0.2 || all.reduce((t, w) => t + w.confidence, 0) / all.length < 82;
  }
  // getPage(i) returns a canvas for page i. Pages are drawn and read one at a time and then let go,
  // so a long scan doesn't run a phone out of memory.
  async function ocrPages(count, getPage, onProgress) {
    const worker = await getOcr();
    const pages = [], unsure = [];
    let text = '', words = 0;
    for (let i = 0; i < count; i++) {
      ocrProgress = (p) => onProgress && onProgress((i + p) / count);
      let canvas = await getPage(i), copy = null;
      try { copy = await createImageBitmap(canvas); } catch (e) { /* no second reading then */ }
      let { data } = await worker.recognize(flatten(canvas), { rotateAuto: true }, { blocks: true, text: true });
      if (copy && guessing(data)) {
        try {
          const page = await readReceipt(copy, ocrProgress, true);
          if (page.lines.length) data = { blocks: [{ paragraphs: [{ lines: page.lines }] }], text: page.text };
        } catch (e) { /* an older browser: keep the first reading */ }
      } else if (copy) copy.close();
      canvas.width = canvas.height = 0; canvas = null;
      const r = itemsFromOcr(data);
      pages.push(r.items); unsure.push(...r.unsure); text += ' ' + r.text; words += r.items.length;
    }
    ocrProgress = null;
    if (words < 8) return { rows: [], unreadable: true };
    const table = mendMoney(rowsFromTextItems(pages)), out = addMissingYears(table, text);
    return { rows: out.rows, signed: !!table.signed, card: isCardStatement(text), yearAdded: out.year, unsure: [...new Set(unsure)].filter((d) => d.length >= 2), figures: moneyFigures(text), ocr: true };
  }

  async function readImage(blob, onProgress) {
    let bmp;
    try { bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
    catch (e) {
      try {
        const url = URL.createObjectURL(blob);
        const img = new Image(); img.src = url; await img.decode(); URL.revokeObjectURL(url);
        bmp = img;
      } catch (e2) { return { rows: [], undecodable: true }; }
    }
    const canvas = toCanvas(bmp, bmp.width || bmp.naturalWidth, bmp.height || bmp.naturalHeight);
    if (bmp.close) bmp.close();
    return ocrPages(1, async () => canvas, onProgress);
  }

  async function readScannedPdf(buffer, onProgress, lib) {
    const pdfjs = lib || await loadPdfjs();
    const task = pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, disableFontFace: true });
    const doc = await task.promise;
    const n = Math.min(doc.numPages, 30);
    let out;
    try {
      out = await ocrPages(n, async (i) => {
        const page = await doc.getPage(i + 1);
        const vp1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: Math.min(4, 2400 / vp1.width) });
        const c = document.createElement('canvas');
        c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: g, viewport: vp }).promise;
        page.cleanup();
        return c;
      }, onProgress);
    } finally { await task.destroy(); }
    out.pageCount = doc.numPages; out.pagesRead = n;
    return out;
  }

  /* The words on a receipt, line by line, from a photo or a PDF. Nothing is turned into a table.
     clear(text) says whether a photo was read well enough. If not, it's read a second way, and both
     readings are answered with a form feed between them. */
  // The receipt reader is far better on till receipts than the general one, and works in the background.
  let receiptWorker = null, receiptJob = 0;
  function readReceipt(img, onProgress, page) {
    return new Promise((resolve, reject) => {
      if (!receiptWorker) receiptWorker = new Worker('/assets/receipt-reader.js');
      const w = receiptWorker, id = ++receiptJob;
      const stop = (e) => { w.terminate(); if (receiptWorker === w) receiptWorker = null; reject(e); };
      w.onerror = (e) => { e.preventDefault(); stop(new Error(e.message || 'receipt reader')); };
      w.onmessage = ({ data }) => {
        if (data.id !== id) return;
        if (data.error) stop(new Error(data.error));
        else if (data.text !== undefined) resolve(page ? data : data.text);
        else if (onProgress) onProgress(data.progress);
      };
      w.postMessage({ id, img, page }, [img]);
    });
  }
  /* clear(text): whether the text has all that's needed. If not, the photo is read again in other ways,
     and the readings come back with a form feed between them. */
  async function readText(bytes, type, onProgress, clear) {
    const read = async (canvas, mode, even) => {
      const worker = await getOcr();
      ocrProgress = (p) => onProgress && onProgress(p);
      const c = even === false ? canvas : flatten(canvas);
      // Whole lines, so "TOTAL" and its figure stay together. Statements need the sparse mode back afterwards.
      await worker.setParameters({ tessedit_pageseg_mode: mode || '6' });
      try { return (await worker.recognize(c, { rotateAuto: true }, { text: true })).data.text || ''; }
      finally { await worker.setParameters({ tessedit_pageseg_mode: '11' }); ocrProgress = null; c.width = c.height = 0; }
    };
    if (type !== 'pdf') {
      const bmp = await createImageBitmap(new Blob([bytes]), { imageOrientation: 'from-image' });
      try {
        let text = '';
        try { text = await readReceipt(await createImageBitmap(bmp), onProgress); } catch (e) { /* an older browser: use the general reader */ }
        if (text && (!clear || clear(text))) return text;
        // Receipt print is large, so a smaller picture reads as well and much faster. Without the receipt
        // reader, the photo is read up to three ways: smaller, as it is, and allowing for columns.
        for (const [mode, across, even] of text ? [['6', 1400]] : [['6', 1400], ['6', 1800, false], ['4', 0, false]]) {
          text += (text ? '\f' : '') + await read(toCanvas(bmp, bmp.width, bmp.height, across), mode, even);
          if (!clear || clear(text)) break;
        }
        return text;
      } finally { bmp.close(); }
    }
    const pdfjs = await loadPdfjs();
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, disableFontFace: true });
    try {
      const doc = await task.promise, out = [];
      for (let p = 1; p <= Math.min(doc.numPages, 3); p++) {
        const page = await doc.getPage(p), lines = new Map();
        upright((await page.getTextContent()).items).forEach((it) => {
          if (!it.str.trim()) return;
          const y = Math.round(it.transform[5] / 4);
          const at = [y, y - 1, y + 1].find((k) => lines.has(k));
          if (at === undefined) lines.set(y, [it]); else lines.get(at).push(it);
        });
        const text = [...lines.entries()].sort((a, b) => b[0] - a[0]).map((l) => l[1].sort((a, b) => a.transform[4] - b.transform[4]).map((i) => i.str).join(' ')).join('\n');
        if (text.replace(/\s/g, '').length > 20) out.push(text);
        else {
          const vp = page.getViewport({ scale: Math.min(4, 1600 / page.getViewport({ scale: 1 }).width) }), c = document.createElement('canvas');
          c.width = Math.round(vp.width); c.height = Math.round(vp.height);
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
          await page.render({ canvasContext: g, viewport: vp }).promise;
          try { out.push(await readReceipt(await createImageBitmap(c), onProgress) || await read(c)); } catch (e) { out.push(await read(c)); }
        }
      }
      return out.join('\n');
    } finally { await task.destroy(); }
  }

  // Every money figure printed in the document, so totals can be checked against the rows.
  function moneyFigures(text) {
    const out = new Set();
    (text.match(/\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2}/g) || []).forEach((m) => out.add(Math.round(parseFloat(m.replace(/,/g, '')) * 100)));
    return [...out];
  }

  // ---- PDF -----------------------------------------------------------------
  let pdfjsPromise = null;
  function loadPdfjs() {
    if (!pdfjsPromise) {
      // The modern build needs very recent browsers (Promise.try, Math.sumPrecise). Older Safari,
      // Firefox and Chrome get the legacy build, which brings its own polyfills.
      const modern = typeof Promise.try === 'function' && typeof Math.sumPrecise === 'function' && typeof Promise.withResolvers === 'function';
      const dir = '/assets/vendor/pdfjs/' + (modern && !(typeof self !== 'undefined' && self.PDF_LEGACY) ? '' : 'legacy/');
      pdfjsPromise = import(dir + 'pdf.min.mjs').then((lib) => {
        lib.GlobalWorkerOptions.workerSrc = dir + 'pdf.worker.min.mjs';
        return lib;
      });
    }
    return pdfjsPromise;
  }
  // "SAMPLE" or "COPY" printed slantwise across a page would land in the middle of the transactions. Leave such
  // text out, unless the page itself is turned and most of its text runs that way.
  function upright(items) {
    const size = (list) => list.reduce((n, it) => n + (it.str || '').trim().length, 0);
    const level = items.filter((it) => Math.abs(it.transform[1]) <= Math.abs(it.transform[0]) * 0.05);
    return size(level) > size(items) / 2 ? level : items;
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
      upright(tc.items).forEach((it) => {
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
    const table = rowsFromTextItems(pages), out = addMissingYears(table, allText);
    return { rows: out.rows, signed: !!table.signed, card: isCardStatement(allText), yearAdded: out.year, scanned: false, pageCount: doc.numPages, pagesRead: maxPages, figures: moneyFigures(allText) };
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

  return { kind, moneyFigures, rowsFromTextItems, addMissingYears, readPdf, readDocx, loadPdfjs, readImage, readScannedPdf, readText, itemsFromOcr };
}));
