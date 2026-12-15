const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const D = require('../assets/docs.js');
const X = require('../assets/xlsx.js');

const it = (str, x, y, h = 10) => ({ str, x, y, w: str.length * 5, h });

test('positioned PDF text becomes rows and columns', () => {
  const page = [
    it('Statement for November 2026', 40, 20, 16),
    it('Date', 40, 60), it('Description', 110, 60), it('Amount', 300, 60),
    it('Nov 03', 40, 75), it('Payroll', 110, 75), it('1,000.00', 300, 75),
    it('Nov 04', 40, 90), it('Amazon Marketplace', 110, 90), it('-45.10', 300, 90),
    it('order 1234', 110, 101),
    it('Page 1 of 1', 40, 400)
  ];
  assert.deepEqual(D.rowsFromTextItems([page]), [
    ['Date', 'Description', 'Amount'],
    ['Nov 03', 'Payroll', '1,000.00'],
    ['Nov 04', 'Amazon Marketplace order 1234', '-45.10']
  ]);
});

test('repeated headers on later pages are dropped', () => {
  const pg = (n) => [it('Date', 40, 60), it('Amount', 300, 60), it('Nov 0' + n, 40, 75), it(n + '.00', 300, 75)];
  assert.deepEqual(D.rowsFromTextItems([pg(1), pg(2)]), [['Date', 'Amount'], ['Nov 01', '1.00'], ['Nov 02', '2.00']]);
});

test('dates without a year get the statement year', () => {
  const r = D.addMissingYears([['Date', 'Amt'], ['Nov 03', '1'], ['11/04', '2'], ['2026-11-05', '3']], 'Statement period Nov 1, 2026 to Nov 30, 2026');
  assert.equal(r.year, 2026);
  assert.deepEqual(r.rows.map((x) => x[0]), ['Date', 'Nov 03, 2026', '11/04/2026', '2026-11-05']);
  const dj = D.addMissingYears([['Dec 30', '1'], ['Jan 02', '2']], 'Dec 15, 2026 - Jan 14, 2027');
  assert.deepEqual(dj.rows.map((x) => x[0]), ['Dec 30, 2026', 'Jan 02, 2027']);
});

test('Word table is read, with wrapped cell text joined', async () => {
  const d = await D.readDocx(fs.readFileSync(path.join(__dirname, 'fixtures', 'supplier-order.docx')), X);
  assert.equal(d.tableCount, 1, 'one-row signature table ignored');
  assert.deepEqual(d.rows[2], ['Café Mug (dishwasher safe)', 'mug-02', '$12.50', '30']);
});

test('file kinds are recognised', () => {
  const b = (...a) => new Uint8Array([...a, 0, 0, 0, 0]);
  assert.equal(D.kind(b(0x25, 0x50, 0x44, 0x46), 'x.pdf'), 'pdf');
  assert.equal(D.kind(b(0xff, 0xd8, 0xff), 'IMG_1.jpg'), 'image');
  assert.equal(D.kind(b(1), 'IMG_2.HEIC'), 'image');
  assert.equal(D.kind(b(0x50, 0x4b, 3, 4), 'list.docx'), 'docx');
  assert.equal(D.kind(b(0xd0, 0xcf), 'old.doc'), 'otherdoc');
  assert.equal(D.kind(b(0x50, 0x4b, 3, 4), 'book.xlsx'), null);
});

test('Word: merged title row and a table nested inside a cell', async () => {
  const d = await D.readDocx(fs.readFileSync(path.join(__dirname, 'fixtures', 'merged-title.docx')), X);
  assert.deepEqual(d.rows[1], ['Product Name', 'Item SKU', 'Retail Price', 'Qty On Hand']);
  assert.deepEqual(d.rows[2], ['Black Sunglasses polarized', 'bs 001', '$24.99', '1,200']);
});
