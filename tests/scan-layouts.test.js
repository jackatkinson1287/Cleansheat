// Reads every photo and scanned PDF in tests/fixtures/scan with in-browser text recognition and
// checks each cleaned row against the known answer. Dates and amounts must match exactly;
// descriptions may differ by a few characters (for example "****" read as "***").
// Run with: node --test tests/scan-layouts.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');

let chromium;
try { ({ chromium } = require('playwright')); } catch (e) {
  try { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); } catch (e2) { chromium = null; }
}
const ROOT = path.join(__dirname, '..');
const FX = path.join(__dirname, 'fixtures', 'scan');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };

test('Photos and scans: every row matches the known answer', { skip: !chromium && 'Playwright not installed', timeout: 600000 }, async (t) => {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]) === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined) });
  try {
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    for (const f of fs.readdirSync(FX).filter((x) => x.endsWith('.json')).sort()) {
      const meta = JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'));
      await t.test(meta.name, async () => {
        const b64 = fs.readFileSync(path.join(FX, meta.file)).toString('base64');
        const res = await page.evaluate(async ([b64, meta]) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const pdf = meta.file.endsWith('.pdf') ? await CleanSheetDocs.readScannedPdf(bytes) : await CleanSheetDocs.readImage(new Blob([bytes]));
          const r = CleanSheet.cleanCsv(CleanSheet.serializeCSV(pdf.rows), { preset: meta.preset, dateFormat: meta.dateFormat || 'MDY', qbLayout: '3', repairAmounts: true });
          return { rows: r.rows, warnings: r.stats.warnings, bc: r.stats.balanceCheck };
        }, [b64, meta]);
        // Card statements keep the sign printed on the statement (charges positive).
        let expect = meta.expect || meta.expectShopify;
        if (meta.source.startsWith('d-')) expect = expect.map(([d, s, a]) => [d, s, (-parseFloat(a)).toFixed(2)]);
        const got = res.rows.map((r) => r.slice(0, meta.preset === 'shopify' ? 5 : 3));
        assert.equal(got.length, expect.length, 'row count');
        const dist = (a, b) => { const d = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const q = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; } } return d[b.length]; };
        got.forEach((row, i) => row.forEach((cell, k) => {
          const want = expect[i][k];
          const isText = meta.preset === 'shopify' ? k === 0 : k === 1;
          if (isText) assert.ok(dist(cell, want) <= Math.max(4, want.length * 0.06), `row ${i + 1} text: ${cell} vs ${want}`);
          else assert.equal(cell, want, `row ${i + 1} column ${k + 1}`);
        }));
        assert.deepEqual(res.warnings, []);
        if (res.bc) assert.deepEqual(res.bc.bad, [], 'every amount agrees with the running balance');
      });
    }
  } finally {
    await browser.close();
    server.close();
  }
});
