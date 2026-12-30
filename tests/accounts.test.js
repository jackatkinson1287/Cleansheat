// Customer accounts in the Worker, against a pretend Stripe, database and mailbox.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mockStripe, PRODUCT } = require('./stripe-mock.js');
const { mockAccounts } = require('./accounts-mock.js');

const SITE = 'https://site.example', PW = 'correct horse', EMAIL = 'pat@example.com';
async function setup(extra = {}) {
  const { default: worker } = await import('../worker/index.mjs');
  const stripe = mockStripe(), acc = mockAccounts();
  const env = { STRIPE_KEY: 'rk_test', STRIPE_PRODUCT: PRODUCT, MANAGE_URL: '', STRIPE_FETCH: stripe.fetch, ...acc.env, ...extra };
  // Each browser keeps its own cookies.
  const browser = () => {
    const jar = {};
    return async (path, body, headers = {}) => {
      const waits = [];
      const h = { Cookie: Object.entries(jar).map((c) => c.join('=')).join('; '), ...headers };
      const r = await worker.fetch(new Request(SITE + '/api/' + path, body === undefined ? { headers: h } : { method: 'POST', headers: { Origin: SITE, ...h }, body: JSON.stringify(body) }), env, { waitUntil: (p) => waits.push(p) });
      await Promise.all(waits);
      for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); if (/Max-Age=0/.test(c)) delete jar[k]; else jar[k] = v; }
      return { status: r.status, set: r.headers.getSetCookie(), ...(await r.json()) };
    };
  };
  const signUp = async (call, email = EMAIL, password = PW) => {
    const { ticket } = await call('account/signup', { email, password });
    return call('account/verify', { ticket, code: acc.code(email) });
  };
  return { stripe, env, acc, browser, signUp };
}

test('sign up, confirm by email, sign out, sign in elsewhere', async () => {
  const { acc, browser } = await setup();
  const a = browser();
  assert.deepEqual((({ enabled, email }) => ({ enabled, email }))(await a('account')), { enabled: true, email: null });
  const { ticket } = await a('account/signup', { email: ' New@Example.com', password: PW });
  assert.equal((await a('account')).email, null, 'nothing exists until the code is entered');
  const done = await a('account/verify', { ticket, code: acc.code('new@example.com') });
  assert.equal(done.ok, true);
  assert.equal(done.pro, false);
  assert.match(done.set[0], /^__Host-importoro_session=[\w-]{43}; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/);
  assert.equal((await a('account')).email, 'new@example.com');
  const stored = JSON.stringify(acc.db.prepare('SELECT * FROM users, sessions').all());
  assert.ok(!stored.includes(PW) && !stored.includes(done.set[0].split(/[=;]/)[1]), 'neither the password nor the session is stored readable');
  await a('account/logout', {});
  assert.equal((await a('account')).email, null);
  const b = browser();
  assert.equal((await b('account/login', { email: 'new@example.com', password: 'wrong horse' })).reason, 'no-match');
  assert.equal((await b('account/login', { email: 'nobody@example.com', password: PW })).reason, 'no-match');
  assert.equal((await b('account/login', { email: 'NEW@example.com', password: PW })).ok, true);
});

test('codes: five tries, fifteen minutes, one use, only in the browser that asked', async () => {
  const { acc, browser } = await setup();
  const a = browser();
  const first = await a('account/signup', { email: EMAIL, password: PW });
  const code = acc.code(EMAIL), wrong = code === '000000' ? '111111' : '000000';
  // Someone else signing up with Pat's address can't get Pat to confirm their password.
  const other = await browser()('account/signup', { email: EMAIL, password: 'attacker pw' });
  assert.equal((await a('account/verify', { ticket: first.ticket, code: acc.code(EMAIL) })).reason, 'code-wrong');
  assert.equal((await a('account/verify', { ticket: other.ticket, code })).reason, 'code-wrong');
  for (let i = 0; i < 4; i++) assert.equal((await a('account/verify', { ticket: first.ticket, code: wrong })).reason, 'code-wrong');
  assert.equal((await a('account/verify', { ticket: first.ticket, code })).reason, 'code-expired', 'out of tries');
  const late = await a('account/signup', { email: EMAIL, password: PW });
  acc.db.exec('UPDATE codes SET created = created - 901');
  assert.equal((await a('account/verify', { ticket: late.ticket, code: acc.code(EMAIL) })).reason, 'code-expired');
  const ok = await a('account/signup', { email: EMAIL, password: PW }), c2 = acc.code(EMAIL);
  assert.equal((await a('account/verify', { ticket: ok.ticket, code: c2 })).ok, true);
  assert.equal((await a('account/verify', { ticket: ok.ticket, code: c2 })).reason, 'code-expired');
});

