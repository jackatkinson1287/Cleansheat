const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../assets/cleaner.js');
const O = require('../assets/order.js');
const clean = (rows, head = 'Date,Description,Amount,Balance') => C.cleanCsv([head].concat(rows).join('\n'), { preset: 'quickbooks', dedupe: false, dateFormat: 'MDY' });
const names = (r) => r.rows.map((x) => x[1].toUpperCase());

test('a newest-first file is turned around, same-day payments included', () => {
  const r = clean(['03/03/2026,D,-5,85', '03/02/2026,C,-4,90', '03/02/2026,B,-3,94', '03/01/2026,A,-3,97']);
  assert.equal(O.newestFirst(r, 'MDY'), true);
  assert.equal(O.sort(r, 'MDY', { backwards: true }), true);
  assert.deepEqual(names(r), ['A', 'B', 'C', 'D']);
  assert.deepEqual(r.amounts, [-3, -3, -4, -5]);
  assert.deepEqual(r.balances, [97, 94, 90, 85]);
  assert.deepEqual(r.items.map((x) => x.amount), r.amounts);
  assert.deepEqual(r.sources.map((x) => x.toUpperCase()), names(r));
  assert.deepEqual(r.csv.trim().split(/\r?\n/).slice(1).map((l) => l.split(',')[0]), ['03/01/2026', '03/02/2026', '03/02/2026', '03/03/2026']);
});
test('an oldest-first file is left alone, and one day is read from its balance', () => {
  assert.equal(O.newestFirst(clean(['03/01/2026,A,-3,97', '03/02/2026,B,-3,94', '03/03/2026,C,-4,90']), 'MDY'), false);
  assert.equal(O.newestFirst(clean(['03/01/2026,C,-4,90', '03/01/2026,B,-3,94', '03/01/2026,A,-3,97']), 'MDY'), true);
  assert.equal(O.newestFirst(clean(['03/01/2026,A,-3,97', '03/01/2026,B,-3,94', '03/01/2026,C,-4,90']), 'MDY'), false);
});
test('days before months are read the right way round', () => {
  const r = C.cleanCsv('Date,Description,Amount\n13/02/2026,B,-1\n05/02/2026,A,-2\n28/01/2026,Z,-3', { preset: 'quickbooks', dateFormat: 'DMY' });
  assert.equal(O.newestFirst(r, 'DMY'), true);
  O.sort(r, 'DMY', { backwards: true });
  assert.deepEqual(names(r), ['Z', 'A', 'B']);
});
test('a marked row stays marked after sorting', () => {
  const r = clean(['03/06/2026,F,-6,74', '03/05/2026,E,-9,80', '03/04/2026,D,-5,85', '03/03/2026,C,-4,90', '03/02/2026,B,-3,94', '03/01/2026,A,-3,97']);
  const bad = r.stats.balanceCheck.bad.map((i) => r.rows[i][1]);
  assert.equal(bad.length, 1);
  O.sort(r, 'MDY', { backwards: true });
  assert.deepEqual(r.stats.balanceCheck.bad.map((i) => r.rows[i][1]), bad);
  assert.deepEqual(O.check(r, r.amounts).bad, r.stats.balanceCheck.bad);
});
test('two accounts are mixed by date but checked apart', () => {
  const r = clean(['03/01/2026,A1,-3,97', '03/03/2026,A2,-4,93', '03/05/2026,A3,-5,88', '03/02/2026,B1,10,510', '03/04/2026,B2,20,530', '03/06/2026,B3,-30,500']);
  const from = [0, 0, 0, 1, 1, 1];
  O.sort(r, 'MDY', { from });
  assert.deepEqual(names(r), ['A1', 'B1', 'A2', 'B2', 'A3', 'B3']);
  assert.deepEqual(from, [0, 1, 0, 1, 0, 1]);
  assert.deepEqual(r.stats.balanceCheck.bad, []);
  assert.equal(r.stats.balanceCheck.ok, 4);
});
test('sorting many rows does not run out of room', () => {
  const n = 150000, day = (i) => { const d = new Date(Date.UTC(2026, 0, 1 + Math.floor(i / 500))); return String(d.getUTCMonth() + 1).padStart(2, '0') + '/' + String(d.getUTCDate()).padStart(2, '0') + '/' + d.getUTCFullYear(); };
  const r = { headers: ['Date', 'Description'], rows: Array.from({ length: n }, (_, i) => [day(n - 1 - i), String(n - 1 - i)]), stats: { lineEnding: '\n' } };
  O.sort(r, 'MDY', { backwards: true });
  assert.ok(r.rows.every((x, i) => x[1] === String(i)));
});
test('accounts too short to check on their own are not called wrong', () => {
  const r = clean(['03/01/2026,A1,-3,97', '03/03/2026,A2,-4,93', '03/02/2026,B1,10,510', '03/04/2026,B2,20,530']);
  r.balances = [97, 93, 510, 530]; r.stats.balanceCheck = { checked: 3, ok: 2, bad: [2], unchecked: 1, reverse: false, sign: 1 };
  O.sort(r, 'MDY', { from: [0, 0, 1, 1] });
  assert.equal(r.stats.balanceCheck, null);
  assert.equal(r.balances, null); // as when a single file can't be checked
});
