// Problems found by running sample files that banks, payment companies and software makers publish.
// The layouts are theirs; the transactions and products here are made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../assets/cleaner.js');

// name: [file, rows as [date, signed amount, words in the description]]
const BANK = {
appleCard:[`Transaction Date,Clearing Date,Description,Merchant,Category,Type,Amount (USD)
01/05/2026,01/06/2026,"CORNER MARKET 12 MAIN ST","Corner Market",Grocery,Purchase,42.10
01/07/2026,01/08/2026,"CITY FUEL","City Fuel",Gas,Purchase,30.00
01/09/2026,01/09/2026,"ACH DEPOSIT INTERNET TRANSFER","Ach Deposit",Payment,Payment,-200.00`,
[['01/05/2026',-42.10,'CORNER MARKET'],['01/07/2026',-30,'CITY FUEL'],['01/09/2026',200,'ACH DEPOSIT']]],
paypalCart:[`Date,Time,TimeZone,Name,Type,Status,Currency,Gross,Fee,Net,Transaction ID,Balance,Balance Impact
01/05/2026,10:00:00,PST,Ann Buyer,Shopping Cart Payment Received,Completed,USD,50.00,-1.75,48.25,AA1,148.25,Credit
01/05/2026,10:00:00,PST,Ann Buyer,Shopping Cart Item,Completed,USD,30.00,0.00,30.00,AA2,148.25,Memo
01/05/2026,10:00:00,PST,Ann Buyer,Shopping Cart Item,Completed,USD,20.00,0.00,20.00,AA3,148.25,Memo
01/06/2026,09:00:00,PST,Box Shop,Express Checkout Payment Sent,Completed,USD,-12.00,0.00,-12.00,AA4,136.25,Debit`,
[['01/05/2026',48.25,'Ann Buyer'],['01/06/2026',-12,'Box Shop']]],
etsy:[`Date,Type,Title,Info,Currency,Amount,Fees & Taxes,Net,Tax Details
"January 9, 2026",Deposit,"$12.00 sent to your bank account",--,USD,--,--,--,--
"January 8, 2026",Sale,"Payment for Order #1001","Order #1001",USD,$20.00,--,$20.00,--
"January 8, 2026",Fee,"Transaction fee: Mug","Order #1001",USD,--,-$1.30,-$1.30,--`,
[['01/09/2026',-12,'sent to your bank'],['01/08/2026',20,'Order #1001'],['01/08/2026',-1.30,'Transaction fee']]],
restaurant:[`Date,Order #,Amount,Tip,Gratuity,Total,Status,Card Type
01/05/2026,11,40.00,8.00,0.00,48.00,CAPTURED,VISA
01/05/2026,12,25.00,0.00,0.00,25.00,ERROR,VISA
01/06/2026,13,10.00,2.00,0.00,12.00,CAPTURED,AMEX`,
[['01/05/2026',48,''],['01/06/2026',12,'']]],
brokerage:[`Run Date,Action,Symbol,Description,Type,Quantity,Price ($),Amount ($),Settlement Date
01/05/2026,"DIVIDEND RECEIVED ABC FUND (ABC) (Cash)",ABC,"No Description",Cash,0.000,,12.34,
01/06/2026,"DIRECT DEBIT CITY POWER (Cash)",,"No Description",Cash,0.000,,-80.00,
"Date downloaded 01/31/2026 9:00 am",,,,,,,,`,
[['01/05/2026',12.34,'DIVIDEND RECEIVED'],['01/06/2026',-80,'CITY POWER']]],
pendingCard:[`Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance
CARD_PAYMENT,Current,2026-01-05 10:00:00,2026-01-06 09:00:00,Corner Cafe,-4.50,0.00,EUR,COMPLETED,95.50
CARD_PAYMENT,Current,2026-01-07 10:00:00,,Book Shop,-10.00,0.00,EUR,PENDING,`,
[['01/06/2026',-4.5,'Corner Cafe'],['01/07/2026',-10,'Book Shop']]],
german:[`"Date","Payee","Account number","Transaction type","Payment reference","Amount (EUR)"
"2026-01-05","Corner Cafe","","MasterCard Payment","","-4.50"
"2026-01-06","Acme GmbH","DE00","Income","Invoice 7","150.00"`,
[['01/05/2026',-4.5,'Corner Cafe'],['01/06/2026',150,'Acme GmbH']]],
};

