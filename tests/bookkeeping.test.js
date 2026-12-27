// Transfers between accounts, the monthly summary, questions for the client and matching receipts.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../assets/cleaner.js');
const T = require('../assets/transfers.js');
const S = require('../assets/summary.js');
const Q = require('../assets/questions.js');
const R = require('../assets/receipts.js');
const Y = require('../assets/yearcheck.js');

const part = (name, rows, opt) => ({ name, result: C.cleanCsv('Date,Description,Amount\n' + rows.map((r) => r.join(',')).join('\n'), Object.assign({ preset: 'quickbooks', dedupe: false }, opt)) });
const pairs = (...parts) => T.find(parts, 'MDY').pairs.map((p) => [p.cents, p.out.name, p.in.name, p.kind]);

test('a transfer in two files is one pair, a few days apart, in either order', () => {
  const chk = part('checking.csv', [['11/02/2026', 'Online transfer to savings', -500], ['11/03/2026', 'Coffee', -4.5], ['11/20/2026', 'Rent', -900]]);
  const sav = part('savings.csv', [['11/04/2026', 'Deposit from checking', 500], ['11/20/2026', 'Interest', 0.5]]);
  assert.deepEqual(pairs(chk, sav), [[50000, 'checking.csv', 'savings.csv', 'Transfer']]);
  assert.deepEqual(pairs(sav, chk), [[50000, 'checking.csv', 'savings.csv', 'Transfer']]);
});
test('a card payment is paired with the card statement', () => {
  const chk = part('checking.csv', [['11/01/2026', 'Payroll', 3000], ['11/13/2026', 'CHASE CREDIT CRD AUTOPAY', -320.55], ['11/28/2026', 'Rent', -900]]);
  const card = part('visa.csv', [['11/02/2026', 'Uber', -20], ['11/16/2026', 'Payment Thank You - Web', 320.55], ['11/29/2026', 'Staples', -20]]);
  assert.deepEqual(pairs(chk, card), [[32055, 'checking.csv', 'visa.csv', 'Credit card payment']]);
});
test('equal amounts that are not transfers are left alone', () => {
  const a = (rows) => part('checking.csv', [['11/01/2026', 'Payroll', 3000], ...rows, ['11/28/2026', 'Water bill', -31]]);
  const b = (rows) => part('savings.csv', [['11/02/2026', 'Opening', 10], ...rows, ['11/29/2026', 'Interest', 1]]);
  assert.deepEqual(pairs(a([['11/05/2026', 'Rent', -500]]), b([['11/05/2026', 'Client deposit', 500]])), [], 'no transfer wording');
  assert.deepEqual(pairs(a([['11/05/2026', 'Zelle to Sam', -500]]), b([['11/05/2026', 'Zelle from Kim', 500]])), [], 'other people');
  assert.deepEqual(pairs(a([['11/05/2026', 'Transfer to savings', -500]]), b([['11/20/2026', 'Transfer from checking', 500]])), [], 'too far apart');
  assert.deepEqual(pairs(a([['11/05/2026', 'Transfer to savings', -500], ['11/06/2026', 'Transfer from savings', 500]]), b([])), [], 'same account');
});
test('one payment is never used twice', () => {
  const chk = part('checking.csv', [['11/01/2026', 'Transfer to savings', -100], ['11/02/2026', 'Transfer to savings', -100], ['11/20/2026', 'Rent', -9]]);
  const sav = part('savings.csv', [['11/02/2026', 'Transfer from checking', 100], ['11/20/2026', 'Interest', 1]]);
  assert.equal(pairs(chk, sav).length, 1);
});
test('files are grouped by account, and a year of one account stays one', () => {
  const m = (acct, n, extra) => part(acct + '-0' + n + '.csv', [['0' + n + '/02/2026', acct + ' in ' + n, 10 + n], ['0' + n + '/27/2026', acct + ' out ' + n, -5 - n]].concat(extra || []));
  const groups = (parts) => T.find(parts, 'MDY').accounts;
  assert.deepEqual(groups([m('chq', 1), m('sav', 1), m('chq', 2), m('sav', 2)]), [{ label: 'Chq', files: [0, 2] }, { label: 'Sav', files: [1, 3] }]);
  assert.equal(groups([m('a', 1), m('b', 2), m('c', 3)]).length, 1, 'months that follow each other');
  assert.equal(groups([m('chq', 1), m('chq', 1)]).length, 1, 'a copy');
  assert.equal(T.nameKey('Chequing_Mar-2026 (2).pdf'), 'chequing');
  assert.equal(T.nameKey('marketing 2026.csv'), 'marketing');
});

