/* Customer accounts: email and password, confirmed with a code sent by email.
   Switched on by three settings (see README): DB (a D1 database), EMAIL (Cloudflare Email Service) and MAIL_FROM.

   GET  /api/account                                 is it switched on, and who is signed in?
   POST /api/account/signup  { email, password }     emails a code, answers { ticket }
   POST /api/account/reset   { email }               emails a code, answers { ticket }
   POST /api/account/verify  { ticket, code, password? }   finishes either one and signs in
   POST /api/account/login   { email, password }
   POST /api/account/logout
   POST /api/account/delete  { password }
   GET  /api/account/history
   POST /api/account/history { name, kind, rows }    one line per cleaned file, never its contents
   POST /api/account/history-clear
   POST /api/account/settings { keepHistory }

   Answers never reveal whether an email address has an account. */
import { scrypt, randomBytes, randomInt, timingSafeEqual, createHash } from 'node:crypto';

const COOKIE = '__Host-importoro_session';
const HINT = 'importoro_account_hint'; // readable by the page, holds nothing
const SESSION_DAYS = 90;
const CODE_SECONDS = 15 * 60;
const CODE_TRIES = 5;
const CODES_PER_HOUR = 5;
const HISTORY_KEEP = 500;

const now = () => Math.floor(Date.now() / 1000);
const sha = (s) => createHash('sha256').update(s).digest('base64url');
const token = () => randomBytes(32).toString('base64url');

export const accountsOn = (env) => !!(env.DB && env.EMAIL && env.MAIL_FROM);

// ---- Passwords -----------------------------------------------------------------
const derive = (password, salt) => new Promise((ok, fail) => scrypt(password.normalize('NFKC'), salt, 32, { N: 16384, r: 8, p: 5 }, (e, key) => (e ? fail(e) : ok(key))));
async function hashPassword(password) {
  const salt = randomBytes(16);
  return salt.toString('base64') + '.' + (await derive(password, salt)).toString('base64');
}
const NOBODY = Buffer.alloc(16).toString('base64') + '.' + Buffer.alloc(32).toString('base64');
// Unknown emails do the same work, so the time taken doesn't say whether an account exists.
async function passwordMatches(password, stored) {
  const [salt, key] = (stored || NOBODY).split('.').map((s) => Buffer.from(s, 'base64'));
  return timingSafeEqual(await derive(password, salt), key) && !!stored;
}
function passwordProblem(password, email) {
  if (typeof password !== 'string' || password.length < 8) return 'short';
  if (password.length > 200) return 'long';
  const p = password.toLowerCase();
  if (/^(.)\1+$/.test(p) || /^(pass ?word|qwerty|importoro|letmein|iloveyou|welcome)[\d!.]*$/.test(p) || '01234567890'.includes(p) || p === email || p === email.split('@')[0]) return 'common';
  return null;
}
const cleanEmail = (v) => { const e = String(v || '').trim().toLowerCase(); return e.length <= 200 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(e) ? e : null; };

// ---- Sessions --------------------------------------------------------------------
const cookies = (value, age) => [
  ['Set-Cookie', `${COOKIE}=${value}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`],
  ['Set-Cookie', `${HINT}=${value ? 1 : ''}; Path=/; Max-Age=${age}; Secure; SameSite=Lax`]];
const sessionToken = (request) => (new RegExp('(?:^|;\\s*)' + COOKIE + '=([\\w-]{43})(?:;|$)').exec(request.headers.get('Cookie') || '') || [])[1];

async function startSession(env, user) {
  const t = token();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires < ?').bind(now()),
    env.DB.prepare('INSERT INTO sessions (token, user, expires) VALUES (?, ?, ?)').bind(sha(t), user.id, now() + SESSION_DAYS * 86400),
  ]);
  return cookies(t, SESSION_DAYS * 86400);
}
export async function signedInUser(request, env) {
  const t = accountsOn(env) && sessionToken(request);
  return t ? env.DB.prepare('SELECT users.* FROM sessions JOIN users ON users.id = sessions.user WHERE sessions.token = ? AND sessions.expires > ?').bind(sha(t), now()).first() : null;
}
// A Stripe customer belongs to one account, so one subscription can't be spread over many.
export function linkCustomer(env, user, customer) {
  return env.DB.prepare('UPDATE OR IGNORE users SET customer = ? WHERE id = ?').bind(customer, user.id).run();
}

