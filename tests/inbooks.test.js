// Finding what's already in QuickBooks or Xero: node --test tests/inbooks.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../assets/inbooks.js');
const C = require('../assets/cleaner.js');
const rowsOf = (list) => list.map(([date, text, amount, account], i) => ({ i, day: B.dayOf(date, 'MDY'), cents: Math.round(amount * 100), text, account }));
const table = (csv) => C.parseCSV(csv).rows;
const run = (rows, csv) => { const r = B.read(table(csv), 'MDY'); assert.ok(!r.error, r.error); return B.match(rowsOf(rows), r.entries).map((m) => [m.i, m.sure, m.entry.text]); };

const QBO = `Craig's Design,,,,,,,,
Transaction Detail by Account,,,,,,,,
"January 1 - March 31, 2026",,,,,,,,
,,,,,,,,
,Date,Transaction Type,Num,Name,Memo/Description,Split,Amount,Balance
Checking,,,,,,,,
,01/05/2026,Expense,,Landlord Co,January rent,Rent,-900.00,100.00
,01/02/2026,Check,1023,Dell,,Equipment,-400.00,-300.00
,01/09/2026,Deposit,,Ann Buyer,,Sales,"2,000.00",1700.00
Total for Checking,,,,,,,"$700.00",
Rent,,,,,,,,
,01/05/2026,Expense,,Landlord Co,January rent,Checking,900.00,900.00
Total for Rent,,,,,,,$900.00,
"Accrual basis Sunday, December 27, 2026",,,,,,,,`;

test('a QuickBooks Online report is read past its title, headings and totals', () => {
  const r = B.read(table(QBO), 'MDY');
  assert.deepEqual(r.entries.map((e) => [e.account, e.cents, e.num]), [['Checking', -90000, ''], ['Checking', -40000, '1023'], ['Checking', 200000, ''], ['Rent', 90000, '']]);
});
test('matches by name, by check number weeks later, and leaves new payments alone', () => {
  assert.deepEqual(run([['01/06/2026', 'ACH LANDLORD CO RENT', -900], ['02/20/2026', 'CHECK 1023', -400], ['01/09/2026', 'ANN BUYER INV 12', 2000], ['01/12/2026', 'SHELL OIL', -40]], QBO),
    [[0, true, 'Landlord Co · January rent'], [1, true, 'Dell'], [2, true, 'Ann Buyer']]);
});
test('money in is never matched to the same amount going out', () => {
  assert.deepEqual(run([['01/05/2026', 'LANDLORD CO REFUND', 900], ['01/09/2026', 'ANN BUYER', 2000], ['01/06/2026', 'LANDLORD CO', -900]], QBO).map((m) => m[0]), [1, 2]);
});
test('the same amount with a different name is only a maybe', () => {
  const list = 'Date,Payee,Memo,Payment,Deposit\n01/05/2026,Uber,,40.00,\n01/06/2026,Amazon,,12.50,\n';
  assert.deepEqual(run([['01/05/2026', 'SHELL OIL 55', -40], ['01/07/2026', 'AMZN MKTP US*2K1', -12.5]], list), [[0, false, 'Uber'], [1, true, 'Amazon']]);
});
test('two checks for the same amount are two payments', () => {
  assert.deepEqual(run([['01/05/2026', 'CHECK 1050', -400]], 'Date,Type,Num,Name,Amount\n01/05/2026,Check,1051,Dell,-400.00\n'), []);
});
test('a weekly payment that isn’t entered yet isn’t taken for last week’s', () => {
  assert.deepEqual(run([['01/22/2026', 'CLEANING BY JO', -80]], 'Date,Name,Amount\n01/15/2026,Cleaning by Jo,-80.00\n').map((m) => m[1]), [false]);
});
test('each entry counts once: two coffees, one entered', () => {
  const m = run([['01/05/2026', 'STARBUCKS 12', -5], ['01/06/2026', 'STARBUCKS 12', -5]], 'Date,Name,Amount\n01/06/2026,Starbucks,-5.00\n');
  assert.deepEqual(m, [[1, true, 'Starbucks']]);
});
test('no name in QuickBooks: sure only when nothing else has that amount', () => {
  const list = 'Date,Transaction Type,Amount\n01/05/2026,Expense,-77.10\n';
  assert.deepEqual(run([['01/06/2026', 'HOSTING', -77.1]], list), [[0, true, 'Expense']]);
  assert.deepEqual(run([['01/06/2026', 'HOSTING', -77.1], ['01/07/2026', 'PARKING', -77.1]], list).map((m) => m[1]), [false]);
});
test('a card account, where QuickBooks shows charges as positive, and two accounts at once', () => {
  const list = 'Account,Date,Name,Amount\nVisa,01/05/2026,Netflix,15.49\nVisa,01/08/2026,Shell,40.00\nChecking,01/05/2026,Landlord,-900.00\nChecking,01/20/2026,Landlord,-15.49\n';
  assert.deepEqual(run([['01/05/2026', 'NETFLIX.COM', -15.49, 1], ['01/08/2026', 'SHELL', -40, 1], ['01/05/2026', 'LANDLORD', -900, 2], ['01/05/2026', 'NETFLIX.COM', -15.49, 2]], list).map((m) => m[0]), [0, 1, 2]);
});
test('Desktop debit and credit, card register, Xero, other dates', () => {
  const one = (csv) => B.read(table(csv), 'MDY').entries.map((e) => [e.day, e.cents]), d = B.dayOf('2026-01-25');
  assert.deepEqual(one('Type,Date,Num,Name,Memo,Split,Debit,Credit,Balance\nCheck,25/01/2026,1,A,,X,,400.00,1\nDeposit,25/01/2026,,B,,X,"1,000.00",,1\n'), [[d, -40000], [d, 100000]]);
  assert.deepEqual(one('Date,Ref No.,Payee,Memo,Charge,Payment\n01/25/2026,,Shell,,40.00,\n01/25/2026,,Thanks,,,500.00\n'), [[d, -4000], [d, 50000]]);
  assert.deepEqual(one('Date,Description,Reference,Spent,Received\n25 Jan 2026,A,,40.00,\n"Jan 25, 2026",B,,,(5.00)\n'), [[d, -4000], [d, -500]]);
});
test('files that are something else get a plain message', () => {
  assert.match(B.read(table('Name,Email\nA,b@c.d\n'), 'MDY').error, /couldn’t find the dates and amounts/);
  assert.match(B.read(table('Date,Amount\n,\n'), 'MDY').error, /no transactions/);
});
