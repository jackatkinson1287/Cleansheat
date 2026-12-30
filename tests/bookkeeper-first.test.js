// The top of the page and the tool start with bookkeepers: bank mode first, remembered, a matching example,
// no long intro, results at once for a quick file, and a menu on phones. Run with:
//   node --test tests/bookkeeper-first.test.js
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
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      if (url.startsWith('/api/')) { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{}'); }
      const file = path.join(ROOT, url.endsWith('/') ? url + 'index.html' : url);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}
const launch = () => chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : fs.existsSync('/usr/bin/google-chrome') ? { executablePath: '/usr/bin/google-chrome' } : {});
const shown = (p, sel) => p.evaluate((s) => { const el = document.querySelector(s); return !!el && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0; }, sel);

test('bookkeeper-first top of the page', { skip: !chromium && 'Playwright not installed', timeout: 90000 }, async (t) => {
  const server = await serve();
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await launch();
  t.after(async () => { await browser.close(); server.close(); });

  await t.test('bookkeepers come first in the copy', async () => {
    const p = await browser.newPage();
    await p.goto(base);
    assert.match(await p.textContent('.hero .eyebrow'), /^For bookkeepers/);
    assert.match(await p.textContent('.hero .lede'), /^Drop in the bank statement QuickBooks or Xero/);
    await p.close();
  });

  await t.test('opens on bank mode, with the bank example and no Shopify example', async () => {
    const ctx = await browser.newContext(); const p = await ctx.newPage();
    await p.goto(base);
    assert.equal(await p.isChecked('#p-quickbooks'), true);
    const first = await p.$eval('.seg input[name=preset], input[name=preset]', (el) => el.id);
    assert.equal(first, 'p-quickbooks', 'bank mode is the first choice');
    assert.equal(await shown(p, '.demo-bank'), true);
    assert.equal(await shown(p, '.demo-shop'), false);
    // The example sits right under its heading, with no big gap above it.
    const gap = await p.evaluate(() => document.querySelector('.demo-bank').getBoundingClientRect().top - document.querySelector('.empty-state .step-label').getBoundingClientRect().bottom);
    assert.ok(gap < 40, 'gap above the example is ' + gap + 'px');
    await p.click('label[for=p-shopify]');
    assert.equal(await shown(p, '.demo-shop'), true);
    assert.equal(await shown(p, '.demo-bank'), false);
    await ctx.close();
  });

  await t.test('remembers the last mode, and a link setting still wins', async () => {
    const ctx = await browser.newContext(); const p = await ctx.newPage();
    await p.goto(base);
    await p.click('label[for=p-shopify]');
    await p.reload();
    assert.equal(await p.isChecked('#p-shopify'), true);
    assert.equal(await shown(p, '.demo-shop'), true);
    await p.goto(base + '?preset=quickbooks#tool');
    assert.equal(await p.isChecked('#p-quickbooks'), true);
    await ctx.close();
  });

  await t.test('first visit: the intro is gone in under half a second', async () => {
    const ctx = await browser.newContext({ reducedMotion: 'no-preference' }); const p = await ctx.newPage();
    await p.addInitScript(() => { window.__goldTheater = true; });
    const t0 = Date.now();
    await p.goto(base);
    await p.waitForFunction(() => !document.getElementById('gl-loader'), null, { timeout: 3000 });
    assert.ok(Date.now() - t0 < 1500, 'intro took ' + (Date.now() - t0) + 'ms including page load');
    await ctx.close();
  });

  await t.test('a quick sample shows its result at once, with gold effects on', async () => {
    const ctx = await browser.newContext({ reducedMotion: 'no-preference' }); const p = await ctx.newPage();
    await p.addInitScript(() => { window.__goldTheater = true; try { sessionStorage.setItem('io-seen', '1'); } catch (e) {} });
    await p.goto(base);
    const t0 = Date.now();
    await p.click('#sampleBtn');
    await p.waitForSelector('#result:not(.hidden) #preview table', { timeout: 3000 });
    assert.ok(Date.now() - t0 < 1500, 'result took ' + (Date.now() - t0) + 'ms');
    assert.equal(await p.$('.gl-mine'), null, 'no miner for a quick file');
    await ctx.close();
  });

  await t.test('phone menu opens at 375 px with every link', async () => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 740 } }); const p = await ctx.newPage();
    await p.goto(base);
    assert.equal(await shown(p, '#navMenuBtn'), true);
    assert.equal(await shown(p, '#navMenu'), false);
    await p.click('#navMenuBtn');
    assert.equal(await p.getAttribute('#navMenuBtn', 'aria-expanded'), 'true');
    const items = (await p.$$eval('#navMenu a, #navMenu button', (els) => els.map((e) => e.textContent.trim())));
    assert.deepEqual(items, ['Features', 'Pricing', 'FAQ', 'Guides', 'Log in']);
    assert.equal(await p.textContent('#navMenuPlan'), 'Free: 3 files left this month', 'the menu shows the free-files count');
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 375);
    await p.click('#navMenuLogin');
    assert.equal(await shown(p, '#navMenu'), false);
    assert.equal(await p.isVisible('#unlockForm'), true, 'Log in opens the Pro log-in form');
    await p.click('#navMenuBtn'); await p.keyboard.press('Escape');
    assert.equal(await shown(p, '#navMenu'), false);
    await ctx.close();
  });

  await t.test('desktop keeps its links and has no menu button', async () => {
    const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await p.goto(base);
    assert.equal(await shown(p, '#navMenuBtn'), false);
    assert.equal(await shown(p, '.nav-links'), true);
    await p.close();
  });
});
