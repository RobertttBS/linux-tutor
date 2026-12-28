// 示範課和第一次來的介紹卡片：每一種選法都走得完，不連網；記住狀態。畫面本身要在瀏覽器裡看
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { loadBank } = require('../lib/bank');
const { loadPage } = require('../lib/page');
const { createApi } = require('../web/static/api.mjs');
const { LiveClient } = require('../web/live-client.mjs');
const { SCRIPT } = require('../web/demo-script.mjs');
const { demoOptions, backTo } = require('../web/demo-live.mjs');

const WEB = path.join(__dirname, '..', 'web');
const bank = loadBank(SCRIPT.bank), sec = bank.sections[SCRIPT.section - 1], page = loadPage(SCRIPT.page);
const load = async () => ({ bank, page });
const makeApi = () => createApi({ cfg: {}, load, getKey: () => '', db: { get: async () => undefined, put: async () => {}, del: async () => {} }, progress: { status: () => 'open', set() {} } });

/** 照 picks 選答案，回傳過程中發生的事 */
async function play(picks) {
  const ev = [], [probe, c1, c2] = picks;
  return new Promise((ok, no) => {
    const timer = setTimeout(() => no(new Error(`${picks} 沒有走完：${JSON.stringify(ev.at(-1))}`)), 5000);
    const on = (type, data) => {
      ev.push({ type, data });
      if (type === 'state' && data.state === 'error') no(new Error(data.detail));
      if (type === 'question') client.pick(data.question_id, data.kind === 'probe' ? probe : data.question_id === sec.confirm[0].id ? c1 : c2).catch(no);
    };
    const onEnd = () => { clearTimeout(timer); client.drop(); ok(ev); };
    const client = new LiveClient({ on, ...demoOptions({ api: makeApi(), script: SCRIPT, load, onEnd, pace: 0 }) });
    client.start({ bank: SCRIPT.bank, section: SCRIPT.section }).catch(no);
  });
}
const KEYS = ['A', 'B', 'C', 'D'], keyOf = q => KEYS[q.options.findIndex(o => o.correct)];

test('示範課：52 種選法都走得完，題目、回應、換個講法都來自題庫，全程不連網', async t => {
  const real = globalThis.fetch; let net = 0;
  globalThis.fetch = async () => { net++; throw new Error('示範不能連網'); };
  t.after(() => { globalThis.fetch = real; });
  const right = keyOf(sec.confirm[0]), paths = [];
  for (const p of KEYS) for (const a of KEYS) if (a === right) paths.push([p, a]); else for (const b of KEYS) paths.push([p, a, b]);
  assert.equal(paths.length, 52);
  await Promise.all(paths.map(async picks => {
    const ev = await play(picks), of = type => ev.filter(e => e.type === type).map(e => e.data);
    const said = of('tutor').join(''), wrong = picks.length === 3;
    assert.deepEqual(of('question').map(q => q.question_id), [sec.probe, ...sec.confirm].slice(0, picks.length).map(q => q.id));
    assert.equal(of('graded').length, picks.length);
    const reply = sec.probe.options[KEYS.indexOf(picks[0])].reply;
    assert.equal(said, [SCRIPT.hello, reply, ...SCRIPT.teach.map(x => x.say), ...(wrong ? [sec.reteach] : []), SCRIPT.end].join(''));
    assert.ok(of('point').length >= SCRIPT.teach.filter(x => x.point).length, '講到哪裡就要標到哪裡');
    assert.equal(of('ended').length, 0, '示範不下課，所以不會有筆記');
  }));
  assert.equal(net, 0);
});

test('示範課：講稿指定的位置都在，兩個連結的頁面都存在', async () => {
  const api = makeApi(), { id } = await api('start', { bank: SCRIPT.bank, section: SCRIPT.section });
  for (const { point } of SCRIPT.teach) {
    const { result } = await api('tool', { id, name: 'point_at', args: point });
    assert.equal(result.error, undefined, JSON.stringify(point));
  }
  for (const f of [SCRIPT.page, SCRIPT.first]) assert.ok(fs.existsSync(path.join(WEB, '../..', f)), f);
  assert.equal(bank.page || `codestory/${SCRIPT.bank}.html`, SCRIPT.page);
});

