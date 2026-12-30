// Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const C = require('../assets/cleaner.js');

const fixture = (name) => C.decodeBytes(fs.readFileSync(path.join(__dirname, 'fixtures', name)));
const lines = (csv) => csv.trim().split(/\r?\n/);

test('parses quoted commas, escaped quotes and newlines inside cells', () => {
  const { rows } = C.parseCSV('a,b\r\n"x, y","say ""hi"""\n"multi\nline",z\n');
  assert.deepEqual(rows, [['a', 'b'], ['x, y', 'say "hi"'], ['multi\nline', 'z']]);
});

test('detects semicolon and tab delimiters', () => {
  assert.equal(C.detectDelimiter('a;b;c\n1;2;3'), ';');
  assert.equal(C.detectDelimiter('a\tb\tc\n1\t2\t3'), '\t');
  assert.equal(C.detectDelimiter('"a;b",c,d\n'), ',');
});

test('serialize round-trips tricky values', () => {
  const rows = [['h1', 'h2'], ['a,b', 'he said "hi"'], ['line\nbreak', ' padded ']];
  assert.deepEqual(C.parseCSV(C.serializeCSV(rows)).rows, rows);
});

test('repairs broken characters from Excel exports', () => {
  assert.equal(C.fixMojibake('Donâ€™t'), 'Don’t');
  assert.equal(C.fixMojibake('CafÃ© Â£5'), 'Café £5');
  assert.equal(C.fixMojibake('Ã  la carte'), 'Ã  la carte'); // not mojibake, left alone
  assert.equal(C.fixMojibake('naïve résumé'), 'naïve résumé');
});

test('decodes Windows-1252 files', () => {
  const { text, encoding } = fixture('qb-uk-debit-credit.csv');
  assert.equal(encoding, 'Windows-1252');
  assert.match(text, /Café Nero/);
});

test('parses money in every common bank format', () => {
  const cases = { '$1,234.56': 1234.56, '(45.00)': -45, '-$12': -12, '$-12': -12, '12.50-': -12.5,
    '10 DR': -10, '10 CR': 10, '1.234,56': 1234.56, '45,20': 45.2, 'USD 9.99': 9.99, '+5': 5, '£3.10': 3.1 };
  for (const [input, want] of Object.entries(cases)) assert.equal(C.parseAmount(input), want, input);
  assert.equal(C.parseAmount(''), null);
  assert.ok(Number.isNaN(C.parseAmount('call us')));
});

test('parses dates in every common format', () => {
  const d = (s, o) => { const p = C.parseDate(s, o || 'MDY'); return p && C.formatDate(p, 'MDY'); };
  assert.equal(d('2026-12-03'), '12/03/2026');
  assert.equal(d('12/3/26'), '12/03/2026');
  assert.equal(d('03/12/2026', 'DMY'), '12/03/2026');
  assert.equal(d('25/12/2026'), '12/25/2026'); // unambiguous day-first
  assert.equal(d('Dec 3, 2026'), '12/03/2026');
  assert.equal(d('3-Dec-26'), '12/03/2026');
  assert.equal(d('TUE 12/01/2026'), '12/01/2026');
  assert.equal(d('2026-12-03T14:22:00Z'), '12/03/2026');
  assert.equal(d('12/03/2026 2:15 PM'), '12/03/2026');
  assert.equal(d('20261203'), '12/03/2026');
  assert.equal(d('46000'), '12/09/2025'); // Excel serial
  assert.equal(d('02/30/2026'), null);
  assert.equal(d('pending'), null);
});

