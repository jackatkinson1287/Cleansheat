// Real-world export formats and edge cases. Each scenario checks the cleaned output row by row.
// Run with: node --test tests/scenarios.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const C = require('../assets/cleaner.js');

const qb = (text, o) => C.cleanCsv(text, Object.assign({ preset: 'quickbooks' }, o));
const rows = (r) => r.rows.map((x) => x.slice(0, 3));

const BANKS = {
  'Chase credit card': ['Transaction Date,Post Date,Description,Category,Type,Amount,Memo\n12/03/2026,12/04/2026,AMAZON MKTPL*AB12CD,Shopping,Sale,-45.10,\n12/05/2026,12/05/2026,Payment Thank You-Mobile,,Payment,500.00,\n',
    [['12/03/2026', 'AMAZON MKTPL*AB12CD', '-45.10'], ['12/05/2026', 'Payment Thank You-Mobile', '500.00']]],
  'Bank of America (summary block, beginning balance row)': ['Description,,Summary Amt.\nBeginning balance as of 12/01/2026,,"1,000.00"\nTotal credits,,"1,250.00"\nTotal debits,,"-45.10"\nEnding balance as of 12/31/2026,,"2,204.90"\n\nDate,Description,Amount,Running Bal.\n12/01/2026,Beginning balance as of 12/01/2026,,"1,000.00"\n12/03/2026,"AMAZON MKTPL","-45.10","954.90"\n12/04/2026,"SHOPIFY PAYOUT","1,250.00","2,204.90"\n',
    [['12/03/2026', 'AMAZON MKTPL', '-45.10'], ['12/04/2026', 'SHOPIFY PAYOUT', '1250.00']]],
  'Wells Fargo (no header row)': ['"12/03/2026","-45.10","*","","AMAZON MKTPL"\n"12/04/2026","1250.00","*","","SHOPIFY PAYOUT"\n"12/05/2026","-19.99","*","1234","CHECK 1234"\n',
    [['12/03/2026', 'AMAZON MKTPL', '-45.10'], ['12/04/2026', 'SHOPIFY PAYOUT', '1250.00'], ['12/05/2026', 'CHECK 1234', '-19.99']]],
  'Capital One (ISO dates, debit/credit)': ['Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit\n2026-12-03,2026-12-04,1234,AMAZON MKTPL,Merchandise,45.10,\n2026-12-05,2026-12-05,1234,CAPITAL ONE AUTOPAY PYMT,Payment/Credit,,500.00\n',
    [['12/03/2026', 'AMAZON MKTPL', '-45.10'], ['12/05/2026', 'CAPITAL ONE AUTOPAY PYMT', '500.00']]],
  'RBC (CAD$ column, two description columns)': ['"Account Type","Account Number","Transaction Date","Cheque Number","Description 1","Description 2","CAD$","USD$"\nChequing,01234-5678901,12/3/2026,,"AMAZON MKTPL","Purchase",-45.10,\nChequing,01234-5678901,12/4/2026,,"SHOPIFY","Payroll Deposit",1250.00,\n',
    [['12/03/2026', 'AMAZON MKTPL Purchase', '-45.10'], ['12/04/2026', 'SHOPIFY Payroll Deposit', '1250.00']]],
  'TD Canada (no header, withdrawal/deposit/balance)': ['12/03/2026,AMAZON MKTPL,45.10,,954.90\n12/04/2026,SHOPIFY PAYOUT,,1250.00,2204.90\n12/05/2026,PETRO-CANADA,60.00,,2144.90\n',
    [['12/03/2026', 'AMAZON MKTPL', '-45.10'], ['12/04/2026', 'SHOPIFY PAYOUT', '1250.00'], ['12/05/2026', 'PETRO-CANADA', '-60.00']]],
  'Wise (day-first dates with dashes)': ['"TransferWise ID",Date,Amount,Currency,Description,"Payment Reference","Running Balance"\nCARD-1,03-12-2026,-45.10,CAD,"Card transaction issued by Amazon",,954.90\nTRANSFER-9,04-12-2026,1250.00,CAD,"Received money from SHOPIFY",,2204.90\nCARD-2,05-12-2026,-4.90,CAD,"Card transaction issued by Tim Hortons",,2200.00\n',
    [['12/03/2026', 'Card transaction issued by Amazon', '-45.10'], ['12/04/2026', 'Received money from SHOPIFY', '1250.00'], ['12/05/2026', 'Card transaction issued by Tim Hortons', '-4.90']]],
  'PayPal (Gross/Fee/Net, blank name)': ['"Date","Time","TimeZone","Name","Type","Status","Currency","Gross","Fee","Net","Transaction ID","Balance"\n"12/03/2026","10:22:01","EST","Jane Buyer","Website Payment","Completed","USD","25.00","-1.03","23.97","1AB","23.97"\n"12/04/2026","09:00:00","EST","","General Withdrawal","Completed","USD","-23.97","0.00","-23.97","2CD","0.00"\n',
    [['12/03/2026', 'Jane Buyer', '23.97'], ['12/04/2026', 'General Withdrawal', '-23.97']]],
  'Stripe balance export (Created (UTC) date-time, Net)': ['id,Type,Source,Amount,Fee,Net,Currency,Created (UTC),Description\ntxn_1,charge,ch_1,25.00,1.03,23.97,usd,2026-12-03 14:22:10,Order 1001\ntxn_2,payout,po_1,-23.97,0.00,-23.97,usd,2026-12-06 00:00:00,STRIPE PAYOUT\n',
    [['12/03/2026', 'Order 1001', '23.97'], ['12/06/2026', 'STRIPE PAYOUT', '-23.97']]],
  'Monzo (signed amount plus money out/in columns)': ['Transaction ID,Date,Time,Type,Name,Category,Amount,Currency,Description,Money Out,Money In\ntx_1,03/12/2026,10:22:01,Card payment,Tesco,Groceries,-45.10,GBP,TESCO STORES,-45.10,\ntx_2,13/12/2026,09:00:00,Faster payment,Shopify,Income,1250.00,GBP,SHOPIFY,,1250.00\n',
    [['12/03/2026', 'TESCO STORES', '-45.10'], ['12/13/2026', 'SHOPIFY', '1250.00']]],
  'Dutch bank (semicolons, decimal commas)': ['Datum;Omschrijving;Bedrag\n03-12-2026;ALBERT HEIJN;-45,10\n04-12-2026;SHOPIFY;1.250,00\n05-12-2026;NS REIZIGERS;-12,40\n',
    [['12/03/2026', 'ALBERT HEIJN', '-45.10'], ['12/04/2026', 'SHOPIFY', '1250.00'], ['12/05/2026', 'NS REIZIGERS', '-12.40']]],
  'German bank (dotted dates)': ['Buchungstag;Verwendungszweck;Betrag (EUR)\n03.12.2026;REWE SAGT DANKE;-45,10\n04.12.2026;SHOPIFY;1.250,00\n',
    [['12/03/2026', 'REWE SAGT DANKE', '-45.10'], ['12/04/2026', 'SHOPIFY', '1250.00']]],
  'French bank (accented header, space thousands)': ['Date;Libellé;Montant\n03/12/2026;CARREFOUR;-1 234,56\n13/12/2026;VIREMENT;2 000,00\n',
    [['12/03/2026', 'CARREFOUR', '-1234.56'], ['12/13/2026', 'VIREMENT', '2000.00']]]
};

