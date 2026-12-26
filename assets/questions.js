/* Importoro: a list of payments nobody can identify, for the client to explain. The answers are read
   back in and put next to the bank's own description. Nothing is sent anywhere; the person emails the file. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./memory.js'), require('./categories.js'), require('./transfers.js'));
  else root.ImportoroQuestions = factory(root.ImportoroMemory, root.CleanSheetCategories, root.ImportoroTransfers);
}(typeof self !== 'undefined' ? self : this, function (M, Cat, T) {
  'use strict';
  const HEAD = ['Ref', 'Date', 'Bank description', 'Money in', 'Money out', 'What was this for?'];

  // What people type when they can't answer. The question stays open.
  const NO_ANSWER = /^\W*(i )?(don.?t know|do not know|dunno|idk|no idea|not sure|unsure|unknown|n\W?a|none|tbd|will check|let me check)?\W*$/i;
  const SAME = /^\W*(same( as)?( the)?( above| before| last( one)?)?|ditto|as above)\W*$|^["”]$/i;

  // A short name for a question that stays the same whenever the same file is opened again.
  function hash(text) {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
    return ('000000' + h.toString(36).toUpperCase()).slice(-7);
  }
  /* rows: [{ date, amount, source, category, own, known }]. known: the person has already corrected it. */
  function refs(rows) {
    const seen = new Map();
    return rows.map((x) => {
      const id = 'Q-' + hash(T.key(x.date, Math.round(x.amount * 100), x.source)), n = (seen.get(id) || 0) + 1;
      seen.set(id, n);
      return n > 1 ? id + '-' + n : id;
    });
  }
  function asks(x) {
    if (x.own || x.known || !x.amount || Number.isNaN(x.amount)) return false;
    if (x.category === Cat.UNCATEGORIZED || x.category === Cat.OTHER_INCOME) return true;
    return x.category === 'Transfer' && !M.specific(x.source); // "E-TRANSFER 1042" doesn't say who it went to
  }
  // The questions, biggest amounts first.
  function list(rows, least) {
    const ids = refs(rows);
    return rows.map((x, i) => Object.assign({ i, ref: ids[i] }, x)).filter((x) => asks(x) && Math.abs(x.amount) >= (least || 0))
      .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount) || a.i - b.i);
  }
  function sheet(questions) {
    return [HEAD].concat(questions.map((x) => [x.ref, x.date, x.source, x.amount > 0 ? x.amount.toFixed(2) : '', x.amount < 0 ? (-x.amount).toFixed(2) : '', '']));
  }
  /* The client's file, as rows of text. Answers { answers: { ref: text }, blank } or { error }. */
  function read(table) {
    const at = table.findIndex((r) => r.some((c) => /^\W*ref\W*$/i.test(c)) && r.some((c) => /what was this for/i.test(c)));
    if (at === -1) return { error: 'This doesn’t look like the question list. Choose the file your client filled in, with the Ref and “What was this for?” columns still in it.' };
    const ref = table[at].findIndex((c) => /^\W*ref\W*$/i.test(c)), ans = table[at].findIndex((c) => /what was this for/i.test(c));
    const answers = {}; let blank = 0, above = '';
    table.slice(at + 1).forEach((r) => {
      const m = /Q-[0-9A-Z]{7}(-\d+)?/i.exec(r[ref] || '');
      if (!m) return;
      let text = String(r[ans] || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      if (SAME.test(text)) text = above; else if (NO_ANSWER.test(text)) text = '';
      above = text;
      if (text) answers[m[0].toUpperCase()] = text; else blank++;
    });
    return { answers, blank };
  }
  // What a row says once it's been answered.
  function resolve(source, amount, answer) {
    const exact = Cat.CATEGORIES.find((c) => c.toLowerCase() === answer.toLowerCase());
    return { name: source + ': ' + answer, category: exact || (amount < 0 && /^(for )?(personal|my own|private)\b/i.test(answer) ? 'Owner draw' : '') || Cat.categorize(answer, amount).category };
  }
  return { HEAD, refs, asks, list, sheet, read, resolve };
}));
