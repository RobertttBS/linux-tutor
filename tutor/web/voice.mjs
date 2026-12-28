// 語音家教面板。本機服務在跑，或網站版（課堂在瀏覽器裡跑，見 static/）時才會載入。
import { LiveClient } from './live-client.mjs';
import { Mic, Speaker } from './audio.mjs';
import { backTo, demoExits } from './demo-live.mjs';

const { status, bank, sections, fmt, KEYS } = window.TUTOR_LOCAL;
const P = window.TutorProgress;
const demo = status.site && new URLSearchParams(location.search).has('demo') ? await (await import('./static/demo.mjs')).open(bank) : null, demoRoot = new URL('../../', import.meta.url).href; // 示範課（?demo），只有網站版才有
const record = demo ? () => {} : window.TUTOR_LOCAL.record; // 示範不寫作答
const site = status.site && !demo ? await import('./static/panel.mjs') : null;
if (demo) Object.assign(status, { mock: true, hasKey: true });
if (site) Object.assign(status, { mock: site.mock, hasKey: site.hasKey() });
const isClaude = !site && !demo && new URLSearchParams(location.search).get('tutor') === 'claude';
const api = site ? site.api : demo ? demo.api : async (name, body) => {
  const r = await fetch(`/api/tutor/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    .catch(() => { throw new Error('連不上本機服務。請確認 node tutor/server.js 還在跑，再試一次。'); });
  const j = await r.json().catch(() => ({}));
  if (r.status === 404 && client && body.id === client.id) { // 服務重開過，這堂課接不回去，要重新開始
    client.id = null;
    throw new Error('本機服務重新啟動過，這堂課已經結束。服務正常關閉時，上課筆記會先存好。選好從哪一節開始，再按「開始」。');
  }
  if (!r.ok) throw new Error(j.error || `本機服務回應 ${r.status}`);
  return j;
};
const silent = { allow() {}, start() {}, stop() {}, release() {}, headphones: async () => false };

document.body.insertAdjacentHTML('beforeend', `
<button type="button" class="tv-open">語音家教</button>
<button type="button" class="tq-btn main tv-back" hidden></button>
<section class="tv" id="tv-panel" hidden aria-label="語音家教">
  <div class="tv-grip" role="separator" tabindex="0" aria-orientation="vertical" aria-label="調整面板寬度" aria-controls="tv-panel" title="拖曳調整寬度，連按兩下還原"></div>
  <div class="tv-hd"><b>語音家教</b><span class="tv-st" role="status"></span><span class="tv-mic" hidden aria-hidden="true"><i></i></span><button type="button" class="tv-x" aria-label="收起面板">×</button></div>
  <div class="tv-body" role="region" aria-label="對話" tabindex="0"></div>
  <button type="button" class="tq-btn tv-latest" hidden>↓ 回到最新</button>
  <div class="tv-ft"><select aria-label="從哪一節開始">${sections.map(s => `<option value="${s.n}">從第 ${s.n} 節開始：${fmt(s.title)}</option>`).join('')}</select>
    <form class="tv-say" hidden><input type="text" aria-label="用打字的回答" placeholder="打字" autocomplete="off"><button class="tq-btn">送出</button></form>
    ${site ? '<button type="button" class="tq-btn main" data-do="again" hidden>接著上次</button>' : ''}
    <button type="button" class="tq-btn main" data-do="start">開始</button>
    <button type="button" class="tq-btn" data-do="hush" hidden>我要插話</button>
    <button type="button" class="tq-btn main" data-do="next" hidden>進入下一節</button>
    <button type="button" class="tq-btn main" data-do="resume" hidden>繼續</button>
    <button type="button" class="tq-btn" data-do="pause" hidden>暫停</button>
    ${site ? '<button type="button" class="tq-btn quiet" data-do="key">API key</button>' : ''}
    <button type="button" class="tq-btn tv-dots" aria-label="更多" aria-expanded="false" aria-controls="tv-more">⋯</button>
    <div class="tv-more" id="tv-more" role="group" aria-label="更多" hidden>
      <button type="button" class="tq-btn" data-do="skip" hidden>跳過這一節</button>
      <label><input type="checkbox" aria-describedby="tv-echo"> 允許直接插話</label>
      <p id="tv-echo" hidden>用喇叭可能有回音，會打斷家教</p>
      <button type="button" class="tq-btn" data-do="stop" hidden>結束並存筆記</button></div></div>
</section>`);
const $ = s => document.querySelector(s);
const panel = $('.tv'), opener = $('.tv-open'), body = $('.tv-body'), back = $('.tv-back'), pick = $('.tv select'), say = $('.tv-say'), dots = $('.tv-dots'), more = $('.tv-more'), latest = $('.tv-latest');
const btn = Object.fromEntries([...panel.querySelectorAll('[data-do]')].map(b => [b.dataset.do, b]));

if (demo) {
  panel.classList.add('demo');
  $('.tv-hd b').textContent = '語音家教示範';
  $('.tv-hd').insertAdjacentHTML('afterend', '<div class="tv-demo"><span>示範：預先寫好的對話，沒有連到 AI</span><a class="tq-btn">離開示範</a></div>');
  $('.tv-demo a').href = backTo(document.referrer, location.href, new URL('./', demoRoot).href);
  btn.start.textContent = '重新開始示範';
}

// 對話區的捲動都走這裡：使用者往上看時不搶捲軸，改給「回到最新」；滑回底部就恢復跟隨
const NEAR = 24;
let followBottom = true, lastTop = 0, pinned = false; // pinned：停在題目或表單的開頭
const hideLatest = () => { if (document.activeElement === latest) body.focus({ preventScroll: true }); latest.hidden = true; }; // 按鈕會消失，焦點留在對話區
/** 看使用者捲到哪裡。往上離開才算，面板變矮或題目比面板高造成的距離不算 */
function trackScroll() {
  if (panel.hidden) return; // 收起時量不到位置
  if (body.scrollHeight - body.scrollTop - body.clientHeight <= NEAR) followBottom = true;
  else if (body.scrollTop < lastTop) followBottom = false;
  lastTop = body.scrollTop;
  if (followBottom) hideLatest();
}
const toBottom = () => { body.scrollTop = body.scrollHeight; };
/** 從這個元素的開頭看起 */
const toTop = el => { body.scrollTop += el.getBoundingClientRect().top - body.getBoundingClientRect().top - 8; };
/** 有新內容：跟隨中才捲 */
function follow(place = toBottom) {
  if (followBottom) { place(); pinned = place !== toBottom; } else latest.hidden = false;
  lastTop = body.scrollTop;
}
/** 使用者自己的操作（作答、送出、開課、換節）：一律捲過去並恢復跟隨 */
function resumeFollow(place) { followBottom = true; hideLatest(); follow(place); }
const add = el => { trackScroll(); body.append(el); follow(); };
body.addEventListener('scroll', trackScroll, { passive: true });
latest.addEventListener('click', () => { body.focus({ preventScroll: true }); resumeFollow(); });
// 面板大小改變後字會重新折行，位置跟著變，這不是使用者捲的
new ResizeObserver(() => {
  if (panel.hidden) return;
  if (followBottom && !pinned) toBottom();
  lastTop = body.scrollTop;
}).observe(body);

const line = (cls, html) => { const p = document.createElement('p'); p.className = cls; p.innerHTML = html; add(p); return p; };
const note = (text, cls = 'sys') => { const p = document.createElement('p'); p.className = cls; p.textContent = text; add(p); };
let talk = null; // 字幕是一小段一小段來的，同一個人說的接在同一行
const caption = (who, text) => {
  if (!talk || talk.who !== who) talk = { who, p: line(who === 'me' ? 'me' : 'ai', '') };
  trackScroll();
  talk.p.textContent += text;
  if (who !== 'me') talk.p.textContent = talk.p.textContent.replace(/<[a-z_/][^>]*>/gi, ''); // 模型偶爾漏出內部標記
  follow();
};

// 版面重排時，讓讀者正在看的那一段留在原位
function keepPlace(change) {
  const at = [...document.querySelectorAll('article h2, article p, article pre, article figure')].find(e => !e.closest('.tq') && e.getBoundingClientRect().top >= 56);
  const y = at && at.getBoundingClientRect().top;
  change();
  if (at) window.scrollBy({ top: at.getBoundingClientRect().top - y, behavior: 'instant' });
}
function reflow(cls, on) {
  if (document.body.classList.contains(cls) !== on) keepPlace(() => document.body.classList.toggle(cls, on));
}

// 講解同步標示：找出目前這一段或那幾行，必要時捲到可見範圍內
const norm = s => String(s).replace(/`/g, '').replace(/\s+/g, ' ').trim();
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** 面板在下方時，正文只看得到面板以上；面板在右側（電腦、橫放的手機）時不影響高度 */
const viewBounds = () => { const r = panel.getBoundingClientRect(); return { top: (document.querySelector('.top')?.offsetHeight || 56) + 8, // 手機上標題列可能折成兩行
  bottom: !panel.hidden && r.left <= 0 ? r.top : innerHeight }; };
const GAP = 20; // 外框和編號要的空間
/** 要露出的範圍：圖要整張入鏡；放不下時，動畫至少要看得到步數和畫面，再放不下就貼齊上緣 */
function frameOf(el) {
  const { top, bottom } = viewBounds(), room = bottom - top - 2 * GAP;
  const span = (a, b) => { const y = a.getBoundingClientRect().top, z = b.getBoundingClientRect().bottom; return { y, h: z - y, room, top: top + GAP }; };
  const fig = el.closest('figure.fig');
  if (!fig) return span(el, el);
  const whole = span(fig, fig);
  if (whole.h <= room) return whole;
  const stage = fig.querySelector('.af-stage');
  if (stage) return span(fig.querySelector('.tv-step, .tv-hold') || stage, stage);
  return el === fig ? whole : span(el, el); // 很高的圖只標一部分：露出那一部分
}
/** 窄螢幕的圖可以左右捲：外層可捲的框，沒有就是 null */
function sideBox(el) {
  const fig = el.closest('figure.fig');
  for (let p = fig && el !== fig ? el.parentElement : null; p && p !== fig; p = p.parentElement) if (p.scrollWidth > p.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(p).overflowX)) return p;
  return null;
}
const sideOut = el => { const b = sideBox(el); if (!b) return 0; const r = el.getBoundingClientRect(), o = b.getBoundingClientRect(); return r.width <= o.width && (r.left < o.left || r.right > o.right) ? r.left + r.width / 2 - (o.left + o.width / 2) : 0; };
const inView = el => { if (Math.abs(sideOut(el)) > 1) return false; const f = frameOf(el), from = f.y - f.top; return f.h <= f.room ? from >= -GAP && from + f.h <= f.room + GAP : from >= -GAP && from <= f.room / 4; };
const scrollToEl = el => { const side = sideOut(el); if (side) sideBox(el).scrollLeft += side; const f = frameOf(el); window.scrollBy({ top: f.y - f.top - Math.max(0, f.room - f.h) / 4, behavior: reduced() ? 'instant' : 'smooth' }); };
let nowEl = null, focus = null, userScrollAt = 0, backRaf = 0;
// 動畫重畫後，原本標的那個元素已經不在頁面上，所以每次用的時候再查
const focusNow = () => { const e = focus && focus(); return e && e.isConnected ? e : nowEl; };
/** 上課的位置：有標示就是標示的地方，沒有就是正在上的那一節 */
const homeEl = () => (nowEl ? focusNow() : where && document.getElementById('s' + where));
/** 那一節佔住畫面中間，或整節都看得到，就算在畫面上 */
const secInView = el => { const { top, bottom } = viewBounds(), r = el.getBoundingClientRect(), mid = (top + bottom) / 2; return (r.top <= mid && r.bottom >= mid) || (r.top >= top && r.bottom <= bottom); };
function updateBack() {
  backRaf = 0;
  const el = homeEl();
  back.hidden = !el || Date.now() < movingUntil || (nowEl ? inView(el) : secInView(el));
  if (!back.hidden) back.textContent = `回到目前上課位置（第 ${where} 節）`;
}
let movingUntil = 0; // 頁面自己平滑捲動的途中，按鈕不要閃一下
const moving = () => { movingUntil = Date.now() + 800; setTimeout(scheduleBack, 850); };
const browsing = () => Date.now() - userScrollAt < 6000; // 讀者剛自己捲動過，不搶畫面
/** 換到新的一節。讀者正在看別的地方時只給按鈕 */
function showSection(n, { instant, first }) {
  if (first || !browsing()) { moving(); document.getElementById('s' + n)?.scrollIntoView({ behavior: instant || reduced() ? 'instant' : 'smooth' }); }
  scheduleBack();
}
function scheduleBack() { if (!backRaf) backRaf = requestAnimationFrame(updateBack); }
const CIRCLED = ['①', '②', '③'];
const POINT_TYPE_LABEL = { p: '段落', code: '程式碼', fig: '圖表', aside: '補充', conclude: '結果' };
const pointLabel = (t, i) => {
  const mark = CIRCLED[i] || `#${i + 1}`;
  if (t.type === 'code' && t.lines) {
    const span = t.lines[0] === t.lines[1] ? `第 ${t.lines[0]} 行` : `第 ${t.lines[0]}–${t.lines[1]} 行`;
    return `${mark} ${span}`;
  }
  if (t.step) return `${mark} 動畫第 ${t.step} 步`;
  if (t.parts) return `${mark} ${t.parts[0].label.slice(0, 16)}`;
  return `${mark} ${POINT_TYPE_LABEL[t.type] || '區塊'}`;
};
// 動畫：家教換步用 afApi，不會發出 af-user。讀者自己操作過，就不搶畫面，改給一個按鈕
const HOLD_MS = 10000;
const lessonId = () => (isClaude ? claudeLessonId : client?.id);
let stepRun = 0, partWatch = null;
const reader = new WeakMap(); // 動畫 → 讀者最後一次操作的時間
document.addEventListener('af-user', ev => {
  const host = ev.target, fig = host.closest('figure.fig');
  reader.set(host, Date.now()); stepRun++;
  const hold = fig?.querySelector('.tv-hold');
  if (hold && +hold.dataset.step === ev.detail.step) { hold.before(stepLabel(hold.dataset.step)); hold.remove(); } // 讀者自己走到了
  if (!lessonId() || !fig || fig.closest('section.sec')?.id !== 's' + where) return;
  // 播到最後一步就停了，不會再有事件，所以這時不算播放中
  report(fig, ev.detail.step, { playing: ev.detail.playing && ev.detail.step < host.afApi.steps });
});
const report = (fig, step, more) => api('viewing', { id: lessonId(), fig: fig.id.slice(4), step, ...more }).catch(() => {});
const stepLabel = steps => { const p = document.createElement('p'); p.className = 'tv-step'; p.textContent = `家教正在講第 ${steps} 步`; return p; };
/** 停在第 step 步；有 until 時依說話的速度往後走 */
function showStep(host, t) {
  const af = host?.afApi, run = ++stepRun;
  if (!af) return;
  const walk = n => {
    af.go(n);
    if (n < (t.until || n)) setTimeout(() => { if (run === stepRun) walk(n + 1); }, Math.max(3000, 220 * af.say(n).length));
  };
  const free = !af.playing() && Date.now() - (reader.get(host) || 0) >= HOLD_MS;
  const label = stepLabel(t.until > t.step ? `${t.step}–${t.until}` : t.step);
  if (free || (af.at() === t.step && !af.playing())) { host.before(label); return walk(t.step); }
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'tq-btn tv-hold'; b.dataset.step = t.step; b.textContent = `跳到家教講的第 ${t.step} 步`;
  b.addEventListener('click', () => { b.replaceWith(label); reader.delete(host); stepRun = run; walk(t.step); report(host.closest('figure.fig'), t.until || t.step, { follow: true }); if (nowEl && !inView(focusNow())) scrollToEl(focusNow()); });
  host.before(b);
}
/** 把編號放在標示的旁邊，避開圖上的字和其他編號 */
function placeBadge(badge, fig, part) {
  const box = part.matches('.af-shape-vline') ? part.querySelector('text') || part : part; // 直線很長，以它的字為準
  const r = box.getBoundingClientRect(), o = fig.getBoundingClientRect(), S = 22, side = sideBox(part), b = side && side.getBoundingClientRect();
  if (b && (r.right <= b.left || r.left >= b.right)) { badge.hidden = true; return; } // 捲到外面了
  const taken = [...fig.querySelectorAll('.tv-num')].filter(e => e !== badge && !e.hidden && e.style.left).map(e => e.getBoundingClientRect());
  const walk = document.createTreeWalker(fig, NodeFilter.SHOW_TEXT), range = document.createRange();
  for (let n; (n = walk.nextNode());) if (n.data.trim() && !n.parentElement.closest('.tv-num, defs')) { range.selectNodeContents(n); taken.push(...range.getClientRects()); }
  const mid = r.top + r.height / 2 - S / 2, L = r.left - S / 2, T = r.top - S / 2, B = r.bottom - S / 2;
  const along = y => Array.from({ length: Math.max(0, Math.floor((r.width - S) / 6)) }, (_, i) => [r.left + 2 + i * 6, y]);
  // 只有字的放在字旁邊。表格的列放在自己那一列裡；有外框的貼在自己的框線上，不放右上角，那裡也是右邊那一格的左上角
  const framed = box.tagName !== 'text' && (!(box instanceof SVGElement) || box.querySelector('rect, circle, path, polygon'));
  const spots = (box.tagName === 'TR' ? [[L, mid], ...along(mid)] : framed ? [[L, T], ...along(T), [L, B], ...along(B), [L, mid], [r.left - S - 2, mid]] : [[r.left - S - 4, mid], [r.right + 4, mid], [r.left + r.width / 2 - S / 2, r.top - S - 2], [r.left + r.width / 2 - S / 2, r.bottom + 2]])
    .map(([x, y]) => [Math.min(Math.max(x, o.left - 10, 2), innerWidth - S - 2), y]);
  const hit = ([x, y]) => taken.reduce((a, t) => a + Math.max(0, Math.min(x + S, t.right) - Math.max(x, t.left)) * Math.max(0, Math.min(y + S, t.bottom) - Math.max(y, t.top)), 0);
  const [x, y] = spots.reduce((a, c) => (hit(c) < hit(a) - 1 ? c : a));
  badge.style.left = `${x - o.left}px`; badge.style.top = `${y - o.top}px`;
}
/** 標出圖上的某個部分。動畫每一格都重畫，所以重畫後要再標一次。num 是同時標好幾處時的編號 */
function showParts(el, parts, num) {
  let badge = null, first = null;
  if (num) { badge = document.createElement('span'); badge.className = 'tv-num'; badge.textContent = num; el.classList.add('tv-nums'); el.append(badge); }
  const mark = () => {
    first = null;
    for (const p of parts) {
      if (p.ref) el.querySelectorAll('[data-ref]').forEach(e => { if (e.dataset.ref.split(/\s+/).includes(p.ref)) { e.classList.add('tv-part'); first = first || e; } });
      else if (p.row != null) { const e = el.querySelectorAll('tbody tr')[p.row]; e?.classList.add('tv-part'); first = first || e; }
      else el.querySelectorAll('svg text').forEach(e => { if (norm(e.textContent) === p.text) { e.classList.add('tv-part'); first = first || e; } });
    }
    if (!badge) return;
    badge.hidden = !first; // 這一步圖上沒有它
    if (first) placeBadge(badge, el, first);
  };
  mark();
  // 圖有好幾個狀態（切之前、切完）時，先切到看得到它的那一個
  const tabs = [...el.querySelectorAll('.tabs button')];
  if (!first && tabs.length && !el.querySelector('.tv-part')) { const on = tabs.find(b => b.classList.contains('on')); if (!tabs.some(b => { b.click(); mark(); return first; })) { on?.click(); mark(); } }
  if (badge) badges.push(mark);
  const scene = el.querySelector('.af-scene');
  const redrawn = scene || (tabs.length && el.querySelector('.body'));
  if (redrawn) { partWatch = partWatch || new MutationObserver(() => partWatch.marks.forEach(f => f())); (partWatch.marks = partWatch.marks || []).push(mark); partWatch.observe(redrawn, { childList: true }); }
  return () => first || el;
}
let badges = [];
addEventListener('resize', () => { fitWidth(); badges.forEach(f => f()); }, { passive: true }); // 先定好面板寬度，編號才放得準
document.addEventListener('scroll', ev => { if (ev.target !== document) badges.forEach(f => f()); }, { passive: true, capture: true }); // 圖在窄螢幕可以左右捲
function clearPoint() {
  badges = [];
  document.querySelectorAll('.tv-num, .tv-step').forEach(e => e.remove());
  document.querySelectorAll('.tv-nums').forEach(e => e.classList.remove('tv-nums'));
  stepRun++; partWatch?.disconnect(); partWatch = null;
  document.querySelectorAll('.tv-part').forEach(e => e.classList.remove('tv-part'));
  document.querySelectorAll('.tv-hold').forEach(e => e.remove());
  document.querySelectorAll('.tv-now').forEach(e => e.classList.remove('tv-now'));
  document.querySelectorAll('.tv-line').forEach(e => e.classList.remove('tv-line'));
  document.querySelectorAll('[data-tv-mark]').forEach(e => delete e.dataset.tvMark);
  const jumps = body.querySelectorAll('.tv-jumps');
  if (jumps.length) {
    trackScroll();
    const y = card?.el.getBoundingClientRect().top;
    jumps.forEach(e => e.remove());
    if (card && followBottom) body.scrollTop += card.el.getBoundingClientRect().top - y; // 題目留在原位
    lastTop = body.scrollTop; // 內容變短造成的位移不是使用者捲的
  }
  nowEl = focus = null; scheduleBack();
}
function findTarget(sec, t) {
  if (!t) return null;
  if (t.type === 'code') return sec.querySelectorAll(':scope > .code')[t.nth] || null;
  if (t.type === 'fig') return sec.querySelectorAll(':scope > figure, :scope > .fig')[t.nth] || null;
  if (t.type === 'aside') return sec.querySelectorAll(':scope > .aside')[t.nth] || null;
  if (t.type === 'conclude') return sec.querySelectorAll(':scope > .conclude')[t.nth] || null;
  if (t.type === 'p') return [...sec.querySelectorAll(':scope > p:not(.lead)')].find(p => norm(p.textContent).startsWith(t.text)) || null;
  return null;
}
function pointAt(targetOrList) {
  clearPoint();
  const list = Array.isArray(targetOrList) ? targetOrList : (targetOrList ? [targetOrList] : []);
  if (!list.length) return;
  const sec = where && document.getElementById('s' + where);
  if (!sec) return;
  const multi = list.length >= 2;
  const resolved = [];
  for (let i = 0; i < list.length; i++) {
    const target = list[i];
    const el = findTarget(sec, target);
    if (!el) continue;
    el.classList.add('tv-now');
    if (el.tagName === 'DETAILS' && !el.open) el.open = true;
    let at = () => el;
    let markEl = target.type === 'code' ? (el.querySelector('.hd') || el) : el;
    if (target.lines && target.type === 'code') {
      const [lo, hi] = target.lines;
      const hit = [...el.querySelectorAll('.ln')].filter(ln => {
        const n = parseInt(ln.querySelector('span.no')?.textContent, 10);
        return n >= lo && n <= hi;
      });
      hit.forEach(ln => ln.classList.add('tv-line'));
      if (hit.length) { at = () => hit[0]; markEl = hit[0]; }
    }
    const numbered = multi && target.parts && target.type === 'fig'; // 編號直接放在那個部分旁邊
    if (target.step) showStep(el.querySelector('.af-fig'), target); // 先換步，才標得到那一步的東西
    if (target.parts) at = showParts(el, target.parts, numbered && String(i + 1));
    if (multi && !numbered) {
      const mark = String(i + 1); // 圓底由 CSS 畫，① 縮在圓底裡會看不清楚
      markEl.dataset.tvMark = markEl.dataset.tvMark ? `${markEl.dataset.tvMark} ${mark}` : mark;
    }
    resolved.push({ target, el, at, i });
  }
  if (!resolved.length) return;
  if (multi) {
    const bar = document.createElement('div');
    bar.className = 'tv-jumps';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', '標示位置');
    for (const item of resolved) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tq-btn tv-jump';
      b.textContent = pointLabel(item.target, item.i);
      b.addEventListener('click', () => {
        nowEl = item.el; focus = item.at;
        scrollToEl(focusNow());
        back.hidden = true;
      });
      bar.append(b);
    }
    if (card) { trackScroll(); card.el.before(bar); follow(showCard); } // 等作答時，題目要留在眼前
    else add(bar);
  }
  nowEl = resolved[0].el; focus = resolved[0].at;
  if (!browsing() && !inView(focusNow())) scrollToEl(focusNow());
  scheduleBack();
}
const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Home', 'End']);
const markScroll = ev => {
  if (ev?.target?.closest?.('.tv')) return; // 捲面板不算捲走正文
  if (Date.now() - userScrollAt > 1000) client?.log('讀者捲動頁面'); userScrollAt = Date.now(); };