const items = [
  { date: '11/02/2026', amount: 1000, category: 'Sales income' }, { date: '11/03/2026', amount: -200.1, category: 'Rent' }, { date: '11/09/2026', amount: -100.2, category: 'Rent' },
  { date: '11/04/2026', amount: -500, category: 'Transfer', own: true }, { date: '11/05/2026', amount: 500, category: 'Transfer', own: true },
  { date: '12/01/2026', amount: -50, category: 'Meals <b>' }, { date: 'soon', amount: 5, category: 'x' }, { date: '12/02/2026', amount: NaN, category: 'x' }];
test('the summary adds up each month and leaves transfers out', () => {
  const r = S.build(items, 'MDY');
  assert.deepEqual(r.months.map((m) => [Y.monthName(m.month), m.moneyIn, m.moneyOut, m.moved]), [['November 2026', 100000, 30030, 50000], ['December 2026', 0, 5000, 0]]);
  assert.deepEqual(r.months[0].out, [{ category: 'Rent', cents: 30030, count: 2 }]);
  assert.deepEqual([r.undated, r.unread], [1, 1]);
  const all = S.report(r, null, 'Maple & Co', 'today'), one = S.report(r, r.months[1].month, '', 'today');
  assert.equal(all.match(/<section>/g).length, 2);
  assert.match(all, /Maple &amp; Co[\s\S]*500\.00 moved between your own accounts/);
  assert.equal(one.match(/<section>/g).length, 1);
  assert.match(one, /More went out than came in<b>50\.00/);
  assert.match(one, /Meals &lt;b&gt;/);
  assert.match(one, /1,000\.00 less than November/);
});

const rows = [
  { date: '11/02/2026', amount: -400, source: 'CHECK 1023', category: 'Uncategorized' }, { date: '11/03/2026', amount: -12, source: 'Starbucks', category: 'Meals' },
  { date: '11/04/2026', amount: -30, source: 'E-TRANSFER 1042', category: 'Transfer' }, { date: '11/04/2026', amount: -500, source: 'Transfer to savings', category: 'Transfer', own: true },
  { date: '11/05/2026', amount: 75, source: 'DEPOSIT', category: 'Other income' }, { date: '11/05/2026', amount: 75, source: 'DEPOSIT', category: 'Other income' },
  { date: '11/06/2026', amount: -9, source: 'ZXQ LLC', category: 'Uncategorized', known: true }];
test('only payments nobody can identify are asked about, and answers find their row again', () => {
  const list = Q.list(rows);
  assert.deepEqual(list.map((x) => x.i), [0, 4, 5, 2]);
  assert.equal(new Set(list.map((x) => x.ref)).size, 4);
  assert.deepEqual(Q.list(rows, 100).map((x) => x.i), [0]);
  const sheet = Q.sheet(list);
  assert.deepEqual(sheet[1].slice(1), ['11/02/2026', 'CHECK 1023', '', '400.00', '']);
  // The client's spreadsheet changes the dates, adds a title and moves rows around.
  sheet[1][5] = '  New laptop from Dell '; sheet[3][5] = 'Sold the old desk'; sheet[1][1] = '2-Nov'; sheet[2][0] = '';
  const back = Q.read([['For Pat']].concat([sheet[0]], sheet.slice(1).reverse()));
  assert.deepEqual(back.answers, { [list[0].ref]: 'New laptop from Dell', [list[2].ref]: 'Sold the old desk' });
  assert.equal(back.blank, 1);
  assert.deepEqual(Q.resolve('CHECK 1023', -400, 'New laptop from Dell'), { name: 'CHECK 1023: New laptop from Dell', category: 'Equipment' });
  assert.equal(Q.resolve('CHECK 1023', -400, 'owner DRAW').category, 'Owner draw');
  assert.match(Q.read([['Date', 'Amount']]).error, /question list/);
});