test('answers never reveal who has an account, and codes per address are limited', async () => {
  const { acc, browser, signUp } = await setup();
  await signUp(browser());
  const x = browser();
  const shape = (r) => [r.status, Object.keys(r).sort().join(), r.ticket.length].join();
  assert.equal(shape(await x('account/signup', { email: EMAIL, password: PW })), shape(await x('account/signup', { email: 'free@example.com', password: PW })));
  assert.match(acc.mail.filter((m) => m.to === EMAIL).pop().subject, /already have/);
  for (const m of acc.mail) { // a complete message with a reply address, linking only to our own site
    assert.equal(m.replyTo, m.from.email);
    assert.match(m.html, /^<!DOCTYPE html>[\s\S]+<\/html>$/);
    assert.deepEqual([...new Set((m.html + m.text).match(/https?:\/\/[^\s"<]+/g))], ['https://importoro.com']);
  }
  const sent = acc.mail.length;
  const none = await x('account/reset', { email: 'nobody@example.com' });
  assert.equal(shape(none), shape(await x('account/reset', { email: EMAIL })));
  assert.equal(acc.mail.length, sent + 1, 'only real accounts are emailed');
  for (let i = 0; i < 4; i++) await x('account/reset', { email: 'nobody@example.com' });
  assert.equal((await x('account/reset', { email: 'nobody@example.com' })).reason, 'too-many-codes');
});

test('resetting a password signs out every other browser', async () => {
  const { acc, browser, signUp } = await setup();
  const old = browser(), b = browser();
  await signUp(old);
  const { ticket } = await b('account/reset', { email: EMAIL });
  assert.equal((await b('account/verify', { ticket, code: acc.code(EMAIL), password: 'short' })).reason, 'short');
  assert.equal((await b('account/verify', { ticket, code: acc.code(EMAIL), password: 'brand new pw' })).ok, true);
  assert.equal((await old('account')).email, null);
  assert.equal((await b('account')).email, EMAIL);
  assert.equal((await old('account/login', { email: EMAIL, password: PW })).reason, 'no-match');
});

test('weak passwords and bad emails are refused', async () => {
  const { browser, acc } = await setup();
  const a = browser();
  for (const [password, reason] of [['short', 'short'], ['password123', 'common'], ['aaaaaaaaaa', 'common'], ['12345678', 'common'], [EMAIL, 'common'], ['x'.repeat(201), 'long'], [undefined, 'short'], [{ a: 1 }, 'short']]) {
    assert.equal((await a('account/signup', { email: EMAIL, password })).reason, reason, String(password));
  }
  for (const email of ['', 'nope', 'a b@c.d', '<x>@y.z']) assert.equal((await a('account/signup', { email, password: PW })).reason, 'email');
  assert.equal(acc.mail.length, 0);
});

test('Pro follows the account: by email, by checkout, and across browsers', async () => {
  const { stripe, acc, browser, signUp } = await setup();
  const a = browser();
  assert.equal((await signUp(a)).pro, true, 'the confirmed email matches a paying customer');

  // Paid with one email, then made an account with another in the same browser.
  const b = browser();
  await b('claim', { sessionId: stripe.newCheckout('cus_biz') });
  assert.equal((await signUp(b, 'me@home.example')).pro, true);
  const b2 = browser();
  assert.equal((await b2('account/login', { email: 'me@home.example', password: PW })).pro, true);

  // Signed in first, then paid.
  const c = browser();
  assert.equal((await signUp(c, 'later@home.example')).pro, false);
  await c('claim', { sessionId: stripe.newCheckout('cus_later') });
  const c2 = browser();
  assert.equal((await c2('account/login', { email: 'later@home.example', password: PW })).pro, true);
  stripe.setStatus('cus_later', 'canceled');
  assert.equal((await c2('pro')).pro, false);

  // The same subscription can't be tied to a second account.
  const d = browser();
  await d('claim', { sessionId: stripe.newCheckout('cus_biz') });
  await signUp(d, 'friend@home.example');
  assert.equal((await browser()('account/login', { email: 'friend@home.example', password: PW })).pro, false);

  await a('account/logout', {});
  assert.equal((await a('pro')).pro, false, 'signing out takes Pro with it');
  assert.equal(acc.db.prepare("SELECT customer FROM users WHERE email = 'me@home.example'").get().customer, 'cus_biz');
});

test('signing in works while Stripe is down', async () => {
  const { stripe, browser, signUp } = await setup();
  await signUp(browser());
  stripe.down = true;
  const r = await browser()('account/login', { email: EMAIL, password: PW });
  assert.equal(r.ok, true);
  assert.equal(r.pro, null, 'unknown, not "no"');
});

test('history: one line per file, private to the account, can be cleared', async () => {
  const { acc, browser, signUp } = await setup();
  const a = browser(), b = browser();
  await signUp(a); await signUp(b, 'other@example.com');
  assert.equal((await browser()('account/history')).status, 401);
  await a('account/history', { name: 'march.csv', kind: 'QuickBooks', rows: 42, contents: 'secret' });
  await a('account/history', { name: 'april.csv', kind: 'Xero', rows: 7 });
  assert.equal((await a('account/history', { name: '', kind: 'x', rows: 1 })).reason, 'invalid');
  assert.equal((await a('account/history', { name: 'x', kind: 'x', rows: '1; DROP' })).reason, 'invalid');
  const { items } = await a('account/history');
  assert.deepEqual(items.map(({ name, kind, rows }) => [name, kind, rows]), [['april.csv', 'Xero', 7], ['march.csv', 'QuickBooks', 42]]);
  assert.ok(!JSON.stringify(acc.db.prepare('SELECT * FROM history').all()).includes('secret'));
  assert.deepEqual((await b('account/history')).items, []);
  acc.db.exec("WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 510) INSERT INTO history (user, at, name, kind, rows) SELECT 1, 0, 'f' || i, 'x', 1 FROM n");
  await a('account/history', { name: 'last.csv', kind: 'Xero', rows: 7 });
  assert.equal(acc.db.prepare('SELECT COUNT(*) n FROM history WHERE user = 1').get().n, 500);
  await a('account/history-clear', {});
  assert.deepEqual((await a('account/history')).items, []);
});

test('deleting an account needs the password and removes everything', async () => {
  const { acc, browser, signUp } = await setup();
  const a = browser();
  await signUp(a);
  await a('account/history', { name: 'march.csv', kind: 'QuickBooks', rows: 42 });
  assert.equal((await a('account/delete', { password: 'nope nope' })).reason, 'no-match');
  assert.equal((await a('account/delete', { password: PW })).ok, true);
  for (const t of ['users', 'sessions', 'history', 'codes']) assert.equal(acc.db.prepare('SELECT COUNT(*) n FROM ' + t).get().n, 0, t);
  assert.equal((await a('account')).email, null);
});

test('switched off, other sites, and too many tries', async () => {
  const off = (await setup({ EMAIL: undefined })).browser();
  assert.equal((await off('account')).enabled, false);
  assert.equal((await off('account/signup', { email: EMAIL, password: PW })).status, 503);
  const s = await setup({ LOGIN_LIMIT: { limit: async ({ key }) => ({ success: !key.startsWith('account:') }) } });
  assert.equal((await s.browser()('account/login', { email: EMAIL, password: PW })).status, 429);
  assert.equal((await s.browser()('account/login', { email: EMAIL, password: PW }, { Origin: 'https://evil.example' })).status, 403);
});

test('history can be switched off, and account details come back', async () => {
  const { browser, signUp } = await setup();
  const a = browser();
  await signUp(a);
  const me = await a('account');
  assert.equal(me.keepHistory, true);
  assert.ok(Math.abs(me.since - Date.now() / 1000) < 60);
  assert.equal((await a('account/settings', { keepHistory: 'no' })).reason, 'invalid');
  assert.equal((await a('account/settings', { keepHistory: false })).ok, true);
  await a('account/history', { name: 'march.csv', kind: 'QuickBooks', rows: 42 });
  assert.deepEqual((await a('account/history')).items, [], 'nothing is saved while it is off');
  assert.equal((await a('account')).keepHistory, false);
  assert.equal((await browser()('account/settings', { keepHistory: true })).status, 401);
});

test('plan: when it renews or ends, and nothing about the card', async () => {
  const { stripe, browser, signUp } = await setup();
  const a = browser();
  assert.equal((await a('plan')).pro, false);
  await signUp(a);
  const { set, status, ...first } = await a('plan');
  assert.deepEqual(first, { pro: true, manageUrl: null, renews: null, ends: null, pastDue: false, count: 1 });
  const sub = stripe.customer('cus_pat').subs[0], end = 1800000000;
  sub.items.data[0].current_period_end = end;
  assert.equal((await a('plan')).renews, end);
  sub.cancel_at_period_end = true;
  assert.deepEqual((({ renews, ends }) => ({ renews, ends }))(await a('plan')), { renews: null, ends: end });
  sub.status = 'past_due';
  assert.equal((await a('plan')).pastDue, true);
  sub.status = 'canceled';
  assert.equal((await a('plan')).pro, false);
});