addEventListener('wheel', markScroll, { passive: true });
addEventListener('touchmove', markScroll, { passive: true });
addEventListener('keydown', ev => { if (ev.target?.tagName !== 'INPUT' && SCROLL_KEYS.has(ev.key) && !(ev.key === ' ' && ev.target?.closest?.('button, summary'))) markScroll(ev); });
addEventListener('click', ev => { if (ev.target?.closest?.('a[href^="#"]')) markScroll(ev); }); // 從目錄跳到別節
addEventListener('scroll', scheduleBack, { passive: true });
addEventListener('resize', scheduleBack, { passive: true });

// 面板寬度：拖曳左緣，或用方向鍵。存的是使用者選的寬度；視窗變窄時只暫時縮小，不改掉它
const WIDTH = 'tutor:panel-width', W = { min: 320, max: 720, base: 400, text: 480, step: 16 }; // text：至少留給正文的寬度
const grip = $('.tv-grip'), canSize = matchMedia('(min-width:900px) and (min-height:500.02px)'), sideways = matchMedia('(min-width:560px) and (max-height:500px) and (orientation:landscape)');
const maxWidth = () => Math.max(W.min, Math.min(W.max, innerWidth - W.text));
const clampWidth = w => Math.round(Math.min(Math.max(w, W.min), maxWidth()));
let wanted = W.base;
try { const v = parseFloat(localStorage.getItem(WIDTH)); if (v >= W.min && v <= W.max) wanted = v; } catch { /* 讀不到就用預設寬度 */ }
const saveWidth = () => { try { localStorage.setItem(WIDTH, wanted); } catch { /* 只在這一頁有效 */ } };
function fitWidth() {
  const w = clampWidth(wanted), c = document.body;
  c.style.setProperty('--tv-user', `${w}px`);
  c.classList.toggle('tv-tight', sideways.matches || (canSize.matches && innerWidth - w < 960)); // 放不下目錄和正文，就收起目錄
  for (const [k, v] of [['valuemin', W.min], ['valuemax', maxWidth()], ['valuenow', w], ['valuetext', `${w} 像素`]]) grip.setAttribute(`aria-${k}`, v);
}
function setWidth(w) {
  wanted = clampWidth(w);
  keepPlace(fitWidth);
  badges.forEach(f => f()); scheduleBack();
}
let drag = null; // { x, w, to, raf }
const dragTo = () => { drag.raf = 0; setWidth(drag.to); };
grip.addEventListener('pointerdown', ev => {
  if (ev.button || !ev.isPrimary) return;
  grip.setPointerCapture(ev.pointerId);
  drag = { x: ev.clientX, w: clampWidth(wanted), to: null, raf: 0 };
  document.body.classList.add('tv-drag');
});
grip.addEventListener('pointermove', ev => {
  if (!drag || (drag.to === null && ev.clientX === drag.x)) return;
  drag.to = drag.w + drag.x - ev.clientX;
  if (!drag.raf) drag.raf = requestAnimationFrame(dragTo); // 每一格最多重排一次
});
grip.addEventListener('lostpointercapture', () => { // 放開和被系統中斷都會到這裡
  if (!drag) return;
  if (drag.raf) { cancelAnimationFrame(drag.raf); dragTo(); }
  if (drag.to !== null) saveWidth(); // 只是點一下，不改存著的寬度
  drag = null; document.body.classList.remove('tv-drag');
});
grip.addEventListener('dblclick', () => { setWidth(W.base); saveWidth(); });
grip.addEventListener('keydown', ev => {
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const now = clampWidth(wanted), by = W.step * (ev.shiftKey ? 4 : 1);
  const to = { ArrowLeft: now + by, ArrowRight: now - by, Home: W.min, End: W.max, Enter: W.base }[ev.key]; // 往左是把分隔線往左移，面板變寬
  if (to === undefined) return;
  ev.preventDefault(); setWidth(to); saveWidth();
});
fitWidth();

