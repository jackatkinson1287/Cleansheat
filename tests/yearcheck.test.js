// The year check: missing months and balances that don't meet, from cleaned statements.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../assets/cleaner.js');
const Y = require('../assets/yearcheck.js');

// A year of statements that really join up. Each month has three transactions.
function year(opts = {}) {
  let bal = 100000;
  return Array.from({ length: 12 }, (_, m) => {
    const mm = String(m + 1).padStart(2, '0');
    const rows = [[3, 'Client payment', 50000 + m * 137], [11, 'Rent', -40000], [27, 'Hosting', -1999 - m]].map(([d, t, a]) => { bal += a; return [`${mm}/${String(d).padStart(2, '0')}/2026`, t, (a / 100).toFixed(2), (bal / 100).toFixed(2)]; });
    if (opts.reverse) rows.reverse();
    return { name: `m${mm}.csv`, text: 'Date,Description,Amount,Balance\n' + rows.map((r) => r.join(',')).join('\n') };
  });
}
const clean = (files, dateFormat = 'MDY') => files.map((f) => ({ name: f.name, result: C.cleanCsv(f.text, { preset: 'quickbooks', dateFormat, dedupe: false }) }));
const run = (files, period, f) => Y.check(clean(files, f), f || 'MDY', period);
const kinds = (r) => r.problems.map((p) => p.kind);

test('a complete year has nothing to check, in any file order, row order or date style', () => {
  for (const files of [year(), year().reverse(), year({ reverse: true })]) {
    for (const f of ['MDY', 'DMY']) {
      const r = run(files, null, f);
      assert.deepEqual(r.problems, []);
      assert.deepEqual([r.months.length, r.joins, r.joined], [12, 11, 11]);
      assert.equal(Y.headline(r), 'Every month is here and every balance matches');
    }
  }
});

test('a missing month is named, with the difference in balance', () => {
  const r = run(year().filter((_, i) => i !== 6));
  assert.deepEqual(kinds(r), ['missing', 'break']);
  assert.equal(r.months[6].status, 'missing');
  assert.equal(Y.explain(r.problems[0]).title, 'July 2026: no transactions found');
  assert.equal(r.problems[1].difference, 50000 + 6 * 137 - 40000 - 1999 - 6);
  assert.match(Y.explain(r.problems[1]).text, /^m06\.csv ends at .* but m08\.csv starts at .*, a difference of 88\.17\./);
});

test('a missing first or last month shows once the period is set', () => {
  const files = year().slice(1, 11), jan = 2026 * 12;
  assert.deepEqual(kinds(run(files)), []);
  const r = run(files, { from: jan, to: jan + 11 });
  assert.deepEqual(r.problems.map((p) => [p.kind, p.from - jan, p.to - jan]), [['missing', 0, 0], ['missing', 11, 11]]);
});

test('a quiet month whose balance carries over is not missing', () => {
  const files = [{ name: 'a', text: 'Date,Description,Amount,Balance\n01/05/2026,A,10,110\n01/20/2026,B,5,115' }, { name: 'b', text: 'Date,Description,Amount,Balance\n03/05/2026,C,-15,100\n03/09/2026,D,1,101' }].map((f) => ({ ...f, text: f.text + (f.name === 'a' ? '\n01/21/2026,E,1,116' : '\n03/10/2026,F,1,102') }));
  files[1].text = files[1].text.replace('-15,100', '-16,100');
  const r = run(files);
  assert.deepEqual([kinds(r), r.months.map((m) => m.status)], [[], ['ok', 'quiet', 'ok']]);
});

test('a gap between mid-month statements is caught though every month has transactions', () => {
  const s = (name, rows) => ({ name, text: 'Date,Description,Amount,Balance\n' + rows.join('\n') });
  const r = run([s('a', ['01/15/2026,A,10,110', '01/30/2026,B,10,120', '02/13/2026,C,10,130']), s('c', ['03/15/2026,E,10,210', '03/30/2026,F,10,220', '04/10/2026,G,10,230'])]);
  assert.deepEqual(kinds(r), ['break']);
  assert.deepEqual(r.months.map((m) => m.status), ['ok', 'check', 'check', 'ok']);
  assert.equal(r.problems[0].difference, 7000);
});

test('credit cards, where spending raises the balance', () => {
  const s = (name, rows) => ({ name, text: 'Date,Description,Amount,Balance\n' + rows.join('\n') });
  const a = s('a', ['01/02/2026,Shop,-20.00,120.00', '01/09/2026,Fuel,-30.00,150.00', '01/20/2026,Payment,100.00,50.00']);
  const b = s('b', ['02/02/2026,Shop,-25.00,75.00', '02/09/2026,Fuel,-5.00,80.00', '02/11/2026,Fuel,-5.00,85.00']);
  assert.deepEqual(kinds(run([a, b])), []);
});

test('copies, overlaps, unreadable files and a file inside another', () => {
  const y = year();
  assert.deepEqual(kinds(run([...y, { name: 'copy.csv', text: y[2].text }])), ['copy']);
  const half = { name: 'feb-again.csv', text: y[1].text.split('\n').slice(0, 3).join('\n') };
  const r = run([...y, half]);
  assert.deepEqual(kinds(r), ['overlap'], 'the statement after it still joins on to the full one');
  const u = run([...y, { name: 'x.csv', text: 'Date,Description,Amount\nsoon,Thing,5' }]);
  assert.deepEqual(kinds(u), ['unread']);
  assert.equal(run([{ name: 'x', text: 'Date,Description,Amount\nsoon,Thing,5' }]).from, null);
});

test('without printed balances it never claims the balances match', () => {
  const files = year().map((f) => ({ name: f.name, text: f.text.split('\n').map((l) => l.split(',').slice(0, 3).join(',')).join('\n') }));
  const r = run(files);
  assert.deepEqual(kinds(r), []);
  assert.equal(Y.headline(r), 'Every month has transactions');
  assert.match(Y.report(r, '', 'today'), /11 of 11 joins between statements couldn’t be proven/);
});

test('opening and closing lines are used when there is no balance column', () => {
  const s = (name, open, rows, close) => ({ name, text: `Date,Description,Amount\n,Opening balance,${open}\n${rows.join('\n')}\n,Closing balance,${close}` });
  const a = s('a', '100.00', ['01/02/2026,A,10.00', '01/12/2026,B,-5.00'], '105.00');
  assert.deepEqual(kinds(run([a, s('b', '105.00', ['02/02/2026,A,10.00', '02/03/2026,C,1.00'], '116.00')])), []);
  assert.deepEqual(kinds(run([a, s('b', '105.00', ['02/02/2026,A,10.00', '02/03/2026,C,1.00'], '126.00')])), ['inside']);
});

test('the report escapes names and lists every statement', () => {
  const files = year(); files[0].name = '<img src=x>.csv';
  const html = Y.report(run(files), 'Smith & <b>Co</b>', '1 January 2027');
  assert.ok(!html.includes('<img') && !html.includes('<b>Co'));
  assert.ok(html.includes('Smith &amp; &lt;b&gt;Co'));
  assert.equal((html.match(/<tr><td>/g) || []).length, 12);
});
