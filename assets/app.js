/* CleanSheet page logic. All file handling happens in this browser tab. */
(function () {
  'use strict';

  // ---- Settings ---------------------------------------------------------
  // Stripe Payment Link for Pro ($10/month).
  const CHECKOUT_URL = 'https://buy.stripe.com/28E14odT7dGCbNk5i7fnO01';
  const FREE_MONTHLY_LIMIT = 3;
  // SHA-256 of the Pro access code (the code itself is not stored in the page).
  const PRO_CODE_HASH = '0fbcfd03b601474f217a060d68980d56afd70f6e8f80d7ea53976d9aebdfcd88';
  // -----------------------------------------------------------------------

  const C = window.CleanSheet;
  const $ = (id) => document.getElementById(id);
  const els = {
    badge: $('planBadge'), drop: $('dropZone'), input: $('fileInput'), chip: $('fileChip'),
    result: $('result'), chips: $('chips'), notices: $('notices'), mapping: $('mapping'),
    preview: $('preview'), caption: $('previewCaption'), paywall: $('paywall'), download: $('downloadBtn'),
    help: $('presetHelp'), qbOptions: $('qbOptions'), qbOnlyWrap: $('qbOnlyWrap'),
    unlockWrap: $('unlockWrap'), unlockToggle: $('unlockToggle'), unlockForm: $('unlockForm'),
    unlockInput: $('unlockInput'), unlockMsg: $('unlockMsg'), sample: $('sampleBtn')
  };

  const HELP = {
    shopify: 'Renames supplier columns to Shopify’s product CSV headers (Title, SKU, Price, Inventory quantity…), turns prices like “$1,029.00” into 1029.00 and flags duplicate SKUs.',
    quickbooks: 'Builds the Date, Description, Amount file QuickBooks Online accepts: one date format, money out as negative numbers, summary lines removed.',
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
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } return null; }
  function usage() {
    const month = new Date().toISOString().slice(0, 7);
    let count = parseInt(store('cs_count') || '0', 10) || 0;
    if (store('cs_month') !== month) { count = 0; store('cs_month', month); store('cs_count', '0'); }
    return { count, isPro: store('cs_pro') === 'true', remaining: Math.max(0, FREE_MONTHLY_LIMIT - count) };
  }
  function renderPlan() {
    const u = usage();
    if (u.isPro) {
      els.badge.textContent = 'Pro · Unlimited';
      els.badge.className = 'badge pro';
      document.querySelectorAll('.go-pro').forEach((b) => b.classList.add('hidden'));
      els.unlockWrap.classList.add('hidden');
    } else {
      els.badge.textContent = 'Free: ' + u.remaining + ' file' + (u.remaining === 1 ? '' : 's') + ' left this month';
      els.badge.className = 'badge';
    }
    if (lastResult) renderPaywall();
  }

  async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function tryUnlock(code, silent, fromCheckout) {
    const ok = code && (await sha256(code.trim().toUpperCase())) === PRO_CODE_HASH;
    if (ok) {
      store('cs_pro', 'true');
      renderPlan();
      els.unlockMsg.textContent = '';
      if (fromCheckout) showWelcome(code.trim().toUpperCase());
      else flash('Pro unlocked. Enjoy unlimited files!');
    } else if (!silent) {
      els.unlockMsg.textContent = 'That code didn’t work. Check the code on your Stripe receipt.';
      els.unlockMsg.style.color = '#fca5a5';
    }
    return ok;
  }

  // After checkout: show the access code so the buyer can unlock other browsers and devices.
  function showWelcome(code) {
    const d = $('welcome');
    if (!d) { flash('Pro unlocked. Enjoy unlimited files!'); return; }
    $('welcomeCode').textContent = code;
    if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', '');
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
      dateFormat: $('dateFormat').value, qbLayout: $('qbLayout').value, qbOnly: $('optQbOnly').checked
    };
  }
  function renderPreset() {
    const p = preset();
    els.help.textContent = HELP[p];
    els.qbOptions.classList.toggle('hidden', p !== 'quickbooks');
    els.qbOnlyWrap.classList.toggle('hidden', p !== 'quickbooks');
  }

  // ---- Files ------------------------------------------------------------
  function loadFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const bytes = new Uint8Array(reader.result);
      const X = window.CleanSheetXlsx;
      const D = window.CleanSheetDocs;
      const k = D ? D.kind(bytes, file.name) : null;
      if (k === 'image') {
        showError('Photos can’t be read yet. If you have the original file, export it as PDF, Excel or CSV and drop that here. Most banks and suppliers offer a CSV or Excel download.');
        return;
      }
      if (k === 'otherdoc') {
        showError('This document type can’t be read directly. Save it as a Word (.docx) file or PDF, then drop that file here.');
        return;
      }
      if (k === 'pdf') {
        showLoading('Reading ' + file.name + '…');
        try {
          const pdf = await D.readPdf(bytes);
          if (pdf.scanned) { showError('This PDF is a scanned image, so there’s no text to read. Download the statement or price list as CSV, Excel or a text PDF instead (most banks offer this under “Download” or “Export”).'); return; }
          if (pdf.rows.length < 2) { showError('We couldn’t find a table in this PDF. CleanSheet reads PDFs with rows and columns, like bank statements and price lists.'); return; }
          const notes = ['Read the table from your ' + pdf.pageCount + '-page PDF. Check the preview, because columns in PDFs are occasionally split or joined.'];
          if (pdf.yearAdded) notes.push('Some dates had no year, so we added ' + pdf.yearAdded + ' from the statement.');
          setFile(file.name, C.serializeCSV(pdf.rows), file.size, notes.join(' '));
        } catch (e) {
          showError('We couldn’t open this PDF (' + e.message + '). If it’s password-protected, remove the password and try again.');
        }
        return;
      }
      if (k === 'docx' && X) {
        try {
          const d = await D.readDocx(bytes, X);
          if (!d.rows.length) { showError('We couldn’t find a table in this Word document. CleanSheet reads the rows and columns of a table.'); return; }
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
          const note = 'Read the “' + book.sheetName + '” sheet from your Excel file' + (book.sheetCount > 1 ? ' (the first of ' + book.sheetCount + ' sheets).' : '.');
          setFile(file.name, C.serializeCSV(book.rows), file.size, note);
        } catch (e) {
          showError('We couldn’t open this Excel file (' + e.message + '). In Excel, use File → Save As → CSV UTF-8, then drop that file here.');
        }
        return;
      }
      const { text } = C.decodeBytes(reader.result);
      setFile(file.name, text, file.size);
    };
    reader.onerror = () => showError('Your browser could not read that file. Try saving it again as CSV.');
    reader.readAsArrayBuffer(file);
  }
  function setFile(name, text, size, note) {
    current = { name, text, note };
    els.chip.textContent = name + (size ? ' · ' + (size < 1024 ? size + ' B' : Math.ceil(size / 1024).toLocaleString() + ' KB') : '');
    els.chip.classList.remove('hidden');
    run();
  }

  function showError(msg) {
    els.result.classList.remove('hidden');
    els.chips.innerHTML = '';
    els.mapping.innerHTML = '';
    els.preview.innerHTML = '';
    els.caption.textContent = '';
    els.download.classList.add('hidden');
    els.paywall.classList.add('hidden');
    els.notices.innerHTML = '';
    els.notices.appendChild(notice('error', msg));
    lastResult = null;
  }

  function showLoading(msg) {
    showError(msg);
    els.notices.firstChild.className = 'notice info loading';
  }

  function notice(kind, text) {
    const d = document.createElement('div');
    d.className = 'notice ' + kind;
    d.textContent = text;
    return d;
  }
  function chip(text, neutral) {
    const s = document.createElement('span');
    s.className = 'chip' + (neutral ? ' neutral' : '');
    s.textContent = text;
    return s;
  }

  function run() {
    if (!current) return;
    if (/^PK/.test(current.text) || current.text.slice(0, 5000).includes('\u0000')) {
      showError('This looks like an Excel or other non-CSV file. In Excel or Google Sheets, use File → Save As (or Download) → CSV, then drop that file here.');
      return;
    }
    let r;
    try { r = C.cleanCsv(current.text, options()); } catch (e) { showError('Something went wrong reading this file: ' + e.message); return; }
    lastResult = r;
    const s = r.stats;
    els.result.classList.remove('hidden');
    els.download.classList.remove('hidden');

    els.chips.innerHTML = '';
    els.chips.appendChild(chip(s.outputRows.toLocaleString() + ' rows ready', true));
    if (s.headerChanges.length) els.chips.appendChild(chip(s.headerChanges.length + ' column' + (s.headerChanges.length > 1 ? 's' : '') + ' mapped'));
    if (s.datesFixed) els.chips.appendChild(chip(s.datesFixed + ' date' + (s.datesFixed > 1 ? 's' : '') + ' standardized'));
    if (s.amountsFixed) els.chips.appendChild(chip(s.amountsFixed + ' amount' + (s.amountsFixed > 1 ? 's' : '') + ' fixed'));
    if (s.cellsFixed) els.chips.appendChild(chip(s.cellsFixed + ' cell' + (s.cellsFixed > 1 ? 's' : '') + ' cleaned'));
    if (s.duplicatesRemoved) els.chips.appendChild(chip(s.duplicatesRemoved + ' duplicate' + (s.duplicatesRemoved > 1 ? 's' : '') + ' removed'));
    if (s.blankRemoved) els.chips.appendChild(chip(s.blankRemoved + ' blank row' + (s.blankRemoved > 1 ? 's' : '') + ' removed'));

    els.notices.innerHTML = '';
    s.warnings.forEach((w) => els.notices.appendChild(notice('warn', w)));
    if (current.note) els.notices.appendChild(notice('info', current.note));
    s.notes.forEach((w) => els.notices.appendChild(notice('info', w)));

    els.mapping.innerHTML = '';
    if (s.headerChanges.length) {
      const det = document.createElement('details');
      const sum = document.createElement('summary');
      sum.textContent = 'See renamed columns (' + s.headerChanges.length + ')';
      const list = document.createElement('div'); list.className = 'map-list';
      s.headerChanges.forEach((c) => {
        const row = document.createElement('div');
        const a = document.createElement('code'); a.textContent = c.from;
        const arrow = document.createElement('span'); arrow.textContent = '→';
        const b = document.createElement('code'); b.className = 'ok'; b.textContent = c.to;
        row.append(a, arrow, b); list.appendChild(row);
      });
      det.append(sum, list); els.mapping.appendChild(det);

    }

    const table = document.createElement('table');
    const thead = table.createTHead().insertRow();
    r.headers.forEach((h) => { const th = document.createElement('th'); th.textContent = h; thead.appendChild(th); });
    const tbody = table.createTBody();
    r.rows.slice(0, 8).forEach((row) => {
      const tr = tbody.insertRow();
      row.forEach((v) => { const td = tr.insertCell(); td.textContent = v; td.title = v; });
    });
    els.preview.innerHTML = '';
    els.preview.appendChild(table);
    els.caption.textContent = r.rows.length > 8 ? 'Showing the first 8 of ' + r.rows.length.toLocaleString() + ' rows.' : 'Showing all rows.';
    renderPaywall();
  }

  function renderPaywall() {
    const u = usage();
    const blocked = !u.isPro && u.remaining === 0;
    els.paywall.classList.toggle('hidden', !blocked);
    els.download.classList.toggle('hidden', blocked || !lastResult);
  }

  function download() {
    if (!lastResult || !current) return;
    const u = usage();
    if (!u.isPro && u.remaining === 0) { renderPaywall(); return; }
    const name = current.name.replace(/\.(csv|tsv|txt|xlsx|xlsm|pdf|docx)$/i, '') + '_cleaned.csv';
    const blob = new Blob([lastResult.csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    if (!u.isPro) store('cs_count', String(u.count + 1));
    renderPlan();
    flash('Downloaded ' + name);
  }

  // ---- Wire up ----------------------------------------------------------
  document.querySelectorAll('.js-checkout').forEach((a) => {
    a.href = CHECKOUT_URL;
    a.target = '_blank';
    a.rel = 'noopener';
  });
  document.querySelectorAll('input[name=preset]').forEach((r) => r.addEventListener('change', () => { renderPreset(); run(); }));
  ['optTrim', 'optDedupe', 'optEmpty', 'optQbOnly', 'dateFormat', 'qbLayout'].forEach((id) => $(id).addEventListener('change', run));

  els.drop.addEventListener('click', () => els.input.click());
  els.drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); els.input.click(); } });
  els.drop.addEventListener('dragover', (e) => { e.preventDefault(); els.drop.classList.add('dragover'); });
  els.drop.addEventListener('dragleave', () => els.drop.classList.remove('dragover'));
  els.drop.addEventListener('drop', (e) => { e.preventDefault(); els.drop.classList.remove('dragover'); loadFile(e.dataTransfer.files[0]); });
  els.input.addEventListener('change', () => { loadFile(els.input.files[0]); els.input.value = ''; });
  els.download.addEventListener('click', download);

  function trySample(p) {
    const radio = $('p-' + p);
    radio.checked = true;
    renderPreset();
    setFile(SAMPLES[p].name, SAMPLES[p].text, SAMPLES[p].text.length);
  }
  els.sample.addEventListener('click', () => trySample(preset()));
  document.querySelectorAll('.js-try').forEach((b) => b.addEventListener('click', () => {
    trySample(b.dataset.preset);
    $('tool').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));

  els.unlockToggle.addEventListener('click', () => { els.unlockForm.classList.toggle('hidden'); els.unlockInput.focus(); });
  els.unlockForm.addEventListener('submit', (e) => { e.preventDefault(); tryUnlock(els.unlockInput.value); });

  // Stripe can send buyers back to ?unlock=CODE after checkout.
  const params = new URLSearchParams(location.search);
  if (params.get('unlock')) {
    tryUnlock(params.get('unlock'), false, true).then(() => history.replaceState(null, '', location.pathname));
  }

  const copyBtn = $('welcomeCopy');
  if (copyBtn) copyBtn.addEventListener('click', () => {
    const code = $('welcomeCode').textContent;
    (navigator.clipboard ? navigator.clipboard.writeText(code) : Promise.reject()).then(
      () => { copyBtn.textContent = 'Copied'; setTimeout(() => { copyBtn.textContent = 'Copy code'; }, 2000); },
      () => { const r = document.createRange(); r.selectNodeContents($('welcomeCode')); getSelection().removeAllRanges(); getSelection().addRange(r); });
  });

  $('year').textContent = new Date().getFullYear();
  renderPreset();
  renderPlan();
})();
