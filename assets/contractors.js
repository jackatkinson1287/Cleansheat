/* Importoro: what each contractor was paid in a year, for US 1099 forms. Only money that left a bank account
   counts: card payments are reported by the card company. Amounts are counted in cents. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./yearcheck.js'), require('./categories.js'), require('./memory.js'), require('./transfers.js'));
  else root.ImportoroContractors = factory(root.ImportoroYearCheck, root.CleanSheetCategories, root.ImportoroMemory, root.ImportoroTransfers);
}(typeof self !== 'undefined' ? self : this, function (Y, Cat, M, T) {
  'use strict';

  // Ways of paying a person. Shops are hardly ever paid like this.
  const BY_HAND = /\b(zelle|wire|e-?transfer|interac|bill ?pay(ment)?|che(ck|que)|chq|ck)\b/i;
  const APP = /\b(pay ?pal|venmo|cash ?app|upwork|fiverr)\b/i;
  const SERVICES = new Set(['Contractors', 'Professional fees', 'Rent']);
  const NOT_PEOPLE = new Set(['Payroll', 'Taxes & licenses', 'Loan payment', 'Credit card payment', 'Bank fees', 'Insurance']);
  const COMPANY = /\b(inc|incorporated|corp|corporation)\b\.?/i;
  const LAWYER = /\b(law|legal|attorneys?|lawyers?)\b/i;
  const BACK = /\b(refund|returned|return|reversal|reversed|rejected)\b/i;
  // What banks print after the name: "SAMS PLUMBING DES:PAYMENT ID:9931", "MARIA LOPEZ ON 11/02 REF # 8841".
  const AFTER = /^(on|ref|conf|confirmation|id|web|ppd|ccd|trace|memo|inv|invoice|for|via|des|indn|orig|sec|descr?|entry|trn|eff|date|recurring)$/i;

  /* Who was paid, from the bank's own words. '' when they don't say. */
  function payee(text) {
    const named = /\b(?:orig co name|bnf|beneficiary):\s*(.+?)(?=\s+(orig|co entry|desc|sec|id|srf|trn|bnf)\b|$)/i.exec(text), out = [];
    for (const raw of (named ? named[1] : String(text || '')).split(/[\s*]+/)) {
      const w = raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.]+$/gu, ''), bare = w.split(':')[0];
      if (!w) continue;
      const code = /\d/.test(w) && !/^\d[a-z]{2}$/i.test(w);
      if (!out.length) { if (!code && !M.general(w) && !AFTER.test(bare)) out.push(w); continue; }
      if (code || AFTER.test(bare)) break;
      out.push(w);
    }
    while (out.length && M.general(out[out.length - 1])) out.pop();
    return out.join(' ');
  }
  const LEAD_BACK = /^\W*((zelle|wire|payment|e-?transfer|check|cheque)\s+)*(refund|returned|return|reversal|reversed|rejected)( of| from| to| payment)*\s+/i;
  const fromAnswer = (text) => text.replace(/^\W*(this was |it was )?(paid |payment )?(to |for )?/i, '').split(/\s*(?:[,;(–—]|\s-\s|\bfor\b)/i)[0].trim() || text;
  // "Sam's Plumbing LLC" and "SAMS PLUMBING" are the same business.
  const keyOf = (name) => M.key(name).replace(/( (llc|inc|incorporated|corp|corporation|co|ltd|pllc|pc))+$/, '');

  // The IRS raised the amount from $600 to $2,000 for payments made after 2025.
  const limit = (year) => (year >= 2026 ? 200000 : 60000);
  // January 31, or the next working day.
  function due(year) {
    const d = new Date(Date.UTC(year + 1, 0, 31)), w = d.getUTCDay();
    if (w === 6 || w === 0) d.setUTCDate(d.getUTCDate() + (w === 6 ? 2 : 1));
    return d.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
  }

  // Is this a card statement? By its signs, its name, or because it receives card payments.
  const CARD_NAME = /(^|[^a-z])(visa|master ?card|amex|american express|discover|credit ?card|card)([^a-z]|$)/i;
  function onCard(name, items, flagged) {
    return !!flagged || CARD_NAME.test(String(name || '').replace(/[_.-]+/g, ' ')) || items.some((x) => x.category === 'Credit card payment' && x.amount > 0);
  }

  /* items: [{ date, amount, source, name, answer, category, own, known, card }].
     Returns { years: [{ year, people, unnamed, unnamedCents }] }, newest year first. */
  function build(items, dateFormat) {
    const years = new Map();
    items.forEach((x) => {
      if (x.own || !x.amount || Number.isNaN(x.amount) || x.category === 'Owner draw') return;
      const day = Y.dayOf(x.date, dateFormat);
      if (day === null) return;
      const back = x.amount > 0;
      if (back && !BACK.test(x.source)) return;
      const cents = Math.round(Math.abs(x.amount) * 100), hand = BY_HAND.test(x.source) || APP.test(x.source), renamed = x.known && !x.answer && x.name && x.name !== x.source;
      const open = x.category === 'Transfer' || x.category === Cat.UNCATEGORIZED;
      if (!back && !(SERVICES.has(x.category) || (open && (hand || x.known || T.wording(x.source, -cents) < 2)) || (hand && !NOT_PEOPLE.has(x.category)))) return;
      const name = x.answer ? fromAnswer(x.answer) : renamed ? x.name : payee(back ? x.source.replace(LEAD_BACK, '') : x.source);
      const year = Math.floor(Y.monthOf(day) / 12);
      if (!years.has(year)) years.set(year, { year, people: new Map(), unnamed: 0, unnamedCents: 0 });
      const y = years.get(year), key = name && M.specific(name) ? keyOf(name) : '';
      if (!key) { if (!back && hand && !x.card) { y.unnamed++; y.unnamedCents += cents; } return; }
      const p = y.people.get(key) || { key, name, cents: 0, count: 0, elsewhere: 0, hand: false, service: false, payments: [], back: 0 };
      if (back) { p.back += cents; y.people.set(key, p); return; }
      // The clearest spelling: one typed by a person, else the longest.
      if ((x.answer || renamed) ? !p.typed : !p.typed && name.length > p.name.length) p.name = name;
      if (x.answer || renamed) p.typed = true;
      if (x.card || APP.test(x.source)) p.elsewhere += cents;
      else { p.cents += cents; p.count++; p.payments.push({ date: x.date, cents, source: x.source }); }
      if (hand && open) p.hand = true; // a check for "New laptop from Dell" isn't pay for work
      if (SERVICES.has(x.category)) p.service = true;
      y.people.set(key, p);
    });
    const out = [...years.values()].map((y) => {
      const people = [...y.people.values()].filter((p) => p.count || p.elsewhere).map((p) => {
        p.cents = Math.max(0, p.cents - p.back);
        p.company = COMPANY.test(p.name) && !LAWYER.test(p.name);
        p.likely = p.cents > 0 && !p.company && (p.hand || p.service);
        return p;
      }).sort((a, b) => b.likely - a.likely || b.cents - a.cents || b.elsewhere - a.elsewhere);
      return Object.assign({}, y, { people });
    }).filter((y) => y.people.length || y.unnamed).sort((a, b) => b.year - a.year);
    return { years: out };
  }

  const dollars = (cents) => '$' + (cents / 100).toLocaleString('en-US');
  const chosen = (y, picks) => y.people.filter((p) => (picks && p.key in picks ? picks[p.key] : p.likely));
  const over = (y, picks) => chosen(y, picks).filter((p) => p.cents >= limit(y.year));
  // Paid enough to need a form, but the bank's wording doesn't show what it was for.
  const unsure = (y, picks) => y.people.filter((p) => p.cents >= limit(y.year) && !p.likely && !p.company && !(picks && p.key in picks));
  function note(p, year) {
    if (!p.cents && p.elsewhere) return 'Paid by card or app, which usually reports it';
    if (p.company) return 'Looks like a corporation, which usually doesn’t need a form';
    if (p.cents >= limit(year) && !p.likely) return 'Tick this if it was for services or rent';
    return p.cents >= limit(year) ? 'Likely needs a 1099' : 'Under ' + dollars(limit(year));
  }
  function sheet(y, picks) {
    return [['Paid to', 'Year', 'Payments', 'Total paid from the bank', 'Paid by card or app (not counted)', 'Note', 'Have their W-9?', 'Address']]
      .concat(chosen(y, picks).map((p) => [p.name, y.year, p.count, (p.cents / 100).toFixed(2), p.elsewhere ? (p.elsewhere / 100).toFixed(2) : '', note(p, y.year), '', '']));
  }

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function report(y, picks, client, today) {
    const list = chosen(y, picks), need = over(y, picks), rest = list.filter((p) => !need.includes(p)), max = dollars(limit(y.year));
    const table = (l) => `<table><tr><th>Paid to</th><th class="n">Payments</th><th class="n">Total</th><th>Have their W-9?</th></tr>${l.map((p) => `<tr><td>${esc(p.name)}</td><td class="n">${p.count}</td><td class="n">${Y.money(p.cents)}</td><td><i></i></td></tr>`).join('')}</table>`;
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc((client ? client + ' ' : '') + 'contractor totals ' + y.year)}</title><style>
@page{margin:14mm}body{font:12px/1.4 -apple-system,"Segoe UI",Arial,sans-serif;color:#111827;margin:0}h1{font-size:22px;margin:0}h2{font-size:14px;margin:18px 0 4px}p{margin:2px 0}
table{width:100%;border-collapse:collapse}th{text-align:left;font-size:10.5px;color:#6b7280}td,th{padding:5px 6px;border-bottom:1px solid #e5e7eb}.n{text-align:right;white-space:nowrap}th+th{width:15%}th:last-child,td:last-child{width:20%;padding-left:24px}tr{break-inside:avoid}i{display:inline-block;width:12px;height:12px;border:1px solid #6b7280;border-radius:2px}footer{margin-top:18px;color:#6b7280;font-size:10.5px}</style></head><body>
<h1>Contractor totals ${y.year}${client ? ': ' + esc(client) : ''}</h1><p>${need.length ? `${need.length} ${need.length === 1 ? 'person or business was' : 'people or businesses were'} paid ${max} or more. Form 1099-NEC is due ${due(y.year)}.` : `Nobody on this list was paid ${max} or more.`}</p>
${need.length ? `<h2>Paid ${max} or more</h2>${table(need)}` : ''}${rest.length ? `<h2>Paid less than ${max}</h2>${table(rest)}` : ''}
<footer>${y.unnamed ? `${y.unnamed} ${y.unnamed === 1 ? 'payment' : 'payments'} (${Y.money(y.unnamedCents)}) ${y.unnamed === 1 ? 'doesn’t' : 'don’t'} say who was paid and ${y.unnamed === 1 ? 'isn’t' : 'aren’t'} counted. ` : ''}Counts money paid from the bank accounts in these statements. Card and app payments are left out because the card company or app usually reports them. Cash and accounts that aren’t here are missing. Rent usually goes on Form 1099-MISC. ${y.year > 2026 ? `The IRS may have raised the ${max} limit for ${y.year}, so check it. ` : ''}This is a starting point, not tax advice. Prepared with Importoro on ${esc(today)}.</footer></body></html>`;
  }
  return { payee, onCard, limit, due, build, chosen, over, unsure, note, sheet, report, dollars };
}));
