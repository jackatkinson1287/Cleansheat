#!/usr/bin/env node
// Builds the landing pages from content/<section>/*.md into <url>/index.html, plus sitemap.xml
// and robots.txt. Run: node scripts/build-pages.js   (the output is committed; there is no build step on deploy)
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = 'https://importoro.com';
const SECTIONS = {
  tools: { label: 'Tools', hub: 'Tools' },
  banks: { label: 'Bank guides', hub: 'Bank statement guides' },
  errors: { label: 'Fix import errors', hub: 'Import error fixes' },
  compare: { label: 'Compare', hub: 'Comparisons' }
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function frontMatter(src) {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(src);
  const meta = {};
  if (m) m[1].split('\n').forEach((l) => { const i = l.indexOf(':'); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
  return { meta, body: m ? src.slice(m[0].length) : src };
}

// Links to the live tool become relative, so pages work on previews and on a future domain.
function localHref(href) {
  return href.replace(/^https:\/\/importoro\.com/, '') || '/';
}

function inline(text) {
  const parts = [];
  // Code spans and links first, so their contents aren't touched by bold/italic.
  let s = text.replace(/`([^`]+)`/g, (_, c) => { parts.push('<code>' + esc(c) + '</code>'); return '\u0000' + (parts.length - 1) + '\u0000'; });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, href) => {
    const local = localHref(href);
    const ext = /^https?:/.test(local);
    parts.push('<a href="' + esc(local) + '"' + (ext ? ' rel="noopener nofollow" target="_blank"' : '') + '>' + inlineText(t) + '</a>');
    return '\u0000' + (parts.length - 1) + '\u0000';
  });
  s = inlineText(s);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => parts[+i]);
}
function inlineText(s) {
  return esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>').replace(/&amp;(?=\u0000)/g, '&');
}

function markdown(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  const isTable = (l) => /^\s*\|.*\|\s*$/.test(l);
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = /^(#{1,3})\s+(.*)$/.exec(l))) { out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>'); i++; continue; }
    if (/^>\s?/.test(l)) {
      const buf = []; while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, ''));
      out.push('<blockquote>' + inline(buf.join(' ')) + '</blockquote>'); continue;
    }
    if (/^\s*[-*]\s+/.test(l) || /^\s*\d+[.)]\s+/.test(l)) {
      const ordered = /^\s*\d/.test(l);
      const re = ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*]\s+/;
      const items = [];
      while (i < lines.length && re.test(lines[i])) {
        let item = lines[i++].replace(re, '');
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !re.test(lines[i])) item += ' ' + lines[i++].trim();
        items.push('<li>' + inline(item) + '</li>');
      }
      out.push((ordered ? '<ol>' : '<ul>') + items.join('') + (ordered ? '</ol>' : '</ul>')); continue;
    }
    if (isTable(l)) {
      const rows = []; while (i < lines.length && isTable(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = rows.filter((r, k) => !(k === 1 && /^[\s|:-]+$/.test(r)));
      const [head, ...rest] = body.map(cells);
      out.push('<div class="lp-table"><table><thead><tr>' + head.map((c) => '<th scope="col">' + inline(c) + '</th>').join('') + '</tr></thead><tbody>' +
        rest.map((r) => '<tr>' + r.map((c, k) => (k === 0 ? '<th scope="row">' : '<td>') + inline(c) + (k === 0 ? '</th>' : '</td>')).join('') + '</tr>').join('') + '</tbody></table></div>');
      continue;
    }
    const buf = []; while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|>|\s*[-*]\s|\s*\d+[.)]\s)/.test(lines[i]) && !isTable(lines[i])) buf.push(lines[i++].trim());
    out.push('<p>' + inline(buf.join(' ')) + '</p>');
  }
  return out.join('\n');
}

function toolHref(meta, section, slug) {
  const q = new URLSearchParams();
  if (meta.tool_preset) q.set('preset', meta.tool_preset);
  if (meta.tool_layout) q.set('layout', meta.tool_layout);
  if (meta.tool_categories === '1') q.set('categories', '1');
  q.set('utm_source', 'seo'); q.set('utm_medium', section); q.set('utm_campaign', slug);
  return '/?' + q.toString() + '#tool';
}

function layout({ title, description, url, bodyHtml, crumbs, jsonld }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}" />
  <link rel="canonical" href="${SITE}${url}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(description)}" />
  <meta property="og:type" content="article" />
  <meta property="og:url" content="${SITE}${url}" />
  <meta property="og:site_name" content="Importoro" />
  <meta property="og:image" content="${SITE}/assets/og.png" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="theme-color" content="#070a14" />
  <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png" />
  <link rel="manifest" href="/manifest.webmanifest" />
  <link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" />
  <link rel="preload" href="/assets/fonts/inter-var.woff2" as="font" type="font/woff2" crossorigin />
  <link rel="stylesheet" href="/assets/styles.css" />
  <script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>
</head>
<body class="lp-body">
  <svg width="0" height="0" style="position:absolute" aria-hidden="true">
    <defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe6a0"/><stop offset=".45" stop-color="#f5b544"/><stop offset="1" stop-color="#c98a24"/></linearGradient></defs>
    <linearGradient id="lg-t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1a2142"/><stop offset="1" stop-color="#080b18"/></linearGradient><linearGradient id="lg-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3cc"/><stop offset=".32" stop-color="#f7c25a"/><stop offset=".68" stop-color="#d4901f"/><stop offset="1" stop-color="#8f5c12"/></linearGradient><symbol id="logo" viewBox="0 0 96 96"><rect width="96" height="96" rx="24" fill="url(#lg-t)"/><rect x="1" y="1" width="94" height="94" rx="23" fill="none" stroke="#f5b544" stroke-opacity=".28" stroke-width="1.5"/><circle cx="48" cy="50" r="22" fill="none" stroke="url(#lg-g)" stroke-width="9"/><path d="M33.5 37.5a22 22 0 0 1 21-9.3" fill="none" stroke="#fff8e0" stroke-opacity=".75" stroke-width="2" stroke-linecap="round"/><path d="M38 43l10 10 10-10" fill="none" stroke="url(#lg-g)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></symbol>
    <symbol id="i-arrow" viewBox="0 0 20 20"><path d="M4 10h11M10.5 5.5L15 10l-4.5 4.5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></symbol>
  </svg>
  <a class="skip" href="#main">Skip to content</a>
  <nav class="nav lp-nav" aria-label="Main">
    <div class="wrap nav-inner">
      <a class="logo" href="/" aria-label="Importoro home"><svg width="28" height="28"><use href="#logo"/></svg><b>Import<span>oro</span></b></a>
      <a class="nav-login" href="/?account">Account</a>
      <a class="btn btn-primary btn-sm" href="/#tool">Start free</a>
    </div>
    <div class="tabs-row">
      <div class="wrap">
        <div class="tabs" aria-label="Sections">
          <a href="/#tool">Clean a file</a><a href="/#features">Features</a><a href="/#how">How it works</a><a href="/#pricing">Pricing</a><a href="/#faq">FAQ</a><a href="/guides/" aria-current="page">Guides</a>
        </div>
      </div>
    </div>
  </nav>
  <main id="main" class="lp">
    <div class="wrap lp-wrap">
      <nav class="lp-crumbs" aria-label="Breadcrumb">${crumbs.map((c, k) => (k < crumbs.length - 1 ? '<a href="' + c.url + '">' + esc(c.name) + '</a><span aria-hidden="true">/</span>' : '<span aria-current="page">' + esc(c.name) + '</span>')).join('')}</nav>
      <article class="lp-article">
${bodyHtml}
      </article>
    </div>
  </main>
  <footer class="lp-foot">
    <div class="wrap">
      <a class="logo" href="/"><svg width="22" height="22"><use href="#logo"/></svg><b>Import<span>oro</span></b></a>
      <p>Import-ready CSVs for Shopify, QuickBooks and Xero, cleaned privately in your browser. Importoro is an independent tool and is not affiliated with Shopify, Intuit or Xero.</p>
      <p><a href="/guides/">All guides</a> · <a href="/#pricing">Pricing</a> · <a href="/legal/privacy/">Privacy</a> · <a href="/legal/cookies/">Cookies</a> · <a href="/legal/terms/">Terms</a></p>
    </div>
  </footer>
  <script type="module" src="/assets/help.js"></script>
  <script>if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));</script>
</body>
</html>
`;
}

function cta(href, label, sub) {
  return '<div class="lp-cta"><a class="btn btn-primary btn-lg" href="' + esc(href) + '">' + esc(label) +
    '<svg class="btn-ic" width="18" height="18" aria-hidden="true"><use href="#i-arrow"/></svg></a><p>' + esc(sub) + '</p></div>';
}

function build() {
  const pages = [];
  for (const section of Object.keys(SECTIONS)) {
    const dir = path.join(ROOT, 'content', section);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
      const { meta, body } = frontMatter(fs.readFileSync(path.join(dir, file), 'utf8'));
      const slug = file.replace(/\.md$/, '');
      const url = meta.url || '/' + section + '/' + slug + '/';
      if (!/^\/[a-z0-9-]+\/[a-z0-9-]+\/$/.test(url)) throw new Error(file + ': url must look like /section/slug/, got ' + url);
      const h1 = (/^#\s+(.*)$/m.exec(body) || [])[1] || meta.title;
      pages.push({ section, slug, meta, body, url, h1 });
    }
  }

  // Remove pages we built before, so a deleted .md doesn't leave a page online.
  const manifest = path.join(ROOT, 'scripts', 'built-pages.json');
  const previous = fs.existsSync(manifest) ? JSON.parse(fs.readFileSync(manifest, 'utf8')) : [];
  for (const u of previous) { const f = path.join(ROOT, u, 'index.html'); if (fs.existsSync(f)) fs.unlinkSync(f); }
  for (const u of previous) { let d = path.join(ROOT, u); while (d !== ROOT && fs.existsSync(d) && !fs.readdirSync(d).length) { fs.rmdirSync(d); d = path.dirname(d); } }

  const written = [];
  // Policy pages: plain text with a link row, no tool button and not listed as guides.
  const legal = fs.readdirSync(path.join(ROOT, 'content', 'legal')).filter((f) => f.endsWith('.md')).sort().map((f) => frontMatter(fs.readFileSync(path.join(ROOT, 'content', 'legal', f), 'utf8')));
  for (const { meta, body } of legal) {
    if (!/^\/legal\/[a-z0-9-]+\/$/.test(meta.url)) throw new Error('legal url must look like /legal/slug/, got ' + meta.url);
    const crumbs = [{ name: 'Importoro', url: '/' }, { name: meta.title, url: meta.url }];
    const others = legal.filter((q) => q.meta !== meta).map((q) => '<a href="' + q.meta.url + '">' + esc(q.meta.title) + '</a>').join(' · ');
    const out = path.join(ROOT, meta.url, 'index.html');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, layout({ title: meta.title + ' | Importoro', description: meta.meta_description, url: meta.url, crumbs,
      bodyHtml: markdown(body) + '\n<p>See also: ' + others + '</p>',
      jsonld: { '@context': 'https://schema.org', '@type': 'WebPage', name: meta.title, description: meta.meta_description, url: SITE + meta.url } }));
    written.push(meta.url);
  }
  for (const p of pages) {
    const href = toolHref(p.meta, p.section, p.slug);
    // Draft "Related" lists are plain text; replace them with real links to pages in the same section.
    let body = p.body.replace(/\n## Related\n[\s\S]*?(?=\n## |\n[^\n-]|$)/, '\n');
    // The draft's own tool link becomes the big button; other inline links to the tool get the same settings.
    const lines = body.split('\n');
    let ctaLabel = p.meta.cta || '';
    const kept = lines.filter((l) => {
      const m = /^\s*\[([^\]]+)\]\((https:\/\/importoro\.com)?\/\?[^)]*\)\s*$/.exec(l);
      if (m) { ctaLabel = ctaLabel || m[1]; return false; }
      return true;
    });
    body = kept.join('\n').replace(/^#\s+.*\n/m, '');
    ctaLabel = ctaLabel || 'Clean my file free';
    const related = pages.filter((q) => q.section === p.section && q !== p).slice(0, 6);
    const other = pages.filter((q) => q.section === 'tools' && q !== p);
    const sub = 'No sign-up. Your file never leaves your browser. 3 free files every month.';
    const bodyHtml = '<h1>' + inline(p.h1) + '</h1>\n' + (p.meta.meta_description ? '<p class="lp-lede">' + inline(p.meta.meta_description) + '</p>\n' : '') +
      cta(href, ctaLabel, sub) + '\n' + markdown(body) + '\n' + cta(href, ctaLabel, sub) +
      (related.length || other.length ? '\n<section class="lp-related"><h2>More guides</h2><ul>' + [...new Set(other.concat(related))].slice(0, 8).map((q) => '<li><a href="' + q.url + '">' + esc(q.h1) + '</a></li>').join('') + '</ul></section>' : '');
    const crumbs = [{ name: 'Importoro', url: '/' }, { name: 'Guides', url: '/guides/' }, { name: p.h1, url: p.url }];
    const jsonld = { '@context': 'https://schema.org', '@graph': [
      { '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, k) => ({ '@type': 'ListItem', position: k + 1, name: c.name, item: SITE + c.url })) },
      { '@type': 'WebPage', name: p.meta.title || p.h1, description: p.meta.meta_description || '', url: SITE + p.url }
    ] };
    const html = layout({ title: (p.meta.title || p.h1).replace(/\s*\|\s*Importoro$/, '') + ' | Importoro', description: p.meta.meta_description || '', url: p.url, bodyHtml, crumbs, jsonld });
    const out = path.join(ROOT, p.url, 'index.html');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, html);
    written.push(p.url);
  }

  // Guides hub, so every page is two clicks from the home page.
  const hubBody = '<h1>Guides</h1>\n<p class="lp-lede">Step-by-step help for getting bank statements and product files into QuickBooks, Xero and Shopify.</p>\n' +
    Object.keys(SECTIONS).map((s) => {
      const list = pages.filter((p) => p.section === s);
      return list.length ? '<section class="lp-hub"><h2>' + esc(SECTIONS[s].hub) + '</h2><ul>' + list.map((p) => '<li><a href="' + p.url + '">' + esc(p.h1) + '</a></li>').join('') + '</ul></section>' : '';
    }).join('\n');
  fs.mkdirSync(path.join(ROOT, 'guides'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'guides', 'index.html'), layout({
    title: 'Guides: bank statements and product CSVs for QuickBooks, Xero and Shopify | Importoro',
    description: 'How to fix QuickBooks, Xero and Shopify import errors, convert bank statements and categorize transactions.',
    url: '/guides/', bodyHtml: hubBody, crumbs: [{ name: 'Importoro', url: '/' }, { name: 'Guides', url: '/guides/' }],
    jsonld: { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Importoro guides', url: SITE + '/guides/' }
  }));
  written.push('/guides/');

  fs.writeFileSync(manifest, JSON.stringify(written.filter((u) => u !== '/guides/'), null, 2) + '\n');
  const today = new Date().toISOString().slice(0, 10);
  const urls = ['/'].concat(written);
  fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => '  <url><loc>' + SITE + u + '</loc><lastmod>' + today + '</lastmod></url>').join('\n') + '\n</urlset>\n');
  fs.writeFileSync(path.join(ROOT, 'robots.txt'), 'User-agent: *\nAllow: /\n\nSitemap: ' + SITE + '/sitemap.xml\n');
  return { pages, written };
}

if (require.main === module) {
  const { written } = build();
  console.log('Built ' + written.length + ' pages, sitemap.xml and robots.txt');
}
module.exports = { build, markdown, frontMatter };
