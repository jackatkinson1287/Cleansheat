// Thousands of randomly messed-up bank exports (date styles, amount styles, delimiters, quoting,
// title lines, totals, balances, BOM, CRLF). Every row's date, amount and description must match.
const test = require('node:test');
const assert = require('node:assert/strict');
const { run } = require('./fuzz-gen.js');
const C = require('../assets/cleaner.js');

for (const seed of [1, 2, 3, 4]) {
  test('fuzz: 1,500 random bank exports, seed ' + seed, () => {
    const fails = run(seed, 1500);
    assert.deepEqual(Object.fromEntries(Object.entries(fails).map(([k, v]) => [k, v.length + ' e.g. ' + JSON.stringify(v[0]).slice(0, 300)])), {});
  });
}

test('break-it: garbage and extreme input never crashes', () => {
  const inputs = ['', '   \n  \n', 'Date,Description,Amount', String.fromCharCode(...Array.from({ length: 3000 }, (_, i) => (i * 7919) % 256)),
    'Date,Description,Amount\n01/03/2026,' + 'x'.repeat(500000) + ',-1\n', Array.from({ length: 3 }, () => Array.from({ length: 3000 }, (_, i) => 'c' + i).join(',')).join('\n'),
    '{"a":1}', '<html><table><tr><td>x</td></tr></table></html>', ('01/03/2026,Coffee,-4.50\n').repeat(200000)];
  for (const t of inputs) for (const preset of ['quickbooks', 'shopify', 'general']) assert.doesNotThrow(() => C.cleanCsv(t, { preset }));
});

test('a quote mark that never closes does not swallow the rest of the file', () => {
  const r = C.cleanCsv('Date,Description,Amount\n01/03/2026,"never closed,-1\n01/04/2026,ok,2\n', { preset: 'quickbooks' });
  assert.equal(r.rows.length, 2);
  assert.equal(r.rows[1][2], '2.00');
  assert.ok(r.stats.warnings.some((w) => /never closed/.test(w)));
});

test('cells that look like spreadsheet formulas are defused, negative amounts are not', () => {
  const r = C.cleanCsv('Date,Description,Amount\n01/03/2026,"=HYPERLINK(""http://x"",""a"")",-4.50\n01/04/2026,@SUM(A1),-$2.00\n', { preset: 'quickbooks' });
  assert.equal(r.rows[0][1], "'=HYPERLINK(\"http://x\",\"a\")");
  assert.equal(r.rows[1][1], "'@SUM(A1)");
  assert.equal(r.rows[0][2], '-4.50');
  assert.equal(r.rows[1][2], '-2.00');
});

test('UTF-16 files from Excel "Unicode Text" are read, with or without a BOM', () => {
  const base = 'Date\tDescription\tAmount\n01/03/2026\tCafé Olé\t-4.50\n';
  for (const b of [Buffer.concat([Buffer.from([0xFF, 0xFE]), Buffer.from(base, 'utf16le')]), Buffer.from(base, 'utf16le')]) {
    const d = C.decodeBytes(new Uint8Array(b));
    assert.equal(d.encoding, 'UTF-16');
    assert.deepEqual(C.cleanCsv(d.text, { preset: 'quickbooks' }).rows, [['01/03/2026', 'Café Olé', '-4.50']]);
  }
});

test('a title line above a semicolon or tab file does not hide the real delimiter', () => {
  for (const d of [';', '\t']) {
    const r = C.cleanCsv(['Account Statement', 'Account: ****1234', '', ['Date', 'Description', 'Amount'].join(d), ['03.05.2025', 'RENT, UNIT 4', '-950,00'].join(d)].join('\n'), { preset: 'quickbooks' });
    assert.deepEqual(r.rows, [['05/03/2025', 'RENT, UNIT 4', '-950.00']]);
  }
});

test('all-ambiguous dates pick the reading that spans days, not months', () => {
  const r = C.cleanCsv('Date,Description,Amount\n4-3-2025,a,1\n4-5-2025,b,2\n4-8-2025,c,3\n', { preset: 'quickbooks' });
  assert.deepEqual(r.rows.map((x) => x[0]), ['04/03/2025', '04/05/2025', '04/08/2025']);
});
