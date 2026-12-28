// 使用導覽：第一次來時，用小彈窗一步一步指著真的按鈕，說怎麼用、怎麼設定語音家教。
// 只自動出現一次，首頁頂列「使用導覽」可以重開。狀態只存在這個瀏覽器，不同步。
// zephyr-tutor 和 linux-tutor 共用這個檔，兩邊要逐字相同；每一步指哪裡、寫什麼在各自的 tour-steps.js。
//
// 步驟：{ id, page: 'home' | 'lesson', part: 'use' | 'setup', target: 選擇器, title, text,
//   next, skip: 換掉按鈕的字, panel: 'open' | 'form' | 'closed'（這一步家教面板要怎樣）, focus: true（電腦上把游標放進目標） }
(function () {
'use strict';
const { key: KEY, home: HOME, first: FIRST } = document.currentScript.dataset;
const STEPS = window.TUTOR_TOUR, PAGE = document.getElementById('wrap') ? 'lesson' : 'home';
const USED = /^(tutor|tutor-at):|^zt-/; // 作答、進度、key 和設定，都是這幾種開頭。KEY 也是
const $ = s => document.querySelector(s);
const shown = e => !!e && e.getClientRects().length > 0;
const find = s => [...document.querySelectorAll(s)].find(shown) || null;
const until = async (f, ms) => { for (const t = Date.now(); ;) { const v = f(); if (v || Date.now() - t > ms) return v; await new Promise(r => setTimeout(r, 50)); } };
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---- 看過了沒有 ---- */
function used() { try { for (let i = 0; i < localStorage.length; i++) if (USED.test(localStorage.key(i))) return true; return false; } catch (e) { return true; } } // 不准存時記不住，每次都跳出來會很煩，所以不自動開
const remember = () => { try { localStorage.setItem(KEY, '1'); } catch (e) { /* 這次照樣走完 */ } };

/* ---- 畫面 ---- */
let list = [], at = -1, target = null, box = null, ring = null, run = 0, frame = 0, last = '', backTo = null, linked = null, hadForm = false; // linked：從「怎麼用」接到「怎麼設定」時，留著前一段好退回去
function build() {
  if (box) return;
  document.body.insertAdjacentHTML('beforeend', `<div class="tour-ring" aria-hidden="true"></div>
<div class="tour" role="dialog" aria-labelledby="tour-t" aria-describedby="tour-p" tabindex="-1"><p class="tour-n"></p><h2 id="tour-t"></h2><p id="tour-p"></p>
<div class="tour-b"><button type="button" class="tq-btn tour-skip"></button><button type="button" class="tq-btn tour-back">上一步</button><button type="button" class="tq-btn main tour-next"></button></div></div>`);
  ring = $('.tour-ring'); box = $('.tour');
  box.querySelector('.tour-skip').addEventListener('click', end);
  box.querySelector('.tour-back').addEventListener('click', back);
  box.querySelector('.tour-next').addEventListener('click', next);
  document.body.classList.add('tour-on');
}
function end() {
  run++; cancelAnimationFrame(frame);
  if (!box) return;
  const to = shown(target) ? target : backTo;
  box.remove(); ring.remove(); box = ring = target = null; at = -1; last = '';
  document.body.classList.remove('tour-on');
  if (to && to.isConnected) to.focus({ preventScroll: true });
}
/** 每一格重算位置：捲動、面板打開、換寬度、圖載入完都跟得上。位置沒變就不動畫面 */
function place() {
  frame = requestAnimationFrame(place);
  const s = list[at];
  if (target && !shown(target)) target = find(s.target);
  if (s.panel === 'form') { const form = !!$('.tv .tk'); if (hadForm && !form) { return void show(list.findIndex(x => x.id === 'begin')); } hadForm = form; } // 剛存好 key，直接到下一步
  const r = target && target.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = innerHeight, w = box.offsetWidth, h = box.offsetHeight, now = [r && [r.left, r.top, r.width, r.height], vw, vh, w, h].join();
  if (now === last) return;
  last = now;
  const gap = 14, clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
  ring.hidden = !r;
  if (!r) { box.dataset.side = ''; box.style.left = `${(vw - w) / 2}px`; box.style.top = `${(vh - h) / 2}px`; return; }
  Object.assign(ring.style, { left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px` });
  // 指著面板裡的東西時，彈窗放在面板外面，才不會蓋住表單的其他欄位和「儲存」
  const inner = target.closest('.tv'), p = inner ? inner.getBoundingClientRect() : r, midX = r.left + r.width / 2, midY = r.top + r.height / 2;
  let left = clamp(midX - w / 2, 12, vw - w - 12), top, side;
  if (inner && p.left - gap - w >= 8) { side = 'left'; left = p.left - gap - w; top = clamp(midY - h / 2, 12, vh - h - 12); }
  else if (!inner && r.bottom + gap + h <= vh - 8) { side = 'below'; top = r.bottom + gap; }
  else if (p.top - gap - h >= 8) { side = 'above'; top = p.top - gap - h; }
  else { side = ''; top = inner ? 12 : vh - h - 12; } // 都放不下就貼在畫面邊
  box.dataset.side = side;
  box.style.left = `${left}px`; box.style.top = `${top}px`;
  box.style.setProperty('--at', side === 'left' ? `${clamp(midY - top, 18, h - 18)}px` : `${clamp(midX - left, 18, w - 18)}px`);
}
/** 目標不在畫面上就捲過去，上下要留得下彈窗 */
function reveal() {
  if (!target) return;
  const inner = target.closest('.tv-body');
  if (inner) { inner.scrollTop += target.getBoundingClientRect().top - inner.getBoundingClientRect().top - inner.clientHeight / 3; return; }
  for (let e = target; e; e = e.parentElement) if (/fixed|sticky/.test(getComputedStyle(e).position)) return; // 一直都在畫面上的按鈕
  const r = target.getBoundingClientRect();
  if (r.top < 72 || r.bottom + box.offsetHeight + 24 > innerHeight) scrollBy({ top: r.top - 88, behavior: calm() ? 'instant' : 'smooth' });
}

/* ---- 換步 ---- */
/** 家教面板是另外載入的，要等它出現 */
async function panel(want) {
  const el = await until(() => $('.tv'), 4000);
  if (!el) return;
  if (want === 'closed') { if (!el.hidden) $('.tv-x').click(); return; }
  if (el.hidden) $('.tv-open').click();
  if (want === 'form' && !await until(() => $('.tv .tk'), 600)) { const b = $('.tv [data-do=key]'); if (shown(b)) b.click(); } // 已經有 key 的人重看：打開換 key 的表單
}
async function show(n) {
  const my = ++run, s = list[n];
  if (s.page !== PAGE) return go(s.id);
  at = n; target = null; hadForm = false; cancelAnimationFrame(frame); // 先放掉上一步的目標：panel() 會自己按 .tv-open，不能當成讀者按的
  if (s.panel) await panel(s.panel);
  const found = await until(() => find(s.target), PAGE === 'lesson' ? 4000 : 500); // 找不到就把說明放在畫面中間，不要卡住
  if (my !== run) return;
  build(); target = found; last = '';
  const set = (c, t) => { const e = box.querySelector(c); e.textContent = t; e.hidden = !t; }, end1 = n === list.length - 1;
  set('.tour-n', `${s.part === 'setup' ? '設定語音家教' : '使用導覽'}　${n + 1} / ${list.length}`);
  set('h2', s.title); set('#tour-p', s.text);
  set('.tour-next', s.next || (end1 ? '完成' : '下一步')); set('.tour-skip', s.skip || (end1 ? '' : '略過'));
  box.querySelector('.tour-back').hidden = !n && !linked;
  place(); reveal();
  const field = s.focus && target && innerWidth >= 900; // 手機上會跳出鍵盤，先讓他看完說明
  (field ? target : box.querySelector('.tour-next')).focus({ preventScroll: true });
}
const part = p => STEPS.filter(s => s.part === p);
function next() {
  const s = list[at];
  if (s.id === 'voice') { linked = list; list = part('setup'); return show(0); }
  if (at === list.length - 1) return end();
  show(at + 1);
}
function back() {
  if (at) return show(at - 1);
  list = linked; linked = null; show(list.length - 1);
}
/** 換到另一頁接著走。放在 # 後面，不會送到主機。讀者按過「繼續」的，就在他那一回繼續 */
function go(id, href) {
  const s = STEPS.find(x => x.id === id), u = new URL(href || (s.page === 'home' ? HOME : (find(STEPS[0].target) || {}).href || FIRST), location.href);
  u.search = ''; u.hash = `tour=${id}`; location.assign(u.href);
}
/** here：只走這一頁有的步驟（從連結直接進教材頁的人） */
function start(id, here) {
  end(); remember(); backTo = document.activeElement; linked = null;
  const s = STEPS.find(x => x.id === id) || STEPS[0];
  list = part(s.part).filter(x => !here || x.page === PAGE); hint?.remove();
  show(Math.max(0, list.findIndex(x => x.id === s.id)));
}

/* ---- 怎麼開始 ---- */
addEventListener('click', ev => {
  const a = ev.target.closest && ev.target.closest('[data-tour]');
  if (a) { ev.preventDefault(); return start(a.dataset.tour, 'here' in a.dataset); }
  if (at < 0 || !target || !target.contains(ev.target) || ev.metaKey || ev.ctrlKey) return;
  const s = list[at]; // 不按「下一步」，直接按了真的按鈕：照樣接下去
  if (s.id === 'start' && target.href) { ev.preventDefault(); go('quiz', target.href); }
  else if (s.id === 'voice' || s.id === 'get-key') next();
});
addEventListener('keydown', ev => { if (ev.key === 'Escape' && box) { ev.preventDefault(); end(); } });
addEventListener('pageshow', ev => { if (ev.persisted) end(); }); // 按上一頁回來，不要留著舊的彈窗

function read() {
  const id = (location.hash.match(/^#tour=([\w-]+)$/) || [])[1];
  if (!id) return false;
  history.replaceState(history.state, '', location.pathname + location.search); // 重新整理或分享網址時不要又跳出來
  start(id); return true;
}
addEventListener('hashchange', read);

let hint = null;
window.TutorTour = {
  /** 首頁確定沒有進度之後呼叫 */
  auto() { if (PAGE === 'home' && at < 0 && !box && !used()) start(STEPS[0].id); },
};
if (!read() && PAGE === 'lesson' && !used()) { // 從連結直接進來的人正要讀，不跳彈窗，只給一行
  const wrap = document.getElementById('wrap');
  wrap.insertAdjacentHTML('beforebegin', '<p class="tour-hint"><a href="#tour=quiz" data-tour="quiz" data-here>第一次來？看怎麼使用</a><button type="button" aria-label="關閉這一行">×</button></p>');
  hint = wrap.previousElementSibling;
  hint.querySelector('button').addEventListener('click', () => { remember(); hint.remove(); });
}
})();
