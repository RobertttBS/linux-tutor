#!/usr/bin/env node
// 截圖與匯出的唯一入口：全機同時最多 6 個 Chrome，其餘排隊。
//   node tools/shot.js fig  <spec.js | 頁面.html#圖id> <out.png> [--theme dark] [--width 520] [--cols 2]
//       一張圖的所有步驟攤平成一張 PNG。spec.js 匯出圖的資料（或 {圖id: 資料}，用 spec.js#圖id 挑一張）；先檢查，有錯就停。
//   node tools/shot.js page <頁面.html[?查詢][#錨點]> <out.png> [--width 1200] [--theme dark] [--sel '#fig-x'] [--click '選擇器' …] [--eval 'JS'] [--full]
//       截整個畫面、整頁（--full）或一個元素（--sel），並印出橫向溢出的元素。
//   node tools/shot.js audit <頁面.html…> [--width 390]
//       不截圖，只列出每頁的橫向溢出、被截斷（…）的 SVG 文字、重疊的 SVG 文字。codeviz 頁會逐步檢查。
//   node tools/shot.js swipe <頁面.html…> [--width 390] [--json out.json]
//       量每張要左右滑的圖：一打開看得到幾成、哪些字要滑才看得到、哪些字被邊界切開。滑到底也看不到的字才算錯（結束碼 1）。
//       有分頁的圖每個狀態都量，留最差的。不含 HTML 表格、clip-path，動畫只量第 1 步。
//   node tools/shot.js run -- <指令…>
//       其他會開 Chrome 的指令（例如 anim-figure 的 export.js）也佔一個位置。
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { spawn, spawnSync } = require('child_process');
const { pathToFileURL } = require('url');
const MAX = 6, SLOTS = '/tmp/linux-tutor-chrome-slots';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
let slot = null;
const release = () => { if (slot) { try { fs.unlinkSync(slot); } catch {} slot = null; } };
async function acquire() {
  fs.mkdirSync(SLOTS, { recursive: true });
  for (let waited = 0; ; waited++) {
    for (let i = 0; i < MAX; i++) {
      const f = path.join(SLOTS, String(i));
      try { fs.writeFileSync(f, String(process.pid), { flag: 'wx' }); slot = f; return; } catch (e) { if (e.code !== 'EEXIST') throw e; }
      try { const pid = Number(fs.readFileSync(f, 'utf8')); if (pid && !alive(pid)) fs.unlinkSync(f); } catch {}
    }
    if (waited === 20) console.error('（排隊中：6 個 Chrome 都在用）');
    await sleep(250 + Math.random() * 250);
  }
}
// 收尾：正常結束、出錯、被中斷都會走到這裡，不留下 Chrome 和設定檔
let live = null; // { proc, prof }
const wipe = d => { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {} };
process.on('exit', () => { if (live) { live.proc.kill('SIGKILL'); wipe(live.prof); } release(); });
// 前一次被 SIGKILL 時來不及收尾：設定檔名稱帶 pid，pid 不在了就連同它的 Chrome 一起清掉
function sweep() {
  for (const d of fs.readdirSync(os.tmpdir())) {
    const m = d.match(/^lt-shot-(\d+)-/); if (!m || alive(Number(m[1]))) continue;
    spawnSync('pkill', ['-9', '-f', '--', 'user-data-dir=.*/' + d]); wipe(path.join(os.tmpdir(), d));
  }
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(130));