for (const [name, [file, expect]] of Object.entries(BANK)) {
  test('published sample layouts, bank: ' + name, () => {
    const r = C.cleanCsv(file, { preset: 'quickbooks' });
    assert.deepEqual(r.rows.map((x) => [x[0], +x[2]]), expect.map((x) => x.slice(0, 2)), r.stats.warnings.join(' '));
    expect.forEach((x, i) => assert.ok(r.rows[i][1].includes(x[2]), r.rows[i][1] + ' should include ' + x[2]));
  });
}

test('a transaction without an amount is pointed out, not hidden', () => {
  const r = C.cleanCsv('Date,Description,Amount\n01/05/2026,Rent,-900.00\n01/06/2026,Mystery,\n01/07/2026,Lunch,-9.00\n', { preset: 'quickbooks' });
  assert.equal(r.rows.length, 3);
  assert.ok(r.stats.warnings.some((w) => /1 transaction has no amount/.test(w)));
});

test('amounts marked CR on a card are money in, and the rest money out', () => {
  const r = C.cleanCsv('Post date,Description,Amount\n03 Sep 2026,COFFEE HOUSE,12.50\n05 Sep 2026,PAYMENT - THANK YOU,850.00CR\n06 Sep 2026,BOOKSTORE,88.30\n', { preset: 'quickbooks', card: true });
  assert.deepEqual(r.rows.map((x) => +x[2]), [-12.5, 850, -88.3]);
});

test('a price list opened as a bank file makes no empty transactions', () => {
  assert.equal(C.cleanCsv('Product name,Item code,Cost,Qty\nBlack Sunglasses,BS-001,24.99,1200\n', { preset: 'quickbooks' }).rows.length, 0);
});

test('Shopify: the cost of one comes from the case cost and the case pack', () => {
  const r = C.cleanCsv('Item,SKU,Case Pack,Case Cost\nMug,M-1,6,$30.00\nBowl,B-1,4,$18.00\n', { preset: 'shopify' });
  const i = r.headers.indexOf('Cost per item');
  assert.deepEqual(r.rows.map((x) => +x[i]), [5, 4.5]);
  assert.ok(r.stats.notes.some((n) => /Divided the case cost/.test(n)));
});

test('Shopify: a decimal comma that split the price is put back', () => {
  const r = C.cleanCsv('Handle,Title,Vendor,SKU,Price,Image,Status\na,Tote,Studio,T-1,19.90,https://x.com/a.jpg,draft\nb,Apron,Studio,T-2,29,50,https://x.com/b.jpg,draft\nc,Bag,Studio,T-3,12.00,https://x.com/c.jpg,draft\n', { preset: 'shopify' });
  const row = r.rows[1];
  assert.equal(row[r.headers.indexOf('Title')], 'Apron');
  assert.equal(row[r.headers.indexOf('Price')], '29.50');
  assert.equal(row[r.headers.indexOf('SKU')], 'T-2');
  assert.ok(row.includes('https://x.com/b.jpg') && row.includes('draft'));
});

test('dates with French, Spanish, Dutch and German months are read', () => {
  const r = C.cleanCsv('Date,Description,Amount\n02 janv. 2026,A,-1.00\n14 févr. 2026,B,-1.00\n3 août 2026,C,-1.00\n5 juil. 2026,D,-1.00\n7 juin 2026,E,-1.00\n1 mei 2026,F,-1.00\n2 dic 2026,G,-1.00\n9 mai 2026,H,-1.00\n', { preset: 'quickbooks', sort: false });
  assert.deepEqual(r.rows.map((x) => x[0]).sort(), ['01/02/2026', '02/14/2026', '05/01/2026', '05/09/2026', '06/07/2026', '07/05/2026', '08/03/2026', '12/02/2026']);
});

test('a line with a real figure is kept even when its date is missing', () => {
  const r = C.cleanCsv('Date,Description,Amount\n01/05/2026,Rent,-900.00\n???,Lunch,-9.00\n01/07/2026,Taxi,-12.00 pending\n,MAIN BRANCH,Page two\n', { preset: 'quickbooks' });
  assert.deepEqual(r.rows.map((x) => x[1]), ['Rent', 'Lunch', 'Taxi']);
});