test('Shopify: maps supplier columns to Shopify headers and cleans values', () => {
  const r = C.cleanCsv(fixture('shopify-supplier-messy.csv').text, { preset: 'shopify' });
  assert.deepEqual(r.headers, ['Title', 'SKU', 'Vendor', 'Price', 'Compare-at price', 'Cost per item', 'Inventory quantity', 'Description', 'Product image URL']);
  const out = C.parseCSV(r.csv).rows;
  assert.deepEqual(out[1], ['Black Sunglasses', 'BS-001', 'Sunny Co', '24.99', '1029.00', '9.50', '1200', 'Polarized lenses', 'https://example.com/a.jpg']);
  assert.deepEqual(out[2].slice(0, 7), ['Café Mug', 'MUG-02', 'Brew’s', '12.50', '15.00', '4.00', '30']);
  assert.equal(out[2][7], 'Holds 12oz, dishwasher safe');
  assert.equal(out[3][0], 'Canvas Tote Bag');
  assert.equal(r.stats.duplicatesRemoved, 1);
  assert.equal(r.stats.blankRemoved, 1);
  assert.equal(r.stats.outputRows, 5);
  assert.ok(r.stats.warnings.some((w) => /1 price is not a number/.test(w)));
  assert.ok(r.stats.warnings.some((w) => /TOTE-3/.test(w)));
  assert.ok(!r.csv.includes('\r'), 'Shopify wants LF line endings');
  assert.ok(!r.csv.startsWith('﻿'));
});

test('Shopify: an existing Shopify export keeps its headers', () => {
  const r = C.cleanCsv(fixture('shopify-legacy-export.csv').text, { preset: 'shopify' });
  assert.equal(r.headers.join(','), 'Handle,Title,Body (HTML),Vendor,Option1 Name,Option1 Value,Variant SKU,Variant Price,Variant Inventory Qty');
  assert.deepEqual(r.rows.map((x) => x[0]), ['black-tee', 'black-tee']);
  assert.deepEqual(r.rows.map((x) => x[7]), ['20.00', '20.00']);
});

test('Shopify: warns when there is no title column', () => {
  const r = C.cleanCsv('sku,price\nA1,5\n', { preset: 'shopify' });
  assert.ok(r.stats.warnings.some((w) => /Title/.test(w)));
});

test('QuickBooks: Chase-style export becomes Date, Description, Amount', () => {
  const r = C.cleanCsv(fixture('qb-chase-style.csv').text, { preset: 'quickbooks' });
  assert.deepEqual(lines(r.csv), [
    'Date,Description,Amount',
    '12/03/2026,AMAZON MKTPL*AB12CD,-45.10',
    '12/04/2026,SHOPIFY PAYOUT,1250.00',
    '12/05/2026,Office Depot #123,-19.99'
  ]);
  assert.ok(r.csv.includes('\r\n'), 'QuickBooks gets Windows line endings');
  assert.equal(r.stats.duplicatesRemoved, 1);
});

test('QuickBooks: skips summary block, unifies mixed dates and amount styles', () => {
  const r = C.cleanCsv(fixture('qb-summary-block.csv').text, { preset: 'quickbooks' });
  assert.deepEqual(lines(r.csv), [
    'Date,Description,Amount',
    '11/03/2026,Payroll,1000.00',
    '11/04/2026,Rent,-2000.00',
    '11/05/2026,Coffee shop,-4.50',
    '12/09/2025,Excel serial date row,-10.00'
  ]);
  assert.ok(r.stats.notes.some((n) => /Skipped 4/.test(n)));
  assert.equal(r.stats.warnings.length, 0);
});

test('QuickBooks: UK day-first, debit/credit columns, semicolons, Windows-1252', () => {
  const text = fixture('qb-uk-debit-credit.csv').text;
  const three = C.cleanCsv(text, { preset: 'quickbooks' });
  assert.deepEqual(lines(three.csv), [
    'Date,Description,Amount',
    '12/03/2026,Tesco – groceries,-45.20',
    '12/15/2026,Salary,2500.00',
    '12/20/2026,Café Nero,-3.10'
  ]);
  const four = C.cleanCsv(text, { preset: 'quickbooks', qbLayout: '4', dateFormat: 'DMY' });
  assert.deepEqual(lines(four.csv), [
    'Date,Description,Credit,Debit',
    '03/12/2026,Tesco – groceries,,45.20',
    '15/12/2026,Salary,2500.00,',
    '20/12/2026,Café Nero,,3.10'
  ]);
});

