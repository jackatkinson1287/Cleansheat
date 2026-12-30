// Transfers, the monthly summary, client questions and receipts, in a real Chrome.
//   node --test tests/bookkeeping-e2e.test.js   (set SHOTS_DIR to keep pictures)
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) {
  try { ({ chromium } = require(path.join(require('child_process').execSync('npm root -g').toString().trim(), 'playwright'))); } catch (e2) { chromium = null; }
}
const ROOT = path.join(__dirname, '..'), SHOTS = process.env.SHOTS_DIR;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' };
const csv = (name, text) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
// Opens every line of the to-do list, so the tools inside can be used.
const openTools = async (p) => {
  await p.waitForSelector('#todoBox:not(.hidden)');
  await p.evaluate(() => { document.getElementById('todoMore').open = true; document.querySelectorAll('#todoBox li:not(.hidden) .todo-item[aria-expanded=false]').forEach((b) => b.click()); });
};

test('bookkeeping features work in a real browser', { skip: !chromium && 'Playwright not installed', timeout: 180000 }, async (t) => {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]), file = path.join(ROOT, url.endsWith('/') ? url + 'index.html' : url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }); fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const errors = [], offsite = [];
  const open = async (pro, viewport) => {
    const c = await browser.newContext({ acceptDownloads: true, viewport: viewport || { width: 1360, height: 900 } }), p = await c.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('request', (r) => { if (!/^(data|blob):/.test(r.url()) && !r.url().startsWith(base)) offsite.push(r.url()); });
    await p.addInitScript((on) => { window.print = () => { window.top.printed = document.documentElement.outerHTML; }; if (on) localStorage.setItem('io_pro_seen', String(Date.now())); }, pro);
    await p.goto(base); await p.click('label[for=p-quickbooks]');
    return p;
  };
  const save = async (p, sel) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(sel)]); return { name: d.suggestedFilename(), data: fs.readFileSync(await d.path()) }; };
  const shot = async (p, sel, name) => { if (SHOTS) await p.locator(sel).screenshot({ path: path.join(SHOTS, name + '.png') }); };
  const money = (p) => p.$$eval('#catSummary tbody tr', (rows) => Object.fromEntries(rows.map((r) => [r.cells[0].textContent, r.cells[2].textContent + '/' + r.cells[3].textContent])));

  const checking = csv('checking.csv', 'Date,Description,Amount\n10/30/2026,Client payment,2000.00\n11/02/2026,Online transfer to savings,-500.00\n11/04/2026,CHECK 1023,-400.00\n11/06/2026,OFFICE DEPOT #123,-19.99\n11/09/2026,Starbucks,-7.35\n11/12/2026,CHECK 1024,-60.00\n11/28/2026,Rent,-900.00\n');
  const savings = csv('savings.csv', 'Date,Description,Amount\n11/01/2026,Interest paid,1.25\n11/03/2026,Transfer from checking,500.00\n11/30/2026,Interest paid,1.30\n');
  try {
    await t.test('free visitors see what was found, and Pro is offered', async () => {
      const p = await open(false);
      await p.setInputFiles('#fileInput', [checking, savings]);
      await openTools(p);
      assert.match(await p.textContent('#moveHeadline'), /Found 1 transfer between these accounts, 500\.00/);
      for (const id of ['#movePro', '#sumPro', '#taxPro', '#askPro', '#recPro']) assert.ok(await p.isHidden(id), id);
      for (const id of ['#moveMsg', '#sumMsg', '#taxMsg', '#askMsg', '#recMsg']) assert.match(await p.getAttribute(id + ' a', 'href'), /^https:\/\/buy\.stripe\.com\//);
      assert.equal((await money(p)).Transfer, '500.00/500.00');
      await p.setInputFiles('#fileInput', [checking]);
      await p.waitForSelector('#moveBox', { state: 'hidden' });
      await p.click('label[for=p-shopify]');
      for (const id of ['#moveBox', '#sumBox', '#taxBox', '#askBox', '#recBox']) assert.ok(await p.isHidden(id), id);
    });

    await t.test('one to-do list: what needs doing first, reports tucked away, and each line opens its tool', async () => {
      const q = await open(true), lines = (sel) => q.$$eval(sel + ' > li:not(.hidden) .todo-item b', (b) => b.map((x) => x.textContent));
      await q.setInputFiles('#fileInput', [checking, savings]);
      await q.waitForSelector('#todoBox:not(.hidden)');
      assert.equal(await q.textContent('#todoTitle'), 'To do (1)');
      assert.deepEqual(await lines('#todoNow'), ['3 payments need an answer from your client']);
      assert.deepEqual(await lines('#todoDone'), ['Every account passed the year check', '1 transfer left out of income and spending']);
      assert.deepEqual(await lines('#todoExtra'), ['Skip what’s already in QuickBooks', 'Match receipts to 5 payments', 'Money in and out, month by month', 'What each contractor was paid']);
      for (const id of ['#yearBox', '#moveBox', '#askBox', '#recBox', '#sumBox', '#taxBox']) assert.ok(await q.isHidden(id), id);
      await shot(q, '#todoBox', 'todo');
      // The keyboard opens and closes a tool, and focus stays on its line.
      await q.focus('#todoNow li:not(.hidden) .todo-item'); await q.keyboard.press('Enter');
      assert.ok(await q.isVisible('#askSave') && await q.isHidden('#moveBox'));
      await shot(q, '#todoBox', 'todo-open');
      // Answering everything finishes the line, but it stays put until it's closed.
      const [d] = await Promise.all([q.waitForEvent('download'), q.click('#askSave')]);
      const lined = fs.readFileSync(await d.path(), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/).map((l, i) => (i ? l.replace(/,?$/, ',') + 'Office rent' : l));
      await q.setInputFiles('#askFile', csv('filled.csv', lined.join('\n')));
      await q.waitForFunction(() => /Added 3 answers/.test(document.getElementById('askMsg').textContent));
      assert.deepEqual(await lines('#todoNow'), ['Every payment is explained']);
      assert.ok(await q.isVisible('#askMsg'));
      assert.equal(await q.textContent('#todoTitle'), 'Nothing needs your attention');
      await q.click('#todoNow li:not(.hidden) .todo-item');
      assert.deepEqual(await lines('#todoNow'), []);
      assert.equal((await lines('#todoDone')).length, 3);
      assert.equal(await q.evaluate(() => document.activeElement.textContent.includes('Every payment is explained')), true);
      // A missing month is named, the next file starts with everything closed, and a price list has no to-do list.
      const H = 'Date,Description,Amount\n';
      await q.setInputFiles('#fileInput', ['01', '02', '04'].map((m) => csv('bank-' + m + '.csv', H + m + '/05/2026,Rent,-900.00\n' + m + '/20/2026,Client payment,2000.00\n')));
      await q.waitForFunction(() => /March 2026 is missing/.test(document.getElementById('todoNow').textContent));
      assert.ok(await q.isHidden('#yearBox'));
      await q.click('label[for=p-shopify]');
      assert.ok(await q.isHidden('#todoBox'));
      await q.context().close();
      const f = await open(false);
      await f.setInputFiles('#fileInput', [checking, savings]);
      await f.waitForSelector('#todoBox:not(.hidden)');
      assert.match(await f.textContent('#todoNow'), /1 transfer is counted as income and spending/);
      await shot(f, '#todoBox', 'todo-free');
      await f.context().close();
    });

    await t.test('the same charge on two cards stays, and each account gets its own .QBO', async () => {
      const q = await open(true), H = 'Date,Description,Amount\n';
      await q.setInputFiles('#fileInput', [csv('visa-4481.csv', H + '01/05/2026,NETFLIX.COM,-15.49\n01/06/2026,SHELL,-40.00\n'), csv('mastercard-2222.csv', H + '01/05/2026,NETFLIX.COM,-15.49\n01/09/2026,UBER,-12.00\n')]);
      await q.waitForFunction(() => /4 rows/.test(document.getElementById('chips').textContent));
      assert.match(await q.textContent('#qboEach'), /2 files in a zip, one for each account: Visa, Mastercard/);
      assert.ok(await q.isHidden('#qboType'));
      const z = await save(q, '#qboBtn'), text = z.data.toString('latin1');
      assert.equal(z.name, 'importoro-2-accounts-qbo.zip');
      const [visa, master] = text.split('OFXHEADER:100').slice(1);
      assert.ok(/<ACCTID>4481/.test(visa) && /SHELL/.test(visa) && /NETFLIX/.test(visa) && !/UBER/.test(visa));
      assert.ok(/<ACCTID>2222/.test(master) && /UBER/.test(master) && /NETFLIX/.test(master) && !/SHELL/.test(master));
      await q.setInputFiles('#fileInput', [csv('jan.csv', H + '01/30/2026,SHELL,-40.00\n01/31/2026,UBER,-12.00\n'), csv('feb.csv', H + '01/31/2026,UBER,-12.00\n02/02/2026,LYFT,-9.00\n')]);
      await q.waitForFunction(() => /1 duplicate removed/.test(document.getElementById('chips').textContent));
      assert.ok(await q.isHidden('#qboEach') && await q.isVisible('#qboType'));
      await q.close();
    });

    const p = await open(true);
    await p.setInputFiles('#fileInput', [checking, savings]);
    await openTools(p);
    await t.test('transfers leave income and spending, and can be refused', async () => {
      assert.equal((await money(p)).Transfer, undefined);
      assert.match(await p.textContent('#sumHeadline'), /Money in 2,002\.55, money out 1,387\.34/);
      await shot(p, '#moveBox', 'transfers');
      await p.click('#moveTable .link-btn');
      assert.equal((await money(p)).Transfer, '500.00/500.00');
      assert.match(await p.textContent('#sumHeadline'), /Money in 2,502\.55/);
      await p.click('#moveTable .link-btn');
      assert.equal((await money(p)).Transfer, undefined);
      const list = (await save(p, '#moveSave')).data.toString();
      assert.match(list, /500\.00,11\/02\/2026,Checking,Online transfer to savings,11\/03\/2026,Savings,Transfer from checking,Transfer/);
      // The year check looks at one account at a time.
      assert.deepEqual(await p.$$eval('#yearAccount option', (o) => o.map((x) => x.textContent)), ['Checking', 'Savings']);
      await p.selectOption('#yearAccount', '1');
      assert.equal(await p.locator('#yearMonths > div').count(), 1);
    });
    await t.test('the monthly report prints one page a month, or just one', async () => {
      await p.fill('#sumClient', 'Maple & Co');
      await shot(p, '#sumBox', 'summary');
      await p.click('#sumPrint'); await p.waitForFunction(() => window.printed);
      const html = await p.evaluate(() => window.printed);
      assert.equal(html.match(/<section>/g).length, 2);
      assert.match(html, /November 2026: Maple &amp; Co/);
      assert.match(html, /500\.00 moved between your own accounts/);
      if (SHOTS) { const q = await p.context().newPage(); await q.setContent(html); await q.pdf({ path: path.join(SHOTS, 'summary-report.pdf'), format: 'Letter' }); await q.close(); }
      await p.evaluate(() => { window.printed = null; });
      await p.selectOption('#sumMonth', { label: 'November 2026' });
      await p.click('#sumPrint'); await p.waitForFunction(() => window.printed);
      assert.equal((await p.evaluate(() => window.printed)).match(/<section>/g).length, 1);
    });
    await t.test('contractor totals name who was paid, leave cards out, and can be printed', async () => {
      const q = await open(true);
      const bank = csv('bank-2026.csv', 'Date,Description,Amount\n02/03/2026,ZELLE TO SAMS PLUMBING 8812,-2100.00\n04/09/2026,SAMS PLUMBING LLC DES:PMT ID:11,-2100.00\n05/11/2026,Zelle payment to Maria Lopez JPM99abc,-850.00\n06/01/2026,CHECK 1023,-400.00\n06/02/2026,WIRE TO ACME STEEL INC,-9000.00\n06/09/2026,Starbucks,-7.35\n');
      const card = csv('visa-card.csv', 'Transaction Date,Post Date,Description,Category,Type,Amount\n03/01/2026,03/02/2026,BRIGHT LEGAL SERVICES,Professional Services,Sale,-3000.00\n03/04/2026,03/05/2026,OFFICE DEPOT,Shopping,Sale,-40.00\n03/09/2026,03/09/2026,Payment Thank You,,Payment,500.00\n');
      await q.setInputFiles('#fileInput', [bank, card]);
      await openTools(q);
      assert.match(await q.textContent('#taxHeadline'), /1 person or business was paid \$2,000 or more in 2026/);
      const table = await q.$$eval('#taxTable tbody tr', (l) => l.map((r) => [r.cells[0].firstChild.textContent, r.cells[2].textContent, r.querySelector('input').checked]));
      assert.deepEqual(table, [['SAMS PLUMBING LLC', '4,200.00', true], ['Maria Lopez', '850.00', true], ['ACME STEEL INC', '9,000.00', false], ['BRIGHT LEGAL SERVICES', '0.00', false]]);
      assert.match(await q.textContent('#taxMsg'), /1 payment doesn’t say who was paid \(400\.00/);
      await q.fill('#taxClient', 'Maple & Co');
      await shot(q, '#taxBox', 'contractors');
      await q.check('#taxTable input[aria-label="Count ACME STEEL INC"]');
      assert.match(await q.textContent('#taxHeadline'), /2 people or businesses/);
      await q.uncheck('#taxTable input[aria-label="Count ACME STEEL INC"]');
      const out = await save(q, '#taxSave');
      assert.match(out.name, /_contractors_2026\.csv$/);
      assert.match(out.data.toString(), /SAMS PLUMBING LLC,2026,2,4200\.00/);
      await q.click('#taxPrint'); await q.waitForFunction(() => window.printed);
      const html = await q.evaluate(() => window.printed);
      assert.match(html, /Contractor totals 2026: Maple &amp; Co[\s\S]*February 1, 2027[\s\S]*4,200\.00/);
      if (SHOTS) { const r = await q.context().newPage(); await r.setContent(html); await r.pdf({ path: path.join(SHOTS, 'contractor-totals.pdf'), format: 'Letter' }); await r.close(); }
      await q.context().close();
    });
    await t.test('repeating bills: everyone can list, download and print them, free or Pro', async () => {
      const mm = (m) => String(m).padStart(2, '0'), months = (from, to, f) => Array.from({ length: to - from + 1 }, (_, i) => f(mm(from + i), from + i)).join('\n');
      const bank = csv('checking-2026.csv', 'Date,Description,Amount\n' + months(1, 12, (m, n) => `${m}/01/2026,Client payment,${2000 + n}.00\n${m}/03/2026,ADOBE 408-536-6000 CA,-${n < 6 ? 54.99 : 59.99}\n${m}/10/2026,Online transfer to savings,-500.00` + (n < 7 ? `\n${m}/12/2026,DROPBOX*8841,-11.99` : '') + `\n${m}/28/2026,STAPLES #${n},-${10 + n * 13}.20`) + '\n');
      const savings = csv('savings-2026.csv', 'Date,Description,Amount\n' + months(1, 12, (m) => `${m}/11/2026,Transfer from checking,500.00\n${m}/28/2026,Interest paid,1.25`) + '\n');
      // Free and Pro visitors get the same list, download and printed page.
      for (const pro of [false, true]) {
        const q = await open(pro);
        await q.setInputFiles('#fileInput', [bank, savings]);
        // In plain sight, not inside the closed "Reports and extras".
        const line = q.locator('#todoDone .todo-item', { hasText: 'Repeating bills' });
        await line.waitFor({ state: 'visible' });
        assert.equal(await line.textContent(), '2 repeating bills foundRepeating bills · 2 worth checking' + (pro ? '' : ' · Free'));
        await openTools(q);
        assert.match(await q.textContent('#billHeadline'), /^2 repeating bills found, about 719\.88 over a year\.$/);
        assert.equal(await q.$('#billBox .pro-tag, #billBox a'), null);
        const table = await q.$$eval('#billTable tbody tr', (l) => l.map((r) => [r.cells[0].firstChild.textContent, r.cells[1].textContent, r.cells[2].textContent, r.cells[3].textContent, [...r.querySelectorAll('.bill-flag')].map((x) => x.textContent).join()]));
        assert.deepEqual(table, [['Adobe', '12/03/2026', '59.99', '719.88', 'Up from 54.99 in June 2026'], ['Dropbox', '06/12/2026', '11.99', 'Stopped', 'Stopped: nothing after Jun 12, 2026']]);
        await q.fill('#billClient', 'Maple & Co');
        await shot(q, '#billBox', pro ? 'bills' : 'bills-free');
        const out = await save(q, '#billSave');
        assert.match(out.name, /_repeating_bills\.csv$/);
        assert.match(out.data.toString(), /Adobe,Every month,59\.99,12\/03\/2026,719\.88,[^\n]*,12,Up from 54\.99 in June 2026/);
        await q.click('#billPrint'); await q.waitForFunction(() => window.printed);
        const html = await q.evaluate(() => window.printed);
        assert.match(html, /Repeating bills: Maple &amp; Co[\s\S]*Adobe[\s\S]*Stopped[\s\S]*Dropbox/);
        if (SHOTS) { const r = await q.context().newPage(); await r.setContent(html); await r.pdf({ path: path.join(SHOTS, 'repeating-bills.pdf'), format: 'Letter' }); await r.close(); }
        await q.context().close();
      }
      const q = await open(true);
      await q.setInputFiles('#fileInput', [bank, savings]); await openTools(q);
      // The client folder fills in the name, and another file starts a new list.
      await q.click('#clientNew'); await q.fill('#clientName', 'Oak Dental'); await q.press('#clientName', 'Enter');
      assert.equal(await q.inputValue('#billClient'), 'Oak Dental');
      await q.setInputFiles('#fileInput', [checking]);
      await q.waitForSelector('#billBox', { state: 'hidden' });
      await q.context().close();
      const phone = await open(true, { width: 375, height: 800 });
      await phone.setInputFiles('#fileInput', [bank, savings]); await openTools(phone);
      assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await shot(phone, '#billBox', 'bills-phone'); await phone.context().close();
    });
    await t.test('questions go out, answers come back and stay when settings change', async () => {
      assert.match(await p.textContent('#askHeadline'), /3 payments aren’t clear/);
      await p.fill('#askLeast', '100');
      assert.match(await p.textContent('#askSave'), /Download 2 questions/);
      await p.fill('#askLeast', '');
      const q = await save(p, '#askSave');
      assert.match(q.name, /_questions\.csv$/);
      const lines = q.data.toString().replace(/^\uFEFF/, '').trim().split(/\r?\n/);
      const back = lines.map((l) => (/CHECK 1023/.test(l) ? l.replace(/,?$/, ',') + 'New laptop from Dell' : l)).map((l) => l.replace(',,New', ',New'));
      await shot(p, '#askBox', 'questions');
      await p.setInputFiles('#askFile', csv('filled.csv', back.join('\n')));
      await p.waitForFunction(() => /Added 1 answer /.test(document.getElementById('askMsg').textContent));
      assert.match(await p.textContent('#askMsg'), /2 questions are still blank/);
      assert.match(await p.textContent('#preview'), /CHECK 1023: New laptop from Dell/);
      assert.equal((await money(p)).Equipment, '400.00/');
      await p.check('#optCategories');
      assert.match(await p.textContent('#preview'), /CHECK 1023: New laptop from DellEquipment|CHECK 1023: New laptop from Dell-400\.00Equipment/);
      const out = (await save(p, '#downloadBtn')).data.toString();
      assert.match(out, /CHECK 1023: New laptop from Dell,-400\.00,Equipment/);
      assert.match(out, /Online transfer to savings,-500\.00,Transfer/);
      await p.setInputFiles('#askFile', csv('wrong.csv', 'Date,Amount\n1,2'));
      await p.waitForFunction(() => /question list/.test(document.getElementById('askMsg').textContent));
      assert.match(await p.textContent('#preview'), /New laptop from Dell/);
    });
    await t.test('receipt photos and PDFs find their payment', async () => {
      const q = await browser.newPage({ viewport: { width: 420, height: 560 } });
      const paper = (shop, lines) => `<body style="margin:24px;font:17px monospace;background:#fff"><h2 style="margin:0">${shop}</h2>${lines.map(([a, b]) => `<div style="display:flex;justify-content:space-between"><span>${a}</span><span>${b}</span></div>`).join('')}</body>`;
      await q.setContent(paper('OFFICE DEPOT', [['12 Main Street', ''], ['11/04/2026', '14:22'], ['Copy paper', '12.99'], ['Blue pens', '5.50'], ['SUBTOTAL', '18.49'], ['TAX', '1.50'], ['TOTAL', '$19.99'], ['VISA', '19.99']]));
      // A phone photo: tilted, a little blurry, on a dark table.
      await q.evaluate(() => { const d = document.createElement('div'); d.style.cssText = 'margin:40px 20px;padding:18px;background:#f4f1ea;color:#444;transform:rotate(2.5deg);filter:blur(.5px)'; d.append(...document.body.childNodes); document.body.append(d); document.body.style.cssText += ';margin:0;background:#6b5f50'; });
      const depot = await q.screenshot();
      await q.setContent(paper('STARBUCKS', [['Nov 9, 2026', ''], ['Latte', '7.35'], ['Total', '7.35']]));
      const coffee = await q.pdf();
      await q.setContent(paper('LOWES', [['11/20/2026', ''], ['Hammer', '88.10'], ['Total', '88.10']]));
      const lost = await q.screenshot(); await q.close();
      const chars = (await p.textContent('#recHeadline'));
      assert.match(chars, /5 payments may need a receipt/);
      await p.setInputFiles('#recFile', [{ name: 'IMG_1.png', mimeType: 'image/png', buffer: depot }, { name: 'coffee.pdf', mimeType: 'application/pdf', buffer: coffee }, { name: 'IMG_2.png', mimeType: 'image/png', buffer: lost }, csv('notes.csv', 'a,b')]);
      await p.waitForFunction(() => /Couldn’t read notes\.csv/.test(document.getElementById('recMsg').textContent), null, { timeout: 90000 });
      assert.match(await p.textContent('#recHeadline'), /2 of 3 receipts matched\. 3 payments have no receipt/);
      const picked = await p.$$eval('#recTable select', (s) => s.map((x) => x.selectedOptions[0].textContent));
      assert.match(picked[0], /OFFICE DEPOT/); assert.match(picked[1], /Starbucks/); assert.equal(picked[2], 'No payment found');
      await shot(p, '#recBox', 'receipts');
      await p.setInputFiles('#recFile', [{ name: 'again.pdf', mimeType: 'application/pdf', buffer: coffee }]);
      await p.waitForFunction(() => /1 receipt was already here/.test(document.getElementById('recMsg').textContent));
      assert.equal(await p.locator('#recTable select').count(), 3);
      const zip = (await save(p, '#recZip')).data.toString('latin1');
      for (const name of ['2026-11-06 OFFICE DEPOT #123 19.99.png', '2026-11-09 Starbucks 7.35.pdf', 'No payment found/IMG_2.png', 'Payments without a receipt.csv']) assert.ok(zip.includes(name), name);
      // Choosing by hand sticks, also after the file is cleaned again.
      await p.locator('#recTable select').first().selectOption('');
      assert.match(await p.textContent('#recHeadline'), /1 of 3 receipts matched/);
      await p.uncheck('#optCategories');
      assert.match(await p.textContent('#recHeadline'), /1 of 3 receipts matched/);
      assert.doesNotMatch((await save(p, '#recMissing')).data.toString(), /Starbucks/);
      // Statements are still read properly after receipts.
      await p.setInputFiles('#fileInput', [checking]);
      await p.waitForFunction(() => /may need a receipt/.test(document.getElementById('recHeadline').textContent));
    });
    await t.test('payments already in QuickBooks are left out of every download, and can be kept', async () => {
      const q = await open(true), list = csv('Transaction Report.csv', 'My Company,,,,,,\nTransaction Report,,,,,,\n,,,,,,\nDate,Transaction Type,Num,Name,Memo/Description,Amount,Balance\nChecking,,,,,,\n10/30/2026,Deposit,,Client payment,,"2,000.00","2,000.00"\n11/27/2026,Expense,,Landlord,November rent,-900.00,"1,100.00"\n11/03/2026,Check,1023,Dell,,-400.00,700.00\n11/12/2026,Check,1099,Someone,,-60.00,640.00\n11/07/2026,Expense,,Staples,,-19.99,620.01\nTotal for Checking,,,,,$620.01,\n');
      await q.setInputFiles('#fileInput', [checking]);
      await openTools(q);
      const line = () => q.$eval('#bookBox', (b) => b.closest('li').querySelector('.todo-item b').textContent);
      assert.equal(await line(), 'Skip what’s already in QuickBooks');
      await q.setInputFiles('#bookFile', [csv('people.csv', 'Name,Email\nA,a@b.c\n')]);
      await q.waitForFunction(() => /couldn’t find the dates and amounts/.test(document.getElementById('bookMsg').textContent));
      await q.setInputFiles('#bookFile', [list]);
      await q.waitForSelector('#bookTable tbody tr');
      assert.equal(await line(), '1 payment might already be in QuickBooks');
      assert.match(await q.textContent('#bookHeadline'), /3 payments are already in QuickBooks/);
      assert.match(await q.innerText('#bookTable tbody tr:first-child').then((x) => x.replace(/\s+/g, ' ')), /OFFICE DEPOT.*Staples/);
      assert.equal(await q.textContent('#downloadBtn'), 'Download the 4 new rows as CSV');
      await shot(q, '#todoBox', 'inbooks');
      let file = (await save(q, '#downloadBtn')).data.toString();
      assert.match(file, /OFFICE DEPOT/i); assert.match(file, /1024/); assert.doesNotMatch(file, /1023|Rent|Client payment/i);
      await q.click('#bookTable tbody tr:first-child button:text("Leave out")');
      assert.equal(await line(), '4 payments already in QuickBooks left out');
      await q.click('#bookTable button[aria-label="Keep: Rent"]');
      file = (await save(q, '#downloadBtn')).data.toString();
      assert.match(file, /Rent/); assert.doesNotMatch(file, /OFFICE DEPOT/i); assert.equal(file.trim().split(/\r?\n/).length, 5);
      // Reports still count everything, and choices survive another cleaning.
      assert.match((await money(q)).Transfer || '', /500\.00/);
      await q.uncheck('#optCategories');
      assert.equal(await q.textContent('#downloadBtn'), 'Download the 4 new rows as CSV');
      const qbo = (await save(q, '#qboBtn')).data.toString();
      assert.equal((qbo.match(/<STMTTRN>/g) || []).length, 4); assert.doesNotMatch(qbo, /CHECK 1023|<CHECKNUM>1023/i);
      // A new statement starts again.
      await q.setInputFiles('#fileInput', [savings]);
      await q.waitForFunction(() => document.getElementById('downloadBtn').textContent === 'Download cleaned CSV');
      // Two accounts: only the one in the list loses rows, in the zip and in its own .QBO.
      await q.setInputFiles('#fileInput', [checking, savings]);
      await openTools(q);
      await q.setInputFiles('#bookFile', [csv('savings.csv', 'Date,Name,Amount\n11/01/2026,Interest paid,1.25\n11/03/2026,Transfer from checking,500.00\n11/30/2026,Interest paid,1.30\n')]);
      await q.waitForSelector('#bookTable tbody tr');
      assert.equal(await q.textContent('#downloadBtn'), 'Download the 7 new rows as CSV');
      const each = (await save(q, '#qboBtn'));
      assert.match(each.data.toString('latin1'), /CHECK 1023/i); assert.doesNotMatch(each.data.toString('latin1'), /Interest paid/i);
      // Nothing new: no empty file.
      await q.setInputFiles('#fileInput', [savings]);
      await openTools(q);
      await q.setInputFiles('#bookFile', [savings]);
      await q.waitForSelector('#bookTable tbody tr');
      await q.click('#downloadBtn');
      await q.waitForFunction(() => /nothing to download/.test(document.body.textContent));
      await q.close();
    });
    await t.test('fits a phone', async () => {
      const m = await open(true, { width: 390, height: 844 });
      await m.setInputFiles('#fileInput', [checking, savings]);
      await openTools(m);
      assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await shot(m, '#moveBox', 'transfers-phone');
      await m.setInputFiles('#bookFile', [csv('list.csv', 'Date,Name,Amount\n11/06/2026,Staples,-19.99\n11/28/2026,Landlord rent,-900.00\n')]);
      await m.waitForSelector('#bookTable tbody tr');
      assert.match(await m.innerText('#bookTable tbody tr:first-child'), /In QuickBooks: Staples, 11\/06\/2026/);
      assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await shot(m, '#bookBox', 'inbooks-phone');
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(offsite, []);
  } finally { await browser.close(); server.close(); }
});
