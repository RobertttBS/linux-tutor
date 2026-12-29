// 學習進度：每一節是「學過」「待複習」或「沒學過」。
// 公開網站存在讀者自己的瀏覽器（localStorage），不送出任何資料。
// 網站版（<html data-tutor="static">）可以另外同步到讀者自己的 Google Drive，見 static/sync.mjs。
// 在自己電腦上用本機服務開頁面時，改以服務為準：下課筆記和頁面上標的是同一份。
(function () {
'use strict';
const STORE = 'tutor:progress';
const NAME = { passed: '學過', review: '待複習', open: '沒學過' };
const ROOT = (document.currentScript && document.currentScript.dataset.root) || '../../';
const STATIC = !!document.documentElement && document.documentElement.dataset.tutor === 'static';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// at 是標的時間。改回「沒學過」時留下 s: 'open'，兩台裝置合併時才知道是後來改的（core/merge.mjs）
let data = {}; // { 題庫 id: { 節: { s: 狀態, by: 'quiz' | 'manual' | 'lesson', at: 毫秒 } } }
let suggested = null; // 本機服務建議的下一節 { bank, n }，和語音上課說的一致
let live = null; // 正在上的課：{ bank, status: { 節: 狀態 } }，還沒下課所以不存
let server = false;
const NO_STORE = '這個瀏覽器不能儲存進度，關掉或重新整理頁面後會消失。';
const read = () => {
  let raw = null;
  try { raw = localStorage.getItem(STORE); } catch (e) { api.error = NO_STORE; return; } // 讀不到時留著這一頁已有的進度
  try { const v = JSON.parse(raw); data = v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { data = {}; }
};
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(data)); } catch (e) { api.error = NO_STORE; } }; // 存不了時這一頁照常顯示
const at = old => Math.max(Date.now(), ((old && old.at) || 0) + 1); // 時鐘往回調過，也要比原本的晚
const fns = new Set();
const changed = () => fns.forEach(f => f());
const fromServer = j => { suggested = j.next || null; data = {}; for (const [id, s] of Object.entries(j.progress)) data[id] = Object.fromEntries(Object.entries(s).map(([n, v]) => [n, { s: v, by: 'lesson' }])); changed(); };
const post = (name, body) => fetch('/api/tutor/' + name, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  .then(r => (r.ok ? r.json() : r.json().then(j => { throw new Error(j.error || r.status); })));

const api = {
  NAME,
  status(bank, n) { return (live && live.bank === bank && live.status[n]) || (data[bank] && data[bank][n] && data[bank][n].s) || 'open'; },
  count(bank, total) { const c = { passed: 0, review: 0, open: 0 }; for (let n = 1; n <= total; n++) c[api.status(bank, n)]++; return c; },
  set(bank, n, s, by) {
    const before = data[bank] && data[bank][n], taught = live && live.bank === bank && live.status[n];
    if (taught) { live.mine[n] = live.status[n]; delete live.status[n]; }
    data[bank] = { ...data[bank], [n]: { s, by, at: at(before) } };
    if (s === 'open' && server) { delete data[bank][n]; if (!Object.keys(data[bank]).length) delete data[bank]; }
    if (!server) { save(); return changed(); }
    changed();
    post('mark', { bank, n, status: s, by }).then(j => { api.error = ''; fromServer(j); }).catch(e => {
      // 沒存到就退回原本的標記，畫面不能和檔案不一樣
      data[bank] = { ...data[bank] };
      if (before) data[bank][n] = before; else delete data[bank][n];
      if (taught && live && live.bank === bank) { live.status[n] = taught; delete live.mine[n]; }
      const offline = e.name === 'TypeError';
      api.error = offline ? '進度沒有存到：連不上本機服務。請確認 node tutor/server.js 還在跑，再標一次。' : `進度沒有存到：${e.message}`;
      changed();
      if (offline) reconnect();
    });
  },
  /** 清除作答時，一起清掉由選擇題標的；自己標的和上課的結果留著。only 是節次，不給就清整回 */
  clearQuiz(bank, only) {
    if (server) return post('unmark', { bank, n: only }).then(j => { api.error = ''; fromServer(j); }).catch(e => { api.error = `進度沒有清掉：${e.name === 'TypeError' ? '連不上本機服務' : e.message}`; changed(); });
    for (const [n, m] of Object.entries(data[bank] || {})) if (m.by === 'quiz' && (only === undefined || +n === only)) data[bank][n] = { s: 'open', by: 'quiz', at: at(m) };
    save(); changed();
    return Promise.resolve();
  },
  /** 上課中的結果。只有通過和待複習才蓋過原本的標記。讀者自己改過的節，等家教有新的結果才再蓋過 */
  setLive(bank, records) {
    const mine = (live && live.bank === bank && live.mine) || {};
    for (const r of records) if (r.status !== mine[r.n]) delete mine[r.n]; // 有新的結果了
    live = { bank, mine, status: Object.fromEntries(records.filter(r => (r.status === 'passed' || r.status === 'review') && mine[r.n] !== r.status).map(r => [r.n, r.status])) };
    changed();
  },
  /** 下課後改讀筆記裡的結果 */
  endLive() { live = null; return refresh(); },
  onChange(f) { fns.add(f); },
  /** 目前存著的進度，給同步和匯出用。先重讀，別的分頁可能剛改過 */
  all() { if (!api.error) read(); return data; },
  /** 換成合併後的進度 */
  replace(next) { data = next; save(); changed(); },
  sync: '', // 同步狀態，顯示在進度總覽
  refreshView() {}, // 目錄頁會換成重畫總覽的函式
  error: '',
};
window.TutorProgress = api;

const local = !STATIC && ['localhost', '127.0.0.1'].includes(location.hostname);
function refresh() {
  if (!local) { read(); changed(); return Promise.resolve(); }
  return fetch('/api/tutor/progress').then(r => r.json().then(j => {
    if (j.progress) { server = true; api.error = ''; fromServer(j); } else if (r.status === 500) { server = true; api.error = `讀不到學習進度：${j.error}`; changed(); }
  })).catch(() => {}); // 不是用本機服務開的，就用瀏覽器裡的進度
}
let waiting = null;
/** 服務斷線後，每 5 秒試一次，接上就重新讀 */
function reconnect() {
  clearTimeout(waiting);
  waiting = setTimeout(() => refresh().then(() => { if (api.error) reconnect(); }), 5000);
}
read();
refresh();
if (STATIC) import('./static/sync.mjs').then(m => m.watch()).catch(() => {}); // 同步載不進來，不影響作答
// 在別的分頁作答，或按上一頁回到這裡時，進度要跟上
addEventListener('storage', e => { if (e.key === STORE && !server) { read(); changed(); } });
addEventListener('pageshow', e => { if (e.persisted) refresh(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });

// ---- 目錄頁：每一回一條進度；全書頁另外列出待複習和接著學 ----
const index = window.TUTOR_INDEX;
if (!index) return;
const node = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const sum = lessons => lessons.reduce((a, l) => { const c = api.count(l.id, l.sections); a.passed += c.passed; a.review += c.review; a.total += l.sections; return a; }, { passed: 0, review: 0, total: 0 });
const words = c => (!c.total ? '還沒有題目' : !c.passed && !c.review ? `${c.total} 節，還沒開始` : c.passed === c.total ? `${c.total} 節全部學過` : `${c.passed} / ${c.total} 節學過${c.review ? `，${c.review} 節待複習` : ''}`);
const bar = c => `${c.passed + c.review ? `<span class="tp-bar" aria-hidden="true"><i style="width:${(100 * c.passed) / c.total}%"></i><i class="re" style="width:${(100 * c.review) / c.total}%"></i></span>` : ''}<span class="tp-n">${words(c)}</span>`;
const href = (l, n) => ROOT + (STATIC ? l.page.replace(/\.html$/, '') : l.page) + (n ? '#s' + n : '');
/** 建議的閱讀順序，和首頁寫的一致；其他章照章號接在後面 */
const FIRST = [1, 2, 3, 4, 5, 8, 9, 10, 6];
const rank = l => (FIRST.includes(l.ch) ? FIRST.indexOf(l.ch) : FIRST.length + l.ch);
const lists = lessons => {
  const all = [...lessons].sort((a, b) => rank(a) - rank(b)).flatMap(l => Array.from({ length: l.sections }, (_, i) => [l, i + 1]));
  const is = s => ([l, n]) => api.status(l.id, n) === s;
  // 讀者不一定從第 1 章讀起，所以從最後有標記的那一節往後找，找不到才從頭找
  const last = all.findLastIndex(x => !is('open')(x));
  const told = server && suggested && all.find(([l, n]) => l.id === suggested.bank && n === suggested.n);
  return { review: all.filter(is('review')), next: told || all.slice(last + 1).find(is('open')) || all.find(is('open')) };
};
const linkTo = ([l, n]) => `<a href="${esc(href(l, n))}">${l.ch}-${l.no} ${esc(l.title)}，第 ${n} 節</a>`;

/** 進度卡唯一的主按鈕 */
const go = ([l, n], started) => `<p class="tp-go"><a class="tq-btn main" href="${esc(href(l, n))}">${started ? `接著學 ${l.ch}-${l.no}` : `從 ${l.ch}-${l.no} 開始`}</a><span>${esc(l.title)}${n > 1 ? `，第 ${n} 節` : ''}</span></p>`;

function overview(lessons, whole) {
  const c = sum(lessons), { review, next } = lists(lessons), started = c.passed + c.review > 0;
  return `<div class="tp-row">${bar(c)}</div>${api.error ? `<p class="tp-err">${esc(api.error)}</p>` : ''}
    ${next ? go(next, started) : ''}
    ${review.length ? `<details${review.length <= 5 ? ' open' : ''}><summary>待複習 ${review.length} 節</summary><ul>${review.map(x => `<li>${linkTo(x)}</li>`).join('')}</ul></details>` : ''}
    ${whole ? '' : `<p><a href="${ROOT}codestory/index.html">看全書進度</a></p>`}
    ${STATIC ? `<p>${esc(api.sync)} <a href="${ROOT}settings.html">同步、備份與 API key</a></p>` : ''}`;
}
const top = node('<section class="tp-sum" aria-label="學習進度"></section>');
function draw() {
  const opened = top.querySelector('details');
  const keep = opened && opened.open;
  top.innerHTML = `<h2>${index.whole ? '全書進度' : '這一章的進度'}</h2>` + overview(index.lessons, index.whole);
  const d = top.querySelector('details'); if (d && opened) d.open = keep;
  for (const [el, lessons] of rows) el.innerHTML = bar(sum(lessons));
}
const rows = [];
if (index.whole) {
  document.querySelector('[data-tp-top]').append(top);
  document.querySelectorAll('[data-tp-ch]').forEach(e => rows.push([e, index.lessons.filter(l => l.ch === +e.dataset.tpCh)]));
  document.querySelectorAll('[data-tp-id]').forEach(e => rows.push([e, index.lessons.filter(l => l.id === e.dataset.tpId)]));
} else {
  document.querySelector('.ix-hero').after(top);
  document.querySelectorAll('.ch a.tt').forEach(a => {
    const l = index.lessons.find(x => x.page.endsWith(`/${a.getAttribute('href').replace(/\.html$/, '')}.html`));
    if (!l) return;
    const row = node('<div class="tp-row"></div>'); a.closest('.ch').append(row); rows.push([row, [l]]);
  });
}
/** 現在該學的那一章，全書進度頁用來決定展開哪一章 */
api.nextChapter = () => lists(index.lessons).next?.[0].ch;
api.onChange(draw); api.refreshView = draw;
draw();
})();