test('QuickBooks: keeps extra columns when asked and flags unreadable values', () => {
  const r = C.cleanCsv('Date,Memo,Amount,Category\nsoon,Lunch,abc,Meals\n2026-01-02,Taxi,7,Travel\n', { preset: 'quickbooks', qbOnly: false });
  assert.deepEqual(r.headers, ['Date', 'Description', 'Amount', 'Category']);
  assert.deepEqual(r.rows[0], ['soon', 'Lunch', 'abc', 'Meals']);
  assert.deepEqual(r.rows[1], ['01/02/2026', 'Taxi', '7.00', 'Travel']);
  assert.equal(r.stats.warnings.length, 2);
});

test('QuickBooks: warns when required columns are missing', () => {
  const r = C.cleanCsv('Foo,Bar\n1,2\n', { preset: 'quickbooks' });
  assert.equal(r.stats.warnings.length, 3);
});

test('General: trims, strips invisible characters, dedupes and drops blank rows', () => {
  const r = C.cleanCsv('﻿ Name , Email \n Ann  Lee ,ann@x.com​\n,\nAnn Lee,ann@x.com\n', { preset: 'general' });
  assert.deepEqual(lines(r.csv), ['Name,Email', 'Ann Lee,ann@x.com']);
  assert.equal(r.stats.duplicatesRemoved, 1);
  assert.equal(r.stats.blankRemoved, 1);
});

test('General: options can be turned off', () => {
  const r = C.cleanCsv('a\nx\nx\n\n', { preset: 'general', dedupe: false, dropEmpty: false });
  assert.equal(r.stats.outputRows, 3);
});

test('warns about rows with more values than headers', () => {
  const r = C.cleanCsv('name,colour\nWidget,red,blue\n', { preset: 'general' });
  assert.ok(r.stats.warnings.some((w) => /more values than there are headers/.test(w)));
  // A number split by its thousands comma is put back together instead.
  const j = C.cleanCsv('name,price\nWidget,1,000\n', { preset: 'general' });
  assert.deepEqual(j.rows, [['Widget', '1,000']]);
  assert.deepEqual(j.stats.warnings, []);
});

test('handles an empty file', () => {
  const r = C.cleanCsv('', { preset: 'general' });
  assert.equal(r.csv, '');
  assert.ok(r.stats.warnings.length);
});

test('handles a large file quickly', () => {
  let csv = 'Date,Description,Amount\n';
  for (let i = 0; i < 50000; i++) csv += `2026-01-${String((i % 28) + 1).padStart(2, '0')},Item ${i},"$${i},000.00"\n`;
  const t = Date.now();
  const r = C.cleanCsv(csv, { preset: 'quickbooks' });
  assert.equal(r.stats.outputRows, 50000);
  assert.ok(Date.now() - t < 5000, 'took ' + (Date.now() - t) + 'ms');
});

const pick = (c) => ({ checked: c.checked, ok: c.ok, bad: c.bad, unchecked: c.unchecked });

test('running balance proves every amount, and flags the one that does not add up', () => {
  const good = 'Date,Description,Amount,Balance\n10/01/2026,Opening balance,,1000.00\n10/02/2026,COFFEE,-4.50,995.50\n10/02/2026,COFFEE,-4.50,991.00\n10/03/2026,PAYROLL,1200.00,2191.00\n10/04/2026,RENT,-900.00,1291.00\n';
  const r = C.cleanCsv(good, { preset: 'quickbooks' });
  assert.equal(r.rows.length, 4, 'two identical coffees on one day are both kept');
  assert.equal(r.stats.duplicatesRemoved, 0);
  assert.deepEqual(pick(r.stats.balanceCheck), { checked: 4, ok: 4, bad: [], unchecked: 0 }, 'opening balance lets the first row be checked too');

  const misread = good.replace('1200.00,2191', '1290.00,2191');
  const m = C.cleanCsv(misread, { preset: 'quickbooks' });
  assert.deepEqual(m.stats.balanceCheck.bad, [2]);

  // Re-check after the person fixes the cell in the preview.
  m.rows[2][2] = '1200.00';
  const again = C.checkBalances(m.rows.map((x) => C.parseAmount(x[2])), m.balances, m.opening);
  assert.deepEqual(again.bad, []);
});

