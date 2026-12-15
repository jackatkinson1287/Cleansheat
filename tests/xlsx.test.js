const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const X = require('../assets/xlsx.js');
const FIX = path.join(__dirname, 'fixtures');

test('reads the first visible sheet of an .xlsx, with dates and numbers', async () => {
  const book = await X.readXlsx(fs.readFileSync(path.join(FIX, 'supplier.xlsx')));
  assert.equal(book.sheetName, 'Price list');
  assert.equal(book.sheetCount, 2);
  assert.deepEqual(book.rows[0], ['Product Name ', 'Item SKU', 'Retail Price', 'Qty On Hand', 'Added']);
  assert.deepEqual(book.rows[1], ['  Black  Sunglasses ', 'bs 001', '24.99', '1200', '2026-11-03']);
  assert.deepEqual(book.rows[4], ['Tote <Canvas> & Co', 'TOTE-3', '0.3', '', ''], 'XML entities decoded, float noise rounded');
});

test('custom date formats are read as dates', async () => {
  const book = await X.readXlsx(fs.readFileSync(path.join(FIX, 'bank.xlsx')));
  assert.deepEqual(book.rows, [['Posting Date', 'Details', 'Amount'], ['2026-11-03', 'Payroll', '1000'], ['2026-11-04', 'Rent', '-2000']]);
});

test('detects file types', () => {
  assert.ok(X.isZip(new Uint8Array([0x50, 0x4b, 3, 4, 0])));
  assert.ok(X.isOldExcel(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0])));
  assert.ok(!X.isZip(new TextEncoder().encode('Name,Email')));
});

test('a broken file gives a clear error', async () => {
  await assert.rejects(X.readXlsx(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3])), /valid Excel/);
});

test('reads the sheet with the most data, not a cover sheet', async () => {
  const r = await X.readXlsx(new Uint8Array(require('fs').readFileSync(__dirname + '/fixtures/two-sheets.xlsx')));
  assert.equal(r.sheetName, 'Transactions');
  assert.deepEqual(r.rows[0], ['Date', 'Payee', 'Amount', 'Category']);
});