const receipt = (text, f) => ({ read: R.read(text, f || 'MDY') });
const pay = (date, amount, text, category) => ({ day: Y.dayOf(date, 'MDY'), cents: Math.round(amount * 100), text, category });
test('the total, date and shop are read from a receipt', () => {
  const r = R.read('OFFICE DEPOT\n123 Main St\n11/04/2026 14:22\nPaper 12.99\nPens 5.50\nSubtotal $18.49\nTax 1.50\nTOTAL $19.99\nVISA ****1234 19.99\nTotal savings 45.00', 'MDY');
  assert.deepEqual([r.total, r.sure, r.shop, r.days], [1999, true, 'OFFICE DEPOT', [Y.dayOf('11/04/2026', 'MDY')].concat(Y.dayOf('04/11/2026', 'MDY'))]);
  assert.equal(R.read('Cafe Nero\nTotal\n1,204.50\nCash 1,300.00\nChange 95.50', 'MDY').total, 120450);
  assert.equal(R.read('no figures here', 'MDY').total, null);
  for (const t of ['Nov 4, 2026', '4 November 2026', '2026-11-04', "04-Nov-26", '4th Nov 2026']) assert.deepEqual(R.dates(t, 'MDY'), [Y.dayOf('11/04/2026', 'MDY')], t);
  assert.equal(R.dates('04/11/2026', 'DMY')[0], Y.dayOf('11/04/2026', 'MDY'));
});
test('receipts go to the payment with the same amount and the nearest date', () => {
  const payments = [pay('11/02/2026', -19.99, 'NETFLIX.COM'), pay('11/06/2026', -19.99, 'OFFICE DEPOT #123'), pay('11/06/2026', 19.99, 'Refund'), pay('11/09/2026', -45, 'SHELL OIL')];
  const depot = receipt('Office Depot\n11/04/2026\nTotal 19.99'), shell = receipt('Shell\nTotal 45.00'), other = receipt('Lowes\n11/05/2026\nTotal 80.00');
  assert.deepEqual(R.match([shell, other, depot], payments), [3, null, 1]);
  assert.deepEqual(R.match([depot, depot], payments), [1, 0], 'two receipts never share a payment');
  assert.deepEqual(R.match([receipt('Total 19.99')], payments), [null], 'no date or shop, and two payments it could be');
  assert.deepEqual(R.match([receipt('Office Depot\n03/01/2026\nTotal 19.99')], payments), [null], 'the wrong month');
  assert.deepEqual(R.match([depot, other], payments, [null, 3]), [null, 3], 'the person decides');
});
test('fees and transfers need no receipt, and receipts get useful names', () => {
  assert.deepEqual([pay('11/02/2026', -5, 'x', 'Bank fees'), pay('11/02/2026', -5, 'x', 'Meals'), pay('11/02/2026', 5, 'x', 'Meals'), Object.assign(pay('11/02/2026', -5, 'x', 'Meals'), { own: true })].map(R.needs), [false, true, false, false]);
  assert.equal(R.fileName(pay('11/06/2026', -19.99, 'OFFICE DEPOT #123 / NY'), 'IMG_01.JPG'), '2026-11-06 OFFICE DEPOT #123 NY 19.99.jpg');
});

