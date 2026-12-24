// Prints statements laid out the way eight real banks and card companies lay theirs out, reads the
// PDFs back in Chrome, and checks every date and amount. Run with: node --test tests/printed-statements.test.js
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
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' };
const CSS = '<style>body{font:11px Arial;width:640px}.g{display:grid;row-gap:5px;column-gap:8px}.r{text-align:right}h3{font-size:13px;margin:14px 0 6px}</style>';

// One section of a statement: its heading, its rows (the first is the header) and the column widths.
const sec=(h,rows,cols='70px 1fr 90px',tot)=>`<h3>${h}</h3><div class=g style="grid-template-columns:${cols}">${rows.map(r=>r.map((c,i)=>`<span class="${i==r.length-1||(/^[-$\d(][\d,.$() -]*$/.test(c)&&i>1)?'r':''}">${c}</span>`).join('')).join('')}</div>${tot?`<p><b>${tot}</b></p>`:''}`;
// Each statement, then the date and amount expected on every row.
const D={
chaseChecking:[`<h2>CHASE</h2><p>January 01, 2026 through January 31, 2026</p><p>Account Number: 000000123</p>`+
 sec('CHECKING SUMMARY',[['Beginning Balance','$1,000.00'],['Deposits and Additions','700.00'],['ATM & Debit Card Withdrawals','-60.00'],['Ending Balance','$1,590.00']],'1fr 100px')+
 sec('DEPOSITS AND ADDITIONS',[['DATE','DESCRIPTION','AMOUNT'],['01/05','Zelle Payment From Joe','$500.00'],['01/09','Stripe Transfer','200.00'],['Total Deposits and Additions','','$700.00']])+
 sec('ATM & DEBIT CARD WITHDRAWALS',[['DATE','DESCRIPTION','AMOUNT'],['01/06','Card Purchase 01/05 Shell Oil','$45.00'],['01/08','Card Purchase 01/07 Staples','15.00'],['Total ATM & Debit Card Withdrawals','','$60.00']])+
 sec('FEES',[['DATE','DESCRIPTION','AMOUNT'],['01/31','Monthly Service Fee','$12.00'],['Total Fees','','$12.00']]),
 [['01/05/2026',500],['01/09/2026',200],['01/06/2026',-45],['01/08/2026',-15],['01/31/2026',-12]]],
bofa:[`<h2>Bank of America</h2><p>for January 1, 2026 to January 31, 2026</p>`+
 sec('Deposits and other additions',[['Date','Description','Amount'],['01/05/26','ZELLE FROM JOE','500.00'],['01/09/26','STRIPE TRANSFER','200.00'],['Total deposits and other additions','','$700.00']])+
 sec('Withdrawals and other subtractions',[['Date','Description','Amount'],['01/06/26','CHECKCARD SHELL OIL','-45.00'],['01/08/26','CHECKCARD STAPLES','-15.00'],['Total withdrawals and other subtractions','','-$60.00']]),
 [['01/05/2026',500],['01/09/2026',200],['01/06/2026',-45],['01/08/2026',-15]]],
wells:[`<h2>Wells Fargo</h2><p>January 31, 2026</p>`+
 sec('Transaction history',[['Date','Description','Deposits/ Additions','Withdrawals/ Subtractions','Ending daily balance'],['1/5','Zelle From Joe','500.00','',''],['1/5','Purchase Shell Oil','','45.00','1,455.00'],['1/8','Purchase Staples','','15.00','1,440.00'],['1/9','Stripe Transfer','200.00','','1,640.00'],['Totals','','$700.00','$60.00','']],'60px 1fr 90px 100px 100px'),
 [['01/05/2026',500],['01/05/2026',-45],['01/08/2026',-15],['01/09/2026',200]]],
amexCard:[`<h2>American Express</h2><p>Closing Date 01/31/26</p><p>Minimum Payment Due $35.00</p><p>Payment Due Date 02/25/26</p>`+
 sec('Payments and Credits',[['Date','Description','Amount'],['01/15/26*','AUTOPAY PAYMENT - THANK YOU','-$300.00']])+
 sec('New Charges',[['Date','Description','Amount'],['01/06/26','DELTA AIR LINES','$320.00'],['01/08/26','STAPLES','$15.00'],['01/11/26','UBER','$11.00']]),
 [['01/15/2026',300],['01/06/2026',-320],['01/08/2026',-15],['01/11/2026',-11]]],
capOne:[`<h2>Capital One</h2><p>Jan 1, 2026 - Jan 31, 2026</p><p>Minimum Payment Due $25.00</p><p>Credit Limit $5,000.00</p>`+
 sec('PAT A #1234: Payments, Credits and Adjustments',[['Trans Date','Post Date','Description','Amount'],['Jan 15','Jan 15','CAPITAL ONE AUTOPAY PYMT','- $300.00']],'80px 80px 1fr 90px')+
 sec('PAT A #1234: Transactions',[['Trans Date','Post Date','Description','Amount'],['Jan 6','Jan 7','DELTA AIR LINES','$320.00'],['Jan 8','Jan 9','STAPLES','$15.00'],['Jan 11','Jan 12','UBER','$11.00']],'80px 80px 1fr 90px'),
 [['01/15/2026',300],['01/07/2026',-320],['01/09/2026',-15],['01/12/2026',-11]]],
rbc:[`<h2>Royal Bank</h2><p>From December 30, 2025 to January 30, 2026</p>`+
 sec('Details of your account activity',[['Date','Description','Withdrawals ($)','Deposits ($)','Balance ($)'],['','Opening Balance','','','1,000.00'],['5 Jan','e-Transfer Joe','','500.00',''],['','Interac purchase Shell','45.00','','1,455.00'],['8 Jan','Staples','15.00','','1,440.00'],['','Closing Balance','','','$1,440.00']],'60px 1fr 100px 90px 90px'),
 [['01/05/2026',500],['01/05/2026',-45],['01/08/2026',-15]]],
usbank:[`<h2>U.S. Bank</h2><p>Statement Period: Jan 2, 2026 through Jan 31, 2026</p>`+
 sec('Customer Deposits',[['Date','Ref Number','Amount'],['Jan 5','8054','500.00']],'70px 1fr 90px')+
 sec('Card Withdrawals',[['Date','Description of Transaction','Amount'],['Jan 6','Debit Purchase Shell Oil','$ 45.00-'],['Jan 8','Debit Purchase Staples','15.00-']]),
 [['01/05/2026',500],['01/06/2026',-45],['01/08/2026',-15]]],
hsbcUK:[`<h2>HSBC</h2><p>1 January to 31 January 2026</p>`+
 sec('Your Bank Account details',[['Date','Payment type and details','Paid out','Paid in','Balance'],['31 Dec 25','BALANCE BROUGHT FORWARD','','','1,000.00'],['05 Jan 26','CR ACME LTD','','500.00',''],['','VIS TESCO','45.00','','1,455.00'],['08 Jan 26','DD EDF ENERGY','15.00','','1,440.00'],['31 Jan 26','BALANCE CARRIED FORWARD','','','1,440.00']],'80px 1fr 80px 80px 90px'),
 [['01/05/2026',500],['01/05/2026',-45],['01/08/2026',-15]],'DMY'],
};

test('printed statements: dates, amounts and money in or out are right', { skip: !chromium && 'Playwright not installed', timeout: 120000 }, async (t) => {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(ROOT, url === '/' ? 'index.html' : url);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined) });
  try {
    const printer = await browser.newPage();
    const page = await browser.newPage();
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    for (const [name, [html, expect]] of Object.entries(D)) {
      await t.test(name, async () => {
        await printer.setContent(CSS + html);
        const pdf = await printer.pdf({ format: 'Letter', margin: { top: '40px', left: '40px', right: '40px', bottom: '40px' } });
        const rows = await page.evaluate(async (b64) => {
          const x = await CleanSheetDocs.readPdf(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
          return CleanSheet.cleanCsv(CleanSheet.serializeCSV(x.rows), { preset: 'quickbooks', card: x.card }).rows;
        }, pdf.toString('base64'));
        assert.deepEqual(rows.map((r) => [r[0], +r[2]]), expect);
        rows.forEach((r) => assert.ok(r[1], 'every row has a description'));
      });
    }
  } finally {
    await browser.close();
    server.close();
  }
});
