// Repeating bills: what comes back every week, month or year, and what changed about it.
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../assets/recurring.js');
const Cat = require('../assets/categories.js');

const pay = (date, source, amount, more) => Object.assign({ date, source, name: source, amount: -amount, category: Cat.categorize(source, -amount).category }, more);
const two = (n) => String(n).padStart(2, '0');
// One charge on the same day of each month from..to (1 = January 2026).
const monthly = (source, amount, from, to, day, more) => Array.from({ length: to - from + 1 }, (_, i) => {
  const m = from + i, y = 2026 + Math.floor((m - 1) / 12), a = typeof amount === 'function' ? amount(m) : amount;
  return pay(two((m - 1) % 12 + 1) + '/' + two(day) + '/' + y, source, a, more);
});
const every = (days, count, source, amount, start) => Array.from({ length: count }, (_, i) => {
  const d = new Date(Date.UTC(2026, 0, start || 5) + i * days * 86400000);
  return pay(two(d.getUTCMonth() + 1) + '/' + two(d.getUTCDate()) + '/' + d.getUTCFullYear(), source, amount);
});
// Something in every month, so nothing looks like a missing statement.
const life = (more) => monthly('CLIENT DEPOSIT', -900, 1, 12, 1, more).concat(monthly('CLIENT DEPOSIT', -900, 1, 12, 28, more));
const build = (...lists) => B.build(lists.flat(), 'MDY');
const kinds = (b) => b.flags.map((f) => f.kind);