test('transfers are found in the words real banks and cards use', () => {
  const found = (out, inn, card) => pairs(
    part('checking.csv', [['11/01/2026', 'Payroll', 3000], ['11/10/2026', out, -250], ['11/28/2026', 'Water bill', -31]]),
    part(card ? 'visa.csv' : 'other.csv', [['11/02/2026', 'Coffee', -10], ['11/11/2026', inn, 250], ['11/29/2026', 'Tea', -1]])).map((p) => p[3])[0];
  for (const [o, i] of [['WWW TRF DDA - 1234', 'WWW TRF DDA - 5678'], ['PC TO 12345678', 'PC FROM 87654321'], ['FT TO 20-44-1', 'FT FROM 20-33-1'], ['Online Banking transfer - 1234', 'Online Banking transfer - 1234'],
    ['Transfer to Bank', 'PAYPAL TRANSFER'], ['Withdrawal to bank account', 'STRIPE TRANSFER ST-X1']]) assert.equal(found(o, i), 'Transfer', o);
  for (const [o, i] of [['CAPITAL ONE MOBILE PMT', 'CAPITAL ONE MOBILE PYMT'], ['BARCLAYCARD US CREDITCARD', 'Payment Received'], ['MB-CREDIT CARD/LOC PAY.', 'PAYMENT FROM - *****01*1234']]) assert.equal(found(o, i, true), 'Credit card payment', o);
  for (const [o, i, card] of [['Zelle to Maria', 'Transfer from client'], ['ATM withdrawal', 'PAYPAL TRANSFER'], ['VISA PURCHASE STAPLES', 'Payment received', true], ['Staples', 'Transfer from checking']]) assert.equal(found(o, i, card), undefined, o);
});
test('account numbers in file names keep two accounts at one bank apart', () => {
  const m = (acct, month, from) => part('Chase' + acct + '_Activity_2026' + month + '28.CSV', [[month + '/0' + from + '/2026', acct + ' a' + month, 10], [month + '/2' + from + '/2026', acct + ' b' + month, -5]]);
  const files = [m('4821', '01', 2), m('7733', '01', 3), m('4821', '02', 4), m('7733', '02', 1)];
  assert.deepEqual(T.find(files, 'MDY').accounts.map((a) => a.files.slice().sort()), [[0, 2], [1, 3]]);
  const numbered = ['4821', '4822', '4823'].map((n, i) => part('statement ' + n + '.csv', [['0' + (i + 1) + '/02/2026', 'a' + i, 10], ['0' + (i + 1) + '/20/2026', 'b' + i, -5]]));
  assert.equal(T.find(numbered, 'MDY').accounts.length, 1, 'statement numbers are not account numbers');
});
test('receipts with a tip, other wording and loyalty totals', () => {
  const day = (d) => Date.UTC(2026, 10, d) / 864e5, pay = (cents, text, d) => ({ day: day(d), cents: -cents, text });
  const slip = { read: R.read('BISTRO LUNA\n11/04/2026\nSubtotal 50.00\nTotal 54.00\nTip ______\nTotal ______', 'MDY') };
  assert.deepEqual(R.match([slip], [pay(6480, 'BISTRO LUNA 22', 5)]), [0]);
  assert.deepEqual(R.match([slip], [pay(6480, 'BISTRO LUNA 22', 5), pay(5400, 'BISTRO LUNA 22', 5)]), [1], 'the exact amount wins');
  assert.deepEqual(R.match([slip], [pay(6480, 'STAPLES', 5)]), [null], 'another shop');
  assert.deepEqual(R.match([slip], [pay(9900, 'BISTRO LUNA 22', 5)]), [null], 'too much for a tip');
  assert.equal(R.read('STORE\nBalance to pay 22.00\nLoyalty total 900.00', 'DMY').total, 2200);
  assert.equal(R.read('REWE\n04.11.2026\nSUMME EUR 12,34\nGeg. BAR EUR 20,00', 'DMY').total, 1234);
});
test('answers that say nothing stay open, and "same as above" copies', () => {
  const t = [Q.HEAD, ['Q-0000001', '', '', '', '', 'Dell laptop'], ['Q-0000002', '', '', '', '', 'same as above'], ['Q-0000003', '', '', '', '', 'idk'], ['Q-0000004', '', '', '', '', '?'], ['Q-0000005', '', '', '', '', "I don't know"], ['Q-0000006', '', '', '', '', 'Nonesuch Records']];
  assert.deepEqual(Q.read(t), { answers: { 'Q-0000001': 'Dell laptop', 'Q-0000002': 'Dell laptop', 'Q-0000006': 'Nonesuch Records' }, blank: 3 });
  assert.equal(Q.resolve('CHECK 9', -50, 'Personal').category, 'Owner draw');
});
test('the total is found from cash and change, rounding, and the last figure', () => {
  const total = (...l) => R.read(l.join('\n'), 'DMY').total;
  assert.equal(total('TL :RM 33.80', 'CASH 50.00', 'CASH CHANGE 16.20'), 3380);
  assert.equal(total('9 SUB TOTAL 56.00', 'GST 6% 3.36', '59.35', 'NET TOTAL', 'CASH 100.00', 'CHANGE 40.65'), 5935);
  assert.equal(total('TOTAL SALES 3.99', 'ROUNDING ADJUSTMENT .01', 'ROUNDING 4.00', 'CASH 10.00', 'CHANGE 6.00'), 400);
  assert.equal(total('DUE 9.90', 'PAY 50.00', 'CHANGE 40.10', '(TOTAL INCLUDED GST @ 6% : 0.56)'), 990);
  assert.equal(total('TOTAL 0% SUPPLIES: 31.39', 'TOTAL PAYABLE: 26.58'), 2658);
  assert.equal(total('TOTAL. 16 204.20', 'VISA 204.20'), 20420, '16 items, not sixteen thousand');
  assert.equal(total('TOTAL TTC 1 234,50 EUR'), 123450);
});
test('misread dates are mended, and a second reading fills the gaps', () => {
  const days = (t) => R.read(t, 'DMY').days, on = (y, m, d) => Date.UTC(y, m - 1, d) / 864e5;
  assert.deepEqual(days('Date: 29/01/7018'), [on(2018, 1, 29)]);
  assert.equal(days('@1/O9/2017')[0], on(2017, 9, 1));
  assert.deepEqual(days('SOB/IS/ZOO 555-12-3456'), []);
  const r = R.read('SHOP\n8.8O\fSHOP\n04/11/2026\nTotal 8.80', 'DMY');
  assert.deepEqual([r.total, r.sure, r.days[0]], [880, true, on(2026, 11, 4)]);
  const pay = [{ day: on(2026, 11, 5), cents: -880, text: 'SHOP 12' }];
  assert.deepEqual(R.match([{ read: R.read('SHOP\n04/11/2016\nTotal 8.80', 'DMY') }], pay), [0], 'a day ten years off was misread');
  assert.deepEqual(R.match([{ read: R.read('SHOP\n04/08/2026\nTotal 8.80', 'DMY') }], pay), [null], 'three months off is another purchase');
});