for (const [name, [csv, want]] of Object.entries(BANKS)) {
  test('bank export: ' + name, () => {
    const r = qb(csv);
    assert.deepEqual(rows(r), want);
    assert.deepEqual(r.stats.warnings, []);
  });
}

test('Bank of America running balance verifies once the beginning-balance row is skipped', () => {
  const r = qb(BANKS['Bank of America (summary block, beginning balance row)'][0]);
  assert.deepEqual(r.stats.balanceCheck.bad, []);
  assert.equal(r.stats.balanceCheck.unchecked, 0, 'the beginning balance lets the first row be checked');
});

test('mixed currencies are flagged', () => {
  const r = qb('Date,Description,Amount,Currency\n12/03/2026,AMAZON,-45.10,CAD\n12/04/2026,STRIPE,100.00,USD\n');
  assert.match(r.stats.warnings.join(' '), /mixes currencies \(CAD, USD\)/);
});

test('an unquoted $1,234.50 is put back together', () => {
  const r = qb('Date,Description,Amount\n12/03/2026,A,USD 45.10\n12/04/2026,B,($1,234.50)\n12/05/2026,C,"−12.00"\n');
  assert.deepEqual(rows(r), [['12/03/2026', 'A', '45.10'], ['12/04/2026', 'B', '-1234.50'], ['12/05/2026', 'C', '-12.00']]);
  assert.deepEqual(r.stats.warnings, []);
});