test('a monthly subscription, with its last date, yearly cost and category', () => {
  const r = build(life(), monthly('NETFLIX.COM 866-579-7172 CA', 15.49, 1, 12, 5));
  assert.equal(r.bills.length, 1);
  const [b] = r.bills;
  assert.deepEqual([b.name, b.every, b.cents, b.lastDate, b.yearly, b.count, kinds(b)], ['Netflix', 'Every month', 1549, '12/05/2026', 18588, 12, []]);
  assert.equal(b.category, Cat.categorize('NETFLIX.COM', -15.49).category);
  assert.equal(r.yearly, 18588);
});
test('the same payee written differently is one bill', () => {
  const r = build(life(), monthly('NETFLIX.COM 866-579', 15.49, 1, 4, 5), monthly('Netflix', 15.49, 5, 8, 5), monthly('CHECKCARD 0905 NETFLIX.COM LOS GATOS', 15.49, 9, 12, 5));
  assert.deepEqual(r.bills.map((b) => [b.name, b.count, kinds(b)]), [['Netflix', 12, []]]);
  const s = build(life(), monthly('SPOTIFY', 11.99, 1, 6, 9), monthly('SPOTIFY USA 877-778', 11.99, 7, 12, 9));
  assert.deepEqual(s.bills.map((b) => b.count), [12]);
});
test('weekly, every 2 weeks, every 3 months and yearly', () => {
  const only = (l) => build(life(), l).bills.map((b) => [b.every, b.count, b.yearly]);
  assert.deepEqual(only(every(7, 51, 'SPARKLE CLEANERS', 60)), [['Every week', 51, 312000]]);
  assert.deepEqual(only(every(14, 26, 'GREEN LAWN CARE', 45)), [['Every 2 weeks', 26, 117000]]);
  assert.deepEqual(only([1, 4, 7, 10].flatMap((m) => monthly('ACME PEST CONTROL', 120, m, m, 15))), [['Every 3 months', 4, 48000]]);
  assert.deepEqual(only([pay('01/10/2026', 'GODADDY.COM', 21.99), pay('01/12/2027', 'GODADDY.COM', 22.99)]), [['Every year', 2, 2299]]);
});
test('a price change says what it was and when', () => {
  const adobe = build(life(), monthly('ADOBE *CREATIVE CLOUD', (m) => (m < 6 ? 54.99 : 59.99), 1, 12, 3)).bills;
  assert.deepEqual(adobe.map((b) => [b.name, b.cents, b.flags]), [['Adobe Creative Cloud', 5999, [{ kind: 'up', text: 'Up from 54.99 in June 2026' }]]]);
  // More than 10%, and down.
  assert.deepEqual(build(life(), monthly('ZOOM.US', (m) => (m < 9 ? 20 : 14.5), 1, 12, 3)).bills.map((b) => [b.count, b.cents, kinds(b)]), [[12, 1450, ['down']]]);
});
test('a bill that moves a little each month is "about", not a price change', () => {
  const [b] = build(life(), monthly('VERIZON WIRELESS', (m) => 80 + (m * 7) % 5, 1, 12, 11)).bills;
  assert.deepEqual([b.about, kinds(b), b.count], [true, [], 12]);
});
test('a missed month is pointed out, unless that statement is missing', () => {
  const skip = monthly('ADOBE', 59.99, 1, 12, 3).filter((x) => !x.date.startsWith('08'));
  assert.deepEqual(build(life(), skip).bills.map((b) => [b.count, b.flags]), [[11, [{ kind: 'missed', text: 'No charge in August 2026' }]]]);
  assert.deepEqual(build(life().filter((x) => !x.date.startsWith('08')), skip).bills.map((b) => kinds(b)), [[]]);
});
test('new and stopped bills', () => {
  const r = build(life(), monthly('SLACK', 8.75, 5, 12, 7), monthly('DROPBOX', 11.99, 1, 6, 9));
  assert.deepEqual(r.bills.map((b) => [b.name, b.flags.map((f) => f.text)]), [['Slack', ['New: started May 7, 2026']], ['Dropbox', ['Stopped: nothing after Jun 9, 2026']]]);
  assert.equal(r.yearly, 10500); // what stopped isn't a cost any more
  // A statement that ends just before the next charge doesn't mean it stopped.
  assert.deepEqual(build(monthly('SLACK', 8.75, 1, 6, 20), [pay('07/18/2026', 'SHELL', 40)]).bills.map(kinds), [[]]);
});
test('a bill that stops for months and comes back is one bill with a pause', () => {
  const r = build(life(), monthly('HULU', 17.99, 1, 3, 12), monthly('HULU', 18.99, 8, 12, 12));
  assert.deepEqual(r.bills.map((b) => [b.count, b.cents, b.flags.map((f) => f.text)]), [[8, 1899, ['Up from 17.99 in August 2026', 'Paused: nothing between Mar 12, 2026 and Aug 12, 2026']]]);
});
test('one-off payments, shops, transfers, checks and money in don’t count', () => {
  assert.equal(build(life(), [pay('03/04/2026', 'BRIGHT SIGNS', 250), pay('04/04/2026', 'BRIGHT SIGNS', 250)]).bills.length, 0);
  assert.equal(build(life(), monthly('Online transfer to savings', 500, 1, 12, 2), monthly('ZELLE TO MY SAVINGS', 300, 1, 12, 2, { own: true }), monthly('VISA CREDIT CARD PAYMENT', 410, 1, 12, 9)).bills.length, 0);
  assert.equal(build(life(), monthly('CHECK 1023', 400, 1, 12, 2)).bills.length, 0);
  // Coffee most workdays, fuel about once a week, and a shop with all sorts of prices.
  assert.equal(build(life(), every(1, 200, 'STARBUCKS', 5.25).filter((_, i) => i % 7 < 5)).bills.length, 0);
  assert.equal(build(life(), every(7, 40, 'SHELL OIL', 40).map((x, i) => Object.assign(x, { amount: -40 - (i * 7) % 4 }))).bills.length, 0);
  assert.equal(build(life(), every(3, 110, 'AMZN MKTP US', 1).map((x, i) => Object.assign(x, { amount: -(9 + (i * 37) % 83) - 0.49 }))).bills.length, 0);
});
test('a subscription is found among other charges from the same shop', () => {
  const r = build(life(), monthly('AMAZON', 14.99, 1, 12, 8), every(9, 35, 'AMAZON', 1).map((x, i) => Object.assign(x, { amount: -(22 + (i * 37) % 83) })));
  assert.deepEqual(r.bills.map((b) => [b.cents, b.count]), [[1499, 12]]);
});
test('the same bill across two statements is one, and on two cards it might be paid twice', () => {
  const a = { account: 0 }, b = { account: 1 };
  const moved = build(life(a), life(b), monthly('NETFLIX.COM', 15.49, 1, 6, 5, a), monthly('NETFLIX', 15.49, 7, 12, 5, b));
  assert.deepEqual(moved.bills.map((x) => [x.count, x.accounts, kinds(x)]), [[12, [0, 1], []]]);
  const both = build(life(a), life(b), monthly('NETFLIX.COM', 15.49, 1, 12, 5, a), monthly('NETFLIX.COM', 15.49, 1, 12, 5, b));
  assert.deepEqual(both.bills.map((x) => [x.count, x.accounts.length, x.flags.map((f) => f.text)]), Array(2).fill([12, 1, ['Might be paid twice: also charged 15.49 on another account']]));
  // A card whose statements end in June: its bills haven't stopped.
  const short = life(b).filter((x) => +x.date.slice(0, 2) < 7);
  assert.deepEqual(build(life(a), short, monthly('SLACK', 8.75, 1, 6, 7, b)).bills.map(kinds), [[]]);
});
test('two seats on different days are two monthly bills, not one every 2 weeks', () => {
  assert.deepEqual(build(life(), monthly('ZOOM.US', 15.99, 1, 12, 3), monthly('ZOOM.US', 15.99, 1, 12, 18)).bills.map((b) => [b.every, b.count, kinds(b)]), Array(2).fill(['Every month', 12, ['twin']]));
});
test('names people typed and answers from the client are used', () => {
  const r = build(life(), monthly('CHECK 1023', 900, 1, 12, 1, { answer: 'Office rent', known: true, category: 'Rent' }), monthly('AMZN PRIME*2K4', 14.99, 1, 12, 4, { name: 'Amazon Prime', known: true }));
  assert.deepEqual(r.bills.map((b) => [b.name, b.category]), [['Office rent', 'Rent'], ['Amazon Prime', r.bills[1].category]]);
});
test('day-first dates, the spreadsheet and the printed list', () => {
  const dmy = (l) => l.map((x) => Object.assign({}, x, { date: x.date.slice(3, 6) + x.date.slice(0, 3) + x.date.slice(6) }));
  const r = B.build(dmy([].concat(life(), monthly('ADOBE', (m) => (m < 6 ? 54.99 : 59.99), 1, 12, 3), monthly('B&B <GYM>', 30, 1, 5, 3))), 'DMY');
  assert.deepEqual(B.sheet(r)[1], ['Adobe', 'Every month', '59.99', '03/12/2026', '719.88', r.bills[0].category, 12, 'Up from 54.99 in June 2026']);
  assert.equal(B.sheet(r)[2][4], '');
  const html = B.report(r, 'Maple & Co', 'today');
  assert.match(html, /Repeating bills: Maple &amp; Co<\/h1><p>1 bill still being paid, about 719\.88 over a year/);
  assert.match(html, /<h2>Stopped<\/h2>[\s\S]*B&amp;B GYM/);
  assert.equal(B.checks(r), 2);
  assert.deepEqual(B.build([], 'MDY'), { bills: [], yearly: 0 });
});
test('100,000 payments are checked quickly', () => {
  const big = Array.from({ length: 100000 }, (_, i) => { const d = new Date(Date.UTC(2026, 0, 1) + (i % 365) * 86400000); return pay(two(d.getUTCMonth() + 1) + '/' + two(d.getUTCDate()) + '/2026', 'SHOP ' + 'abcdefghij'[i % 10] + 'abcdefghijklm'[i % 13] + 'xyzuvwrst'[i % 9] + ' STORE', 5 + (i * 31) % 90); });
  const t = Date.now(); B.build(big, 'MDY');
  assert.ok(Date.now() - t < 4000, Date.now() - t + ' ms');
});

