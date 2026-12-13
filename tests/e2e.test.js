// End-to-end test in a real Chrome. Run with:
//   node --test tests/e2e.test.js
// Needs Playwright (npm i -g playwright) and Chrome. Set CHROME_PATH if Chrome is elsewhere.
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
const FIX = path.join(__dirname, 'fixtures');
const SHOTS = process.env.SHOTS_DIR;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      const file = path.join(ROOT, url === '/' ? 'index.html' : url);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

test('site works end to end in a real browser', { skip: !chromium && 'Playwright not installed', timeout: 120000 }, async (t) => {
  const server = await serve();
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined) });
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  const offsite = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('data:')) offsite.push(r.url()); });

  async function uploadAndDownload(fixture) {
    await page.setInputFiles('#fileInput', path.join(FIX, fixture));
    await page.waitForSelector('#result:not(.hidden)');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#downloadBtn')]);
    const text = fs.readFileSync(await dl.path(), 'utf8');
    return { name: dl.suggestedFilename(), text };
  }

  try {
    await page.goto(base);
    assert.match(await page.title(), /CleanSheet/);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'desktop-full.png'), fullPage: true });

    await t.test('price is $10 everywhere and no $19 remains', async () => {
      const body = await page.textContent('body');
      assert.ok(!body.includes('$19'), 'found $19 on the page');
      assert.ok(body.includes('$10'));
      const hrefs = await page.$$eval('.js-checkout', (as) => as.map((a) => a.href));
      assert.ok(hrefs.length >= 3);
      hrefs.forEach((h) => assert.match(h, /^https:\/\/buy\.stripe\.com\//));
    });

    await t.test('sample file shows a preview without using a free file', async () => {
      await page.click('#sampleBtn');
      await page.waitForSelector('#result:not(.hidden)');
      const headers = await page.$$eval('#preview th', (ths) => ths.map((th) => th.textContent));
      assert.deepEqual(headers.slice(0, 4), ['Title', 'SKU', 'Vendor', 'Price']);
      assert.equal(await page.textContent('#planBadge'), 'Free: 3 files left this month');
      if (SHOTS) await page.locator('#tool').screenshot({ path: path.join(SHOTS, 'tool-shopify-sample.png') });
    });

    await t.test('Shopify: messy supplier file downloads import-ready', async () => {
      await page.click('label[for=p-shopify]');
      const { name, text } = await uploadAndDownload('shopify-supplier-messy.csv');
      assert.equal(name, 'shopify-supplier-messy_cleaned.csv');
      const lines = text.trim().split('\n');
      assert.equal(lines[0], 'Title,SKU,Vendor,Price,Compare-at price,Cost per item,Inventory quantity,Description,Product image URL');
      assert.equal(lines[1], 'Black Sunglasses,BS-001,Sunny Co,24.99,1029.00,9.50,1200,Polarized lenses,https://example.com/a.jpg');
      assert.match(lines[2], /^Café Mug,MUG-02,Brew’s,12.50,/);
      assert.equal(lines.length, 6);
      assert.ok(!text.includes('\r'));
      const warns = await page.$$eval('.notice.warn', (n) => n.map((x) => x.textContent));
      assert.ok(warns.some((w) => w.includes('TOTE-3')));
      assert.equal(await page.textContent('#planBadge'), 'Free: 2 files left this month');
    });

    await t.test('QuickBooks: bank export with summary block and mixed formats', async () => {
      await page.click('label[for=p-quickbooks]');
      assert.ok(await page.isVisible('#qbOptions'));
      const { text } = await uploadAndDownload('qb-summary-block.csv');
      assert.equal(text, 'Date,Description,Amount\r\n11/03/2026,Payroll,1000.00\r\n11/04/2026,Rent,-2000.00\r\n11/05/2026,Coffee shop,-4.50\r\n12/09/2025,Excel serial date row,-10.00\r\n');
      if (SHOTS) await page.locator('#tool').screenshot({ path: path.join(SHOTS, 'tool-quickbooks.png') });
    });

    await t.test('QuickBooks: UK file, 4-column layout and DD/MM dates', async () => {
      await page.selectOption('#dateFormat', 'DMY');
      await page.selectOption('#qbLayout', '4');
      const { text } = await uploadAndDownload('qb-uk-debit-credit.csv');
      assert.equal(text, 'Date,Description,Credit,Debit\r\n03/12/2026,Tesco – groceries,,45.20\r\n15/12/2026,Salary,2500.00,\r\n20/12/2026,Café Nero,,3.10\r\n');
      assert.equal(await page.textContent('#planBadge'), 'Free: 0 files left this month');
    });

    await t.test('free limit: 4th file previews but download is behind the paywall', async () => {
      await page.click('label[for=p-quickbooks]');
      await page.setInputFiles('#fileInput', path.join(FIX, 'qb-chase-style.csv'));
      await page.waitForSelector('#paywall:not(.hidden)');
      assert.ok(await page.isHidden('#downloadBtn'));
      assert.ok((await page.$$('#preview td')).length > 0, 'preview still shown');
      if (SHOTS) await page.locator('#tool').screenshot({ path: path.join(SHOTS, 'tool-paywall.png') });
    });

    await t.test('wrong access code is refused, right one unlocks Pro', async () => {
      await page.click('#unlockToggle');
      await page.fill('#unlockInput', 'nope');
      await page.click('#unlockForm button');
      await page.waitForFunction(() => document.getElementById('unlockMsg').textContent.includes('didn’t work'));
      await page.fill('#unlockInput', 'cleansheet-pro-2026');
      await page.click('#unlockForm button');
      await page.waitForFunction(() => document.getElementById('planBadge').textContent.includes('Pro'));
      assert.ok(await page.isHidden('#paywall'));
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#downloadBtn')]);
      assert.match(fs.readFileSync(await dl.path(), 'utf8'), /^Date,Description,Credit,Debit\r\n12\/03\/2026,AMAZON MKTPL\*AB12CD,,45\.10\r\n/);
    });

    await t.test('?unlock= link from Stripe unlocks Pro in a fresh browser', async () => {
      const ctx2 = await browser.newContext();
      const p2 = await ctx2.newPage();
      await p2.goto(base + '?unlock=CLEANSHEET-PRO-2026');
      await p2.waitForFunction(() => document.getElementById('planBadge').textContent.includes('Pro'));
      assert.equal(new URL(p2.url()).search, '', 'code is removed from the address bar');
      await ctx2.close();
    });

    await t.test('an Excel file gets a helpful message', async () => {
      await page.setInputFiles('#fileInput', { name: 'book.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK\u0003\u0004\u0000\u0000binary') });
      await page.waitForSelector('.notice.error');
      assert.match(await page.textContent('.notice.error'), /Excel/);
    });

    await t.test('mobile layout has no sideways scrolling', async () => {
      const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
      const p3 = await ctx3.newPage();
      await p3.goto(base);
      const overflow = await p3.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow <= 0, 'page is ' + overflow + 'px too wide');
      await p3.click('#sampleBtn');
      await p3.waitForSelector('#result:not(.hidden)');
      const overflow2 = await p3.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(overflow2 <= 0, 'after cleaning, page is ' + overflow2 + 'px too wide');
      if (SHOTS) await p3.screenshot({ path: path.join(SHOTS, 'mobile-full.png'), fullPage: true });
      await ctx3.close();
    });

    await t.test('privacy: no request ever leaves the site, and no page errors', async () => {
      assert.deepEqual(offsite, []);
      assert.deepEqual(errors, []);
    });
  } finally {
    await browser.close();
    server.close();
  }
});
