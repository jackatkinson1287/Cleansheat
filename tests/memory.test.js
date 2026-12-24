const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../assets/memory.js');
const Cat = require('../assets/categories.js');
const C = require('../assets/cleaner.js');
const { toQBO } = require('../assets/qbo.js');

test('the same shop is recognised when its codes and dates change', () => {
  assert.equal(M.key('AMZN MKTP US*2K4X9'), M.key('Amzn Mktp US*7H1Q33 '));
  assert.equal(M.key('SHOPIFY PAYOUT NOV 03'), M.key('Shopify payout Dec 14'));
  assert.equal(M.key('Café Nero #12'), M.key('CAFE NERO #7'));
  assert.notEqual(M.key('AMZN MKTP US*2K4X9'), M.key('AMAZON WEB SERVICES'));
  assert.equal(M.key('MAY FLOWERS'), 'may flowers', 'a month name on its own is part of the name');
  assert.equal(M.key('3M'), '3m');
  assert.equal(M.key(''), '');
});

test('descriptions shared by different payments are not remembered', () => {
  for (const d of ['E-TRANSFER 10382', 'Interac e-Transfer sent', 'CHQ 1042', 'Online transfer to 1234', 'POS PURCHASE 88', 'PAYPAL', '12345', ''])
    assert.equal(M.specific(d), false, d);
  for (const d of ['E-TRANSFER JOHN SMITH', 'AMZN MKTP US*2K4X9', 'POS PURCHASE SOBEYS 12', '3M', 'ROGERS'])
    assert.equal(M.specific(d), true, d);
});

test('money in and money out keep separate categories', () => {
  let r = M.learn({}, 'STRIPE LTD', 'out', 'Bank fees');
  assert.equal(M.resolve('STRIPE LTD', -5, r, Cat).category, 'Bank fees');
  assert.notEqual(M.resolve('STRIPE LTD', 500, r, Cat).category, 'Bank fees');
  r = M.learn(r, 'STRIPE LTD', 'out', '');
  assert.deepEqual(r, {});
});

test('names that match built-in object properties are safe', () => {
  assert.equal(M.resolve('constructor', -5, {}, Cat).name, 'constructor');
  assert.equal(M.resolve('__proto__', -5, {}, Cat).name, '__proto__');
});

const DEC = 'Date,Description,Amount\n12/01/2026,AMZN MKTP US*7H1Q3,-20.00\n12/02/2026,Mystery LLC,-12.00\n12/03/2026,AMAZON WEB SERVICES,-9.00\n';
const rules = M.learn(M.learn(M.learn({}, 'AMZN MKTP US*2K4X9', 'name', 'Amazon'), 'AMZN MKTP US*2K4X9', 'out', 'Equipment'), 'MYSTERY LLC', 'out', 'Rent');

test('next month’s file uses the corrections in every layout', () => {
  const run = (o) => C.cleanCsv(DEC, Object.assign({ preset: 'quickbooks', corrections: rules }, o));
  let r = run({ categories: true });
  assert.deepEqual(r.rows.map((x) => [x[1], x[3]]), [['Amazon', 'Equipment'], ['Mystery LLC', 'Rent'], ['AMAZON WEB SERVICES', 'Software & subscriptions']]);
  assert.deepEqual(r.sources, ['AMZN MKTP US*7H1Q3', 'Mystery LLC', 'AMAZON WEB SERVICES']);
  assert.equal(r.stats.remembered, 2);
  assert.match(r.csv, /12\/01\/2026,Amazon,-20\.00,Equipment/);
  assert.equal(run({ qbLayout: '4' }).rows[0][1], 'Amazon');
  assert.equal(run({ qbLayout: 'xero' }).rows[0][1], 'Amazon');
  r = run({ qbLayout: 'xero-coded', taxRate: 'Tax Exempt' });
  assert.equal(r.rows[0][r.nameCol], 'Amazon');
  assert.equal(r.rows[1][r.codeCol], Cat.XERO_CODES.Rent);
  assert.equal(C.cleanCsv(DEC, { preset: 'quickbooks' }).rows[0][1], 'AMZN MKTP US*7H1Q3');
});

test('a corrected name cannot become a spreadsheet formula', () => {
  const r = C.cleanCsv(DEC, { preset: 'quickbooks', corrections: M.learn({}, 'Mystery LLC', 'name', '=HYPERLINK("x")') });
  assert.equal(r.rows[1][1][0], "'");
});

test('.QBO: a corrected name keeps the same transaction id and the bank’s wording', () => {
  const plain = C.cleanCsv(DEC, { preset: 'quickbooks' }), fixed = C.cleanCsv(DEC, { preset: 'quickbooks', corrections: rules });
  const ids = (t) => t.match(/<FITID>[^\r\n]+/g);
  const a = toQBO(plain.headers, plain.rows, { sources: plain.sources }).text, b = toQBO(fixed.headers, fixed.rows, { sources: fixed.sources }).text;
  assert.deepEqual(ids(a), ids(b));
  assert.deepEqual(ids(a), ids(toQBO(plain.headers, plain.rows).text), 'ids from before this feature do not change');
  assert.match(b, /<NAME>Amazon\r\n<MEMO>AMZN MKTP US\*7H1Q3/);
  assert.ok(!a.includes('<MEMO>'));
});
