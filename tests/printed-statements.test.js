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
// Layouts from sample statements that banks and the Federal Reserve publish, with made-up transactions.
creditUnion:[`<h2>Member Statement</h2><p>Statement For: 01/01/2025 - 01/31/2025</p><p>ID 0020 EXTREME CHECKING Beginning Balance $1,000.00</p>`+
 sec('EXTREME CHECKING',[['Date','Transaction Description','Withdrawal','Deposit','Balance'],['01/03','Withdrawal Home Banking Transfer To Share 0000','200.00-','','800.00'],['01/21','Draft 4501 Processed Check - STATE FARM','306.50-','','493.50'],['01/31','Deposit ACH Dfas-Cleveland TYPE: RET','','100.00','593.50']],'60px 1fr 80px 80px 80px')+`<p>Ending Balance $593.50</p>`+
 sec('Summary by Check Number',[['Number','Cleared','Amount'],['4501','01/21/25','$306.50']]),
 [['01/03/2025',-200],['01/21/2025',-306.5],['01/31/2025',100]]],
fedCard:[`<h2>XXX Bank Credit Card Account Statement</h2><p>February 21, 2012 to March 22, 2012</p><p>Previous Balance $535.07</p><p>Total Minimum Payment Due $53.00</p><p>Credit Limit $2,000.00</p>`+
 sec('Payments and Other Credits',[['Reference Number','Trans Date','Post Date','Description of Transaction or Credit','Amount'],['854338203FS8OO0Z5','2/25','2/25','Pymt Thank You','$450.00–']],'130px 70px 70px 1fr 80px')+
 sec('Purchases',[['Reference Number','Trans Date','Post Date','Description of Transaction or Credit','Amount'],['5884186PS0388W6YM','2/22','2/23','Store #1','$133.74'],['0544400060ZLV72VL','2/24','2/25','Store #2','$247.36']],'130px 70px 70px 1fr 80px')+
 sec('Fees',[['Reference Number','Trans Date','Post Date','Description of Transaction or Credit','Amount'],['9525156489SFD4545Q','2/23','2/23','Late Fee','$35.00'],['','','','TOTAL FEES FOR THIS PERIOD','$35.00']],'130px 70px 70px 1fr 80px')+
 sec('Interest Charged',[['','Interest Charge on Purchases','$6.31'],['','TOTAL INTEREST FOR THIS PERIOD','$6.31']]),
 [['02/25/2012',450],['02/23/2012',-133.74],['02/25/2012',-247.36],['02/23/2012',-35],['02/23/2012',-6.31]]],
sideBySide:[`<h2>Carson Bank</h2><p>Statement Date: 01/31/2026</p>`+
 sec('DEPOSITS AND CREDITS',[['Date','Description','Amount'],['01/05','DEPOSIT','500.00'],['01/09','PAYROLL ACME','200.00']])+
 sec('WITHDRAWALS AND DEBITS',[['Date','Description','Amount'],['01/06','POS SHELL OIL','45.00-'],['01/08','POS STAPLES','15.00-']])+
 `<h3>DAILY BALANCE SUMMARY</h3><div class=g style="grid-template-columns:60px 90px 60px 90px"><span>Date</span><span class=r>Balance</span><span>Date</span><span class=r>Balance</span><span>01/05</span><span class=r>1,500.00</span><span>01/06</span><span class=r>1,455.00</span><span>01/08</span><span class=r>1,440.00</span><span>01/09</span><span class=r>1,640.00</span></div>`,
 [['01/05/2026',500],['01/09/2026',200],['01/06/2026',-45],['01/08/2026',-15]]],