test('a price rise and a stopped bill show up on a statement of a few months', () => {
  const up = build(life(), monthly('SPOTIFY USA', (m) => (m < 11 ? 10.99 : 12.99), 9, 12, 14));
  assert.deepEqual([up.bills.length, up.bills[0].cents, up.bills[0].count, kinds(up.bills[0])], [1, 1299, 4, ['up', 'new']]);
  for (const rise of [10, 11, 12]) { // 1 charge at the old price then 3, 2 or 1 at the new one
    const r = build(life(), monthly('SPOTIFY USA', (m) => (m < rise ? 10.99 : 12.99), rise === 12 ? 10 : rise - 1, 12, 14));
    assert.ok(kinds(r.bills[0]).includes('up'), 'price rise in month ' + rise);
  }
  const gone = build(life(), monthly('PLANET FITNESS', 24.99, 9, 10, 17));
  assert.equal(gone.bills.length, 1);
  assert.ok(kinds(gone.bills[0]).includes('stopped'));
});

test('two or three payments to a shop or supplier are still not called a bill', () => {
  assert.equal(build(life(), monthly('BRIGHT SIGNS LLC', 250, 9, 10, 17)).bills.length, 0);
  assert.equal(build(life(), monthly('CORNER CAFE', (m) => 8 + m, 9, 12, 17)).bills.length, 0);
});
