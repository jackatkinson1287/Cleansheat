/* Importoro: compares this month's cleaned supplier price list with an earlier one and says what
   went up, went down, is new or is gone. Runs in the browser; nothing is sent anywhere. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./cleaner.js'));
  else root.ImportoroPrices = factory(root.CleanSheet);
}(typeof self !== 'undefined' ? self : this, function (C) {
  'use strict';

  const COLS = {
    sku: /^(variant )?sku$/i, barcode: /^(variant )?barcodes?$/i, title: /^title$/i, handle: /^(url )?handle$/i,
    option: /^option ?\d value$/i,
  };
  const PRICES = [['Price', /^(variant )?price$/i], ['Cost per item', /^cost per item$/i], ['Compare-at price', /^(variant )?compare[- ]at price$/i]];
  const BIG = 50; // percent: a jump this large is often a typo in the list
  const col = (headers, re) => headers.findIndex((h) => re.test(String(h).trim()));
  const text = (v) => String(v == null ? '' : v).trim();
  const id = (v) => text(v).toUpperCase().replace(/\s+/g, ' ');

  // Reads a cleaned file into products keyed by SKU (or barcode, or name and options).
  function index(file, by) {
    const h = file.headers, k = by === 'name' ? -1 : col(h, COLS[by]);
    const ti = col(h, COLS.title), opts = h.map((x, i) => (COLS.option.test(String(x).trim()) ? i : -1)).filter((i) => i !== -1);
    const prices = PRICES.map(([name, re]) => [name, col(h, re)]);
    const items = new Map(), repeated = new Set();
    let unnamed = 0, title = '';
    file.rows.forEach((r, row) => {
      if (ti !== -1 && text(r[ti])) title = text(r[ti]);
      const options = opts.map((i) => text(r[i])).filter(Boolean);
      const key = k !== -1 ? id(r[k]) : title ? id([title].concat(options).join(' / ')) : '';
      if (!key) { if (r.some((c) => text(c))) unnamed++; return; }
      if (items.has(key)) { repeated.add(key); return; }
      const p = {};
      prices.forEach(([name, i]) => {
        if (i === -1 || !text(r[i])) return;
        const n = C.parseAmount(r[i]);
        if (!Number.isNaN(n)) p[name] = n;
      });
      items.set(key, { key, row, title: [title].concat(options).join(' / '), code: k === -1 ? '' : text(r[k]), prices: p });
    });
    return { items, repeated, unnamed };
  }
  function share(a, b, by) {
    const x = index(a, by).items, y = index(b, by).items;
    let n = 0; y.forEach((_, k) => { if (x.has(k)) n++; });
    return n;
  }

  /* before and now are cleaned files: { headers, rows }. */
  function compare(before, now) {
    const has = (f, re) => col(f.headers, re) !== -1;
    const ways = ['sku', 'barcode'].filter((w) => has(before, COLS[w]) && has(now, COLS[w]));
    if (has(before, COLS.title) && has(now, COLS.title)) ways.push('name');
    if (!ways.length) return { error: 'We couldn’t match these two lists. Both need a SKU, barcode or product name column.' };
    const fields = PRICES.filter(([, re]) => has(before, re) && has(now, re)).map((p) => p[0]);
    if (!fields.length) return { error: 'We couldn’t compare these two lists, because they don’t both have the same kind of price column.' };
    // SKU first; another way is only used when no SKU at all appears in both lists.
    const by = ways.find((w) => share(before, now, w) > 0);
    if (!by) return { error: 'None of the products in this list are in the other one. Check that both lists are from the same supplier.' };
    const a = index(before, by), b = index(now, by);
    const changed = [], added = [], gone = [];
    let same = 0;
    b.items.forEach((n) => {
      const o = a.items.get(n.key);
      if (!o) { added.push(n); return; }
      // A SKU listed twice has no single price to compare, so it's reported instead of guessed.
      if (a.repeated.has(n.key) || b.repeated.has(n.key)) return;
      let any = false;
      fields.forEach((field) => {
        const was = o.prices[field], is = n.prices[field];
        if (was === undefined || is === undefined || Math.round(was * 100) === Math.round(is * 100)) return;
        const percent = was ? Math.round((is - was) / Math.abs(was) * 1000) / 10 : null;
        changed.push({ key: n.key, code: n.code, title: n.title, row: n.row, field, was, is, percent, up: is > was, big: percent === null || Math.abs(percent) >= BIG || is === 0 });
        any = true;
      });
      if (!any) same++;
    });
    a.items.forEach((o) => { if (!b.items.has(o.key)) gone.push(o); });
    changed.sort((x, y) => Math.abs(y.percent === null ? 1e9 : y.percent) - Math.abs(x.percent === null ? 1e9 : x.percent));
    const products = (list) => new Set(list.map((c) => c.key)).size;
    const repeated = [...b.items.keys()].filter((k) => a.items.has(k) && (a.repeated.has(k) || b.repeated.has(k)));
    return { by, fields, changed, added, gone, same, repeated, unnamed: b.unnamed,
      up: products(changed.filter((c) => c.up)), down: products(changed.filter((c) => !c.up)), big: products(changed.filter((c) => c.big)) };
  }

  function headline(r) {
    const n = (k, one, many) => (k ? [k.toLocaleString() + ' ' + (k === 1 ? one : many)] : []);
    const parts = [].concat(n(r.up, 'price went up', 'prices went up'), n(r.down, 'price went down', 'prices went down'), n(r.added.length, 'new product', 'new products'), n(r.gone.length, 'product gone', 'products gone'));
    return parts.length ? parts.join(', ') : 'Nothing changed since the earlier list';
  }

  /* The rows to import: every row of each product that changed or is new. Whole products are kept
     together, because Shopify needs all of a product's variants in the file. */
  function rowsToUpdate(now, r) {
    const hit = new Set(r.changed.map((c) => c.row).concat(r.added.map((x) => x.row)));
    const hi = col(now.headers, COLS.handle), ti = col(now.headers, COLS.title);
    let last = '';
    const group = now.rows.map((row, i) => { const g = (hi !== -1 && id(row[hi])) || (ti !== -1 && id(row[ti])) || last || 'row ' + i; last = g; return g; });
    const keep = new Set([...hit].map((i) => group[i]));
    return now.rows.filter((_, i) => keep.has(group[i]));
  }
  function report(r) {
    const money = (n) => (n === undefined ? '' : C.formatMoney(n)), first = r.fields[0];
    const out = [['What changed', r.by === 'barcode' ? 'Barcode' : 'SKU', 'Product', 'Column', 'Before', 'Now', 'Change (%)', 'Check']];
    r.changed.forEach((c) => out.push([c.up ? 'Price went up' : 'Price went down', c.code, c.title, c.field, money(c.was), money(c.is), c.percent === null ? '' : c.percent.toFixed(1), c.big ? 'Big change' : '']));
    r.added.forEach((x) => out.push(['New', x.code, x.title, first, '', money(x.prices[first]), '', '']));
    r.gone.forEach((x) => out.push(['Gone', x.code, x.title, first, money(x.prices[first]), '', '', '']));
    r.repeated.forEach((k) => out.push(['Listed more than once, not compared', r.by === 'name' ? '' : k, r.by === 'name' ? k : '', '', '', '', '', 'Check']));
    return out;
  }

  return { compare, headline, rowsToUpdate, report };
}));
