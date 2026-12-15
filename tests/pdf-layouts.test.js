// Reads every PDF in tests/fixtures/pdf in a real Chrome and checks each cleaned row
// against the known answer in the matching .json file. Run with: node --test tests/pdf-layouts.test.js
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
const FX = path.join(__dirname, 'fixtures', 'pdf');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };

test('PDF layouts: every row matches the known answer', { skip: !chromium && 'Playwright not installed', timeout: 180000 }, async (t) => {
  const server = http.createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]) === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined) });
  try {
    // Run every layout with the modern PDF reader and with the legacy one older browsers get.
    for (const legacy of [false, true]) {
    const page = await browser.newPage();
    if (legacy) await page.addInitScript(() => { self.PDF_LEGACY = 1; });
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    for (const f of fs.readdirSync(FX).filter((x) => x.endsWith('.json')).sort()) {
      const meta = JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'));
      await t.test(meta.name + (legacy ? ' (older browsers)' : ''), async () => {
        const b64 = fs.readFileSync(path.join(FX, meta.name + '.pdf')).toString('base64');
        const res = await page.evaluate(async ([b64, meta]) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const pdf = await CleanSheetDocs.readPdf(bytes);
          const r = CleanSheet.cleanCsv(CleanSheet.serializeCSV(pdf.rows), { preset: meta.preset, dateFormat: meta.dateFormat || 'MDY', qbLayout: '3' });
          return { rows: r.rows, warnings: r.stats.warnings, bc: r.stats.balanceCheck };
        }, [b64, meta]);
        // Card statements keep the sign printed on the statement (charges positive).
        let expect = meta.expect || meta.expectShopify;
        if (meta.name.startsWith('d-')) expect = expect.map(([d, s, a]) => [d, s, (-parseFloat(a)).toFixed(2)]);
        const got = res.rows.map((r) => r.slice(0, meta.preset === 'shopify' ? 5 : 3));
        assert.deepEqual(got, expect);
        assert.deepEqual(res.warnings, []);
        if (res.bc) assert.deepEqual(res.bc.bad, [], 'every amount agrees with the running balance');
      });
    }
    await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
});
