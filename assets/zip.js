/* Importoro: a tiny zip writer for downloading several cleaned files at once. Files are stored
   uncompressed (CSV files are small), which every unzip tool, Windows and macOS included, opens.
   makeZip([{ name, text }], date?) returns a Uint8Array. Runs in the browser; nothing is sent anywhere. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ImportoroZip = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  function makeZip(files, date) {
    const enc = new TextEncoder(), d = date || new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const used = new Set(), locals = [], centrals = [];
    let offset = 0;
    for (const f of files) {
      // Two statements can share a name: number the repeats rather than overwrite one.
      let name = f.name, n = 2;
      const dot = name.lastIndexOf('.');
      while (used.has(name.toLowerCase())) name = (dot > 0 ? f.name.slice(0, dot) : f.name) + ' (' + n++ + ')' + (dot > 0 ? f.name.slice(dot) : '');
      used.add(name.toLowerCase());
      const nb = enc.encode(name), data = typeof f.text === 'string' ? enc.encode(f.text) : f.text, crc = crc32(data);
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, dosTime, true); lh.setUint16(12, dosDate, true); lh.setUint32(14, crc, true);
      lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nb.length, true); lh.setUint16(28, 0, true);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, dosTime, true); ch.setUint16(14, dosDate, true); ch.setUint32(16, crc, true);
      ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nb.length, true);
      ch.setUint32(42, offset, true);
      locals.push(new Uint8Array(lh.buffer), nb, data);
      centrals.push(new Uint8Array(ch.buffer), nb);
      offset += 30 + nb.length + data.length;
    }
    const cdSize = centrals.reduce((s, b) => s + b.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    const parts = locals.concat(centrals, [new Uint8Array(end.buffer)]);
    const out = new Uint8Array(parts.reduce((s, b) => s + b.length, 0));
    let p = 0; for (const b of parts) { out.set(b, p); p += b.length; }
    return out;
  }
  return { makeZip, crc32 };
}));