back.addEventListener('click', () => { const el = homeEl(); userScrollAt = 0; moving(); if (el) scrollToEl(el); back.hidden = true; });

let card = null, where = null, claudeLessonId = null;
let finishClaudeLesson = null;
let autoPointed = false; // 這一題作答後，服務已經標好接下來要講的地方
const receivedText = () => (autoPointed ? '已收到，看標示的地方聽講解' : '已收到，等家教接話');
// 確認題會和講解一起出現，先請使用者聽完
const askText = () => (card?.q.kind === 'confirm' ? '先聽講解，再作答' : '等你作答');
/** 等作答時面板變高，控制列也跟著換 */
function setCard(c) { card = c; document.body.classList.toggle('tv-ask', !!c); drawBar(); }
function dismissCard() {
  if (!card) return;
  const { el } = card;
  el.dataset.done = '1';
  delete el.dataset.qid; // 之後跳回這一節時，同一題可以再出一次
  el.querySelectorAll('.tq-opt').forEach(b => { b.disabled = true; });
  const out = el.querySelector('.tq-out');
  if (out && !out.textContent.trim()) {
    const p = document.createElement('p');
    p.className = 'tq-note';
    p.textContent = '這題沒有作答，已經收掉。';
    out.replaceChildren(p);
  }
  setCard(null);
}
const showCard = () => { if (card) toTop(card.el); };
function showQuestion(q) {
  if ((card && card.q.question_id === q.question_id) || body.querySelector(`[data-qid="${q.question_id}"]`)) return;
  if (card) dismissCard();
  talk = null; autoPointed = false;
  const el = document.createElement('div'); el.className = 'tq'; el.dataset.qid = q.question_id; el.setAttribute('role', 'group');
  el.innerHTML = `<div class="tq-h"><b>${q.kind === 'probe' ? '先想一想' : '確認一下'}</b><span>${isClaude ? '點選後家教會接著講' : '點選，或直接說出答案'}</span><span class="tq-cur">目前作答</span></div><p class="tq-q">${fmt(q.question)}</p>
    <div class="tq-opts">${q.options.map(o => `<button type="button" class="tq-opt" data-k="${o.key}"><span class="k">${o.key}</span><span>${fmt(o.text)}</span></button>`).join('')}</div><div class="tq-out"></div>`;
  el.querySelectorAll('.tq-opt').forEach(b => b.addEventListener('click', async () => {
    el.querySelectorAll('.tq-opt').forEach(x => { x.disabled = true; });
    resumeFollow();
    try {
      if (isClaude) {
        const res = await api('answer', { id: claudeLessonId, question_id: q.question_id, choice: b.dataset.k });
        showGrade(res.result);
        $('.tv-st').textContent = receivedText();
      } else {
        await client.pick(q.question_id, b.dataset.k);
      }
    }
    catch (e) {
      if (client && !client.id) return client.fail(e.message);
      note(e.message, 'err'); if (!el.dataset.done) el.querySelectorAll('.tq-opt').forEach(x => { x.disabled = false; });
    }
  }));
  el.tabIndex = -1; trackScroll(); body.append(el); setCard({ q, el }); follow(showCard);
}
function showGrade(r, replay) {
  if (!replay && !r.already_answered) record(r); // 放在檢查題目卡之前：畫面上沒有這張卡，作答一樣算數
  if (!card || card.q.question_id !== r.question_id) return;
  trackScroll();
  const { el } = card; el.dataset.done = '1';
  el.querySelectorAll('.tq-opt').forEach(b => {
    b.disabled = true;
    if (b.dataset.k === r.choice) b.classList.add(r.kind === 'probe' ? 'pick' : r.correct ? 'ok' : 'no');
    if (r.answer && b.dataset.k === r.answer.key) b.classList.add('ok');
  });
  const out = el.querySelector('.tq-out');
  if (r.kind === 'probe' && isClaude) {
    const msg = r.source === 'voice'
      ? (r.choice ? `已記錄你說的答案：${r.choice}` : '已記錄為：不確定')
      : '已收到你的選擇';
    out.innerHTML = `<p class="tq-note"></p>${r.reply ? `<div class="tq-fb"><p>${fmt(r.reply)}</p></div>` : ''}`;
    out.querySelector('.tq-note').textContent = msg;
  } else if (r.kind === 'confirm') {
    const prefix = isClaude && r.source === 'voice'
      ? (r.choice ? `已記錄你說的答案：${r.choice}` : '已記錄為：不確定')
      : '';
    out.innerHTML = `${prefix ? '<p class="tq-note"></p>' : ''}${r.choice ? `<div class="tq-fb ${r.correct ? 'ok' : 'no'}"><p><b>${r.correct ? '答對了。' : '還差一點。'}</b>${fmt(r.why)}</p></div>` : r.answer ? '' : '<div class="tq-fb"><p>沒關係，先聽一次講解，再換一題。</p></div>'}${r.answer ? `<div class="tq-fb"><p><b>答案是 ${r.answer.key}。</b>${fmt(r.answer.why)}</p></div>` : ''}`;
    if (prefix) out.querySelector('.tq-note').textContent = prefix;
  }
  talk = null; setCard(null); follow();
}

