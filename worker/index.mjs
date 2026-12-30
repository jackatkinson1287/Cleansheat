/* Importoro's server code: it answers "is this browser Pro?", and passes help questions to help.mjs.
   Files never come here. Stripe is the single source of truth for who is Pro:
   every check asks Stripe whether the subscription is still running, which also covers renewals,
   failed payments and cancellations without a webhook. Customer accounts are in accounts.mjs.

   POST /api/claim  { sessionId }     straight after checkout: unlocks the browser that paid
   POST /api/login  { email, proof }  another browser: email + last 4 card digits (or a receipt's invoice number)
   GET  /api/pro                      is the subscription in this browser's cookie still running?
   GET  /api/plan                     the same, with when it renews or ends (for the account sidebar)
   POST /api/help   { messages }      the help chat (see help.mjs), and /api/help/contact to ask a person to write back

   Secret:  STRIPE_KEY      a restricted Stripe key with read-only access (see README)
   Vars:    STRIPE_PRODUCT  the Pro product
            MANAGE_URL      Stripe's customer portal login page, once it is switched on */

import { accountRoute, accountsOn, linkCustomer, signedInUser } from './accounts.mjs';
import { help, askForReply } from './help.mjs';

const COOKIE = '__Host-importoro_pro';
// Readable by the page, holds nothing: tells it that asking /api/pro is worthwhile, even after a browser clears local storage.
const HINT = 'importoro_pro_hint';
const COOKIE_DAYS = 365;
// past_due keeps Pro while Stripe retries a failed card; Stripe then moves it to canceled or unpaid.
const RUNNING = new Set(['active', 'trialing', 'past_due']);
// A checkout link only unlocks a browser for a short while after paying, so a copied link is useless later.
const CLAIM_WINDOW_SECONDS = 60 * 60;

class StripeError extends Error {
  constructor(status) { super('Stripe answered ' + status); this.status = status; }
}

function json(body, status = 200, cookies = []) {
  return new Response(JSON.stringify(body), { status, headers: [['Content-Type', 'application/json'], ['Cache-Control', 'no-store'], ...cookies] });
}

