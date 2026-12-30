/* The account sidebar: log in, create account, account details, payment, history and settings.
   Payment and settings work without an account. While accounts are switched off, "Log in" asks for the
   email and card someone paid with, and Create account and History are left out.
   Talks to /api/account (see worker/accounts.mjs). A cleaned file's name, type and row count are the
   only things about a file that are ever sent, and only while signed in. */
window.ImportoroAccount = { create(app) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const dialog = $('account');
  let signedIn = null;   // email address
  let since = null, keepHistory = true;
  let enabled = false;   // are accounts switched on? Known once the sidebar has asked
  let view = '';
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
    'signed-out': 'You’ve been signed out. Log in again.',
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
    el.replaceChildren(...list.filter(Boolean).map(([text, action, cls]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'link-btn' + (cls ? ' ' + cls : ''); b.textContent = text;
      b.addEventListener('click', () => action(b));
      return b;
    }));
  }
  // The first press asks, the second one does it.
  const twice = (ask, action) => (b) => { if (b.textContent === ask) action(); else b.textContent = ask; };
  const message = (text) => { $('accountMsg').textContent = text || ''; };
  const said = (text) => { $('accountSaid').textContent = text || ''; };
  const day = (at) => new Date(at * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const plural = (n, one, many) => n.toLocaleString() + ' ' + (n === 1 ? one : many);

  // ---- Menu ----------------------------------------------------------------
  const MENU = { account: ['Account', 'i-user'], login: ['Log in', 'i-in'], signup: ['Create account', 'i-new'], payment: ['Payment', 'i-card'], history: ['History', 'i-clock'], settings: ['Settings', 'i-set'] };
  const under = () => {
    if (MENU[view]) return view;
    if (view === 'code' && !signedIn && pending) return pending.purpose === 'signup' ? 'signup' : 'login';
    return signedIn ? (view === 'card' ? 'payment' : 'account') : view ? 'login' : '';
  };
  function item(text, icon, action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = '<svg width="19" height="19" aria-hidden="true"><use href="#' + icon + '"/></svg>';
    b.append(text);
    b.addEventListener('click', action);
    return b;
  }
  function menu() {
    const list = signedIn ? ['account', 'payment', 'history', 'settings']
      : enabled ? ['login', 'signup', 'payment', 'history', 'settings']
        : [...(app.isPro() ? [] : ['login']), 'payment', 'settings'];
    const now = under(), had = $('accountMenu').contains(document.activeElement);
    const buttons = list.map((k) => {
      const b = item(MENU[k][0], MENU[k][1], () => show(k));
      if (k === now) b.setAttribute('aria-current', 'page');
      return b;
    });
    if (signedIn) { const b = item('Sign out', 'i-out', signOut); b.className = 'acct-out'; buttons.push(b); }
    $('accountMenu').replaceChildren(...buttons);
    const on = $('accountMenu').querySelector('[aria-current]');
    if (!on) return;
    if (had) on.focus();
    const m = $('accountMenu'); // on a phone the menu is a row you can swipe
    m.scrollLeft = on.offsetLeft - (m.clientWidth - on.offsetWidth) / 2;
  }

  // ---- Forms ---------------------------------------------------------------
  const byCard = ['Paid with a different email?', () => show('card')];
  const FORMS = {
    login: () => ({ title: 'Log in', submit: 'Log in', fields: ['Email', 'Password'],
      links: [['Forgot password?', () => show('reset')], ['Create an account', () => show('signup')], byCard] }),
    signup: () => ({ title: 'Create your account', intro: app.isPro() ? 'Use Pro on any computer, and see the files you’ve cleaned.' : 'See the files you’ve cleaned, on any computer.',
      submit: 'Create account', fields: ['Email', 'Password'], newPassword: true,
      links: [['I already have an account', () => show('login')]],
      note: 'We save the date, name, type and number of rows of each file you clean. The file itself never leaves your computer.' }),
    reset: () => ({ title: 'Reset your password', intro: 'We’ll email you a code.', submit: 'Send code', fields: ['Email'], links: [['Back to log in', () => show('login')]] }),
    code: () => ({ title: 'Check your email',
      intro: pending.purpose === 'signup' ? 'We’ve sent an email to ' + pending.email + '. Enter the code in it to finish. If you don’t see it, look in your junk or spam folder.' : (signedIn ? 'We’ve emailed a code to ' + pending.email + '.' : 'If ' + pending.email + ' has an account, we’ve emailed it a code.') + ' If you don’t see it, look in your junk or spam folder. Enter the code and choose a new password.',
      submit: pending.purpose === 'signup' ? 'Finish' : 'Save password', fields: pending.purpose === 'signup' ? ['Code'] : ['Code', 'Password'], newPassword: true,
      links: [['Send a new code', () => { const p = pending; keep(null); if (signedIn) changePassword(); else { show(p.purpose); $('acEmail').value = p.email; } }]],
      note: 'Found it in junk? Mark it “Not junk” so our next email reaches your inbox.' }),
    remove: () => ({ title: 'Delete your account', intro: 'This deletes your login and your history.' + (app.isPro() ? ' It doesn’t cancel Pro. To stop paying, cancel under Payment first.' : ''),
      submit: 'Delete account', fields: ['Password'], links: [['Keep my account', () => show('account')], app.isPro() && ['Go to Payment', () => show('payment')]] }),
  };
  function form(v) {
    $('accountIntro').textContent = v.intro || '';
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

  // ---- Sections ------------------------------------------------------------
  const PANELS = { form: 'accountForm', card: 'accountCard', account: 'accountHome', payment: 'accountPay', history: 'accountPast', settings: 'accountSet' };
  const PAGES = {
    wait: () => 'One moment…',
    card() {
      $('unlockMsg').textContent = '';
      links($('cardLinks'), [signedIn ? ['Back to Payment', () => show('payment')] : enabled && ['Log in to your account', () => show('login')]]);
      $('loginEmail').focus();
      return 'Log in to Pro';
    },
    account() {
      $('accountEmail').textContent = signedIn;
      $('accountPlan').textContent = app.isPro() ? 'Pro, unlimited files' : 'Free';
      $('accountSince').textContent = since ? day(since) : '';
      links($('accountHomeLinks'), [['Delete account', () => show('remove'), 'acct-danger']]);
      return 'Your account';
    },
    payment() { payment(); return 'Payment'; },
    history() { past(); return 'History'; },
    settings() { settings(); return 'Settings'; },
  };

  function show(next) {
    view = next;
    const f = FORMS[view];
    Object.keys(PANELS).forEach((k) => $(PANELS[k]).classList.toggle('hidden', k !== (f ? 'form' : view)));
    said('');
    menu();
    const v = f && f();
    if (v) { $('accountTitle').textContent = v.title; form(v); } else $('accountTitle').textContent = PAGES[view]();
    $('accountMain').scrollTop = 0;
  }

  async function payment() {
    const pro = app.isPro(), left = app.filesLeft();
    $('payArt').setAttribute('href', pro ? '#bar' : '#nugget');
    $('payName').textContent = pro ? 'Pro' : 'Free';
    $('payText').textContent = pro ? 'Unlimited files.' : left ? plural(left, 'free file', 'free files') + ' left this month.' : 'You’ve used this month’s free files.';
    $('payBuy').classList.toggle('hidden', pro);
    $('payRenew').classList.toggle('hidden', pro);
    manage(app.manageUrl());
    links($('payLinks'), [!pro && ['Already paid? Log in to Pro', () => show(signedIn || !enabled ? 'card' : 'login')],
      pro && enabled && !signedIn && ['Create an account to use Pro on your other computers', () => show('signup')]]);
    if (!pro) return;
    let p = null;
    try { p = await (await fetch('/api/plan')).json(); } catch (e) { /* offline: the plan stays without dates */ }
    if (view !== 'payment' || !p || !p.pro) return;
    app.setManageUrl(p.manageUrl); manage(app.manageUrl());
    $('payText').textContent = p.ends ? 'Cancelled. Pro works until ' + day(p.ends) + ', and there are no more payments.'
      : p.pastDue ? 'Your last payment didn’t go through. Update your card under Manage plan to keep Pro.'
        : '$10 per month.' + (p.renews ? ' Next payment: ' + day(p.renews) + '.' : '');
    if (p.count > 1) $('payText').textContent += ' You have ' + p.count + ' Pro subscriptions running, so you’re paying more than once. Cancel the extra one under Manage plan.';
  }
  function manage(url) {
    const on = app.isPro() && !!url;
    $('payManage').classList.toggle('hidden', !on);
    if (on) $('payManage').href = url;
    $('payNote').textContent = on ? 'Change your card, get receipts or cancel. This opens Stripe, which asks for the email you paid with.' : app.isPro() ? '' : 'Unlimited files and .QBO downloads. Paid through Stripe.';
  }

  async function past() {
    const list = $('accountHistory');
    const intro = (text) => { $('pastIntro').textContent = text; };
    list.replaceChildren(); links($('pastLinks'), []);
    if (!signedIn) {
      intro('With an account, the files you clean are listed here, on any computer.');
      links($('pastLinks'), [['Log in', () => show('login')], ['Create an account', () => show('signup')]]);
      return;
    }
    intro('Loading…');
    const r = await call('history');
    if (view !== 'history') return;
    if (r.reason === 'signed-out') { left(); show('login'); message(ERRORS['signed-out']); return; }
    if (!r.ok) { intro('We couldn’t load your history. Try again in a minute.'); return; }
    intro((r.items.length ? 'Files you’ve cleaned, newest first.' : 'Nothing yet. Files you clean while logged in are listed here.') + (keepHistory ? '' : ' History is off, so new files aren’t added. You can turn it on in Settings.'));
    list.replaceChildren(...r.items.map((i) => {
      const row = document.createElement('div');
      const cell = (tag, text) => { const e = document.createElement(tag); e.textContent = text; row.append(e); return e; };
      cell('b', i.name).title = i.name;
      cell('span', new Date(i.at * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }));
      cell('span', i.kind);
      cell('span', plural(i.rows, 'row', 'rows'));
      return row;
    }));
    if (r.items.length) links($('pastLinks'), [['Clear history', twice('Clear all ' + plural(r.items.length, 'file', 'files') + ' from the list?', async () => {
      const done = (await call('history-clear', {})).ok;
      if (view !== 'history') return;
      if (done) past(); else said(ERRORS.offline);
    }), 'acct-danger']]);
  }

  function settings() {
    dialog.querySelectorAll('[name=acctMode]').forEach((r) => { r.checked = r.value === app.mode(); });
    $('setHistory').classList.toggle('hidden', !signedIn);
    $('setKeep').checked = keepHistory;
    const s = app.saved();
    const parts = [s.clients && plural(s.clients, 'client', 'clients'), s.corrections && plural(s.corrections, 'correction', 'corrections'), s.setups && plural(s.setups, 'file setup', 'file setups'), s.codes && plural(s.codes, 'account code', 'account codes')].filter(Boolean);
    $('setSaved').textContent = (parts.length ? parts.join(', ') + '.' : 'Nothing yet. Importoro remembers how you set up each kind of file.') + ' This stays on this computer and is never sent to us.';
    links($('setLinks'), parts.length ? [app.isPro() && ['Save a backup', () => { app.backup(); said('Backup saved to your downloads.'); }],
      ['Clear it all', twice('Delete all of this for good?', () => { app.clearSaved(); settings(); said('Cleared from this browser.'); }), 'acct-danger']] : []);
  }
  dialog.querySelectorAll('[name=acctMode]').forEach((r) => r.addEventListener('change', () => { app.setMode(r.value); said('Saved.'); }));
  $('setKeep').addEventListener('change', async () => {
    const want = $('setKeep').checked;
    $('setKeep').disabled = true;
    const r = await call('settings', { keepHistory: want });
    $('setKeep').disabled = false;
    if (r.ok) { keepHistory = want; said(want ? 'Saved. Files you clean from now on are listed.' : 'Saved. New files won’t be listed. Clear the old ones under History.'); }
    else { $('setKeep').checked = !want; said(ERRORS[r.reason] || ERRORS.offline); }
  });

  // ---- Coming and going ----------------------------------------------------
  function known(r) { signedIn = r.email; since = r.since; keepHistory = r.keepHistory !== false; enabled = true; }
  function arrived(r) {
    known(r);
    keep(null);
    if (r.pro) { app.setManageUrl(r.manageUrl); app.setPro(true); } else app.renderPlan();
  }
  function left() { signedIn = null; app.renderPlan(); }
  async function signOut() {
    if (!(await call('logout', {})).ok) { said(ERRORS.offline); return; }
    left(); app.setPro(false); dialog.close();
    app.flash('You’re signed out.');
  }
  async function changePassword() {
    said('Sending a code…');
    const email = signedIn, r = await call('reset', { email });
    if (r.ok) { keep({ purpose: 'reset', email, ticket: r.ticket }); show('code'); } else { if (view === 'code') show('account'); said(ERRORS[r.reason] || ERRORS.offline); }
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
      if (r.ok) { const made = pending.purpose === 'signup'; arrived(r); show('account'); said(made ? 'Your account is ready.' : 'Your new password is saved. Other computers have been signed out.'); }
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
    const btn = $('accountSubmit'), from = view;
    if (btn.disabled) return;
    btn.disabled = true; message('');
    const r = await SUBMIT[view]($('acEmail').value.trim(), $('acPassword').value);
    btn.disabled = false;
    if (!r.ok && view === from) message(r.text || ERRORS[r.reason] || ERRORS.offline);
  });
  $('accountForm').addEventListener('input', () => message(''));
  $('accountToPlan').addEventListener('click', () => show('payment'));
  $('accountPassword').addEventListener('click', changePassword);
  $('accountClose').addEventListener('click', () => dialog.close());
  // Clicking the page beside the sidebar closes it.
  dialog.addEventListener('mousedown', (e) => { if (e.target === dialog) { e.preventDefault(); dialog.close(); } });

  function start(first) {
    if (first && !MENU[first] && first !== 'card') first = ''; // from the address bar
    if (first && (signedIn ? !['login', 'signup'].includes(first) : enabled || !FORMS[first])) return first;
    if (signedIn) return 'account';
    if (enabled && waiting()) return 'code';
    return app.isPro() ? 'payment' : enabled ? 'login' : 'card';
  }
  return {
    email: () => signedIn,
    // Opens at a section, or at the one that fits this visitor.
    async open(first) {
      if (!dialog.open) { if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', ''); }
      if (signedIn || first === 'card') { show(start(first)); return; }
      show('wait');
      const r = await call('');
      enabled = !!r.enabled;
      if (r.email) { known(r); app.renderPlan(); }
      if (view === 'wait') show(start(first)); else menu();
    },
    close: () => { if (dialog.open) dialog.close(); },
    // Only browsers that have signed in ask the server.
    async restore() {
      let hint = false;
      try { hint = document.cookie.includes('importoro_account_hint=1'); } catch (e) { /* cookies blocked */ }
      if (!hint) return;
      const r = await call('');
      if (r.enabled && r.email) { known(r); app.renderPlan(); }
    },
    record(file) { if (signedIn && keepHistory) call('history', file); },
  };
} };
