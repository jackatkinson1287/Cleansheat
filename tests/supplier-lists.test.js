// Column layouts of supplier lists and shop exports, with made-up products.
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../assets/cleaner.js');

const LISTS = {
faire:`Product Name,Style Number,Option 1 Name,Option 1 Value,Wholesale Price,Retail Price,Case Pack,UPC
Ceramic Mug,CM-01,Color,Red,$8.00,$16.00,6,012345678905
Ceramic Mug,CM-01-B,Color,Blue,$8.00,$16.00,6,012345678912`,
nuorder:`Season,Style #,Style Name,Color,Size,WHLSL USD,MSRP USD,UPC,Image
SS26,100,Linen Tee,White,S,"$12.50","$28.00",812345678901,https://x.com/a.jpg
SS26,100,Linen Tee,White,M,"$12.50","$28.00",812345678902,https://x.com/a.jpg`,
aliexpress:`Product title,Product URL,SKU,Price (USD),Shipping cost,Stock
"Wireless Earbuds, Bluetooth 5.3",https://a.com/1,EB1,US $12.99,US $2.00,1000+`,
wholesale:`Item No.,Item Description,UOM,List Price,Net Price,Qty Avail,Weight (lb)
A-1,Hammer 16oz,EA,$20.00,$12.00,15,1.5
A-2,Nail Box,BX,$8.00,$4.50,0,2 lb`,
titleblock:`ACME SUPPLY CO - PRICE LIST 2026,,,
Effective Jan 1 2026,,,
,,,
Item #,Description,Cost,MSRP
A1,Red Mug,4.50,9.99
KITCHEN,,,
A2,Blue Mug,4.50,9.99
,,,
Prices subject to change,,,`,
woo:`ID,Type,SKU,Name,Published,"Short description",Description,"Regular price","Sale price",Stock,Categories,Tags,Images,"Weight (kg)"
10,simple,MUG1,Mug,1,Nice,"<p>Nice mug</p>",9.99,7.99,5,Kitchen > Mugs,"red, mug",https://x.com/a.jpg,0.4`,
square:`Token,Item Name,Variation Name,SKU,Description,Category,Price,Current Quantity Main,GTIN
abc,Latte Mug,Large,LM-L,Big,Kitchen,12.00,5,0123`,
etsy:`TITLE,DESCRIPTION,PRICE,CURRENCY_CODE,QUANTITY,TAGS,MATERIALS,IMAGE1,IMAGE2,SKU
Ring,Silver ring,25.00,USD,3,"ring,silver",silver,https://x.com/1.jpg,https://x.com/2.jpg,R1`,
amazon:`item_name	item_description	seller_sku	price	quantity	asin1	product-id
Mug	Nice	M1	9.99	5	B00	012345`,
eur:`Artikelnummer;Bezeichnung;EK-Preis;VK-Preis;Bestand;EAN
A1;Tasse rot;4,50;9,99;1.200;4001234567890`,
fr:`Référence;Désignation;Prix HT;Quantité;Code barre
A1;Tasse;4,50;12;376000000001`,
zeros:`SKU,Product,Price,Quantity
00123,Mug,9.99,5
00124,Cup,Call for price,Out of stock
00125,Pot,$9.99 ea,5 pcs
00126,Pan,$1.2,10+`,
};

// [SKU, title, price, compare-at price, cost, quantity, grams] of the first product.
const FIRST = {
  faire: ['CM-01', 'Ceramic Mug', '16.00', , '8.00'],
  nuorder: ['100', 'Linen Tee', '28.00', , '12.50'],
  aliexpress: ['EB1', 'Wireless Earbuds, Bluetooth 5.3', '12.99', , , '1000'],
  wholesale: ['A-1', 'Hammer 16oz', '20.00', , '12.00', '15', '680'],
  titleblock: ['A1', 'Red Mug', '9.99', , '4.50'],
  woo: ['MUG1', 'Mug', '7.99', '9.99', , '5', '400'],
  square: ['LM-L', 'Latte Mug', '12.00', , , '5'],
  etsy: ['R1', 'Ring', '25.00', , , '3'],
  amazon: ['M1', 'Mug', '9.99', , , '5'],
  eur: ['A1', 'Tasse rot', '9.99', , '4.50', '1200'],
  fr: ['A1', 'Tasse', , , '4.50', '12'],
  zeros: ['00123', 'Mug', '9.99', , , '5'],
};
const COLS = ['SKU', 'Title', 'Price', 'Compare-at price', 'Cost per item', 'Inventory quantity', 'Weight value (grams)'];
for (const [name, text] of Object.entries(LISTS)) {
  test('supplier list: ' + name, () => {
    const r = C.cleanCsv(text, { preset: 'shopify' });
    COLS.forEach((c, i) => { const j = r.headers.indexOf(c); assert.equal(j === -1 ? undefined : r.rows[0][j], FIRST[name][i], c); });
  });
}

