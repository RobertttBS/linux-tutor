#!/usr/bin/env node
// 把審過的題庫和學習進度加進 code-story 建置好的頁面。可以重複執行。
//   node tutor/inject.js                    全部章節
//   node tutor/inject.js --id 2-1           只處理一回（目錄頁和全書頁會跟著更新）
//   node tutor/inject.js --chapter 2        只處理一章
//   node tutor/inject.js --remove           完全還原，並刪掉 codestory/index.html
// 沒有審過、或審過之後又改過的題庫不會加進頁面；頁面上舊的題目也會拿掉。
'use strict';
const fs = require('fs');
const path = require('path');
const { REPO } = require('./lib/page');
const { STATES, loadBank, checkById, lessonNo, pageIds, pageOf, resolveLesson, reviewOf } = require('./lib/bank');

const BEGIN = '<!-- tutor:begin（由 tutor/inject.js 產生，不要手改） -->';
const END = '<!-- tutor:end -->';
const RE = /<!-- tutor:begin[^\n]*-->\n[\s\S]*?<!-- tutor:end -->\n/;
const WHOLE = 'codestory/index.html';

// JSON 放進 <script> 時，要擋掉 </script> 和 <!--
const safeJson = o => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const read = (rel, repo) => fs.readFileSync(path.join(repo, rel), 'utf8');

const slim = ({ evidence, ...q }) => q;
const wrap = (page, data, scripts) => {
  const up = '../'.repeat(page.split('/').length - 1);
  return `${BEGIN}
<link rel="stylesheet" href="${up}tutor/web/quiz.css">
<script>${data}</script>
${scripts.map(s => `<script src="${up}tutor/web/${s}" data-root="${up}"></script>`).join('\n')}
${END}
`;
};
function block(bank) {
  const data = { id: bank.id, sections: bank.sections.map(({ n, title, probe, confirm, reteach, deeper }) => ({ n, title, probe: slim(probe), confirm: confirm.map(slim), reteach, deeper })) };
  return wrap(bank.page, `window.TUTOR_BANK = ${safeJson(data)};`, ['progress.js', 'quiz.js']);
}

const without = html => html.replace(RE, '');
function insert(html, text, page) {
  const clean = without(html);
  const i = clean.lastIndexOf('</body>');
  if (i < 0) throw new Error(`${page} 沒有 </body>`);
  return clean.slice(0, i) + text + clean.slice(i);
}
const withBank = (html, bank) => insert(html, block(bank), bank.page);

function pageState(id, repo = REPO) {
  const html = read(pageOf(id), repo);
  if (!RE.test(html)) return 'missing';
  try { return withBank(html, loadBank(id, repo)) === html ? 'current' : 'stale'; } catch (e) { return 'stale'; }
}

/** 真的看得到題目的回：審過，而且頁面裡有題庫 */
function liveLessons(repo) {
  return pageIds(repo).filter(id => reviewOf(id, repo).state === 'passed' && RE.test(read(pageOf(id), repo))).map(id => {
    const { title, sections } = loadBank(id, repo);
    return { id, ...lessonNo(id), title, page: pageOf(id), sections: sections.length };
  });
}

const chapterPage = dir => `codestory/${dir}/index.html`;
/** 一章的目錄頁應該長怎樣；這一章沒有題目就是沒加過東西的原樣 */
function chapterIndex(dir, lessons, repo = REPO) {
  const page = chapterPage(dir), html = read(page, repo);
  const mine = lessons.filter(l => l.id.startsWith(`${dir}/`));
  return mine.length ? insert(html, wrap(page, `window.TUTOR_INDEX = ${safeJson({ lessons: mine })};`, ['progress.js']), page) : without(html);
}