test('balance check works newest-first, with debit/credit columns, and with balances only at day end', () => {
  const newestFirst = 'Date,Details,Debit,Credit,Balance\n10/05/2026,RENT,900.00,,1291.00\n10/04/2026,PAYROLL,,1200.00,2191.00\n10/03/2026,FUEL,60.00,,991.00\n10/02/2026,GROCERY,49.00,,1051.00\n';
  const r = C.cleanCsv(newestFirst, { preset: 'quickbooks' });
  assert.deepEqual(r.stats.balanceCheck.bad, []);
  assert.equal(r.stats.balanceCheck.ok, 3);

  const dayEnd = 'Date,Description,Amount,Balance\n10/01/2026,A,-10.00,90.00\n10/02/2026,B,-5.00,\n10/02/2026,C,-5.00,80.00\n10/03/2026,D,20.00,100.00\n';
  const d = C.cleanCsv(dayEnd, { preset: 'quickbooks' });
  assert.deepEqual(pick(d.stats.balanceCheck), { checked: 3, ok: 3, bad: [], unchecked: 1 });

  const none = C.cleanCsv('Date,Description,Amount\n10/01/2026,A,-10.00\n', { preset: 'quickbooks' });
  assert.equal(none.stats.balanceCheck, null);
});

test('a one-digit misread is corrected from the balances, a misread balance is tolerated', () => {
  const csv = 'Date,Description,Amount,Balance\n10/01/2026,A,-10.00,90.00\n10/02/2026,B,-25.00,65.00\n10/03/2026,C,-5.00,60.00\n10/04/2026,D,20.00,80.00\n10/05/2026,E,-12.50,67.50\n10/06/2026,F,100.00,167.50\n10/07/2026,G,-7.25,160.25\n';
  const misread = csv.replace('B,-25.00', 'B,-28.00');
  assert.deepEqual(C.cleanCsv(misread, { preset: 'quickbooks' }).stats.balanceCheck.bad, [1], 'flagged without repair');
  const r = C.cleanCsv(misread, { preset: 'quickbooks', repairAmounts: true });
  assert.deepEqual(r.stats.repaired, [{ row: 1, from: -28, to: -25 }]);
  assert.equal(r.rows[1][2], '-25.00');
  assert.deepEqual(r.stats.balanceCheck.bad, []);
  // Not a one-digit slip: left alone and flagged.
  const far = C.cleanCsv(csv.replace('B,-25.00', 'B,-31.00'), { preset: 'quickbooks', repairAmounts: true });
  assert.deepEqual(far.stats.repaired || [], []);
  assert.deepEqual(far.stats.balanceCheck.bad, [1]);
  // A misread balance (65 read as 85) doesn't condemn the amounts around it.
  const bal = C.cleanCsv(csv.replace('-25.00,65.00', '-25.00,85.00'), { preset: 'quickbooks', repairAmounts: true });
  assert.deepEqual(bal.stats.repaired || [], []);
  assert.deepEqual(bal.stats.balanceCheck.bad, []);
});

test('General: title lines above the column names are skipped, and said so', () => {
  const r = C.cleanCsv('ACME CREDIT UNION - Account Statement\nAccount,1234\nDate,Description,Debit,Credit,Balance\n09/01/2026,Coffee,4.50,,100\n09/02/2026,Pay,,50,150\n', { preset: 'general' });
  assert.deepEqual(r.headers, ['Date', 'Description', 'Debit', 'Credit', 'Balance']);
  assert.equal(r.rows.length, 2);
  assert.ok(r.stats.notes.some((n) => /^Skipped 2 title lines.*ACME CREDIT UNION/.test(n)));
});

test('General: when the column names aren’t clear, every line is kept and a warning says so', () => {
  const r = C.cleanCsv('Name,,\nAnn,Lee,Paris\nBob,Ray,Rome\n', { preset: 'general' });
  assert.equal(r.rows.length, 2);
  assert.ok(r.stats.warnings.some((w) => /^The first line, “Name”, was used as the column names/.test(w)));
  const plain = C.cleanCsv('Name,Email,City\nAnn,a@x.com,Paris\n', { preset: 'general' });
  assert.deepEqual([plain.stats.warnings, plain.headers], [[], ['Name', 'Email', 'City']]);
});
