/* The Help button and chat on every page. It sends only what the visitor types here (with long numbers and
   email addresses blanked out) and never reads their file, their clients or anything else on the page.
   The chat isn't saved: closing or reloading the page clears it. A money problem is emailed to our own inbox (see worker/help.mjs). */
import { mask } from '/assets/mask.mjs';

const EMAIL = 'support@importoro.com';
// Answered on the spot, without the AI, so the most common questions work even when it's unavailable.
const QUICK = [
  ['Is my file uploaded anywhere?', 'No. Your file is read and cleaned inside your own browser, and it’s never sent to us or anyone else. This chat can’t see it either.'],
  ['Pro isn’t unlocked', 'Pro unlocks by itself in the browser you paid with. On another computer or browser, click Log in at the top of the home page, then enter the email you paid with and the last 4 digits of your card. If you didn’t pay by card, use the invoice number on your Stripe receipt. Still stuck? Email ' + EMAIL + '.'],
  ['How do I cancel?', 'Click Account at the top of the page, then Payment, then Manage plan, and cancel in Stripe. You keep Pro until the end of the period you paid for, and you won’t be charged again. If you see Log in instead of Account, log in first.'],
  ['My import was rejected', 'Which program rejected it, and what did the message say? Type it below, for example “Shopify says options are not unique”. The guides cover the most common ones: https://importoro.com/guides/'],
];
const SORRY = {
  'slow-down': 'That’s a lot of questions at once. Wait a minute and try again, or email ' + EMAIL + '.',
  other: 'The AI helper isn’t available right now. Email ' + EMAIL + ' and a person will read it.',
};

const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const history = [];
let busy = false, alerted = false, box = null;