async function browser(fn) {
  await acquire();
  sweep();
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), `lt-shot-${process.pid}-`));
  // MacAppCodeSignClone：不關掉的話，每次啟動都會在 /var/folders/…/X 留下一份 Chrome 副本
  const proc = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-extensions', '--disable-features=MacAppCodeSignClone', '--hide-scrollbars', '--allow-file-access-from-files', '--remote-debugging-port=0', `--user-data-dir=${prof}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  live = { proc, prof };
  try {
    const url = await new Promise((ok, no) => {
      let b = ''; const t = setTimeout(() => no(new Error('Chrome 30 秒內沒有啟動\n' + b)), 30000);
      proc.stderr.on('data', c => { b += c; const m = b.match(/DevTools listening on (ws:\S+)/); if (m) { clearTimeout(t); ok(m[1]); } });
      proc.on('exit', c => { clearTimeout(t); no(new Error(`Chrome 提早結束 (${c})\n${b}`)); });
    });
    const ws = new WebSocket(url), wait = new Map(), evs = [];
    let dead = null; // Chrome 中途結束時，等待中的都要失敗；不然程式會安靜地以 0 結束
    ws.onclose = () => { dead = new Error('Chrome 中途結束，後面的沒有做完'); for (const w of [...wait.values(), ...evs.splice(0)]) w.no(dead); wait.clear(); };
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('連不上 Chrome')); });
    const event = name => new Promise((ok, no) => (dead ? no(dead) : evs.push({ name, ok, no })));
    let id = 0;
    ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { const w = wait.get(d.id); wait.delete(d.id); d.error ? w.no(new Error(d.error.message)) : w.ok(d.result); } else for (const e of evs.splice(0)) (e.name === d.method ? e.ok(d.params) : evs.push(e)); };
    const raw = (method, params = {}, sessionId) => new Promise((ok, no) => { if (dead) return no(dead); wait.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
    const { targetInfos } = await raw('Target.getTargets');
    const { sessionId } = await raw('Target.attachToTarget', { targetId: targetInfos.find(t => t.type === 'page').targetId, flatten: true });
    const send = (m, p) => raw(m, p, sessionId);
    await send('Page.enable'); await send('Runtime.enable');
    const js = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error('頁面 JS 錯誤：' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text)); return r.result.value; };
    const open = async (u, { width, height = 900, theme, scale = 1 }) => {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: false });
      await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: theme }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
      await send('Page.navigate', { url: 'about:blank' }); await event('Page.loadEventFired');
      await Promise.all([event('Page.loadEventFired'), send('Page.navigate', { url: u })]);
      await js(`document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))`);
    };
    const shot = async (out, clip) => { const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!clip, ...(clip ? { clip: { ...clip, scale: 1 } } : {}) }); fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, Buffer.from(r.data, 'base64')); console.log('wrote ' + path.resolve(out)); };
    const res = await fn({ js, open, shot, send }); ws.close(); return res;
  } finally {
    proc.removeAllListeners('exit');
    if (proc.exitCode === null) { const gone = new Promise(r => proc.once('exit', r)); proc.kill('SIGTERM'); await Promise.race([gone, sleep(2000)]); if (proc.exitCode === null) proc.kill('SIGKILL'); }
    wipe(prof); live = null;
    release();
  }
}

