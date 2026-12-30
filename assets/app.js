/* Importoro page logic. All file handling happens in this browser tab. */
(function () {
  'use strict';

  // ---- Settings ---------------------------------------------------------
  // Stripe Payment Link for Pro ($10/month).
  const CHECKOUT_URL = 'https://buy.stripe.com/28E14odT7dGCbNk5i7fnO01';
  const FREE_MONTHLY_LIMIT = 3;
  // -----------------------------------------------------------------------

  const C = window.Importoro, O = window.ImportoroOrder;
  const $ = (id) => document.getElementById(id);
  const els = {
    badge: $('planBadge'), drop: $('dropZone'), input: $('fileInput'), chip: $('fileChip'),
    result: $('result'), chips: $('chips'), notices: $('notices'), mapping: $('mapping'),
    preview: $('preview'), caption: $('previewCaption'), paywall: $('paywall'), download: $('downloadBtn'),
    help: $('presetHelp'), qbOptions: $('qbOptions'), qbOnlyWrap: $('qbOnlyWrap'),
    unlockWrap: $('unlockWrap'), unlockToggle: $('unlockToggle'), unlockForm: $('unlockForm'),
    loginEmail: $('loginEmail'), loginProof: $('loginProof'), unlockMsg: $('unlockMsg'), sample: $('sampleBtn')
  };

  const HELP = {
    shopify: 'Renames supplier columns to Shopify’s product CSV headers (Title, SKU, Price, Inventory quantity…), turns prices like “$1,029.00” into 1029.00 and flags duplicate SKUs.',
    quickbooks: 'Builds the bank file QuickBooks Online or Xero accepts: one date format, money out as negative numbers, summary and total lines removed.',
    general: 'Trims stray spaces, removes invisible characters, repairs garbled text like “Ã©”, and removes duplicate and blank rows. Columns are kept as they are.'
  };

  const SAMPLES = {
    shopify: { name: 'supplier_pricelist.csv', text:
      '﻿Product Name ,Item SKU,Brand,Retail Price,MSRP,Unit Cost,Qty On Hand,Description\r\n' +
      '  Black  Sunglasses ,bs 001,Sunny Co,$24.99,$39.00,$9.50,"1,200",Polarized lenses\r\n' +
      'CafÃ© Mug,mug-02,Brewâ€™s,12.5,15,4,30,"Holds 12oz, dishwasher safe"\r\n' +
      '  Black  Sunglasses ,bs 001,Sunny Co,$24.99,$39.00,$9.50,"1,200",Polarized lenses\r\n' +
      ',,,,,,,\r\n' +
      'Canvas Tote Bag,TOTE-3,Sunny Co,USD 18.00,,6.25,15,Heavy canvas\r\n' },
    quickbooks: { name: 'bank_export.csv', text:
      'Description,,Summary Amt.\r\nBeginning balance as of 11/01/2026,,"5,000.00"\r\n\r\n' +
      'Posting Date,Details,Amount,Balance\r\n' +
      'TUE 11/03/2026,Payroll,"$1,000.00","6,000.00"\r\n' +
      '2026-11-04,Rent,"(2,000.00)","4,000.00"\r\n' +
      '"Nov 5, 2026",CafÃ© Nero,4.50-,"3,995.50"\r\n' +
      '"Nov 5, 2026",CafÃ© Nero,4.50-,"3,995.50"\r\n' +
      '11/06/2026,Office Depot  #123,-19.99,"3,975.51"\r\n' },
    general: { name: 'contacts.csv', text:
      'Name , Email ,Company\r\n Ann  Lee ,ann@example.com​,Acme\r\n,,\r\nAnn Lee,ann@example.com,Acme\r\nJosÃ© Ruiz,jose@example.com,Ruiz â€“ Sons\r\n' }
  };

  let current = null; // { name, text }
  let lastResult = null;

  // ---- Usage & Pro ------------------------------------------------------
  // Settings that belong to a client (corrections, account codes…) are read from and saved to the chosen client.
  const K = window.ImportoroClients;
  let clientId = ''; try { clientId = sessionStorage.getItem('io_client') || ''; } catch (e) { /* storage blocked */ }
  function clients() { try { return JSON.parse(plainStore('io_clients') || '{}') || {}; } catch (e) { return {}; } }
  function client() { return clientId && proActive() ? clients()[clientId] || null : null; }
  function saveClients(all) { const text = JSON.stringify(all); plainStore('io_clients', text); return plainStore('io_clients') === text; }
  function store(k, v) {
    if (!K.SCOPED.has(k) || !client()) return plainStore(k, v);
    const all = clients(), data = all[clientId].data;
    if (v === undefined) return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null;
    data[k] = v; saveClients(all);
    return null;
  }
  function plainStore(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } return null; }
  // Whether this browser is Pro is decided by Stripe, through /api/pro (see worker/index.mjs).
  // The time of the last "yes" is kept so Pro still works for a few days if that check can't be reached.
  const PRO_GRACE_MS = 3 * 86400000;
  try { localStorage.removeItem('cs_pro'); } catch (e) { /* storage blocked */ } // from the old access code
  let proSeen = parseInt(plainStore('io_pro_seen') || '0', 10) || 0;
  function proActive() { return Date.now() - proSeen < PRO_GRACE_MS; }
  function setPro(on) {
    proSeen = on ? Date.now() : 0;
    store('io_pro_seen', String(proSeen));
    renderPlan();
  }
  async function api(path, body) {
    const res = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const data = await res.json();
    if (typeof data.pro !== 'boolean') throw new Error('unavailable');
    if (data.pro) setManageUrl(data.manageUrl);
    if (data.accounts) accountsOn = true;
    return data;
  }
  let manageUrl = '', accountsOn = false;
  function setManageUrl(url) { manageUrl = /^https:\/\/billing\.stripe\.com\//.test(url || '') ? url : ''; }
  // Only browsers that have been Pro ask the server; everyone else makes no request at all.
  async function refreshPro() {
    let hint = false;
    try { hint = /importoro_(pro|account)_hint=1/.test(document.cookie); } catch (e) { /* cookies blocked */ }
    if (!proSeen && !hint) return;
    try { setPro((await api('pro')).pro); } catch (e) { /* offline or Stripe is down: the grace period covers it */ }
  }
  function usage() {
    const month = new Date().toISOString().slice(0, 7);
    let count = parseInt(store('cs_count') || '0', 10) || 0;
    if (store('cs_month') !== month) { count = 0; store('cs_month', month); store('cs_count', '0'); }
    return { count, isPro: proActive(), remaining: Math.max(0, FREE_MONTHLY_LIMIT - count) };
  }
  function renderPlan() {
    const u = usage();
    els.badge.textContent = u.isPro ? 'Pro · Unlimited' : 'Free: ' + u.remaining + ' file' + (u.remaining === 1 ? '' : 's') + ' left this month';
    els.badge.className = u.isPro ? 'badge pro' : 'badge';
    els.badge.dataset.short = u.isPro ? 'Pro' : u.remaining + ' free left';
    if ($('navMenuPlan')) { $('navMenuPlan').textContent = els.badge.textContent; $('navMenuPlan').classList.toggle('pro', u.isPro); }
    document.querySelectorAll('.go-pro').forEach((b) => b.classList.toggle('hidden', u.isPro));
    if ($('navLogin')) $('navLogin').textContent = account.email() || u.isPro ? 'Account' : 'Log in';
    els.unlockWrap.classList.toggle('hidden', u.isPro);
    renderClients();
    if (lastResult) { renderPaywall(); renderYear(); renderMemory(); renderPrices(); redecorate(); }
  }

  // Straight after checkout, Stripe sends the buyer back with ?session_id=…
  async function claimPurchase(sessionId) {
    flash('Payment received. Unlocking Pro…');
    let reason = 'unavailable';
    // The first answer can arrive before Stripe has finished setting up the subscription.
    for (const wait of [0, 1500, 4000]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      try {
        const r = await api('claim', { sessionId });
        if (r.pro) {
          history.replaceState(null, '', location.pathname);
          setPro(true);
          const d = $('welcome'), offer = accountsOn && !account.email();
          $('welcomeLogin').classList.toggle('hidden', accountsOn);
          $('welcomeSignup').classList.toggle('hidden', !offer);
          $('welcomeSignupBtn').classList.toggle('hidden', !offer);
          $('welcomeOk').className = 'btn btn-lg btn-block ' + (offer ? 'btn-secondary' : 'btn-primary');
          if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
          return;
        }
        reason = r.reason;
        if (reason !== 'unpaid') break;
      } catch (e) { reason = 'unavailable'; }
    }
    // Reloading the page after a successful unlock isn't an error.
    if (proActive()) { history.replaceState(null, '', location.pathname); return; }
    openLogin();
    if (reason === 'unavailable' || reason === 'unpaid') loginMessage('We couldn’t confirm your payment with Stripe just yet. Reload this page in a minute, or log in with the email you paid with.');
    else { history.replaceState(null, '', location.pathname); loginMessage('This checkout link has already been used. Log in with the email you paid with.'); }
  }

  const LOGIN_ERRORS = {
    'no-match': 'Those details don’t match a Pro subscription. Check the email and card you paid with.',
    ended: 'Your Pro subscription has ended. You can start it again from Pricing.',
    'slow-down': 'Too many tries. Wait a minute, then try again.',
    invalid: 'Enter the email you paid with and the last 4 digits of your card.',
  };
  function loginMessage(text) { els.unlockMsg.textContent = text; }
  function openLogin() { account.open('card'); }
  async function login(e) {
    e.preventDefault();
    const btn = els.unlockForm.querySelector('button');
    btn.disabled = true; loginMessage('');
    try {
      const r = await api('login', { email: els.loginEmail.value, proof: els.loginProof.value });
      if (r.pro) { els.unlockForm.reset(); setPro(true); account.close(); flash('Welcome back. Pro is unlocked in this browser.'); }
      else loginMessage(LOGIN_ERRORS[r.reason] || LOGIN_ERRORS['no-match']);
    } catch (err) { loginMessage('We couldn’t reach Stripe to check your subscription. Try again in a minute.'); }
    btn.disabled = false;
  }

  const account = window.ImportoroAccount.create({
    flash, setPro, renderPlan, setManageUrl,
    isPro: () => proActive(), manageUrl: () => manageUrl, filesLeft: () => usage().remaining,
    mode: () => plainStore('io_mode') || preset(),
    // Kept for next time, and used now unless a file is open.
    setMode(mode) { plainStore('io_mode', mode); if (!current) { $('p-' + mode).checked = true; renderPreset(); } },
    saved: savedHere, clearSaved, backup: saveBackup,
  });
  const KINDS = { shopify: 'Shopify', quickbooks: 'QuickBooks', general: 'General' };
  function remember(rows, kind) {
    if (Object.values(SAMPLES).some((s) => s.text === current.text)) return;
    account.record({ name: current.name, rows, kind: kind || (preset() === 'quickbooks' && /^xero/.test($('qbLayout').value) ? 'Xero' : KINDS[preset()]) });
  }

  function flash(msg) {
    const n = document.createElement('div');
    n.className = 'notice info';
    n.setAttribute('role', 'status');
    n.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:50;box-shadow:0 10px 30px rgba(0,0,0,.15);font-weight:600;font-size:14px;padding:12px 18px';
    n.textContent = msg;
    document.body.appendChild(n);
    setTimeout(() => n.remove(), 3500);
  }

  // ---- Options ----------------------------------------------------------
  function preset() { return document.querySelector('input[name=preset]:checked').value; }
  function options() {
    return {
      preset: preset(),
      trim: $('optTrim').checked, dedupe: $('optDedupe').checked, dropEmpty: $('optEmpty').checked,
      dateFormat: $('dateFormat').value, qbLayout: $('qbLayout').value, qbOnly: $('optQbOnly').checked,
      categories: $('optCategories').checked, extras: $('optExtras').checked,
      swapSigns: $('optSwap').checked, splitFees: $('optFees').checked && usage().isPro,
      corrections: usage().isPro ? corrections() : null,
      accountCodes: savedCodes(), taxRate: $('taxRate').value
    };
  }
  function savedCodes() { try { return JSON.parse(store('cs_codes') || '{}') || {}; } catch (e) { return {}; } }
  function saveCode(cat, code) { const c = savedCodes(); c[cat] = code; store('cs_codes', JSON.stringify(c)); }
  function renderPreset() {
    const p = preset();
    els.help.textContent = HELP[p];
    els.qbOptions.classList.toggle('hidden', p !== 'quickbooks');
    els.qbOnlyWrap.classList.toggle('hidden', p !== 'quickbooks');
    $('extrasWrap').classList.toggle('hidden', p !== 'shopify');
    $('qbOnlyApp').textContent = /^xero/.test($('qbLayout').value) ? 'Xero' : 'QuickBooks';
    $('catWrap').classList.toggle('hidden', p !== 'quickbooks');
    $('swapWrap').classList.toggle('hidden', p !== 'quickbooks');
    $('clientBar').classList.toggle('hidden', p !== 'quickbooks');
    $('taxWrap').classList.toggle('hidden', !(p === 'quickbooks' && $('qbLayout').value === 'xero-coded'));
    // The example beside the tool shows the kind of file this mode is for.
    document.querySelectorAll('.empty-state .demo').forEach((d) => d.classList.toggle('hidden', d.dataset.for !== (p === 'quickbooks' ? 'quickbooks' : 'shopify')));
  }

  // ---- Files ------------------------------------------------------------
  // Several statements or sheets at once: read each, clean each, then combine them into one file.
  let batchLabel = '';
  const SIGNED_NOTE = 'Your statement prints withdrawals without a minus sign, so we added one to every amount listed under withdrawals, purchases or fees.';
  function readOne(file) {
    return new Promise((resolve) => { collector = (r) => { collector = null; resolve(r); }; loadFile(file); });
  }
  async function loadFiles(list) {
    const files = [...(list || [])].filter(Boolean);
    if (files.length < 2) { loadFile(files[0]); return; }
    if (files.length > 24) { showError('You added ' + files.length + ' files. Add up to 24 at a time, then combine the results.'); return; }
    const parts = [], failed = [];
    for (let i = 0; i < files.length; i++) {
      batchLabel = 'File ' + (i + 1) + ' of ' + files.length + ': ';
      showLoading('Reading ' + files[i].name + '…');
      const r = await readOne(files[i]);
      if (r.error) failed.push(files[i].name); else parts.push(Object.assign(r, { name: files[i].name }));
    }
    batchLabel = '';
    if (!parts.length) { showError('We couldn’t read any of the ' + files.length + ' files. Add them one at a time to see what’s wrong with each.'); return; }
    const text = combineParts(parts);
    const used = text.names;
    let note = 'Combined ' + used.length + ' files into one: ' + used.join(', ') + (preset() === 'quickbooks' ? ', in date order' : '') + '.';
    if (failed.length) note += ' Skipped ' + failed.length + ' file' + (failed.length > 1 ? 's' : '') + ' we couldn’t read (' + failed.join(', ') + '). Add ' + (failed.length > 1 ? 'them' : 'it') + ' on its own to see why.';
    const ocr = parts.some((p) => p.source && p.source.ocr);
    setFile('combined-' + used.length + '-files.csv', text.csv, parts.reduce((n, p) => n + (p.size || 0), 0), note, { ocr, failed, parts: text.parts });
  }
  const isCard = (p) => p.card || !!(p.source && p.source.card);
  // Clean each file on its own, then line the columns up under each other.
  function combineParts(parts) {
    // Clean each file the same way (keeping balances so overlapping statements can be spotted), then line the columns up.
    const opt = Object.assign(options(), { qbOnly: false, dedupe: false, repairAmounts: false, categories: false, corrections: null, swapSigns: false });
    // Combine plain rows; the account codes are added when the combined file is cleaned.
    if (opt.qbLayout === 'xero-coded') opt.qbLayout = 'xero';
    const cleaned = parts.map((p) => ({ p, r: C.cleanCsv(p.text, Object.assign({}, opt, { card: isCard(p) })) })).filter((x) => x.r.rows.length);
    if (opt.preset === 'quickbooks') {
      const first = (x) => O.firstDay(x.r, opt.dateFormat) || 0;
      cleaned.sort((a, b) => first(a) - first(b));
    }
    const headers = [];
    cleaned.forEach(({ r }) => r.headers.forEach((h) => { if (!headers.includes(h)) headers.push(h); }));
    const rows = [];
    // The same row in two overlapping statements is one payment. The same row on two different cards is two.
    const accounts = opt.preset === 'quickbooks' && cleaned.length > 1 ? window.ImportoroTransfers.sort(cleaned.map((x) => ({ name: x.p.name, result: x.r })), opt.dateFormat) : null;
    const each = !!accounts && $('optDedupe').checked, seen = new Set(), from = [];
    let removed = 0;
    // One account after another, each oldest first, so the running balance can be followed; run() then sorts it all by date.
    const inTurn = cleaned.map((_, n) => n);
    if (accounts) inTurn.sort((a, b) => accounts.of.indexOf(accounts.of[a]) - accounts.of.indexOf(accounts.of[b]) || a - b);
    inTurn.forEach((n) => { const r = cleaned[n].r; (opt.preset === 'quickbooks' && O.newestFirst(r, opt.dateFormat) ? r.rows.slice().reverse() : r.rows).forEach((row) => {
      const out = headers.map((h) => { const i = r.headers.indexOf(h); return i === -1 ? '' : row[i]; });
      if (each) { const key = accounts.of[n] + JSON.stringify(out); if (seen.has(key)) { removed++; return; } seen.add(key); }
      rows.push(out);
      if (accounts) from.push(accounts.of[n]);
    }); });
    // What was decided about each file is shown with the combined one.
    const notes = [], warnings = [];
    cleaned.forEach(({ p, r }) => {
      r.stats.notes.filter((n) => /credit card file|no money moved|^Took the fee|as two lines/.test(n)).forEach((n) => notes.push(p.name + ': ' + n));
      r.stats.warnings.filter((w) => /still pending/.test(w)).forEach((w) => warnings.push(p.name + ': ' + w));
    });
    const fees = cleaned.map((x) => x.r.stats.fees).filter(Boolean);
    return {
      csv: C.serializeCSV([headers].concat(rows)), each, removed, accounts: accounts && accounts.list.length > 1 ? { list: accounts.list, from } : null, names: cleaned.map((x) => x.p.name),
      parts: cleaned.map((x) => ({ name: x.p.name, text: x.p.text, ocr: x.p.ocr || !!(x.p.source && x.p.source.ocr), card: isCard(x.p) })),
      decided: { notes, warnings, card: cleaned.length > 0 && cleaned.every((x) => x.r.stats.cardFlipped), fees: fees.length ? { count: fees.reduce((n, f) => n + f.count, 0), total: fees.reduce((n, f) => n + f.total, 0) } : null },
    };
  }

  function loadFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const bytes = new Uint8Array(reader.result);
      const X = window.ImportoroXlsx;
      const D = window.ImportoroDocs;
      const k = D ? D.kind(bytes, file.name) : null;
      if (k === 'image') {
        showLoading('Reading the text in your photo… The first photo downloads the text reader (about 6 MB, or 20 MB if the photo is hard to read), which can take a minute or more on a slow connection.');
        try {
          const r = await D.readImage(new Blob([bytes], { type: file.type || '' }), progress);
          if (r.undecodable) {
            if (/\.(heic|heif)$/i.test(file.name) || /heic|heif/i.test(file.type || '')) showError('Your browser can’t open this picture format. On iPhone, share the photo as JPEG (or take a screenshot of it) and drop that here.');
            else showError('We couldn’t open this picture. It may be damaged or only partly downloaded: save or download it again, or take a screenshot of it, then try once more.');
            return;
          }
          if (r.unreadable || r.rows.length < 2) { showError('We couldn’t find a table in this photo. Take the photo straight on, in good light, with the whole table in the frame and the text sharp, then try again.'); return; }
          const notes = ['Read the table from your photo. Numbers read from pictures can be wrong, so compare the preview with your original.'];
          if (r.yearAdded) notes.push('Some dates had no year, so we added ' + r.yearAdded + ' from the statement.');
          if (r.signed) notes.push(SIGNED_NOTE);
          setFile(file.name, C.serializeCSV(r.rows), file.size, notes.join(' '), r);
        } catch (e) {
          showError(/load the text reader/.test(e.message) || !navigator.onLine
            ? 'The text reader couldn’t be downloaded. Check your internet connection and try again.'
            : 'We couldn’t read this photo. Try again, or use the CSV, Excel or PDF version of the file.');
        }
        return;
      }
      if (k === 'badpdf') {
        showError('We couldn’t open this PDF. It may be damaged or only partly downloaded: download it again from your bank or supplier and try once more.');
        return;
      }
      if (k === 'otherdoc') {
        showError('This document type can’t be read directly. Save it as a Word (.docx) file or PDF, then drop that file here.');
        return;
      }
      if (k === 'pdf') {
        showLoading('Reading ' + file.name + '…');
        try {
          let pdf = await D.readPdf(bytes);
          if (pdf.scanned) {
            showLoading('This PDF is a scan, so we’re reading the text in it… The first scan downloads the text reader (about 6 MB, or 20 MB if the page is hard to read), which can take a minute or more on a slow connection.');
            const r = await D.readScannedPdf(bytes, progress);
            if (r.unreadable || r.rows.length < 2) { showError('We couldn’t find a table in this scanned PDF. If the scan is faint or blurry, scan it again at 300 dpi, or download the statement as CSV, Excel or a text PDF instead.'); return; }
            const notes = ['This PDF is a scan, so we read the text in it' + (r.pagesRead < r.pageCount ? ' (the first ' + r.pagesRead + ' of ' + r.pageCount + ' pages)' : '') + '. Numbers read from scans can be wrong, so compare the preview with your original.'];
            if (r.yearAdded) notes.push('Some dates had no year, so we added ' + r.yearAdded + ' from the statement.');
          if (r.signed) notes.push(SIGNED_NOTE);
            setFile(file.name, C.serializeCSV(r.rows), file.size, notes.join(' '), r);
            return;
          }
          if (pdf.rows.length < 2) { showError('We couldn’t find a table in this PDF. Importoro reads PDFs with rows and columns, like bank statements and price lists.'); return; }
          const notes = [pdf.pagesRead < pdf.pageCount
            ? 'Read the first ' + pdf.pagesRead + ' of ' + pdf.pageCount + ' pages. Split longer PDFs into parts of ' + pdf.pagesRead + ' pages or fewer to read the rest.'
            : 'Read the table from your ' + pdf.pageCount + '-page PDF.'];
          if (pdf.yearAdded) notes.push('Some dates had no year, so we added ' + pdf.yearAdded + ' from the statement.');
          if (pdf.signed) notes.push(SIGNED_NOTE);
          setFile(file.name, C.serializeCSV(pdf.rows), file.size, notes.join(' '), pdf);
        } catch (e) {
          if (e && /load the text reader/.test(e.message)) showError('The text reader couldn’t be downloaded. Check your internet connection and try again.');
          else if (e && (e.name === 'PasswordException' || /password/i.test(e.message))) showError('This PDF is password-protected. Open it, choose Print → Save as PDF to make a copy without the password, then drop that copy here.');
          else showError('We couldn’t open this PDF. It may be damaged or only partly downloaded: download it again from your bank or supplier and try once more.');
        }
        return;
      }
      if (k === 'docx' && X) {
        try {
          const d = await D.readDocx(bytes, X);
          if (!d.rows.length) { showError('We couldn’t find a table in this Word document. Importoro reads the rows and columns of a table.'); return; }
          setFile(file.name, C.serializeCSV(d.rows), file.size, 'Read the table from your Word document' + (d.tableCount > 1 ? ' (the largest of ' + d.tableCount + ' tables).' : '.'));
        } catch (e) {
          showError('We couldn’t open this Word document (' + e.message + '). Try saving it again as .docx or PDF.');
        }
        return;
      }
      if (X && X.isOldExcel(bytes)) {
        showError('This is an older Excel file (.xls). Open it in Excel and use File → Save As → Excel Workbook (.xlsx) or CSV, then drop that file here.');
        return;
      }
      if (X && X.isZip(bytes)) {
        try {
          const book = await X.readXlsx(bytes);
          if (!book.rows.length) { showError('The first sheet of this Excel file is empty.'); return; }
          const note = 'Read the “' + book.sheetName + '” sheet from your Excel file' + (book.sheetCount > 1 ? ' (the one with the most data, of ' + book.sheetCount + ' sheets).' : '.');
          setFile(file.name, C.serializeCSV(book.rows), file.size, note);
        } catch (e) {
          showError('We couldn’t open this Excel file (' + e.message + '). In Excel, use File → Save As → CSV UTF-8, then drop that file here.');
        }
        return;
      }
      const { text } = C.decodeBytes(reader.result);
      // Plain text with no table at all (a note, a message): one clear message instead of several.
      if (text.trim() && !collector) {
        const rows = C.parseCSV(text).rows.filter((r) => r.some((c) => String(c).trim() !== ''));
        const sentence = (c) => { const t = String(c).trim(); return t.split(/\s+/).length > 4 || /[.!?]$/.test(t); };
        if (rows.length < 2 && rows.every((r) => r.length < 2 || r.some(sentence))) {
          showError('We couldn’t find a table in this file. Importoro cleans rows and columns, like a bank export or a supplier price list.');
          return;
        }
      }
      setFile(file.name, text, file.size);
    };
    reader.onerror = () => showError('Your browser could not read that file. Try saving it again as CSV.');
    reader.readAsArrayBuffer(file);
  }
  function progress(p) {
    const n = els.notices.firstChild;
    if (!n || !n.classList.contains('loading')) return;
    const pct = Math.max(0, Math.min(100, Math.round(p * 100)));
    const bar = n.querySelector('.n-bar i'); if (bar) bar.style.width = pct + '%';
    if (window.ImportoroGold) window.ImportoroGold.progress(p);
    const num = n.querySelector('.n-pct'); if (num) num.textContent = pct + '%';
  }
  // While several files are being read, each reader hands its result here instead of showing it.
  let collector = null;
  function setFile(name, text, size, note, source) {
    if (collector) { collector({ name, text, size, note, source }); return; }
    current = { name, text, note, figures: source && source.figures, ocr: !!(source && source.ocr), card: !!(source && source.card), unsure: (source && source.unsure) || [], parts: (source && source.parts) || null, failed: (source && source.failed) || [], moves: null, refused: new Set(), answers: {}, receipts: [], picks: {}, books: null, keep: {} };
    older = null;
    $('optSwap').checked = $('optFees').checked = false;
    applySetup();
    els.chip.textContent = name + (size ? ' · ' + (size < 1024 ? size + ' B' : Math.ceil(size / 1024).toLocaleString() + ' KB') : '');
    els.chip.classList.remove('hidden');
    // Gold effects: a short dig for a quick file (the miner is already out for a long read), then coins.
    const G = window.ImportoroGold;
    if (!G || !G.theater()) { run(); return; }
    const finish = () => { run(); if (lastResult) G.done(els.chips); else G.cancel(); };
    finish(); // a quick file shows at once; the miner is only out while a slow read is still going
  }

  let loadingNow = false;
  function showError(msg) {
    if (collector) { collector({ error: msg }); return; }
    if (!loadingNow && window.ImportoroGold) window.ImportoroGold.cancel();
    els.result.classList.remove('hidden');
    els.chips.innerHTML = '';
    els.mapping.innerHTML = '';
    els.preview.innerHTML = '';
    els.caption.textContent = '';
    els.download.classList.add('hidden');
    $('qboBox').classList.add('hidden');
    $('setupBar').classList.add('hidden');
    $('yearBox').classList.add('hidden');
    $('memoryBox').classList.add('hidden'); $('memoryMsg').replaceChildren();
    $('priceBox').classList.add('hidden');
    ['feeBox', 'moveBox', 'sumBox', 'askBox', 'recBox'].forEach((id) => $(id).classList.add('hidden'));
    $('zipBtn').classList.add('hidden');
    els.paywall.classList.add('hidden');
    els.notices.innerHTML = '';
    els.notices.appendChild(notice('error', msg));
    lastResult = null;
  }

  // "Reading your photo… The first photo downloads…" shows as a bold line, a quieter detail line and a progress bar.
  function showLoading(msg) {
    if (collector) msg = batchLabel + String(msg).split('… ')[0].replace(/…$/, '') + '… ' + (String(msg).split('… ')[1] || '');
    const saved = collector; collector = null;
    loadingNow = true; showError(msg); loadingNow = false;
    collector = saved;
    if (window.ImportoroGold && !window.ImportoroGold.active()) window.ImportoroGold.mine(String(msg).split('…')[0]);
    const n = els.notices.firstChild;
    n.className = 'notice info loading';
    n.setAttribute('role', 'status');
    n.textContent = '';
    const [title, ...rest] = String(msg).split('… ');
    const body = document.createElement('div'); body.className = 'n-body';
    const h = document.createElement('div'); h.className = 'n-title';
    h.append(document.createTextNode(title.replace(/…$/, '') + '…'));
    const pct = document.createElement('span'); pct.className = 'n-pct'; h.appendChild(pct);
    body.appendChild(h);
    if (rest.length) { const p = document.createElement('p'); p.className = 'n-what'; p.textContent = rest.join('… '); body.appendChild(p); }
    const bar = document.createElement('div'); bar.className = 'n-bar'; bar.appendChild(document.createElement('i')); body.appendChild(bar);
    n.appendChild(body);
  }

  // Every problem reads the same way: a short title, what happened, and how to fix it.
  const ICONS = { error: '!', warn: '!', ok: '✓', info: 'i' };
  function notice(kind, text) {
    const M = window.ImportoroMessages;
    const x = M ? M.explain(text) : { title: '', happened: text };
    const d = document.createElement('div');
    d.className = 'notice ' + kind;
    d.setAttribute('role', kind === 'error' || kind === 'warn' ? 'alert' : 'status');
    const ic = document.createElement('span'); ic.className = 'n-ic'; ic.setAttribute('aria-hidden', 'true'); ic.textContent = ICONS[kind] || 'i';
    const body = document.createElement('div'); body.className = 'n-body';
    if (x.title) { const h = document.createElement('div'); h.className = 'n-title'; h.textContent = x.title; body.appendChild(h); }
    // Problems get three labelled parts; good news and plain notes just say what happened.
    const labelled = !!(x.fix || x.did);
    const part = (cls, label, text) => {
      if (!text) return;
      const p = document.createElement('p'); p.className = cls;
      if (labelled) { const b = document.createElement('strong'); b.textContent = label; p.appendChild(b); }
      p.appendChild(document.createTextNode(text)); body.appendChild(p);
    };
    part('n-what', 'What happened: ', x.happened);
    part('n-what', 'The problem: ', x.problem);
    part('n-did', 'What we changed: ', x.did);
    part('n-fix', 'How to fix it: ', x.fix);
    d.append(ic, body);
    return d;
  }
  // Small changes we made are good to know but not problems: list them together, out of the way.
  function changesList(items, renamed) {
    const det = document.createElement('details'); det.className = 'changes';
    const total = items.length + (renamed.length ? 1 : 0);
    const sum = document.createElement('summary'); sum.textContent = 'What we changed (' + total + ')';
    const ul = document.createElement('ul');
    items.forEach((w) => { const li = document.createElement('li'); li.textContent = w; ul.appendChild(li); });
    if (renamed.length) {
      const li = document.createElement('li');
      li.appendChild(document.createTextNode('Renamed ' + renamed.length + ' column' + (renamed.length > 1 ? 's' : '') + ' to the names ' + (lastPresetName()) + ' expects:'));
      const list = document.createElement('div'); list.className = 'map-list';
      renamed.forEach((c) => {
        const row = document.createElement('div');
        const a = document.createElement('code'); a.textContent = c.from;
        const arrow = document.createElement('span'); arrow.textContent = '→'; arrow.setAttribute('aria-label', 'renamed to');
        const b = document.createElement('code'); b.className = 'ok'; b.textContent = c.to;
        row.append(a, arrow, b); list.appendChild(row);
      });
      li.appendChild(list); ul.appendChild(li);
    }
    det.append(sum, ul);
    return det;
  }
  function lastPresetName() { return preset() === 'quickbooks' && /^xero/.test($('qbLayout').value) ? 'Xero' : ({ shopify: 'Shopify', quickbooks: 'QuickBooks' }[preset()] || 'your file'); }
  function chip(text, neutral) {
    const s = document.createElement('span');
    s.className = 'chip' + (neutral ? ' neutral' : '');
    s.textContent = text;
    return s;
  }

  // One file in the bank's newest-first order is turned around; any other order is left as the bank had it.
  function oldestFirst(r) {
    const order = $('dateFormat').value;
    if (isBankResult(r) && O.newestFirst(r, order) && O.sort(r, order, { backwards: true })) r.stats.notes.push('Your bank lists the newest payment first, so the rows were put in date order, oldest first.');
  }
  function run() {
    if (!current) return;
    if (/^PK/.test(current.text) || current.text.slice(0, 5000).includes('\u0000')) {
      showError('This looks like an Excel or other non-CSV file. In Excel or Google Sheets, use File → Save As (or Download) → CSV, then drop that file here.');
      return;
    }
    let r;
    try {
      // Fees and card signs are worked out file by file, before the files are combined.
      const combined = current.parts ? combineParts(current.parts) : null;
      r = C.cleanCsv(combined ? combined.csv : current.text, Object.assign(options(), { repairAmounts: current.ocr, card: current.card }, combined && combined.each ? { dedupe: false, removedBefore: combined.removed } : {}));
      if (combined) {
        r.stats.notes.unshift(...combined.decided.notes); r.stats.warnings.unshift(...combined.decided.warnings);
        r.accounts = combined.accounts && combined.accounts.from.length === r.rows.length ? combined.accounts : null;
        r.stats.cardFlipped = combined.decided.card; r.stats.fees = combined.decided.fees;
        if (isBankResult(r)) O.sort(r, $('dateFormat').value, { from: r.accounts && r.accounts.from });
      } else oldestFirst(r);
    } catch (e) { showError('Something went wrong reading this file: ' + e.message); return; }
    lastResult = r;
    const s = r.stats;
    els.result.classList.remove('hidden');
    els.download.classList.remove('hidden');
    renderQbo();
    renderFees();
    renderSetup();
    $('zipBtn').classList.toggle('hidden', !(current.parts && current.parts.length > 1));

    els.chips.innerHTML = '';
    if (client() && preset() === 'quickbooks') els.chips.appendChild(chip(client().name, true));
    els.chips.appendChild(chip(s.outputRows.toLocaleString() + ' rows ready', true));
    if (s.headerChanges.length) els.chips.appendChild(chip(s.headerChanges.length + ' column' + (s.headerChanges.length > 1 ? 's' : '') + ' mapped'));
    if (s.datesFixed) els.chips.appendChild(chip(s.datesFixed + ' date' + (s.datesFixed > 1 ? 's' : '') + ' standardized'));
    if (s.amountsFixed) els.chips.appendChild(chip(s.amountsFixed + ' amount' + (s.amountsFixed > 1 ? 's' : '') + ' fixed'));
    if (s.cellsFixed) els.chips.appendChild(chip(s.cellsFixed + ' cell' + (s.cellsFixed > 1 ? 's' : '') + ' cleaned'));
    if (s.remembered) els.chips.appendChild(chip(s.remembered + ' correction' + (s.remembered > 1 ? 's' : '') + ' remembered'));
    if (s.duplicatesRemoved) els.chips.appendChild(chip(s.duplicatesRemoved + ' duplicate' + (s.duplicatesRemoved > 1 ? 's' : '') + ' removed'));
    if (s.blankRemoved) els.chips.appendChild(chip(s.blankRemoved + ' blank row' + (s.blankRemoved > 1 ? 's' : '') + ' removed'));

    els.notices.innerHTML = '';
    if (s.warnings.length > 1) {
      const h = document.createElement('div'); h.className = 'notices-head';
      h.textContent = s.warnings.length + ' things need your attention';
      els.notices.appendChild(h);
    }
    s.warnings.forEach((w) => els.notices.appendChild(notice('warn', w)));
    const changes = (current.note ? [current.note] : []).concat(s.notes);
    if (changes.length || s.headerChanges.length) els.notices.appendChild(changesList(changes, s.headerChanges));
    els.mapping.innerHTML = '';

    showAll = false;
    startYear(); // finds transfers too, which the preview and categories show
    decorate(r);
    renderCheck();
    renderTable();
    $('memoryMsg').replaceChildren();
    renderCategories();
    renderMemory();
    renderBooks();
    renderPrices();
    renderPaywall();
  }

  // ---- Spending by category -------------------------------------------------
  function renderCategories() {
    const box = $('catSummary');
    box.innerHTML = '';
    const cats = lastResult && lastResult.stats.categories;
    if (!cats || !cats.length) return;
    const d = document.createElement('details');
    d.className = 'cat-summary'; d.open = true;
    const sum = document.createElement('summary');
    const n = lastResult.rows.length;
    sum.textContent = 'Spending by category';
    const sub = document.createElement('span');
    sub.className = 'cat-sub';
    sub.textContent = ' · suggested from ' + n.toLocaleString() + ' description' + (n === 1 ? '' : 's');
    sum.appendChild(sub);
    d.appendChild(sum);
    const table = document.createElement('table');
    table.className = 'cat-table';
    const head = table.createTHead().insertRow();
    const coded = preset() === 'quickbooks' && $('qbLayout').value === 'xero-coded';
    const codes = coded ? Object.assign({}, window.ImportoroCategories.XERO_CODES, savedCodes()) : null;
    (coded ? ['Category', 'Transactions', 'Money out', 'Money in', 'Xero account code'] : ['Category', 'Transactions', 'Money out', 'Money in']).forEach((h) => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = h; head.appendChild(th); });
    const body = table.createTBody();
    const totalOut = cats.reduce((t, c) => t + c.moneyOut, 0) || 1;
    cats.forEach((c) => {
      const tr = body.insertRow();
      const name = tr.insertCell();
      name.textContent = c.category;
      if (c.category === 'Uncategorized') tr.className = 'cat-none';
      if (c.moneyOut) {
        const bar = document.createElement('i');
        bar.className = 'cat-bar';
        bar.style.width = Math.max(2, Math.round(c.moneyOut / totalOut * 100)) + '%';
        bar.setAttribute('aria-hidden', 'true');
        name.appendChild(bar);
      }
      tr.insertCell().textContent = c.count.toLocaleString();
      tr.insertCell().textContent = c.moneyOut ? C.formatMoney(c.moneyOut) : '';
      tr.insertCell().textContent = c.moneyIn ? C.formatMoney(c.moneyIn) : '';
      if (coded) {
        const inp = document.createElement('input');
        inp.type = 'text'; inp.className = 'code-input'; inp.inputMode = 'text'; inp.maxLength = 10;
        inp.value = codes[c.category] || ''; inp.placeholder = 'none';
        inp.setAttribute('aria-label', 'Xero account code for ' + c.category);
        inp.addEventListener('change', () => { saveCode(c.category, inp.value.trim()); run(); });
        tr.insertCell().appendChild(inp);
      }
    });
    d.appendChild(table);
    const note = document.createElement('p');
    note.className = 'cat-note';
    note.textContent = coded
      ? 'Lines with an account code reconcile when you import them into Xero; blank ones wait on the Reconcile tab. Check the codes match your chart of accounts in Xero (Accounting → Chart of accounts), and change any here. Your codes are remembered on this device.'
      : $('optCategories').checked
      ? 'The Category column is in your download. QuickBooks and Xero ignore it on a bank upload, so it’s for your own review, a spreadsheet or your bookkeeper.'
      : 'Want these in your file? Tick “Add a Category column” above. Categories are suggestions from the description, so check them before you rely on them.';
    d.appendChild(note);
    const moved = lastResult.items.filter((x) => x.own).length;
    if (moved) { const p = document.createElement('p'); p.className = 'cat-note'; p.textContent = moved.toLocaleString() + ' rows that move money between your own accounts are left out.'; d.appendChild(p); }
    box.appendChild(d);
  }

  // ---- Running-balance proof, preview table and in-place fixes ------------
  let showAll = false;
  function rowAmount(row) {
    const h = lastResult.headers;
    const a = h.indexOf('Amount');
    if (a !== -1) return row[a] === '' ? NaN : C.parseAmount(row[a]);
    const cr = h.indexOf('Credit'), db = h.indexOf('Debit');
    const c = row[cr] ? C.parseAmount(row[cr]) : 0, d = row[db] ? C.parseAmount(row[db]) : 0;
    return (row[cr] || row[db]) ? c - d : NaN;
  }
  function recheck() {
    const r = lastResult;
    if (!r || !r.balances) return;
    const amounts = r.rows.map(rowAmount);
    r.stats.balanceCheck = (r.ledger ? O.check(r, amounts) : C.checkBalances(amounts, r.balances, r.opening)) || r.stats.balanceCheck;
  }
  function totalsMatch() {
    const r = lastResult;
    if (!current.figures || !current.figures.length || r.headers.indexOf('Date') !== 0) return null;
    const amts = r.rows.map(rowAmount).filter((a) => !Number.isNaN(a));
    const cents = (v) => Math.round(Math.abs(v) * 100);
    const ins = amts.filter((a) => a > 0), outs = amts.filter((a) => a < 0);
    const has = (v) => current.figures.includes(cents(v));
    const hits = [];
    if (ins.length >= 3 && has(ins.reduce((t, a) => t + a, 0))) hits.push('money in (' + C.formatMoney(ins.reduce((t, a) => t + a, 0)) + ')');
    if (outs.length >= 3 && has(outs.reduce((t, a) => t + a, 0))) hits.push('money out (' + C.formatMoney(-outs.reduce((t, a) => t + a, 0)) + ')');
    return hits;
  }
  function renderCheck() {
    ['checkNotice', 'totalsNotice', 'repairNotice'].forEach((id) => { const o = document.getElementById(id); if (o) o.remove(); });
    const r = lastResult, bc = r.stats.balanceCheck;
    const add = (id, n) => { n.id = id; els.notices.prepend(n); };
    const totals = totalsMatch();
    if (totals && totals.length) {
      add('totalsNotice', notice('ok', '✓ Totals match: the ' + totals.join(' and ') + ' add up to a total printed on your statement.'));
    }
    if (r.stats.repaired && r.stats.repaired.length && bc && !bc.bad.length) {
      add('repairNotice', notice('info', 'Fixed ' + r.stats.repaired.length + ' misread amount' + (r.stats.repaired.length > 1 ? 's' : '') + ' (rows ' + r.stats.repaired.map((f) => f.row + 1).join(', ') + ') using the running balance printed on your statement. They’re marked in blue below.'));
    }
    if (bc) {
      let n;
      if (!bc.bad.length) {
        n = notice('ok', '✓ Verified: every amount adds up with the running balance on your statement (' +
          bc.ok.toLocaleString() + ' of ' + (bc.ok + bc.unchecked).toLocaleString() + ' rows checked' +
          (bc.unchecked ? (r.accounts ? '; the others have no earlier balance to check against' : '; the first row has no earlier balance to check against') : '') + ').');
      } else {
        n = notice('warn', bc.bad.length + ' row' + (bc.bad.length > 1 ? 's don’t' : ' doesn’t') +
          ' add up with the running balance on your statement. They’re highlighted in red below. Compare them with your original and click a cell to fix it; the check reruns as you type.');
      }
      add('checkNotice', n);
    } else if (current.ocr && !(totals && totals.length)) {
      add('checkNotice', notice('warn', 'This statement has no running balance or totals we could check the numbers against. Compare the preview with your original before downloading; numbers the reader was unsure of are underlined.'));
    }
  }
  function renderTable() {
    const r = lastResult;
    const bad = new Set(r.stats.balanceCheck ? r.stats.balanceCheck.bad : []);
    const repaired = new Set((r.stats.repaired || []).map((f) => f.row));
    const unsure = new Set(current.unsure || []);
    let idx = r.rows.map((_, i) => i);
    if (!showAll) {
      const firstBad = [...bad].slice(0, 20);
      idx = [...new Set(idx.slice(0, 8).concat(firstBad))].sort((a, b) => a - b);
    }
    const table = document.createElement('table');
    const thead = table.createTHead().insertRow();
    const th0 = document.createElement('th'); th0.textContent = '#'; th0.className = 'rownum'; thead.appendChild(th0);
    r.headers.forEach((h) => { const th = document.createElement('th'); th.textContent = h; thead.appendChild(th); });
    const tbody = table.createTBody();
    let last = -1;
    idx.forEach((i) => {
      if (i !== last + 1 && last !== -1) {
        const gap = tbody.insertRow(); gap.className = 'gap';
        const td = gap.insertCell(); td.colSpan = r.headers.length + 1; td.textContent = '⋯';
      }
      last = i;
      const tr = tbody.insertRow(); tr.dataset.row = i;
      if (bad.has(i)) tr.className = 'bad';
      else if (repaired.has(i)) tr.className = 'fixed';
      const num = tr.insertCell(); num.textContent = i + 1; num.className = 'rownum';
      r.rows[i].forEach((v, j) => {
        const td = tr.insertCell();
        td.textContent = v; td.title = v + ' (click to edit)';
        const digits = String(v).replace(/[^\d]/g, '');
        if (digits.length >= 2 && unsure.has(digits) && !(r.stats.balanceCheck && !bad.has(i))) td.classList.add('unsure');
        try { td.contentEditable = 'plaintext-only'; } catch (e) { td.contentEditable = 'true'; }
        td.spellcheck = false;
        let before = v;
        td.addEventListener('focus', () => { td.title = ''; before = r.rows[i][j]; });
        td.addEventListener('blur', () => { if (r.rows[i][j] !== before) { before = r.rows[i][j]; noticeCorrection(i, j); } });
        td.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); td.blur(); } });
        td.addEventListener('input', () => {
          r.rows[i][j] = td.textContent.trim();
          r.edited = true;
          if (r.balances) {
            recheck();
            const nowBad = new Set(r.stats.balanceCheck.bad);
            tbody.querySelectorAll('tr').forEach((row) => {
              const k = row.cells[0] && row.cells[0].className === 'rownum' ? +row.cells[0].textContent - 1 : -1;
              if (k >= 0) row.classList.toggle('bad', nowBad.has(k));
            });
            renderCheck();
          }
        });
      });
    });
    els.preview.innerHTML = '';
    els.preview.appendChild(table);
    els.caption.innerHTML = '';
    const total = r.rows.length;
    const txt = document.createElement('span');
    txt.textContent = (showAll || total <= idx.length ? 'Showing all ' + total.toLocaleString() + ' rows.' : 'Showing ' + idx.length + ' of ' + total.toLocaleString() + ' rows.') + ' Click any cell to fix it before downloading.';
    els.caption.appendChild(txt);
    if (total > idx.length || showAll) {
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'linkbtn'; btn.id = 'showAllBtn';
      btn.textContent = showAll ? 'Show fewer' : 'Show all rows';
      btn.addEventListener('click', () => { showAll = !showAll; renderTable(); });
      els.caption.append(' ', btn);
    }
    els.preview.classList.toggle('tall', showAll);
    // Bring the first row that needs attention into view inside the preview box.
    const first = table.querySelector('tr.bad, tr.fixed');
    if (first) els.preview.scrollTop = Math.max(0, first.offsetTop - 60);
  }

  // ---- Remembered corrections, part of Pro ---------------------------------
  // Correct a name or a category once and it's applied to every row like it, now and in later files.
  const M = window.ImportoroMemory;
  function corrections() { try { return JSON.parse(store('io_corrections') || '{}') || {}; } catch (e) { return {}; } }
  function saveCorrections(rules) {
    const text = JSON.stringify(rules);
    store('io_corrections', text);
    return store('io_corrections') === text; // false when the browser blocks storage
  }
  // Rewrites the rows that share this description, leaving everything else (and other edits) alone.
  function reapply(key) {
    const r = lastResult, rules = corrections(), Cat = window.ImportoroCategories;
    if (!r || !r.sources) return 0;
    const codes = r.codeCol === -1 ? null : Object.assign({}, Cat.XERO_CODES, savedCodes());
    let rows = 0;
    r.sources.forEach((source, i) => {
      if (M.key(source) !== key) return;
      rows++;
      const x = M.resolve(source, r.items[i].amount, rules, Cat), row = r.rows[i];
      row[r.nameCol] = C.defuse(x.name);
      r.items[i].category = x.category; r.items[i].own = r.items[i].answer = r.items[i].edited = '';
      if (r.catCol !== -1) row[r.catCol] = C.defuse(x.category);
      if (codes) {
        row[r.codeCol] = String(codes[x.category] || '').trim();
        row[r.codeCol + 1] = row[r.codeCol] ? $('taxRate').value.trim() : '';
      }
      const tr = els.preview.querySelector('tr[data-row="' + i + '"]');
      if (tr) row.forEach((v, j) => { const td = tr.cells[j + 1]; if (td.textContent !== v) td.textContent = v; });
    });
    r.edited = true;
    redecorate();
    renderMemory();
    return rows;
  }
  function memoryMessage(text, action) {
    $('memoryMsg').replaceChildren(text);
    if (action) $('memoryMsg').append(' ', action);
  }
  function noticeCorrection(i, j) {
    const r = lastResult;
    if (!r || !r.sources || !r.rows[i]) return;
    if (/^(Amount|Credit|Debit)$/.test(r.headers[j])) { // keep "Spending by category" in step with the rows
      r.items[i].amount = rowAmount(r.rows[i]); r.stats.categories = tally(r); renderCategories(); renderBooks();
    }
    if (j === 0) renderBooks();
    if (j !== r.nameCol && j !== r.catCol) return;
    const source = r.sources[i], key = M.key(source), value = r.rows[i][j].trim();
    const isName = j === r.nameCol;
    if (!isName) { r.items[i].category = value || 'Uncategorized'; r.stats.categories = tally(r); renderCategories(); }
    r.items[i].edited = !!value; renderBooks();
    if (!value || !key) return;
    if (!usage().isPro) {
      const a = document.createElement('a');
      a.href = CHECKOUT_URL; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Get Pro for $10/month';
      memoryMessage('Changed for this file. Want Importoro to remember it next month?', a);
      return;
    }
    if (!M.specific(source)) {
      memoryMessage('Changed this row only. “' + source + '” is too general to remember, because different payments can have the same description.');
      return;
    }
    const old = corrections();
    // Typing the bank's own wording back in means "stop changing this".
    const saved = saveCorrections(M.learn(old, source, isName ? 'name' : M.side(r.items[i].amount), isName && value === C.defuse(source) ? '' : value));
    if (!saved) { memoryMessage('Changed this row only. Your browser is blocking storage, so Importoro can’t remember it.'); return; }
    const others = reapply(key) - 1;
    const undo = document.createElement('button');
    undo.type = 'button'; undo.className = 'link-btn'; undo.textContent = 'Undo';
    undo.addEventListener('click', () => { saveCorrections(old); reapply(key); memoryMessage('Undone.'); });
    memoryMessage((isName && value === C.defuse(source) ? 'Got it. “' + source + '” will keep its own name from now on.'
      : 'Got it. “' + source + '” will be “' + value + '” from now on.') +
      (others > 0 ? ' ' + others + ' similar row' + (others > 1 ? 's' : '') + ' here changed too.' : ''), undo);
  }
  function renderMemory() {
    const rules = corrections(), keys = Object.keys(rules).sort();
    $('memoryBox').classList.toggle('hidden', !(lastResult && lastResult.sources && usage().isPro && keys.length));
    $('memoryCount').textContent = keys.length;
    $('memoryFor').textContent = client() ? ' for ' + client().name : '';
    $('memoryList').replaceChildren(...keys.map((key) => {
      const rule = rules[key], li = document.createElement('li');
      const from = document.createElement('span'); from.className = 'memory-from'; from.textContent = rule.from;
      li.append(from);
      const both = rule.in && rule.out;
      [['name', 'Name'], ['out', both ? 'Category, money out' : 'Category'], ['in', both ? 'Category, money in' : 'Category']].forEach(([field, label]) => {
        if (!rule[field]) return;
        const l = document.createElement('label'), inp = document.createElement('input');
        inp.value = rule[field]; inp.maxLength = 120; inp.autocomplete = 'off';
        inp.setAttribute('aria-label', label + ' for ' + rule.from);
        if (field !== 'name') inp.setAttribute('list', 'memoryCategories');
        inp.addEventListener('change', () => { saveCorrections(M.learn(corrections(), rule.from, field, inp.value.trim())); reapply(key); });
        l.append(label, inp); li.append(l);
      });
      const del = document.createElement('button');
      del.type = 'button'; del.className = 'link-btn'; del.textContent = 'Forget';
      del.setAttribute('aria-label', 'Forget the correction for ' + rule.from);
      del.addEventListener('click', () => { const all = corrections(); delete all[key]; saveCorrections(all); reapply(key); $('memoryMsg').replaceChildren(); });
      li.append(del);
      return li;
    }));
  }
  $('memoryCategories').replaceChildren(...window.ImportoroCategories.CATEGORIES.map((c) => new Option(c, c)));

  function renderPaywall() {
    const u = usage();
    const blocked = !u.isPro && u.remaining === 0 && !(current && store('cs_last') === current.name + '|' + current.text.length);
    els.paywall.classList.toggle('hidden', !blocked);
    els.download.classList.toggle('hidden', blocked || !lastResult);
    if (blocked) $('zipBtn').classList.add('hidden');
  }

  function download() {
    if (!lastResult || !current || nothingNew()) return;
    const u = usage();
    // Downloading the same file again (say, after fixing a cell) doesn't use another free file.
    const fileKey = current.name + '|' + current.text.length;
    const again = store('cs_last') === fileKey;
    if (!u.isPro && u.remaining === 0 && !again) { renderPaywall(); return; }
    const name = clientPrefix() + current.name.replace(/\.(csv|tsv|txt|xlsx|xlsm|pdf|docx|jpe?g|png|heic|heif|webp|gif|tiff?|bmp)$/i, '') + '_cleaned.csv';
    const csv = csvOf(lastResult);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (!u.isPro && !again) { store('cs_count', String(u.count + 1)); store('cs_last', fileKey); }
    renderPlan();
    remember(lastResult.rows.length);
    flash('Downloaded ' + name);
  }

  // ---- Clients, part of Pro -------------------------------------------------
  function clientPrefix() {
    const c = preset() === 'quickbooks' && client();
    return c ? (c.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/^[. ]+/, '').replace(/\s+/g, ' ').trim() || 'client') + ' - ' : '';
  }
  function clientMessage(...parts) { $('clientMsg').replaceChildren(...parts); }
  function renderClients() {
    const pro = usage().isPro, all = pro ? clients() : {}, c = client(), items = K.list(all);
    $('clientSelect').replaceChildren(new Option('No client', ''), ...items.map((x) => new Option(x.name, x.id)));
    $('clientSelect').value = c ? clientId : '';
    $('clientPick').classList.toggle('hidden', !items.length);
    $('clientIntro').classList.toggle('hidden', !!items.length);
    $('clientMore').classList.toggle('hidden', !pro);
    $('clientEdit').classList.toggle('hidden', !c);
    $('clientDelete').textContent = 'Delete client';
    if (c && document.activeElement !== $('clientRename')) $('clientRename').value = c.name;
  }
  function chooseClient(id) {
    clientId = id;
    try { if (id) sessionStorage.setItem('io_client', id); else sessionStorage.removeItem('io_client'); } catch (e) { /* storage blocked */ }
    renderClients(); loadQbo();
    $('yearClient').value = $('sumClient').value = $('billClient').value = client() ? client().name : '';
    if (!current || preset() !== 'quickbooks') return;
    const edited = lastResult && lastResult.edited;
    applySetup(); run();
    if (edited) memoryMessage('This file was cleaned again with ' + (client() ? client().name + '’s' : 'your general') + ' settings, so changes you made in the preview were reset.');
  }
  $('clientSelect').addEventListener('change', (e) => { clientMessage(); chooseClient(e.target.value); });
  $('clientNew').addEventListener('click', () => {
    clientMessage();
    if (!usage().isPro) {
      const a = document.createElement('a');
      a.href = CHECKOUT_URL; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Get Pro for $10/month';
      clientMessage('Separate settings for each client are part of Pro. ', a);
      return;
    }
    $('clientForm').classList.toggle('hidden');
    $('clientName').value = ''; $('clientName').focus();
  });
  $('clientForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = K.tidyName($('clientName').value), all = clients();
    if (!name) { $('clientName').focus(); return; }
    let id = K.idFor(all, name);
    if (id) clientMessage('You already have ' + all[id].name + ', so it’s selected now.');
    else {
      // A new client starts with a copy of the settings in use, so nobody starts from nothing.
      const data = {};
      K.SCOPED.forEach((k) => { const v = store(k); if (v !== null) data[k] = v; });
      id = Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
      all[id] = { name, data };
      if (!saveClients(all)) { clientMessage('Your browser is blocking storage, so Importoro can’t save this client.'); return; }
      clientMessage(name + ' added. Corrections and account codes you change from now on are saved for ' + name + ' only.');
    }
    $('clientForm').classList.add('hidden');
    chooseClient(id);
  });
  $('clientRename').addEventListener('change', () => {
    const all = clients(), name = K.tidyName($('clientRename').value), taken = K.idFor(all, name);
    if (!name || (taken && taken !== clientId) || !all[clientId]) {
      if (taken) clientMessage('You already have a client called ' + name + '.');
      $('clientRename').value = client() ? client().name : ''; return;
    }
    all[clientId].name = name; saveClients(all); renderClients();
    $('yearClient').value = $('sumClient').value = $('billClient').value = name;
    clientMessage('Renamed to ' + name + '.');
  });
  // Two clicks to delete, and the last one can be undone.
  $('clientDelete').addEventListener('click', () => {
    const c = client(), id = clientId; if (!c) return;
    if ($('clientDelete').textContent === 'Delete client') { $('clientDelete').textContent = 'Delete ' + c.name + ' and its settings?'; return; }
    const all = clients(); delete all[id]; saveClients(all);
    chooseClient('');
    const undo = document.createElement('button');
    undo.type = 'button'; undo.className = 'link-btn'; undo.textContent = 'Undo';
    undo.addEventListener('click', () => { const now = clients(); now[id] = c; saveClients(now); chooseClient(id); clientMessage(c.name + ' is back.'); });
    clientMessage(c.name + ' deleted. ', undo);
  });
  function generalSettings() { const g = {}; K.SCOPED.forEach((k) => { const v = plainStore(k); if (v !== null) g[k] = v; }); return g; }
  // What this browser remembers, for the sidebar's Settings.
  function savedHere() {
    const all = clients(), sets = [generalSettings(), ...Object.values(all).map((c) => c.data)];
    const count = (k) => sets.reduce((n, d) => { try { return n + Object.values(JSON.parse(d[k] || '{}')).filter(Boolean).length; } catch (e) { return n; } }, 0);
    return { clients: Object.keys(all).length, corrections: count('io_corrections'), setups: count('io_setups'), codes: count('cs_codes') };
  }
  function clearSaved() {
    try { [...K.SCOPED, 'io_clients'].forEach((k) => localStorage.removeItem(k)); } catch (e) { /* storage blocked */ }
    clientMessage(); chooseClient('');
  }
  function saveBackup() {
    const url = URL.createObjectURL(new Blob([K.backup(clients(), generalSettings())], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'importoro-settings-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  $('clientBackup').addEventListener('click', () => { saveBackup(); clientMessage('Backup saved to your downloads. It holds your settings, not your bank files.'); });
  $('clientRestore').addEventListener('click', () => $('clientFile').click());
  $('clientFile').addEventListener('change', async () => {
    const f = $('clientFile').files[0]; $('clientFile').value = '';
    if (!f) return;
    try {
      if (f.size > 5e6) throw new Error('This file is too big to be an Importoro settings backup.');
      const m = K.merge(clients(), generalSettings(), K.readBackup(await f.text()));
      if (!saveClients(m.clients)) throw new Error('Your browser is blocking storage or is full, so the backup couldn’t be added.');
      Object.keys(m.general).forEach((k) => plainStore(k, m.general[k]));
      chooseClient(clientId);
      clientMessage('Backup added: ' + m.added + ' new client' + (m.added === 1 ? '' : 's') + '. Settings you already had here were kept.');
    } catch (e) { clientMessage(e.message); }
  });

  // ---- Saved setups ------------------------------------------------------
  // A setup remembers every choice made for one kind of file (a bank's export, a supplier's price list),
  // keyed by that file's column names. The next file with the same columns is set up the same way.
  // Setups live in this browser only.
  const SETUP_FIELDS = { dateFormat: 'value', qbLayout: 'value', optTrim: 'checked', optDedupe: 'checked', optEmpty: 'checked', optQbOnly: 'checked', optCategories: 'checked', optExtras: 'checked', optSwap: 'checked', optFees: 'checked', taxRate: 'value', qboType: 'value', qboAcct: 'value', qboCur: 'value' };
  function setups() { try { return JSON.parse(store('io_setups') || '{}') || {}; } catch (e) { return {}; } }
  function setupKey(text) {
    const line = String(text || '').split(/\r?\n/).find((l) => l.trim()) || '';
    const cells = line.toLowerCase().split(/[,\t;|]/).map((c) => c.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim());
    // Only a real header row (two or more named columns, not numbers) identifies a kind of file.
    if (cells.filter((c) => /[a-z]/.test(c)).length < 2) return null;
    return cells.join('|');
  }
  function applySetup() {
    current.setup = null;
    const key = setupKey(current.text), s = key && setups()[key];
    if (!s) return;
    const p = document.getElementById('p-' + s.preset);
    if (p) p.checked = true;
    for (const [id, prop] of Object.entries(SETUP_FIELDS)) if (s[id] !== undefined && $(id)) $(id)[prop] = s[id];
    renderPreset();
    current.setup = s.name;
  }
  function renderSetup() {
    const key = current && setupKey(current.text);
    $('setupBar').classList.toggle('hidden', !key);
    $('setupForm').classList.add('hidden');
    if (!key) return;
    const s = setups()[key];
    $('setupText').textContent = s ? 'Using your saved setup “' + s.name + '”.' : 'Get this file every month?';
    $('setupSaveToggle').textContent = s ? 'Update it' : 'Save this setup';
    $('setupForget').classList.toggle('hidden', !s);
  }
  $('setupSaveToggle').addEventListener('click', () => {
    const s = setups()[setupKey(current.text)];
    $('setupName').value = s ? s.name : current.name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_-]+/g, ' ').slice(0, 40);
    $('setupForm').classList.toggle('hidden');
    $('setupName').focus(); $('setupName').select();
  });
  $('setupForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const key = setupKey(current.text);
    if (!key) return;
    const all = setups();
    const s = { name: $('setupName').value.trim() || 'My file', preset: preset(), saved: new Date().toISOString() };
    for (const [id, prop] of Object.entries(SETUP_FIELDS)) if ($(id)) s[id] = $(id)[prop];
    all[key] = s; store('io_setups', JSON.stringify(all));
    current.setup = s.name;
    renderSetup();
    $('setupText').textContent = 'Saved as “' + s.name + '”. Next time you add a file with these columns, it’s set up for you.';
  });
  $('setupForget').addEventListener('click', () => {
    const all = setups(); delete all[setupKey(current.text)]; store('io_setups', JSON.stringify(all));
    current.setup = null; renderSetup();
    $('setupText').textContent = 'Forgotten. Your choices stay as they are for this file.';
  });

  // ---- QuickBooks bank feed (.QBO), a Pro download ------------------------
  const qbo = { box: $('qboBox'), type: $('qboType'), acct: $('qboAcct'), cur: $('qboCur'), btn: $('qboBtn'), msg: $('qboMsg') };
  // Offered for bank and card files headed to QuickBooks; Xero has its own CSV layouts.
  function renderQbo() {
    const show = !!lastResult && preset() === 'quickbooks' && /^[34]$/.test($('qbLayout').value) && lastResult.rows.some((r) => /\d/.test(r[0] || ''));
    $('qboBox').classList.toggle('hidden', !show);
    // A card statement goes into a credit card account, unless the person has said otherwise.
    if (lastResult && current && !current.setup && !current.typeChosen) qbo.type.value = lastResult.stats.cardFlipped ? 'CREDITCARD' : store('io_qbo_type') || 'CHECKING';
    $('qboMsg').textContent = '';
    // QuickBooks loads a .QBO into one account, so a checking account and a card each need their own file.
    const several = show && lastResult.accounts ? lastResult.accounts.list : null;
    qbo.box.querySelector('.qbo-opts').classList.toggle('several', !!several);
    $('qboEach').classList.toggle('hidden', !several);
    if (several) $('qboEach').textContent = 'You’ll get ' + several.length + ' files in a zip, one for each account: ' + several.map((a) => a.label).join(', ') + '.';
    qbo.btn.textContent = several ? 'Download a .QBO for each account' : 'Download .QBO for QuickBooks';
  }
  function loadQbo() {
    qbo.type.value = store('io_qbo_type') || 'CHECKING';
    qbo.acct.value = store('io_qbo_acct') || '';
    qbo.cur.value = store('io_qbo_cur') || (/-CA$/i.test(navigator.language || '') ? 'CAD' : 'USD');
  }
  loadQbo();
  qbo.type.addEventListener('change', () => { if (current) current.typeChosen = true; });
  qbo.acct.addEventListener('input', () => { qbo.acct.value = qbo.acct.value.replace(/\D/g, '').slice(0, 4); });
  function downloadQbo() {
    if (!lastResult || !current) return;
    if (!usage().isPro) {
      qbo.msg.innerHTML = '';
      qbo.msg.append('The .QBO bank feed is part of Pro. ');
      const a = document.createElement('a');
      a.href = CHECKOUT_URL; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Get Pro for $10/month';
      qbo.msg.append(a, '. Your CSV download above is still free.');
      return;
    }
    if (nothingNew()) return;
    if (current.typeChosen) store('io_qbo_type', qbo.type.value);
    store('io_qbo_acct', qbo.acct.value); store('io_qbo_cur', qbo.cur.value);
    const fresh = newRows(lastResult);
    const make = (keep, type, number) => {
      const only = (list) => (list && (keep || fresh) ? list.filter((_, i) => (!keep || keep(i)) && (!fresh || fresh(i))) : list);
      return window.ImportoroQBO.toQBO(lastResult.headers, only(lastResult.rows), {
        dateFormat: $('dateFormat').value, accountType: type, accountId: number, currency: qbo.cur.value, balances: only(lastResult.balances), sources: only(lastResult.sources),
      });
    };
    if (lastResult.accounts) { downloadEachQbo(make); return; }
    let out;
    try { out = make(null, qbo.type.value, qbo.acct.value); } catch (e) { qbo.msg.textContent = e.message; return; }
    const name = clientPrefix() + current.name.replace(/\.[a-z0-9]{2,5}$/i, '') + '_cleaned.qbo';
    const url = URL.createObjectURL(new Blob([out.text], { type: 'application/vnd.intu.qbo' }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    qbo.msg.textContent = out.count.toLocaleString() + ' transactions saved to ' + name + '.' +
      (out.skipped ? ' ' + out.skipped + ' row' + (out.skipped > 1 ? 's' : '') + ' without a readable date or amount ' + (out.skipped > 1 ? 'were' : 'was') + ' left out.' : '') +
      ' In QuickBooks, go to Transactions, then Bank transactions, then Upload transactions.';
    remember(out.count, 'QuickBooks .QBO');
    flash('Downloaded ' + name);
  }
  function downloadEachQbo(make) {
    const { list, from } = lastResult.accounts, files = [];
    let count = 0, skipped = from.filter((n) => n === -1).length;
    list.forEach((a, n) => {
      let out;
      if (from.some((x) => x === n) && from.every((x, i) => x !== n || inBooks.out.has(i))) return; // all of it is in QuickBooks already
      try { out = make((i) => from[i] === n, a.type || 'CHECKING', a.number); } catch (e) { skipped += from.filter((x) => x === n).length; return; }
      count += out.count; skipped += out.skipped;
      const base = a.label.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[^\w -]+/g, '').trim() || 'account-' + (n + 1);
      files.push({ name: files.some((f) => f.name === base + '.qbo') ? base + '-' + (n + 1) + '.qbo' : base + '.qbo', text: out.text });
    });
    if (!files.length) { qbo.msg.textContent = 'None of the rows has a date and an amount QuickBooks could read.'; return; }
    const name = clientPrefix() + 'importoro-' + files.length + '-accounts-qbo.zip';
    const url = URL.createObjectURL(new Blob([window.ImportoroZip.makeZip(files)], { type: 'application/zip' }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    qbo.msg.textContent = count.toLocaleString() + ' transactions saved in ' + files.length + ' files in ' + name + '.' +
      (skipped ? ' ' + skipped + ' row' + (skipped > 1 ? 's' : '') + ' without a readable date or amount ' + (skipped > 1 ? 'were' : 'was') + ' left out.' : '') +
      ' Unzip it, then load each file into its own account in QuickBooks: Transactions, Bank transactions, Upload transactions.';
    flash('Downloaded ' + name);
  }
  qbo.btn.addEventListener('click', downloadQbo);

  // ---- Sales and fees ------------------------------------------------------
  // PayPal, Stripe, Shopify and Square files: the full sale and the fee on their own lines.
  function renderFees() {
    const f = lastResult && preset() === 'quickbooks' && lastResult.stats.fees;
    $('feeBox').classList.toggle('hidden', !f);
    $('feeMsg').replaceChildren();
    if (!f) return;
    if (!usage().isPro) $('optFees').checked = false;
    $('feeHeadline').textContent = C.formatMoney(f.total) + ' in fees was taken out of ' + f.count.toLocaleString() + ' payment' + (f.count === 1 ? '' : 's') + '.';
  }
  $('optFees').addEventListener('change', () => {
    if (usage().isPro) { run(); return; }
    $('optFees').checked = false;
    const a = document.createElement('a');
    a.href = CHECKOUT_URL; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Get Pro for $10/month';
    $('feeMsg').replaceChildren('Separate lines for sales and fees are part of Pro. ', a, '. Your file still has the right total.');
  });

  // ---- Year check ---------------------------------------------------------
  // Several statements at once: is any month missing, and does each one start where the last one ended?
  const Y = window.ImportoroYearCheck;
  const year = { parts: null, accounts: [], account: 0, order: 'MDY', from: null, to: null, report: null };
  function startYear() {
    year.parts = null; year.report = null; year.accounts = []; current.moves = null; current.onCard = null;
    if (preset() === 'quickbooks' && current.parts && current.parts.length > 1) {
      year.order = $('dateFormat').value;
      const parts = current.parts.map((p) => {
        try { return { name: p.name, card: isCard(p), result: C.cleanCsv(p.text, { preset: 'quickbooks', qbLayout: '3', dateFormat: year.order, dedupe: false, repairAmounts: p.ocr, card: isCard(p) }) }; } catch (e) { return null; }
      }).filter(Boolean);
      current.moves = T.find(parts, year.order);
      // Which rows of the combined file came from a card statement.
      current.onCard = new Set();
      parts.filter((p) => Tax.onCard(p.name, p.result.items, p.card || p.result.stats.cardFlipped)).forEach(({ result: r }) => r.rows.forEach((row, i) => current.onCard.add(T.key(row[0], Math.round(r.items[i].amount * 100), r.sources[i]))));
      // A gap is only a gap within one account, so each account is checked on its own.
      year.accounts = current.moves.accounts.map((a) => ({ label: a.label, parts: a.files.map((i) => parts[i]) }));
      if (year.accounts.length < 2) year.accounts = [{ label: '', parts }];
      $('yearAccount').replaceChildren(...year.accounts.map((a, i) => {
        const n = Y.check(a.parts, year.order).problems.length;
        return new Option(a.label + (n ? ' (' + n + ' to check)' : ''), i);
      }));
      $('yearAccountWrap').classList.toggle('hidden', year.accounts.length < 2);
      openAccount(0);
    }
    renderYear();
  }
  function openAccount(i) {
    const parts = year.accounts[i].parts, found = Y.check(parts, year.order);
    if (found.from !== null) {
      year.parts = parts; year.from = found.from; year.to = found.to;
      // Statements at either end can be missing too, so the period can be stretched by a year each way.
      const fill = (id, a, b, value) => $(id).replaceChildren(...Array.from({ length: b - a + 1 }, (_, i) => new Option(Y.monthName(a + i), a + i, false, a + i === value)));
      fill('yearFrom', found.from - 12, found.to, found.from);
      fill('yearTo', found.from, found.to + 12, found.to);
    }
  }
  $('yearAccount').addEventListener('change', (e) => { openAccount(+e.target.value); renderYear(); });
  function renderYear() {
    $('yearBox').classList.toggle('hidden', !year.parts);
    if (!year.parts) return;
    const r = year.report = Y.check(year.parts, year.order, { from: year.from, to: year.to });
    current.failed.forEach((name) => r.problems.push({ kind: 'unread', name }));
    const pro = usage().isPro, n = r.problems.length;
    $('yearHeadline').textContent = Y.headline(r);
    $('yearHeadline').classList.toggle('good', !n);
    $('yearMonths').replaceChildren(...r.months.map((m) => {
      const d = document.createElement('div'), b = document.createElement('b');
      d.className = m.status; b.textContent = Y.monthName(m.month, true);
      d.append(b, Y.STATUS[m.status]);
      return d;
    }));
    $('yearProblems').replaceChildren(...(pro ? r.problems : []).map((p) => {
      const e = Y.explain(p), li = document.createElement('li'), b = document.createElement('b');
      b.textContent = e.title; li.append(b, e.text);
      return li;
    }));
    $('yearPro').classList.toggle('hidden', !pro);
    $('yearMsg').replaceChildren();
    if (!pro) {
      const a = document.createElement('a');
      a.href = CHECKOUT_URL; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Get Pro for $10/month';
      $('yearMsg').append(a, n ? ' to see exactly what to check, and a one-page report for your client.' : ' for a one-page report to keep or send to your client.');
    }
  }
  $('yearFrom').addEventListener('change', (e) => { year.from = +e.target.value; if (year.to < year.from) { year.to = year.from; $('yearTo').value = year.to; } renderYear(); });
  $('yearTo').addEventListener('change', (e) => { year.to = +e.target.value; if (year.from > year.to) { year.from = year.to; $('yearFrom').value = year.from; } renderYear(); });
  $('yearReport').addEventListener('click', () => {
    if (year.report && usage().isPro) printPage(Y.report(year.report, $('yearClient').value.trim(), today()), 'Statement check report');
  });

  // ---- Bookkeeping: transfers, monthly summary, client questions, receipts ----
  // Everything here works on bank and card files, and what it finds is worked out again whenever the file is cleaned again.
  const T = window.ImportoroTransfers, S = window.ImportoroSummary, Q = window.ImportoroQuestions, R = window.ImportoroReceipts, Tax = window.ImportoroContractors, In = window.ImportoroInBooks, Bills = window.ImportoroRecurring;
  const Cats = window.ImportoroCategories;
  const isBankResult = (r) => !!(r && r.sources && r.items && r.headers.indexOf('Date') === 0);
  const plural = (n, one, many) => n.toLocaleString() + ' ' + (n === 1 ? one : many);
  function proLink() {
    const a = document.createElement('a');
    a.href = CHECKOUT_URL; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Get Pro for $10/month';
    return a;
  }
  function saveFile(name, data, type) {
    const url = URL.createObjectURL(new Blob([data], { type }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash('Downloaded ' + name);
  }
  const saveCsv = (suffix, rows) => saveFile(clientPrefix() + current.name.replace(/\.[a-z0-9]{2,5}$/i, '') + suffix, C.serializeCSV(rows.map((r) => r.map((c) => C.defuse(String(c)))), '\r\n'), 'text/csv;charset=utf-8');
  // The browser's print window also saves PDFs, so a report needs no upload and no extra software.
  function printPage(html, title) {
    const old = $('printFrame'); if (old) old.remove();
    const f = document.createElement('iframe');
    f.id = 'printFrame'; f.title = title;
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    f.onload = () => { f.contentWindow.focus(); f.contentWindow.print(); };
    f.srcdoc = html;
    document.body.appendChild(f);
  }
  const today = () => new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

  function rowsNow(r) {
    const rules = usage().isPro ? corrections() : {};
    return r.rows.map((row, i) => {
      const x = r.items[i], rule = M.find(rules, r.sources[i]);
      return { date: row[0], amount: x.amount, source: r.sources[i], name: row[r.nameCol], category: x.category, own: !!x.own, answer: x.answer || '', known: !!(x.answer || x.edited || (rule && (rule.name || rule[M.side(x.amount)]))) };
    });
  }
  // Money moved between the person's own accounts is neither spending nor income.
  function tally(r) { return Cats.summarize(r.items.filter((x) => !x.own)); }
  function setCategory(r, i, category) {
    r.items[i].category = category;
    if (r.catCol !== -1) r.rows[i][r.catCol] = C.defuse(category);
    if (r.codeCol !== -1) {
      const code = String(Object.assign({}, Cats.XERO_CODES, savedCodes())[category] || '').trim();
      r.rows[i][r.codeCol] = code; r.rows[i][r.codeCol + 1] = code ? $('taxRate').value.trim() : '';
    }
  }
  function showRow(i) {
    const tr = els.preview.querySelector('tr[data-row="' + i + '"]');
    if (tr) lastResult.rows[i].forEach((v, j) => { const td = tr.cells[j + 1]; if (td && td.textContent !== v) td.textContent = v; });
  }
  const transfersKept = () => (current.moves ? current.moves.pairs.filter((p) => !current.refused.has(p.id)) : []);
  // Marks transfers and fills in the client's answers, on the combined file or on one statement of it.
  function decorate(r) {
    if (!isBankResult(r)) return;
    const pro = usage().isPro, marks = pro ? T.marks(transfersKept()) : new Map(), left = new Map([...marks].map(([k, v]) => [k, v.slice()]));
    const answers = pro ? current.answers : {}, any = Object.keys(answers).length > 0;
    const sign = $('optSwap').checked ? -1 : 1, changed = [];
    const ids = any || r.items.some((x) => x.answer) ? Q.refs(rowsNow(r)) : [];
    r.items.forEach((x, i) => {
      const kinds = left.size ? left.get(T.key(r.rows[i][0], Math.round(x.amount * 100) * sign, r.sources[i])) : null;
      const kind = kinds && kinds.length ? kinds.shift() : '';
      if (kind !== (x.own || '')) {
        if (kind) { if (!x.own) x.before = x.category; setCategory(r, i, kind); } else setCategory(r, i, x.before);
        x.own = kind; changed.push(i);
      }
      const answer = answers[ids[i]] || '';
      if (answer && answer !== x.answer) {
        const y = Q.resolve(r.sources[i], x.amount, answer);
        r.rows[i][r.nameCol] = C.defuse(y.name); setCategory(r, i, y.category);
        x.answer = answer; changed.push(i);
      }
    });
    r.stats.categories = tally(r);
    if (!changed.length) return;
    r.csv = C.serializeCSV([r.headers].concat(r.rows), r.stats.lineEnding);
    if (r === lastResult) changed.forEach(showRow);
  }
  function renderBooks() {
    renderTransfers(); renderSummary(); renderContractors(); renderBills(); renderQuestions(); renderReceipts(); renderInBooks(); renderTodo();
  }
  // Used after a change that touches the marks or answers, without cleaning the file again.
  function redecorate() {
    if (!lastResult) return;
    decorate(lastResult); renderCategories(); renderBooks();
  }

  // Transfers between the person's own accounts.
  function renderTransfers() {
    const pairs = isBankResult(lastResult) && current.moves ? current.moves.pairs : [];
    $('moveBox').classList.toggle('hidden', !pairs.length);
    if (!pairs.length) return;
    const pro = usage().isPro, kept = pro ? transfersKept() : pairs;
    const total = C.formatMoney(kept.reduce((n, p) => n + p.cents, 0) / 100);
    $('moveHeadline').textContent = kept.length ? 'Found ' + plural(kept.length, 'transfer', 'transfers') + ' between these accounts, ' + total + ' in all.' : 'No transfers marked.';
    $('moveMsg').replaceChildren();
    $('movePro').classList.toggle('hidden', !pro);
    $('moveTable').replaceChildren();
    if (!pro) { $('moveMsg').append(proLink(), ' to see each one and keep them out of your income and spending.'); return; }
    const t = $('moveTable'), head = t.createTHead().insertRow(), body = t.createTBody();
    ['From and to', 'Date', 'Amount', ''].forEach((h) => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = h; head.appendChild(th); });
    pairs.slice(0, 100).forEach((p) => {
      const off = current.refused.has(p.id), tr = body.insertRow(), b = document.createElement('button');
      tr.className = off ? 'off' : '';
      tr.insertCell().textContent = p.out.account + ' → ' + p.in.account;
      tr.cells[0].title = p.out.text + ' → ' + p.in.text;
      tr.insertCell().textContent = p.out.date; tr.insertCell().textContent = C.formatMoney(p.cents / 100);
      b.type = 'button'; b.className = 'link-btn'; b.textContent = off ? 'Mark as transfer' : 'Not a transfer';
      b.addEventListener('click', () => { if (off) current.refused.delete(p.id); else current.refused.add(p.id); redecorate(); });
      tr.insertCell().appendChild(b);
    });
    if (pairs.length > 100) $('moveMsg').textContent = 'Showing 100 of ' + pairs.length.toLocaleString() + '; the list you download has them all.';
  }
  $('moveSave').addEventListener('click', () => { if (current && usage().isPro) saveCsv('_transfers.csv', T.report(transfersKept())); });

  // Money in and out, month by month.
  let monthly = null;
  function renderSummary() {
    monthly = isBankResult(lastResult) ? S.build(rowsNow(lastResult), $('dateFormat').value) : null;
    const show = !!monthly && monthly.months.length > 0;
    $('sumBox').classList.toggle('hidden', !show);
    if (!show) return;
    const pro = usage().isPro, sel = $('sumMonth'), was = sel.value;
    $('sumHeadline').textContent = 'Money in ' + Y.money(monthly.moneyIn) + ', money out ' + Y.money(monthly.moneyOut) + '.';
    $('sumPro').classList.toggle('hidden', !pro);
    $('sumMsg').replaceChildren(...(pro ? [] : [proLink(), ' for a one-page report for each month, ready to send to a client.']));
    sel.replaceChildren(...monthly.months.map((m) => new Option(Y.monthName(m.month), m.month)));
    if (monthly.months.length > 1) sel.prepend(new Option('Every month, one page each', ''));
    if ([...sel.options].some((o) => o.value === was)) sel.value = was; else sel.selectedIndex = 0;
  }
  $('sumPrint').addEventListener('click', () => {
    if (!monthly || !usage().isPro) return;
    printPage(S.report(monthly, $('sumMonth').value === '' ? null : +$('sumMonth').value, $('sumClient').value.trim(), today()), 'Money in and out report');
  });

  // What each contractor was paid in a year.
  let taxes = null;
  function renderContractors() {
    const sign = $('optSwap').checked ? -1 : 1, card = isBankResult(lastResult) && !current.onCard && Tax.onCard(current.name, lastResult.items, current.card || lastResult.stats.cardFlipped);
    const rows = isBankResult(lastResult) ? rowsNow(lastResult).map((x) => Object.assign(x, { card: current.onCard ? current.onCard.has(T.key(x.date, Math.round(x.amount * 100) * sign, x.source)) : card })) : [];
    taxes = rows.length ? Tax.build(rows, $('dateFormat').value) : null;
    const show = !!taxes && taxes.years.length > 0;
    $('taxBox').classList.toggle('hidden', !show);
    if (!show) return;
    const pro = usage().isPro, sel = $('taxYear'), was = sel.value;
    sel.replaceChildren(...taxes.years.map((y) => new Option(y.year, y.year)));
    // January's statement alone shouldn't hide the year being filed: start on the year with the most payments.
    const most = taxes.years.reduce((a, b) => (b.people.length > a.people.length ? b : a));
    sel.value = taxes.years.some((y) => String(y.year) === was) ? was : most.year;
    const y = taxYear(), n = Tax.over(y, current.picks).length, max = Tax.dollars(Tax.limit(y.year));
    $('taxHeadline').textContent = n ? plural(n, 'person or business was', 'people or businesses were') + ' paid ' + max + ' or more in ' + y.year + '.' : 'Nobody was paid ' + max + ' or more in ' + y.year + ' in these statements.';
    $('taxPro').classList.toggle('hidden', !pro);
    $('taxTable').replaceChildren();
    const lost = y.unnamed ? plural(y.unnamed, 'payment doesn’t', 'payments don’t') + ' say who was paid (' + Y.money(y.unnamedCents) + ' in all). ' : '';
    if (!pro) { $('taxMsg').replaceChildren(lost, proLink(), ' to see each name and total, ready to print.'); return; }
    const maybe = Tax.unsure(y, current.picks).length;
    $('taxMsg').textContent = [maybe ? plural(maybe, 'other was', 'others were') + ' paid that much too, but the bank doesn’t say what for. Tick the ones who did work for you.' : '',
      lost ? lost + 'Use “Questions for your client” to find out, and they’ll be added here.' : ''].filter(Boolean).join(' ');
    const t = $('taxTable'), head = t.createTHead().insertRow(), body = t.createTBody(), ticked = new Set(Tax.chosen(y, current.picks));
    ['Paid to', 'Payments', 'Total', 'Count it'].forEach((h) => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = h; head.appendChild(th); });
    y.people.slice(0, 200).forEach((p) => {
      const tr = body.insertRow(), who = tr.insertCell(), small = document.createElement('small'), box = document.createElement('input');
      tr.className = ticked.has(p) ? '' : 'off';
      small.className = 'tax-note'; small.textContent = Tax.note(p, y.year);
      who.append(p.name, small);
      tr.insertCell().textContent = p.count || '';
      tr.insertCell().textContent = Y.money(p.cents);
      box.type = 'checkbox'; box.checked = ticked.has(p); box.disabled = !p.cents; box.setAttribute('aria-label', 'Count ' + p.name);
      box.addEventListener('change', () => {
        current.picks[p.key] = box.checked; renderContractors();
        const again = [...$('taxTable').querySelectorAll('input')].find((b) => b.getAttribute('aria-label') === 'Count ' + p.name);
        if (again) again.focus();
      });
      tr.insertCell().appendChild(box);
    });
    $('taxPrint').disabled = $('taxSave').disabled = !ticked.size;
  }
  const taxYear = () => taxes.years.find((y) => String(y.year) === $('taxYear').value);
  $('taxYear').addEventListener('change', renderContractors);
  $('taxPrint').addEventListener('click', () => { if (taxes && usage().isPro) printPage(Tax.report(taxYear(), current.picks, $('taxClient').value.trim(), today()), 'Contractor totals'); });
  $('taxSave').addEventListener('click', () => { if (taxes && usage().isPro) saveCsv('_contractors_' + $('taxYear').value + '.csv', Tax.sheet(taxYear(), current.picks)); });

  // Bills that come back every week, month or year. Free for everyone.
  let bills = { bills: [], yearly: 0 };
  function renderBills() {
    const bank = isBankResult(lastResult), rows = bank ? rowsNow(lastResult) : [], from = bank && lastResult.accounts && lastResult.accounts.from;
    // Transfers are only marked for Pro, but nobody's own transfers are bills.
    const sign = $('optSwap').checked ? -1 : 1, moved = usage().isPro ? new Map() : T.marks(transfersKept());
    rows.forEach((x, i) => { x.account = from ? from[i] : 0; if (moved.size && moved.has(T.key(x.date, Math.round(x.amount * 100) * sign, x.source))) x.own = true; });
    bills = Bills.build(rows, $('dateFormat').value);
    const list = bills.bills, on = list.filter((b) => !b.stopped).length;
    $('billBox').classList.toggle('hidden', !list.length);
    $('billTable').replaceChildren();
    if (!list.length) return;
    $('billHeadline').textContent = plural(list.length, 'repeating bill', 'repeating bills') + ' found' + (on ? ', about ' + Y.money(bills.yearly) + ' over a year' : '') + '.';
    $('billMsg').textContent = list.length > 200 ? 'Showing the first 200. The spreadsheet has them all.' : '';
    const t = $('billTable'), head = t.createTHead().insertRow(), body = t.createTBody();
    ['Paid to', 'Last charge', 'Amount', 'A year'].forEach((h) => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = h; head.appendChild(th); });
    list.slice(0, 200).forEach((b) => {
      const tr = body.insertRow(), who = tr.insertCell();
      tr.className = b.stopped ? 'off' : '';
      who.append(b.name);
      [[b.every, b.category].filter(Boolean).join(' · '), ...b.flags.map((f) => f.text)].forEach((text, i) => { const small = document.createElement('small'); small.className = 'tax-note' + (i ? ' bill-flag' : ''); small.textContent = text; who.append(small); });
      tr.insertCell().textContent = b.lastDate;
      tr.insertCell().textContent = (b.about ? 'about ' : '') + Y.money(b.cents);
      tr.insertCell().textContent = b.stopped ? 'Stopped' : Y.money(b.yearly);
    });
  }
  $('billPrint').addEventListener('click', () => { if (bills.bills.length) printPage(Bills.report(bills, $('billClient').value.trim(), today()), 'Repeating bills'); });
  $('billSave').addEventListener('click', () => { if (bills.bills.length) saveCsv('_repeating_bills.csv', Bills.sheet(bills)); });

  // Payments nobody can identify, for the client to explain.
  const least = () => Math.max(0, parseFloat($('askLeast').value) || 0);
  function renderQuestions(message) {
    const all = isBankResult(lastResult) ? Q.list(rowsNow(lastResult)) : [], done = isBankResult(lastResult) ? lastResult.items.filter((x) => x.answer).length : 0;
    $('askBox').classList.toggle('hidden', !all.length && !done);
    if (!all.length && !done) return;
    const eg = all.find((x) => x.amount < 0) || all[0], pro = usage().isPro, picked = all.filter((x) => Math.abs(x.amount) >= least());
    $('askHeadline').textContent = all.length ? plural(all.length, 'payment isn’t', 'payments aren’t') + ' clear from the bank’s description.' : 'Every payment is explained.';
    $('askHeadline').classList.toggle('good', !all.length);
    $('askSample').textContent = eg ? 'For example, “' + eg.source + '” for ' + C.formatMoney(Math.abs(eg.amount)) + '.' : '';
    $('askPro').classList.toggle('hidden', !pro);
    $('askSave').disabled = !picked.length;
    $('askSave').textContent = 'Download ' + plural(picked.length, 'question', 'questions') + ' for your client';
    $('askMsg').replaceChildren(...(pro ? [message || ''] : [proLink(), ' to send your client a list to fill in, and load the answers back.']));
  }
  $('askLeast').addEventListener('input', () => renderQuestions());
  $('askSave').addEventListener('click', () => {
    if (!isBankResult(lastResult) || !usage().isPro) return;
    saveCsv('_questions.csv', Q.sheet(Q.list(rowsNow(lastResult), least())));
    renderQuestions('Send this file to your client. They type in the last column, “What was this for?”, and send it back. Then add the same statement here and load the answers.');
  });
  // Reads a second file while a cleaned one is on screen, then puts the cleaned one back.
  async function readBeside(f) {
    const keep = lastResult, file = current;
    const read = await readOne(f);
    if (current !== file) return null; // another statement was added meanwhile
    if (lastResult !== keep) { run(); if (keep && keep.edited) { lastResult = keep; recheck(); renderCheck(); renderTable(); redecorate(); } }
    if (window.ImportoroGold && window.ImportoroGold.active()) window.ImportoroGold.cancel();
    return read;
  }
  $('askLoad').addEventListener('click', () => $('askFile').click());
  $('askFile').addEventListener('change', async () => {
    const f = $('askFile').files[0]; $('askFile').value = '';
    if (!f || !lastResult || collector || !usage().isPro) return;
    const read = await readBeside(f);
    if (!read) return;
    const got = read.error ? read : Q.read(C.parseCSV(read.text).rows);
    if (got.error) { renderQuestions(got.error); return; }
    const refs = new Set(Q.refs(rowsNow(lastResult))), found = Object.keys(got.answers).filter((k) => refs.has(k)), lost = Object.keys(got.answers).length - found.length;
    found.forEach((k) => { current.answers[k] = got.answers[k]; });
    redecorate();
    renderQuestions(found.length || lost
      ? (found.length ? 'Added ' + plural(found.length, 'answer', 'answers') + ' to the descriptions, with a suggested category.' : 'None of these answers match this statement. Add the statement the questions came from first.')
        + (found.length && lost ? ' ' + plural(lost, 'answer is', 'answers are') + ' for a different statement.' : '') + (got.blank ? ' ' + plural(got.blank, 'question is', 'questions are') + ' still blank.' : '')
      : 'Your client hasn’t filled in any answers yet. They go in the last column, “What was this for?”.');
  });

  // Receipts matched to payments.
  const MAX_RECEIPTS = 100;
  let reading = false;
  function receiptState() {
    const rows = rowsNow(lastResult), ids = Q.refs(rows), order = $('dateFormat').value;
    const payments = rows.map((x, i) => Object.assign({ ref: ids[i], day: Y.dayOf(x.date, order), cents: Math.round((x.amount || 0) * 100), text: x.source }, x));
    const at = new Map(ids.map((id, i) => [id, i])), list = current.receipts;
    // What the person chose is kept by payment, so it survives cleaning the file again.
    const chosen = list.map((x) => (x.choice === undefined ? undefined : x.choice === null || !at.has(x.choice) ? null : at.get(x.choice)));
    const matched = R.match(list, payments, chosen), used = new Set(matched);
    return { payments, matched, missing: payments.filter((p, i) => R.needs(p) && !used.has(i)) };
  }
  function renderReceipts(message) {
    const st = isBankResult(lastResult) ? receiptState() : null, show = !!st && (st.missing.length > 0 || current.receipts.length > 0);
    $('recBox').classList.toggle('hidden', !show);
    if (!show) return;
    const pro = usage().isPro, list = pro ? current.receipts : [], ok = st.matched.filter((m) => m !== null).length;
    $('recHeadline').textContent = list.length
      ? ok + ' of ' + plural(list.length, 'receipt', 'receipts') + ' matched. ' + plural(st.missing.length, 'payment has', 'payments have') + ' no receipt.'
      : plural(st.missing.length, 'payment', 'payments') + ' may need a receipt.';
    $('recPro').classList.toggle('hidden', !pro); $('recSaves').classList.toggle('hidden', !list.length);
    $('recMsg').replaceChildren(...(pro ? [message || ''] : [proLink(), ' to drop in receipt photos and see which payment each one belongs to.']));
    const t = $('recTable'); t.replaceChildren();
    if (!list.length) return;
    const head = t.createTHead().insertRow(), body = t.createTBody();
    ['Receipt', 'Total', 'Payment'].forEach((h) => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = h; head.appendChild(th); });
    const say = (p) => p.date + ' · ' + String(p.name).slice(0, 40) + ' · ' + C.formatMoney(-p.cents / 100);
    const free = st.payments.filter((p, i) => p.cents < 0 && !p.own && !st.matched.includes(i));
    list.forEach((x, k) => {
      const tr = body.insertRow(), m = st.matched[k], total = x.read.total;
      tr.insertCell().textContent = x.name; tr.insertCell().textContent = total ? C.formatMoney(total / 100) : 'Not found';
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', 'Payment for ' + x.name);
      sel.add(new Option('No payment found', ''));
      if (m !== null) sel.add(new Option(say(st.payments[m]), st.payments[m].ref, true, true));
      free.slice().sort((a, b) => Math.abs(a.cents + total) - Math.abs(b.cents + total)).slice(0, 50).forEach((p) => sel.add(new Option(say(p), p.ref)));
      sel.addEventListener('change', () => { x.choice = sel.value || null; renderReceipts(); });
      tr.className = m === null ? 'off' : '';
      tr.insertCell().appendChild(sel);
    });
  }
  $('recAdd').addEventListener('click', () => { if (!reading) $('recFile').click(); });
  $('recFile').addEventListener('change', async () => {
    const files = [...$('recFile').files], file = current; $('recFile').value = '';
    if (!files.length || !isBankResult(lastResult) || reading || !usage().isPro) return;
    const room = MAX_RECEIPTS - file.receipts.length, bad = []; let twice = 0;
    reading = true; $('recAdd').disabled = true;
    try {
      for (const [i, f] of files.slice(0, Math.max(0, room)).entries()) {
        const status = 'Reading receipt ' + (i + 1) + ' of ' + Math.min(files.length, room) + '…';
        $('recMsg').textContent = status + (i ? '' : ' The first photo downloads the receipt reader (about 15 MB).');
        try {
          const bytes = new Uint8Array(await f.arrayBuffer()), kind = window.ImportoroDocs.kind(bytes, f.name);
          if (kind !== 'image' && kind !== 'pdf') throw new Error('not a receipt');
          if (file.receipts.some((x) => x.bytes.length === bytes.length && x.bytes.every((b, j) => b === bytes[j]))) { twice++; continue; }
          const text = await window.ImportoroDocs.readText(bytes.slice(), kind, (p) => { if (current === file) $('recMsg').textContent = status + ' ' + Math.round(p * 100) + '%'; },
            (t) => { const x = R.read(t, $('dateFormat').value); return (x.proved || (x.sure && !t.includes('\f'))) && x.days.length > 0; });
          file.receipts.push({ name: f.name, bytes, text, read: R.read(text, $('dateFormat').value) });
        } catch (e) { bad.push(f.name); }
        if (current !== file) return; // a different statement was added
        if (lastResult) { renderReceipts(); renderTodo(); }
      }
    } finally { reading = false; $('recAdd').disabled = false; }
    if (!lastResult) return;
    renderReceipts((bad.length ? 'Couldn’t read ' + bad.join(', ') + '. Use a JPEG or PNG photo, or a PDF. ' : '') + (files.length > room ? 'Only ' + MAX_RECEIPTS + ' receipts fit at a time, so ' + (files.length - Math.max(0, room)) + ' were left out. ' : '')
      + (twice ? plural(twice, 'receipt was', 'receipts were') + ' already here, so we didn’t add ' + (twice === 1 ? 'it' : 'them') + ' again. ' : '')
      + (file.receipts.length ? 'Check each match before you rely on it. You can pick a different payment.' : ''));
  });
  const missingRows = (st) => [['Date', 'Description', 'Amount', 'Category']].concat(st.missing.map((p) => [p.date, p.name, (-p.cents / 100).toFixed(2), p.category]));
  $('recMissing').addEventListener('click', () => { if (isBankResult(lastResult) && usage().isPro) saveCsv('_no_receipt.csv', missingRows(receiptState())); });
  $('recZip').addEventListener('click', () => {
    if (!isBankResult(lastResult) || !usage().isPro) return;
    const st = receiptState(), csv = (rows) => C.serializeCSV(rows.map((r) => r.map((c) => C.defuse(String(c)))), '\r\n');
    const files = current.receipts.map((x, k) => ({ name: st.matched[k] === null ? 'No payment found/' + x.name.replace(/[\\/]/g, ' ') : R.fileName(st.payments[st.matched[k]], x.name), text: x.bytes }));
    files.push({ name: 'Payments without a receipt.csv', text: csv(missingRows(st)) });
    saveFile(clientPrefix() + current.name.replace(/\.[a-z0-9]{2,5}$/i, '') + '_receipts.zip', window.ImportoroZip.makeZip(files), 'application/zip');
  });

  // ---- Already in QuickBooks ------------------------------------------------
  // The statement is compared with the account's own list, and payments already there are left out of every download.
  let inBooks = { found: [], out: new Set() };
  const booksApp = () => (/^xero/.test($('qbLayout').value) ? 'Xero' : 'QuickBooks');
  function renderInBooks(message) {
    const show = isBankResult(lastResult) && lastResult.rows.length > 0, pro = usage().isPro;
    inBooks = { found: [], out: new Set() };
    $('bookBox').classList.toggle('hidden', !show);
    if (show && pro && current.books) {
      const order = $('dateFormat').value, rows = rowsNow(lastResult), ids = Q.refs(rows), from = lastResult.accounts && lastResult.accounts.from;
      inBooks.found = In.match(rows.map((x, i) => ({ i, day: Y.dayOf(x.date, order), cents: Math.round((x.amount || 0) * 100), text: x.source, account: from ? from[i] + 1 : 0 })), current.books.entries)
        .map((m) => { const id = ids[m.i]; return Object.assign(m, { id, row: rows[m.i], asked: !m.sure && current.keep[id] === undefined, out: current.keep[id] === undefined ? m.sure : !current.keep[id] }); });
      inBooks.found.forEach((m) => { if (m.out) inBooks.out.add(m.i); });
    }
    const left = inBooks.out.size, all = show ? lastResult.rows.length : 0;
    els.download.textContent = left ? 'Download the ' + plural(all - left, 'new row', 'new rows') + ' as CSV' : 'Download cleaned CSV';
    if (!show) return;
    document.querySelectorAll('.book-app').forEach((x) => { x.textContent = booksApp(); });
    const asked = inBooks.found.filter((m) => m.asked).length, on = pro && current.books;
    $('bookHeadline').textContent = !on ? '' : left ? plural(left, 'payment is', 'payments are') + ' already in ' + booksApp() + ', so ' + (left === 1 ? 'it’s' : 'they’re') + ' left out of your download.' : 'Nothing is left out of your download.';
    $('bookHeadline').classList.toggle('good', !asked);
    $('bookHow').classList.toggle('hidden', !!on);
    $('bookPro').classList.toggle('hidden', !pro);
    $('bookLoad').replaceChildren(on ? 'Use a different list' : 'Add the list from ' + booksApp());
    const t = $('bookTable'); t.replaceChildren();
    if (!pro) { $('bookMsg').replaceChildren(proLink(), ' to leave out payments you’ve already entered, so nothing is added twice.'); return; }
    const notes = [message];
    if (on) {
      const b = current.books, days = rowsNow(lastResult).map((x) => Y.dayOf(x.date, $('dateFormat').value)).filter((d) => d !== null), last = days.reduce((a, d) => Math.max(a, d), -Infinity), first = days.reduce((a, d) => Math.min(a, d), Infinity);
      if (asked) notes.push(plural(asked, 'payment has', 'payments have') + ' the same amount as one in ' + booksApp() + ', but the name or date doesn’t match. ' + (asked === 1 ? 'It stays' : 'They stay') + ' in your download unless you leave ' + (asked === 1 ? 'it' : 'them') + ' out.');
      if (b.to < last - 5 || b.from > first + 5) notes.push('The list from ' + booksApp() + ' covers ' + Y.dayName(b.from) + ' to ' + Y.dayName(b.to) + '. If more has been entered outside those dates, export a longer list.');
    }
    $('bookMsg').replaceChildren(notes.filter(Boolean).join(' '));
    if (!inBooks.found.length) return;
    const head = t.createTHead().insertRow(), body = t.createTBody();
    ['On the statement', 'In ' + booksApp(), 'Amount', ''].forEach((h) => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = h; head.appendChild(th); });
    const two = (tr, name, date) => { const small = document.createElement('small'); small.className = 'tax-note'; small.textContent = date; tr.insertCell().append(String(name).slice(0, 60), small); };
    // Anything to decide comes first.
    inBooks.found.slice().sort((a, b) => b.asked - a.asked).slice(0, 200).forEach((m) => {
      const tr = body.insertRow(), cell = document.createElement('span');
      tr.className = m.out ? 'off' : '';
      two(tr, m.row.source, m.row.date); two(tr, m.entry.text, m.entry.date);
      // A phone has no room for the second column, so it goes under the first.
      const under = document.createElement('small'); under.className = 'tax-note book-match';
      under.textContent = 'In ' + booksApp() + ': ' + m.entry.text.slice(0, 60) + ', ' + m.entry.date; tr.cells[0].append(under);
      tr.insertCell().textContent = C.formatMoney(m.row.amount);
      [['Leave out', false], ['Keep', true]].filter(([, keep]) => m.asked || keep === m.out).forEach(([label, keep]) => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'link-btn'; b.textContent = label; b.setAttribute('aria-label', label + ': ' + m.row.source);
        b.addEventListener('click', () => {
          current.keep[m.id] = keep; renderInBooks();
          const again = [...$('bookTable').querySelectorAll('button')].find((x) => x.getAttribute('aria-label').endsWith(': ' + m.row.source));
          if (again) again.focus();
        });
        cell.append(b, ' ');
      });
      tr.insertCell().append(cell);
    });
    if (inBooks.found.length > 200) $('bookMsg').append(' Showing 200 of ' + inBooks.found.length.toLocaleString() + '.');
  }
  $('bookLoad').addEventListener('click', () => $('bookFile').click());
  $('bookFile').addEventListener('change', async () => {
    const f = $('bookFile').files[0]; $('bookFile').value = '';
    if (!f || !isBankResult(lastResult) || collector || !usage().isPro) return;
    const read = await readBeside(f);
    if (!read) return;
    const got = read.error ? read : In.read(C.parseCSV(read.text).rows, $('dateFormat').value);
    if (!got.error) { current.books = got; current.keep = {}; }
    renderInBooks(got.error || ''); renderTodo();
  });
  // The rows of one download that aren't in QuickBooks yet. The combined file knows its rows; one statement of it is matched by what the row says.
  function newRows(r) {
    if (!inBooks.out.size) return null;
    if (r === lastResult) return (i) => !inBooks.out.has(i);
    const sign = $('optSwap').checked ? -1 : 1, id = (x, i) => T.key(x.rows[i][0], Math.round(x.items[i].amount * 100) * sign, x.sources[i]), out = new Map(), stay = new Set();
    lastResult.rows.forEach((_, i) => { const k = id(lastResult, i); if (inBooks.out.has(i)) out.set(k, (out.get(k) || 0) + 1); else stay.add(k); });
    // The same payment on two cards, only one of them entered: this file can't tell which, so it keeps the row.
    return (i) => { const k = id(r, i), n = out.get(k) || 0; if (!n || (stay.has(k) && lastResult.accounts)) return true; if (stay.has(k)) out.set(k, n - 1); return false; };
  }
  function csvOf(r) {
    const keep = newRows(r);
    if (!keep) return r.edited ? C.serializeCSV([r.headers].concat(r.rows), r.stats.lineEnding) : r.csv;
    return C.serializeCSV([r.headers].concat(r.rows.filter((_, i) => keep(i))), r.stats.lineEnding);
  }
  // With nothing new to add, a file with only headings would look like a mistake.
  function nothingNew() {
    if (!lastResult || !lastResult.rows.length || inBooks.out.size < lastResult.rows.length) return false;
    flash('Everything here is already in ' + booksApp() + ', so there’s nothing to download');
    return true;
  }

  // ---- To-do list -----------------------------------------------------------
  // One line for each bookkeeping tool: what needs attention, what's done, and the reports. A line opens its tool.
  const TOOLS = { yearBox: yearLine, askBox: askLine, moveBox: moveLine, bookBox: bookLine, feeBox: feeLine, recBox: receiptLine, sumBox: () => ['extra', 'Money in and out, month by month'], taxBox: () => ['extra', 'What each contractor was paid'], billBox: billLine };
  const todo = { file: null, items: Object.keys(TOOLS).map((id, order) => {
    const li = document.createElement('li'), button = document.createElement('button'), text = document.createElement('span'), title = document.createElement('b'), tool = document.createElement('small'), panel = document.createElement('div');
    button.type = 'button'; button.setAttribute('aria-controls', id + 'Panel'); panel.id = id + 'Panel';
    text.append(title, tool); button.append(text); panel.append($(id)); li.append(button, panel);
    const item = { id, order, li, button, title, tool, panel, open: false };
    button.addEventListener('click', (e) => { e.stopPropagation(); item.open = !item.open; renderTodo(); button.focus(); });
    li.dataset.order = order; $('todoExtra').append(li);
    return item;
  }) };
  function yearLine() {
    const now = +$('yearAccount').value || 0, bad = [];
    year.accounts.forEach((a, i) => { const r = i === now ? year.report : Y.check(a.parts, year.order); if (r.problems.length) bad.push({ label: a.label, problems: r.problems }); });
    if (!bad.length) return ['done', year.accounts.length > 1 ? 'Every account passed the year check' : Y.headline(year.report)];
    const all = bad.flatMap((a) => a.problems), gone = new Set();
    all.filter((p) => p.kind === 'missing').forEach((p) => { for (let m = p.from; m <= p.to; m++) gone.add(m); }); // the same month missing in two accounts is one month
    const title = gone.size === 1 ? Y.monthName([...gone][0]) + ' is missing' : gone.size ? gone.size + ' months are missing' : all.every((p) => p.kind === 'break') ? 'Balances don’t meet between statements' : plural(all.length, 'thing', 'things') + ' to check in your statements';
    return ['now', title, bad.map((a) => a.label).filter(Boolean).join(', ')];
  }
  function askLine() {
    const n = Q.list(rowsNow(lastResult)).length;
    return n ? ['now', plural(n, 'payment needs', 'payments need') + ' an answer from your client'] : ['done', 'Every payment is explained'];
  }
  function moveLine() {
    if (!usage().isPro) { const n = current.moves.pairs.length; return ['now', plural(n, 'transfer is', 'transfers are') + ' counted as income and spending']; }
    const n = transfersKept().length;
    return ['done', n ? plural(n, 'transfer', 'transfers') + ' left out of income and spending' : 'No transfers marked'];
  }
  function bookLine() {
    if (!usage().isPro || !current.books) return ['extra', 'Skip what’s already in ' + booksApp()];
    const asked = inBooks.found.filter((m) => m.asked).length, n = inBooks.out.size;
    if (asked) return ['now', plural(asked, 'payment', 'payments') + ' might already be in ' + booksApp()];
    return ['done', n ? plural(n, 'payment', 'payments') + ' already in ' + booksApp() + ' left out' : 'Nothing here is in ' + booksApp() + ' yet'];
  }
  function feeLine() {
    return usage().isPro && $('optFees').checked ? ['done', 'Sales and fees are on separate lines'] : ['extra', 'List ' + C.formatMoney(lastResult.stats.fees.total) + ' in fees separately from sales'];
  }
  // Free for everyone, so it isn't tucked away with the Pro reports.
  function billLine() {
    const n = Bills.checks(bills);
    return ['done', plural(bills.bills.length, 'repeating bill', 'repeating bills') + ' found', n ? n + ' worth checking' : ''];
  }
  function receiptLine() {
    const n = receiptState().missing.length;
    if (!usage().isPro || !current.receipts.length) return ['extra', 'Match receipts to ' + plural(n, 'payment', 'payments')];
    return n ? ['now', plural(n, 'payment has', 'payments have') + ' no receipt'] : ['done', 'Every payment that needs a receipt has one'];
  }
  function renderTodo() {
    if (todo.file !== current) { todo.file = current; todo.items.forEach((x) => { x.open = false; }); $('todoMore').open = false; }
    const lists = { now: $('todoNow'), done: $('todoDone'), extra: $('todoExtra') }, count = { now: 0, done: 0, extra: 0 };
    todo.items.forEach((x) => {
      const show = !!lastResult && !$(x.id).classList.contains('hidden');
      x.li.classList.toggle('hidden', !show);
      if (!show) x.open = false;
      const [state, title, detail] = show ? TOOLS[x.id]() : ['extra', ''];
      if (show) count[state]++;
      x.title.textContent = title;
      x.tool.textContent = $(x.id).querySelector('strong').textContent + (detail ? ' · ' + detail : '') + (usage().isPro || !$(x.id).querySelector('.pro-tag') ? '' : ' · Pro') + (x.id === 'billBox' && !usage().isPro ? ' · Free' : '');
      x.button.className = 'todo-item ' + state;
      x.button.setAttribute('aria-expanded', x.open);
      x.panel.classList.toggle('hidden', !x.open);
      // A tool someone is using stays where it is until they close it.
      if (x.open || x.li.parentNode === lists[state]) return;
      lists[state].insertBefore(x.li, [...lists[state].children].find((y) => +y.dataset.order > x.order) || null);
    });
    const extras = todo.items.filter((x) => x.li.parentNode === lists.extra && !x.li.classList.contains('hidden')).length;
    $('todoBox').classList.toggle('hidden', !(count.now + count.done + count.extra));
    $('todoTitle').textContent = count.now ? 'To do (' + count.now + ')' : els.notices.querySelector('.warn') ? 'Nothing else needs your attention' : 'Nothing needs your attention';
    $('todoMore').classList.toggle('hidden', !extras);
    $('todoMoreCount').textContent = extras;
  }
  // Changes made inside a tool can finish its line.
  ['change', 'click'].forEach((type) => $('todoBox').addEventListener(type, () => renderTodo()));

  // ---- Price changes --------------------------------------------------------
  // This month's supplier list next to an earlier one. The summary is free; the list and downloads are Pro.
  const P = window.ImportoroPrices;
  let older = null; // { name, text } of the earlier list
  function comparePrices() {
    const before = C.cleanCsv(older.text, Object.assign(options(), { preset: 'shopify', extras: false }));
    return P.compare(before, lastResult);
  }
  function renderPrices() {
    const heads = lastResult ? lastResult.headers : [];
    const show = !!lastResult && preset() === 'shopify' && lastResult.rows.length > 0 && heads.some((h) => /price|cost/i.test(h));
    $('priceBox').classList.toggle('hidden', !show);
    if (!show) return;
    $('priceChoose').textContent = older ? 'Choose a different list' : 'Choose the earlier list';
    ['priceHeadline', 'priceMsg'].forEach((id) => $(id).replaceChildren());
    $('priceTable').replaceChildren(); $('pricePro').classList.add('hidden');
    if (!older) return;
    const r = comparePrices(), pro = usage().isPro;
    if (r.error) { $('priceMsg').textContent = r.error; return; }
    const any = r.changed.length + r.added.length + r.gone.length;
    $('priceHeadline').textContent = P.headline(r);
    const notes = ['Compared with ' + older.name + '.'];
    if (r.big) notes.push(r.big + (r.big === 1 ? ' price' : ' prices') + ' changed by half or more, so check ' + (r.big === 1 ? 'it isn’t a typo.' : 'they aren’t typos.'));
    if (r.repeated.length) notes.push(r.repeated.length + (r.repeated.length === 1 ? ' product is' : ' products are') + ' listed more than once, so we couldn’t compare ' + (r.repeated.length === 1 ? 'it.' : 'them.'));
    $('priceMsg').append(notes.join(' '));
    if (!any) return;
    if (!pro) {
      const a = document.createElement('a');
      a.href = CHECKOUT_URL; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Get Pro for $10/month';
      $('priceMsg').append(' ', a, ' to see each one and download a file with only what changed.');
      return;
    }
    const lines = r.changed.map((c) => [c.title || c.code, C.formatMoney(c.was), C.formatMoney(c.is), c.percent === null ? '' : (c.percent > 0 ? '+' : '') + c.percent + '%', c.big ? 'big' : c.up ? 'up' : 'down', c.field === r.fields[0] ? '' : c.field])
      .concat(r.added.map((x) => [x.title || x.code, '', x.prices[r.fields[0]] === undefined ? '' : C.formatMoney(x.prices[r.fields[0]]), 'New', 'new', '']))
      .concat(r.gone.map((x) => [x.title || x.code, x.prices[r.fields[0]] === undefined ? '' : C.formatMoney(x.prices[r.fields[0]]), '', 'Gone', 'gone', '']));
    const t = $('priceTable'), head = t.createTHead().insertRow(), body = t.createTBody();
    ['Product', 'Before', 'Now', 'Change'].forEach((h) => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = h; head.appendChild(th); });
    lines.slice(0, 50).forEach(([name, was, is, change, kind, field]) => {
      const tr = body.insertRow(); tr.className = 'price-' + kind;
      tr.insertCell().textContent = name + (field ? ' (' + field + ')' : '');
      [was, is, change].forEach((v) => { tr.insertCell().textContent = v; });
    });
    if (lines.length > 50) $('priceMsg').append(' Showing 50 of ' + lines.length.toLocaleString() + '; the change list has them all.');
    $('pricePro').classList.remove('hidden');
    $('priceUpdate').classList.toggle('hidden', !(r.changed.length + r.added.length));
  }
  $('priceChoose').addEventListener('click', () => $('priceFile').click());
  $('priceFile').addEventListener('change', async () => {
    const f = $('priceFile').files[0]; $('priceFile').value = '';
    if (!f || !lastResult || collector) return;
    const keep = lastResult, file = current;
    const read = await readOne(f);
    if (current !== file) return; // another file was added while this one was being read
    // Reading a PDF or photo shows a progress message in place of the result, so put the result back.
    if (lastResult !== keep) { run(); if (keep.edited) { lastResult = keep; recheck(); renderCheck(); renderTable(); } }
    if (window.ImportoroGold && window.ImportoroGold.active()) window.ImportoroGold.cancel();
    if (!read.error) older = { name: f.name, text: read.text };
    renderPrices();
    if (read.error) $('priceMsg').textContent = read.error;
    $('priceBox').scrollIntoView({ block: 'nearest' });
  });
  function savePrices(suffix, rows) {
    const name = current.name.replace(/\.[a-z0-9]{2,5}$/i, '') + suffix;
    const url = URL.createObjectURL(new Blob([C.serializeCSV(rows, '\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash('Downloaded ' + name);
  }
  // Compared again on download, so prices fixed in the preview are included.
  $('priceUpdate').addEventListener('click', () => { if (older && usage().isPro) savePrices('_changes_only.csv', [lastResult.headers].concat(P.rowsToUpdate(lastResult, comparePrices()))); });
  $('priceReport').addEventListener('click', () => { if (older && usage().isPro) savePrices('_price_changes.csv', P.report(comparePrices())); });

  // ---- One cleaned file per statement, in a zip ---------------------------
  // Alongside the combined file: each statement cleaned on its own, with the same choices.
  function downloadZip() {
    if (!lastResult || !current || !current.parts || nothingNew()) return;
    const u = usage();
    const fileKey = current.name + '|' + current.text.length;
    const again = store('cs_last') === fileKey;
    if (!u.isPro && u.remaining === 0 && !again) { renderPaywall(); return; }
    const opt = Object.assign(options(), { repairAmounts: current.ocr });
    const files = [];
    for (const p of current.parts) {
      let r; try { r = C.cleanCsv(p.text, Object.assign({}, opt, { card: isCard(p) })); } catch (e) { continue; }
      oldestFirst(r);
      decorate(r);
      if (r.rows.length) files.push({ name: p.name.replace(/\.[a-z0-9]{2,5}$/i, '') + '_cleaned.csv', text: csvOf(r) });
    }
    const combined = csvOf(lastResult);
    files.push({ name: 'all-' + current.parts.length + '-combined_cleaned.csv', text: combined });
    const name = clientPrefix() + 'importoro-' + current.parts.length + '-files.zip';
    const url = URL.createObjectURL(new Blob([window.ImportoroZip.makeZip(files)], { type: 'application/zip' }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (!u.isPro && !again) { store('cs_count', String(u.count + 1)); store('cs_last', fileKey); }
    renderPlan();
    remember(lastResult.rows.length);
    flash('Downloaded ' + name + ': ' + (files.length - 1) + ' cleaned files and the combined one');
  }
  $('zipBtn').addEventListener('click', downloadZip);

  // ---- Wire up ----------------------------------------------------------
  document.querySelectorAll('.js-checkout').forEach((a) => {
    a.href = CHECKOUT_URL;
    a.target = '_blank';
    a.rel = 'noopener';
  });
  // Remember the last mode, so a bookkeeper or a seller comes back to the one they use.
  document.querySelectorAll('input[name=preset]').forEach((r) => r.addEventListener('change', () => { plainStore('io_mode', preset()); renderPreset(); run(); }));
  $('qbLayout').addEventListener('change', renderPreset);
  ['optTrim', 'optDedupe', 'optEmpty', 'optQbOnly', 'optCategories', 'optExtras', 'optSwap', 'taxRate', 'dateFormat', 'qbLayout'].forEach((id) => $(id).addEventListener('change', run));

  els.drop.addEventListener('click', () => els.input.click());
  els.drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); els.input.click(); } });
  els.drop.addEventListener('dragover', (e) => { e.preventDefault(); els.drop.classList.add('dragover'); });
  els.drop.addEventListener('dragleave', () => els.drop.classList.remove('dragover'));
  els.drop.addEventListener('drop', (e) => { e.preventDefault(); els.drop.classList.remove('dragover'); loadFiles(e.dataTransfer.files); });
  // Drop a file anywhere on the page, not just on the box (and never let the browser open it instead).
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  document.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); els.drop.classList.add('dragover'); } });
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) els.drop.classList.remove('dragover'); });
  document.addEventListener('drop', (e) => {
    if (!hasFiles(e) || els.drop.contains(e.target)) return;
    e.preventDefault(); els.drop.classList.remove('dragover');
    if (e.dataTransfer.files[0]) { loadFiles(e.dataTransfer.files); $('tool').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });
  els.input.addEventListener('change', () => { loadFiles(els.input.files); els.input.value = ''; });
  // "Open with Importoro" on a file, when it's installed as an app.
  if ('launchQueue' in window) window.launchQueue.setConsumer(async (launch) => {
    if (!launch.files || !launch.files.length) return;
    try { await loadFiles(await Promise.all(launch.files.map((f) => f.getFile()))); } catch (e) { showError('Your browser could not read that file. Try saving it again as CSV.'); }
    $('tool').scrollIntoView({ block: 'start' });
  });
  els.download.addEventListener('click', download);

  function trySample(p) {
    const radio = $('p-' + p);
    radio.checked = true;
    renderPreset();
    setFile(SAMPLES[p].name, SAMPLES[p].text, SAMPLES[p].text.length);
  }
  els.sample.addEventListener('click', () => trySample(preset()));
  const pasteToggle = $('pasteToggle'), pasteBox = $('pasteBox'), pasteInput = $('pasteInput');
  pasteToggle.addEventListener('click', () => {
    const open = pasteBox.classList.toggle('hidden') === false;
    pasteToggle.setAttribute('aria-expanded', String(open));
    if (open) pasteInput.focus();
  });
  // Paste works for files too: a copied photo, screenshot, PDF or spreadsheet file.
  const nameFor = (blob) => {
    const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/heic': 'heic', 'image/webp': 'webp', 'application/pdf': 'pdf', 'text/csv': 'csv',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx' }[blob.type];
    return 'pasted-file' + (ext ? '.' + ext : '');
  };
  const looksLikeTable = (s) => /\n/.test(s.trim()) && /[,;\t|]/.test(s);
  function pasteText(text) {
    pasteBox.classList.remove('hidden'); pasteToggle.setAttribute('aria-expanded', 'true');
    pasteInput.value = text;
    $('pasteBtn').click();
  }
  document.addEventListener('paste', (e) => {
    const cd = e.clipboardData; if (!cd) return;
    const file = cd.files && cd.files[0];
    if (file) {
      e.preventDefault();
      loadFile(file.name && file.name !== 'image.png' ? file : new File([file], nameFor(file), { type: file.type }));
      $('tool').scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const el = document.activeElement;
    const typing = el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
    const text = cd.getData('text/plain');
    if (!typing && text && looksLikeTable(text)) { e.preventDefault(); pasteText(text); $('tool').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });
  const clipBtn = $('clipBtn');
  if (clipBtn) {
    if (!navigator.clipboard || !(navigator.clipboard.read || navigator.clipboard.readText)) clipBtn.classList.add('hidden');
    clipBtn.addEventListener('click', async () => {
      try {
        if (navigator.clipboard.read) {
          const items = await navigator.clipboard.read();
          for (const item of items) {
            const type = item.types.find((ty) => ty !== 'text/plain' && ty !== 'text/html');
            if (type) { const blob = await item.getType(type); loadFile(new File([blob], nameFor(blob), { type: blob.type })); return; }
          }
          for (const item of items) {
            if (item.types.includes('text/plain')) { const text = await (await item.getType('text/plain')).text(); if (text.trim()) { pasteText(text); return; } }
          }
        } else {
          const text = await navigator.clipboard.readText();
          if (text.trim()) { pasteText(text); return; }
        }
        showError('Your clipboard is empty. Copy a photo, file or some rows first, then tap Paste again.');
      } catch (err) {
        showError('Your browser didn’t allow reading the clipboard. Tap “paste your data” and paste into the box instead, or choose the file.');
      }
    });
  }
  $('pasteBtn').addEventListener('click', () => {
    const text = pasteInput.value.replace(/\r\n?/g, '\n');
    if (!text.trim()) { pasteInput.focus(); return; }
    setFile('pasted-data.csv', text, text.length);
  });
  document.querySelectorAll('.js-try').forEach((b) => b.addEventListener('click', () => {
    trySample(b.dataset.preset);
    $('tool').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));

  els.unlockToggle.addEventListener('click', () => account.open('login'));
  if ($('footAccount')) $('footAccount').addEventListener('click', (e) => { e.preventDefault(); account.open(); });
  $('welcomeSignupBtn').addEventListener('click', () => setTimeout(() => account.open('signup')));
  if ($('navLogin')) $('navLogin').addEventListener('click', () => account.open());
  // Tabs under the header: light up the part of the page being read, and keep that tab in view on a phone.
  const tabs = $('tabs');
  if (tabs && 'IntersectionObserver' in window) {
    const links = [...tabs.querySelectorAll('a[data-tab]')];
    const seen = new Map();
    const mark = () => {
      let best = null;
      links.forEach((l) => { const r = seen.get(l.dataset.tab); if (r && r.top < innerHeight * 0.45 && r.bottom > 140 && (!best || r.top > best.r.top)) best = { l, r }; });
      links.forEach((l) => { const on = !!best && l === best.l; l.classList.toggle('on', on); if (on) l.setAttribute('aria-current', 'location'); else l.removeAttribute('aria-current'); });
      if (best && tabs.scrollWidth > tabs.clientWidth) { const x = best.l.offsetLeft - (tabs.clientWidth - best.l.offsetWidth) / 2; tabs.scrollTo({ left: Math.max(0, x), behavior: 'smooth' }); }
    };
    const io = new IntersectionObserver((es) => { es.forEach((e) => seen.set(e.target.id, e.isIntersecting ? e.boundingClientRect : null)); mark(); }, { threshold: [0, 0.25, 0.5, 0.75, 1], rootMargin: '-120px 0px 0px 0px' });
    links.forEach((l) => { const t = $(l.dataset.tab); if (t) io.observe(t); });
    addEventListener('scroll', () => { links.forEach((l) => { const t = $(l.dataset.tab); if (t && seen.get(l.dataset.tab)) seen.set(l.dataset.tab, t.getBoundingClientRect()); }); mark(); }, { passive: true });
  }
  els.unlockForm.addEventListener('submit', login);
  // Checkout opens in its own tab. When that tab unlocks Pro, unlock the one with the file in it too.
  window.addEventListener('storage', (e) => {
    if (e.key === 'io_clients') renderClients();
    if (e.key !== 'io_pro_seen') return;
    proSeen = parseInt(e.newValue || '0', 10) || 0;
    renderPlan();
    if (proActive()) $('qboMsg').textContent = '';
  });

  // A tab left open for days checks again when someone comes back to it.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && proSeen && Date.now() - proSeen > 12 * 3600000) refreshPro();
  });

  const params = new URLSearchParams(location.search);

  // Demo video in a dialog; it only downloads when someone opens it.
  const demo = $('demoDialog'), demoVideo = $('demoVideo');
  if (demo && demo.showModal) {
    const openDemo = () => { demo.showModal(); demoVideo.currentTime = 0; const pl = demoVideo.play(); if (pl) pl.catch(() => {}); };
    $('demoBtn').addEventListener('click', openDemo);
    if ($('demoThumb')) $('demoThumb').addEventListener('click', openDemo);
    const close = () => { demoVideo.pause(); if (demo.open) demo.close(); };
    $('demoClose').addEventListener('click', close);
    $('demoTry').addEventListener('click', close);
    demo.addEventListener('close', () => demoVideo.pause());
    demo.addEventListener('click', (e) => { if (e.target === demo) close(); });
  } else if ($('demoBtn')) {
    ['demoBtn', 'demoThumb'].forEach((id) => { if ($(id)) $(id).addEventListener('click', () => { location.href = '/assets/video/importoro-demo.mp4'; }); });
  }
  $('year').textContent = new Date().getFullYear();
  // Landing pages link here set up for one job: ?preset=quickbooks&layout=xero-coded&categories=1#tool
  (function applyLinkSettings() {
    const ps = params.get('preset'), lay = params.get('layout'), cat = params.get('categories');
    const mode = ps || plainStore('io_mode');
    const radio = mode && document.querySelector('input[name=preset][value="' + String(mode).replace(/[^a-z]/g, '') + '"]');
    if (radio) radio.checked = true;
    if (lay && [...$('qbLayout').options].some((o) => o.value === lay)) $('qbLayout').value = lay;
    if (cat === '1') $('optCategories').checked = true;
  }());
  renderPreset();
  renderPlan();
  $('yearClient').value = $('sumClient').value = $('billClient').value = client() ? client().name : '';
  if (params.get('session_id')) claimPurchase(params.get('session_id'));
  else refreshPro();
  account.restore();
  // The other pages link here with ?account to open the sidebar.
  if (params.has('account')) { history.replaceState(null, '', location.pathname); account.open(params.get('account')); }
})();
