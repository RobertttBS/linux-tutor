#!/usr/bin/env node
// 產生 Cloudflare Workers Static Assets 用的 dist/。只複製白名單裡的檔案，最後再檢查一次。
//   node tools/build-site.js           產生 dist/
//   node tools/build-site.js --serve   產生後在本機預覽（埠 4180，套用 _headers）。沒有人數和排名，那要用 wrangler dev
//   node tools/build-site.js --lessons 新增或改名一回之後，更新 worker/lessons.mjs
// 不改 codestory/、codeviz/、tutor/ 的任何檔案，也不部署。
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawnSync } = require('child_process');
const { REPO, liveLessons, tokens } = require('../tutor/inject');
const { GEMINI } = require('../tutor/web/core/course.mjs');

// 來源資料夾 → 可以發佈的副檔名。這裡沒列的一律不發佈
const ALLOW = [['codestory', /\.html$/], ['codeviz', /\.html$/], ['tutor/web', /\.(js|mjs|css)$/]];
const LEGAL = ['LICENSE', 'LICENSES/MIT', 'LICENSES/GPL-2.0', 'LICENSES/CC-BY-SA-4.0', 'LICENSES/OFL-1.1'];
/** 視覺風格：每一頁多載入一個樣式檔，HTML 和程式都不變。只有網站版有，media="screen" 讓列印維持原樣。設成 '' 就回到原本的樣子 */
const SKIN = 'metro';
const SKIN_FILE = /^[\w-]+\.(css|svg|woff2)$/;
const PAGES = { 'index.html': ['Linux 核心導讀', 'home'], 'settings.html': ['設定', 'settings'], 'privacy.html': ['隱私說明', 'privacy'], '404.html': ['找不到這一頁', '404'] };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const safeJson = o => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

function walk(root, dir = '') {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(e => {
    const rel = path.posix.join(dir, e.name);
    if (e.isSymbolicLink()) throw new Error(`${path.join(root, rel)} 是 symlink，不發佈`);
    return e.isDirectory() ? walk(root, rel) : [rel];
  });
}

/** 沒有加進 git 的檔案可能是草稿或個人資料，不能跟著發佈 */
function tracked() {
  const r = spawnSync('git', ['ls-files', '-z', '--', ...ALLOW.map(a => a[0]), 'tutor/bank', 'site'], { cwd: REPO, encoding: 'utf8', maxBuffer: 1e8 });
  if (r.status !== 0) throw new Error(`讀不到 git 的檔案清單：${r.stderr || r.error}`);
  return new Set(r.stdout.split('\0'));
}

/** 頁面用得到的連線對象。沒有列的，瀏覽器會擋掉 */
function csp(html, kind, site) {
  const gemini = site.gemini || GEMINI, drive = site.driveBase || 'https://www.googleapis.com';
  const gis = site.gisSrc || 'https://accounts.google.com/gsi/client';
  const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(m => !/\ssrc\s*=/i.test(m[1]))
    .map(m => `'sha256-${crypto.createHash('sha256').update(m[2]).digest('base64')}'`);
  const connect = { plain: [], lesson: [gemini.httpBase, gemini.wsBase, drive], settings: [drive, 'https://accounts.google.com/gsi/'] }[kind];
  return [
    "default-src 'none'",
    `script-src 'self'${[...new Set(inline)].map(h => ` ${h}`).join('')}${kind === 'settings' ? ` ${gis}` : ''}`,
    `style-src 'self' 'unsafe-inline'${kind === 'settings' ? ' https://accounts.google.com/gsi/style' : ''}`,
    "img-src 'self' data:", "font-src 'self'",
    `connect-src 'self'${connect.map(c => ` ${c}`).join('')}`,
    ...(kind === 'settings' ? ['frame-src https://accounts.google.com/gsi/'] : []),
    "base-uri 'none'", "form-action 'self'",
  ].join('; ');
}