// ---- Signed cookie: "<customer id>.<expiry>.<signature>" --------------------
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// Signed with a key derived from STRIPE_KEY, so there is one secret to look after.
// Replacing the Stripe key signs everyone out; they log back in with their email.
function signingKey(env) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode('importoro-cookie-v1:' + env.STRIPE_KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function proCookies(env, customer) {
  const data = customer + '.' + (Math.floor(Date.now() / 1000) + COOKIE_DAYS * 86400);
  const sig = b64url(await crypto.subtle.sign('HMAC', await signingKey(env), new TextEncoder().encode(data)));
  const age = COOKIE_DAYS * 86400;
  return [['Set-Cookie', `${COOKIE}=${data}.${sig}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`],
    ['Set-Cookie', `${HINT}=1; Path=/; Max-Age=${age}; Secure; SameSite=Lax`]];
}
const clearCookies = [['Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`],
  ['Set-Cookie', `${HINT}=; Path=/; Max-Age=0; Secure; SameSite=Lax`]];

async function customerFromCookie(request, env) {
  const m = new RegExp('(?:^|;\\s*)' + COOKIE + '=(cus_\\w+)\\.(\\d+)\\.([\\w-]+)').exec(request.headers.get('Cookie') || '');
  if (!m || +m[2] < Date.now() / 1000) return null;
  let sig;
  try { sig = fromB64url(m[3]); } catch { return null; }
  const ok = await crypto.subtle.verify('HMAC', await signingKey(env), sig, new TextEncoder().encode(m[1] + '.' + m[2]));
  return ok ? m[1] : null;
}

// ---- Stripe ------------------------------------------------------------------
async function stripe(env, path, params) {
  const query = new URLSearchParams(params).toString();
  const res = await (env.STRIPE_FETCH || fetch)('https://api.stripe.com/v1/' + path + (query ? '?' + query : ''), {
    headers: { Authorization: 'Bearer ' + env.STRIPE_KEY, 'Stripe-Version': '2026-12-16.endive' },
  });
  if (!res.ok) throw new StripeError(res.status);
  return res.json();
}
const isPro = (env, sub) => (sub.items?.data || []).some((i) => i.price?.product === env.STRIPE_PRODUCT);

async function proSubscriptions(env, customer) {
  const list = await stripe(env, 'subscriptions', [
    ['customer', customer], ['status', 'all'], ['limit', '20'],
    ['expand[]', 'data.default_payment_method'], ['expand[]', 'data.customer.invoice_settings.default_payment_method'],
  ]);
  return list.data.filter((s) => isPro(env, s));
}

const last4 = (pm) => (pm && pm[pm.type] && pm[pm.type].last4) || null;
function proofMatches(sub, proof) {
  if (/^\d{4}$/.test(proof)) return [sub.default_payment_method, sub.customer.invoice_settings?.default_payment_method].some((pm) => last4(pm) === proof);
  // Invoice numbers are "<the customer's own random prefix>-0001". This covers people who paid without a card.
  const prefix = sub.customer.invoice_prefix;
  return !!prefix && prefix.length >= 6 && new RegExp('^' + prefix + '-?\\d{4,}$', 'i').test(proof);
}

// ---- Routes --------------------------------------------------------------------
const running = async (env, customer) => (await proSubscriptions(env, customer)).some((s) => RUNNING.has(s.status));
const yes = async (env, customer) => json({ pro: true, manageUrl: env.MANAGE_URL || null, accounts: accountsOn(env) }, 200, await proCookies(env, customer));

async function customersByEmail(env, email) {
  // Stripe matches the email exactly, so try it as typed and in lower case.
  const ids = new Set();
  for (const e of new Set([email, email.toLowerCase()])) {
    const list = await stripe(env, 'customers', [['email', e], ['limit', '10']]);
    list.data.forEach((c) => ids.add(c.id));
  }
  return ids;
}

// Is a signed-in person Pro? Looks at the customer linked to the account, then at anyone in Stripe with the same (confirmed) email.
async function proForUser(env, user) {
  if (user.customer && await running(env, user.customer)) return { pro: true, customer: user.customer, cookies: await proCookies(env, user.customer) };
  for (const customer of await customersByEmail(env, user.email)) {
    if (customer === user.customer || !(await running(env, customer))) continue;
    await linkCustomer(env, user, customer);
    return { pro: true, customer, cookies: await proCookies(env, customer) };
  }
  return { pro: false, cookies: [] };
}
// Paying, or proving a purchase, while signed in ties that subscription to the account.
async function linkIfSignedIn(request, env, customer) {
  const user = await signedInUser(request, env);
  if (user && user.customer !== customer) await linkCustomer(env, user, customer);
}

// Attempts are limited per visitor and per email address. True means "too many".
async function limited(request, env, keys) {
  if (!env.LOGIN_LIMIT) return false;
  const results = await Promise.all([...keys, 'ip:' + (request.headers.get('CF-Connecting-IP') || 'unknown')].map((key) => env.LOGIN_LIMIT.limit({ key })));
  return results.some((r) => !r.success);
}

async function claim(request, env, body) {
  const id = String(body.sessionId || '');
  if (!/^cs_\w{10,200}$/.test(id)) return json({ pro: false, reason: 'invalid' }, 400);
  let s;
  try { s = await stripe(env, 'checkout/sessions/' + id, [['expand[]', 'subscription']]); } catch (e) {
    if (e.status === 404 || e.status === 400) return json({ pro: false, reason: 'invalid' }, 404);
    throw e;
  }
  const sub = s.subscription;
  if (s.status !== 'complete' || s.payment_status === 'unpaid' || !sub || !isPro(env, sub)) return json({ pro: false, reason: 'unpaid' }, 402);
  if (!RUNNING.has(sub.status)) return json({ pro: false, reason: 'ended' }, 403);
  if (Date.now() / 1000 - sub.created > CLAIM_WINDOW_SECONDS) return json({ pro: false, reason: 'expired' }, 410);
  await linkIfSignedIn(request, env, s.customer);
  return yes(env, s.customer);
}

async function login(request, env, body) {
  const email = String(body.email || '').trim().slice(0, 200);
  const proof = String(body.proof || '').trim().slice(0, 40);
  if (!/^\S+@\S+\.\S+$/.test(email) || !proof) return json({ pro: false, reason: 'invalid' }, 400);
  // Four digits can be guessed, so attempts are limited.
  if (await limited(request, env, ['email:' + email.toLowerCase()])) return json({ pro: false, reason: 'slow-down' }, 429);
  const customers = await customersByEmail(env, email);
  let ended = false;
  for (const customer of customers) {
    const matching = (await proSubscriptions(env, customer)).filter((s) => proofMatches(s, proof));
    if (matching.some((s) => RUNNING.has(s.status))) {
      await linkIfSignedIn(request, env, customer);
      return yes(env, customer);
    }
    if (matching.length) ended = true;
  }
  return json({ pro: false, reason: ended ? 'ended' : 'no-match' }, 403);
}

async function status(request, env) {
  const customer = await customerFromCookie(request, env);
  if (customer && await running(env, customer)) return yes(env, customer);
  const user = await signedInUser(request, env);
  const p = user && await proForUser(env, user);
  if (p && p.pro) return yes(env, p.customer);
  return customer ? json({ pro: false, reason: 'ended' }, 200, clearCookies) : json({ pro: false });
}

// The running subscription's dates. No name, email, card or Stripe id.
function planDates(running) {
  const s = running[0], end = s.items?.data?.[0]?.current_period_end ?? s.current_period_end ?? null;
  const ends = s.cancel_at || (s.cancel_at_period_end && end) || null;
  return { renews: ends ? null : end, ends, pastDue: s.status === 'past_due', count: running.length };
}
async function plan(request, env) {
  let customer = await customerFromCookie(request, env);
  let subs = customer ? (await proSubscriptions(env, customer)).filter((s) => RUNNING.has(s.status)) : [];
  if (!subs.length) {
    const user = await signedInUser(request, env), p = user && await proForUser(env, user);
    customer = p && p.pro ? p.customer : null;
    if (customer) subs = (await proSubscriptions(env, customer)).filter((s) => RUNNING.has(s.status));
  }
  return subs.length ? json({ pro: true, manageUrl: env.MANAGE_URL || null, ...planDates(subs) }) : json({ pro: false });
}

// What the help chat may know about the visitor's own plan, in words. No name, email, card or Stripe id.
async function planInWords(request, env) {
  const customer = env.STRIPE_KEY && await customerFromCookie(request, env);
  if (!customer) return null;
  const subs = await proSubscriptions(env, customer);
  const running = subs.filter((s) => RUNNING.has(s.status));
  const day = (t) => new Date(t * 1000).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  if (!running.length) return subs.length ? 'logged in, but their Pro subscription has ended.' : null;
  const { renews, ends, pastDue } = planDates(running);
  return 'logged in to Pro. '
    + (ends ? 'It is cancelled: Pro works until ' + day(ends) + ' and there are no more charges.' : 'It is running and not cancelled.' + (renews ? ' Next charge: ' + day(renews) + '.' : ''))
    + (pastDue ? ' The last payment failed. They need to update the card in "Manage plan"; Stripe tries again by itself.' : '')
    + (running.length > 1 ? ' They have ' + running.length + ' Pro subscriptions running, so they are being charged ' + running.length + ' times. They should cancel the extra one in "Manage plan".' : '');
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });
    try {
      if ((url.pathname === '/api/help' || url.pathname === '/api/help/contact') && request.method === 'POST') {
        const origin = request.headers.get('Origin');
        if (origin !== url.origin) return json({ error: 'forbidden' }, 403);
        return url.pathname === '/api/help' ? await help(request, env, () => planInWords(request, env)) : await askForReply(request, env);
      }
      const account = /^\/api\/account(?:\/([a-z-]+))?$/.exec(url.pathname);
      // Accounts work without Stripe, as in previews. Everything else here is about Pro.
      if (!env.STRIPE_KEY && !account) return json({ error: 'not-configured' }, 503);
      if (url.pathname === '/api/pro' && request.method === 'GET') return await status(request, env);
      if (url.pathname === '/api/plan' && request.method === 'GET') return await plan(request, env);
      const share = { json, clearCookies, limited: (keys) => limited(request, env, keys), cookieCustomer: () => (env.STRIPE_KEY ? customerFromCookie(request, env) : null), forUser: async (user) => (env.STRIPE_KEY ? proForUser(env, user) : null) };
      if (account && request.method === 'GET') return await accountRoute(request, env, ctx, account[1] || '', null, share);
      if (request.method === 'POST' && (account || url.pathname === '/api/claim' || url.pathname === '/api/login')) {
        const origin = request.headers.get('Origin');
        if (origin && origin !== url.origin) return json({ error: 'forbidden' }, 403);
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') return json({ pro: false, reason: 'invalid' }, 400);
        if (account) return await accountRoute(request, env, ctx, account[1] || '', body, share);
        return url.pathname === '/api/claim' ? await claim(request, env, body) : await login(request, env, body);
      }
      return json({ error: 'not-found' }, 404);
    } catch (e) {
      console.error('Request failed:', e.message);
      return json({ error: 'unavailable' }, 502);
    }
  },
};
