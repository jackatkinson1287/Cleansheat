// Records the walkthrough video from the real site: node scripts/record-demo.js, then encode with ffmpeg
// Encode: ffmpeg -i <tmp>/cleansheet-demo.webm -c:v libx264 -crf 26 -pix_fmt yuv420p -movflags +faststart -an assets/video/cleansheet-demo.mp4 (and libvpx-vp9 -crf 38 for .webm).
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
const http=require('http'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..');
const T={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.woff2':'font/woff2','.png':'image/png','.svg':'image/svg+xml','.wasm':'application/wasm','.json':'application/json','.gz':'application/gzip'};
const srv=http.createServer((q,s)=>{let p=decodeURIComponent(q.url.split('?')[0]);if(p.endsWith('/'))p+='index.html';const f=path.join(root,p);fs.readFile(f,(e,d)=>{if(e){s.writeHead(404);return s.end()}s.writeHead(200,{'Content-Type':T[path.extname(f)]||'application/octet-stream'});s.end(d)})}).listen(0,async()=>{
  const base='http://127.0.0.1:'+srv.address().port+'/';
  const b=await chromium.launch();
  const ctx=await b.newContext({viewport:{width:1280,height:720},recordVideo:{dir:require('os').tmpdir()+'/cs-demo-raw',size:{width:1280,height:720}}});
  const p=await ctx.newPage();
  await p.goto(base); await p.evaluate(()=>document.fonts.ready);
  await p.addStyleTag({content:`
    #demoCursor{position:fixed;left:640px;top:400px;width:22px;height:22px;z-index:99999;pointer-events:none;transition:left .7s cubic-bezier(.4,0,.2,1),top .7s cubic-bezier(.4,0,.2,1)}
    #demoCursor svg{filter:drop-shadow(0 2px 4px rgba(0,0,0,.6))}
    #demoCursor.click::after{content:'';position:absolute;left:-14px;top:-14px;width:28px;height:28px;border-radius:50%;border:3px solid #22d3ee;animation:ring .5s ease-out forwards}
    @keyframes ring{from{transform:scale(.3);opacity:1}to{transform:scale(1.6);opacity:0}}
    #demoCap{position:fixed;left:50%;bottom:34px;transform:translateX(-50%);z-index:99998;background:rgba(5,7,15,.88);color:#fff;font:600 21px Inter,system-ui,sans-serif;padding:14px 24px;border-radius:14px;border:1px solid rgba(255,255,255,.16);box-shadow:0 10px 40px rgba(0,0,0,.5);max-width:1180px;white-space:nowrap;text-align:center;transition:opacity .35s;letter-spacing:-.01em}
    #demoCap.off{opacity:0}
    #demoCap b{background:linear-gradient(90deg,#7c9cff,#22d3ee);-webkit-background-clip:text;color:transparent}
    html{scroll-behavior:smooth}`});
  await p.evaluate(()=>{const c=document.createElement('div');c.id='demoCursor';c.innerHTML='<svg width="22" height="22" viewBox="0 0 24 24"><path d="M3 2l17 9-7.5 1.8L9 20z" fill="#fff" stroke="#05070f" stroke-width="1.5" stroke-linejoin="round"/></svg>';document.body.appendChild(c);const t=document.createElement('div');t.id='demoCap';t.className='off';document.body.appendChild(t);});
  const cap=async(html)=>{await p.evaluate(h=>{const t=document.getElementById('demoCap');t.classList.add('off');setTimeout(()=>{t.innerHTML=h;t.classList.toggle('off',!h)},350)},html);await p.waitForTimeout(400);};
  const moveTo=async(sel)=>{const el=p.locator(sel).first();await el.scrollIntoViewIfNeeded();const bx=await el.boundingBox();await p.evaluate(([x,y])=>{const c=document.getElementById('demoCursor');c.style.left=x+'px';c.style.top=y+'px'},[bx.x+bx.width/2,bx.y+bx.height/2]);await p.waitForTimeout(800);};
  const click=async(sel)=>{await moveTo(sel);await p.evaluate(()=>{const c=document.getElementById('demoCursor');c.classList.remove('click');void c.offsetWidth;c.classList.add('click')});await p.locator(sel).first().click();await p.waitForTimeout(500);};
  const scrollTo=async(sel,block='start')=>{await p.evaluate(([s,bl])=>document.querySelector(s).scrollIntoView({behavior:'smooth',block:bl}),[sel,block]);await p.waitForTimeout(1100);};

  await p.waitForTimeout(600);
  await cap('Bank or supplier file won’t import? <b>CleanSheet</b> fixes it in seconds.');
  await p.waitForTimeout(2600);
  await click('a.btn-primary[href="#tool"]');
  await cap('1 · Pick where the file is going: QuickBooks, Xero or Shopify');
  await p.waitForTimeout(900);
  await click('label[for=p-quickbooks]');
  await p.waitForTimeout(700);
  await moveTo('#qbLayout');
  await p.waitForTimeout(900);
  await cap('2 · Drop in your statement: CSV, Excel, PDF, even a photo');
  await moveTo('#dropZone');
  await p.waitForTimeout(800);
  await p.setInputFiles('input[type=file]', root+'/tests/fixtures/nightmare-bank.csv');
  await p.waitForSelector('#result:not(.hidden)');
  await p.waitForTimeout(500);
  await cap('3 · Headers, dates and amounts fixed. Balance and total lines removed.');
  await scrollTo('#result','start');
  await p.waitForTimeout(2600);
  await cap('Every problem explained: what happened, and how to fix it');
  await moveTo('#notices');
  await p.waitForTimeout(2600);
  await cap('Checked against the running balance on your statement ✓');
  await scrollTo('#preview','center');
  await p.waitForTimeout(2400);
  await cap('Spending sorted into categories: Starbucks → Meals, Uber → Travel');
  await scrollTo('#catSummary','center');
  await p.waitForTimeout(3000);
  await cap('4 · Download a file that imports the first time');
  await click('#downloadBtn');
  await p.waitForTimeout(1600);
  await cap('Selling on Shopify? Messy supplier lists become product imports too');
  await scrollTo('#tool','start');
  await click('label[for=p-shopify]');
  await p.setInputFiles('input[type=file]', root+'/tests/fixtures/nightmare-supplier.csv');
  await p.waitForSelector('#result:not(.hidden)');
  await p.waitForTimeout(600);
  await scrollTo('#preview','center');
  await p.waitForTimeout(3200);
  await cap('Your files never leave your browser. <b>3 free files every month</b>, no sign-up.');
  await scrollTo('body','start');
  await p.waitForTimeout(3200);
  const vid=p.video(); await ctx.close(); fs.copyFileSync(await vid.path(),path.join(require('os').tmpdir(),'cleansheet-demo.webm'));
  await b.close(); srv.close(); console.log('ok');
});