const TEXT = { idle: '準備好就按開始', connecting: '連線中', live: status.mock ? '換你，點選或打字回答' : '換你說，我在聽', paused: '已暫停', ended: '已結束', error: '出了問題' };
/** 控制列。實心的主按鈕最多一顆：等作答時沒有，講解時是插話，這一節有結果後是往下（要不要往下由使用者決定） */
function drawBar() {
  if (isClaude) return;
  const live = client?.state === 'live' && !!client.lesson, done = live && client.done, end = done && client.last;
  btn.skip.hidden = !live || done || client.last;
  btn.next.hidden = !done || end;
  btn.hush.hidden = !live || client.duplex || !speaker.playing();
  btn.hush.classList.toggle('main', !card && !done);
  // 最後一節上完，下一步就是結束，所以從「⋯」移到控制列
  if (end !== (btn.stop.parentElement !== more)) end ? btn.pause.before(btn.stop) : more.append(btn.stop);
  btn.stop.classList.toggle('main', end);
}
function openMore(on) { more.hidden = !on; dots.setAttribute('aria-expanded', String(on)); }
dots.addEventListener('click', () => openMore(more.hidden));
more.addEventListener('click', ev => { if (ev.target.closest('button')) openMore(false); });
document.addEventListener('click', ev => { if (!more.hidden && !more.contains(ev.target) && ev.target !== dots) openMore(false); });
panel.addEventListener('keydown', ev => { if (ev.key === 'Escape' && !more.hidden) { openMore(false); dots.focus(); } });
function render({ state, detail }) {
  $('.tv-st').textContent = detail && state !== 'error' ? `${TEXT[state]}：${detail}` : TEXT[state];
  const active = ['connecting', 'live', 'paused'].includes(state), retry = state === 'error' && client && client.id;
  pick.hidden = active || !!retry;
  btn.start.hidden = active || !!retry; btn.pause.hidden = !['connecting', 'live'].includes(state);
  btn.resume.hidden = state !== 'paused' && !retry; btn.stop.hidden = !active && !retry;
  if (site) { btn.key.hidden = active; btn.again.hidden = true; if (['idle', 'ended'].includes(state)) offerAgain(); }
  say.hidden = state !== 'live'; $('.tv-mic').hidden = state !== 'live' || !!status.mock;
  turnState = null; drawBar();
  reflow('tv-live', active || !!retry);
  // 面板收起時課還在進行，按鈕要看得出麥克風有沒有開
  opener.textContent = { live: '● 上課中，打開面板', connecting: '家教連線中', paused: '家教已暫停，打開面板', error: '家教出了問題，打開面板' }[state] || '語音家教';
  if (demo) opener.textContent = '打開示範';
  if (state === 'error') {
    clearPoint();
    if (!client?.id) { dismissCard(); P.endLive(); if (where) pick.value = where; }
    note(detail, 'err');
  }
  if (state === 'paused' || state === 'error') mic.release(); // 暫停時不佔用麥克風
}

