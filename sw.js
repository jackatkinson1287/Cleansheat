// Importoro offline support. Keeps the page and its code on the computer, so the installed app opens without internet.
// Online, everything still comes from the server and the kept copy is refreshed, so a release reaches everyone
// straight away and nothing in this file has to change with it. The kept copy is only used when the server can't be reached.
// Files people clean never pass through here: the page reads them itself.
// /api/ (Pro check, login, help chat) always goes to the server and is never kept.
// Change the number only when a file that is not loaded on every visit is replaced (pdf.js or a photo reader).
const CACHE = 'importoro-1';
// Everything the page needs to open and clean files. tests/offline.test.js fails when a file is missing here.
// The photo readers (assets/vendor/tesseract and receipt-ocr, about 42 MB) are kept once they have been used.
const CORE = [
  '/',
  '/assets/account.js',
  '/assets/app.js',
  '/assets/beforeafter.js',
  '/assets/categories.js',
  '/assets/cleaner.js',
  '/assets/clients.js',
  '/assets/contractors.js',
  '/assets/docs.js',
  '/assets/fonts/inter-tight-var.woff2',
  '/assets/fonts/inter-var.woff2',
  '/assets/gold.js',
  '/assets/help.css',
  '/assets/help.js',
  '/assets/home.css',
  '/assets/inbooks.js',
  '/assets/mask.mjs',
  '/assets/memory.js',
  '/assets/messages.js',
  '/assets/order.js',
  '/assets/pricechanges.js',
  '/assets/qbo.js',
  '/assets/questions.js',
  '/assets/receipt-reader.js',
  '/assets/receipts.js',
  '/assets/recurring.js',
  '/assets/styles.css',
  '/assets/summary.js',
  '/assets/transfers.js',
  '/assets/vendor/pdfjs/legacy/pdf.min.mjs',
  '/assets/vendor/pdfjs/legacy/pdf.worker.min.mjs',
  '/assets/vendor/pdfjs/pdf.min.mjs',
  '/assets/vendor/pdfjs/pdf.worker.min.mjs',
  '/assets/xlsx.js',
  '/assets/yearcheck.js',
  '/assets/zip.js',
  '/assets/apple-touch-icon.png',
  '/assets/engrave.svg',
  '/assets/favicon.svg',
  '/assets/video/importoro-demo-poster.jpg',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
  '/manifest.webmanifest'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: 'no-cache' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Kept by path alone, so a checkout link's ?session_id= is never stored.
async function keep(path, res) {
  try {
    const cache = await caches.open(CACHE), old = await cache.match(path);
    const tag = res.headers.get('etag');
    if (old && tag && old.headers.get('etag') === tag) return; // same file: no need to write it again
    await cache.put(path, res);
  } catch (e) { /* storage full or blocked: the site works as before, online */ }
}

async function answer(e, path) {
  try {
    const res = await fetch(e.request);
    // A redirected answer can't be used to open a page later.
    if (res.status === 200 && !res.redirected) e.waitUntil(keep(path, res.clone()));
    return res;
  } catch (err) {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(path) || (e.request.mode === 'navigate' && await cache.match('/'));
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (/^\/(api|cdn-cgi)\//.test(url.pathname)) return; // always live
  if (/\.(mp4|webm)$/.test(url.pathname) || req.headers.has('range')) return; // the demo video needs internet
  e.respondWith(answer(e, url.pathname));
});
