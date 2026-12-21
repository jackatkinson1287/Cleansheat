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
  assert.ok(r.stats.warnings.some((w) => /^1 image link isn’t a web address Shopify can download \(row 5\)/.test(w)));
});