/** 站內連結改用正式網址。Cloudflare 會把 .html 轉到沒有副檔名的網址，先改好就少一次來回。頁面資料裡的 href 也改，page 是比對用的，不改 */
const cleanLinks = s => s.replace(/(\bhref(?:=|"\s*:\s*)\\?")([^"\\:?#]*)\.html(?=[\\"?#])/g, (_, a, p) => a + (/(^|\/)index$/.test(p) ? p.slice(0, -5) || './' : p));

/** 標成網站版，並加上這一頁的 CSP */
function finish(html, kind, site, rel) {
  const once = (s, re, to) => { if (!re.test(s)) throw new Error(`${rel} 找不到 ${re}，頁面樣板可能改了`); return s.replace(re, to); };
  const dressed = SKIN ? once(html, /<\/head>/, `<link rel="stylesheet" href="/site/skins/${SKIN}/skin.css" media="screen">\n</head>`) : html;
  const out = once(cleanLinks(dressed), /<html lang="zh-Hant"/, '<html lang="zh-Hant" data-tutor="static"');
  return once(out, /<meta charset="utf-8">/i, m => `${m}\n<meta http-equiv="Content-Security-Policy" content="${esc(csp(out, kind, site))}">\n<link rel="icon" href="data:,">`); // 沒有圖示時，瀏覽器會自己去要 /favicon.ico，每次都用掉一次 Worker 的額度
}

/** 使用導覽（tutor/web/tour.js）：放在首頁和教材頁最後。圖解、設定和隱私說明沒有 */
const TOUR = first => `<script src="/tutor/web/tour-steps.js"></script>\n<script src="/tutor/web/tour.js" data-key="tutor:tour" data-home="/" data-first="/${first.replace(/\.html$/, '')}"></script>`;
const beforeEnd = (html, tag) => { const i = html.lastIndexOf('</body>'); return `${html.slice(0, i)}${tag}\n${html.slice(i)}`; };

/** 每堂課的人數和排名（tutor/web/stats-site.mjs）：放在首頁、進度、設定和教材頁。totals 是算「上完了沒」要的節數 */
const STATS = totals => `<link rel="stylesheet" href="/tutor/web/stats.css">\n<link rel="stylesheet" href="/tutor/web/stats-site.css">${totals ? `\n<script>window.TUTOR_LESSONS = ${safeJson(totals)};</script>` : ''}\n<script type="module" src="/tutor/web/stats-site.mjs"></script>`;
const totalsOf = lessons => STATS(Object.fromEntries(lessons.map(l => [l.id, l.sections])));
/**
 * JS 和 CSS 的網址都加上內容版本（?v=…）。瀏覽器會留這些檔 10 分鐘（site/_headers），不加的話，部署後會用新的 HTML 配舊的模組，少一個 export 就整頁失效。
 * 全部共用一個版本，同一個模組才不會用兩種網址載入兩次。只改 dist/，GitHub Pages 用的原檔不變。
 */
const ASSET = /^(tutor\/web|site)\/.+\.(m?js|css)$/;
/** 引用的寫法：HTML 標籤，以及程式裡引號包住的 './x.mjs'、'../core/x.mjs'、'tutor/web/x.mjs' */
const TAG_REF = /(<(?:script|link)\b[^>]*?\s(?:src|href)=")((?:[./]*\/)?(?:tutor\/web|site)\/[\w/-]+\.(?:m?js|css))(\?v=\w+)?(?=")/g;
const CODE_REF = /(['"`])((?:\.\.?\/|\/?tutor\/web\/)[\w./-]*\.(?:m?js|css))(\?v=\w+)?(?=\1)/g;
/** 風格的樣式檔引用的圖和字型 */
const CSS_REF = /(url\()([\w-]+\.(?:svg|woff2))(\?v=\w+)?(?=\))/g, isSkin = f => f.startsWith('site/skins/');
const refs = f => (f.endsWith('.html') ? TAG_REF : /\.m?js$/.test(f) && ASSET.test(f) ? CODE_REF : isSkin(f) && f.endsWith('.css') ? CSS_REF : null);
function versioned(dir) {
  const files = walk(dir).sort(), read = f => fs.readFileSync(path.join(dir, f), 'utf8'), sum = crypto.createHash('sha256');
  for (const f of files.filter(f => ASSET.test(f) || isSkin(f))) sum.update(`${f}\0`).update(fs.readFileSync(path.join(dir, f))).update('\0');
  const v = `?v=${sum.digest('hex').slice(0, 12)}`;
  for (const f of files) { const re = refs(f); if (re) { const old = read(f), text = old.replace(re, `$1$2${v}`); if (text !== old) fs.writeFileSync(path.join(dir, f), text); } }
}

const LESSONS_FILE = path.join(REPO, 'worker', 'lessons.mjs');
/** 伺服器只收這份清單裡的回，免得資料庫被塞進別的東西 */
const lessonsModule = lessons => `// 由 node tools/build-site.js --lessons 產生，不要手改\nexport default ${JSON.stringify(lessons.map(l => l.id), null, 1)};\n`;

const NAV = [['/', '首頁', 'home'], ['/codestory/index.html', '進度', ''], ['/settings.html', '設定', 'settings']];
function shell(name, title, body, lessons) {
  const scripts = { home: `<script>window.TUTOR_INDEX = ${safeJson({ whole: true, lessons })};</script>\n<script src="/tutor/web/progress.js" data-root="./"></script>\n<script>document.querySelector('[data-ch="' + window.TutorProgress.nextChapter() + '"]')?.setAttribute("open", "");</script>\n${TOUR(lessons[0].page)}\n<script>window.TutorTour.auto();</script>\n${totalsOf(lessons)}`,
    settings: '<script src="/tutor/web/progress.js" data-root="./"></script>\n<script type="module" src="/tutor/web/static/settings.mjs"></script>\n' + totalsOf(lessons) }[name] || '';
  return `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${name === 'home' ? title : `${title}｜Linux 核心導讀`}</title>
<script src="/site/theme.js"></script>
<link rel="stylesheet" href="/tutor/web/quiz.css">
<link rel="stylesheet" href="/site/site.css">
</head>
<body>
<nav class="top" aria-label="網站">${NAV.map(([href, text, n]) => `<a href="${href}"${n === name ? ' aria-current="page"' : ''}>${text}</a>${name === 'home' && n === 'home' ? '<a href="#tour=start" data-tour="start">使用導覽</a>' : ''}`).join('')}<button id="theme" type="button" title="切換深淺色">主題</button></nav>
<main>
${body.trim()}
</main>
<footer>教材與題庫 CC BY-SA 4.0，工具程式與網站外殼 MIT，引用的 Linux kernel 原始碼 GPL-2.0，版權屬原作者。<a href="/privacy.html">隱私說明</a>、<a href="/LICENSE">授權範圍</a>、<a href="https://github.com/RobertttBS/linux-tutor" rel="noopener noreferrer">原始碼</a>。本網站為非官方教學筆記，與 Linux Foundation 無關；Linux 為 Linus Torvalds 之註冊商標。本網站也不是 Google 的官方網站。</footer>
${scripts}
</body>
</html>
`;
}

/** OUTLINE.md 的分部：{ 章號: '第一部：基礎' } */
function parts(outline) {
  const of = {}; let part = null;
  for (const l of outline.split('\n')) {
    if (/^## /.test(l)) part = l.match(/^## (第.+部：.+)$/)?.[1].trim() || null;
    const ch = l.match(/^### Ch(\d+)\b/); if (ch && part) of[ch[1]] = part;
  }
  return of;
}

function chapters(lessons) {
  const of = parts(fs.readFileSync(path.join(REPO, 'OUTLINE.md'), 'utf8')); let last = null;
  return [...new Set(lessons.map(l => l.id.split('/')[0]))].map(dir => {
    const { title, subtitle } = JSON.parse(fs.readFileSync(path.join(REPO, 'codestory', dir, 'series.json'), 'utf8')), ch = Number(dir.split('-')[0]);
    const viz = fs.existsSync(path.join(REPO, 'codeviz', dir, 'intro.html')) ? `<a href="/codeviz/${dir}/intro.html">逐步圖解</a>` : '', mine = lessons.filter(l => l.ch === ch);
    if (!of[ch]) throw new Error(`OUTLINE.md 找不到 Ch${ch} 屬於哪一部`);
    if (!subtitle) throw new Error(`codestory/${dir}/series.json 沒有 subtitle`);
    const head = of[ch] === last ? '' : `<li class="part"><h3>${esc(of[ch])}</h3></li>\n`; last = of[ch];
    return `${head}<li><details data-ch="${ch}"><summary><span class="no">Ch${ch}</span><span class="tt">${esc(title.replace(/^Ch\d+\s*/, ''))}</span><span class="n">${mine.length} 回</span><span class="sub">${esc(subtitle)}</span><span class="tp-row" data-tp-ch="${ch}"></span></summary>
<p class="more"><a href="/codestory/${dir}/index.html">本章簡介</a>${viz}</p>
<ul class="eps">${mine.map(l => `<li data-bank="${esc(l.id)}"><a href="/${esc(l.page)}"><span class="no">${l.ch}-${l.no}</span><span>${esc(l.title)}</span></a></li>`).join('')}</ul></details></li>`;
  }).join('\n');
}

/** 發佈前的最後檢查：只能有預期的檔案，內容不能有金鑰，站內連結都要找得到 */
function audit(out) {
  const files = walk(out), has = new Set(files), bad = [], versions = new Set();
  const okPath = /^(index|settings|privacy|404)\.html$|^_headers$|^LICENSE$|^LICENSES\/[\w.-]+$|^site\/(theme\.js|site\.css)$|^site\/skins\/[\w-]+\/[\w-]+\.(css|svg|woff2)$|^(codestory|codeviz)\/([\w-]+\/)?[\w-]+\.html$|^tutor\/web\/([\w-]+\/)*[\w-]+\.(js|mjs|css)$|^tutor\/bank\/[\w-]+\/[\w-]+\.json$/;
  const secret = [/AIza[\w-]{35}/, /\bAQ\.[\w-]{20,}/, /GOCSPX-[\w-]{20,}/, /ya29\.[\w-]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY/, /\bgh[pousr]_\w{36}/];
  for (const f of files) {
    if (!okPath.test(f)) bad.push(`${f} 不在可發佈的清單`);
    const file = path.join(out, f), text = fs.readFileSync(file, 'utf8');
    if (fs.statSync(file).size > 25 * 1024 * 1024) bad.push(`${f} 超過 Cloudflare 單檔 25 MiB`);
    for (const re of secret) if (re.test(text)) bad.push(`${f} 有像金鑰的字串（${re.source.slice(0, 12)}…）`);
    if (refs(f)) for (const [, , url, v] of text.matchAll(refs(f))) { if (v) versions.add(v); else bad.push(`${f} 引用的 ${url} 沒有內容版本，部署後會新舊混用`); }
    if (!f.endsWith('.html')) continue;
    // 只看寫在 HTML 裡的連結；由 script 產生的，由 tools/check-site.js 在瀏覽器裡查
    for (const [, url] of text.replace(/<script\b(?![^>]*\ssrc=)[\s\S]*?<\/script>/gi, '').matchAll(/\s(?:href|src)="([^"#?]+)/g)) {
      if (/^[a-z]+:/i.test(url)) continue;
      const to = path.posix.join('/', url.startsWith('/') ? '' : path.posix.dirname(f), url).slice(1);
      if (!has.has(to) && !has.has(`${to}.html`) && !has.has(path.posix.join(to, 'index.html'))) bad.push(`${f} 的連結 ${url} 不存在`);
    }
  }
  if (versions.size !== 1) bad.push(`JS 和 CSS 有 ${versions.size} 種內容版本，應該只有一種`);
  if (files.length > 20000) bad.push(`${files.length} 個檔案，超過免費方案的 20000`);
  if (bad.length) throw new Error(`不能發佈：\n${bad.slice(0, 20).join('\n')}${bad.length > 20 ? `\n…共 ${bad.length} 項` : ''}`);
  return files.length;
}

/** site：只給測試用，把連線對象換成本機的假服務 */
function build({ out = path.join(REPO, 'dist'), site = {} } = {}) {
  const lessons = liveLessons(REPO);
  if (!fs.existsSync(LESSONS_FILE) || fs.readFileSync(LESSONS_FILE, 'utf8') !== lessonsModule(lessons)) throw new Error('worker/lessons.mjs 是舊的，請執行 node tools/build-site.js --lessons');
  const pages = new Set(lessons.map(l => l.page)), tmp = `${out}.tmp`, git = tracked();
  const stray = [...ALLOW.flatMap(([dir, ext]) => walk(path.join(REPO, dir)).filter(f => ext.test(f)).map(f => `${dir}/${f}`)), ...lessons.map(l => `tutor/bank/${l.id}.json`), ...walk(path.join(REPO, 'site')).map(f => `site/${f}`)].filter(f => !git.has(f) && !f.endsWith('.DS_Store'));
  if (stray.length) throw new Error(`這些檔案還沒加進 git，不發佈。要發佈就先 git add，不要就移走：\n${stray.slice(0, 20).join('\n')}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  const write = (rel, data) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); };
  for (const [dir, ext] of ALLOW) for (const f of walk(path.join(REPO, dir))) {
    if (!ext.test(f)) continue;
    const rel = `${dir}/${f}`, text = fs.readFileSync(path.join(REPO, rel), 'utf8'), chapter = /^codestory\/(?:([\w-]+)\/)?index\.html$/.exec(rel);
    const data = pages.has(rel) ? beforeEnd(text, `${TOUR(lessons[0].page)}\n${STATS()}`) : chapter ? beforeEnd(text, totalsOf(lessons)) : text;
    write(rel, rel.endsWith('.html') ? finish(data, dir === 'codestory' ? 'lesson' : 'plain', site, rel) : rel.endsWith('.js') ? cleanLinks(data) : data);
  }
  if (Object.keys(site).length) write('tutor/web/static/site-config.mjs', `export const SITE = ${JSON.stringify({ googleClientId: '', ...site })};\n`);
  for (const { id } of lessons) write(`tutor/bank/${id}.json`, fs.readFileSync(path.join(REPO, 'tutor', 'bank', `${id}.json`)));
  for (const f of LEGAL) write(f, fs.readFileSync(path.join(REPO, f)));
  write('_headers', fs.readFileSync(path.join(REPO, 'site', '_headers')));
  write('site/theme.js', fs.readFileSync(path.join(REPO, 'site', 'theme.js')));
  write('site/site.css', tokens(REPO) + fs.readFileSync(path.join(REPO, 'site', 'site.css'), 'utf8'));
  if (SKIN) for (const f of fs.readdirSync(path.join(REPO, 'site/skins', SKIN)).filter(f => SKIN_FILE.test(f))) write(`site/skins/${SKIN}/${f}`, fs.readFileSync(path.join(REPO, 'site/skins', SKIN, f)));
  for (const [file, [title, name]] of Object.entries(PAGES)) {
    const body = fs.readFileSync(path.join(REPO, 'site', `${name}.html`), 'utf8').replace('{{chapters}}', () => chapters(lessons));
    write(file, finish(shell(name, title, body, lessons), { home: 'lesson', settings: 'settings' }[name] || 'plain', site, file));
  }
  versioned(tmp);
  const count = audit(tmp);
  fs.rmSync(out, { recursive: true, force: true }); // 檢查過了才換掉舊的
  fs.renameSync(tmp, out);
  return { out, count, lessons: lessons.length };
}

/** 模擬 Cloudflare：.html 轉到沒有副檔名的網址、404 頁、_headers。只給預覽和測試用 */
function serve(root, port = 0) {
  const rules = [];
  for (const l of fs.readFileSync(path.join(root, '_headers'), 'utf8').split('\n')) {
    if (/^\//.test(l)) rules.push([l.trim(), []]);
    else if (/^\s+\S/.test(l)) { const i = l.indexOf(':'); rules.at(-1)[1].push([l.slice(0, i).trim(), l.slice(i + 1).trim()]); }
  }
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
  const files = new Set(walk(root));
  const s = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname), rel = p.slice(1);
    for (const [pat, hs] of rules) if (pat.endsWith('*') ? p.startsWith(pat.slice(0, -1)) : p === pat) for (const [k, v] of hs) res.setHeader(k, v);
    const to = l => { res.writeHead(307, { location: l + u.search }); res.end(); };
    if (files.has(rel) && rel.endsWith('/index.html')) return to(`/${rel.slice(0, -10)}`);
    if (files.has(rel) && rel.endsWith('.html')) return to(rel === 'index.html' ? '/' : `/${rel.slice(0, -5)}`);
    const f = rel === '_headers' ? null : [rel, `${rel}.html`, `${rel}index.html`].find(x => files.has(x));
    if (!res.hasHeader('content-type')) res.setHeader('content-type', MIME[path.extname(f || '.html')] || 'application/octet-stream');
    res.writeHead(f ? 200 : 404); fs.createReadStream(path.join(root, f || '404.html')).pipe(res);
  });
  return new Promise(ok => s.listen(port, '127.0.0.1', () => ok(s)));
}

if (require.main === module) {
  if (process.argv.includes('--lessons')) { fs.writeFileSync(LESSONS_FILE, lessonsModule(liveLessons(REPO))); console.log('✓ worker/lessons.mjs'); } else try {
    const r = build();
    console.log(`✓ ${path.relative(process.cwd(), r.out)}：${r.count} 個檔案，${r.lessons} 回有題庫`);
    if (process.argv.includes('--serve')) serve(r.out, 4180).then(() => console.log('預覽：http://localhost:4180/'));
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
module.exports = { SKIN, parts, build, audit, serve, csp, walk };
