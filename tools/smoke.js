#!/usr/bin/env node
// 部署後檢查線上的網站。只送 GET，不寫資料。
//   node tools/smoke.js <網址> [--dist dist] [--wait 180]    和 dist/ 逐檔比對，再檢查標頭、API、內部檔案，用 Chrome 開 4 種頁面
//   node tools/smoke.js <網址> --pages                       GitHub Pages：和 repo 裡的檔案比對，網址有路徑前綴
// 部署後約 1 分鐘邊緣節點會新舊交錯，所以要連續 3 輪都對才算過；--wait 是最多等幾秒。
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { browser, CHROME } = require('./shot');
const { walk } = require('./build-site');

const REPO = path.join(__dirname, '..'), ROUNDS = 3, GAP = 5000;
const LESSON = 'codestory/01-overview/01-where-it-runs', VIZ = 'codeviz/02-data-structures/intro';
const sleep = ms => new Promise(r => setTimeout(r, ms)), sha = b => crypto.createHash('sha256').update(b).digest('hex');

/** 做完全部，同時最多 12 個 */
async function each(list, f) { const q = [...list]; await Promise.all(Array.from({ length: 12 }, async () => { while (q.length) await f(q.shift()); })); }
const clean = f => f.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '');

async function round(base, { pages, dist }) {
  const bad = [], get = async p => { const r = await fetch(new URL(p, base), { redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(20000) }); return { status: r.status, h: k => r.headers.get(k), body: Buffer.from(await r.arrayBuffer()) }; };
  const safe = async (p, f) => { try { await f(await get(p)); } catch (e) { bad.push(`${p || '/'}：${e.cause?.code || e.message}`); } };
  const files = pages ? ['codestory/index.html', `${LESSON}.html`, `${VIZ}.html`, ...['quiz.js', 'progress.js', 'quiz.css'].map(f => `tutor/web/${f}`)] : walk(dist).filter(f => !['_headers', '404.html'].includes(f));
  await each(files, f => { const p = pages ? f : clean(f); return safe(p, r => { if (r.status !== 200) bad.push(`${p || '/'} 回 ${r.status}`); else if (sha(r.body) !== sha(fs.readFileSync(path.join(pages ? REPO : dist, f)))) bad.push(`${p || '/'} 和本機的內容不同`); }); });
  await each(['.env', '.ai/RECORD.md', 'nope-smoke', ...(pages ? [] : ['pm/BRIEF.md', 'worker/app.mjs', 'wrangler.jsonc'])], p => safe(p, r => { if (r.status !== 404) bad.push(`${p} 回 ${r.status}，應該是 404`); }));
  if (!pages) {
    // 登入視窗在設定頁開，麥克風在教材頁用，所以這兩頁也要看
    for (const p of ['', 'settings', LESSON]) await safe(p, r => { for (const [k, v] of [['cross-origin-opener-policy', 'same-origin-allow-popups'], ['permissions-policy', 'microphone=(self), camera=(), geolocation=()']]) if (r.h(k) !== v) bad.push(`${p || '首頁'} 的 ${k} 是 ${r.h(k)}，應該是 ${v}`); });
    await safe('', r => { for (const [k, v] of [['strict-transport-security', 'max-age=31536000'], ['x-content-type-options', 'nosniff'], ['cache-control', 'public, max-age=0, must-revalidate']]) if (r.h(k) !== v) bad.push(`首頁的 ${k} 是 ${r.h(k)}，應該是 ${v}`); if (!/frame-ancestors 'none'/.test(r.h('content-security-policy'))) bad.push('首頁沒有 frame-ancestors'); });
    await safe('tutor/web/quiz.js', r => { if (r.h('cache-control') !== 'public, max-age=600') bad.push(`quiz.js 的 cache-control 是 ${r.h('cache-control')}`); });
    await safe('api/stats', r => { let j; try { j = JSON.parse(r.body); } catch { /* 下面一起報 */ } if (r.status !== 200 || !j?.lessons || typeof j.lessons !== 'object') bad.push(`/api/stats 回 ${r.status}，不是人數`); });
  }
  return { bad, count: files.length };
}

/** script 錯誤、CSP、載入失敗。先設成「不要算我」，開頁面不會送出人數 */
async function open(base, pages) {
  const bad = [];
  await browser(async b => {
    await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('study-count','{"consent":"no"}');localStorage.setItem('tutor:tour','1');window.__bad=[];addEventListener('securitypolicyviolation',e=>__bad.push('CSP 擋掉 '+e.blockedURI),true);addEventListener('error',e=>__bad.push(e.message||'載入失敗 '+(e.target.src||e.target.href)),true);addEventListener('unhandledrejection',e=>__bad.push('未處理的錯誤 '+(e.reason&&e.reason.message||e.reason)))` });
    for (const [p, want] of pages ? [['codestory/', '[data-tp-top]'], [`${LESSON}.html`, '.tq'], [`${VIZ}.html`, 'svg']] : [['', '[data-ch] .tp-n'], [LESSON, '.tq'], [VIZ, 'svg'], ['settings', '#rank-box *']]) {
      try {
        await b.open(new URL(p, base).href, { width: 1280, theme: 'light' });
        let ok = false; for (let i = 0; i < 100 && !(ok = await b.js(`!!document.querySelector(${JSON.stringify(want)})`)); i++) await sleep(100);
        if (!ok) bad.push(`${p || '/'} 沒有出現 ${want}`);
        bad.push(...(await b.js('__bad')).map(x => `${p || '/'}：${x}`));
      } catch (e) { bad.push(`${p || '/'}：${e.message}`); }
    }
  });
  return bad;
}

async function main(argv) {
  const opt = (k, d) => { const i = argv.indexOf(k); return i < 0 ? d : argv[i + 1]; }, pages = argv.includes('--pages'), wait = Number(opt('--wait', 180)) * 1000, dist = path.resolve(opt('--dist', path.join(REPO, 'dist')));
  if (!/^https?:\/\//.test(argv[0] || '') || !(wait >= 0)) throw new Error('用法：node tools/smoke.js <網址> [--dist 資料夾] [--wait 秒] [--pages]');
  if (!pages && !fs.existsSync(path.join(dist, 'index.html'))) throw new Error(`${dist} 沒有建置結果`);
  if (!fs.existsSync(CHROME)) throw new Error(`找不到 Chrome（${CHROME}）`);
  const base = argv[0].replace(/\/*$/, '/'), end = Date.now() + wait; let good = 0, last;
  for (let n = 1; good < ROUNDS; n++) {
    last = await round(base, { pages, dist }); good = last.bad.length ? 0 : good + 1;
    console.log(`第 ${n} 輪：${last.count} 個檔案，${last.bad.length} 個問題`);
    if (good >= ROUNDS) break;
    if (last.bad.length && Date.now() + GAP > end) break;
    await sleep(GAP);
  }
  const bad = [...last.bad, ...await open(base, pages)];
  bad.slice(0, 30).forEach(x => console.log(`  ${x}`)); if (bad.length > 30) console.log(`  …共 ${bad.length} 項`);
  console.log(bad.length ? `✗ ${base} 有 ${bad.length} 個問題。回滾步驟見 site/README.md` : `✓ ${base} 正常`);
  if (bad.length) process.exitCode = 1;
}
main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
