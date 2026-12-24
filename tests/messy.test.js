// Messy files that used to lose rows or get the wrong sign.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../assets/cleaner.js');
const bank = (t, o) => C.cleanCsv(t, Object.assign({ preset: 'quickbooks' }, o));
const shop = (t) => C.cleanCsv(t, { preset: 'shopify' });
const H = 'Date,Description,Amount\n';

test('shops named like a total or balance line are kept', () => {
  const names = ['Total Wine & More', 'Balance Gym', 'New Balance #0123 Boston', 'NEW BALANCE 0123', 'TOTAL PETROLEUM', 'Totals by Hersheys'];
  const r = bank(H + names.map((n) => `01/05/2026,${n},-45.00`).join('\n'));
  assert.deepEqual(r.rows.map((x) => x[1]), names);
});

test('real balance and total lines are still skipped, dated or not', () => {
  const lines = ['Opening Balance', 'Balance forward', 'Balance brought forward', 'Closing balance 01/31/2026', 'New balance', 'Total', 'Subtotal', 'Total deposits', 'Total fees for this period', 'Ending balance as of January 31, 2026'];
  const r = bank(H + lines.map((n) => `01/31/2026,"${n}",100.00`).join('\n') + '\n01/05/2026,Coffee,-4.50\n,Total,95.50');
  assert.deepEqual(r.rows, [['01/05/2026', 'Coffee', '-4.50']]);
});

test('a Debit/Credit column decides the sign of an unsigned amount', () => {
  for (const [h, out, inn] of [['Type', 'Debit', 'Credit'], ['Transaction Type', 'DEBIT', 'CREDIT'], ['DR/CR', 'DR', 'CR'], ['Debit/Credit', 'D', 'C'], ['Credit Debit Indicator', 'Debit', 'Credit']]) {
    const r = bank(`Date,Description,${h},Amount\n01/05/2026,Rent,${out},1200.00\n01/06/2026,Pay,${inn},2500.00\n`);
    assert.deepEqual(r.rows.map((x) => x[2]), ['-1200.00', '2500.00'], h);
  }
});

test('amounts that already have signs are left alone', () => {
  const r = bank('Date,Description,Type,Amount\n01/05/2026,Rent,Debit,-1200.00\n01/06/2026,Refund,Debit,20.00\n01/07/2026,Pay,Credit,2500.00\n');
  assert.deepEqual(r.rows.map((x) => x[2]), ['-1200.00', '20.00', '2500.00']);
});

test('header rows repeated in the middle are removed', () => {
  const r = bank(H + '01/05/2026,A,-1\nDate,Description,Amount\n01/06/2026,B,-2\n');
  assert.equal(r.rows.length, 2);
  assert.deepEqual(r.stats.warnings, []);
});

test('an unquoted comma in a description is put back together', () => {
  const r = bank(H + '01/05/2026,Smith, John,-10.00\n01/06/2026,A, B, C,-3\n01/07/2026,D,-2\n');
  assert.deepEqual(r.rows.map((x) => x.slice(1)), [['Smith, John', '-10.00'], ['A, B, C', '-3.00'], ['D', '-2.00']]);
  assert.deepEqual(r.stats.warnings, []);
  assert.deepEqual(shop('SKU,Name,Price\n1,Mug, blue,5\n').rows[0], ['1', 'Mug, blue', '5.00']);
});

test('a split row that could be read two ways is only reported', () => {
  assert.match(shop('SKU,Name,Description,Price\n1,Mug, blue,Nice,5\n').stats.warnings.join(), /more values than there are headers/);
});

test('reads US$, CAD and codes after a minus sign', () => {
  assert.deepEqual(['-US$1.50', 'US$1.50', 'C$2', 'CAD $20', '-CHF 20', 'USD 20.00', '20.00 EUR'].map(C.parseAmount), [-1.5, 1.5, 2, 20, -20, 20, 20]);
});

test('says so when identical bank rows are removed and there is no balance to tell them apart', () => {
  const two = '01/05/2026,Coffee,-4.50\n01/05/2026,Coffee,-4.50\n';
  assert.match(bank(H + two).stats.warnings.join(), /Removed 1 row .*untick/);
  assert.equal(bank(H + two, { dedupe: false }).rows.length, 2);
});

test('warns about barcodes Excel has shortened', () => {
  assert.match(shop('SKU,Name,Barcode,Price\n001,Mug,7.12346E+11,5\n').stats.warnings.join(), /Excel shortened 1 barcode/);
});
