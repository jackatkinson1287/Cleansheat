const test = require('node:test');
const assert = require('node:assert');
const C = require('../assets/cleaner.js');
const run = (csv) => C.cleanCsv(csv, { preset: 'shopify', extras: true });
const col = (r, h) => r.rows.map((row) => row[r.headers.indexOf(h)]);

test('off by default: output is unchanged', () => {
  const r = C.cleanCsv('Title,Price\nMug,12\n', { preset: 'shopify' });
  assert.deepEqual(r.headers, ['Title', 'Price']);
});

test('fills blank handles, keeping variants on their product and making clashes unique', () => {
  const r = run('Title,URL handle,Size,Price\nBlack Sunglasses,,S,10\n,,M,10\nCafé Mug,,,5\nBlack Sunglasses!,,,9\nTote,my-tote,,4\n');
  assert.deepEqual(col(r, 'URL handle'), ['black-sunglasses', 'black-sunglasses', 'cafe-mug', 'black-sunglasses-2', 'my-tote']);
  assert.ok(r.stats.notes.some((n) => /Filled in 4 missing URL handles/.test(n)));
});

test('adds SEO title and description on the first row of each product only, within length limits', () => {
  const long = 'A'.repeat(10) + ' ' + 'word '.repeat(80);
  const r = run('Title,Handle,Body (HTML),Option1 Value\nMug,mug,"<p>Big <b>mug</b> &amp; saucer</p>",Red\nMug,mug,,Blue\nPlate,plate,"' + long + '",\n');
  assert.ok(r.headers.includes('SEO Title') && r.headers.includes('SEO Description'), 'legacy Shopify files get legacy column names');
  assert.deepEqual(col(r, 'SEO Title'), ['Mug', '', 'Plate']);
  const d = col(r, 'SEO Description');
  assert.equal(d[0], 'Big mug & saucer');
  assert.equal(d[1], '');
  assert.ok(d[2].length <= 320 && d[2].endsWith('…'));
});

test('builds tags from vendor and type, and tidies existing tags', () => {
  const r = run('Title,Vendor,Type,Tags\nMug,Acme,Kitchen,\nPlate,Acme,Kitchen,"sale; Sale | new,  new "\n');
  assert.deepEqual(col(r, 'Tags'), ['Acme, Kitchen', 'sale, new']);
  const n = run('Title,Brand\nMug,Acme\n');
  assert.deepEqual(col(n, 'Tags'), ['Acme']);
});

test('repairs image links it can, and flags the ones Shopify can’t download', () => {
  const r = run('Title,Image Src\nA,www.example.com/a.jpg\nB,https://www.dropbox.com/s/xyz/b.jpg?dl=0\nC,https://drive.google.com/file/d/AbC_12-x/view?usp=sharing\nD,C:\\pics\\d.jpg\nE,https://cdn.shop.com/my photo.png\nF,\n');
  assert.deepEqual(col(r, 'Image Src'), [
    'https://www.example.com/a.jpg',
    'https://www.dropbox.com/s/xyz/b.jpg?raw=1',
    'https://drive.google.com/uc?export=view&id=AbC_12-x',
    'C:\\pics\\d.jpg',
    'https://cdn.shop.com/my%20photo.png',
    '',
  ]);
  assert.ok(r.stats.warnings.some((w) => /^1 image link isn’t a web address Shopify can download \(row 4\)/.test(w)));
});

const M = require('../assets/messages.js');
test('a row with no product name is pointed out, and never joined to the product above', () => {
  const r = run('Title,Size,SKU,Price,Image\nCreme Candle,Small,CC-1,12,https://a.com/a.jpg\n,,CC-9,9,\n,,CC-10,8,photo.jpg\nTee,S,T1,5,\n,M,T2,5,\n');
  assert.deepEqual(col(r, 'URL handle'), ['creme-candle', '', '', 'tee', 'tee']);
  assert.match(r.stats.warnings[0], /^2 products have no name \(rows 2, 3\)\. Shopify needs a Title/);
  assert.ok(r.stats.warnings.some((w) => /\(row 3\)/.test(w)), 'the image warning uses the same row numbers as the preview');
  assert.equal(M.explain(r.stats.warnings[0]).title, '2 products have no name');
});

test('no-name rows are found without the extras, and by handle in a Shopify export', () => {
  const plain = C.cleanCsv('Title,Price\nMug,12\n,9\n', { preset: 'shopify' });
  assert.match(plain.stats.warnings[0], /^1 product has no name \(row 2\)/);
  const ex = C.cleanCsv('Handle,Title,Option1 Name,Option1 Value,Variant Price,Image Src\nmug,Mug,Color,Red,5,https://a.com/a.jpg\nmug,,,Blue,5,\nmug,,,,,https://a.com/b.jpg\ncup,,Color,Red,5,\n', { preset: 'shopify' });
  assert.deepEqual(ex.stats.warnings.filter((w) => /no name/.test(w)), ['1 product has no name (row 4). Shopify needs a Title for every product.']);
});

test('the duplicate variants notice names the product, even with no options or with brackets in the name', () => {
  const r = run('Title,Size,Colour,Price\nTee (new),S,Blue,5\nTee (new),S,Blue,5.50\nMug,,,3\nMug,,,4\n');
  const w = r.stats.warnings.find((x) => /same options/.test(x));
  assert.match(w, /“Tee \(new\)” S \/ Blue, “Mug” with no size or colour/);
  assert.match(M.explain(w).happened, /“Tee \(new\)” S \/ Blue, “Mug” with no size or colour\.$/);
});