const toUrl = a => { const m = a.match(/^([^?#]+)(.*)$/); const f = path.resolve(m[1]); if (!fs.existsSync(f)) throw new Error('找不到 ' + f); return pathToFileURL(f).href + m[2]; };
// 在頁面裡執行：目前狀態的橫向溢出與 SVG 文字問題
const PROBE = `(()=>{
  const vw=document.documentElement.clientWidth,out=[],vis=e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return s.visibility!=='hidden'&&s.display!=='none'&&+s.opacity>0.05&&r.width>0&&r.height>0};
  const nm=e=>e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(typeof e.className==='string'&&e.className?'.'+e.className.trim().split(/\\s+/).join('.'):'')+' 「'+e.textContent.trim().replace(/\\s+/g,' ').slice(0,30)+'」';
  const sw=document.documentElement.scrollWidth;
  if(sw>vw){out.push('頁面橫向溢出 '+sw+' > '+vw);
    const clip=e=>{for(let p=e.parentElement;p&&p!==document.body;p=p.parentElement)if(getComputedStyle(p).overflowX!=='visible')return true;return false};
    let k=0;for(const e of document.querySelectorAll('body *')){if(k>=5)break;if(!e.closest('svg')&&e.clientWidth&&e.scrollWidth>vw&&getComputedStyle(e).overflowX==='visible'&&!clip(e)&&![...e.children].some(c=>c.scrollWidth>vw)){out.push('  造成溢出：'+nm(e)+' scrollWidth='+e.scrollWidth);k++;continue}if(e.closest('svg')&&e.tagName!=='svg')continue;if(vis(e)&&e.getBoundingClientRect().right>vw+1&&!clip(e)&&![...e.children].some(c=>c.getBoundingClientRect().right>vw+1&&!clip(c))){out.push('  造成溢出：'+nm(e)+' right='+Math.round(e.getBoundingClientRect().right));k++}}}
  // 版面截字會削短原文再補「…」，削短後的字串不在頁面資料裡；原稿自己寫的「…」會整串出現在資料裡
  const data=[...document.scripts].map(x=>x.textContent).join('\\n'),written=t=>data.includes(JSON.stringify(t));
  for(const svg of document.querySelectorAll('svg')){if(!vis(svg))continue;
    const T=[...svg.querySelectorAll('text')].filter(t=>t.textContent.trim()&&vis(t)).map(t=>({t:t.textContent.trim(),r:t.getBoundingClientRect()}));
    for(const a of T)if(/.…$/.test(a.t)&&!written(a.t))out.push('SVG 文字被截斷：'+a.t);
    for(let i=0;i<T.length;i++)for(let j=i+1;j<T.length;j++){const a=T[i].r,b=T[j].r,w=Math.min(a.right,b.right)-Math.max(a.left,b.left),h=Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top);if(w>3&&h>Math.min(a.height,b.height)*0.35)out.push('SVG 文字重疊：'+T[i].t+' × '+T[j].t)}}
  for(const svg of document.querySelectorAll('svg.dg')){if(!vis(svg))continue;
    const T=[...svg.querySelectorAll('text:not(.llt)')].filter(t=>t.textContent.trim()&&vis(t)).map(t=>({t:t.textContent.trim(),r:t.getBoundingClientRect()}));
    for(const p of svg.querySelectorAll('path.pe,polyline.lk:not(.dim)')){const m=p.getScreenCTM(),L=p.getTotalLength(),hit=new Map();
      for(let d=0;d<=L;d+=2){const q=p.getPointAtLength(d).matrixTransform(m);for(const a of T)if(q.x>a.r.left&&q.x<a.r.right&&q.y>a.r.top+3&&q.y<a.r.bottom-3)hit.set(a,(hit.get(a)||0)+1)}
      for(const [a] of hit)out.push('線穿過文字：'+a.t+' ← '+p.getAttribute('class'))}
    for(const b of svg.querySelectorAll('.bx')){const R=[...b.querySelectorAll('rect:not(.vbg),path,ellipse')].map(e=>e.getBoundingClientRect()).sort((x,y)=>y.width-x.width)[0];if(R)for(const t of b.querySelectorAll('text.lb,text.val')){const r=t.getBoundingClientRect();if(r.width&&(r.right>R.right+1||r.left<R.left-1))out.push('標籤超出方塊：'+t.textContent.trim())}}
    if(!svg.closest('.dlegend')){const t=svg.querySelector('text.lb,text.fn,text.ct,text.ci'),m=svg.getScreenCTM();if(t){const f=parseFloat(getComputedStyle(t).fontSize)*m.a;if(f<11)out.push('字太小：'+f.toFixed(0)+'px')}}
    const w=svg.closest('.dwrap');if(w&&w.scrollWidth>w.clientWidth+1){const c=w.getBoundingClientRect();for(const e of svg.querySelectorAll('.bx.focus')){const r=e.getBoundingClientRect();if(r.right>c.right+2||r.left<c.left-2)out.push('重點方塊在畫面外：'+e.textContent.trim().slice(0,24))}}}
  return out})()`;

// 在頁面裡執行：每個圖的捲動容器，一打開的位置看得到什麼，以及滑到兩端還是看不到的字
const SWIPE = `(()=>{
  const out=[],R=e=>e.getBoundingClientRect(),shown=e=>{const s=getComputedStyle(e),r=R(e);return s.visibility!=='hidden'&&+s.opacity>0.05&&r.width>0&&r.height>0};
  for(const fig of document.querySelectorAll('figure')){
    for(const svg of fig.querySelectorAll('svg')){
      if(svg.closest('.dlegend')||!shown(svg))continue;
      let box=svg.parentElement;while(box!==fig&&!/auto|scroll/.test(getComputedStyle(box).overflowX))box=box.parentElement;
      const c=R(box),s=R(svg),L=c.left+box.clientLeft,W=box.clientWidth,x0=L-box.scrollLeft,scroll=/auto|scroll/.test(getComputedStyle(box).overflowX);
      const T=[...svg.querySelectorAll('text')].filter(t=>t.textContent.trim()&&shown(t)).map(t=>({t:t.textContent.trim(),r:R(t)}));
      if(!T.length)continue;
      // 滑得到的範圍，和 svg 自己的邊界（svg 預設會切掉 viewBox 外面的東西）
      const clip=getComputedStyle(svg).overflowX!=='visible';let lo=Math.max(x0,clip?s.left:-1e9),hi=Math.min(x0+(scroll?box.scrollWidth:W),clip?s.right:1e9);
      for(let p=svg.parentElement;p&&p!==box;p=p.parentElement)if(/hidden|clip/.test(getComputedStyle(p).overflowX)){const r=R(p);lo=Math.max(lo,r.left);hi=Math.min(hi,r.right)}
      if(!scroll)for(let p=box;p&&p!==document.body;p=p.parentElement)if(/hidden|clip/.test(getComputedStyle(p).overflowX)){const r=R(p);lo=Math.max(lo,r.left);hi=Math.min(hi,r.right)}
      const lost=T.filter(a=>a.r.left<lo-1||a.r.right>hi+1||(clip&&(a.r.top<s.top-1||a.r.bottom>s.bottom+1))).map(a=>a.t);
      const wide=scroll&&box.scrollWidth>W+1;if(!wide&&!lost.length)continue;
      const hint=fig.querySelector('.fx-swipe'),off=T.filter(a=>a.r.right<=L+1||a.r.left>=L+W-1),cut=T.filter(a=>!off.includes(a)&&(a.r.left<L-1||a.r.right>L+W+1));
      out.push({id:fig.id,view:W,width:Math.round(s.width),start:Math.round(box.scrollLeft),texts:T.length,off:off.map(a=>a.t),cut:cut.map(a=>a.t),lost,tooWide:T.filter(a=>a.r.width>W).map(a=>a.t),hint:!!hint&&shown(hint)});
    }
  }
  return out})()`;

function parse(argv, defs) {
  const o = { ...defs, _: [], click: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--full') o.full = true;
    else if (a === '--click') o.click.push(argv[++i]);
    else if (a.startsWith('--')) { const k = a.slice(2); if (!['width', 'height', 'theme', 'sel', 'eval', 'cols', 'scale', 'json'].includes(k)) throw new Error('不認得的參數 ' + a); const v = argv[++i]; o[k] = ['width', 'height', 'cols', 'scale'].includes(k) ? Number(v) : v; }
    else o._.push(a);
  }
  return o;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'run') { await acquire(); const c = rest[0] === '--' ? rest.slice(1) : rest; const r = spawnSync(c[0], c.slice(1), { stdio: 'inherit' }); if (r.error) throw r.error; process.exitCode = r.status ?? 1; return; }
  if (cmd === 'fig') {
    const o = parse(rest, { width: 520, theme: 'light', cols: 2, scale: 1.5 }), [src, out] = o._;
    if (!src || !out) throw new Error('用法：shot.js fig <spec.js|頁面.html#圖id> <out.png>');
    const A = require('./code-story/scripts/anim-lib.js'), [file, id] = src.split('#');
    let f;
    if (file.endsWith('.html')) { const D = require('./code-story/scripts/story-lib.js').readPage(file); const all = [...D.sections.flatMap(s => s.blocks).map(b => b.fig), D.verifyFig].filter(x => x && A.TYPES.includes(x.type)); f = all.find(x => x.id === id); if (!f) throw new Error(`${file} 沒有圖 "${id}"；有：${all.map(x => x.id).join(', ') || '（無）'}`); }
    else { const m = require(path.resolve(file)); f = id ? m[id] : m; }
    const root = '/Volumes/LinuxSrc/linux', here = path.join(__dirname, '..');
    const bad = [...A.validate(f), ...A.codeErrors(f, c => { const p = [path.join(root, c), path.join(here, c)].find(x => fs.existsSync(x)); return p ? fs.readFileSync(p, 'utf8').split(/\r?\n/) : null; })];
    if (bad.length) { console.error(`${src}: ${bad.length} 個問題\n  - ` + bad.join('\n  - ')); process.exitCode = 1; return; }
    const tmp = path.join(os.tmpdir(), `lt-sheet-${process.pid}.html`); fs.writeFileSync(tmp, A.sheet(f, o));
    try { await browser(async b => { await b.open(pathToFileURL(tmp).href, { width: (o.width + 12) * Math.min(o.cols, f.steps ? f.steps.length : 1) + 24, theme: o.theme, scale: o.scale }); const p = await b.js(PROBE); for (const m of p.filter(x => !x.startsWith('頁面') && !x.startsWith('  '))) console.log('注意 ' + m); const r = await b.js(`(()=>{const r=document.getElementById('g').getBoundingClientRect();return{x:0,y:0,width:r.right+12,height:r.bottom+12}})()`); await b.shot(out, r); }); } finally { fs.unlinkSync(tmp); }
    return;
  }
  if (cmd === 'page') {
    const o = parse(rest, { width: 1200, height: 900, theme: 'light', scale: 1 }), [src, out] = o._;
    if (!src || !out) throw new Error('用法：shot.js page <頁面.html> <out.png>');
    await browser(async b => {
      await b.open(toUrl(src), o);
      for (const c of o.click) { await b.js(`(()=>{const e=document.querySelector(${JSON.stringify(c)});if(!e)throw new Error('沒有 '+${JSON.stringify(c)});e.click()})()`); await sleep(150); }
      if (o.eval) { await b.js(o.eval); await sleep(150); }
      for (const m of await b.js(PROBE)) console.log('注意 ' + m);
      const r = o.sel ? await b.js(`(()=>{const e=document.querySelector(${JSON.stringify(o.sel)});if(!e)return null;const r=e.getBoundingClientRect();return{x:Math.max(0,r.left+scrollX-8),y:Math.max(0,r.top+scrollY-8),width:r.width+16,height:r.height+16}})()`)
        : o.full ? await b.js(`({x:0,y:0,width:Math.max(innerWidth,document.documentElement.scrollWidth),height:document.documentElement.scrollHeight})`) : null;
      if (o.sel && !r) throw new Error('沒有元素 ' + o.sel);
      await b.shot(out, r);
    });
    return;
  }
  if (cmd === 'audit') {
    const o = parse(rest, { width: 390, height: 900, theme: 'light' }); let n = 0;
    await browser(async b => {
      for (const p of o._) {
        await b.open(toUrl(p), o);
        const seen = new Map(), look = async tag => { for (const m of await b.js(PROBE)) if (!seen.has(m)) seen.set(m, tag); };
        await look('開啟時');
        const steps = await b.js(`(()=>{try{return typeof D==='object'&&D&&D.steps?D.steps.length:0}catch{return 0}})()`);
        for (let i = 1; i < steps; i++) { await b.js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`); await look('第 ' + (i + 1) + ' 步'); }
        console.log(`${p}: ${seen.size} 個問題${steps ? `（看了 ${steps} 步）` : ''}`); n += seen.size;
        for (const [m, t] of seen) console.log(`  [${t}] ${m}`);
      }
    });
    process.exitCode = n ? 1 : 0; return;
  }
  if (cmd === 'swipe') {
    const o = parse(rest, { width: 390, height: 900, theme: 'light' }), all = []; if (!o._.length) throw new Error('用法：shot.js swipe <頁面.html…>');
    await browser(async b => { for (const p of o._) { await b.open(toUrl(p), o); const worst = new Map(), bad = f => f.lost.length * 1000 + f.off.length / f.texts;
      const tabs = await b.js(`Math.max(1,...[...document.querySelectorAll('figure')].map(f=>f.querySelectorAll('.tabs button').length))`);
      for (let i = 0; i < tabs; i++) {
        if (i) await b.js(`document.querySelectorAll('figure').forEach(f=>f.querySelectorAll('.tabs button')[${i}]?.click())`);
        for (const f of await b.js(SWIPE)) if (!worst.has(f.id) || bad(f) > bad(worst.get(f.id))) worst.set(f.id, f);
      }
      for (const f of worst.values()) all.push({ page: p, ...f }); } });
    all.sort((a, b) => b.lost.length - a.lost.length || b.off.length / b.texts - a.off.length / a.texts);
    for (const f of all) console.log(`${f.lost.length ? '✗' : '－'} ${f.page}#${f.id}：可視 ${f.view}／圖寬 ${f.width}，${f.texts} 段字裡要滑才看得到 ${f.off.length}、被邊界切開 ${f.cut.length}${f.hint ? '' : '，沒有滑動提示'}${f.lost.length ? `，滑到底也看不到：${f.lost.join('、')}` : ''}`);
    const lost = all.filter(f => f.lost.length).length; console.log(`${o._.length} 頁，${all.length} 張圖要左右滑，${all.filter(f => !f.hint).length} 張沒有提示，${lost} 張有滑到底也看不到的字`);
    if (o.json) fs.writeFileSync(o.json, JSON.stringify(all, null, 1));
    process.exitCode = lost ? 1 : 0; return;
  }
  console.error(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 15).map(l => l.replace(/^\/\/ ?/, '')).join('\n')); process.exitCode = 2;
}
if (require.main === module) main().catch(e => { console.error(e.message || e); process.exitCode = 1; });
module.exports = { browser, CHROME }; // tutor/test/browser.test.js 也用同一個入口開 Chrome
