const test = require('node:test');
const assert = require('node:assert');
const C = require('../assets/cleaner.js');
const { toQBO } = require('../assets/qbo.js');

const now = new Date(Date.UTC(2026, 11, 21, 15, 0, 0));
const tags = (text, tag) => [...text.matchAll(new RegExp('<' + tag + '>([^\\r\\n<]*)', 'g'))].map((m) => m[1]);

test('a 3-column QuickBooks file becomes a valid bank statement', () => {
  const r = toQBO(['Date', 'Description', 'Amount'], [
    ['03/01/2026', 'Starbucks #1234 Halifax', '-4.75'],
    ['03/02/2026', 'Shopify payout', '1250.00'],
    ['03/03/2026', 'Rent & utilities <March>', '-1,200.00'],
  ], { accountId: '****6789', now });
  assert.equal(r.count, 3);
  assert.equal(r.skipped, 0);
  assert.match(r.text, /^OFXHEADER:100\r\nDATA:OFXSGML\r\nVERSION:102\r\n/);
  assert.deepEqual(tags(r.text, 'TRNAMT'), ['-4.75', '1250.00', '-1200.00']);
  assert.deepEqual(tags(r.text, 'TRNTYPE'), ['DEBIT', 'CREDIT', 'DEBIT']);
  assert.deepEqual(tags(r.text, 'DTPOSTED'), ['20260301120000', '20260302120000', '20260303120000']);
  assert.deepEqual(tags(r.text, 'NAME'), ['Starbucks #1234 Halifax', 'Shopify payout', 'Rent &amp; utilities &lt;March&gt;']);
  assert.deepEqual(tags(r.text, 'ACCTID'), ['6789']);
  assert.deepEqual(tags(r.text, 'ACCTTYPE'), ['CHECKING']);
  assert.deepEqual(tags(r.text, 'INTU.BID'), ['3000']);
  assert.deepEqual(tags(r.text, 'DTSTART'), ['20260301120000']);
  assert.deepEqual(tags(r.text, 'DTEND'), ['20260303120000']);
  assert.deepEqual(tags(r.text, 'DTSERVER'), ['20261221150000']);
  assert.ok(/^[\x00-\x7f]*$/.test(r.text), 'plain ASCII');
  // Every opened aggregate is closed.
  for (const t of ['OFX', 'SIGNONMSGSRSV1', 'SONRS', 'BANKMSGSRSV1', 'STMTTRNRS', 'STMTRS', 'BANKACCTFROM', 'BANKTRANLIST', 'LEDGERBAL'])
    assert.equal(r.text.split('<' + t + '>').length, r.text.split('</' + t + '>').length, t);
  assert.equal(r.text.split('<STMTTRN>').length - 1, 3);
  assert.equal(r.text.split('</STMTTRN>').length - 1, 3);
});

test('credit and debit columns, day-first dates, a credit card, and CAD', () => {
  const r = toQBO(['Date', 'Description', 'Credit', 'Debit'], [
    ['31/01/2026', 'Payment, thank you', '500.00', ''],
    ['15/01/2026', 'Café Lumière', '', '12.40'],
    ['16/01/2026', 'Refund', '', ''],
  ], { dateFormat: 'DMY', accountType: 'CREDITCARD', currency: 'CAD', now });
  assert.equal(r.count, 2);
  assert.equal(r.skipped, 1);
  assert.deepEqual(tags(r.text, 'TRNAMT'), ['500.00', '-12.40']);
  assert.deepEqual(tags(r.text, 'DTPOSTED'), ['20260131120000', '20260115120000']);
  assert.deepEqual(tags(r.text, 'NAME'), ['Payment, thank you', 'Cafe Lumiere']);
  assert.deepEqual(tags(r.text, 'CURDEF'), ['CAD']);
  assert.match(r.text, /<CREDITCARDMSGSRSV1>[\s\S]*<CCACCTFROM>\r\n<ACCTID>0000\r\n<\/CCACCTFROM>/);
  assert.ok(!r.text.includes('<BANKACCTFROM>'));
  assert.equal(r.start, '20260115');
  assert.equal(r.end, '20260131');
});

test('transaction ids are stable across exports and unique for identical rows', () => {
  const rows = [['03/01/2026', 'Coffee', '-4.50'], ['03/01/2026', 'Coffee', '-4.50'], ['03/02/2026', 'Coffee', '-4.50']];
  const a = tags(toQBO(['Date', 'Description', 'Amount'], rows, { now }).text, 'FITID');
  const b = tags(toQBO(['Date', 'Description', 'Amount'], rows, { now: new Date() }).text, 'FITID');
  assert.deepEqual(a, b);
  assert.equal(new Set(a).size, 3);
  a.forEach((id) => assert.ok(id.length <= 32 && /^[0-9a-z]+$/.test(id)));
});

test('long descriptions keep 32 characters in NAME and the full text in MEMO', () => {
  const long = 'POS PURCHASE TERMINAL 004512 SOBEYS QUINPOOL RD HALIFAX NS';
  const r = toQBO(['Date', 'Payee', 'Amount'], [['2026-03-01', long, '-56.10']], { now });
  assert.equal(tags(r.text, 'NAME')[0].length, 32);
  assert.deepEqual(tags(r.text, 'MEMO'), [long]);
});

test('the closing balance is the printed balance on the latest row', () => {
  const r = toQBO(['Date', 'Description', 'Amount'], [['03/03/2026', 'B', '-10'], ['03/01/2026', 'A', '100']], { balances: [190, 200], now });
  assert.deepEqual(tags(r.text, 'BALAMT'), ['190.00']);
  const none = toQBO(['Date', 'Description', 'Amount'], [['03/01/2026', 'A', '1']], { now });
  assert.deepEqual(tags(none.text, 'BALAMT'), ['0.00']);
});

test('a file with no date or amount column is refused with a plain reason', () => {
  assert.throws(() => toQBO(['Title', 'Price'], [['Mug', '12']]), /Date and Amount/);
  assert.throws(() => toQBO(['Date', 'Amount'], [['soon', 'lots']]), /None of the rows/);
});

test('works on the cleaner\'s own QuickBooks output, including balances', () => {
  const csv = 'Posting Date,Details,Withdrawals,Deposits,Balance\n' +
    'Opening balance,,,,"1,000.00"\n' +
    '03/01/2026,STARBUCKS,4.75,,995.25\n' +
    '03/02/2026,SHOPIFY PAYOUT,,250.00,"1,245.25"\n';
  const res = C.cleanCsv(csv, { preset: 'quickbooks', qbLayout: '3', dateFormat: 'MDY', qbOnly: true, trim: true, dedupe: true, dropEmpty: true });
  const r = toQBO(res.headers, res.rows, { balances: res.balances, now });
  assert.equal(r.count, 2);
  assert.deepEqual(tags(r.text, 'TRNAMT'), ['-4.75', '250.00']);
  assert.deepEqual(tags(r.text, 'BALAMT'), ['1245.25']);
});