let client = null, turnState = null;
// 讓使用者隨時知道現在輪到誰說話
setInterval(() => {
  if (client?.state !== 'live') return;
  if (demo) return void demoStatus();
  const talking = speaker.playing(), done = !!client.lesson && client.done, s = [talking, client.duplex, done].join();
  if (s === turnState) return;
  turnState = s;
  $('.tv-st').textContent = !talking ? (done ? `${client.last ? '最後一節' : '這一節'}上完了，可以繼續問` : TEXT.live) : client.duplex ? '家教正在講，可以直接插話' : '家教正在講';
  drawBar(); $('.tv-mic').classList.toggle('off', talking && !client.duplex);
}, 150);
// 認得出是耳機就能直接插話；使用者也可以自己打開，記在這個瀏覽器
const DUPLEX = 'tutor:duplex', allow = $('.tv-more input'), echo = $('#tv-echo');
try { allow.checked = localStorage.getItem(DUPLEX) === '1'; } catch { /* 讀不到就用自動偵測 */ }
const setDuplex = async () => {
  const phones = await mic.headphones().catch(() => false);
  echo.hidden = !allow.checked || phones;
  if (!client) return;
  client.duplex = phones || allow.checked;
  client.log(phones ? '耳機：可直接插話' : allow.checked ? '手動允許直接插話' : '喇叭：講話時不收音');
};
allow.addEventListener('change', () => { try { localStorage.setItem(DUPLEX, allow.checked ? '1' : '0'); } catch { /* 這一頁照樣有效 */ } setDuplex(); });
let demoOver = false;
const demoSay = t => { const st = $('.tv-st'); if (st.textContent !== t) st.textContent = t; };
const demoStatus = () => demoSay(demoOver ? '示範結束' : card ? '換你，點選答案' : '家教正在講');
/** 示範走完：給三個出口 */
function endDemo() {
  demoOver = true; demoStatus(); clearPoint();
  const el = demoExits({ root: demoRoot, first: demo.script.first });
  add(el); resumeFollow();
  if (!panel.hidden) el.querySelector('a').focus({ preventScroll: true });
}
const demoWith = demo?.options({ onEnd: endDemo });
const mic = isClaude || status.mock ? silent : new Mic(), speaker = demoWith?.speaker || (isClaude ? null : new Speaker());
// 音量條：看得出麥克風有沒有收到聲音。8 秒完全無聲就直接說是哪一支麥克風
let quiet = 0, top = 0, frames = 0;
mic.onLevel = v => {
  $('.tv-mic i').style.transform = `scaleX(${Math.min(1, v * 6)})`;
  top = Math.max(top, v); quiet = v > 0.001 ? 0 : quiet + 1;
  if (quiet === 200) note(`沒有收到麥克風的聲音。目前用的是「${mic.label}」，請到 Chrome 網址列旁的麥克風設定換一支，或檢查是否靜音。`, 'err');
  if (++frames % 125 === 0) { client?.log(`麥克風 ${mic.label} 5 秒內最大音量 ${top.toFixed(4)}`); top = 0; }
};
const handlers = {
  state: render,
  lesson(l) {
    if (site && l.previous) {
      const { file, kept } = l.previous;
      note(!file ? '教材更新過，上次沒上完的課不能存成筆記。確認過的進度都還在。' : kept ? `上次沒上完的課已存成筆記：${file}` : '上次沒上完的課存不進這個瀏覽器，請現在下載。', file && kept ? 'sys' : 'err');
      if (file && !kept) site.downloads({ file }).then(add);
    }
    if (!demo) P.setLive(bank, l.records);
    drawBar();
    if (where === l.section.n) return;
    const first = where == null;
    where = l.section.n; talk = null; clearPoint();
    note(`第 ${l.section.n} 節：${l.section.title}`);
    showSection(l.section.n, { first });
  },
  question: showQuestion, graded: showGrade, section() { dismissCard(); }, point: pointAt,
  me: t => caption('me', t), tutor: t => caption('ai', t), turn() { talk = null; },
  ended(e) { P.endLive(); where = null; clearPoint(); note(`${site && !e.kept ? '這個瀏覽器不能存檔，請現在下載。筆記' : e.transcript ? '筆記和逐字稿已存' : '筆記已存'}：${e.file}${e.review_only ? '（還有待複習的節）' : e.wip ? '（還沒走完，標成 wip）' : ''}`); if (e.unsaved) note('逐字稿少了最後幾句，沒有存到。', 'err'); if (site) site.downloads(e).then(add); mic.release(); dismissCard(); },
};

