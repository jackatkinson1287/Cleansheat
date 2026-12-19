// Records the walkthrough video from the real site, in landscape (site hero) and vertical (social ads).
//   node scripts/record-demo.js            -> <tmp>/cleansheet-demo-wide.webm and <tmp>/cleansheet-demo-tall.webm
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
  #dc-cursor{position:absolute;left:50%;top:60%;width:26px;height:26px;transition:left .8s cubic-bezier(.4,0,.2,1),top .8s cubic-bezier(.4,0,.2,1)}
  #dc-cursor svg{filter:drop-shadow(0 3px 6px rgba(0,0,0,.6))}
  #dc-cursor.click::after{content:'';position:absolute;left:-16px;top:-16px;width:32px;height:32px;border-radius:50%;border:3px solid #22d3ee;animation:dcring .55s ease-out forwards}
  @keyframes dcring{from{transform:scale(.3);opacity:1}to{transform:scale(1.7);opacity:0}}
  #dc-cap{position:absolute;left:0;right:0;margin:0 auto;width:fit-content;bottom:6%;background:rgba(5,7,15,.92);color:#fff;font-weight:700;padding:.6em 1em;border-radius:16px;border:1px solid rgba(255,255,255,.18);box-shadow:0 14px 50px rgba(0,0,0,.55);text-align:center;letter-spacing:-.01em;line-height:1.25;transition:opacity .3s, transform .3s}
  #dc-cap.off{opacity:0;transform:translateY(8px)}
  #dc-cap b{background:linear-gradient(90deg,#9db1ff,#22d3ee);-webkit-background-clip:text;background-clip:text;color:transparent}
  #dc-card{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:22px;background:radial-gradient(ellipse at 50% 30%,#1b2150 0%,#05070f 70%);color:#fff;transition:opacity .45s;padding:0 6%}
  #dc-card.off{opacity:0}
  #dc-card h1{margin:0;font-weight:800;letter-spacing:-.035em;line-height:1.05}
  #dc-card p{margin:0;color:#b4bccd;font-weight:500}
  #dc-card em{font-style:normal;background:linear-gradient(90deg,#9db1ff,#a78bfa,#22d3ee);-webkit-background-clip:text;background-clip:text;color:transparent}
  .dc-err{display:flex;gap:14px;align-items:flex-start;text-align:left;background:#1a0d12;border:1px solid #7f1d1d;border-radius:16px;padding:18px 22px;box-shadow:0 20px 60px rgba(0,0,0,.6);color:#fecaca;animation:dcshake .5s .3s}
  .dc-err b{display:block;color:#fff;font-size:1.05em}
  .dc-err i{flex:none;width:30px;height:30px;border-radius:50%;background:#dc2626;color:#fff;font-style:normal;display:grid;place-items:center;font-weight:800}
  @keyframes dcshake{0%,100%{transform:translateX(0)}20%,60%{transform:translateX(-8px)}40%,80%{transform:translateX(8px)}}
  .dc-logo{display:flex;align-items:center;gap:12px;font-weight:800;letter-spacing:-.02em}
  .dc-logo span{background:linear-gradient(90deg,#9db1ff,#22d3ee);-webkit-background-clip:text;background-clip:text;color:transparent}
  .dc-btn{display:inline-block;background:linear-gradient(180deg,#7c8cff,#5b4cf0);color:#fff;font-weight:700;border-radius:14px;padding:.7em 1.3em;box-shadow:0 10px 30px rgba(91,76,240,.45)}
  .dc-url{font:600 1em ui-monospace,Menlo,monospace;color:#9db1ff}
  body{transition:transform .9s cubic-bezier(.4,0,.2,1)}
`;

async function record(mode, base, outFile) {
  const tall = mode === 'tall';
  const vp = tall ? { width: 405, height: 720 } : { width: 1280, height: 720 };
  const size = tall ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
  const dsf = size.width / vp.width;
  const browser = await chromium.launch();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-demo-'));
  // Playwright's own recorder captures CSS pixels only (a 1280-wide page fills just two thirds of a 1080p frame).
  // Chrome's screencast sends frames at full device resolution, so the page fills the frame, sharp.
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: dsf });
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
    layer.innerHTML = '<div id="dc-card" class="off"></div><div id="dc-cursor"><svg width="26" height="26" viewBox="0 0 24 24"><path d="M3 2l17 9-7.5 1.8L9 20z" fill="#fff" stroke="#05070f" stroke-width="1.5" stroke-linejoin="round"/></svg></div><div id="dc-cap" class="off"></div>';
    document.documentElement.appendChild(layer); // outside <body>, so zooming the page leaves it alone
    document.getElementById('dc-cap').style.fontSize = capSize + 'px';
    document.getElementById('dc-cap').style.maxWidth = '92%';
    const st = document.createElement('style');
    st.textContent = '#dc-card h1{font-size:' + cardH1 + 'px}#dc-card p,.dc-err,.dc-logo,.dc-btn{font-size:' + cardP + 'px}';
    document.head.appendChild(st);
  }, [capSize, cardH1, cardP]);

  const wait = (ms) => p.waitForTimeout(ms);
  // Voiceover timing: each line starts when its scene does, and the next scene waits for it to finish.
  const voFile = path.join(os.tmpdir(), 'cleansheet-vo', 'durations.json');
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
    await p.evaluate(() => { const c = document.getElementById('dc-cursor'); c.classList.remove('click'); void c.offsetWidth; c.classList.add('click'); });
    events.push({ type: 'click', t: now() });
    await p.locator(sel).first().click();
    await wait(450);
  };
  const scrollTo = async (sel, block) => {
    await p.evaluate(([s, bl]) => { const el = document.querySelector(s); const r = el.getBoundingClientRect(); const top = bl === 'center' ? r.top + scrollY - (innerHeight - r.height) / 2 : r.top + scrollY - 70; scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); }, [sel, block || 'start']);
    await wait(1100);
  };
  const logo = '<div class="dc-logo"><svg width="1.6em" height="1.6em" viewBox="0 0 32 32"><defs><linearGradient id="dcg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7c9cff"/><stop offset=".5" stop-color="#a78bfa"/><stop offset="1" stop-color="#22d3ee"/></linearGradient></defs><rect width="32" height="32" rx="9" fill="url(#dcg)"/><path d="M9 16.5l4.5 4.5L23 11.5" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>Clean<span>Sheet</span></div>';

  // 0-5s: the problem, before anything else.
  await wait(300);
  await say('hook');
  await card('<div class="dc-err"><i>!</i><div><b>Import failed</b>14 rows have errors. Check the date and amount columns and try again.</div></div><h1>Bank file won’t<br>import <em>again?</em></h1>');
  await wait(2600);
  // 5-9s: the result first.
  await say('result');
  await card('<h1>Messy file in.<br><em>Import-ready</em> file out.</h1><p>For QuickBooks, Xero and Shopify. About 10 seconds.</p>');
  await wait(1500);
  await settle();
  await card('');
  // 9s on: the real tool.
  await scrollTo('#tool');
  await say('pick');
  await cap('<b>1</b> · Pick where your file is going');
  await click('label[for=p-quickbooks]');
  await wait(600);
  await say('drop');
  await cap('<b>2</b> · Drop in your file: a spreadsheet, a PDF or even a photo');
  await point('#dropZone');
  await p.setInputFiles('input[type=file]', path.join(root, 'tests/fixtures/nightmare-bank.csv'));
  await p.waitForSelector('#result:not(.hidden)');
  await wait(400);
  await say('fixed');
  await cap('<b>3</b> · Dates, amounts and headers fixed for you');
  await scrollTo('#result');
  await zoom('#chips', tall ? 1 : 1.35);
  await wait(1800);
  await zoom(null, 1);
  await say('verified');
  await cap('Every amount checked against your statement’s balance <b>✓</b>');
  await point('#checkNotice');
  await zoom('#checkNotice', tall ? 1.15 : 1.4);
  await wait(2300);
  await zoom(null, 1);
  await say('free');
  await cap('Try it free. <b>No sign-up</b>, nothing to install');
  await scrollTo('#preview', 'center');
  await wait(2200);
  await say('categories');
  await cap('Spending sorted for you: Starbucks → Meals, Shopify payout → Sales income');
  await scrollTo('#catSummary', 'center');
  await zoom('#catSummary', tall ? 1.1 : 1.3);
  await wait(2600);
  await zoom(null, 1);
  await say('download');
  await cap('<b>4</b> · Download, then import. It works the first time');
  await click('#downloadBtn');
  await wait(1400);
  await say('shopify');
  await cap('Shopify seller? Supplier price lists work too');
  await scrollTo('#tool');
  await click('label[for=p-shopify]');
  await p.setInputFiles('input[type=file]', path.join(root, 'tests/fixtures/nightmare-supplier.csv'));
  await p.waitForSelector('#result:not(.hidden)');
  await scrollTo(tall ? '#result' : '#preview', tall ? 'start' : 'center');
  await zoom('#preview', tall ? 1 : 1.25);
  await wait(2400);
  await zoom(null, 1);
  await settle();
  await cap('');
  // End card: the ask.
  await say('end');
  await card(logo + '<h1>Clean your first<br>file <em>free</em></h1><span class="dc-btn">3 free files a month · $10/mo for unlimited</span><p>Your files never leave your browser</p><span class="dc-url">cleansheet.cleansheet.workers.dev</span>');
  await wait(1500);
  await settle();
  await wait(1200);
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
    const out = path.join(os.tmpdir(), 'cleansheet-demo-' + m + '.webm');
    await record(m, base, out);
    console.log('recorded', out);
  }
  server.close();
});
