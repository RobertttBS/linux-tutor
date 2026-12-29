// 公開頁的選擇題。沒有 AI、沒有金鑰，也不送出任何資料。
// 語音家教只在兩種情況出現：網址是 localhost 而且本機服務在跑，或網站版（<html data-tutor="static">）。
(function () {
'use strict';
const bank = window.TUTOR_BANK;
if (!bank) return;
const ROOT = (document.currentScript && document.currentScript.dataset.root) || '../../';
const KEYS = ['A', 'B', 'C', 'D'];
const STORE = 'tutor:' + bank.id;
const P = window.TutorProgress;

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/-&gt;/g, '<span class="tq-nb">-&gt;</span>'); // -> 不能斷成兩行
const node = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };

let saved = {};
const load = () => { try { const v = JSON.parse(localStorage.getItem(STORE)); saved = v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch (e) { /* 讀不到就用這一頁記得的 */ } };
load();
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(saved)); } catch (e) { /* 無痕模式存不了，照常作答 */ } };
// 存選了第幾個，加上題目和選項的雜湊。題目改過就對不上，當成沒作答；只存數字的舊紀錄也一樣
const sig = q => { let h = 5381; for (const c of JSON.stringify([q.q, q.options.map(o => [o.text, !!o.correct])])) h = (h * 33 ^ c.codePointAt(0)) >>> 0; return h.toString(36); };
// 寫之前先重讀：別的分頁可能剛清掉幾題，不能用這一頁的舊資料蓋回去
let stored = true;
const change = f => { if (stored) load(); f(); save(); try { stored = localStorage.getItem(STORE) === JSON.stringify(saved); } catch (e) { stored = false; } };
const keep = (q, i) => change(() => { saved[q.id] = { i, h: sig(q) }; });
const forget = (...qs) => change(() => qs.forEach(q => delete saved[q.id]));
const pickOf = q => { const v = saved[q.id]; return v && v.h === sig(q) && Number.isInteger(v.i) && v.i >= 0 && v.i < q.options.length ? v.i : null; };

function questionBox(q, { cls, head, note, onPick }) {
  const box = node(`<div class="tq ${cls}" id="q-${esc(q.id)}" role="group" aria-labelledby="t-${esc(q.id)}">
    <div class="tq-h"><b>${esc(head)}</b><span>${esc(note)}</span></div>
    <p class="tq-q" id="t-${esc(q.id)}">${fmt(q.q)}</p>
    <div class="tq-opts">${q.options.map((o, i) => `<button type="button" class="tq-opt" data-i="${i}"><span class="k">${KEYS[i]}</span><span>${fmt(o.text)}</span></button>`).join('')}</div>
    <div class="tq-out" aria-live="polite"></div></div>`);
  box.querySelectorAll('.tq-opt').forEach(b => b.addEventListener('click', () => onPick(+b.dataset.i)));
  return box;
}
const lock = (box, i, cls) => box.querySelectorAll('.tq-opt').forEach((b, k) => { b.disabled = true; if (k === i) { b.classList.add(cls); b.setAttribute('aria-pressed', 'true'); } });
const out = box => box.querySelector('.tq-out');
const REDO = '<button type="button" class="tq-btn quiet tq-redo">重新作答</button>';
/** 回到還沒作答的樣子 */
function blank(box) {
  box.querySelectorAll('.tq-opt').forEach(b => { b.disabled = false; b.classList.remove('pick', 'ok', 'no'); b.removeAttribute('aria-pressed'); });
  out(box).innerHTML = '';
}
/** 讀者自己按重新作答：鍵盤位置放在第一個選項 */
function reset(box) {
  blank(box);
  box.scrollIntoView({ block: 'center' }); box.querySelector('.tq-opt').focus({ preventScroll: true });
}

function statusOf(s) {
  const [a, b] = s.confirm;
  const right = q => { const i = pickOf(q); return i == null ? null : !!q.options[i].correct; };
  if (right(a) === null) return 'open';
  if (right(a) || right(b)) return 'pass';
  return right(b) === null ? 'open' : 'review';
}

// 答完一節的確認題，自動標成學過或待複習
const mark = s => { const st = statusOf(s); if (st !== 'open') P.set(bank.id, s.n, st === 'pass' ? 'passed' : 'review', 'quiz'); };

/** 每一節最後的進度標記：自動更新，也可以自己改 */
function progressBox(s) {
  const box = node(`<div class="tp" role="group" aria-label="第 ${s.n} 節的學習進度"><span class="tp-l">這一節</span>${['open', 'review', 'passed'].map(k => `<button type="button" data-k="${k}">${P.NAME[k]}</button>`).join('')}<span class="tp-err" role="status"></span></div>`);
  box.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { P.error = ''; P.set(bank.id, s.n, b.dataset.k, 'manual'); }));
  const draw = () => {
    const now = P.status(bank.id, s.n);
    box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === now)));
    box.querySelector('.tp-err').textContent = P.error;
  };
  P.onChange(draw); draw();
  return box;
}

