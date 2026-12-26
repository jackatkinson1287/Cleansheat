/* Importoro: spots money moved between a person's own accounts. $500 leaving checking and $500
   reaching savings are one transfer, not spending and income. Runs in the browser; nothing is sent anywhere. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./yearcheck.js'), require('./categories.js'));
  else root.ImportoroTransfers = factory(root.ImportoroYearCheck, root.CleanSheetCategories);
}(typeof self !== 'undefined' ? self : this, function (Y, Cat) {
  'use strict';

  const MAX_DAYS = 5; // a card payment sent on a Friday can arrive the next Wednesday
  const OWN = new Set(['Transfer', 'Credit card payment']);
  // These go to and from other people just as often, so they aren't enough on their own.
  const PEOPLE = /zelle|venmo|cash ?app|interac|e-?transfer|etrf|wire|\batm\b|cash (withdrawal|deposit)/i;
  const PAYMENT = /\b(pay|pmt|pymt|paym\w*|autopay|e-?pay\w*|card|crd|visa|mastercard|amex|discover)\b/i;

  const plain = (s) => String(s || '').replace(/^'/, '').replace(/\s+/g, ' ').trim().toLowerCase();
  // What a transaction is called in every place it appears: the statement it came from and the combined file.
  const key = (date, cents, text) => date + '|' + cents + '|' + plain(text);

  /* How sure the wording is: 2 names a transfer or card payment, 1 could be one, 0 is something else. */
  function wording(text, cents) {
    const c = Cat.categorize(text, cents / 100).category;
    if (OWN.has(c)) return PEOPLE.test(text) ? 1 : 2;
    return c === Cat.UNCATEGORIZED || c === Cat.OTHER_INCOME ? 1 : 0;
  }

  // "chequing-2026-01.csv" and "chequing-2026-02.csv" are the same account.
  function nameKey(name) {
    return String(name).toLowerCase().replace(/\.[a-z0-9]{2,5}$/, '')
      .replace(/(?<![a-z])(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sept?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)(?![a-z])/g, ' ')
      .replace(/\d+/g, ' ').replace(/[^a-z]+/g, ' ').trim();
  }

  // What kind of account the file's name says it is, if it does.
  const KINDS = [/che(ck|qu)ing|\bch[eq]+q?\b|current/, /saving/, /visa|master ?card|amex|credit|card|discover/, /paypal|stripe|square/, /loan|line of credit|mortgage/];
  const kindOf = (f) => (f.card ? 2 : KINDS.findIndex((k) => k.test(f.called)));

  function read(parts, dateFormat) {
    return parts.map((p, file) => {
      const r = p.result, di = r.headers.indexOf('Date'), s = Y.summarise(p.name, r, dateFormat);
      const rows = r.rows.map((row, i) => {
        const cents = Math.round(((r.items && r.items[i].amount) || 0) * 100), text = r.sources ? r.sources[i] : row[di + 1];
        return { file, name: p.name, date: row[di], day: Y.dayOf(row[di], dateFormat), cents, text, key: key(row[di], cents, text) };
      }).filter((x) => x.cents && x.day !== null);
      return Object.assign(s, { file, rows, called: nameKey(p.name), card: !!r.stats.cardFlipped });
    });
  }

  /* Which files belong to the same account? Files of one account follow each other in time; two files
     covering the same days are two accounts, unless they share the same transactions. */
  function accounts(files) {
    const groups = [];
    files.filter((f) => f.start !== null).sort((a, b) => a.start - b.start || a.end - b.end).forEach((f) => {
      const keys = new Set(f.rows.map((x) => x.key));
      const shares = (g) => { let n = 0; g.forEach((m) => m.rows.forEach((x) => { if (keys.has(x.key)) n++; })); return n >= Math.min(2, f.rows.length); };
      // Statements of one account can overlap by a day or two at the edges.
      const slack = (m) => (m.called === f.called && f.end - f.start > 10 && m.end - m.start > 10 ? 3 : 0);
      const follows = (g) => g.every((m) => f.start >= m.end - slack(m) || m.start >= f.end - slack(m));
      const alike = (g) => g.every((m) => kindOf(m) === -1 || kindOf(f) === -1 || kindOf(m) === kindOf(f));
      const free = groups.filter((g) => follows(g) && alike(g));
      const last = (g) => g[g.length - 1];
      const home = groups.find((g) => f.rows.length && shares(g))
        || free.find((g) => f.opening !== null && last(g).closing === f.opening)
        || free.find((g) => last(g).called === f.called)
        || free[0];
      if (home) home.push(f); else groups.push([f]);
    });
    return groups;
  }
  function label(group) {
    const names = new Set(group.map((f) => f.called));
    const text = names.size === 1 ? group[0].called : '';
    return text ? text[0].toUpperCase() + text.slice(1) : group[0].name;
  }

  /* parts: [{ name, result }] from the cleaner. Answers the pairs found, and the files grouped by account. */
  function find(parts, dateFormat) {
    const files = read(parts, dateFormat), groups = accounts(files);
    const accountOf = new Map();
    groups.forEach((g, i) => g.forEach((f) => accountOf.set(f.file, i)));
    const labels = groups.map(label);
    const shown = labels.map((l, i) => (labels.indexOf(l) === i && labels.lastIndexOf(l) === i ? l : groups[i][0].name));
    const result = { pairs: [], accounts: groups.map((g, i) => ({ label: shown[i], files: g.map((f) => f.file) })) };
    if (groups.length < 2) return result;

    const seen = groups.map(() => new Set()), outs = [], ins = new Map();
    files.forEach((f) => {
      const a = accountOf.get(f.file);
      if (a === undefined) return;
      const mine = new Set();
      f.rows.forEach((x) => {
        if (seen[a].has(x.key)) return; // the same row in an overlapping statement
        mine.add(x.key);
        const y = Object.assign({ account: a, sure: wording(x.text, x.cents) }, x);
        if (x.cents < 0) outs.push(y); else if (ins.has(x.cents)) ins.get(x.cents).push(y); else ins.set(x.cents, [y]);
      });
      mine.forEach((k) => seen[a].add(k));
    });
    const options = [];
    outs.forEach((o) => (ins.get(-o.cents) || []).forEach((n) => {
      const gap = n.day - o.day;
      if (n.account === o.account || Math.abs(gap) > MAX_DAYS) return;
      const card = n.sure === 2 && Cat.categorize(n.text, 1).category === 'Credit card payment';
      if (Math.max(o.sure, n.sure) < 2) return;
      if (Math.min(o.sure, n.sure) === 0 && !(card && PAYMENT.test(o.text))) return;
      // Money can't arrive before it leaves, but banks and cards date things differently by a day or two.
      options.push({ o, n, rank: Math.abs(gap) * 2 + (gap < 0 ? 1 : 0) - (o.sure + n.sure) });
    }));
    const used = new Set();
    options.sort((a, b) => a.rank - b.rank || a.o.day - b.o.day).forEach(({ o, n }) => {
      if (used.has(o) || used.has(n)) return;
      used.add(o); used.add(n);
      const kind = [o, n].some((x) => Cat.categorize(x.text, x.cents / 100).category === 'Credit card payment') ? 'Credit card payment' : 'Transfer';
      const side = (x) => ({ account: shown[x.account], name: x.name, date: x.date, day: x.day, text: x.text, key: x.key });
      result.pairs.push({ id: o.key + '>' + n.key, cents: n.cents, kind, out: side(o), in: side(n) });
    });
    result.pairs.sort((a, b) => a.out.day - b.out.day || b.cents - a.cents);
    return result;
  }

  // How many times each transaction is part of a pair: { key: [kind, kind…] }.
  function marks(pairs) {
    const m = new Map();
    pairs.forEach((p) => [p.out, p.in].forEach((x) => m.set(x.key, (m.get(x.key) || []).concat(p.kind))));
    return m;
  }
  function report(pairs) {
    return [['Amount', 'Left on', 'From', 'Description there', 'Arrived on', 'To', 'Description there', 'Kind']].concat(pairs.map((p) =>
      [(p.cents / 100).toFixed(2), p.out.date, p.out.account, p.out.text, p.in.date, p.in.account, p.in.text, p.kind]));
  }
  return { find, marks, report, key, nameKey };
}));
