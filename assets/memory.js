/* Importoro: remembers corrections. Change "AMZN MKTP US*2K4X9" to "Amazon" once and the next
   file is changed the same way. Corrections are kept in this browser; nothing is sent anywhere. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ImportoroMemory = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MONTHS = new Set('jan feb mar apr may jun jul aug sep sept oct nov dec january february march april june july august september october november december'.split(' '));
  // Descriptions made only of these words are used for many different payees ("E-TRANSFER 1042"),
  // so one correction must not be applied to all of them.
  const GENERAL = new Set(('a ach and atm auth authorized autopay bank bill by card cash check cheque chq ck cr credit ' +
    'cd dd debit deposit direct dr e eft electronic etransfer etrf etrnsfr for from fund funds in instant interac internet inv invoice item memo misc ' +
    'mobile money no number of on online out p pad paid pay payment payments paypal pmt point pos pre preauthorized purchase ' +
    'received recurring ref reference sale send sent sq square stripe tfr the to transaction transfer trf trn trx txn venmo via visa ' +
    'mastercard web wire withdrawal wd xfer your zelle').split(' '));

  function words(text) {
    return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/['‘’]/g, '').split(/[^\p{L}\p{N}&]+/u).filter(Boolean);
  }
  /* The part of a description that stays the same every month: store numbers, reference codes and
     dates are left out, so "AMZN MKTP US*2K4X9" and "AMZN MKTP US*7H1Q3" are the same shop. */
  function key(text) {
    const all = words(text), digit = (w) => w !== undefined && /\p{N}/u.test(w);
    const kept = all.filter((w, i) => !digit(w) && !(MONTHS.has(w) && (digit(all[i - 1]) || digit(all[i + 1]))));
    return (kept.length ? kept : all).join(' ');
  }
  // Can this description be remembered, or would it catch unrelated payments?
  function specific(text) {
    return key(text).split(' ').some((w) => /\p{L}/u.test(w) && !GENERAL.has(w));
  }
  function find(rules, text) {
    const k = key(text);
    return k && rules && Object.prototype.hasOwnProperty.call(rules, k) ? rules[k] : null;
  }
  // Money in and money out are kept apart: Stripe paying you is a sale, Stripe charging you is a fee.
  function side(amount) { return amount > 0 ? 'in' : 'out'; }

  /* What one transaction should say. source is the bank's own description. */
  function resolve(source, amount, rules, Cat) {
    const rule = find(rules, source);
    const name = (rule && rule.name) || source;
    let category = rule && rule[side(amount)];
    const used = !!((rule && rule.name && rule.name !== source) || category);
    if (!category && Cat) {
      category = Cat.categorize(source, amount).category;
      if (name !== source && (category === Cat.UNCATEGORIZED || category === Cat.OTHER_INCOME)) category = Cat.categorize(name, amount).category;
    }
    return { name, category: category || '', used };
  }

  /* Returns a new set of rules with one value changed. field is 'name', 'in' or 'out'; an empty value forgets it. */
  function learn(rules, source, field, value) {
    const next = Object.assign({}, rules), k = key(source);
    const rule = Object.assign({ from: String(source) }, find(rules, source));
    if (value) rule[field] = value; else delete rule[field];
    if (rule.name || rule.in || rule.out) next[k] = rule; else delete next[k];
    return next;
  }

  const general = (w) => GENERAL.has(words(w).join(''));
  return { key, specific, general, find, side, resolve, learn };
}));