test('離開示範：回到進來的那一頁；從別的網站或直接打開就回首頁', () => {
  const here = 'https://x.test/codestory/a/b?demo', home = 'https://x.test/';
  for (const [from, to] of [['https://x.test/codestory/c/d?tutor', 'https://x.test/codestory/c/d?tutor'], ['https://x.test/', home], ['', home], ['https://other.test/a', home], ['https://x.test/codestory/a/b', home]]) assert.equal(backTo(from, here, home), to, from);
});

/** 在假的頁面裡跑 intro.js。ls 是 null 代表瀏覽器不准存 */
function intro(ls, { wrap = false, search = '' } = {}) {
  const fire = {}, root = { dataset: {} }, hint = { a: {}, removed: false, querySelector: s => (s === 'a' ? hint.a : { addEventListener() {} }) };
  let html = '';
  const document = { currentScript: { dataset: { key: 'KEY', demo: '/d?demo' } }, documentElement: root, addEventListener: (t, f) => { fire[t] = f; }, getElementById: () => (wrap ? { insertAdjacentHTML: (at, h) => { html = h; }, previousElementSibling: hint } : null) };
  const g = { document, location: { search }, URLSearchParams, addEventListener: (t, f) => { fire[t] = f; } };
  Object.defineProperty(g, 'localStorage', { get() { if (!ls) throw new Error('不准存'); return { get length() { return ls.size; }, key: i => [...ls.keys()][i], setItem: (k, v) => ls.set(k, v) }; } });
  g.window = g; vm.runInNewContext(fs.readFileSync(path.join(WEB, 'intro.js'), 'utf8'), g);
  return { root, fire, hint: () => html, api: g.TutorIntro };
}
test('介紹卡片：第一次才有；作答過、設定過 key、按過按鈕都不再出現；切換深淺色不算', () => {
  assert.equal(intro(new Map()).root.dataset.intro, undefined);
  assert.equal(intro(new Map([['cs-theme', 'dark']])).root.dataset.intro, undefined);
  for (const k of ['tutor:05-sched/01', 'tutor-at:x', 'tutor:progress', 'zt-gemini-key', 'tutor:intro', 'zt-intro']) assert.equal(intro(new Map([[k, '1']])).root.dataset.intro, 'seen', k);
  const ls = new Map(), p = intro(ls);
  p.fire.click({ target: { closest: () => ({}) } });
  assert.deepEqual([...ls], [['KEY', '1']]);
  assert.equal(p.root.dataset.intro, undefined, '按下去的當下版面不變'); p.fire.pagehide(); assert.equal(p.root.dataset.intro, 'seen');
});
test('介紹卡片：瀏覽器不准存時，按過之後這一頁仍然換成平常的版面', () => {
  const p = intro(null); assert.equal(p.root.dataset.intro, undefined);
  p.fire.click({ target: { closest: () => ({}) } }); p.fire.pageshow(); assert.equal(p.root.dataset.intro, 'seen');
});
test('教材頁那一行「看示範」：第一次來才有，示範頁自己沒有', () => {
  assert.match(intro(new Map(), { wrap: true }).hint(), /第一次來？看示範/);
  assert.equal(intro(new Map([['tutor:x', '{}']]), { wrap: true }).hint(), '');
  const ls = new Map(); assert.equal(intro(ls, { wrap: true, search: '?demo' }).hint(), ''); assert.ok(ls.has('KEY'), '打開示範就算看過');
});
test('兩個網站共用的檔案要逐字相同（只在兩個 repo 放在一起時檢查）', t => {
  const other = path.join(__dirname, '../../..', 'zephyr-tutor', 'tutor/web');
  if (!fs.existsSync(path.join(other, 'demo-live.mjs'))) return t.skip('旁邊沒有 zephyr-tutor');
  for (const f of ['demo-live.mjs', 'intro.js']) assert.equal(fs.readFileSync(path.join(WEB, f), 'utf8'), fs.readFileSync(path.join(other, f), 'utf8'), f);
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
