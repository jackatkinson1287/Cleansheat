// Every problem shown to people must explain what happened, the problem, what we changed and how to fix it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const M = require('../assets/messages.js');
const C = require('../assets/cleaner.js');

test('every catalog entry has a title and what happened; problems have all four parts', () => {
  for (const [re, fn] of M.CATALOG) {
    for (const n of ['1', '3']) {
      const y = fn([null, n, 'USD, EUR', 'A1, B2'], '');
      assert.ok(y.title && y.happened, 'missing title/happened for ' + re);
      if (y.fix) assert.ok(y.problem, 'missing problem for ' + re);
    }
  }
});

test('every warning the cleaner can produce is explained (no raw fallback)', () => {
  const inputs = [
    ['', 'quickbooks'], ['Date,Description,Amount', 'quickbooks'],
    ['Date,Description,Amount\n01/03/2026,"never closed,-1\n01/04/2026,ok,2\n', 'quickbooks'],
    ['Date,Description,Amount\n01/03/2026,a,b,c,-1\n', 'quickbooks'],
    ['Date,Description,Amount\nsoon,x,-1\n01/04/2026,ok,abc\n', 'quickbooks'],
    ['Foo,Bar\n1,2\n', 'quickbooks'],
    ['Date,Description,Amount,Currency\n01/03/2026,a,-1,USD\n01/04/2026,b,2,EUR\n', 'quickbooks'],
    ['SKU,Price,Qty\nA,abc,1.5\nA,2,3\n', 'shopify'],
    ['Title,Image\nMug,C:\\photos\\mug.jpg\n', 'shopify', { extras: true }],
  ];
  const seen = new Set();
  for (const [t, preset, more] of inputs) for (const w of C.cleanCsv(t, Object.assign({ preset }, more)).stats.warnings) seen.add(w);
  assert.ok(seen.size >= 9, 'expected a spread of warnings, got ' + seen.size);
  for (const w of seen) {
    const x = M.explain(w);
    assert.ok(x.title, 'no explanation for: ' + w);
    assert.ok(x.happened && x.problem && x.did && x.fix, 'incomplete explanation for: ' + w);
  }
});

test('every error message in the app is explained', () => {
  const src = fs.readFileSync(__dirname + '/../assets/app.js', 'utf8');
  const msgs = [...src.matchAll(/showError\('([^']+)'/g)].map((m) => m[1].replace(/\\'/g, "'"));
  assert.ok(msgs.length >= 10);
  for (const msg of msgs) {
    const x = M.explain(msg);
    assert.ok(x.title && x.happened && x.problem && x.did && x.fix, 'not explained: ' + msg);
  }
});
