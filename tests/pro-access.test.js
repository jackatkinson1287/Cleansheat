// The Worker that decides who is Pro, against a pretend Stripe.
const test = require('node:test');
const assert = require('node:assert/strict');
const { mockStripe, PRODUCT } = require('./stripe-mock.js');

const SITE = 'https://site.example';
async function setup(extra = {}) {
  const { default: worker } = await import('../worker/index.mjs');
  const stripe = mockStripe();
  const env = { STRIPE_KEY: 'rk_test', STRIPE_PRODUCT: PRODUCT, MANAGE_URL: '', STRIPE_FETCH: stripe.fetch, ...extra };
  const call = async (path, body, headers = {}) => {
    const r = await worker.fetch(new Request(SITE + '/api/' + path, body === undefined ? { headers } : { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: SITE, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) }), env);
    const set = r.headers.getSetCookie();
    return { status: r.status, body: await r.json(), set, cookie: set.map((c) => c.split(';')[0]).join('; ') };
  };
  return { stripe, env, call };
}

test('paying unlocks the browser, and it stays unlocked while the subscription runs', async () => {
  const { stripe, call } = await setup();
  const r = await call('claim', { sessionId: stripe.newCheckout('cus_a') });
  assert.equal(r.body.pro, true);
  assert.match(r.set[0], /^__Host-importoro_pro=cus_a\..*HttpOnly; Secure; SameSite=Lax$/);
  for (const [status, pro] of [['active', true], ['trialing', true], ['past_due', true], ['unpaid', false], ['canceled', false], ['paused', false], ['incomplete', false]]) {
    stripe.setStatus('cus_a', status);
    const s = await call('pro', undefined, { Cookie: r.cookie });
    assert.equal(s.body.pro, pro, status);
    if (!pro) assert.match(s.set[0], /Max-Age=0/);
  }
  assert.ok(stripe.calls.every((c) => c.method === 'GET'), 'only ever reads from Stripe');
});

test('checkouts that must not unlock Pro', async () => {
  const { stripe, call } = await setup();
  const claim = async (id) => { const r = await call('claim', { sessionId: id }); assert.deepEqual(r.set, []); return r.body; };
  assert.equal((await claim(stripe.newCheckout('cus_1', { payment: 'unpaid' }))).reason, 'unpaid');
  assert.equal((await claim(stripe.newCheckout('cus_2', { state: 'open' }))).reason, 'unpaid');
  assert.equal((await claim(stripe.newCheckout('cus_3', { product: 'prod_other' }))).reason, 'unpaid');
  assert.equal((await claim(stripe.newCheckout('cus_4', { status: 'canceled' }))).reason, 'ended');
  assert.equal((await claim(stripe.newCheckout('cus_5', { ageSeconds: 3700 }))).reason, 'expired');
  assert.equal((await claim('cs_live_doesnotexist')).reason, 'invalid');
  assert.equal((await claim('../customers')).reason, 'invalid');
});

test('logging in on another device', async () => {
  const { stripe, call } = await setup();
  stripe.addCustomer('cus_link', { email: 'link@example.com', type: 'link', prefix: 'ZX98YU76' });
  stripe.addCustomer('cus_gone', { email: 'gone@example.com', status: 'canceled' });
  stripe.addCustomer('cus_pat_old', { status: 'canceled', last4: '9999' });
  const login = async (email, proof) => (await call('login', { email, proof })).body;
  assert.equal((await login(' Pat@Example.com ', '4242')).pro, true);
  assert.equal((await login('pat@example.com', '9999')).reason, 'ended');
  assert.equal((await login('pat@example.com', '1234')).reason, 'no-match');
  assert.equal((await login('nobody@example.com', '4242')).reason, 'no-match');
  assert.equal((await login('gone@example.com', '1234')).reason, 'no-match', 'only the owner learns that it ended');
  assert.equal((await login('link@example.com', 'zx98yu76-0001')).pro, true);
  assert.equal((await login('link@example.com', 'AB12CD34-0001')).reason, 'no-match');
  assert.equal((await login('link@example.com', '.*')).reason, 'no-match');
  assert.equal((await login('not an email', '4242')).reason, 'invalid');
});

test('forged and altered cookies are refused', async () => {
  const { stripe, call } = await setup();
  const { cookie } = await call('claim', { sessionId: stripe.newCheckout('cus_a') });
  for (const c of [cookie.replace('cus_a', 'cus_pat'), cookie.replace(/\.(\d+)\./, '.9999999999.'), '__Host-importoro_pro=cus_a.9999999999.AAAA', '__Host-importoro_pro=cus_a.9999999999.A', '']) {
    assert.equal((await call('pro', undefined, { Cookie: c })).body.pro, false, c);
  }
});

test('limits, other sites, bad input, missing key and Stripe outages', async () => {
  const keys = [];
  const a = await setup({ LOGIN_LIMIT: { limit: async ({ key }) => { keys.push(key); return { success: !key.startsWith('email:') }; } } });
  assert.equal((await a.call('login', { email: 'Pat@example.com', proof: '4242' }, { 'CF-Connecting-IP': '1.2.3.4' })).status, 429);
  assert.deepEqual(keys, ['email:pat@example.com', 'ip:1.2.3.4']);
  assert.equal(a.stripe.calls.length, 0);
  assert.equal((await a.call('claim', { sessionId: 'x' }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await a.call('claim', 'not json')).status, 400);
  assert.equal((await a.call('nothing')).status, 404);
  const b = await setup({ STRIPE_KEY: undefined });
  assert.equal((await b.call('pro')).status, 503);
  const c = await setup();
  c.stripe.down = true;
  const r = await c.call('login', { email: 'pat@example.com', proof: '4242' });
  assert.equal(r.status, 502);
  assert.equal(r.body.pro, undefined, 'an outage is never reported as "not Pro"');
});