hsbcSG:[`<h2>HSBC</h2><p>Statement From 14 AUG 2026 to 13 SEP 2026</p><p>Minimum Payment Due 50.00</p><p>Payment Due Date 05 OCT 2026</p><p>Credit Limit 10,000</p>`+
 sec('Your card transactions',[['Post date','Tran date','Description','Amount(SGD)'],['','','Previous Statement Balance','850.00'],['03 Sep','02 Sep','COFFEE HOUSE CENTRAL SINGAPORE SG','12.50'],['05 Sep','05 Sep','PAYMENT - THANK YOU','850.00CR'],['06 Sep','04 Sep','ONLINE BOOKSTORE LONDON GB','88.30'],['','','Total Due','100.80']],'80px 80px 1fr 90px'),
 [['09/03/2026',-12.5],['09/05/2026',850],['09/06/2026',-88.3]]],
summaryAbove:[`<h2>Card Services</h2><div class=g style="grid-template-columns:110px 120px 130px 170px 1fr"><span>STATEMENT DATE</span><span>PAYMENT DUE DATE</span><span>TOTAL CREDIT LIMIT</span><span>AVAILABLE CREDIT LIMIT</span><span>MINIMUM PAYMENT DUE</span><span>01-07-2026</span><span>24-07-2026</span><span>$5,000</span><span>$4,300.00</span><span>$50.00</span></div>`+
 sec('',[['TRANSACTION DATE','DESCRIPTION','','','AMOUNT'],['13/06','CORNER CAFE','SINGAPORE','SG','4.20'],['15/06','CITY TRAIN','SINGAPORE','SG','1.38'],['16/06','BOOK SHOP','LONDON','GB','20.00'],['20/06','PAYMENT BY INTERNET','','','(100.00)']],'120px 190px 90px 60px 1fr')+
 sec('',[['HB1234 - PAGE 1 OF 2','']],'1fr 60px'),
 [['06/13/2026',-4.2],['06/15/2026',-1.38],['06/16/2026',-20],['06/20/2026',100]]],
tracer:[`<h2>Old National Bank</h2><p>Statement Date January 31, 2026</p>`+
 sec('DEPOSITS AND OTHER CREDITS',[['DATE','DESCRIPTION','TRACER','AMOUNT'],['01-05','ACH DEPOSIT','7001234','500.00'],['','ACME INC PAYROLL','',''],['01-09','DEPOSIT','7005678','200.00']],'60px 1fr 100px 90px')+
 sec('OTHER WITHDRAWALS',[['DATE','DESCRIPTION','TRACER','AMOUNT'],['01-06','DEBIT CARD PURCHASE','7001111','45.00'],['','SHELL OIL EVANSVILLE IN','',''],['01-08','DEBIT CARD PURCHASE','7002222','15.00'],['','STAPLES 1234','','']],'60px 1fr 100px 90px'),
 [['01/05/2026',500],['01/09/2026',200],['01/06/2026',-45],['01/08/2026',-15]]],
// Layouts from published sample statements (Bankstatemently's and AgamiAI's open test sets), with made-up transactions.
watermark:[`<div style="position:fixed;top:120px;left:60px;font-size:34px;color:#ddd;transform:rotate(-35deg);transform-origin:left">SAMPLE COPY NOT A REAL STATEMENT</div><h2>Liberty Bank</h2><p>January 1, 2026 to January 31, 2026</p>`+
 sec('Account activity',[['Date','Description','Withdrawals','Deposits','Balance'],['01/05/2026','PAYROLL ACME','','500.00','1,500.00'],['01/06/2026','SHELL OIL','45.00','','1,455.00'],['01/08/2026','STAPLES','15.00','','1,440.00'],['01/09/2026','STRIPE','','200.00','1,640.00'],['01/12/2026','RENT','900.00','','740.00']],'80px 1fr 90px 90px 90px'),
 [['01/05/2026',500],['01/06/2026',-45],['01/08/2026',-15],['01/09/2026',200],['01/12/2026',-900]]],
