// The installable app: its manifest and icons, and sw.js, which lets it open without internet.
//   node --test tests/offline.test.js
// The browser part needs Playwright and skips itself without it.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) {
  try { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); } catch (e2) { chromium = null; }
}
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const core = [...read('sw.js').split('const CORE = [')[1].split('];')[0].matchAll(/'([^']+)'/g)].map((m) => m[1]);

test('everything the page needs offline is in sw.js', () => {
  for (const u of core) assert.ok(u === '/' || fs.existsSync(path.join(ROOT, u)), u + ' is in sw.js but not on the site: installing would fail');
  for (const dir of ['assets', 'assets/fonts', 'assets/vendor/pdfjs', 'assets/vendor/pdfjs/legacy'])
    for (const f of fs.readdirSync(path.join(ROOT, dir)).filter((n) => /\.(js|mjs|css|woff2|svg)$/.test(n))) assert.ok(core.includes('/' + dir + '/' + f), 'add /' + dir + '/' + f + ' to CORE in sw.js');
});

test('the manifest is complete and every page links to it', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  for (const i of m.icons) {
    const png = fs.readFileSync(path.join(ROOT, i.src));
    assert.equal(png.readUInt32BE(16) + 'x' + png.readUInt32BE(20), i.sizes, i.src);
  }
  for (const u of ['/', '/guides/', ...JSON.parse(read('scripts/built-pages.json'))]) {
    const html = read(u + 'index.html');
    assert.ok(html.includes('rel="manifest" href="/manifest.webmanifest"') && html.includes("register('/sw.js')"), u);
  }
  assert.ok(read('content/legal/cookies.md').includes('`' + /CACHE = '([^']+)'/.exec(read('sw.js'))[1] + '`'), 'the cookies page names the storage');
});

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm' };
test('works offline in a real browser', { skip: !chromium && 'Playwright not installed', timeout: 60000 }, async (t) => {
  let release = '', pro = true, proCalls = 0;
  const server = http.createServer((req, res) => {
    const url = req.url.split('?')[0];
    if (url === '/api/pro') { proCalls++; res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ pro })); }
    const file = path.join(ROOT, url.endsWith('/') ? url + 'index.html' : url);
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    const body = fs.readFileSync(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(url === '/assets/zip.js' ? body + release : body);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const stop = () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); };
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined) });
  t.after(async () => { await browser.close(); if (server.listening) await stop(); });
  const context = await browser.newContext();
  const page = await context.newPage();
  const badge = (text) => page.waitForFunction((x) => document.getElementById('planBadge').textContent.includes(x), text);
  const kept = () => page.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search));

  await page.goto(base + '/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForFunction(() => navigator.serviceWorker.controller);

  // A release reaches people on their next visit, with no change to sw.js.
  release = '\nwindow.newRelease = 1;';
  await page.goto(base + '/?session_id=cs_secret&source=app');
  assert.equal(await page.evaluate(() => window.newRelease), 1);

  // The Pro check goes to the server every time.
  await page.evaluate(() => localStorage.setItem('io_pro_seen', '1'));
  await page.goto(base + '/'); await badge('Pro');
  pro = false;
  await page.reload(); await badge('Free');
  pro = true;
  await page.evaluate(() => localStorage.setItem('io_pro_seen', '1'));
  await page.reload(); await badge('Pro');
  assert.equal(proCalls, 3);
  const list = await kept();
  assert.ok(!list.some((u) => /^\/api|session_id|\.(mp4|webm)$/.test(u)), list.join(' '));

  // The server is gone: no internet.
  await stop();
  await page.goto(base + '/?source=app'); await badge('Pro');
  assert.equal(await page.evaluate(() => window.newRelease), 1, 'the newest copy is the one kept');
  for (const f of ['nightmare-bank.csv', 'bank-statement.pdf']) {
    await page.setInputFiles('#fileInput', path.join(__dirname, 'fixtures', f));
    await page.waitForSelector('#result:not(.hidden)');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#downloadBtn')]);
    assert.ok(fs.statSync(await dl.path()).size > 50, f);
    await page.reload(); await badge('Pro');
  }
});

test('a file opened with the installed app goes straight into the tool', { skip: !chromium && 'Playwright not installed', timeout: 60000 }, async (t) => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined) });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('http://importoro.test/**', (r) => {
    const u = new URL(r.request().url()).pathname, f = path.join(ROOT, u === '/' ? 'index.html' : u);
    return fs.existsSync(f) ? r.fulfill({ path: f, contentType: TYPES[path.extname(f)] }) : r.fulfill({ status: 404 });
  });
  await page.addInitScript(() => Object.defineProperty(window, 'launchQueue', { value: { setConsumer(fn) {
    setTimeout(() => fn({ files: [{ getFile: async () => new File(['Date,Description,Amount\n01/02/2026,Coffee,-4.50\n'], 'bank.csv') }] }), 300);
  } } }));
  await page.goto('http://importoro.test/?source=file');
  await page.waitForSelector('#result:not(.hidden)');
  assert.match(await page.textContent('#fileChip'), /bank\.csv/);
});