test('a misread total is put right by the rest of the receipt', () => {
  const total = (text) => R.read(text, 'DMY').total;
  assert.equal(total('SHOP\nTotal 8.30\nCASH 10.00\nCHANGE 1.20'), 880, 'cash less change');
  assert.equal(total('SHOP\nTotal 24.40\nCASH 20.40\nCHANGE 4.00\fSHOP\nTotal 26.40\nCASH 30.40\nCHANGE 4.00'), 2640, 'the reading that adds up wins');
  assert.equal(total('SHOP\nSub-total 44.94\nGST 1.26\nTotal 48.20\fSHOP\nTotal 44.20'), 4620, 'subtotal and tax');
  assert.equal(total('SHOP\nSub-total 81.20\nTotal Sales 61.20'), 8120, 'a total below its subtotal by one digit');
  assert.equal(total('SHOP\nSub-total 81.20\nDiscount -10.00\nTotal 71.20'), 7120, 'a real discount stays');
  assert.equal(total('SHOP\nTotal 58.00\nPay Cash 56.00\nChange 0.00\fSHOP\nTotal 56.00\nPay Cash 56.00\nChange 0.00'), 5600);
  assert.equal(total('SHOP\nAMT PAID INCL. GST : RM78.30\nTOTAL  73.87  4.43'), 7830, 'a tax table is not the total');
  assert.equal(total('SHOP\nTotz1 Incl GST RM 119.7C\nCASH 12O.00\nCHANGE O.30'), 11970, 'letters read in place of digits');
  assert.equal(total('SHOP\nTOTAL QUANTITY\nSUB-TOTAL 13.00\n[otal 13.78'), 1378, 'item counts are not totals');
});

