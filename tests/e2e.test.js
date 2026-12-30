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
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.webm': 'video/webm', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.png': 'image/png' };

// The real Worker answers /api/*, talking to a pretend Stripe (see stripe-mock.js).
const { mockStripe, PRODUCT } = require('./stripe-mock.js');
const stripe = mockStripe();
let accountEnv = {}; // accounts are off until a test switches them on
async function answerApi(req, res) {
  const { default: worker } = await import('../worker/index.mjs');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const r = await worker.fetch(new Request('http://' + req.headers.host + req.url, { method: req.method, headers: req.headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined }),
    { STRIPE_KEY: 'rk_test', STRIPE_PRODUCT: PRODUCT, MANAGE_URL: 'https://billing.stripe.com/p/login/test', STRIPE_FETCH: stripe.fetch, ...accountEnv }, { waitUntil() {} });
  res.writeHead(r.status, { 'Content-Type': 'application/json', 'Set-Cookie': r.headers.getSetCookie() });
  res.end(await r.text());
}
async function logIn(page, email = 'pat@example.com', proof = '4242') {
  if (await page.isHidden('#unlockForm')) await page.click('#unlockToggle');
  await page.waitForSelector('#unlockForm', { state: 'visible' });
  await page.fill('#loginEmail', email);
  await page.fill('#loginProof', proof);
  await page.click('#unlockForm button');
}
const proBadge = (page) => page.waitForFunction(() => document.getElementById('planBadge').textContent.includes('Pro'));

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url.split('?')[0]);
      if (url.startsWith('/api/')) return void answerApi(req, res);
      const file = path.join(ROOT, url.endsWith('/') ? url + 'index.html' : url);
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// Opens every line of the to-do list, so the tools inside can be used.
const openTools = async (p) => {
  await p.waitForSelector('#todoBox:not(.hidden)');
  await p.evaluate(() => { document.getElementById('todoMore').open = true; document.querySelectorAll('#todoBox li:not(.hidden) .todo-item[aria-expanded=false]').forEach((b) => b.click()); });
};
test('site works end to end in a real browser', { skip: !chromium && 'Playwright not installed', timeout: 300000 }, async (t) => {
  const server = await serve();
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined) });
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  const offsite = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:' + base)) offsite.push(r.url()); });

  async function uploadAndDownload(fixture) {
    await page.setInputFiles('#fileInput', path.join(FIX, fixture));
    await page.waitForSelector('#result:not(.hidden)');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#downloadBtn')]);
    const text = fs.readFileSync(await dl.path(), 'utf8');
    return { name: dl.suggestedFilename(), text };
  }

  try {
    await page.goto(base);
    assert.match(await page.title(), /Importoro/);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'desktop-full.png'), fullPage: true });

    await t.test('price is $10 everywhere and no $19 remains', async () => {
      const body = await page.textContent('body');
      assert.ok(!body.includes('$19'), 'found $19 on the page');
      assert.ok(body.includes('$10'));
      const hrefs = await page.$$eval('.js-checkout', (as) => as.map((a) => a.href));
      assert.ok(hrefs.length >= 2, "the pricing card and the paywall each link to checkout");
      hrefs.forEach((h) => assert.match(h, /^https:\/\/buy\.stripe\.com\//));
    });

    await t.test('sample file shows a preview without using a free file', async () => {
      await page.click('label[for=p-shopify]');
      await page.click('#sampleBtn');
      await page.waitForSelector('#result:not(.hidden)');
      const headers = await page.$$eval('#preview th:not(.rownum)', (ths) => ths.map((th) => th.textContent));
      assert.deepEqual(headers.slice(0, 4), ['Title', 'SKU', 'Vendor', 'Price']);
      assert.equal(await page.textContent('#planBadge'), 'Free: 3 files left this month');
      if (SHOTS) await page.locator('#tool').screenshot({ path: path.join(SHOTS, 'tool-shopify-sample.png') });
    });

    await t.test('Shopify: messy supplier file downloads import-ready', async () => {
      await page.click('label[for=p-shopify]');
      const { name, text } = await uploadAndDownload('shopify-supplier-messy.csv');
      assert.equal(name, 'shopify-supplier-messy_cleaned.csv');
      const lines = text.trim().split('\n');
      assert.equal(lines[0], 'Title,SKU,Vendor,Price,Compare-at price,Cost per item,Inventory quantity,Description,Product image URL,SEO title,SEO description,Tags');
      assert.equal(lines[1], 'Black Sunglasses,BS-001,Sunny Co,24.99,1029.00,9.50,1200,Polarized lenses,https://example.com/a.jpg,Black Sunglasses,Polarized lenses,Sunny Co');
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

    await t.test('wrong login details are refused, the right ones unlock Pro', async () => {
      await logIn(page, 'pat@example.com', '1111');
      await page.waitForFunction(() => document.getElementById('unlockMsg').textContent.includes('don’t match'));
      errors.length = 0; // Chrome logs the refused login as a console error
      await logIn(page);
      await proBadge(page);
      assert.ok(await page.isHidden('#paywall'));
      const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#downloadBtn')]);
      assert.match(fs.readFileSync(await dl.path(), 'utf8'), /^Date,Description,Credit,Debit\r\n03\/12\/2026,AMAZON MKTPL\*AB12CD,,45\.10\r\n/);
    });

    await t.test('QuickBooks .QBO bank feed: offered on bank files, Pro only, valid file', async () => {
      const ctx = await browser.newContext({ locale: 'en-CA' });
      const q = await ctx.newPage();
      await q.goto(base);
      await q.click('label[for=p-shopify]');
      await q.click('#sampleBtn');
      await q.waitForSelector('#result:not(.hidden)');
      assert.ok(await q.isHidden('#qboBox'), 'not offered for Shopify files');
      await q.click('label[for=p-quickbooks]');
      await q.waitForTimeout(200);
      assert.ok(await q.isHidden('#qboBox'), 'not offered when no row has a date');
      await q.click('#sampleBtn');
      await q.waitForSelector('#qboBox:not(.hidden)');
      assert.equal(await q.inputValue('#qboCur'), 'CAD', 'Canadian browsers default to CAD');
      await q.click('#qboBtn');
      await q.waitForFunction(() => document.getElementById('qboMsg').textContent.includes('part of Pro'));
      assert.match(await q.getAttribute('#qboMsg a', 'href'), /^https:\/\/buy\.stripe\.com\//);
      const only = () => q.$eval('#optQbOnly', (x) => x.closest('label').textContent.trim());
      assert.match(await only(), /^Keep only QuickBooks columns/);
      await q.selectOption('#qbLayout', 'xero');
      assert.match(await only(), /^Keep only Xero columns/);
      await q.waitForSelector('#qboBox.hidden', { state: 'attached' });
      await q.selectOption('#qbLayout', '3');
      await q.waitForSelector('#qboBox:not(.hidden)');
      await logIn(q);
      await proBadge(q);
      await q.selectOption('#qboType', 'CREDITCARD');
      await q.fill('#qboAcct', '12a3');
      assert.equal(await q.inputValue('#qboAcct'), '123', 'digits only');
      const [d] = await Promise.all([q.waitForEvent('download'), q.click('#qboBtn')]);
      assert.match(d.suggestedFilename(), /_cleaned\.qbo$/);
      const text = fs.readFileSync(await d.path(), 'utf8');
      assert.match(text, /^OFXHEADER:100\r\n/);
      assert.match(text, /<CCACCTFROM>\r\n<ACCTID>123\r\n/);
      assert.match(text, /<CURDEF>CAD/);
      assert.ok((text.match(/<STMTTRN>/g) || []).length >= 3);
      await q.waitForFunction(() => /transactions saved to/.test(document.getElementById('qboMsg').textContent));
      if (SHOTS) await q.locator('#result').screenshot({ path: path.join(SHOTS, 'tool-qbo.png') });
      await ctx.close();
    });

    await t.test('saved setups: a bank file is set up the same way next time', async () => {
      const ctx = await browser.newContext();
      const q = await ctx.newPage();
      const file = path.join(__dirname, 'fixtures', 'qb-chase-style.csv');
      await q.goto(base);
      await q.click('label[for=p-quickbooks]');
      await q.selectOption('#qbLayout', '4');
      await q.setInputFiles('#fileInput', file);
      await q.waitForSelector('#result:not(.hidden)');
      assert.equal(await q.textContent('#setupText'), 'Get this file every month?');
      await q.click('#setupSaveToggle');
      await q.fill('#setupName', 'Chase card');
      await q.click('#setupForm button');
      await q.waitForFunction(() => document.getElementById('setupText').textContent.includes('Saved as “Chase card”'));
      // A new visit: switch to Shopify first, so the saved setup has to bring back QuickBooks and its layout.
      await q.reload();
      await q.click('label[for=p-shopify]');
      assert.equal(await q.isChecked('#p-shopify'), true);
      await q.setInputFiles('#fileInput', file);
      await q.waitForSelector('#result:not(.hidden)');
      assert.equal(await q.isChecked('#p-quickbooks'), true);
      assert.equal(await q.inputValue('#qbLayout'), '4');
      assert.equal(await q.textContent('#setupText'), 'Using your saved setup “Chase card”.');
      const head = await q.$$eval('#preview th:not(.rownum)', (ths) => ths.map((th) => th.textContent));
      assert.deepEqual(head.slice(0, 4), ['Date', 'Description', 'Credit', 'Debit']);
      await q.click('#setupForget');
      assert.match(await q.textContent('#setupText'), /^Forgotten/);
      assert.equal(await q.evaluate(() => localStorage.getItem('io_setups')), '{}');
      await ctx.close();
    });

    await t.test('several statements: a zip with each one cleaned plus the combined file', async () => {
      const ctx = await browser.newContext();
      const q = await ctx.newPage();
      await q.goto(base);
      await q.click('label[for=p-quickbooks]');
      const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'io-two-'));
      const a = path.join(dir, 'march.csv'), b = path.join(dir, 'april.csv');
      fs.writeFileSync(a, 'Date,Description,Amount\n03/01/2026,Coffee,-4.50\n03/02/2026,Payout,100.00\n');
      fs.writeFileSync(b, 'Date,Description,Amount\n04/01/2026,Rent,-950.00\n');
      await q.setInputFiles('#fileInput', [a, b]);
      await q.waitForSelector('#zipBtn:not(.hidden)');
      const [d] = await Promise.all([q.waitForEvent('download'), q.click('#zipBtn')]);
      assert.equal(d.suggestedFilename(), 'importoro-2-files.zip');
      const py = 'import zipfile,sys,json; z=zipfile.ZipFile(sys.argv[1]); print(json.dumps({i.filename: z.read(i).decode() for i in z.infolist()}))';
      const got = JSON.parse(require('child_process').execFileSync('python3', ['-c', py, await d.path()], { encoding: 'utf8' }));
      assert.deepEqual(Object.keys(got), ['march_cleaned.csv', 'april_cleaned.csv', 'all-2-combined_cleaned.csv']);
      assert.match(got['april_cleaned.csv'], /04\/01\/2026,Rent,-950\.00/);
      assert.equal(got['all-2-combined_cleaned.csv'].trim().split(/\r?\n/).length, 4);
      await ctx.close();
    });

    await t.test('paying unlocks Pro by itself, in the checkout tab and the tab with the file', async () => {
      const ctx2 = await browser.newContext();
      const work = await ctx2.newPage();
      await work.goto(base);
      const p2 = await ctx2.newPage();
      await p2.goto(base + '?session_id=' + stripe.newCheckout());
      await proBadge(p2);
      assert.equal(new URL(p2.url()).search, '', 'the checkout id is removed from the address bar');
      assert.ok(await p2.isVisible('#welcome'));
      await p2.click('#welcome button[value=ok]');
      assert.ok(await p2.isHidden('#welcome'));
      await proBadge(work);
      await p2.click('#navLogin');
      await p2.waitForSelector('#payManage:not(.hidden)');
      assert.equal(await p2.getAttribute('#payManage', 'href'), 'https://billing.stripe.com/p/login/test');
      await p2.waitForFunction(() => document.getElementById('payText').textContent.includes('$10 per month'));
      assert.equal(await p2.$$eval('#accountMenu button', (b) => b.map((x) => x.textContent).join()), 'Payment,Settings', 'accounts are off');
      await p2.keyboard.press('Escape');
      assert.ok(await p2.isHidden('#account'));

      // Still Pro after the browser clears local storage, as Safari does after a week away.
      await p2.evaluate(() => localStorage.clear());
      await p2.reload();
      await proBadge(p2);
      await ctx2.close();
    });

    await t.test('Pro ends when the subscription does, and survives Stripe being down', async () => {
      const c = await browser.newContext();
      const p = await c.newPage();
      await p.goto(base + '?session_id=' + stripe.newCheckout('cus_leaver'));
      await proBadge(p);
      stripe.down = true;
      await Promise.all([p.waitForResponse(/api\/pro/), p.reload()]);
      await proBadge(p);
      stripe.down = false;
      stripe.setStatus('cus_leaver', 'canceled');
      await p.reload();
      await p.waitForFunction(() => document.getElementById('planBadge').textContent.startsWith('Free'));
      await c.close();
    });

    await t.test('accounts: pay, sign up with an emailed code, history, log in elsewhere, sign out, delete', async () => {
      const { mockAccounts } = require('./accounts-mock.js');
      const acc = mockAccounts();
      accountEnv = acc.env;
      const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name + '.png') }); };
      const c = await browser.newContext({ acceptDownloads: true }), p = await c.newPage();
      const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      const sent = []; p.on('request', (r) => { if (r.method() === 'POST') sent.push(r.url().split('/api/')[1] + ' ' + r.postData()); });
      await p.goto(base + '?session_id=' + stripe.newCheckout('cus_acct'));
      await p.waitForSelector('#welcomeSignupBtn:not(.hidden)');
      await shot(p, 'account-welcome');
      await p.click('#welcomeSignupBtn');
      await p.waitForSelector('#accountForm:not(.hidden)');
      assert.equal(await p.textContent('#accountTitle'), 'Create your account');
      await p.fill('#acEmail', 'Sam@Example.com');
      await p.fill('#acPassword', 'short');
      await p.click('#accountSubmit');
      await p.waitForFunction(() => document.getElementById('accountMsg').textContent.includes('8 characters'));
      await p.fill('#acPassword', 'correct horse');
      await shot(p, 'account-signup');
      await p.click('#accountSubmit');
      await p.waitForSelector('#acCodeRow:not(.hidden)');
      await shot(p, 'account-code');

      // A phone may reload the page while its owner is reading the email.
      await p.reload();
      await p.click('#navLogin');
      await p.waitForSelector('#acCodeRow:not(.hidden)');
      await p.fill('#acCode', acc.code('sam@example.com'));
      await p.click('#accountSubmit');
      await p.waitForSelector('#accountHome:not(.hidden)');
      assert.equal(await p.textContent('#accountEmail'), 'sam@example.com');
      assert.match(await p.textContent('#accountPlan'), /^Pro/);
      await p.click('#accountClose');
      assert.equal(await p.textContent('#navLogin'), 'Account');

      await p.click('label[for=p-quickbooks]');
      await p.click('#sampleBtn');
      await p.waitForSelector('#result:not(.hidden)');
      await Promise.all([p.waitForEvent('download'), p.click('#downloadBtn')]);
      await p.setInputFiles('#fileInput', path.join(FIX, 'qb-chase-style.csv'));
      await p.waitForFunction(() => document.getElementById('fileChip').textContent.includes('chase'));
      await Promise.all([p.waitForEvent('download'), p.waitForResponse(/account\/history/), p.click('#downloadBtn')]);
      await p.click('#navLogin');
      await p.click('#accountMenu button:has-text("History")');
      await p.waitForFunction(() => document.querySelectorAll('#accountHistory div').length === 1, null, { timeout: 5000 });
      assert.match(await p.textContent('#accountHistory'), /qb-chase-style\.csv.*QuickBooks\d+ rows/);
      await shot(p, 'account-home');
      // Settings: the start mode is kept, and history can be switched off.
      await p.click('#accountMenu button:has-text("Settings")');
      await p.check('[name=acctMode][value=shopify]');
      assert.equal(await p.evaluate(() => localStorage.getItem('io_mode')), 'shopify');
      await p.check('[name=acctMode][value=quickbooks]');
      await shot(p, 'account-settings');
      await p.click('#setKeep');
      await p.waitForFunction(() => document.getElementById('accountSaid').textContent.includes('won’t be listed'));
      assert.equal(acc.db.prepare('SELECT keep_history k FROM users').get().k, 0);
      await p.click('#setKeep');
      await p.waitForFunction(() => document.getElementById('accountSaid').textContent.includes('from now on'));
      await p.click('#accountMenu button:has-text("Payment")');
      await p.waitForFunction(() => document.getElementById('payText').textContent.includes('$10 per month'));
      await shot(p, 'account-payment');
      const saved = sent.filter((s) => s.startsWith('account/history'));
      assert.equal(saved.length, 1, 'samples are not recorded');
      assert.deepEqual(Object.keys(JSON.parse(saved[0].slice(saved[0].indexOf('{')))).sort(), ['kind', 'name', 'rows'], 'nothing from inside the file is sent');

      // Another device, on a phone-sized screen.
      const c2 = await browser.newContext({ viewport: { width: 390, height: 844 } }), p2 = await c2.newPage();
      await p2.goto(base);
      await p2.click('#unlockToggle');
      await p2.waitForSelector('#accountForm:not(.hidden)');
      await p2.fill('#acEmail', 'sam@example.com');
      await p2.fill('#acPassword', 'wrong horse');
      await p2.keyboard.press('Enter');
      await p2.waitForFunction(() => document.getElementById('accountMsg').textContent.includes('don’t match'));
      await shot(p2, 'account-login-phone');
      await p2.fill('#acPassword', 'correct horse');
      await p2.keyboard.press('Enter');
      await proBadge(p2);
      await p2.reload();
      await proBadge(p2);
      await p2.click('#footAccount');
      await shot(p2, 'account-details-phone');
      await p2.click('#accountMenu button:has-text("History")');
      await p2.waitForFunction(() => document.getElementById('accountHistory').textContent.includes('chase'));
      await shot(p2, 'account-home-phone');
      await p2.click('#accountMenu button:has-text("Sign out")');
      await p2.waitForFunction(() => document.getElementById('planBadge').textContent.startsWith('Free'));
      await p2.reload();
      assert.match(await p2.textContent('#planBadge'), /^Free/);

      // Forgot password, and the way in for people who paid with another email.
      await p2.click('#unlockToggle');
      await p2.click('#accountLinks button:has-text("Forgot")');
      await p2.fill('#acEmail', 'sam@example.com');
      await p2.click('#accountSubmit');
      await p2.waitForSelector('#acCodeRow:not(.hidden)');
      await p2.waitForTimeout(100);
      await p2.fill('#acCode', acc.code('sam@example.com'));
      await p2.fill('#acPassword', 'another horse');
      await p2.click('#accountSubmit');
      await p2.waitForSelector('#accountHome:not(.hidden)');
      await c2.close();

      // The reset signed the first browser out; log back in there and delete the account.
      await p.reload();
      await p.waitForFunction(() => document.getElementById('navLogin').textContent === 'Account');
      await p.click('#navLogin');
      await p.click('#payLinks button:has-text("Create an account")');
      await p.click('#accountLinks button:has-text("already have")');
      await p.fill('#acEmail', 'sam@example.com');
      await p.fill('#acPassword', 'another horse');
      await p.click('#accountSubmit');
      await p.waitForSelector('#account', { state: 'hidden' });
      await p.click('#navLogin');
      await p.click('#accountHomeLinks button:has-text("Delete account")');
      await p.fill('#acPassword', 'another horse');
      await p.click('#accountSubmit');
      await p.waitForFunction(() => document.getElementById('planBadge').textContent.startsWith('Free'));
      assert.equal(acc.db.prepare('SELECT COUNT(*) n FROM users').get().n, 0);
      await p.click('#navLogin');
      await p.click('#accountLinks button:has-text("different email")');
      await p.waitForSelector('#unlockForm', { state: 'visible' });
      assert.deepEqual(errs, []);
      await c.close();
      accountEnv = {};
    });

    await t.test('year check: free sees the months, Pro sees the problems and prints the report', async () => {
      const c = await browser.newContext({ viewport: { width: 1360, height: 900 } }), p = await c.newPage();
      const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      await p.addInitScript(() => { window.print = () => { window.top.printed = document.documentElement.outerHTML; }; });
      let bal = 5000;
      const files = Array.from({ length: 12 }, (_, m) => {
        const mm = String(m + 1).padStart(2, '0');
        const rows = [['03', 'Client payment', 900 + m], ['11', 'Rent', -700], ['27', 'Hosting', -20.5]].map(([d, t, a]) => { bal += a; return [mm + '/' + d + '/2026', t, a.toFixed(2), bal.toFixed(2)].join(','); });
        return { name: 'chequing-' + mm + '.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Amount,Balance\n' + rows.join('\n')) };
      });
      await p.goto(base);
      await p.click('label[for=p-quickbooks]');
      await p.setInputFiles('#fileInput', files.filter((_, i) => i !== 6));
      await openTools(p);
      assert.equal(await p.textContent('#yearHeadline'), '2 things to check');
      assert.deepEqual(await p.$$eval('#yearMonths .missing b', (b) => b.map((x) => x.textContent)), ['Jul 2026']);
      assert.equal(await p.locator('#yearProblems li').count(), 0);
      assert.ok(await p.isHidden('#yearReport'));
      assert.match(await p.getAttribute('#yearMsg a', 'href'), /^https:\/\/buy\.stripe\.com\//);
      if (SHOTS) await p.locator('#yearBox').screenshot({ path: path.join(SHOTS, 'year-free.png') });

      await logIn(p);
      await proBadge(p);
      assert.match(await p.textContent('#yearProblems'), /July 2026: no transactions found.*Balances don’t meet between Jun 27, 2026 and Aug 3, 2026.*185\.50/);
      if (SHOTS) await p.locator('#yearBox').screenshot({ path: path.join(SHOTS, 'year-pro.png') });
      await p.fill('#yearClient', 'Maple & Co');
      await p.click('#yearReport');
      await p.waitForFunction(() => window.printed);
      const html = await p.evaluate(() => window.printed);
      assert.match(html, /Statement check: Maple &amp; Co/);
      if (SHOTS) { const q = await c.newPage(); await q.setContent(html); await q.pdf({ path: path.join(SHOTS, 'year-report.pdf'), format: 'Letter' }); await q.close(); }

      // Stretching the period shows a month missing at the end; changing the dates to day-first keeps the answer.
      await p.selectOption('#yearTo', { label: 'January 2027' });
      assert.equal(await p.textContent('#yearHeadline'), '3 things to check');
      await p.selectOption('#dateFormat', 'DMY');
      assert.equal(await p.textContent('#yearHeadline'), '2 things to check');
      await p.setInputFiles('#fileInput', files);
      await p.waitForFunction(() => document.getElementById('yearHeadline').textContent === 'Every month is here and every balance matches');
      await p.click('label[for=p-shopify]');
      await p.waitForSelector('#yearBox', { state: 'hidden' });
      await p.click('label[for=p-quickbooks]');
      await p.setInputFiles('#fileInput', files[0]);
      await p.waitForFunction(() => document.getElementById('fileChip').textContent.includes('chequing-01'));
      assert.ok(await p.isHidden('#yearBox'), 'needs more than one statement');
      assert.deepEqual(errs, []);
      await c.close();
    });

    await t.test('an old checkout link and the old access code do not unlock Pro', async () => {
      const c = await browser.newContext();
      const p = await c.newPage();
      await p.goto(base + '?session_id=' + stripe.newCheckout('cus_old', { ageSeconds: 7200 }));
      await p.waitForFunction(() => document.getElementById('unlockMsg').textContent.includes('already been used'));
      assert.match(await p.textContent('#planBadge'), /^Free/);
      await p.goto(base + '?unlock=CLEANSHEET-PRO-2026');
      await p.evaluate(() => localStorage.setItem('cs_pro', 'true'));
      await p.reload();
      assert.match(await p.textContent('#planBadge'), /^Free/);
      await c.close();
    });

    await t.test('Excel .xlsx files are read and cleaned', async () => {
      const ctx5 = await browser.newContext({ acceptDownloads: true });
      const p5 = await ctx5.newPage();
      await p5.goto(base);
      await p5.click('label[for=p-shopify]');
      await p5.setInputFiles('#fileInput', path.join(FIX, 'supplier.xlsx'));
      await p5.waitForSelector('#result:not(.hidden)');
      assert.match(await p5.textContent('#notices'), /Price list/);
      const [dl] = await Promise.all([p5.waitForEvent('download'), p5.click('#downloadBtn')]);
      assert.equal(dl.suggestedFilename(), 'supplier_cleaned.csv');
      const lines = fs.readFileSync(await dl.path(), 'utf8').trim().split('\n');
      assert.equal(lines[0], 'Title,SKU,Price,Inventory quantity,Added,SEO title');
      assert.equal(lines[1], 'Black Sunglasses,BS-001,24.99,1200,2026-11-03,Black Sunglasses');
      assert.equal(lines.length, 4, 'duplicate row removed');
      await p5.click('label[for=p-quickbooks]');
      await p5.setInputFiles('#fileInput', path.join(FIX, 'bank.xlsx'));
      await p5.waitForFunction(() => document.querySelector('#preview th:not(.rownum)') && document.querySelector('#preview th:not(.rownum)').textContent === 'Date');
      assert.equal(await p5.textContent('#preview tbody tr td:not(.rownum)'), '11/03/2026');
      await p5.setInputFiles('#fileInput', { name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]) });
      await p5.waitForSelector('.notice.error');
      assert.match(await p5.textContent('.notice.error'), /\.xls/);
      await ctx5.close();
    });

    await t.test('PDF statements, PDF price lists and Word tables are read', async () => {
      const ctx6 = await browser.newContext({ acceptDownloads: true });
      const p6 = await ctx6.newPage();
      const errs6 = [];
      p6.on('pageerror', (e) => errs6.push(e.message));
      await p6.goto(base);
      await logIn(p6);
      await proBadge(p6);
      const dl = async () => { const [d] = await Promise.all([p6.waitForEvent('download'), p6.click('#downloadBtn')]); return { name: d.suggestedFilename(), text: fs.readFileSync(await d.path(), 'utf8') }; };

      await p6.click('label[for=p-quickbooks]');
      await p6.setInputFiles('#fileInput', path.join(FIX, 'bank-statement.pdf'));
      await p6.waitForSelector('#downloadBtn:not(.hidden)');
      assert.match(await p6.textContent('#notices'), /2-page PDF/);
      assert.match(await p6.textContent('#notices'), /added 2026/);
      let out = await dl();
      assert.equal(out.name, 'bank-statement_cleaned.csv');
      let lines = out.text.trim().split('\r\n');
      assert.equal(lines[0], 'Date,Description,Amount');
      assert.equal(lines[1], '11/01/2026,PAYROLL ACME CORP DIRECT DEPOSIT,1000.00');
      assert.equal(lines[2], '11/02/2026,RENT - 12 HARBOUR ST,-25.00');
      assert.equal(lines[5], '11/05/2026,AMAZON MKTPL*AB12CD AMZN.COM/BILL WA REF 99812 ONLINE PURCHASE,-62.50', 'wrapped description joined');
      assert.equal(lines.length, 47, 'all 46 transactions, page 2 header dropped, footer ignored');
      assert.equal(await p6.$$eval('.notice.warn', (n) => n.length), 0);

      await p6.click('label[for=p-shopify]');
      await p6.setInputFiles('#fileInput', path.join(FIX, 'supplier-pricelist.pdf'));
      await p6.waitForFunction(() => document.querySelector('#preview th:not(.rownum)') && document.querySelector('#preview th:not(.rownum)').textContent === 'Title');
      out = await dl();
      assert.equal(out.text.trim().split('\n')[1].trim(), 'Black Sunglasses,BS-001,24.99,9.50,1200,Black Sunglasses');

      await p6.setInputFiles('#fileInput', path.join(FIX, 'supplier-order.docx'));
      await p6.waitForFunction(() => /Word document/.test(document.getElementById('notices').textContent));
      out = await dl();
      assert.equal(out.name, 'supplier-order_cleaned.csv');
      assert.deepEqual(out.text.trim().split('\n').map((l) => l.trim()), ['Title,SKU,Price,Inventory quantity,SEO title', 'Black Sunglasses,BS-001,24.99,1200,Black Sunglasses', 'Café Mug (dishwasher safe),MUG-02,12.50,30,Café Mug (dishwasher safe)', 'Canvas Tote Bag,TOTE-3,18.00,15,Canvas Tote Bag']);

      // A scan or photo with no table in it gets a clear message, not an empty file.
      await p6.setInputFiles('#fileInput', path.join(FIX, 'scanned.pdf'));
      await p6.waitForFunction(() => /No table found in this scan/.test(document.getElementById('notices').textContent), null, { timeout: 60000 });
      await p6.setInputFiles('#fileInput', path.join(FIX, 'photo.png'));
      await p6.waitForFunction(() => /No table found in this photo/.test(document.getElementById('notices').textContent), null, { timeout: 60000 });
      assert.ok(await p6.isHidden('#downloadBtn'));

      // A tilted, noisy photo of a statement: read, verified against its running balance.
      await p6.click('label[for=p-quickbooks]');
      await p6.setInputFiles('#fileInput', path.join(FIX, 'scan', 'e-scan-tilt.jpg'));
      await p6.waitForFunction(() => /Read the table from your photo/.test(document.getElementById('notices').textContent), null, { timeout: 60000 });
      assert.match(await p6.textContent('#notices'), /Read the table from your photo/);
      assert.match(await p6.textContent('#notices'), /Verified: every amount checks out/);
      out = await dl();
      assert.equal(out.name, 'e-scan-tilt_cleaned.csv');
      lines = out.text.trim().split('\r\n');
      assert.equal(lines.length, 26);
      assert.equal(lines[1], '10/01/2026,GROCERY,-16.74');

      // A scanned 2-page PDF where the reader misreads two digits: the balance fixes them.
      await p6.setInputFiles('#fileInput', path.join(FIX, 'scan', 'b-scanpdf.pdf'));
      await p6.waitForFunction(() => /This PDF is a scan/.test(document.getElementById('notices').textContent) && !document.querySelector('.notice.loading'), null, { timeout: 90000 });
      // Depending on the run the reader may misread a digit or two; either way the balance proves the result.
      assert.match(await p6.textContent('#notices'), /Verified: every amount checks out/);
      const fixedNote = /Fixed (\d+) misread amount/.exec(await p6.textContent('#notices'));
      if (fixedNote) assert.ok(await p6.$$eval('#preview tr.fixed', (r) => r.length) >= 1, 'fixed rows are marked');
      out = await dl();
      assert.match(out.text, /,GROCERY REF 378946 PURCHASE AT LOCATION HALIFAX NOVA SCOTIA,-233.19\r\n/);
      assert.deepEqual(errs6, []);
      await ctx6.close();
    });

    await t.test('an Excel file gets a helpful message', async () => {
      await page.setInputFiles('#fileInput', { name: 'book.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK\u0003\u0004\u0000\u0000binary') });
      await page.waitForSelector('.notice.error');
      assert.match(await page.textContent('.notice.error'), /Excel/);
    });

    await t.test('a fake PDF, a damaged picture and a plain note each get one clear message', async () => {
      const cases = [
        [{ name: 'statement.pdf', mimeType: 'application/pdf', buffer: Buffer.from('this is not a pdf') }, /This PDF won\u2019t open/],
        [{ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200)]) }, /This picture won\u2019t open/],
        [{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Just some notes, nothing tabular here.') }, /No table found in this file/],
      ];
      for (const [file, re] of cases) {
        await page.goto(base);
        await page.setInputFiles('#fileInput', file);
        await page.waitForSelector('.notice.error');
        const errors = await page.$$eval('.notice.error', (n) => n.map((x) => x.textContent));
        assert.equal(errors.length, 1, file.name + ' shows ' + errors.length + ' messages');
        assert.match(errors[0], re, file.name);
      }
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

    await t.test('rows that don\u2019t add up are highlighted and can be fixed in the preview', async () => {
      const ctx7 = await browser.newContext({ acceptDownloads: true });
      const p7 = await ctx7.newPage();
      const errs7 = [];
      p7.on('pageerror', (e) => errs7.push(e.message));
      await p7.goto(base);
      await logIn(p7);
      await proBadge(p7);
      await p7.click('label[for=p-quickbooks]');
      let csv = 'Date,Description,Amount,Balance\n';
      let bal = 1000;
      for (let i = 1; i <= 20; i++) { const a = i % 3 ? -(i * 3.25) : i * 10; bal += a; csv += `10/${String(i).padStart(2, '0')}/2026,ITEM ${i},${(i === 14 ? a - 9 : a).toFixed(2)},${bal.toFixed(2)}\n`; }
      await p7.setInputFiles('#fileInput', { name: 'typo.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
      await p7.waitForSelector('#preview tr.bad');
      assert.match(await p7.textContent('#notices'), /1 row doesn\u2019t add up/);
      // The flagged row is shown even though it is past the first 8 rows.
      assert.equal(await p7.textContent('#preview tr.bad td.rownum'), '14');
      const cell = p7.locator('#preview tr.bad td').nth(3);
      await cell.click();
      await p7.keyboard.press('ControlOrMeta+a');
      await p7.keyboard.type('-45.50');
      await p7.keyboard.press('Enter');
      await p7.waitForFunction(() => /Verified: every amount checks out/.test(document.getElementById('notices').textContent));
      assert.equal(await p7.$$eval('#preview tr.bad', (r) => r.length), 0);
      await p7.click('#showAllBtn');
      assert.equal(await p7.$$eval('#preview tbody tr:not(.gap)', (r) => r.length), 20);
      const [d] = await Promise.all([p7.waitForEvent('download'), p7.click('#downloadBtn')]);
      const text = fs.readFileSync(await d.path(), 'utf8');
      assert.match(text, /10\/14\/2026,ITEM 14,-45.50\r\n/);
      assert.deepEqual(errs7, []);
      await ctx7.close();
    });

    await t.test('visitor journey: new month, private browsing, re-downloads, odd codes, broken PDFs', async () => {
      // Last month's 3 free files don't count this month.
      const c1 = await browser.newContext({ acceptDownloads: true });
      const a = await c1.newPage();
      await a.goto(base);
      await a.evaluate(() => { localStorage.setItem('cs_month', '2000-01'); localStorage.setItem('cs_count', '3'); });
      await a.reload();
      assert.match(await a.textContent('#planBadge'), /3/);
      await a.click('#sampleBtn');
      await a.waitForSelector('#downloadBtn:not(.hidden)');
      assert.ok(await a.isHidden('#paywall'));
      // Downloading the same file twice uses one free file, even at the limit.
      await a.evaluate(() => localStorage.setItem('cs_count', '2'));
      await a.click('label[for=p-quickbooks]');
      await a.setInputFiles('#fileInput', { name: 'b.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Amount\n12/03/2026,A,-1.00\n') });
      await a.waitForSelector('#downloadBtn:not(.hidden)');
      await Promise.all([a.waitForEvent('download'), a.click('#downloadBtn')]);
      assert.equal(await a.evaluate(() => localStorage.getItem('cs_count')), '3');
      await Promise.all([a.waitForEvent('download'), a.click('#downloadBtn')]);
      assert.equal(await a.evaluate(() => localStorage.getItem('cs_count')), '3', 'same file again is free');
      // A different file at the limit is behind the paywall.
      await a.setInputFiles('#fileInput', { name: 'c.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Amount\n12/04/2026,B,-2.00\n') });
      await a.waitForSelector('#paywall:not(.hidden)');
      // Logging in works with stray spaces and any capitals.
      await logIn(a, ' Pat@Example.com ', ' 4242 ');
      await a.waitForSelector('#paywall.hidden', { state: 'attached' });
      await c1.close();

      // Private browsing where storage is blocked: the tool still cleans and downloads.
      const c2 = await browser.newContext({ acceptDownloads: true });
      await c2.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); });
      const b = await c2.newPage();
      const errs = [];
      b.on('pageerror', (e) => errs.push(e.message));
      await b.goto(base);
      await b.click('label[for=p-quickbooks]');
      await b.setInputFiles('#fileInput', { name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Amount\n12/03/2026,A,-1.00\n') });
      await b.waitForSelector('#downloadBtn:not(.hidden)');
      const [d] = await Promise.all([b.waitForEvent('download'), b.click('#downloadBtn')]);
      assert.equal(d.suggestedFilename(), 'p_cleaned.csv');
      // Password-protected and damaged PDFs get plain-English help.
      await b.setInputFiles('#fileInput', path.join(FIX, 'password.pdf'));
      await b.waitForFunction(() => /This PDF is locked/.test(document.getElementById('notices').textContent), null, { timeout: 30000 });
      await b.setInputFiles('#fileInput', path.join(FIX, 'corrupt.pdf'));
      await b.waitForFunction(() => /won’t open|No table found/.test(document.getElementById('notices').textContent), null, { timeout: 60000 });
      assert.deepEqual(errs, []);
      await c2.close();
    });

    await t.test('every button and link works', async () => {
      const ctx4 = await browser.newContext({ viewport: { width: 1360, height: 900 } });
      const p4 = await ctx4.newPage();
      const errs = [];
      p4.on('pageerror', (e) => errs.push(e.message));
      p4.on('requestfailed', (r) => { if (r.url().startsWith(base)) errs.push('failed: ' + r.url()); });
      p4.on('response', (r) => { if (r.url().startsWith(base) && r.status() >= 400) errs.push(r.status() + ' ' + r.url()); });
      await p4.goto(base);
      await p4.evaluate(() => document.fonts.ready);
      assert.ok(await p4.evaluate(() => document.fonts.check('600 16px Inter')), 'Inter font loaded');

      // Every in-page link points at a section that exists.
      const anchors = await p4.$$eval('a[href^="#"]', (as) => as.map((a) => a.getAttribute('href')).filter((h) => h.length > 1));
      for (const h of new Set(anchors)) assert.ok(await p4.$(h), 'missing target ' + h);

      // Nav links scroll to their section.
      for (const h of ['#tool', '#features', '#how', '#pricing', '#faq']) {
        await p4.click(`.tabs a[href="${h}"]`);
        await p4.waitForFunction((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return r.top >= -2 && r.top < 160; }, h);
      }
      // Hero buttons.
      await p4.click('.hero-ctas a[href="#tool"]');
      await p4.waitForFunction(() => { const r = document.getElementById('tool').getBoundingClientRect(); return r.top >= -2 && r.top < 160; });
      await p4.evaluate(() => scrollTo(0, 0));
      await p4.click('.tabs a[href="#pricing"]');
      await p4.waitForFunction(() => { const r = document.getElementById('pricing').getBoundingClientRect(); return r.top >= -2 && r.top < 160; });

      // Preset tabs switch the help text and options.
      await p4.click('label[for=p-quickbooks]');
      assert.ok(await p4.isVisible('#qbOptions'));
      await p4.click('label[for=p-general]');
      assert.ok(await p4.isHidden('#qbOptions'));
      await p4.click('label[for=p-shopify]');

      // "Try a sample" buttons in the feature tiles load the right sample and scroll to the tool.
      await p4.click('.js-try[data-preset="quickbooks"]');
      await p4.waitForSelector('#result:not(.hidden)');
      assert.ok(await p4.isChecked('#p-quickbooks'));
      assert.equal(await p4.textContent('#preview th:not(.rownum)'), 'Date');
      await p4.click('.js-try[data-preset="shopify"]');
      await p4.waitForFunction(() => document.querySelector('#preview th:not(.rownum)').textContent === 'Title');

      // Drop zone opens the file picker.
      const [chooser] = await Promise.all([p4.waitForEvent('filechooser'), p4.click('#dropZone')]);
      assert.ok(chooser);

      // FAQ items open and close.
      const first = p4.locator('.faq details').first();
      await first.locator('summary').click();
      assert.equal(await first.getAttribute('open'), '');
      await first.locator('summary').click();
      assert.equal(await first.getAttribute('open'), null);

      // Login form toggles.
      await p4.click('#unlockToggle');
      await p4.waitForSelector('#unlockForm', { state: 'visible' });
      await p4.click('#accountClose');

      // Checkout buttons open Stripe in a new tab (not followed, so no real checkout).
      const targets = await p4.$$eval('.js-checkout', (as) => as.map((a) => [a.href, a.target]));
      targets.forEach(([href]) => assert.equal(href, 'https://buy.stripe.com/28E14odT7dGCbNk5i7fnO01'));

      // Every visible button has a readable size.
      const small = await p4.$$eval('.btn', (bs) => bs.filter((b) => b.offsetParent && b.getBoundingClientRect().height < 36).map((b) => b.textContent.trim()));
      assert.deepEqual(small, []);
      assert.deepEqual(errs, []);
      await ctx4.close();
    });

    await t.test('pasted data on a phone: nightmare bank export is cleaned and verified', async () => {
      const ctx5 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
      const p5 = await ctx5.newPage();
      await p5.goto(base);
      await p5.click('label[for=p-quickbooks]');
      await p5.click('#pasteToggle');
      assert.equal(await p5.getAttribute('#pasteToggle', 'aria-expanded'), 'true');
      await p5.fill('#pasteInput', require('fs').readFileSync(__dirname + '/fixtures/nightmare-bank.csv', 'utf8'));
      await p5.click('#pasteBtn');
      await p5.waitForFunction(() => /Verified/.test(document.body.innerText), null, { timeout: 15000 });
      const rows = await p5.$$eval('#preview table tbody tr:not(.gap)', (trs) => trs.length);
      assert.equal(rows, 7);
      await ctx5.close();
    });

    await t.test('paste a PDF, drop a Word file anywhere, paste table text, and the Paste button', async () => {
      const ctx6 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await ctx6.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
      const p6 = await ctx6.newPage();
      const errs = []; p6.on('pageerror', (e) => errs.push(e.message));
      await p6.goto(base);
      const b64 = (f) => require('fs').readFileSync(__dirname + '/fixtures/' + f).toString('base64');
      const fire = (kind, file, mime) => p6.evaluate(([kind, data, name, mime]) => {
        const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
        const dt = new DataTransfer(); dt.items.add(new File([bytes], name, { type: mime }));
        if (kind === 'paste') document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
        else { const el = document.querySelector('footer'); for (const t of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(t, { dataTransfer: dt, bubbles: true, cancelable: true })); }
      }, [kind, b64(file), kind === 'paste' ? 'image.png' : file, mime]);
      const rowsShown = () => p6.waitForFunction(() => document.querySelectorAll('#preview table tbody tr').length > 1, null, { timeout: 30000 });

      // 1. Paste a PDF (clipboard files often arrive with a generic name).
      await p6.click('label[for=p-quickbooks]');
      await fire('paste', 'bank-statement.pdf', 'application/pdf');
      await rowsShown();
      assert.match(await p6.innerText('#fileChip'), /pasted-file\.pdf/);

      // 2. Drop a Word file on the footer, far from the drop box.
      await p6.click('label[for=p-shopify]');
      await fire('drop', 'supplier-order.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
      await p6.waitForFunction(() => /supplier-order/.test(document.getElementById('fileChip').innerText), null, { timeout: 30000 });
      await rowsShown();

      // 3. Paste table text anywhere on the page.
      await p6.click('label[for=p-quickbooks]');
      await p6.evaluate(() => { document.activeElement && document.activeElement.blur(); const dt = new DataTransfer(); dt.setData('text/plain', 'Date\tDescription\tAmount\n03/01/2026\tCoffee\t-4.50\n03/02/2026\tDeposit\t100\n'); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
      await p6.waitForFunction(() => /pasted-data/.test(document.getElementById('fileChip').innerText) && document.querySelectorAll('#preview table tbody tr').length === 2, null, { timeout: 15000 });

      // 4. The Paste from clipboard button reads copied rows.
      await p6.evaluate(() => navigator.clipboard.writeText('Date,Description,Amount\n01/05/2026,Rent,-950\n01/06/2026,Fee,-12.95\n01/07/2026,Refund,23.99\n'));
      await p6.click('#clipBtn');
      await p6.waitForFunction(() => document.querySelectorAll('#preview table tbody tr').length === 3, null, { timeout: 15000 });
      assert.deepEqual(errs, []);
      await ctx6.close();
    });

    await t.test('several statements combine into one file, overlap removed, in date order, Xero format', async () => {
      const ctx8 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const p8 = await ctx8.newPage();
      const errs = []; p8.on('pageerror', (e) => errs.push(e.message));
      await p8.goto(base);
      await p8.click('label[for=p-quickbooks]');
      await p8.selectOption('#qbLayout', 'xero');
      // Feb first, Jan second, and Feb 1 rent appears in both: it should come out once, sorted, and verified.
      await p8.setInputFiles('#fileInput', [path.join(FIX, 'merge/feb.csv'), path.join(FIX, 'merge/jan.csv'), path.join(FIX, 'corrupt.pdf')]);
      await p8.waitForFunction(() => /combined-2-files/.test(document.getElementById('fileChip').innerText), null, { timeout: 30000 });
      await p8.waitForFunction(() => /Verified/.test(document.getElementById('notices').innerText));
      const [dl] = await Promise.all([p8.waitForEvent('download'), p8.click('#downloadBtn')]);
      const lines = fs.readFileSync(await dl.path(), 'utf8').trim().split(/\r?\n/);
      assert.equal(lines[0], 'Date,Payee,Amount');
      assert.deepEqual(lines.slice(1).map((l) => l.split(',')[0]), ['01/28/2026', '01/30/2026', '01/31/2026', '02/01/2026', '02/03/2026', '02/03/2026', '02/05/2026']);
      assert.match(await p8.textContent('#notices'), /Skipped 1 file/);
      assert.deepEqual(errs, []);
      await ctx8.close();
    });

    await t.test('newest-first downloads come out oldest first, and only the row that is wrong is marked', async () => {
      const ctxO = await browser.newContext(), pO = await ctxO.newPage(), errs = [];
      pO.on('pageerror', (e) => errs.push(e.message));
      await pO.goto(base);
      await pO.click('label[for=p-quickbooks]');
      const file = (name, rows) => ({ name, mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Withdrawals,Deposits,Balance\n' + rows.join('\n') + '\n') });
      const early = file('early.csv', ['08/06/2026,CAFE,10.00,,810.00', '08/05/2026,GAS,30.00,,820.00', '08/04/2026,GROCER,50.00,,850.00', '08/03/2026,CHECK 101,100.00,,900.00']);
      const late = file('late.csv', ['08/09/2026,HOTEL,99.00,,700.00', '08/08/2026,BOOKS,20.00,,780.00', '08/07/2026,TAXI,10.00,,800.00', '08/06/2026,CAFE,10.00,,810.00', '08/05/2026,GAS,30.00,,820.00']);
      const saved = async () => {
        const [dl] = await Promise.all([pO.waitForEvent('download'), pO.click('#downloadBtn')]);
        return fs.readFileSync(await dl.path(), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => l.split(',').slice(0, 2).join(' '));
      };
      const inOrder = ['08/03/2026 CHECK 101', '08/04/2026 GROCER', '08/05/2026 GAS', '08/06/2026 CAFE'];
      await pO.setInputFiles('#fileInput', [early]);
      await pO.waitForFunction(() => /Verified/.test(document.getElementById('notices').innerText));
      assert.match(await pO.textContent('#result'), /oldest first/);
      assert.deepEqual((await saved()).map((x) => x.toUpperCase()), inOrder);

      await pO.setInputFiles('#fileInput', [late, early]);
      await pO.waitForFunction(() => /combined-2-files/.test(document.getElementById('fileChip').innerText));
      await pO.waitForFunction(() => /doesn’t add up/.test(document.getElementById('checkNotice') ? document.getElementById('checkNotice').textContent : ''));
      assert.match(await pO.textContent('#checkNotice'), /1 row/);
      assert.deepEqual((await saved()).map((x) => x.toUpperCase()), inOrder.concat('08/07/2026 TAXI', '08/08/2026 BOOKS', '08/09/2026 HOTEL'));
      // Fixing the marked amount in the table settles the check.
      const cell = pO.locator('#preview tbody tr').nth(6).locator('td').nth(3); // row number, date, description, amount
      await cell.click(); await cell.fill('-80.00'); await cell.press('Tab');
      await pO.waitForFunction(() => /Verified/.test(document.getElementById('notices').innerText));
      assert.deepEqual(errs, []);
      await ctxO.close();
    });

    await t.test('Shopify: size and colour rows become one product with variants', async () => {
      const ctx9 = await browser.newContext();
      const p9 = await ctx9.newPage();
      await p9.goto(base);
      await p9.click('label[for=p-shopify]');
      await p9.click('#pasteToggle');
      await p9.fill('#pasteInput', 'Product Name,Size,Colour,Price\nT-Shirt,S,Black,20\nT-Shirt,M,Black,20\nMug,,,12\n');
      await p9.click('#pasteBtn');
      await p9.waitForFunction(() => /What we changed/.test(document.getElementById('notices').innerText));
      const heads = await p9.$$eval('#preview th:not(.rownum)', (t) => t.map((x) => x.textContent));
      assert.deepEqual(heads, ['Title', 'Option1 value', 'Option2 value', 'Price', 'Option1 name', 'Option2 name', 'URL handle', 'SEO title']);
      await ctx9.close();
    });

    await t.test('QuickBooks: spending by category, and an optional Category column', async () => {
      const ctx10 = await browser.newContext();
      const p10 = await ctx10.newPage();
      await p10.goto(base);
      await p10.click('label[for=p-quickbooks]');
      assert.ok(await p10.isVisible('#catWrap'));
      await p10.click('#pasteToggle');
      await p10.fill('#pasteInput', 'Date,Description,Amount\n01/03/2026,STARBUCKS #1234,-5.40\n01/04/2026,Shopify payout,812.00\n01/05/2026,Tim Hortons,-3.10\n01/06/2026,Mystery LLC,-12.00\n');
      await p10.click('#pasteBtn');
      await p10.waitForSelector('#catSummary .cat-table');
      const rows = await p10.$$eval('#catSummary tbody tr', (t) => t.map((r) => [...r.cells].map((c) => c.textContent)));
      assert.deepEqual(rows[0], ['Meals', '2', '8.50', '']);
      assert.ok(rows.some((r) => r[0] === 'Sales income' && r[3] === '812.00'));
      let heads = await p10.$$eval('#preview th:not(.rownum)', (t) => t.map((x) => x.textContent));
      assert.deepEqual(heads, ['Date', 'Description', 'Amount']);
      await p10.check('#optCategories');
      await p10.waitForFunction(() => [...document.querySelectorAll('#preview th')].some((t) => t.textContent === 'Category'));
      const cats = await p10.$$eval('#preview tbody tr', (t) => t.map((r) => r.cells[r.cells.length - 1].textContent));
      assert.deepEqual(cats, ['Meals', 'Sales income', 'Meals', 'Uncategorized']);
      await p10.click('label[for=p-shopify]');
      assert.ok(!(await p10.isVisible('#catWrap')));
      await ctx10.close();
    });

    await t.test('corrections: Pro remembers a name and a category, free is offered it, and they can be undone', async () => {
      const c = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } }), p = await c.newPage();
      const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      const file = (month, a, b) => ({ name: 'bank-' + month + '.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Amount\n' +
        [['02', 'AMZN MKTP US*' + a, '-20.00'], ['05', 'E-TRANSFER 10' + month, '-300.00'], ['09', 'AMZN MKTP US*' + b, '-8.00'], ['11', 'Mystery LLC', '-12.00']].map((r) => month + '/' + r[0] + '/2026,' + r[1] + ',' + r[2]).join('\n')) });
      const col = (n) => p.$$eval('#preview tbody tr', (t, k) => t.map((r) => r.cells[k].textContent), n);
      const edit = async (row, cell, text) => { const td = p.locator('#preview tbody tr').nth(row).locator('td').nth(cell); await td.click(); await td.fill(text); await td.press('Enter'); };
      const add = async (f) => { await p.setInputFiles('#fileInput', f); await p.waitForFunction((n) => document.getElementById('fileChip').textContent.includes(n), f.name); };
      await p.goto(base);
      await p.click('label[for=p-quickbooks]');
      await p.check('#optCategories');
      await add(file('11', '2K4X9', '9ZZ1'));

      await edit(0, 2, 'Amazon');
      assert.match(await p.textContent('#memoryMsg'), /Changed for this file\. Want Importoro to remember it next month\? Get Pro/);
      assert.deepEqual((await col(2)).slice(0, 3), ['Amazon', 'E-TRANSFER 1011', 'AMZN MKTP US*9ZZ1']);
      assert.ok(await p.isHidden('#memoryBox'));

      await logIn(p); await proBadge(p);
      await add(file('11', '2K4X9', '9ZZ2'));
      await edit(3, 3, '-13.00'); // an ordinary fix must survive the rows being updated
      await edit(0, 2, 'Amazon');
      assert.match(await p.textContent('#memoryMsg'), /“AMZN MKTP US\*2K4X9” will be “Amazon” from now on\. 1 similar row here changed too\./);
      assert.deepEqual(await col(2), ['Amazon', 'E-TRANSFER 1011', 'Amazon', 'Mystery LLC']);
      assert.equal((await col(3))[3], '-13.00');
      assert.match(await p.textContent('#catSummary'), /Uncategorized113\.00/, 'category totals follow an edited amount');
      if (SHOTS) { await p.locator('#memoryBox summary').click(); await p.locator('#result').screenshot({ path: path.join(SHOTS, 'corrections.png') }); await p.locator('#memoryBox summary').click(); }
      await p.click('#memoryMsg button');
      assert.deepEqual((await col(2)).slice(0, 3), ['AMZN MKTP US*2K4X9', 'E-TRANSFER 1011', 'AMZN MKTP US*9ZZ2']);
      await edit(2, 2, 'Amazon');
      await edit(3, 4, 'Rent');
      assert.ok((await p.textContent('#catSummary')).includes('Rent'));
      await edit(1, 2, 'Dana');
      assert.match(await p.textContent('#memoryMsg'), /too general to remember/);
      assert.equal(await p.textContent('#memoryCount'), '2');

      // Next month, after closing the tab.
      await p.reload(); await proBadge(p);
      await p.click('label[for=p-quickbooks]');
      await p.check('#optCategories');
      await add(file('12', '7H1Q3', 'B0B0'));
      assert.deepEqual(await col(2), ['Amazon', 'E-TRANSFER 1012', 'Amazon', 'Mystery LLC']);
      assert.equal((await col(4))[3], 'Rent');
      assert.match(await p.textContent('#chips'), /3 corrections remembered/);
      const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#downloadBtn')]);
      assert.match(fs.readFileSync(await dl.path(), 'utf8'), /12\/02\/2026,Amazon,-20\.00/);
      const [q] = await Promise.all([p.waitForEvent('download'), p.click('#qboBtn')]);
      assert.match(fs.readFileSync(await q.path(), 'utf8'), /<NAME>Amazon\r\n<MEMO>AMZN MKTP US\*7H1Q3/);

      // The list: change one, forget the other.
      await p.locator('#memoryBox summary').click();
      await p.fill('#memoryList li:first-child input', 'Amazon.com');
      await p.locator('#memoryList li:first-child input').press('Enter');
      await p.waitForFunction(() => document.querySelector('#preview tbody tr').cells[2].textContent === 'Amazon.com');
      await p.locator('#memoryList li:last-child button').click();
      assert.equal((await col(4))[3], 'Uncategorized');
      assert.equal(await p.textContent('#memoryCount'), '1');

      // Several files at once, and Xero's coded layout.
      await p.setInputFiles('#fileInput', [file('11', 'Q1', 'Q2'), file('12', 'Q3', 'Q4')]);
      await p.waitForFunction(() => document.getElementById('fileChip').textContent.includes('combined'));
      assert.equal((await col(2)).filter((x) => x === 'Amazon.com').length, 4);
      await p.selectOption('#qbLayout', 'xero-coded');
      assert.equal((await col(3))[0], 'Amazon.com');
      await edit(0, 3, 'Amazon');
      assert.equal((await col(3)).filter((x) => x === 'Amazon').length, 4);
      await p.click('label[for=p-shopify]');
      assert.ok(await p.isHidden('#memoryBox'));
      await p.setViewportSize({ width: 375, height: 800 });
      await p.click('label[for=p-quickbooks]');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
      assert.deepEqual(errs, []);
      await c.close();
    });

    await t.test('clients: settings stay separate, survive a backup, and a deleted client can come back', async () => {
      const c = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } }), p = await c.newPage();
      const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      const bank = { name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Amount\n12/02/2026,AMZN MKTP US*2K4X9,-20.00\n12/05/2026,Mystery LLC,-12.00') };
      const names = () => p.$$eval('#preview tbody tr', (t) => t.map((r) => r.cells[2].textContent));
      const rename = async (row, text) => { const td = p.locator('#preview tbody tr').nth(row).locator('td').nth(2); await td.click(); await td.fill(text); await td.press('Enter'); };
      const addClient = async (n) => { await p.click('#clientNew'); await p.fill('#clientName', n); await p.press('#clientName', 'Enter'); };
      await p.goto(base);
      await p.click('label[for=p-shopify]');
      assert.ok(await p.isHidden('#clientBar'), 'only for bank files');
      await p.click('label[for=p-quickbooks]');
      await p.click('#clientNew');
      assert.match(await p.textContent('#clientMsg'), /part of Pro/);
      await logIn(p); await proBadge(p);
      await p.setInputFiles('#fileInput', bank);
      await p.waitForSelector('#preview table');
      await rename(0, 'Amazon');

      await addClient('Maple Bakery');
      assert.deepEqual(await names(), ['Amazon', 'Mystery LLC'], 'a new client starts with a copy of the settings in use');
      await rename(1, 'Maple Rent');
      await p.fill('#qboAcct', '1111');
      const [q] = await Promise.all([p.waitForEvent('download'), p.click('#qboBtn')]);
      assert.equal(q.suggestedFilename(), 'Maple Bakery - bank_cleaned.qbo');
      if (SHOTS) { await p.click('#clientMore summary'); await p.locator('.app-left').screenshot({ path: path.join(SHOTS, 'clients.png') }); await p.click('#clientMore summary'); }

      await p.selectOption('#clientSelect', '');
      assert.deepEqual(await names(), ['Amazon', 'Mystery LLC'], 'Maple’s correction isn’t used for anyone else');
      assert.equal(await p.inputValue('#qboAcct'), '');
      await addClient('Birch Co');
      await rename(0, 'Birch stock');
      await rename(1, 'x'); // changes in the preview are reset when the client changes, and it says so
      await p.selectOption('#clientSelect', { label: 'Maple Bakery' });
      assert.deepEqual(await names(), ['Amazon', 'Maple Rent']);
      assert.equal(await p.inputValue('#qboAcct'), '1111');
      assert.match(await p.textContent('#memoryMsg'), /cleaned again with Maple Bakery’s settings/);
      assert.match(await p.textContent('#chips'), /Maple Bakery/);
      assert.equal(await p.inputValue('#yearClient'), 'Maple Bakery');
      await addClient('maple bakery');
      assert.match(await p.textContent('#clientMsg'), /already have Maple Bakery/);

      await p.reload(); await proBadge(p);
      await p.click('label[for=p-quickbooks]');
      assert.equal(await p.$eval('#clientSelect', (s) => s.selectedOptions[0].textContent), 'Maple Bakery');
      await p.click('#clientMore summary');
      const [b] = await Promise.all([p.waitForEvent('download'), p.click('#clientBackup')]);
      const saved = fs.readFileSync(await b.path());
      await p.click('#clientDelete');
      assert.match(await p.textContent('#clientDelete'), /Delete Maple Bakery and its settings\?/);
      await p.click('#clientDelete');
      assert.equal(await p.locator('#clientSelect option').count(), 2);
      await p.click('#clientMsg button');
      await p.setInputFiles('#fileInput', bank);
      await p.waitForSelector('#preview table');
      assert.deepEqual(await names(), ['Amazon', 'Maple Rent']);
      await p.fill('#clientRename', 'Maple & Co'); await p.press('#clientRename', 'Enter');
      assert.match(await p.textContent('#clientSelect'), /Maple & Co/);

      // On another computer.
      const c2 = await browser.newContext(), p2 = await c2.newPage();
      p2.on('pageerror', (e) => errs.push(e.message));
      await p2.goto(base);
      await p2.click('label[for=p-quickbooks]');
      await logIn(p2); await proBadge(p2);
      await p2.click('#clientMore summary');
      await p2.setInputFiles('#clientFile', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
      await p2.waitForFunction(() => /isn’t an Importoro/.test(document.getElementById('clientMsg').textContent));
      await p2.setInputFiles('#clientFile', { name: 'b.json', mimeType: 'application/json', buffer: saved });
      await p2.waitForFunction(() => /2 new clients/.test(document.getElementById('clientMsg').textContent));
      await p2.selectOption('#clientSelect', { label: 'Birch Co' });
      await p2.setInputFiles('#fileInput', bank);
      await p2.waitForSelector('#preview table');
      assert.equal(await p2.$eval('#preview tbody tr', (r) => r.cells[2].textContent), 'Birch stock');
      await p2.setViewportSize({ width: 375, height: 800 });
      assert.ok(await p2.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
      await c2.close();
      assert.deepEqual(errs, []);
      await c.close();
    });

    await t.test('price changes: the counts are free, Pro gets the list and a file with only what changed', async () => {
      const c = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } }), p = await c.newPage();
      const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      const list = (name, rows) => ({ name, mimeType: 'text/csv', buffer: Buffer.from('Item SKU,Product Name,Retail Price\n' + rows.join('\n')) });
      await p.goto(base);
      await p.click('label[for=p-shopify]');
      await p.setInputFiles('#fileInput', list('december.csv', ['m-1,Mug,$12.00', 'p-1,Plate,$180.00', 'b-1,Bowl,$5.00', 's-1,Spoon,$3.00']));
      await p.waitForSelector('#priceBox:not(.hidden)');
      await p.setInputFiles('#priceFile', list('november.csv', ['m-1,Mug,$10.00', 'p-1,Plate,$18.00', 'b-1,Bowl,$5.00', 'f-1,Fork,$2.00']));
      await p.waitForFunction(() => document.getElementById('priceHeadline').textContent);
      assert.equal(await p.textContent('#priceHeadline'), '2 prices went up, 1 new product, 1 product gone');
      assert.match(await p.textContent('#priceMsg'), /Compared with november\.csv\. 1 price changed by half or more.*Get Pro/);
      assert.equal(await p.locator('#priceTable tr').count(), 0);
      assert.ok(await p.isHidden('#priceUpdate'));

      await logIn(p); await proBadge(p);
      assert.deepEqual(await p.$$eval('#priceTable tbody tr', (t) => t.map((r) => [...r.cells].map((x) => x.textContent))),
        [['Plate', '18.00', '180.00', '+900%'], ['Mug', '10.00', '12.00', '+20%'], ['Spoon', '', '3.00', 'New'], ['Fork', '2.00', '', 'Gone']]);
      if (SHOTS) { await p.waitForTimeout(3600); await p.locator('#priceBox').screenshot({ path: path.join(SHOTS, 'prices.png') }); }
      const td = p.locator('#preview tbody tr').nth(1).locator('td').nth(3); // fix the typo first
      await td.click(); await td.fill('18.00'); await td.press('Enter');
      const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#priceUpdate')]);
      assert.equal(dl.suggestedFilename(), 'december_changes_only.csv');
      const text = fs.readFileSync(await dl.path(), 'utf8');
      assert.match(text, /Mug/); assert.match(text, /Spoon/); assert.doesNotMatch(text, /Plate|Bowl|Fork/);

      // An earlier list as a PDF shows progress while it's read; the result and the edit come back.
      await p.setInputFiles('#priceFile', path.join(FIX, 'supplier-pricelist.pdf'));
      await p.waitForFunction(() => /None of the products/.test(document.getElementById('priceMsg').textContent));
      assert.equal(await td.textContent(), '18.00');
      await p.setInputFiles('#priceFile', path.join(FIX, 'corrupt.pdf'));
      await p.waitForFunction(() => /couldn’t open this PDF/.test(document.getElementById('priceMsg').textContent));
      assert.equal(await td.textContent(), '18.00');
      await p.click('label[for=p-quickbooks]');
      assert.ok(await p.isHidden('#priceBox'));
      await p.click('label[for=p-shopify]');
      await p.setViewportSize({ width: 375, height: 800 });
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
      assert.deepEqual(errs, []);
      await c.close();
    });

    await t.test('sales and fees: free is offered it, Pro gets both lines, also for combined files', async () => {
      const c = await browser.newContext({ acceptDownloads: true, viewport: { width: 1360, height: 900 } });
      const p = await c.newPage();
      const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      await p.goto(base);
      await p.click('label[for=p-quickbooks]');
      const month = (m, a, f) => ({ name: 'paypal-' + m + '.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Name,Type,Status,Currency,Gross,Fee,Net,Transaction ID\n0' + m + '/05/2026,Joe Buyer,Website Payment,Completed,USD,' + a + ',-' + f + ',' + (a - f).toFixed(2) + ',A' + m + '\n0' + m + '/09/2026,Ann Buyer,Website Payment,Completed,USD,50.00,-2.00,48.00,B' + m + '\n') });
      const amounts = () => p.$$eval('#preview tbody tr', (rs) => rs.map((r) => r.cells[3].textContent));
      await p.setInputFiles('#fileInput', month(1, 100, 3.2));
      await openTools(p);
      assert.match(await p.textContent('#feeHeadline'), /5\.20 in fees was taken out of 2 payments/);
      assert.deepEqual(await amounts(), ['96.80', '48.00']);
      await p.click('#optFees');
      assert.match(await p.textContent('#feeMsg'), /part of Pro/);
      assert.equal(await p.isChecked('#optFees'), false);
      assert.deepEqual(await amounts(), ['96.80', '48.00']);

      await logIn(p); await proBadge(p);
      await p.click('#optFees');
      await p.waitForFunction(() => document.querySelectorAll('#preview tbody tr').length === 4);
      assert.deepEqual(await amounts(), ['100.00', '-3.20', '50.00', '-2.00']);
      if (SHOTS) await p.locator('#tool').screenshot({ path: path.join(SHOTS, 'fees.png') });

      await p.setInputFiles('#fileInput', [month(1, 100, 3.2), month(2, 200, 6.4)]);
      await p.waitForFunction(() => /13\.60 in fees/.test(document.getElementById('feeHeadline').textContent));
      await openTools(p);
      if (!(await p.isChecked('#optFees'))) await p.click('#optFees');
      await p.waitForFunction(() => document.querySelectorAll('#preview tbody tr').length === 8);
      assert.deepEqual(await amounts(), ['100.00', '-3.20', '50.00', '-2.00', '200.00', '-6.40', '50.00', '-2.00']);

      // A file with no fees doesn't show the box.
      await p.setInputFiles('#fileInput', path.join(FIX, 'qb-chase-style.csv'));
      await p.waitForFunction(() => document.getElementById('feeBox').classList.contains('hidden'));
      assert.deepEqual(errs, []);
      await c.close();
    });

    await t.test('card files: purchases are money out, .QBO is a credit card, and the signs can be swapped', async () => {
      const c = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const p = await c.newPage();
      await p.goto(base);
      await p.click('label[for=p-quickbooks]');
      const amounts = () => p.$$eval('#preview tbody tr', (rs) => rs.map((r) => r.cells[3].textContent));
      const amex = 'Date,Description,Amount\n01/06/2026,DELTA AIR LINES,320.00\n01/08/2026,STAPLES,15.00\n01/11/2026,UBER,11.00\n01/15/2026,AUTOPAY PAYMENT - THANK YOU,-300.00\n';
      await p.setInputFiles('#fileInput', { name: 'activity.csv', mimeType: 'text/csv', buffer: Buffer.from(amex) });
      await p.waitForSelector('#result:not(.hidden)');
      assert.deepEqual(await amounts(), ['-320.00', '-15.00', '-11.00', '300.00']);
      assert.equal(await p.$eval('#qboType', (s) => s.selectedOptions[0].textContent), 'Credit card');
      assert.ok(await p.isVisible('#swapWrap'));
      await p.click('#optSwap');
      await p.waitForFunction(() => document.querySelector('#preview tbody tr').cells[3].textContent === '320.00');
      assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no sideways scrolling');
      // The next file starts fresh, and an ordinary bank file is left as it is.
      await p.setInputFiles('#fileInput', { name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from('Date,Description,Amount\n01/06/2026,Rent,-900.00\n01/08/2026,Client,1500.00\n') });
      await p.waitForFunction(() => document.querySelectorAll('#preview tbody tr').length === 2);
      assert.equal(await p.isChecked('#optSwap'), false);
      assert.deepEqual(await amounts(), ['-900.00', '1500.00']);
      assert.notEqual(await p.$eval('#qboType', (s) => s.selectedOptions[0].textContent), 'Credit card');
      await c.close();
    });

    await t.test('landing page button opens the tool set up for Xero, and account codes can be changed', async () => {
      const ctx11 = await browser.newContext();
      const p11 = await ctx11.newPage();
      await p11.goto(base + 'tools/bank-statement-to-xero/');
      await p11.click('.lp-cta a >> nth=0');
      await p11.waitForSelector('#tool');
      assert.equal(await p11.inputValue('#qbLayout'), 'xero-coded');
      assert.ok(await p11.isVisible('#taxWrap'));
      await p11.fill('#taxRate', 'Tax Exempt');
      await p11.click('#pasteToggle');
      await p11.fill('#pasteInput', 'Date,Description,Amount\n01/03/2026,STARBUCKS #1234,-5.40\n01/04/2026,Shopify payout,812.00\n');
      await p11.click('#pasteBtn');
      await p11.waitForSelector('#catSummary .code-input');
      let heads = await p11.$$eval('#preview th:not(.rownum)', (t) => t.map((x) => x.textContent));
      assert.deepEqual(heads, ['Date', 'Amount', 'Payee', 'Description', 'Reference', 'Account Code', 'Tax Rate']);
      const meals = p11.locator('#catSummary .code-input[aria-label="Xero account code for Meals"]');
      assert.equal(await meals.inputValue(), '420');
      await meals.fill('421'); await meals.press('Enter'); await meals.evaluate((e) => e.dispatchEvent(new Event('change')));
      await p11.waitForFunction(() => document.querySelector('#preview tbody tr').cells[6].textContent === '421');
      const row = await p11.$$eval('#preview tbody tr:first-child td', (t) => t.map((x) => x.textContent));
      assert.equal(row[row.length - 1], 'Tax Exempt');
      // Remembered on this device.
      await p11.reload();
      await p11.click('#pasteToggle');
      await p11.fill('#pasteInput', 'Date,Description,Amount\n01/03/2026,STARBUCKS #1234,-5.40\n01/04/2026,Shopify payout,812.00\n');
      await p11.click('#pasteBtn');
      await p11.waitForSelector('#catSummary .code-input');
      assert.equal(await p11.locator('#catSummary .code-input[aria-label="Xero account code for Meals"]').inputValue(), '421');
      await ctx11.close();
    });

    await t.test('demo video opens in a dialog, plays, and closes', async () => {
      const ctx12 = await browser.newContext();
      const p12 = await ctx12.newPage();
      const videoRequests = [];
      p12.on('request', (r) => { if (/importoro-demo\.(webm|mp4)/.test(r.url())) videoRequests.push(r.url()); });
      await p12.goto(base);
      assert.equal(videoRequests.length, 0, 'video is not downloaded until opened');
      await p12.click('#demoBtn');
      assert.ok(await p12.evaluate(() => document.getElementById('demoDialog').open));
      await p12.waitForFunction(() => { const v = document.getElementById('demoVideo'); return v.readyState >= 2 && v.duration > 40; }, null, { timeout: 15000 });
      await p12.keyboard.press('Escape');
      await p12.waitForFunction(() => !document.getElementById('demoDialog').open && document.getElementById('demoVideo').paused);
      await p12.click('#demoThumb');
      assert.ok(await p12.evaluate(() => document.getElementById('demoDialog').open), 'thumbnail opens the video too');
      await p12.click('#demoTry');
      assert.ok(!(await p12.evaluate(() => document.getElementById('demoDialog').open)));
      await ctx12.close();
    });

    await t.test('before/after slider shows the real cleaner output and moves', async () => {
      await page.goto(base);
      await page.waitForSelector('.ba-after tbody tr');
      const after = await page.$$eval('.ba-after tbody tr', (rs) => rs.map((r) => [...r.cells].map((c) => c.textContent.trim())));
      assert.deepStrictEqual(after.map((r) => r[r.length - 1]), ['-4.75', '-12.40', '1250.00', '-950.00']);
      assert.ok(after.some((r) => r.includes('Café Lumière')));
      assert.equal(await page.$$eval('.ba-before tbody tr', (rs) => rs.length), 8);
      await page.$eval('#baRange', (r) => { r.value = 20; r.dispatchEvent(new Event('input')); });
      assert.equal(await page.$eval('.ba-stage', (e) => e.style.getPropertyValue('--ba')), '20%');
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
