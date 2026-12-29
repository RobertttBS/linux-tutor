// 使用導覽：步驟、記住狀態、放在哪些頁。畫面和換頁在瀏覽器測試裡走
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const os = require('os');
const { build, walk } = require('../../tools/build-site');
const WEB = path.join(__dirname, '..', 'web'), read = f => fs.readFileSync(path.join(WEB, f), 'utf8');
const steps = (() => { const g = {}; g.window = g; vm.runInNewContext(read('tour-steps.js'), g); return g.TUTOR_TOUR; })();

test('導覽的步驟：先說怎麼用，再說怎麼設定；格式完整，字不會太長', () => {
  assert.equal(new Set(steps.map(s => s.id)).size, steps.length);
  assert.deepEqual([...steps].map(s => `${s.part} ${s.page} ${s.id}`), ['use home start', 'use home settings', 'use lesson quiz', 'use lesson voice', 'setup lesson get-key', 'setup lesson paste-key', 'setup lesson begin']); // tour.js 認得這幾個 id
  for (const s of steps) { assert.ok(s.title && s.title.length <= 16, s.id); assert.ok(s.text.length >= 20 && s.text.length <= 100, `${s.id} ${s.text.length}`); assert.ok(s.target, s.id); }
  const voice = steps.find(s => s.id === 'voice');
  for (const w of ['自己的 Gemini API key', '費用算在你的 Google 帳號', '18 歲', '不設定也能']) assert.ok(voice.text.includes(w), `按下設定前要先說清楚：${w}`);
});

test('導覽指的按鈕都還在；表單上的字和說明一致', () => {
  const form = read('static/key-form.mjs'), voice = read('voice.mjs'), quiz = read('quiz.js');
  assert.ok(form.includes('aistudio.google.com/apikey') && form.includes('type="password"') && form.includes('>儲存</button>') && form.includes('記住'));
  assert.ok(/class="tv-open"/.test(voice) && /data-do="start">開始</.test(voice) && /data-do="key"/.test(voice) && /class="tv-x"/.test(voice) && quiz.includes("cls: 'probe'"));
});

/** 在假的頁面裡跑 tour.js，只看有沒有自動開始。ls 是 null 代表瀏覽器不准存 */
function open(ls, { lesson = false } = {}) {
  let html = '', asked = 0;
  const hint = { querySelector: () => ({ addEventListener() {} }), remove() {} }, wrap = { insertAdjacentHTML: (w, h) => { html = h; }, previousElementSibling: hint };
  const g = { document: { currentScript: { dataset: { key: 'KEY', home: '/', first: '/a' } }, getElementById: () => (lesson ? wrap : null), querySelectorAll: () => { asked++; return []; }, querySelector: () => null, activeElement: null }, location: { hash: '', pathname: '/', search: '' }, history: { replaceState() {} }, addEventListener() {}, cancelAnimationFrame() {}, setTimeout: () => 0, matchMedia: () => ({}), URL, Date };
  Object.defineProperty(g, 'localStorage', { get() { if (!ls) throw new Error('不准存'); return { get length() { return ls.size; }, key: i => [...ls.keys()][i], setItem: (k, v) => ls.set(k, v) }; } });
  g.window = g; vm.runInNewContext(`${read('tour-steps.js')}\n${read('tour.js')}`, g);
  if (!lesson) g.TutorTour.auto();
  return { started: asked > 0, hint: html };
}
test('導覽只在第一次自動出現；作答過、設定過 key、看過的都不再跳；切換深淺色不算', () => {
  const ls = new Map(); assert.equal(open(ls).started, true); assert.deepEqual([...ls], [['KEY', '1']], '一開始就記住，關掉分頁也不會再跳');
  assert.equal(open(new Map([['cs-theme', 'dark']])).started, true);
  for (const k of ['tutor:x', 'tutor-at:x', 'tutor:progress', 'zt-gemini-key', 'tutor:tour', 'zt-tour']) assert.equal(open(new Map([[k, '1']])).started, false, k);
  assert.equal(open(null).started, false, '記不住的瀏覽器不自動跳，不然每次都會出現');
});
test('從連結直接進教材頁：不跳彈窗，只有第一次給一行', () => {
  assert.match(open(new Map(), { lesson: true }).hint, /第一次來？看怎麼使用/);
  assert.equal(open(new Map([['tutor:x', '1']]), { lesson: true }).hint, '');
});
test('兩個網站的 tour.js 要逐字相同（只在兩個 repo 放在一起時檢查）', t => {
  const repo = path.join(__dirname, '../..'), other = ['zephyr-tutor', 'linux-tutor', 'zephyr_tutor', 'linux_tutor'].map(n => path.join(repo, '..', n, 'tutor/web/tour.js')).find(f => fs.existsSync(f) && !f.startsWith(repo + path.sep));
  if (!other) return t.skip('旁邊沒有另一個 repo');
  assert.equal(read('tour.js'), fs.readFileSync(other, 'utf8'));
});
test('導覽放在首頁和每一回；設定、隱私說明和圖解頁沒有', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tour-')), out = path.join(dir, 'dist'); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const { lessons } = build({ out }), has = walk(out).filter(f => f.endsWith('.html') && fs.readFileSync(path.join(out, f), 'utf8').includes('/tutor/web/tour.js'));
  assert.ok(has.includes('index.html')); assert.equal(has.length, lessons + 1);
  assert.ok(!has.some(f => /^(settings|privacy|404|codeviz)/.test(f)));
  assert.match(fs.readFileSync(path.join(out, 'index.html'), 'utf8'), /data-tour="start">使用導覽</);
});
test('首頁的下一步照建議的閱讀順序，和首頁寫的一致', () => {
  const text = fs.readFileSync(path.join(WEB, '../../site/home.html'), 'utf8').match(/照這個順序：([^。]+)。/)[1].match(/\d+/g).map(Number);
  const lessons = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(ch => ({ id: `c${ch}`, ch, no: 1, title: `t${ch}`, page: `p${ch}`, sections: 1 }));
  const el = { innerHTML: '', querySelector: () => null, append() {} };
  const next = done => {
    const g = { document: { currentScript: { dataset: { root: './' } }, documentElement: { dataset: {} }, createElement: () => ({ content: { firstElementChild: el } }), querySelector: () => el, querySelectorAll: () => [], addEventListener() {} }, location: { hostname: 'x' }, addEventListener() {}, setTimeout, clearTimeout,
      localStorage: { getItem: () => JSON.stringify(Object.fromEntries(done.map(ch => [`c${ch}`, { 1: { s: 'passed', by: 'quiz', at: 1 } }]))) }, TUTOR_INDEX: { whole: true, lessons } };
    g.window = g; vm.runInNewContext(fs.readFileSync(path.join(WEB, 'progress.js'), 'utf8'), g);
    return g.TutorProgress.nextChapter();
  };
  assert.deepEqual(text, [1, 2, 3, 4, 5, 8, 9, 10, 6]);
  const done = [], walked = [];
  for (let n; (n = next(done)); done.push(n)) walked.push(n);
  assert.deepEqual(walked, [...text, 7, 11]);
});