function build(s, sec, next) {
  // 1. 探底：放在標題後面、「目標／問題」前面
  const p = s.probe;
  const probe = questionBox(p, { cls: 'probe', head: '先想一想', note: '不計分，選最接近你想法的', onPick: i => { keep(p, i); showProbe(i); } });
  function showProbe(i) {
    const o = p.options[i];
    lock(probe, i, 'pick');
    out(probe).innerHTML = `<div class="tq-fb"><p>${fmt(o.reply)}</p></div>${o.level === 'solid' ? `<a class="tq-btn" href="#q-${esc(s.confirm[0].id)}">已經懂了，直接做確認題</a> ` : ''}${REDO}`;
    out(probe).querySelector('.tq-redo').addEventListener('click', () => { forget(p); reset(probe); });
  }
  sec.querySelector('h2').after(probe);

  // 2. 確認：放在小節最後
  const [q1, q2] = s.confirm;
  const more = `<details class="tq-more"><summary>再想深一點：${fmt(s.deeper.q)}</summary><p>${fmt(s.deeper.a)}</p></details>`;
  const go = next ? `<a class="tq-btn main" href="#s${next.n}">下一節：${esc(next.title)}</a>` : `<a class="tq-btn main" href="#recap">看本回小結</a>`;
  const good = o => `<div class="tq-fb ok"><p><b>答對了。</b>${fmt(o.why)}</p></div>${more}${go} ${REDO}`;
  const wrong = o => `<p><b>還差一點。</b>這個選項常見的想法是：${fmt(o.misconception)}。</p><p>${fmt(o.why)}</p>`;

  const box1 = questionBox(q1, { cls: 'confirm', head: '確認一下', note: '學到這裡，試試看', onPick: i => { drop2(); forget(q2); keep(q1, i); show1(i); mark(s); } });
  sec.append(box1, progressBox(s));
  let box2 = null;
  const drop2 = () => { if (box2) { box2.remove(); box2 = null; } };
  function second(focus) {
    if (box2) return;
    box2 = questionBox(q2, { cls: 'confirm', head: '換一題', note: '同一個觀念，不同情境', onPick: i => { keep(q2, i); show2(i); mark(s); } });
    box1.after(box2);
    if (focus) { box2.scrollIntoView({ block: 'center' }); box2.querySelector('.tq-opt').focus({ preventScroll: true }); }
  }
  // 答對、答錯或只答了一題都能重做。這幾題標出來的進度一起清掉；自己標的和上課的結果留著
  const canRedo = box => out(box).querySelector('.tq-redo').addEventListener('click', () => {
    const marked = statusOf(s) !== 'open';
    forget(q1, q2);
    drop2();
    reset(box1);
    if (marked) P.clearQuiz(bank.id, s.n);
  });
  function show1(i) {
    const o = q1.options[i];
    lock(box1, i, o.correct ? 'ok' : 'no');
    if (o.correct) { out(box1).innerHTML = good(o); canRedo(box1); return; }
    out(box1).innerHTML = `<div class="tq-fb no">${wrong(o)}</div><div class="tq-fb"><p><b>換個角度看：</b>${fmt(s.reteach)}</p></div><button type="button" class="tq-btn main">換一題再試</button> ${REDO}`;
    canRedo(box1);
    out(box1).querySelector('button').addEventListener('click', ev => { ev.currentTarget.hidden = true; second(true); });
  }
  function show2(i) {
    out(box1).querySelector('.tq-redo')?.remove(); // 按鈕只留在最後一題下面
    const o = q2.options[i], r = q2.options.findIndex(x => x.correct);
    lock(box2, i, o.correct ? 'ok' : 'no');
    if (o.correct) { out(box2).innerHTML = good(o); canRedo(box2); return; }
    box2.querySelectorAll('.tq-opt')[r].classList.add('ok');
    out(box2).innerHTML = `<div class="tq-fb no">${wrong(o)}</div><div class="tq-fb"><p><b>答案是 ${KEYS[r]}。</b>${fmt(q2.options[r].why)}</p></div><a class="tq-btn" href="#s${s.n}">回到本節開頭再看一次</a> ${go} ${REDO}`;
    canRedo(box2);
  }
  /** 照存著的作答重畫這一節 */
  return function draw() {
    blank(probe); blank(box1); drop2();
    const a = pickOf(q1), b = pickOf(q2);
    if (pickOf(p) != null) showProbe(pickOf(p));
    if (a != null) show1(a);
    // 上課時第一題說「不確定」不會存，所以可能只有第二題有作答。第一題存過但題目改過的，不算這一種
    if (b != null && (a != null ? !q1.options[a].correct : !saved[q1.id])) { second(false); if (a != null) out(box1).querySelector('button').hidden = true; show2(b); }
  };
}

