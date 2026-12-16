// Suggested categories: common merchants land in the right bookkeeping category,
// money in and money out are told apart, and look-alike words don't false-match.
const test = require('node:test');
const assert = require('node:assert/strict');
const Cat = require('../assets/categories.js');
const C = require('../assets/cleaner.js');

const cases = [
  ['STARBUCKS #1234 HALIFAX NS', -5.4, 'Meals'],
  ['TIM HORTONS #0042', -3.1, 'Meals'],
  ['UBER EATS', -30, 'Meals'],
  ['UBER *TRIP HELP.UBER.COM', -12, 'Travel'],
  ['Enterprise Rent-A-Car', -120, 'Travel'],
  ['AIR CANADA 0142', -410, 'Travel'],
  ['Shopify payout', 812, 'Sales income'],
  ['SHOPIFY* 123456', -39, 'Software & subscriptions'],
  ['STRIPE', -2.9, 'Payment processing fees'],
  ['Stripe transfer', 400, 'Sales income'],
  ['Rent - March', -1500, 'Rent'],
  ['Monthly account fee', -4, 'Bank fees'],
  ['Interest paid', 0.12, 'Interest income'],
  ['ROGERS WIRELESS', -75, 'Phone & internet'],
  ['ADOBE *CREATIVE CLD', -29.99, 'Software & subscriptions'],
  ['FACEBK *ADS 12345', -50, 'Advertising & marketing'],
  ['Canada Post', -14, 'Shipping & postage'],
  ['PETRO-CANADA 1234', -60, 'Fuel & auto'],
  ['SOBEYS #555', -80, 'Groceries'],
  ['Intact Insurance premium', -100, 'Insurance'],
  ['GUSTO PAYROLL', -3000, 'Payroll'],
  ['Payment Thank You', 500, 'Credit card payment'],
  ['E-TRANSFER TO SAVINGS', -200, 'Transfer'],
  ['AMAZON.COM refund', 25, 'Refund'],
  ['STAPLES #12', -45, 'Office supplies'],
  ['Mystery LLC', -30, 'Uncategorized'],
  ['Mystery LLC', 30, 'Other income']
];

test('common merchants get the right category', () => {
  for (const [desc, amt, want] of cases) assert.equal(Cat.categorize(desc, amt).category, want, desc + ' ' + amt);
});

test('look-alike words do not false-match', () => {
  assert.equal(Cat.categorize('Parent Co invoice', -200).category, 'Uncategorized');
  assert.equal(Cat.categorize('Phone repair shop', -80).category, 'Uncategorized');
  assert.equal(Cat.categorize('Barrent Supplies', -10).category, 'Uncategorized');
  assert.equal(Cat.categorize('Superbark kennels', -10).category, 'Uncategorized');
});

test('blank or odd input never throws', () => {
  for (const d of ['', null, undefined, '   ', '%%%', 'a'.repeat(5000)]) {
    for (const a of [NaN, null, 0, -1, 1]) assert.ok(Cat.CATEGORIES.includes(Cat.categorize(d, a).category));
  }
});

test('summary adds money in and out per category, biggest spending first', () => {
  const s = Cat.summarize([{ category: 'Meals', amount: -5.4 }, { category: 'Rent', amount: -1500 }, { category: 'Meals', amount: -3.1 }, { category: 'Sales income', amount: 812 }]);
  assert.deepEqual(s[0], { category: 'Rent', count: 1, moneyIn: 0, moneyOut: 1500 });
  assert.deepEqual(s[1], { category: 'Meals', count: 2, moneyIn: 0, moneyOut: 8.5 });
});

test('cleaner: summary always, Category column only when asked, all layouts', () => {
  const csv = 'Date,Description,Money out,Money in\n01/03/2026,STARBUCKS,5.40,\n01/04/2026,Shopify payout,,812.00\n';
  for (const qbLayout of ['3', '4', 'xero']) {
    const off = C.cleanCsv(csv, { preset: 'quickbooks', qbLayout });
    assert.ok(!off.headers.includes('Category'));
    assert.deepEqual(off.stats.categories.map((c) => c.category), ['Meals', 'Sales income']);
    const on = C.cleanCsv(csv, { preset: 'quickbooks', qbLayout, categories: true });
    assert.equal(on.headers[on.headers.length - 1], 'Category');
    assert.deepEqual(on.rows.map((r) => r[r.length - 1]), ['Meals', 'Sales income']);
  }
  assert.equal(C.cleanCsv('a,b\n1,2\n', { preset: 'general', categories: true }).stats.categories, undefined);
});

test('categorizing 100,000 rows is quick', () => {
  const t0 = Date.now();
  for (let i = 0; i < 100000; i++) Cat.categorize('POS PURCHASE MERCHANT ' + i + ' HALIFAX', -i);
  assert.ok(Date.now() - t0 < 4000, 'took ' + (Date.now() - t0) + 'ms');
});

test('Xero precoded: account codes from categories, editable, tax only on coded lines', () => {
  const csv = 'Date,Description,Amount,Balance\n01/03/2026,STARBUCKS #12,-5.40,94.60\n01/04/2026,Shopify payout,812.00,906.60\n01/05/2026,Transfer to savings,-100,806.60\n';
  const r = C.cleanCsv(csv, { preset: 'quickbooks', qbLayout: 'xero-coded', taxRate: 'Tax Exempt', accountCodes: { Meals: '421' } });
  assert.deepEqual(r.headers, ['Date', 'Amount', 'Payee', 'Description', 'Reference', 'Account Code', 'Tax Rate']);
  assert.deepEqual(r.rows, [
    ['01/03/2026', '-5.40', 'STARBUCKS #12', '', '', '421', 'Tax Exempt'],
    ['01/04/2026', '812.00', 'Shopify payout', '', '', '200', 'Tax Exempt'],
    ['01/05/2026', '-100.00', 'Transfer to savings', '', '', '', '']
  ]);
  assert.deepEqual(r.stats.precoded, { coded: 2, total: 3, taxRate: true });
  assert.ok(!r.stats.warnings.some((w) => /needs a tax rate/.test(w)));
  assert.ok(r.stats.warnings.some((w) => /invoice or bill/.test(w)), 'Xero’s invoice and bill warning is shown');
  const noTax = C.cleanCsv(csv, { preset: 'quickbooks', qbLayout: 'xero-coded' });
  assert.ok(noTax.stats.warnings.some((w) => /needs a tax rate/.test(w)), 'missing tax rate is flagged');
  assert.equal(r.stats.balanceCheck.bad.length, 0);
  // Every category either has a starting code or is one people must code themselves.
  const uncoded = Cat.CATEGORIES.filter((c) => !Cat.XERO_CODES[c]);
  assert.deepEqual(uncoded.sort(), ['Credit card payment', 'Loan payment', 'Owner draw', 'Refund', 'Transfer', 'Uncategorized'].sort());
  // Extra columns kept after the Xero ones when "keep only" is off.
  const x = C.cleanCsv('Date,Description,Amount,Memo\n01/03/2026,Uber,-9,work\n', { preset: 'quickbooks', qbLayout: 'xero-coded', qbOnly: false });
  assert.deepEqual(x.rows[0], ['01/03/2026', '-9.00', 'Uber', '', '', '493', '', 'work']);
});