test('supplier lists: headings and notes are not products', () => {
  const r = C.cleanCsv(LISTS.titleblock, { preset: 'shopify' });
  assert.deepEqual(r.rows.map((x) => x[1]), ['Red Mug', 'Blue Mug']);
});

test('supplier lists: words in number columns', () => {
  const r = C.cleanCsv(LISTS.zeros, { preset: 'shopify' });
  assert.deepEqual(r.rows.map((x) => [x[2], x[3]]), [['9.99', '5'], ['', '0'], ['9.99', '5'], ['1.20', '10']]);
});

test('supplier lists: a sale price on some rows only', () => {
  const r = C.cleanCsv('SKU,Name,Regular price,Sale price\n1,Mug,10,8\n2,Cup,12,\n', { preset: 'shopify' });
  assert.deepEqual(r.rows, [['1', 'Mug', '10.00', '8.00'], ['2', 'Cup', '', '12.00']]);
});

test('supplier lists: a weight without a unit is left alone and pointed out', () => {
  const r = C.cleanCsv('SKU,Name,Price,Weight\n1,Mug,10,1.5\n', { preset: 'shopify' });
  assert.deepEqual(r.headers, ['SKU', 'Title', 'Price', 'Weight']);
  assert.equal(r.rows[0][3], '1.5');
  assert.ok(r.stats.warnings.some((w) => /doesn’t say if/.test(w)));
});

test('headings with a very long cell stay fast', () => {
  const t0 = Date.now();
  C.cleanCsv('SKU,Name,Description\n1,Mug,"' + 'word '.repeat(40000) + '"\n', { preset: 'shopify' });
  assert.ok(Date.now() - t0 < 2000);
});

test('supplier lists: "Price" beside a lower "Sale price" becomes the crossed-out price', () => {
  for (const [head, order] of [['Price', 0], ['Price (USD)', 1]]) {
    const r = C.cleanCsv('SKU,Name,' + head + ',Sale price\n1,Mug,$20,15\n2,Cup,10,\n', { preset: 'shopify' }), at = (h) => r.headers.indexOf(h);
    assert.deepEqual(r.rows.map((x) => [x[at('Price')], x[at('Compare-at price')]]), [['15.00', '20.00'], ['10.00', '']], head + order);
  }
  assert.ok(!C.cleanCsv('SKU,Name,Price,Special price\n1,Mug,20,25\n', { preset: 'shopify' }).headers.includes('Compare-at price'));
});

test('supplier lists: a style number is not an option, and a style shoppers pick is', () => {
  const r = C.cleanCsv('Style,Name,Size,Price\nT1,Tee,S,20\nT1,Tee,M,20\nT2,Cap,One,12\n', { preset: 'shopify' });
  assert.deepEqual(r.headers.slice(0, 3), ['SKU', 'Title', 'Option1 value']);
  assert.ok(C.cleanCsv('SKU,Name,Style,Price\n1,Tee,Crew,20\n2,Tee,V-neck,20\n', { preset: 'shopify' }).headers.includes('Option1 value'));
});

test('supplier lists: two products with one name and nothing to tell them apart stay two products', () => {
  const r = C.cleanCsv('Code,Name,Price\nA,Mug,10\nB,Mug,12\nC,Mug 2,9\n', { preset: 'shopify' });
  assert.equal(r.headers[0], 'SKU');
  assert.deepEqual(r.rows.map((x) => x[r.headers.indexOf('URL handle')]), ['mug', 'mug-3', 'mug-2']);
  assert.match(r.stats.warnings.join(), /separate products/);
});