test('a photo is read again only until its total is proved', () => {
  const proved = (text) => R.read(text, 'DMY').proved;
  assert.equal(proved('SHOP\nTotal 8.80'), false);
  assert.equal(proved('SHOP\nTotal 8.80\nCash 10.00\nChange 1.20'), true);
  assert.equal(proved('SHOP\nTotal 8.80\fSHOP\nTotal 8.80'), true);
  assert.equal(proved('SHOP\nTotal 8.80\fSHOP\nTotal 8.30'), false);
});

const K = require('../assets/contractors.js');
test('the bank’s wording says who was paid', () => {
  const who = { 'ZELLE TO SAM\'S PLUMBING ON 11/02 REF # WFCT0ABC': 'SAM\'S PLUMBING', 'Zelle payment to Maria Lopez JPM99abc123': 'Maria Lopez', 'SAMS PLUMBING DES:ACH PMT ID:9931 INDN:MAPLE CO': 'SAMS PLUMBING',
    'ORIG CO NAME:Bright Electric LLC ORIG ID:12 DESC DATE:': 'Bright Electric LLC', 'CHECK 1023': '', 'CHECK 1043 Dana Reid': 'Dana Reid', 'E-TRANSFER 1042': '', 'WIRE TYPE:WIRE OUT DATE:110226 BNF:LOPEZ DESIGN ID:1': 'LOPEZ DESIGN', 'Online Payment 123 To Jones Landscaping 11/03': 'Jones Landscaping' };
  Object.keys(who).forEach((t) => assert.equal(K.payee(t), who[t], t));
});
test('contractor totals add up one year, one payee and only bank payments', () => {
  const pay = (date, source, amount, more) => Object.assign({ date, source, name: source, amount, category: require('../assets/categories.js').categorize(source, amount).category }, more);
  const r = K.build([
    pay('12/30/2025', 'ZELLE TO SAMS PLUMBING', -700), pay('02/01/2026', 'ZELLE TO SAM\'S PLUMBING 8812', -1500.1), pay('06/01/2026', 'SAMS PLUMBING LLC DES:PMT ID:1', -600.2),
    pay('06/09/2026', 'ZELLE RETURNED SAMS PLUMBING', 100), pay('03/01/2026', 'CHECK 1023', -400), pay('03/02/2026', 'CHECK 1024', -2500, { answer: 'paid to Dana Reid for painting', known: true, name: 'CHECK 1024: Dana Reid' }),
    pay('04/01/2026', 'ZELLE TO LUIS ORTIZ', -900), pay('04/02/2026', 'VENMO PAYMENT LUIS ORTIZ', -5000), pay('04/03/2026', 'ZELLE TO KIM LEE', -3000, { card: true }),
    pay('05/01/2026', 'WIRE TO ACME STEEL INC', -9000), pay('05/02/2026', 'Starbucks', -9), pay('05/03/2026', 'Online transfer to savings', -5000), pay('05/04/2026', 'ZELLE TO MY SAVINGS', -5000, { own: true }), pay('05/05/2026', 'ZELLE FROM ANN', 4000), pay('soon', 'ZELLE TO X', -1)], 'MDY');
  assert.deepEqual(r.years.map((y) => y.year), [2026, 2025]);
  const y = r.years[0], by = Object.fromEntries(y.people.map((p) => [p.name, p]));
  assert.deepEqual([by['Dana Reid'].cents, by['SAMS PLUMBING LLC'].cents, by['SAMS PLUMBING LLC'].count], [250000, 200030, 2]);
  assert.deepEqual([by['LUIS ORTIZ'].cents, by['LUIS ORTIZ'].elsewhere, by['KIM LEE'].cents], [90000, 500000, 0]);
  assert.deepEqual([by['ACME STEEL INC'].likely, y.unnamed, y.unnamedCents], [false, 1, 40000]);
  assert.equal(y.people.length, 5);
  assert.deepEqual(K.over(y).map((p) => p.name), ['Dana Reid', 'SAMS PLUMBING LLC']);
  const loose = K.build([pay('05/01/2026', 'LOPEZ DESIGN LLC DES:PAYMENT ID:12', -2400), pay('05/02/2026', 'MONTHLY SERVICE FEE', -15)], 'MDY').years[0];
  const told = K.build([pay('05/01/2026', 'CHECK 7', -2400, { answer: 'New laptop from Dell', category: 'Equipment' }), pay('05/01/2026', 'CHECK 8', -2400, { answer: 'IRS', category: 'Taxes & licenses' })], 'MDY').years[0];
  assert.deepEqual([told.people.map((p) => p.name), K.over(told).length, K.unsure(told).length], [['New laptop from Dell'], 0, 1]);
  assert.deepEqual([loose.people.length, K.over(loose).length, K.unsure(loose).length, K.note(loose.people[0], 2026)], [1, 0, 1, 'Tick this if it was for services or rent']);
  assert.equal(K.over(y, { [by['ACME STEEL INC'].key]: true }).length, 3);
  assert.equal(K.over(r.years[1]).length, 1); // $600 before 2026
  assert.ok(K.onCard('chase_visa-2026.csv', []) && K.onCard('a.csv', [{ category: 'Credit card payment', amount: 50 }]) && !K.onCard('checking.csv', [{ category: 'Credit card payment', amount: -50 }]) && !K.onCard('discarded.csv', []));
  assert.deepEqual([K.due(2025), K.due(2026)], ['February 2, 2026', 'February 1, 2027']);
  const html = K.report(y, {}, 'Maple & Co', 'today');
  assert.match(html, /2026: Maple &amp; Co[\s\S]*2 people or businesses were paid \$2,000 or more\. Form 1099-NEC is due February 1, 2027/);
  assert.match(html, /1 payment \(400\.00\) doesn’t say who was paid/);
  assert.deepEqual(K.sheet(y)[1].slice(0, 4), ['Dana Reid', 2026, 1, '2500.00']);
});

