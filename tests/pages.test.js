// Landing pages: every page builds, has its own title, description and canonical URL, a tool
// button with real settings, and is in the sitemap. The committed pages match the content.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');

test('built pages are up to date with content/', () => {
  const before = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/built-pages.json'), 'utf8'));
  const snap = before.map((u) => fs.readFileSync(path.join(ROOT, u, 'index.html'), 'utf8'));
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/build-pages.js')]);
  const after = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/built-pages.json'), 'utf8'));
  assert.deepEqual(after, before, 'run node scripts/build-pages.js and commit the result');
  after.forEach((u, i) => assert.equal(fs.readFileSync(path.join(ROOT, u, 'index.html'), 'utf8'), snap[i], u + ' is stale: rebuild'));
});

test('every page is complete and links to a real tool setup', () => {
  const urls = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/built-pages.json'), 'utf8'));
  const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const layouts = [...index.matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
  const sitemap = fs.readFileSync(path.join(ROOT, 'sitemap.xml'), 'utf8');
  const titles = new Set();
  assert.ok(urls.length >= 12);
  for (const u of urls) {
    const html = fs.readFileSync(path.join(ROOT, u, 'index.html'), 'utf8');
    const title = (/<title>([^<]+)<\/title>/.exec(html) || [])[1];
    assert.ok(title && !titles.has(title), u + ': unique title'); titles.add(title);
    assert.match(html, /<meta name="description" content="[^"]{50,}"/, u + ': description');
    assert.ok(html.includes('<link rel="canonical" href="https://cleansheet.cleansheet.workers.dev' + u + '"'), u + ': canonical');
    assert.equal((html.match(/<h1>/g) || []).length, 1, u + ': one h1');
    assert.ok(sitemap.includes(u + '</loc>'), u + ': in sitemap');
    assert.ok(!/draft, not published/.test(html), u + ': no draft notes');
    const ctas = [...html.matchAll(/class="btn btn-primary btn-lg" href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
    assert.ok(ctas.length >= 1, u + ': tool button');
    for (const c of ctas) {
      const q = new URL(c, 'https://x.test').searchParams;
      assert.ok(['shopify', 'quickbooks', 'general'].includes(q.get('preset')), u + ': preset ' + q.get('preset'));
      if (q.get('layout')) assert.ok(layouts.includes(q.get('layout')), u + ': layout ' + q.get('layout'));
      assert.ok(c.endsWith('#tool'));
    }
    // Every internal link goes to a page that exists.
    for (const m of html.matchAll(/href="(\/[^"#?]*)/g)) {
      const p = m[1].endsWith('/') ? m[1] + 'index.html' : m[1];
      assert.ok(fs.existsSync(path.join(ROOT, p)), u + ': broken link ' + m[1]);
    }
  }
  assert.match(fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8'), /Sitemap: https:\/\/cleansheet\.cleansheet\.workers\.dev\/sitemap\.xml/);
});

test('content and build scripts are not served to visitors', () => {
  const ignore = fs.readFileSync(path.join(ROOT, '.assetsignore'), 'utf8').split('\n');
  for (const d of ['.git', 'tests', 'content', 'scripts']) assert.ok(ignore.includes(d), d);
});
