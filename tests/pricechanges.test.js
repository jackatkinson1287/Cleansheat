const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../assets/cleaner.js');
const P = require('../assets/pricechanges.js');
const clean = (t) => C.cleanCsv(t, { preset: 'shopify' });
const cmp = (a, b) => { const n = clean(b); return { n, r: P.compare(clean(a), n) }; };

const OLD = 'Item SKU,Product Name,Retail Price\na-1,Mug,$10.00\na-2,Plate,$20.00\na-3,Bowl,$5.00\na-4,Fork,$2.00\n';
const NEW = 'Product Name,Item SKU,Retail Price\nMug,A-1,$12.00\nPlate,A-2,$18.00\nBowl,A-3,5\nSpoon,A-5,$3.00\n';

test('finds prices up, down, new and gone, whatever the column order', () => {
  const { r } = cmp(OLD, NEW);
  assert.equal(P.headline(r), '1 price went up, 1 price went down, 1 new product, 1 product gone');
  assert.deepEqual(r.changed.map((c) => [c.code, c.was, c.is, c.percent]), [['A-1', 10, 12, 20], ['A-2', 20, 18, -10]]);
  assert.deepEqual([r.added[0].code, r.gone[0].code, r.same], ['A-5', 'A-4', 1]);
});

test('identical lists say so', () => assert.equal(P.headline(cmp(OLD, OLD).r), 'Nothing changed since the earlier list'));

test('a price ten times higher is pointed out', () => {
  const { r } = cmp(OLD, OLD.replace('$10.00', '$100.00'));
  assert.equal(r.big, 1);
});

test('a price that can’t be read is not reported as a change', () => {
  const { r } = cmp(OLD, OLD.replace('$10.00', 'call us'));
  assert.equal(r.changed.length, 0);
});

test('a SKU listed twice is reported, not guessed', () => {
  const { r } = cmp(OLD, OLD + 'a-1,Mug blue,$99.00\n');
  assert.deepEqual(r.repeated, ['A-1']);
  assert.equal(r.changed.length, 0);
});

test('the Shopify file keeps every variant of a changed product', () => {
  const a = 'SKU,Name,Size,Price\nT-S,Tee,S,10\nT-M,Tee,M,10\nT-L,Tee,L,10\nC-1,Cap,One,8\n';
  const { n, r } = cmp(a, a.replace('T-M,Tee,M,10', 'T-M,Tee,M,11'));
  assert.deepEqual(P.rowsToUpdate(n, r).map((x) => x[n.headers.indexOf('SKU')]), ['T-S', 'T-M', 'T-L']);
});

test('matches by name and options when there are no SKUs', () => {
  const a = 'Name,Size,Price\nTee,S,10\nTee,M,10\nCap,One,8\n';
  const { r } = cmp(a, a.replace('Tee,M,10', 'Tee,M,12'));
  assert.equal(r.by, 'name');
  assert.deepEqual(r.changed.map((c) => c.title), ['Tee / M']);
});

test('compares cost as well as price, and lists it in the report', () => {
  const a = 'SKU,Name,Price,Wholesale Price\nA,Mug,10,4\n';
  const { r } = cmp(a, a.replace('10,4', '10,5'));
  assert.deepEqual(P.report(r)[1], ['Price went up', 'A', 'Mug', 'Cost per item', '4.00', '5.00', '25.0', '']);
});

test('lists that can’t be compared say why', () => {
  assert.match(cmp('Name,Colour\nMug,Red\nCup,Blue\n', NEW).r.error, /same kind of price column/);
  assert.match(cmp('SKU,Name,Price\nZ9,Lamp,3\nZ8,Desk,4\n', NEW).r.error, /same supplier/);
});