test('the same charge on two cards is not one account, and overlapping statements are', () => {
  const part = (name, rows) => ({ name, result: C.cleanCsv('Date,Description,Amount\n' + rows.join('\n') + '\n', { preset: 'quickbooks', dedupe: false }) });
  const cards = T.sort([
    part('visa-4481.csv', ['01/05/2026,NETFLIX.COM,-15.49', '01/05/2026,SPOTIFY,-9.99', '01/06/2026,SHELL,-40', '01/08/2026,LYFT,-11', '01/12/2026,KROGER,-80', '01/20/2026,DELI,-8']),
    part('mastercard-2222.csv', ['01/05/2026,NETFLIX.COM,-15.49', '01/05/2026,SPOTIFY,-9.99', '01/09/2026,UBER,-12', '01/10/2026,TARGET,-32', '01/14/2026,CVS,-6', '01/22/2026,PIZZA,-18']),
  ], 'MDY');
  assert.deepEqual(cards.of, [0, 1]);
  assert.deepEqual(cards.list.map((a) => [a.type, a.number]), [['CREDITCARD', '4481'], ['CREDITCARD', '2222']]);
  assert.deepEqual(T.sort([part('visa.csv', ['01/03/2026,A,-1', '01/09/2026,NETFLIX.COM,-15.49']), part('amex.csv', ['01/09/2026,NETFLIX.COM,-15.49', '01/12/2026,B,-2'])], 'MDY').of, [0, 1]);
  assert.deepEqual(T.sort([part('jan.csv', ['01/30/2026,SHELL,-40', '01/31/2026,UBER,-12']), part('feb.csv', ['01/31/2026,UBER,-12', '02/02/2026,LYFT,-9'])], 'MDY').of, [0, 0]);
});
