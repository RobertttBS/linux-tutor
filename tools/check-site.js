#!/usr/bin/env node
// 用真的 Chrome 打開 dist/ 的每一頁，檢查四件事：CSP 有沒有擋到頁面自己的東西、有沒有 script 錯誤、站內連結和錨點在不在、JS 和 CSS 有沒有帶同一個內容版本。
//   node tools/build-site.js && node tools/check-site.js
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { browser } = require('./shot');
const { serve, walk } = require('./build-site');

const DIST = path.join(__dirname, '..', 'dist'), PARTS = 4;
const WATCH = `window.__bad=[];addEventListener('securitypolicyviolation',e=>__bad.push('CSP 擋掉 '+e.violatedDirective+' '+(e.blockedURI||'')+' '+(e.sourceFile||'')+':'+e.lineNumber),true);
addEventListener('error',e=>__bad.push(e.message||'載入失敗 '+(e.target.src||e.target.href||'')),true);addEventListener('unhandledrejection',e=>__bad.push('未處理的錯誤 '+(e.reason&&e.reason.message||e.reason)));`;

async function part(k) {
  const pages = walk(DIST).filter(f => f.endsWith('.html')).filter((_, i) => i % PARTS === k), s = await serve(DIST), base = `http://localhost:${s.address().port}`, out = { pages: pages.length, bad: [], links: [] };
  await browser(async b => {
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: WATCH });
    for (const p of pages) {
      await b.open(`${base}/${p}`, { width: 1280, theme: 'light' });
      const r = await b.js(`({bad:__bad,ids:[...document.querySelectorAll('[id]')].map(e=>e.id),links:[...new Set([...document.querySelectorAll('a[href]')].map(a=>a.href))].filter(h=>h.startsWith(location.origin)).map(h=>h.slice(location.origin.length)),ready:!document.querySelector('script[src*="/quiz.js"]')||!!document.querySelector('.tq'),assets:performance.getEntriesByType('resource').map(e=>new URL(e.name)).filter(u=>u.origin===location.origin&&/\\.(m?js|css)$/.test(u.pathname)).map(u=>u.pathname+u.search)})`);
      out.bad.push(...r.bad.map(x => `${p}：${x}`)); if (!r.ready) out.bad.push(`${p}：沒有出現題目`);
      const old = [...new Set(r.assets)].filter(u => !/\?v=\w+$/.test(u)), paths = [...new Set(r.assets)].map(u => u.split('?')[0]);
      out.bad.push(...old.map(u => `${p}：${u} 沒有內容版本`), ...paths.filter((x, i) => paths.indexOf(x) !== i).map(x => `${p}：${x} 用兩種網址載入了兩次`));
      out.links.push([p, r.links, r.ids]);
    }
  });
  s.close(); process.stdout.write(JSON.stringify(out));
}
async function main() {
  const runs = await Promise.all(Array.from({ length: PARTS }, (_, k) => new Promise((ok, no) => {
    const c = spawn(process.execPath, [__filename, '--part', String(k)], { stdio: ['ignore', 'pipe', 'inherit'] }); let s = '';
    c.stdout.on('data', d => { s += d; }); c.on('close', code => (code ? no(new Error(`第 ${k + 1} 組中途失敗`)) : ok(JSON.parse(s))));
  })));
  const bad = runs.flatMap(r => r.bad), all = runs.flatMap(r => r.links), files = new Set(walk(DIST)), ids = new Map(all.map(([p, , i]) => [p, new Set(i)]));
  const steps = new Set([...fs.readFileSync(path.join(DIST, 'tutor/web/tour-steps.js'), 'utf8').matchAll(/\{ id: '([\w-]+)'/g)].map(m => `tour=${m[1]}`)); // #tour=<步驟> 是開導覽用的，不是頁內錨點
  for (const [p, links] of all) for (const l of links) {
    const u = new URL(l, 'http://x'), rel = decodeURIComponent(u.pathname).slice(1), hash = decodeURIComponent(u.hash.slice(1));
    const f = [rel, `${rel}.html`, `${rel}index.html`].find(x => files.has(x));
    if (!f) bad.push(`${p}：連結 ${l} 不存在`);
    else if (hash.startsWith('tour=')) { if (!steps.has(hash)) bad.push(`${p}：導覽沒有 #${hash} 這一步`); }
    else if (hash && ids.has(f) && !ids.get(f).has(hash) && f.startsWith('codestory/')) bad.push(`${p}：${f} 沒有 #${hash}`);
  }
  const n = runs.reduce((a, r) => a + r.pages, 0);
  console.log(`${n} 頁，${all.reduce((a, x) => a + x[1].length, 0)} 個站內連結，${bad.length} 個問題`);
  bad.slice(0, 40).forEach(x => console.log(`  ${x}`));
  if (bad.length || !n) process.exitCode = 1;
}
(process.argv[2] === '--part' ? part(+process.argv[3]) : main()).catch(e => { console.error(e.message); process.exitCode = 1; });
