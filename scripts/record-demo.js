// Records the walkthrough video from the real site, in landscape (site hero) and vertical (social ads).
//   node scripts/record-demo.js            -> <tmp>/importoro-demo-wide.webm and <tmp>/importoro-demo-tall.webm
// Then encode (see scripts/encode-demo.sh). Re-run whenever the tool's look changes.
// Structure follows demo-video research: problem hook in the first seconds, result before process,
// captions for sound-off viewing, a call to action mid-way and at the end, under 60 seconds.
'use strict';
const { chromium } = require(process.env.PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const root = path.join(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.json': 'application/json' };

const OVERLAY_CSS = `
  #dc-layer{position:fixed;inset:0;z-index:2147483000;pointer-events:none;font-family:Inter,system-ui,sans-serif}
  #dc-spot{position:absolute;left:50%;top:50%;width:0;height:0;border-radius:18px;box-shadow:0 0 0 200vmax rgba(4,6,14,0);transition:all .7s cubic-bezier(.65,0,.35,1)}
  #dc-spot.on{box-shadow:0 0 0 200vmax rgba(4,6,14,.58),0 0 0 2px rgba(245,181,68,.9),0 0 40px 6px rgba(245,181,68,.35)}
  #dc-cursor{position:absolute;left:50%;top:60%;width:28px;height:28px;transition:left .85s cubic-bezier(.65,0,.35,1),top .85s cubic-bezier(.65,0,.35,1),transform .15s}
  #dc-cursor svg{filter:drop-shadow(0 4px 8px rgba(0,0,0,.65))}
  #dc-cursor.press{transform:scale(.82)}
  #dc-cursor.click::after{content:'';position:absolute;left:-18px;top:-18px;width:36px;height:36px;border-radius:50%;border:3px solid #f5b544;animation:dcring .6s ease-out forwards}
  @keyframes dcring{from{transform:scale(.3);opacity:1}to{transform:scale(1.8);opacity:0}}
  #dc-steps{position:absolute;top:11.5%;left:0;right:0;margin:0 auto;width:fit-content;display:flex;gap:.5em;padding:.45em .55em;border-radius:6px;background:rgba(7,10,20,.82);border:1px solid rgba(255,255,255,.12);backdrop-filter:blur(10px);transition:opacity .4s,transform .4s;font-weight:600;color:#9aa3bd}
  #dc-steps.off{opacity:0;transform:translateY(-10px)}
  #dc-steps span{display:flex;align-items:center;gap:.45em;padding:.25em .8em .25em .3em;border-radius:3px;transition:all .4s}
  #dc-steps i{display:grid;place-items:center;width:1.6em;height:1.6em;border-radius:50%;font-style:normal;font-weight:800;background:rgba(255,255,255,.08);color:#c9cfe3;transition:all .4s}
  #dc-steps span.now{color:#fff;background:rgba(245,181,68,.14)}
  #dc-steps span.now i{background:linear-gradient(180deg,#ffe6a0,#f5b544 52%,#c98a24);color:#241703}
  #dc-steps span.done i{background:#34d399;color:#062018}
  #dc-cap{position:absolute;left:0;right:0;margin:0 auto;width:fit-content;bottom:5.5%;background:rgba(7,10,20,.9);color:#fff;font-weight:700;padding:.62em 1.1em;border-radius:16px;border:1px solid rgba(255,255,255,.16);box-shadow:0 18px 60px rgba(0,0,0,.6);backdrop-filter:blur(10px);text-align:center;letter-spacing:-.01em;line-height:1.25;transition:opacity .35s, transform .35s}
  #dc-cap.off{opacity:0;transform:translateY(10px)}
  #dc-cap b{color:#f5b544}
  #dc-card{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:26px;background:radial-gradient(900px 500px at 20% 0%,rgba(70,90,170,.22),transparent 65%),radial-gradient(800px 500px at 100% 110%,rgba(245,181,68,.18),transparent 60%),#070a14;color:#fff;transition:opacity .5s;padding:0 6%}
  #dc-card.off{opacity:0}
  #dc-card>*{animation:dcup .7s cubic-bezier(.2,.8,.2,1) both}
  #dc-card>*:nth-child(2){animation-delay:.12s}#dc-card>*:nth-child(3){animation-delay:.24s}#dc-card>*:nth-child(4){animation-delay:.36s}#dc-card>*:nth-child(5){animation-delay:.48s}
  @keyframes dcup{from{opacity:0;transform:translateY(22px)}to{opacity:1;transform:none}}
  #dc-card h1{margin:0;font-family:"Inter Tight",Inter,sans-serif;font-weight:700;letter-spacing:-.028em;line-height:1.06}
  #dc-card p{margin:0;color:#b4bccd;font-weight:500}
  #dc-card em{font-style:normal;background:linear-gradient(180deg,#ffe3a1 0%,#f2b54a 55%,#c98a24 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
  .dc-err{display:flex;gap:14px;align-items:flex-start;text-align:left;background:#1a0d12;border:1px solid #7f1d1d;border-radius:16px;padding:18px 22px;box-shadow:0 20px 60px rgba(0,0,0,.6);color:#fecaca;animation:dcup .5s both,dcshake .5s .55s!important}
  .dc-err b{display:block;color:#fff;font-size:1.05em}
  .dc-err i{flex:none;width:30px;height:30px;border-radius:50%;background:#dc2626;color:#fff;font-style:normal;display:grid;place-items:center;font-weight:800}
  @keyframes dcshake{0%,100%{transform:translateX(0)}20%,60%{transform:translateX(-8px)}40%,80%{transform:translateX(8px)}}
  .dc-logo{display:flex;align-items:center;gap:.5em;font-family:"Inter Tight",Inter,sans-serif;font-weight:700;letter-spacing:-.015em}
  .dc-logo span{background:linear-gradient(180deg,#ffe6a0,#f5b544 55%,#c98a24);-webkit-background-clip:text;background-clip:text;color:transparent}
  .dc-logo .ring{stroke-dasharray:138.3;stroke-dashoffset:138.3;transform:rotate(-90deg);transform-origin:48px 50px;animation:dcdraw .9s .15s cubic-bezier(.65,0,.35,1) forwards}
  .dc-logo .drop{animation:dcdrop .6s .75s cubic-bezier(.3,1.5,.5,1) both}
  .dc-logo .dc-tile{animation:dcpop .6s cubic-bezier(.3,1.4,.5,1) both}
  @keyframes dcdraw{to{stroke-dashoffset:0}}
  @keyframes dcdrop{from{transform:translateY(-9px);opacity:0}to{transform:none;opacity:1}}
  @keyframes dcpop{from{transform:scale(.6);opacity:0}to{transform:none;opacity:1}}
  .dc-big{font-size:2.6em}
  .dc-btn{display:inline-block;background:linear-gradient(180deg,#ffe6a0,#f5b544 52%,#c98a24);color:#241703;font-weight:700;border-radius:14px;padding:.7em 1.3em;box-shadow:inset 0 1px 0 #fff6d8,inset 0 -1px 0 #a8701a}
  .dc-url{font:700 1.15em Inter,system-ui,sans-serif;letter-spacing:-.01em;color:#fff}
  .dc-url b{color:#f5b544}
  .dc-ba{position:relative;width:min(1000px,100%);border-radius:18px;overflow:hidden;border:1px solid #1c2440;background:#0c1122;text-align:left;font:500 .62em/1.2 ui-monospace,Menlo,monospace;box-shadow:0 30px 90px rgba(0,0,0,.6)}
  .dc-ba table{width:100%;border-collapse:collapse}
  .dc-ba td,.dc-ba th{padding:.8em 1em;border-bottom:1px solid #1c2440;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:22em}
  .dc-ba th{font:700 .85em Inter,system-ui,sans-serif;text-transform:uppercase;letter-spacing:.08em;color:#9aa3bd;background:#0a0e1c}
  .dc-ba .bad{color:#fca5a5;background:rgba(248,113,113,.10)}
  .dc-ba .clean{position:absolute;inset:0;background:#0c1122;clip-path:inset(0 0 0 100%);animation:dcwipe 2s 1.6s cubic-bezier(.65,0,.35,1) forwards}
  .dc-ba .clean td{color:#e6fff4}
  .dc-ba .clean td.ok{color:#6ee7b7}
  .dc-ba .bar{position:absolute;top:0;bottom:0;width:3px;left:100%;background:linear-gradient(#fcd77a,#f5b544);box-shadow:0 0 24px 4px rgba(245,181,68,.6);animation:dcbar 2s 1.6s cubic-bezier(.65,0,.35,1) forwards}
  @keyframes dcwipe{to{clip-path:inset(0 0 0 0)}}
  @keyframes dcbar{0%{left:100%;opacity:1}95%{opacity:1}100%{left:0;opacity:0}}
  .dc-tags{display:flex;gap:.8em;justify-content:center}
  .dc-tags span{border:0;border-left:2px solid #f5b544;border-radius:0;padding:.2em .9em;color:#c9cfe3;font-weight:600;font-size:.75em}
  .dc-tags span b{color:#34d399}
  body{transition:transform 1.1s cubic-bezier(.65,0,.35,1)}
`;

async function record(mode, base, outFile) {
  const tall = mode === 'tall';
  const vp = tall ? { width: 405, height: 720 } : { width: 1280, height: 720 };
  const size = tall ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
  const dsf = size.width / vp.width;
  const browser = await chromium.launch();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'io-demo-'));
  // Playwright's own recorder captures CSS pixels only (a 1280-wide page fills just two thirds of a 1080p frame).
  // Chrome's screencast sends frames at full device resolution, so the page fills the frame, sharp.
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: dsf });
  // Show the gold effects (loader, miner, coins) that automated browsers skip by default.
  await ctx.addInitScript(() => { window.__goldTheater = true; });
  const p = await ctx.newPage();
  const cdp = await ctx.newCDPSession(p);
  const frames = [];
  let frameNo = 0;
  cdp.on('Page.screencastFrame', async (f) => {
    const file = path.join(dir, String(frameNo++).padStart(6, '0') + '.jpg');
    fs.writeFileSync(file, Buffer.from(f.data, 'base64'));
    frames.push({ file, t: Date.now() });
    try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch (e) {}
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: size.width, maxHeight: size.height, everyNthFrame: 1 });
  const t0 = Date.now();
  await p.goto(base);
  await p.evaluate(() => document.fonts.ready);
  await p.addStyleTag({ content: OVERLAY_CSS });
  const capSize = tall ? 19 : 26, cardH1 = tall ? 34 : 64, cardP = tall ? 17 : 26;
  await p.evaluate(([capSize, cardH1, cardP]) => {
    const layer = document.createElement('div'); layer.id = 'dc-layer';
    layer.innerHTML = '<div id="dc-spot"></div><div id="dc-card" class="off"></div><div id="dc-steps" class="off"><span data-s="1"><i>1</i>Pick</span><span data-s="2"><i>2</i>Drop</span><span data-s="3"><i>3</i>Check</span><span data-s="4"><i>4</i>Download</span></div><div id="dc-cursor"><svg width="28" height="28" viewBox="0 0 24 24"><path d="M3 2l17 9-7.5 1.8L9 20z" fill="#fff" stroke="#070a14" stroke-width="1.5" stroke-linejoin="round"/></svg></div><div id="dc-cap" class="off"></div>';
    document.documentElement.appendChild(layer); // outside <body>, so zooming the page leaves it alone
    document.getElementById('dc-cap').style.fontSize = capSize + 'px';
    document.getElementById('dc-cap').style.maxWidth = '92%';
    const st = document.createElement('style');
    st.textContent = '#dc-card h1{font-size:' + cardH1 + 'px}#dc-card p,.dc-err,.dc-logo,.dc-btn,.dc-ba,.dc-url,.dc-tags,#dc-steps{font-size:' + cardP + 'px}#dc-steps{font-size:' + Math.round(cardP * .62) + 'px}';
    document.head.appendChild(st);
  }, [capSize, cardH1, cardP]);

  const wait = (ms) => p.waitForTimeout(ms);
  // Voiceover timing: each line starts when its scene does, and the next scene waits for it to finish.
  const voFile = path.join(os.tmpdir(), 'importoro-vo', 'durations.json');
  const vo = fs.existsSync(voFile) ? JSON.parse(fs.readFileSync(voFile, 'utf8')).durations : {};
  const events = [];
  let lineEnds = 0;
  const now = () => (Date.now() - t0) / 1000;
  const say = async (id) => {
    const gap = lineEnds - now();
    if (gap > 0) await wait(gap * 1000);
    events.push({ type: 'say', id, t: now() });
    lineEnds = now() + (vo[id] || 0) + 0.3;
  };
  const settle = async () => { const gap = lineEnds - now(); if (gap > 0) await wait(gap * 1000); };
  const cap = async (html) => {
    await p.evaluate((h) => { const t = document.getElementById('dc-cap'); t.classList.add('off'); setTimeout(() => { t.innerHTML = h || ''; if (h) t.classList.remove('off'); }, 300); }, html);
    await wait(350);
  };
  const card = async (html) => {
    await p.evaluate((h) => { const c = document.getElementById('dc-card'); document.getElementById('dc-cursor').style.opacity = h ? '0' : '1'; if (h) { c.innerHTML = h; c.classList.remove('off'); } else c.classList.add('off'); }, html);
    await wait(500);
  };
  const zoom = async (sel, scale) => {
    await p.evaluate(([s, k]) => {
      const b = document.body;
      if (!s || k === 1) { b.style.transform = ''; return; }
      const el = document.querySelector(s); const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2 + scrollX, cy = r.top + r.height / 2 + scrollY;
      b.style.transformOrigin = cx + 'px ' + cy + 'px'; b.style.transform = 'scale(' + k + ')';
    }, [sel, scale]);
    await wait(1000);
  };
  const point = async (sel) => {
    const el = p.locator(sel).first();
    await el.scrollIntoViewIfNeeded();
    const bx = await el.boundingBox();
    await p.evaluate(([x, y]) => { const c = document.getElementById('dc-cursor'); c.style.left = x + 'px'; c.style.top = y + 'px'; }, [bx.x + bx.width / 2, bx.y + bx.height / 2]);
    await wait(850);
  };
  const click = async (sel) => {
    await point(sel);
    await p.evaluate(() => { const c = document.getElementById('dc-cursor'); c.classList.remove('click'); void c.offsetWidth; c.classList.add('click', 'press'); setTimeout(() => c.classList.remove('press'), 160); });
    events.push({ type: 'click', t: now() });
    await p.locator(sel).first().click();
    await wait(450);
  };
  const scrollTo = async (sel, block) => {
    await p.evaluate(([s, bl]) => { const el = document.querySelector(s); const r = el.getBoundingClientRect(); const top = bl === 'center' ? r.top + scrollY - (innerHeight - r.height) / 2 : r.top + scrollY - 70; scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); }, [sel, block || 'start']);
    await wait(1100);
  };
  const sfx = (id) => events.push({ type: 'sfx', id, t: now() });
  const spot = async (sel, pad) => {
    await p.evaluate(([s, pd]) => {
      const el = s && document.querySelector(s); const sp = document.getElementById('dc-spot');
      if (!el) { sp.classList.remove('on'); return; }
      const r = el.getBoundingClientRect(); const k = pd || 10;
      Object.assign(sp.style, { left: (r.left - k) + 'px', top: (r.top - k) + 'px', width: (r.width + 2 * k) + 'px', height: (r.height + 2 * k) + 'px' });
      sp.classList.add('on');
    }, [sel, pad]);
    await wait(700);
  };
  const steps = (n) => p.evaluate((k) => {
    const box = document.getElementById('dc-steps'); box.classList.toggle('off', !k);
    box.querySelectorAll('span').forEach((e) => { const i = +e.dataset.s; e.classList.toggle('now', i === k); e.classList.toggle('done', i < k); if (i < k) e.querySelector('i').textContent = '\u2713'; });
  }, n);
  const mark = '<svg class="dc-tile" width="1.9em" height="1.9em" viewBox="0 0 96 96"><defs><linearGradient id="dct" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1a2142"/><stop offset="1" stop-color="#080b18"/></linearGradient><linearGradient id="dcg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3cc"/><stop offset=".32" stop-color="#f7c25a"/><stop offset=".68" stop-color="#d4901f"/><stop offset="1" stop-color="#8f5c12"/></linearGradient></defs><rect width="96" height="96" rx="24" fill="url(#dct)"/><rect x="1" y="1" width="94" height="94" rx="23" fill="none" stroke="#f5b544" stroke-opacity=".28" stroke-width="1.5"/><circle class="ring" cx="48" cy="50" r="22" fill="none" stroke="url(#dcg)" stroke-width="9"/><path class="drop" d="M38 43l10 10 10-10" fill="none" stroke="url(#dcg)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const logo = (big) => '<div class="dc-logo' + (big ? ' dc-big' : '') + '">' + mark + '<b>Import<span>oro</span></b></div>';
  const ba = '<div class="dc-ba"><table><tr><th>Date</th><th>Description</th><th>Amount</th></tr>'
    + '<tr><td class="bad">Mar 1st 26</td><td>STARBUCKS #4126   HALIFAX</td><td class="bad">$(4.75)</td></tr>'
    + '<tr><td class="bad">03-02-2026</td><td class="bad">CafÃ© Lumi\u00e8re</td><td class="bad">-12,40 USD</td></tr>'
    + '<tr><td>2026/03/03</td><td>SHOPIFY PAYOUT</td><td class="bad">1,250.00 CR</td></tr>'
    + '<tr><td class="bad"></td><td class="bad">Balance forward</td><td class="bad">3,118.06</td></tr></table>'
    + '<div class="clean"><table><tr><th>Date</th><th>Description</th><th>Amount</th></tr>'
    + '<tr><td class="ok">03/01/2026</td><td>Starbucks #4126 Halifax</td><td class="ok">-4.75</td></tr>'
    + '<tr><td class="ok">03/02/2026</td><td>Caf\u00e9 Lumi\u00e8re</td><td class="ok">-12.40</td></tr>'
    + '<tr><td class="ok">03/03/2026</td><td>Shopify payout</td><td class="ok">1250.00</td></tr>'
    + '<tr><td colspan="3" style="color:#9aa3bd;font-family:Inter,sans-serif">\u2713 Summary line removed \u00b7 every amount checks out</td></tr></table></div><div class="bar"></div></div>';

  // 0-2s: the brand, fast.
  await wait(200);
  sfx('shimmer');
  await card(logo(true));
  await wait(1500);
  // 2-6s: the problem.
  sfx('whoosh');
  await say('hook');
  await card('<div class="dc-err"><i>!</i><div><b>Import failed</b>14 rows have errors. Check the date and amount columns and try again.</div></div><h1>Bank file won\u2019t<br>import <em>again?</em></h1>');
  await wait(450); sfx('error');
  await wait(2000);
  // 6-12s: the result first, as a before-and-after wipe.
  sfx('whoosh');
  await say('result');
  await card('<h1>Messy file in.<br><em>Import-ready</em> file out.</h1>' + ba + '<div class="dc-tags"><span><b>\u2713</b> QuickBooks</span><span><b>\u2713</b> Xero</span><span><b>\u2713</b> Shopify</span></div>');
  await wait(3300); sfx('ding');
  await wait(800);
  await settle();
  sfx('swoosh');
  await card('');
  // The real tool, step by step.
  await scrollTo('#tool');
  await steps(1);
  await say('pick');
  await cap('<b>1</b> \u00b7 Pick where your file is going');
  await spot('.segmented', 8);
  await click('label[for=p-quickbooks]');
  await wait(500);
  await steps(2);
  await say('drop');
  await cap('<b>2</b> \u00b7 Drop in your file: a spreadsheet, a PDF or even a photo');
  await spot('#dropZone', 8);
  await point('#dropZone');
  await p.setInputFiles('input[type=file]', path.join(root, 'tests/fixtures/nightmare-bank.csv'));
  await spot(null);
  sfx('dig');
  await p.waitForSelector('#gl-coins');
  sfx('coins');
  await wait(900);
  await spot(null);
  await wait(300);
  await steps(3);
  await say('fixed');
  await cap('<b>3</b> \u00b7 Dates, amounts and headers fixed for you');
  await scrollTo('#result');
  sfx('swoosh');
  await zoom('#chips', tall ? 1 : 1.35);
  await wait(1700);
  await zoom(null, 1);
  await say('verified');
  await cap('Every amount checked against your statement\u2019s balance <b>\u2713</b>');
  await point('#checkNotice');
  await spot('#checkNotice', 8);
  sfx('ding');
  await wait(2200);
  await spot(null);
  await say('free');
  await cap('Free to try. <b>No sign-up</b>, nothing to install');
  await scrollTo('#preview', 'center');
  await spot('#preview', 6);
  await wait(2000);
  await spot(null);
  await say('categories');
  await cap('Spending sorted for you: Starbucks \u2192 Meals, Shopify payout \u2192 Sales');
  await scrollTo('#catSummary', 'center');
  sfx('swoosh');
  await zoom('#catSummary', tall ? 1.1 : 1.3);
  await wait(2400);
  await zoom(null, 1);
  await steps(4);
  await say('download');
  await cap('<b>4</b> \u00b7 Download, then import. It works the first time');
  await spot('#downloadBtn', 8);
  await click('#downloadBtn');
  sfx('ding');
  await wait(1200);
  await spot(null);
  await steps(0);
  await say('shopify');
  await cap('Shopify seller? Supplier price lists work too');
  await scrollTo('#tool');
  await click('label[for=p-shopify]');
  await p.setInputFiles('input[type=file]', path.join(root, 'tests/fixtures/nightmare-supplier.csv'));
  sfx('dig');
  await wait(1500);
  sfx('coins');
  await p.waitForSelector('#result:not(.hidden)');
  await scrollTo(tall ? '#result' : '#preview', tall ? 'start' : 'center');
  sfx('swoosh');
  await zoom('#preview', tall ? 1 : 1.25);
  await wait(2200);
  await zoom(null, 1);
  await settle();
  await cap('');
  // End card: the ask.
  sfx('shimmer');
  await say('end');
  await card(logo(false) + '<h1>Clean your first<br>file <em>free</em></h1><span class="dc-btn">3 free files a month \u00b7 $10/mo for unlimited</span><p>Your files never leave your browser</p><span class="dc-url">importoro<b>.com</b></span>');
  await wait(1500);
  await settle();
  await wait(1400);
  fs.writeFileSync(outFile.replace(/\.webm$/, '-timeline.json'), JSON.stringify(events, null, 2));
  await cdp.send('Page.stopScreencast');
  const tEnd = Date.now();
  await ctx.close();
  await browser.close();
  // Hold each frame until the next one arrived, starting at t0 so the voice timeline still lines up.
  if (!frames.length) throw new Error('no frames captured');
  let list = '';
  frames.forEach((f, i) => {
    const start = i === 0 ? t0 : f.t;
    const end = i + 1 < frames.length ? frames[i + 1].t : tEnd;
    list += "file '" + f.file + "'\nduration " + (Math.max(1, end - start) / 1000).toFixed(3) + '\n';
  });
  list += "file '" + frames[frames.length - 1].file + "'\n";
  const listFile = path.join(dir, 'frames.txt');
  fs.writeFileSync(listFile, list);
  require('child_process').execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listFile,
    '-vf', 'scale=' + size.width + ':' + size.height + ':flags=lanczos,fps=30,format=yuv420p', '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', '18', '-row-mt', '1', '-deadline', 'good', '-cpu-used', '4', outFile], { stdio: 'inherit' });
  console.log(mode, frames.length, 'frames');
}

const server = http.createServer((q, s) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u.endsWith('/')) u += 'index.html';
  const f = path.join(root, u);
  fs.readFile(f, (e, d) => { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); s.end(d); });
}).listen(0, async () => {
  const base = 'http://127.0.0.1:' + server.address().port + '/';
  const modes = process.argv[2] ? [process.argv[2]] : ['wide', 'tall'];
  for (const m of modes) {
    const out = path.join(os.tmpdir(), 'importoro-demo-' + m + '.webm');
    await record(m, base, out);
    console.log('recorded', out);
  }
  server.close();
});
