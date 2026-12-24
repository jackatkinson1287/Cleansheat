/* The account dialog: sign up, confirm by email, log in, reset, and the history of cleaned files.
   Talks to /api/account (see worker/accounts.mjs). A cleaned file's name, type and row count are the
   only things about a file that are ever sent, and only while signed in. */
window.ImportoroAccount = { create(app) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const dialog = $('account');
  let signedIn = null;   // email address
  let view = 'login';
  let pending = null;    // { purpose, email, ticket } while waiting for an emailed code

  const ERRORS = {
    email: 'Enter your email address.',
    short: 'Use at least 8 characters for your password.',
    long: 'Use 200 characters or fewer for your password.',
    common: 'That password is too easy to guess. Try a few unrelated words.',
    'no-match': 'That email and password don’t match. Check them, or reset your password.',
    'slow-down': 'Too many tries. Wait a minute, then try again.',
    'too-many-codes': 'We’ve sent several codes to this address already. Try again in an hour.',
    'code-wrong': 'That code isn’t right. Check the newest email from us.',
    'code-expired': 'That code has expired. Send a new one.',
    exists: 'You already have an account with this email. Log in instead.',
    'signed-out': 'You’ve been signed out. Close this and log in again.',
    offline: 'We couldn’t reach Importoro. Check your connection and try again.',
  };

  async function call(route, body) {
    try {
      const res = await fetch('/api/account' + (route ? '/' + route : ''), body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
      const data = await res.json();
      return data.error ? { ok: false, reason: 'offline' } : data;
    } catch (e) { return { ok: false, reason: 'offline' }; }
  }

  // The code usually means switching to a mail app, and phones may reload the page meanwhile.
  function keep(p) {
    pending = p && { ...p, at: Date.now() };
    try { if (p) sessionStorage.setItem('io_code', JSON.stringify(pending)); else sessionStorage.removeItem('io_code'); } catch (e) { /* storage blocked */ }
  }
  try { pending = JSON.parse(sessionStorage.getItem('io_code') || 'null'); } catch (e) { /* storage blocked */ }
  const waiting = () => pending && Date.now() - pending.at < 15 * 60000; // codes last 15 minutes

  function links(el, list) {
    el.replaceChildren(...list.map(([text, action]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'link-btn'; b.textContent = text;
      b.addEventListener('click', action);
      return b;
    }));
  }
  const message = (text) => { $('accountMsg').textContent = text || ''; };
  const managePlan = () => (app.isPro() && app.manageUrl() ? [['Manage plan', () => window.open(app.manageUrl(), '_blank', 'noopener')]] : []);
  const byCard = ['Paid with a different email?', () => { dialog.close(); app.cardLogin(); }];

  const VIEWS = {
    login: () => ({ title: 'Log in', intro: '', submit: 'Log in', fields: ['Email', 'Password'],
      links: [['Create an account', () => show('signup')], ['Forgot password?', () => show('reset')], byCard] }),
    signup: () => ({ title: 'Create your account', intro: app.isPro() ? 'Use Pro on any computer, and see the files you’ve cleaned.' : 'See the files you’ve cleaned, on any computer.',
      submit: 'Create account', fields: ['Email', 'Password'], newPassword: true,
      links: [['I already have an account', () => show('login')], ...managePlan()],
      note: 'We save the date, name, type and number of rows of each file you clean. The file itself never leaves your computer.' }),
    reset: () => ({ title: 'Reset your password', intro: 'We’ll email you a code.', submit: 'Send code', fields: ['Email'], links: [['Back to log in', () => show('login')]] }),
    code: () => ({ title: 'Check your email',
      intro: pending.purpose === 'signup' ? 'We’ve sent an email to ' + pending.email + '. Enter the code in it to finish.' : 'If ' + pending.email + ' has an account, we’ve emailed it a code. Enter the code and choose a new password.',
      submit: pending.purpose === 'signup' ? 'Finish' : 'Save password', fields: pending.purpose === 'signup' ? ['Code'] : ['Code', 'Password'], newPassword: true,
      links: [['Send a new code', () => { const p = pending; keep(null); show(p.purpose); $('acEmail').value = p.email; }]],
      note: 'No email after a minute? Check your spam folder.' }),
    remove: () => ({ title: 'Delete your account', intro: 'This deletes your login and your history.' + (app.isPro() ? ' It doesn’t cancel Pro. To stop paying, use Manage plan first.' : ''),
      submit: 'Delete account', fields: ['Password'], links: [['Keep my account', () => home()], ...managePlan()] }),
  };

  function show(next) {
    view = next;
    const v = VIEWS[view]();
    $('accountHome').classList.add('hidden');
    $('accountForm').classList.remove('hidden');
    $('accountTitle').textContent = v.title;
    $('accountIntro').textContent = v.intro;
    $('accountIntro').classList.toggle('hidden', !v.intro);
    ['Email', 'Code', 'Password'].forEach((f) => $('ac' + f + 'Row').classList.toggle('hidden', !v.fields.includes(f)));
    $('acPasswordLabel').textContent = v.newPassword ? (view === 'code' ? 'New password' : 'Password') + ' (8 characters or more)' : 'Password';
    $('acPassword').autocomplete = v.newPassword ? 'new-password' : 'current-password';
    $('acPassword').value = ''; $('acCode').value = '';
    $('accountSubmit').textContent = v.submit;
    links($('accountLinks'), v.links);
    $('accountNote').textContent = v.note || '';
    message('');
    $('ac' + v.fields[0]).focus();
  }

  function kindDate(at) { return new Date(at * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); }
  async function home() {
    $('accountForm').classList.add('hidden');
    $('accountHome').classList.remove('hidden');
    $('accountEmail').textContent = signedIn;
    $('accountPlan').textContent = app.isPro() ? 'Pro, unlimited files' : 'Free plan';
    links($('accountPlanLinks'), app.isPro() ? managePlan() : [byCard]);
    const list = $('accountHistory');
    const say = (text) => { const p = document.createElement('p'); p.textContent = text; list.replaceChildren(p); };
    const foot = (some) => links($('accountHomeLinks'), [['Sign out', signOut], ...(some ? [['Clear history', async () => { if ((await call('history-clear', {})).ok) home(); }]] : []), ['Delete account', () => show('remove')]]);
    say('Loading…'); foot(false);
    const r = await call('history');
    if (r.reason === 'signed-out') { left(); show('login'); return; }
    if (!r.ok) { say('We couldn’t load your history. Try again in a minute.'); return; }
    foot(r.items.length > 0);
    if (!r.items.length) { say('Nothing yet. Files you clean while signed in are listed here.'); return; }
    list.replaceChildren(...r.items.map((i) => {
      const row = document.createElement('div');
      const cell = (tag, text) => { const e = document.createElement(tag); e.textContent = text; row.append(e); return e; };
      cell('b', i.name).title = i.name;
      cell('span', kindDate(i.at));
      cell('span', i.kind);
      cell('span', i.rows.toLocaleString() + (i.rows === 1 ? ' row' : ' rows'));
      return row;
    }));
  }

  function arrived(r) {
    signedIn = r.email;
    keep(null);
    if (r.pro) { app.setManageUrl(r.manageUrl); app.setPro(true); } else app.renderPlan();
  }
  function left() { signedIn = null; app.renderPlan(); }
  async function signOut() {
    if (!(await call('logout', {})).ok) return;
    left(); app.setPro(false); dialog.close();
    app.flash('You’re signed out.');
  }

  const SUBMIT = {
    async login(email, password) {
      const r = await call('login', { email, password });
      if (r.ok) { arrived(r); dialog.close(); app.flash(r.pro ? 'Welcome back. Pro is on in this browser.' : 'Welcome back.'); }
      return r;
    },
    async signup(email, password) {
      const r = await call('signup', { email, password });
      if (r.ok) { keep({ purpose: 'signup', email, ticket: r.ticket }); show('code'); }
      return r;
    },
    async reset(email) {
      const r = await call('reset', { email });
      if (r.ok) { keep({ purpose: 'reset', email, ticket: r.ticket }); show('code'); }
      return r;
    },
    async code(email, password) {
      const r = await call('verify', { ticket: pending.ticket, code: $('acCode').value, password });
      if (r.ok) { const made = pending.purpose === 'signup'; arrived(r); app.flash(made ? 'Your account is ready.' : 'Your new password is saved.'); home(); }
      return r;
    },
    async remove(email, password) {
      const r = await call('delete', { password });
      if (r.ok) { left(); app.setPro(false); dialog.close(); app.flash('Your account is deleted.'); }
      return r.reason === 'no-match' ? { ok: false, text: 'That password isn’t right.' } : r;
    },
  };
  $('accountForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('accountSubmit');
    if (btn.disabled) return;
    btn.disabled = true; message('');
    const r = await SUBMIT[view]($('acEmail').value.trim(), $('acPassword').value);
    btn.disabled = false;
    if (!r.ok) message(r.text || ERRORS[r.reason] || ERRORS.offline);
  });
  $('accountForm').addEventListener('input', () => message(''));
  $('accountClose').addEventListener('click', () => dialog.close());

  return {
    email: () => signedIn,
    // Opens the dialog. Answers false when accounts are switched off or can't be reached.
    async open(first) {
      if (!dialog.showModal) return false;
      if (!signedIn) {
        const r = await call('');
        if (!r.enabled) return false;
        signedIn = r.email;
      }
      if (!dialog.open) dialog.showModal();
      if (signedIn) home(); else show(waiting() ? 'code' : first || 'login');
      return true;
    },
    // Only browsers that have signed in ask the server.
    async restore() {
      let hint = false;
      try { hint = document.cookie.includes('importoro_account_hint=1'); } catch (e) { /* cookies blocked */ }
      if (!hint) return;
      const r = await call('');
      if (r.enabled && r.email) { signedIn = r.email; app.renderPlan(); }
    },
    record(file) { if (signedIn) call('history', file); },
  };
} };
