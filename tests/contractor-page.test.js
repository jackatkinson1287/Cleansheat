// The 1099 page: its dates, amounts and example must match what the tool itself says.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const X = require('../assets/contractors.js');
const ROOT = path.join(__dirname, '..');
const URL_1099 = '/tools/1099-contractor-totals-from-bank-statements/';
const page = fs.readFileSync(path.join(ROOT, URL_1099, 'index.html'), 'utf8');
const pay = (date, amount, source) => ({ date, amount, source, name: source, category: 'Uncategorized' });

test('the page gives the same amounts and due date as the tool', () => {
  assert.equal(X.dollars(X.limit(2026)), '$2,000');
  assert.equal(X.dollars(X.limit(2025)), '$600');
  assert.equal(X.due(2026), 'February 1, 2027');
  for (const s of ['$2,000 or more', '$600', 'February 1, 2027']) assert.ok(page.includes(s), s);
});

test('the example on the page is what the tool works out', () => {
  const { years: [y] } = X.build([
    pay('03/04/2026', -1400, 'ZELLE TO SAMS PLUMBING'), pay('06/10/2026', -1300, "Zelle payment to Sam's Plumbing LLC"), pay('10/02/2026', -1500, 'WIRE TO SAMS PLUMBING REF 8841'),
    pay('05/01/2026', -600, 'ZELLE TO MARIA LOPEZ'), pay('08/01/2026', -550, 'ZELLE TO MARIA LOPEZ'),
    pay('09/01/2026', -3000, 'PAYPAL JOE BAKER')
  ], 'MDY');
  const row = (re) => y.people.find((p) => re.test(p.name));
  const sam = row(/sam/i), maria = row(/maria/i), joe = row(/joe/i);
  assert.deepEqual([sam.count, sam.cents, X.note(sam, 2026)], [3, 420000, 'Likely needs a 1099']);
  assert.deepEqual([maria.count, maria.cents, X.note(maria, 2026)], [2, 115000, 'Under $2,000']);
  assert.deepEqual([joe.cents, joe.elsewhere], [0, 300000], 'PayPal is shown but not counted');
  assert.match(page, /Sam(?:'|&#39;)s Plumbing<\/th><td>3<\/td><td>\$4,200<\/td><td>Likely needs a 1099/);
  assert.match(page, /Maria Lopez<\/th><td>2<\/td><td>\$1,150<\/td><td>Under \$2,000/);
});

test('the page says what the tool does not do, and the home page links to it', () => {
  assert.match(page, /doesn't fill in or file 1099 forms/);
  assert.match(page, /not tax advice/);
  assert.match(page, /<strong>Pro<\/strong>/);
  const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const faq = /<details><summary>[^<]*1099 forms\?<\/summary>[\s\S]*?<\/details>/.exec(home)[0];
  const foot = /<nav class="foot-links" aria-label="Popular guides">[\s\S]*?<\/nav>/.exec(home)[0];
  assert.ok(faq.includes(URL_1099), 'FAQ link');
  assert.ok(foot.includes(URL_1099), 'footer link');
});