/** 顏色只有一份，在 code-story 的樣板裡 */
function tokens(repo) {
  const m = read('tools/code-story/assets/story.template.html', repo).match(/^:root\{[\s\S]*?(?=^\*\{box-sizing)/m);
  if (!m || !m[0].includes('data-theme="dark"')) throw new Error('story.template.html 找不到 :root 顏色區塊，樣板的寫法可能改了');
  return m[0];
}

function wholePage(lessons, repo = REPO) {
  const ids = pageIds(repo);
  const chapters = [...new Set(ids.map(id => id.split('/')[0]))].map(dir => {
    const series = JSON.parse(read(`codestory/${dir}/series.json`, repo));
    const mine = ids.filter(id => id.startsWith(`${dir}/`)).map(id => ({ id, ...lessonNo(id) }));
    return { dir, ch: mine[0].ch, title: series.title.replace(/^Ch\d+\s*/, ''), lessons: mine.map(l => ({ ...l, title: (series.chapters.find(c => c.n === l.no) || { title: l.id }).title })) };
  });
  return `<!doctype html>
<html lang="zh-Hant">
<head>
${BEGIN}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>全書學習進度</title>
<script>try { const t = localStorage.getItem('cs-theme'); if (t) document.documentElement.dataset.theme = t; } catch (e) {}</script>
<link rel="stylesheet" href="../tutor/web/quiz.css">
<style>
${tokens(repo)}*{box-sizing:border-box}
html{color-scheme:light dark} html[data-theme=light]{color-scheme:light} html[data-theme=dark]{color-scheme:dark}
body{margin:0;background:var(--bg);color:var(--ink);overflow-wrap:anywhere;font:16px/1.7 "Segoe UI","Microsoft JhengHei","PingFang TC",system-ui,sans-serif}
a{color:var(--accent)} a:focus-visible,button:focus-visible,summary:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.top{position:sticky;top:0;z-index:5;display:flex;gap:4px 16px;align-items:center;padding:4px 16px;background:var(--panel);border-bottom:1px solid var(--line)}
.top a,.top button{display:inline-flex;align-items:center;min-height:40px;font-size:14px;text-decoration:none}
.top a:first-child{margin-right:auto} .top a[aria-current]{color:var(--ink);font-weight:700} html:not([data-tutor=static]) .site-only{display:none}
.top button{padding:0 14px;border:1px solid var(--line);border-radius:999px;background:transparent;color:var(--ink2);font-family:inherit;cursor:pointer}
main{max-width:1000px;margin:0 auto;padding:24px 16px 80px}
h1{margin:0;font-size:28px;line-height:1.3}
.jump{display:flex;flex-wrap:wrap;gap:6px;margin-top:16px}
.jump a{display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:40px;border:1px solid var(--line);border-radius:8px;background:var(--panel);font-size:14px;text-decoration:none}
.jump a:hover{border-color:var(--accent)}
.c{margin-top:16px;padding:12px 20px;border:1px solid var(--line);border-radius:12px;background:var(--panel);scroll-margin-top:64px}
.c h2{margin:0;font-size:18px;line-height:1.5}
.c h2 a,.c li a{display:flex;align-items:center;gap:10px;min-height:40px;color:var(--ink);text-decoration:none}
.c h2 a:hover,.c li a:hover{color:var(--accent)}
.c h2{display:flex;gap:8px;align-items:center} .c h2 a{flex:1;min-width:0}
.tg{display:none;flex:none;align-items:center;gap:6px;min-height:40px;padding:0 12px;border:1px solid var(--line);border-radius:999px;background:transparent;color:var(--ink2);font:inherit;font-size:14px;cursor:pointer}
.tg::after{content:"";width:7px;height:7px;border:solid;border-width:0 2px 2px 0;transform:translateY(-2px) rotate(45deg)} .tg[aria-expanded=true]::after{transform:translateY(2px) rotate(225deg)}
.c .no{flex:none;min-width:36px;color:var(--accent);font-size:14px;font-weight:700}
.c .tp-row{margin-top:0}
.c ul{margin:8px 0 0;padding:0;list-style:none;border-top:1px solid var(--line)}
.c li{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:0 16px;align-items:center}
.c li+li{border-top:1px solid var(--line)}
@media(max-width:760px){h1{font-size:24px} .c{padding:12px 14px} .c li{grid-template-columns:minmax(0,1fr);padding:4px 0 8px} .c li .tp-row{padding-left:46px}}
/* 手機上 150 回太長，只展開目前這一章 */
@media screen and (max-width:760px){.tg{display:inline-flex} .c.shut ul{display:none}}
@media print{.top,.jump,.tg{display:none} body{background:#fff} :root,:root[data-theme="dark"],:root:not([data-theme="light"])${tokens(repo).match(/\{[^}]*\}/)[0]}}
</style>
</head>
<body>
<nav class="top" aria-label="網站"><a id="home" href="../">首頁</a><a href="index.html" aria-current="page">進度</a><a class="site-only" href="../settings.html">設定</a><button id="theme" type="button" title="切換深淺色">主題</button></nav>
<main>
<h1>全書學習進度</h1>
<div data-tp-top></div>
<nav class="jump" aria-label="跳到某一章">${chapters.map(c => `<a href="#ch${c.ch}">Ch${c.ch}</a>`).join('')}</nav>
${chapters.map(c => `<section class="c" id="ch${c.ch}">
<h2><a href="${esc(c.dir)}/index.html"><span class="no">Ch${c.ch}</span><span>${esc(c.title)}</span></a><button type="button" class="tg" aria-expanded="true" aria-controls="ul${c.ch}" aria-label="Ch${c.ch} 的 ${c.lessons.length} 回">${c.lessons.length} 回</button></h2>
<div class="tp-row" data-tp-ch="${c.ch}"></div>
<ul id="ul${c.ch}">
${c.lessons.map(l => `<li><a href="${esc(l.id)}.html"><span class="no">${l.ch}-${l.no}</span><span>${esc(l.title)}</span></a><div class="tp-row" data-tp-id="${esc(l.id)}"></div></li>`).join('\n')}
</ul>
</section>`).join('\n')}
</main>
<script>
// 本機服務的 / 是 API key 版的選課頁，不是首頁
if (document.documentElement.dataset.tutor !== 'static' && ['localhost', '127.0.0.1'].includes(location.hostname)) document.getElementById('home').style.visibility = 'hidden';
document.getElementById('theme').onclick = () => {
  const root = document.documentElement;
  const dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
  try { localStorage.setItem('cs-theme', root.dataset.theme); } catch (e) {}
};
window.TUTOR_INDEX = ${safeJson({ whole: true, lessons })};
</script>
<script src="../tutor/web/progress.js" data-root="../"></script>
<script>
// 手機上每章預設收合，只展開目前這一章。讀者自己開關過之後就不再自動換
(() => {
  const open = (s, on) => { s.classList.toggle('shut', !on); s.querySelector('.tg').setAttribute('aria-expanded', String(on)); };
  const all = [...document.querySelectorAll('.c')], byHash = h => all.find(s => '#' + s.id === h);
  let mine = false;
  const auto = () => { if (mine) return; const now = byHash(location.hash) || byHash('#ch' + TutorProgress.nextChapter()); all.forEach(s => open(s, s === now)); };
  all.forEach(s => s.querySelector('.tg').addEventListener('click', () => { mine = true; open(s, s.classList.contains('shut')); }));
  document.querySelector('.jump').addEventListener('click', ev => { const s = ev.target.closest('a') && byHash(ev.target.closest('a').hash); if (s) { mine = true; open(s, true); } });
  TutorProgress.onChange(auto); auto();
  byHash(location.hash)?.scrollIntoView(); // 收合之後位置變了
})();
</script>
${END}
</body>
</html>
`;
}

/** 目錄頁和全書頁和現在的題庫對不上的，回傳頁面路徑。only 是章的資料夾，不給就連全書頁一起看 */
function staleIndexes(only, repo = REPO) {
  const lessons = liveLessons(repo);
  const dirs = [...new Set(pageIds(repo).map(id => id.split('/')[0]))].filter(d => !only || d === only);
  const bad = dirs.map(chapterPage).filter((p, i) => chapterIndex(dirs[i], lessons, repo) !== read(p, repo));
  if (!only && (!fs.existsSync(path.join(repo, WHOLE)) || read(WHOLE, repo) !== wholePage(lessons, repo))) bad.push(WHOLE);
  return bad;
}

function parse(args) {
  const o = { remove: false, id: null, chapter: null };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--remove') o.remove = true;
    else if (args[i] === '--id' || args[i] === '--chapter') {
      const v = args[++i], key = args[i - 1].slice(2);
      if (!v || v.startsWith('--')) throw new Error(`--${key} 後面要接${key === 'id' ? '回，例如 2-1' : '章號，例如 2'}`);
      o[key] = v;
    } else throw new Error(`不認得的參數 ${args[i]}`);
  }
  if (o.id && o.chapter) throw new Error('--id 和 --chapter 只能擇一');
  return o;
}

/** 這次要處理的回。--id 也接受還沒有題庫的回（要能拿掉舊題目） */
function scope({ id, chapter }, repo = REPO) {
  const all = pageIds(repo);
  if (chapter) {
    const r = resolveLesson(chapter, repo);
    if (r.chapter == null) throw new Error(r.error || `「${chapter}」不是章號，例如 2`);
    return all.filter(x => lessonNo(x).ch === r.chapter);
  }
  if (!id) return all;
  const m = id.match(/^(\d+)-(\d+)$/);
  const hit = all.filter(x => x === id || (m && lessonNo(x).ch === +m[1] && lessonNo(x).no === +m[2]));
  if (!hit.length) throw new Error(`沒有「${id}」這一回`);
  return hit;
}

function main(args) {
  const opt = parse(args), whole = !opt.id && !opt.chapter;
  // 測試的暫存 repo 用 symlink 指到真的教材，不能從那裡寫回來
  if (fs.lstatSync(path.join(REPO, 'codestory')).isSymbolicLink()) throw new Error('codestory 是 symlink，不寫入');
  const ids = scope(opt);
  const count = { passed: 0, unreviewed: 0, changed: 0, missing: 0 };
  let fail = 0, wrote = 0;
  const write = (rel, next, old, what) => {
    if (next === old) return;
    fs.writeFileSync(path.join(REPO, rel), next); wrote++;
    console.log(`✓ ${rel} ${what}`);
  };
  const failed = (rel, msgs) => { fail++; msgs.forEach(m => console.error(`  錯誤 ${m}`)); console.error(`✗ ${rel} 沒有加上題目`); };

  for (const id of ids) {
    const page = pageOf(id), html = read(page, REPO);
    if (opt.remove) { write(page, without(html), html, '已還原'); continue; }
    const { state } = reviewOf(id);
    count[state]++;
    let next = without(html);
    if (state === 'passed') {
      try {
        const err = checkById(id);
        if (err.length) failed(page, err); else next = withBank(html, loadBank(id));
      } catch (e) { failed(page, [e.message]); }
    } else if (state !== 'missing') console.log(`－ ${id} ${STATES[state]}，不加進頁面`);
    write(page, next, html, next === without(html) ? '已拿掉舊題目' : '已更新');
  }

  const lessons = opt.remove && whole ? [] : liveLessons(REPO);
  for (const dir of new Set(ids.map(id => id.split('/')[0]))) {
    const page = chapterPage(dir);
    try { write(page, chapterIndex(dir, lessons), read(page, REPO), '目錄頁已更新'); } catch (e) { failed(page, [e.message]); }
  }
  const file = path.join(REPO, WHOLE), old = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (old !== null && !old.includes(BEGIN)) failed(WHOLE, ['這個檔不是 inject.js 產生的，不覆寫也不刪除']);
  else if (!opt.remove || !whole) write(WHOLE, wholePage(lessons), old, '已更新');
  else if (old !== null) { fs.unlinkSync(file); wrote++; console.log(`✓ ${WHOLE} 已刪除`); }

  console.log(opt.remove ? `已還原，改了 ${wrote} 個檔案`
    : `${ids.length} 回：${Object.entries(count).map(([k, n]) => `${STATES[k]} ${n}`).join('、')}；改了 ${wrote} 個檔案${fail ? `；${fail} 個失敗` : ''}`);
  process.exitCode = fail ? 1 : 0;
}

if (require.main === module) { try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; } }
module.exports = { REPO, withBank, without, pageState, block, staleIndexes, scope, liveLessons, tokens };