/** resume：網站版接著上次沒下課的那一堂 */
async function begin(resume) {
  if (btn.start.disabled) return; // 連按兩下會開兩堂課，兩個都計費
  btn.start.disabled = true; if (btn.again) btn.again.disabled = true;
  demoOver = false;
  body.replaceChildren(); clearPoint(); where = null; client = null; setCard(null); talk = null; resumeFollow();
  try {
    await speaker.unlock();
    await mic.allow(); // 先拿到麥克風授權再連線
    reflow('tv-live', true); // 先收起頁面上的題目，再捲到要上的那一節
    client = new LiveClient({ api, speaker, mic, on: (t, d) => handlers[t](d), ...demoWith });
    await setDuplex();
    await client.start({ bank, section: +pick.value, ...(resume && { resume }) });
  } catch (e) {
    note(e.name === 'NotAllowedError' ? '瀏覽器沒有麥克風權限。請在網址列旁允許麥克風，再按一次開始。' : e.message, 'err');
    if (!client || !client.id) { mic.release(); render({ state: 'idle' }); }
  } finally { btn.start.disabled = false; if (btn.again) btn.again.disabled = false; }
}
btn.start.addEventListener('click', () => begin(false));
// ---- 網站版：自己的 API key、接著上次 ----
async function offerAgain() {
  const { lesson } = await api('unfinished', { bank }).catch(() => ({ lesson: null }));
  if (!['idle', 'ended'].includes(client?.state || 'idle')) return; // 等的時候已經開始上課
  btn.again.hidden = !lesson || !status.hasKey;
  if (lesson) btn.again.textContent = `接著上次的第 ${lesson.section.n} 節`;
  btn.start.classList.toggle('main', btn.again.hidden);
}
function askKey() {
  if (body.querySelector('.tk')) return body.querySelector('.tk input').focus();
  const f = site.keyForm(({ kept }) => {
    f.remove(); status.hasKey = true; btn.start.disabled = false;
    note(kept ? '已儲存。' : '這個瀏覽器不能儲存，key 只在這一頁有效。');
    if (client?.id && client.state === 'error') return btn.resume.focus(); // 換好 key 就能接著上
    render({ state: 'idle' }); btn.start.focus();
  });
  if (!status.hasKey && window.TutorIntro) f.insertAdjacentHTML('afterbegin', `<p class="tk-demo"><a class="tq-btn" href="${window.TutorIntro.demo}">先看示範</a><span>約 2 分鐘，不用 key</span></p>`);
  body.append(f); resumeFollow(() => toTop(f)); f.querySelector('input').focus({ preventScroll: true }); // 手機上也要從說明看起
}
if (site) { btn.again.addEventListener('click', () => begin(true)); btn.key.addEventListener('click', askKey); }
btn.next.addEventListener('click', () => { btn.next.hidden = true; resumeFollow(); client.nextSection().catch(e => client.fail(e.message)); });
btn.skip.addEventListener('click', () => { btn.skip.hidden = true; resumeFollow(); client.nextSection({ skip: true }).catch(e => client.fail(e.message)); });
btn.hush.addEventListener('click', () => client.hush());
btn.pause.addEventListener('click', () => client.pause());
btn.resume.addEventListener('click', async () => { try { await mic.allow(); await client.resume(); } catch (e) { note(e.message, 'err'); } });
btn.stop.addEventListener('click', () => {
  resumeFollow(); // 筆記和下載連結會出現在最下面
  if (isClaude) {
    if (!claudeLessonId) return;
    btn.stop.disabled = true;
    api('end', { id: claudeLessonId })
      .then(res => { if (res?.lesson?.ended && finishClaudeLesson) finishClaudeLesson(res.lesson.ended); })
      .catch(e => { note(e.message, 'err'); btn.stop.disabled = false; });
    return;
  }
  client.stop().catch(e => (client.id ? note(e.message, 'err') : client.fail(e.message)));
});
say.addEventListener('submit', ev => { ev.preventDefault(); const i = say.querySelector('input'); const t = i.value.trim(); if (t) { resumeFollow(); client.type(t); } i.value = ''; });
opener.addEventListener('click', () => { panel.hidden = false; opener.hidden = true; if (site && !status.hasKey) askKey(); reflow('tv-on', true); scheduleBack(); if (card) resumeFollow(showCard); else if (followBottom && !body.querySelector('.tk')) follow(); (isClaude ? (card?.el.querySelector('.tq-opt:not(:disabled)') ? card.el : $('.tv-x')) : [...panel.querySelectorAll('.tv-ft button')].find(b => b.offsetParent) || $('.tv-x')).focus({ preventScroll: true }); }); // Claude 版的第一個按鈕是下課，焦點放那裡會誤按；也不放在選項上，連按 Enter 會送出答案
$('.tv-x').addEventListener('click', () => { panel.hidden = true; opener.hidden = false; reflow('tv-on', false); scheduleBack(); opener.focus(); });