/** 課堂上判定過的作答寫回頁面，以最近一次為準。進度由課堂自己記，這裡不標 */
function record({ question_id, choice }) {
  const hit = active.find(({ s }) => [s.probe, ...s.confirm].some(q => q.id === question_id));
  if (!hit) return;
  const { probe, confirm: [q1, q2] } = hit.s, q = [probe, q1, q2].find(x => x.id === question_id);
  // 說「不確定」時沒有選項字母：探底題有對應的選項，確認題沒有，就不寫
  const i = choice ? KEYS.indexOf(choice) : q === probe ? q.options.findIndex(o => o.level === 'unsure') : -1;
  if (!q.options[i]) return;
  if (q === q1) forget(q2); // 重上這一節，上次的第二題不算了
  if (q === q2 && pickOf(q1) != null && q1.options[pickOf(q1)].correct) forget(q1); // 會出第二題，代表這次第一題沒答對
  keep(q, i);
  hit.draw();
}

/** 同一章的下一回，從頁面最下面的卡片讀。每章最後一回那裡是「下一章」，不算 */
function nextLesson() {
  const a = [...document.querySelectorAll('.pn a.r')].find(x => x.querySelector('small')?.textContent.startsWith('下一回'));
  return a && { href: a.getAttribute('href'), title: a.textContent.slice(a.querySelector('small').textContent.length).replace(/^第\S+回\s*/, '') };
}

function summary() {
  const st = active.map(({ s }) => P.status(bank.id, s.n));
  active.forEach(({ s }, k) => document.querySelectorAll(`nav.toc a[data-s="${s.n}"]`).forEach(a => {
    a.querySelector('.tq-mark')?.remove();
    a.append(node(`<span class="tq-mark ${{ passed: 'ok', review: 're', open: '' }[st[k]]}">${P.NAME[st[k]]}</span>`));
  }));
  const recap = document.querySelector('#recap');
  if (!recap) return;
  const old = recap.querySelector('.tq-sum'), opened = !!old?.querySelector('details')?.open, focused = !!old?.querySelector('summary') && old.querySelector('summary') === document.activeElement;
  old?.remove();
  const pass = st.filter(x => x === 'passed').length, next = nextLesson();
  const list = k => active.filter((_, i) => st[i] === k).map(({ s }) => `<li><a href="#s${s.n}">${s.n}. ${esc(s.title)}</a></li>`).join('');
  const el = node(`<div class="tq-sum"><p><b>${pass === st.length ? '這一回學完了，' : ''}${pass} / ${st.length} 節學過</b></p>${st.includes('review') ? `<p>待複習：</p><ul>${list('review')}</ul>` : ''}${st.includes('open') ? `<details${opened ? ' open' : ''}><summary>還沒學過 ${st.filter(x => x === 'open').length} 節</summary><ul>${list('open')}</ul></details>` : ''}<p>${next ? `<a class="tq-btn main" href="${esc(next.href)}">下一回：${esc(next.title)}</a> ` : ''}<a class="tq-btn${next ? '' : ' main'}" href="${ROOT}codestory/index.html">看全書進度${next || st.every(x => x === 'open') ? '' : '，接著學'}</a> <button type="button" class="tq-btn quiet">清除這一回的作答</button></p></div>`);
  el.querySelector('button').addEventListener('click', ev => {
    const b = ev.currentTarget; // 清掉就回不來，所以要按第二次才清
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = '確定清除？再按一次'; setTimeout(() => { delete b.dataset.sure; b.textContent = '清除這一回的作答'; }, 5000); return; }
    saved = {}; save(); P.clearQuiz(bank.id).then(() => location.reload());
  });
  recap.append(el);
  if (focused) el.querySelector('summary')?.focus({ preventScroll: true }); // 重畫不能把鍵盤焦點弄丟
}

// 標題對不上，代表頁面重建後題庫沒跟上。那一節就不放題目，避免問錯。
const active = [];
for (const s of bank.sections) {
  const sec = document.getElementById('s' + s.n);
  const title = sec && sec.querySelector('h2 span:last-child');
  if (!title || title.textContent !== s.title) { console.warn(`題庫和頁面對不上，略過第 ${s.n} 節`); continue; }
  active.push({ s, sec });
}
active.forEach((x, i) => { x.draw = build(x.s, x.sec, active[i + 1] && active[i + 1].s); x.draw(); });
if (active.length) { summary(); P.onChange(summary); }

function voice(status) {
  window.TUTOR_LOCAL = { status, bank: bank.id, sections: bank.sections.map(s => ({ n: s.n, title: s.title })), fmt, KEYS, record };
  const m = document.createElement('script'); m.type = 'module'; m.src = ROOT + 'tutor/web/voice.mjs';
  document.body.append(m);
}
// 網站版：沒有服務，課堂在瀏覽器裡跑。其他公開網址（例如 GitHub Pages）兩段都不會執行
if (document.documentElement.dataset.tutor === 'static') voice({ site: true });
else if (['localhost', '127.0.0.1'].includes(location.hostname)) {
  fetch('/api/tutor/status').then(r => (r.ok ? r.json() : null)).then(st => {
    if (st && st.tutor) voice(st);
  }).catch(() => {});
}
})();