cardCoverPages:[`<h2>Liberty Card</h2><p>Minimum Payment Due $35.00</p><p>Payment Due Date 10/24/2025</p><p>Opening/Closing Date 09/01/2025 - 09/30/2025</p><p>Statement date 09/30/2025. Offer ends 01/2026.</p>`+
 sec('Account summary',Array.from({length:30},(_,i)=>['Summary item number '+i,'see your agreement','$'+(i+1)+'.00']),'220px 1fr 90px')+
 `<div style="break-before:page"></div>`+
 sec('ACCOUNT ACTIVITY',[['Post Date','Trans Date','Merchant Name or Transaction Description','$ Amount'],['09/01','09/01','UBER TRIP','31.56'],['','','Uber trip receipt 1234','0.00'],['09/07','09/07','WHOLE FOODS MARKET','1,124.43'],['','','Store 441 self-checkout','0.00'],['09/12','09/11','REWARDS REDEMPTION','-13.84'],['','','Rewards credit ref 8841','0.00'],['09/13','09/13','STAPLES','28.13']],'80px 80px 1fr 90px')+
 sec('INTEREST CHARGES',[['Purchases','','25.99%(v)(d)','- 0 -'],['Cash Advances','','28.99%(v)(d)','- 0 -']],'80px 80px 1fr 90px'),
 [['09/01/2025',-31.56],['09/07/2025',-1124.43],['09/12/2025',13.84],['09/13/2025',-28.13]]],
rupees:[`<h2>Bank of Somewhere</h2><p>01/01/2026 to 31/01/2026</p>`+
 sec('Statement of account',[['Date','Particulars','Branch','Debit','Credit','Balance'],['05/01/2026','NEFT ACME LTD','7892','','Rs. 1,028,496.88','Rs. 1,038,496.88'],['06/01/2026','CHQ PAID RENT','7892','Rs. 23,702.04','','Rs. 1,014,794.84'],['18/01/2026','UPI GROCER','7892','Rs. 55.89','','Rs. 1,014,738.95'],['19/01/2026','CASH','7892','Rs. 500.00','','Rs. 1,014,238.95']],'80px 1fr 60px 110px 110px 120px'),
 [['01/05/2026',1028496.88],['01/06/2026',-23702.04],['01/18/2026',-55.89],['01/19/2026',-500]]],
frenchCanadian:[`<h2>Relevé bancaire</h2><p>1 janvier 2026 - 28 février 2026</p>`+
 sec('Détails des opérations',[['Date','Détails','Retraits ($)','Dépôts ($)','Solde ($)'],['02 janv.','DEPOT PAIE','','1 200,45 $','2 200,45 $'],['05 janv.','PHARMACIE','23,62 $','','2 176,83 $'],['12 janv.','HYDRO','188,27 $','','1 988,56 $'],['03 févr.','LOYER','900,00 $','','1 088,56 $'],['09 févr.','DEPOT PAIE','','1 200,45 $','2 289,01 $']],'80px 1fr 90px 90px 100px'),
 [['01/02/2026',1200.45],['01/05/2026',-23.62],['01/12/2026',-188.27],['02/03/2026',-900],['02/09/2026',1200.45]]],
bilingualPages:[`<h2>Silk Road Banking</h2><p>30/09/2025</p>`+[[['1 Sep','Faster payment','','153.01','42,426.99'],['2 Sep','Transfer to landlord','','1,932.00','40,494.99'],['5 Sep','Deposit','298.25','','40,793.24']],[['14 Sep','Faster payment','','181.62','40,611.62'],['17 Sep','Card payment','','728.04','39,883.58'],['19 Sep','Deposit','235.54','','40,119.12']]].map((rows,i)=>
 (i?'<div style="break-before:page"></div>':'')+`<div class=g style="grid-template-columns:240px 200px 1fr"><span>3989-6676-7323</span><span>MAIN BRANCH</span><span>30/09/2025</span></div>`+
 sec('HKD Current Account',[['Date','Transaction Details','Deposit','Withdrawal','Balance']].concat(rows),'60px 1fr 90px 90px 90px')).join(''),
 [['09/01/2025',-153.01],['09/02/2025',-1932],['09/05/2025',298.25],['09/14/2025',-181.62],['09/17/2025',-728.04],['09/19/2025',235.54]]],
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
          const x = await ImportoroDocs.readPdf(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
          return Importoro.cleanCsv(Importoro.serializeCSV(x.rows), { preset: 'quickbooks', card: x.card }).rows;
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