// Text only, with our own pages and support address made clickable. Page links stay on whichever address the site is on.
function withLinks(text) {
  const out = document.createDocumentFragment();
  let at = 0;
  for (const m of text.matchAll(/https:\/\/importoro\.com(\/[\w\-/#]*)?|support@importoro\.com/g)) {
    out.append(text.slice(at, m.index));
    out.append(m[0] === EMAIL ? el('a', { href: mailto(), textContent: EMAIL })
      : el('a', { href: m[1] || '/', textContent: m[0].replace('https://', '').replace(/\/$/, '') }));
    at = m.index + m[0].length;
  }
  out.append(text.slice(at));
  return out;
}
function mailto() {
  const last = [...history].reverse().find((m) => m.role === 'user');
  return 'mailto:' + EMAIL + '?subject=' + encodeURIComponent('Help with Importoro') + (last ? '&body=' + encodeURIComponent('My question: ' + last.content + '\n\n') : '');
}

const log = el('div', { className: 'help-log' });
log.setAttribute('role', 'log');
const input = el('textarea', { id: 'helpInput', rows: 1, maxLength: 600, placeholder: 'Type your question' });
input.setAttribute('aria-label', 'Your question');
const send = el('button', { type: 'submit', className: 'help-send', textContent: 'Send' });
const form = el('form', { className: 'help-form' }, input, send);
const person = el('a', { href: mailto(), textContent: 'Email a person' });
const note = el('p', { className: 'help-note' }, 'This is an AI and it can be wrong. Questions go to Cloudflare’s AI to be answered and aren’t saved, but if you have a payment problem our team gets a copy so we can fix it. Please leave out card and bank details. ', person);
const close = el('button', { type: 'button', className: 'help-close', textContent: '✕' });
close.setAttribute('aria-label', 'Close help');
const panel = el('div', { id: 'helpPanel', className: 'help-panel', hidden: true },
  el('header', {}, el('div', {}, el('b', { id: 'helpTitle', textContent: 'Importoro help' }), el('span', { textContent: 'AI helper' })), close), log, form, note);
panel.setAttribute('role', 'dialog');
panel.setAttribute('aria-labelledby', 'helpTitle');
const open = el('button', { type: 'button', id: 'helpOpen', className: 'help-open', textContent: 'Help' });
open.setAttribute('aria-expanded', 'false');
open.setAttribute('aria-controls', 'helpPanel');

function say(who, text) {
  const line = el('div', { className: 'help-msg help-' + who }, el('span', { className: 'help-who', textContent: who === 'you' ? 'You: ' : 'Helper: ' }), withLinks(text));
  log.append(line);
  // Long answers are read from their first line, not their last.
  log.scrollTop = who === 'bot' ? line.offsetTop - 60 : log.scrollHeight;
  return line;
}
function toggle(show) {
  panel.hidden = !show;
  open.setAttribute('aria-expanded', String(show));
  document.documentElement.classList.toggle('help-is-open', show);
  (show ? input : open).focus();
}
// Shown under the answer to a money problem, so a person can write back.
function offerContact() {
  if (box) { log.append(box); return; }
  const email = el('input', { type: 'email', required: true, autocomplete: 'email', placeholder: 'you@example.com', maxLength: 200 });
  email.setAttribute('aria-label', 'Your email address');
  const go = el('button', { type: 'submit', textContent: 'Ask for a reply' });
  const said = el('p', { textContent: (alerted ? 'I’ve told our team about this. ' : '') + 'Want a person to write back? Leave the email you paid with:' });
  said.setAttribute('role', 'status');
  box = el('form', { className: 'help-contact' }, said, el('div', {}, email, go));
  box.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (go.getAttribute('aria-disabled')) return;
    go.setAttribute('aria-disabled', 'true');
    let ok = false;
    try {
      ok = (await fetch('/api/help/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.value.trim(), messages: history.slice(-6) }), signal: AbortSignal.timeout(20000) })).ok;
    } catch { /* offline or too slow */ }
    if (ok) { box.replaceChildren(el('p', { textContent: 'Thanks. A person will reply to ' + email.value.trim() + '.' })); input.focus(); }
    else { go.removeAttribute('aria-disabled'); said.replaceChildren(withLinks('That didn’t send. Please email ' + EMAIL + ' instead.')); }
  });
  log.append(box);
}
function remember(role, content) { history.push({ role, content }); person.href = mailto(); }

async function ask(question) {
  busy = true; send.setAttribute('aria-disabled', 'true');
  const safe = mask(question);
  say('you', safe);
  remember('user', safe);
  const wait = say('bot', '');
  wait.classList.add('help-wait');
  wait.append(el('span', { className: 'help-dots', textContent: 'Thinking' }));
  let reply = '', error = 'other', contact = false;
  try {
    const r = await fetch('/api/help', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: history.slice(-5), alerted }), signal: AbortSignal.timeout(30000) });
    const data = await r.json();
    contact = data.contact === true; alerted = alerted || data.alerted === true;
    if (r.ok && data.reply) reply = data.reply; else error = data.error;
  } catch { /* offline, blocked or too slow */ }
  wait.remove();
  say('bot', reply || SORRY[error] || SORRY.other);
  if (contact) offerContact();
  // A failed question is dropped, so the next one isn't sent with it.
  if (reply) remember('assistant', reply); else if (!contact) history.pop();
  busy = false; send.removeAttribute('aria-disabled');
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const question = input.value.trim();
  if (!question || busy) return;
  input.value = '';
  ask(question);
});
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
open.addEventListener('click', () => toggle(panel.hidden));
close.addEventListener('click', () => toggle(false));
panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); toggle(false); } });
// On a phone the panel covers the page, so following a link to somewhere on this page closes it.
log.addEventListener('click', (e) => { if (e.target.closest('a[href^="/#"]') && matchMedia('(max-width: 600px)').matches) toggle(false); });

// On a phone the button can land on top of another one. It fades out until the page has scrolled past.
const phone = matchMedia('(max-width: 600px)');
let waiting = false;
function stepAside() {
  waiting = false;
  const b = open.getBoundingClientRect();
  const covers = phone.matches && [b.left, (b.left + b.right) / 2, b.right - 1].some((x) => [b.top, (b.top + b.bottom) / 2, b.bottom - 1].some((y) =>
    document.elementsFromPoint(x, y).some((n) => n !== open && n.closest('a, button, input, select, textarea, summary, label'))));
  open.classList.toggle('help-aside', covers);
}
const look = () => { if (!waiting) { waiting = true; requestAnimationFrame(stepAside); } };
['scroll', 'resize'].forEach((type) => addEventListener(type, look, { passive: true }));
// The page also changes under it without scrolling, such as when a file has been cleaned.
new ResizeObserver(look).observe(document.body);

say('bot', 'Hi! Ask me anything about using Importoro, or pick one of these:');
const quick = el('div', { className: 'help-quick' });
for (const [q, a] of QUICK) {
  const b = el('button', { type: 'button', textContent: q });
  b.addEventListener('click', () => { if (busy) return; say('you', q); remember('user', q); say('bot', a); remember('assistant', a); input.focus(); });
  quick.append(b);
}
log.append(quick);

const css = el('link', { rel: 'stylesheet', href: '/assets/help.css' });
css.addEventListener('load', () => { document.body.append(open, panel); stepAside(); });
document.head.append(css);
