/* Importoro: a small, dependency-free reader for Excel .xlsx files.
   Reads the fullest worksheet into rows of text, entirely in the browser. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ImportoroXlsx = root.CleanSheetXlsx = api; // old name kept until open branches move over
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function isZip(bytes) { return bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04; }
  function isOldExcel(bytes) { return bytes.length > 8 && bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0; }

  // ---- ZIP ----------------------------------------------------------------
  function readZipEntries(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('not a valid Excel file');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const entries = {};
    const dec = new TextDecoder();
    for (let n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true), extraLen = dv.getUint16(p + 30, true), commentLen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      entries[name] = { method, csize, local };
      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }
  async function inflate(data) {
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function readEntry(bytes, entries, name) {
    const e = entries[name];
    if (!e) return null;
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const start = e.local + 30 + dv.getUint16(e.local + 26, true) + dv.getUint16(e.local + 28, true);
    const data = bytes.subarray(start, start + e.csize);
    const out = e.method === 0 ? data : e.method === 8 ? await inflate(data) : null;
    if (!out) throw new Error('unsupported compression in Excel file');
    return new TextDecoder().decode(out);
  }

  // ---- XML helpers ---------------------------------------------------------
  function unescapeXml(s) {
    return s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (m, e) => {
      if (e === 'lt') return '<'; if (e === 'gt') return '>'; if (e === 'amp') return '&';
      if (e === 'quot') return '"'; if (e === 'apos') return "'";
      return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    }).replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
  }
  function attr(tag, name) {
    const m = tag.match(new RegExp('\\s' + name + '="([^"]*)"'));
    return m ? unescapeXml(m[1]) : null;
  }
  function textRuns(xml) {
    // Joins every <t> in a string item, skipping phonetic hints (<rPh>).
    const clean = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
    let out = '';
    clean.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, (m, t) => { out += unescapeXml(t); return m; });
    return out;
  }

  // ---- Dates ---------------------------------------------------------------
  const DATE_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);
  function dateStyles(stylesXml) {
    const out = [];
    if (!stylesXml) return out;
    const custom = {};
    stylesXml.replace(/<numFmt\b[^>]*>/g, (tag) => { custom[attr(tag, 'numFmtId')] = attr(tag, 'formatCode') || ''; return tag; });
    const xfs = (stylesXml.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/) || [''])[0];
    xfs.replace(/<xf\b[^>]*>/g, (tag) => {
      const id = parseInt(attr(tag, 'numFmtId') || '0', 10);
      let isDate = DATE_IDS.has(id);
      if (!isDate && custom[id] != null) {
        const f = custom[id].replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
        isDate = /[dy]/i.test(f) || (/m/i.test(f) && !/[#0?]/.test(f));
      }
      out.push(isDate);
      return tag;
    });
    return out;
  }
  function serialToDate(serial, date1904) {
    const days = Math.floor(serial) + (date1904 ? 1462 : 0);
    const ms = Math.round((days - 25569) * 86400000);
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  function cleanNumber(v) {
    const n = Number(v);
    if (!isFinite(n)) return v;
    const s = String(Number(n.toPrecision(15)));
    return /e/i.test(s) ? v : s;
  }

  function colIndex(ref) {
    const letters = (ref.match(/^[A-Z]+/) || ['A'])[0];
    let n = 0;
    for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  // ---- Main ----------------------------------------------------------------
  async function readXlsx(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const entries = readZipEntries(bytes);
    const wb = await readEntry(bytes, entries, 'xl/workbook.xml');
    if (!wb) throw new Error('this file has no Excel workbook inside');
    const date1904 = /<workbookPr\b[^>]*date1904="(1|true)"/.test(wb);
    const sheets = [];
    wb.replace(/<sheet\b[^>]*>/g, (tag) => { sheets.push({ name: attr(tag, 'name'), rid: attr(tag, 'r:id'), state: attr(tag, 'state') }); return tag; });
    const shared = [];
    const ss = await readEntry(bytes, entries, 'xl/sharedStrings.xml');
    if (ss) ss.replace(/<si>([\s\S]*?)<\/si>|<si\/>/g, (m, inner) => { shared.push(inner ? textRuns(inner) : ''); return m; });
    const isDateStyle = dateStyles(await readEntry(bytes, entries, 'xl/styles.xml'));

    const rels = await readEntry(bytes, entries, 'xl/_rels/workbook.xml.rels');
    const targets = {};
    if (rels) rels.replace(/<Relationship\b[^>]*>/g, (tag) => {
      const t = attr(tag, 'Target');
      targets[attr(tag, 'Id')] = t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, '');
      return tag;
    });
    const visible = sheets.filter((s) => !s.state || s.state === 'visible');
    const candidates = (visible.length ? visible : sheets).slice(0, 25);
    if (!candidates.length) candidates.push({ name: 'Sheet1', rid: null });

    function parseSheet(sheetXml) {
      const rows = [];
      const data = (sheetXml.match(/<sheetData\b[^>]*>([\s\S]*?)<\/sheetData>/) || ['', ''])[1];
      let width = 0;
      data.replace(/<row\b([^>]*)(?:\/>|>([\s\S]*?)<\/row>)/g, (m, rowAttrs, inner) => {
        const rNum = parseInt(attr(rowAttrs, 'r') || String(rows.length + 1), 10);
        while (rows.length < rNum - 1) rows.push([]);
        const row = [];
        (inner || '').replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (cm, cAttrs, cInner) => {
          const ref = attr(cAttrs, 'r');
          const idx = ref ? colIndex(ref) : row.length;
          const t = attr(cAttrs, 't');
          const s = parseInt(attr(cAttrs, 's') || '0', 10);
          const vMatch = (cInner || '').match(/<v>([\s\S]*?)<\/v>/);
          const v = vMatch ? unescapeXml(vMatch[1]) : '';
          let out = '';
          if (t === 's') out = shared[parseInt(v, 10)] || '';
          else if (t === 'inlineStr') out = textRuns(cInner || '');
          else if (t === 'str' || t === 'e') out = v;
          else if (t === 'b') out = v === '1' ? 'TRUE' : 'FALSE';
          else if (v !== '') out = isDateStyle[s] ? serialToDate(Number(v), date1904) : cleanNumber(v);
          while (row.length < idx) row.push('');
          row[idx] = out;
          return cm;
        });
        width = Math.max(width, row.length);
        rows.push(row);
        return m;
      });
      while (rows.length && rows[rows.length - 1].every((c) => c === '')) rows.pop();
      rows.forEach((r) => { while (r.length < width) r.push(''); });
      return rows;
    }

    // Use the sheet with the most filled-in cells: exports often put notes or a cover sheet first.
    let best = null;
    for (let i = 0; i < candidates.length; i++) {
      const sh = candidates[i];
      const path = (sh.rid && targets[sh.rid]) || 'xl/worksheets/sheet' + (i + 1) + '.xml';
      const xml = await readEntry(bytes, entries, path);
      if (!xml) continue;
      const rows = parseSheet(xml);
      const filled = rows.reduce((n, r) => n + r.filter((c) => c !== '').length, 0);
      if (!best || filled > best.filled) best = { rows, filled, sheet: sh, index: i };
    }
    if (!best) throw new Error('could not find the first sheet');
    const first = best.sheet, rows = best.rows;
    return { rows, sheetName: first ? first.name : 'Sheet1', sheetCount: sheets.length, sheetIndex: best.index };
  }

  return { readXlsx, isZip, isOldExcel, readZipEntries, readEntry, unescapeXml };
}));