// ---- Email -----------------------------------------------------------------------
// A complete, plain message that says who it's from: bare codes from a new domain tend to land in junk. Link only to our own site.
const SITE = 'https://importoro.com', POST = 'P.O. Box 811, Barrington Passage, Nova Scotia B0W 1G0, Canada';
function send(env, to, subject, lines) {
  const why = 'Importoro turns bank statements and supplier files into clean files for QuickBooks, Xero and Shopify. You got this email because this address was entered at importoro.com.';
  const help = 'Questions? Reply to this email and a person will answer.';
  const text = ['Hello,', ...lines, help, 'Importoro\n' + SITE, why, POST].join('\n\n');
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${subject}</title></head>` +
    '<body style="margin:0;padding:24px;background:#ffffff"><div style="max-width:520px;font:16px/1.5 -apple-system,Segoe UI,Arial,sans-serif;color:#111827"><p>Hello,</p>' +
    [...lines, help].map((l) => (/^\d{6}$/.test(l) ? `<p style="font-size:30px;font-weight:700;letter-spacing:6px;margin:20px 0">${l}</p>` : `<p>${l}</p>`)).join('') +
    `<p>Importoro<br><a href="${SITE}">importoro.com</a></p><p style="font-size:13px;color:#4b5563">${why}<br>${POST}</p></div></body></html>`;
  return env.EMAIL.send({ from: { email: env.MAIL_FROM, name: 'Importoro' }, replyTo: env.MAIL_FROM, to, subject, text, html });
}
const minutes = CODE_SECONDS / 60;

async function newCode(env, email, purpose, password) {
  const t = token(), code = String(randomInt(1000000)).padStart(6, '0');
  await env.DB.prepare('DELETE FROM codes WHERE created < ?').bind(now() - 3600).run();
  // Counted inside the insert, so requests sent at the same moment can't slip past the limit.
  const { meta } = await env.DB.prepare(`INSERT INTO codes (ticket, email, purpose, code, password, created)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6 WHERE (SELECT COUNT(*) FROM codes WHERE email = ?2) < ?7`)
    .bind(sha(t), email, purpose, sha(t + code), password || null, now(), CODES_PER_HOUR).run();
  return meta.changes ? { ticket: t, code } : null;
}

// ---- Routes ------------------------------------------------------------------------
const profile = (user) => ({ email: user.email, since: user.created, keepHistory: !!user.keep_history });
const findUser = (env, email) => env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();

/* `pro` is what index.mjs shares: json(), limited(), cookieCustomer(), forUser(), clearCookies. */
export async function accountRoute(request, env, ctx, route, body, pro) {
  const { json } = pro;
  if (route === '' && request.method === 'GET') {
    const user = await signedInUser(request, env);
    return json({ enabled: accountsOn(env), email: null, ...(user && profile(user)) }, 200, !user && sessionToken(request) ? cookies('', 0) : []);
  }
  if (!accountsOn(env)) return json({ error: 'not-configured' }, 503);
  const no = (reason, status = 400) => json({ ok: false, reason }, status);
  const email = cleanEmail(body && body.email);

  // Signs in, and brings Pro along when this person pays for it.
  async function welcome(user) {
    const paid = await pro.cookieCustomer();
    if (paid && !user.customer) { await linkCustomer(env, user, paid); user = await findUser(env, user.email); }
    const session = await startSession(env, user);
    const p = await pro.forUser(user).catch(() => null); // Stripe being down mustn't stop anyone signing in
    return json({ ok: true, ...profile(user), pro: p ? p.pro : null, manageUrl: p && p.pro ? env.MANAGE_URL || null : null }, 200, [...session, ...((p && p.cookies) || [])]);
  }

  if (request.method === 'POST' && ['signup', 'reset', 'login'].includes(route)) {
    if (!email) return no('email');
    if (await pro.limited(['account:' + email])) return no('slow-down', 429);
  }

  if (route === 'signup' && request.method === 'POST') {
    const problem = passwordProblem(body.password, email);
    if (problem) return no(problem);
    const hash = await hashPassword(body.password);
    const existing = await findUser(env, email);
    const c = await newCode(env, email, existing ? 'none' : 'signup', existing ? null : hash);
    if (!c) return no('too-many-codes', 429);
    if (existing) {
      await send(env, email, 'You already have an Importoro account', ['Someone, probably you, tried to create an Importoro account with this email address. You already have one.',
        'Log in with your password, or choose “Forgot password?” to set a new one.', 'If this wasn’t you, you can ignore this email.']);
    } else {
      await send(env, email, 'Your Importoro code: ' + c.code, ['Enter this code to finish creating your Importoro account:', c.code, `It works for ${minutes} minutes. If you didn’t ask for it, you can ignore this email.`]);
    }
    return json({ ok: true, ticket: c.ticket });
  }

  if (route === 'reset' && request.method === 'POST') {
    const user = await findUser(env, email);
    const c = await newCode(env, email, user ? 'reset' : 'none');
    if (!c) return no('too-many-codes', 429);
    // Sent after answering, so the time taken doesn't say whether an account exists.
    if (user) ctx.waitUntil(send(env, email, 'Your Importoro code: ' + c.code, ['Enter this code to choose a new Importoro password:', c.code, `It works for ${minutes} minutes. If you didn’t ask for it, you can ignore this email. Your password hasn’t changed.`])
      .catch((e) => console.error('Reset email failed:', e.message)));
    return json({ ok: true, ticket: c.ticket });
  }

  if (route === 'verify' && request.method === 'POST') {
    const t = String(body.ticket || ''), code = String(body.code || '').replace(/\s/g, '');
    if (await pro.limited([])) return no('slow-down', 429);
    // Counting the try and reading the row in one step, so parallel guesses can't get extra tries.
    const row = await env.DB.prepare('UPDATE codes SET attempts = attempts + 1 WHERE ticket = ? AND attempts < ? AND created > ? RETURNING *').bind(sha(t), CODE_TRIES, now() - CODE_SECONDS).first();
    if (!row) return no('code-expired', 410);
    if (row.purpose === 'none' || row.code !== sha(t + code)) return no('code-wrong', 403);
    if (row.purpose === 'reset') { const problem = passwordProblem(body.password, row.email); if (problem) return no(problem); }
    const used = await env.DB.prepare('DELETE FROM codes WHERE ticket = ? RETURNING ticket').bind(row.ticket).first();
    if (!used) return no('code-expired', 410);
    if (row.purpose === 'signup') {
      const { meta } = await env.DB.prepare('INSERT OR IGNORE INTO users (email, password, created) VALUES (?, ?, ?)').bind(row.email, row.password, now()).run();
      if (!meta.changes) return no('exists', 409);
      return welcome(await findUser(env, row.email));
    }
    const user = await findUser(env, row.email);
    if (!user) return no('code-expired', 410);
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET password = ? WHERE id = ?').bind(await hashPassword(body.password), user.id),
      env.DB.prepare('DELETE FROM sessions WHERE user = ?').bind(user.id), // signs out everyone who had the old password
    ]);
    return welcome(user);
  }

  if (route === 'login' && request.method === 'POST') {
    const user = await findUser(env, email);
    const password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
    return (await passwordMatches(password, user && user.password)) ? welcome(user) : no('no-match', 403);
  }

  if (route === 'logout' && request.method === 'POST') {
    const t = sessionToken(request);
    if (t) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(sha(t)).run();
    return json({ ok: true }, 200, [...cookies('', 0), ...pro.clearCookies]);
  }

  const user = await signedInUser(request, env);
  if (!user) return no('signed-out', 401);

  if (route === 'delete' && request.method === 'POST') {
    if (await pro.limited(['account:' + user.email])) return no('slow-down', 429);
    if (!(await passwordMatches(String(body.password || '').slice(0, 200), user.password))) return no('no-match', 403);
    await env.DB.batch(['DELETE FROM history WHERE user = ?', 'DELETE FROM sessions WHERE user = ?', 'DELETE FROM users WHERE id = ?'].map((q) => env.DB.prepare(q).bind(user.id)));
    return json({ ok: true }, 200, [...cookies('', 0), ...pro.clearCookies]);
  }
  if (route === 'history' && request.method === 'GET') {
    const { results } = await env.DB.prepare('SELECT at, name, kind, rows FROM history WHERE user = ? ORDER BY id DESC LIMIT ?').bind(user.id, HISTORY_KEEP).all();
    return json({ ok: true, items: results });
  }
  if (route === 'history' && request.method === 'POST') {
    const name = String(body.name || '').trim().slice(0, 200), kind = String(body.kind || '').trim().slice(0, 40), rows = Number(body.rows);
    if (!name || !kind || !Number.isInteger(rows) || rows < 0 || rows > 1e8) return no('invalid');
    if (!user.keep_history) return json({ ok: true });
    await env.DB.batch([
      env.DB.prepare('INSERT INTO history (user, at, name, kind, rows) VALUES (?, ?, ?, ?, ?)').bind(user.id, now(), name, kind, rows),
      env.DB.prepare('DELETE FROM history WHERE user = ?1 AND id <= (SELECT id FROM history WHERE user = ?1 ORDER BY id DESC LIMIT 1 OFFSET ?2)').bind(user.id, HISTORY_KEEP),
    ]);
    return json({ ok: true });
  }
  if (route === 'history-clear' && request.method === 'POST') {
    await env.DB.prepare('DELETE FROM history WHERE user = ?').bind(user.id).run();
    return json({ ok: true });
  }
  if (route === 'settings' && request.method === 'POST') {
    if (typeof body.keepHistory !== 'boolean') return no('invalid');
    await env.DB.prepare('UPDATE users SET keep_history = ? WHERE id = ?').bind(body.keepHistory ? 1 : 0, user.id).run();
    return json({ ok: true });
  }
  return json({ error: 'not-found' }, 404);
}