test('date styles, Mac line endings, blank lines and trailing commas', () => {
  assert.deepEqual(rows(qb('Date,Description,Amount\n"Dec 3, 2026",A,-1.00\n2026/12/04,B,2.00\n5-Dec-26,C,3.00\nThu 12/10/2026,D,4.00\n')).map((x) => x[0]), ['12/03/2026', '12/04/2026', '12/05/2026', '12/10/2026']);
  assert.equal(qb('Date,Description,Amount\r12/03/2026,A,-1.00\r12/04/2026,B,2.00\r').rows.length, 2);
  assert.equal(qb('\n\nDate,Description,Amount,,\n12/03/2026,A,-1.00,,\n\n12/04/2026,B,2.00,,\n,,,,\n').rows.length, 2);
});

test('a header with no rows says so', () => {
  assert.deepEqual(qb('Date,Description,Amount\n').stats.warnings, ['There are no rows under the header row.']);
});

test('100,000-row statement cleans and verifies in a few seconds', () => {
  let csv = 'Date,Description,Amount,Balance\n', b = 0;
  for (let i = 0; i < 100000; i++) { const a = ((i * 37) % 500) - 250 + 0.25; b += a; csv += `12/${String(i % 28 + 1).padStart(2, '0')}/2026,ITEM ${i},${a.toFixed(2)},${b.toFixed(2)}\n`; }
  const t0 = Date.now();
  const r = qb(csv);
  assert.ok(Date.now() - t0 < 5000);
  assert.equal(r.rows.length, 100000);
  assert.deepEqual(r.stats.balanceCheck.bad, []);
});

test('Shopify: retail column, HTML in titles, quantities with commas', () => {
  const r = C.cleanCsv('Product,Variant,SKU,Retail,Qty\n"Café Mug ☕ <b>12oz</b>",Small,ts-s,$19.99,"1,200"\n', { preset: 'shopify' });
  assert.deepEqual(r.headers, ['Title', 'Variant', 'SKU', 'Price', 'Inventory quantity']);
  assert.deepEqual(r.rows[0], ['Café Mug ☕ 12oz', 'Small', 'TS-S', '19.99', '1200']);
});

test('supplier sheet with only a short Description uses it as the Shopify Title', () => {
  const r = C.cleanCsv('Item Code\tDescription\tPrice\tStock\nX1\tCandle — vanilla\t$18.00\t5\nX2\tCandle, pine\t$18.00\t7\n', { preset: 'shopify' });
  assert.equal(r.csv.split(/\r?\n/)[0], 'SKU,Title,Price,Inventory quantity');
  assert.equal(r.stats.warnings.length, 0);
});

test('long HTML descriptions are not promoted to Title', () => {
  const r = C.cleanCsv('SKU,Description,Price\nA1,"<p>A lovely mug. Holds coffee.</p>",12\n', { preset: 'shopify' });
  assert.ok(r.stats.warnings.some((w) => /title/i.test(w)));
});

test('receipt exports with Vendor and Total columns map for QuickBooks', () => {
  const r = C.cleanCsv('Date,Vendor,Total\n01/03/2026,Staples,(45.20)\n01/04/2026,Refund,12.00\n', { preset: 'quickbooks' });
  assert.equal(r.csv.split(/\r?\n/)[1], '01/03/2026,Staples,-45.20');
});

test('nightmare supplier sheet: HTML title, wholesale €, n/a cost, 1.200 quantity, duplicate SKU', () => {
  const r = C.cleanCsv(fs.readFileSync(__dirname + '/fixtures/nightmare-supplier.csv', 'utf8'), { preset: 'shopify' });
  const lines = r.csv.trim().split(/\r?\n/);
  assert.equal(lines[0], 'SKU,Title,Cost per item,Price,Inventory quantity,Barcodes');
  assert.equal(lines[1], 'TS-BLK-S,T-Shirt Black & Bold — Small,4.50,19.99,1200,0012345678905');
  assert.ok(r.csv.includes('CANDLE-01,Candle — vanilla,,18.00,-2,'));
  assert.equal(r.stats.duplicatesRemoved, 1);
  assert.equal(r.stats.warnings.length, 0);
});

test('nightmare bank export: total rows labelled in the date column are skipped', () => {
  const r = C.cleanCsv(fs.readFileSync(__dirname + '/fixtures/nightmare-bank.csv', 'utf8'), { preset: 'quickbooks' });
  assert.ok(!/total/i.test(r.csv));
  assert.equal(r.rows.length, 7);
  assert.equal(r.stats.warnings.length, 0);
  const bc = C.checkBalances(r.rows.map((x) => Number(x[2])), r.balances, r.opening);
  assert.equal(bc.bad.length, 0);
});