if (isClaude) {
  const st = $('.tv-st');
  const ft = panel.querySelector('.tv-ft');
  panel.setAttribute('aria-label', '語音上課');
  $('.tv-hd b').textContent = '語音上課';
  opener.textContent = '語音上課';
  pick.hidden = true; say.hidden = true; $('.tv-mic').hidden = true;
  Object.values(btn).forEach(b => { b.hidden = true; });
  ft.hidden = true; dots.hidden = true; btn.pause.before(btn.stop); // 只有下課一個按鈕，不用收進「⋯」
  st.textContent = '等待連線';
  let lastSection = null, claudeEnded = false, movedText = '';
  const syncClaudeControls = () => {
    const active = !!claudeLessonId && !claudeEnded && !movedText;
    ft.hidden = !active;
    btn.stop.hidden = !active;
    btn.stop.disabled = false;
  };
  finishClaudeLesson = info => {
    if (claudeEnded) return;
    claudeEnded = true;
    P.endLive(); where = null;
    clearPoint();
    dismissCard();
    st.textContent = '已結束';
    syncClaudeControls();
    reflow('tv-live', false); // 正文的題目放回來
    note(info?.file ? `筆記已存：${info.file}` : '已結束。');
    if (info?.resume) note(info.review_only ? `還有待複習的節，下次從第 ${info.resume} 節複習。` : `還沒上完，下次從第 ${info.resume} 節接著上。`);
  };
  const setClaudeSection = (sec, instant) => {
    if (!sec) return;
    where = claudeEnded ? null : sec.n; // 下課後重連會重播，不要又出現按鈕
    if (lastSection === sec.n) return;
    const first = lastSection == null;
    lastSection = sec.n; clearPoint(); dismissCard();
    note(`第 ${sec.n} 節：${sec.title}`);
    showSection(sec.n, { instant, first });
  };
  // 課堂在另一回：給連結，不自動跳頁。只留最新的一行
  const showElsewhere = ev => {
    const live = claudeLessonId && !claudeEnded;
    if (ev.lesson?.ended && !live) return; // 那一回也下課了，不用過去
    if (!claudeEnded) {
      movedText = live ? '課堂已移到另一回' : '課堂在另一回';
      st.textContent = movedText; where = null;
      clearPoint(); dismissCard(); syncClaudeControls();
    }
    const href = `/${ev.page}?tutor=claude`, old = body.querySelector('.tv-else');
    if (old?.querySelector('a').getAttribute('href') === href) return;
    old?.remove();
    const p = line('tv-else', '課堂在另一回：<a></a>'), a = p.querySelector('a');
    a.href = href; a.textContent = ev.title || ev.page;
    follow();
  };
  // 面板收起時，按鈕要看得出有題目在等、或已經斷線
  new MutationObserver(() => {
    const t = st.textContent, bad = /中斷/.test(t);
    st.classList.toggle('err', bad);
    opener.textContent = bad ? `${t.split('，')[0]}，打開面板` : claudeEnded ? '已下課，打開面板' : movedText ? `${movedText}，打開面板` : card ? '● 有一題等你作答，打開面板' : claudeLessonId ? '● 上課中，打開面板' : '語音上課';
  }).observe(st, { childList: true, characterData: true, subtree: true });
  // 每個分頁佔一條連線，瀏覽器對同一個服務最多 6 條。沒在上課的分頁到背景時就放掉，回到前景再接（服務會重播目前的課堂）
  let es = null;
  const inClass = () => claudeLessonId && !claudeEnded && !movedText;
  const letGo = () => { if (es && document.hidden && !inClass()) { es.close(); es = null; } };
  const listen = () => {
    es = new EventSource('/api/tutor/events');
    es.addEventListener('open', () => {
      if (claudeEnded) st.textContent = '已結束';
      else if (movedText) st.textContent = movedText;
      else if (card) st.textContent = askText();
      else if (!claudeLessonId) st.textContent = '等待上課';
      else if (!st.textContent || st.textContent.startsWith('連線中斷') || st.textContent.startsWith('等待')) st.textContent = '上課中';
    });
    es.addEventListener('error', () => { st.textContent = '連線中斷，請確認 node tutor/server.js 還在跑'; });
    es.addEventListener('message', e => {
      let ev;
      try { ev = JSON.parse(e.data); } catch { return; }
      if (ev.type === 'idle') { // 服務重開過，原本的課已經不在
        if (claudeLessonId && !claudeEnded) { finishClaudeLesson(); st.textContent = '課堂已中斷'; note('本機服務重新啟動過，這堂課已經結束。服務正常關閉時，上課筆記會先存好。請對家教說「開始學習」接著上。', 'err'); }
        else if (!claudeLessonId && !body.childElementCount) note('還沒有開始上課。請對 Claude Code 或 Antigravity 說「開始學習」。');
        return;
      }
      if (ev.bank && ev.bank !== bank) { if (ev.type === 'start') showElsewhere(ev); return; }
      if (ev.page && !location.pathname.endsWith('/' + ev.page)) return;
      const l = ev.lesson;
      if (movedText) { movedText = ''; body.querySelector('.tv-else')?.remove(); syncClaudeControls(); }
      if (l?.id && l.id !== claudeLessonId) {
        body.replaceChildren(); clearPoint(); setCard(null); talk = null; lastSection = null; where = null; resumeFollow();
        claudeLessonId = l.id; claudeEnded = false;
        syncClaudeControls();
      }
      if (claudeLessonId && !l?.ended) reflow('tv-live', true);
      if (l?.records && !l.ended) P.setLive(bank, l.records);
      if (ev.type === 'start') {
        setClaudeSection(l?.section, !!ev.replay);
        if (l?.ended) finishClaudeLesson(l.ended);
        else { st.textContent = '上課中'; syncClaudeControls(); }
      } else if (ev.type === 'tool') {
        if (l?.section) setClaudeSection(l.section, !!ev.replay);
        if (ev.name === 'point_at') {
          const targets = ev.result?.targets?.length ? ev.result.targets : ev.result?.target;
          pointAt(targets);
          autoPointed = !!ev.result?.auto && !ev.replay;
          if (!claudeEnded) st.textContent = card ? askText() : autoPointed ? receivedText() : '上課中';
        } else if (ev.name === 'show_question') {
          if (!claudeEnded) { showQuestion(ev.result); st.textContent = askText(); }
        } else if (ev.name === 'submit_answer') {
          showGrade(ev.result, ev.replay);
          if (!claudeEnded) st.textContent = receivedText();
        } else if (ev.name === 'next_section' || ev.name === 'goto_section') {
          if (ev.result?.moved) { dismissCard(); if (!claudeEnded) st.textContent = '上課中'; }
          else if (ev.result?.finished) note('這是最後一節。');
        } else if (ev.name === 'end_session') {
          finishClaudeLesson(ev.result);
        }
      } else if (ev.type === 'answer') {
        if (l?.section) setClaudeSection(l.section, !!ev.replay);
        showGrade(ev.result, ev.replay);
        if (!claudeEnded) st.textContent = receivedText();
      }
    });
    es.addEventListener('message', letGo); // 在背景時下課，或課堂移到另一回
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !es) listen(); else letGo(); });
  listen();
  opener.click();
} else {
  navigator.mediaDevices?.addEventListener('devicechange', setDuplex);
  addEventListener('beforeunload', ev => { if (!demo && (!site || client?.lesson?.volatile) && client && (['connecting', 'live', 'paused'].includes(client.state) || (client.state === 'error' && client.id))) ev.preventDefault(); }); // 離開會丟掉還沒存的筆記
  render({ state: 'idle' }); setDuplex();
  if (demo) { pick.value = demo.script.section; opener.click(); btn.start.click(); body.focus({ preventScroll: true }); }
  else if (site && !status.hasKey) { btn.start.disabled = true; $('.tv-st').textContent = '先貼上 API key'; }
  else if (status.mock) note('示範模式：假的模型，只有字幕，沒有聲音。用來試出題和作答的流程。');
  else if (!status.hasKey) { btn.start.disabled = true; $('.tv-st').textContent = '還不能開始'; note('還沒有金鑰。請把 tutor/.env.example 複製成 tutor/.env，填好後重新啟動服務。', 'err'); }
  if (new URLSearchParams(location.search).has('tutor')) opener.click();
}
