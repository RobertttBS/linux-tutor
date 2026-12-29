// 網站版：進度合併、Drive 同步、瀏覽器裡的課堂、發佈檢查。不連網，不用真的金鑰
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { REPO, loadPage } = require('../lib/page');
const { loadBank } = require('../lib/bank');
const { startMock } = require('../mock/live');
const { mergeProgress, cleanProgress, pack, unpack } = require('../web/core/merge.mjs');
const { syncProgress, changedSince } = require('../web/static/sync-core.mjs');
const { createDrive } = require('../web/static/drive.mjs');
const { createApi } = require('../web/static/api.mjs');
const { build, audit, csp, parts } = require('../../tools/build-site');
const { fakeDrive, startGoogle } = require('./fake-google');
const { spawnSync } = require('child_process');

const ID = '02-data-structures/01-intrusive-list', B = '02-data-structures/02-hlist';
const m = (s, at, by = 'manual') => ({ s, by, at });

// ---- 合併 ----
test('合併：較晚的為準，改回沒學過也算；不同節都留下', () => {
  const a = { [ID]: { 1: m('passed', 10), 2: m('open', 30) } }, b = { [ID]: { 1: m('review', 20), 2: m('passed', 25) }, [B]: { 1: m('passed', 5) } };
  assert.deepEqual(mergeProgress(a, b), { [ID]: { 1: m('review', 20), 2: m('open', 30) }, [B]: { 1: m('passed', 5) } });
});
test('合併：順序不影響結果，重複合併不會變；沒有時間的舊資料輸給有時間的', () => {
  const S = ['open', 'review', 'passed'], BY = ['quiz', 'manual', 'lesson'];
  let seed = 7; const r = n => (seed = (seed * 48271) % 2147483647) % n;
  const make = () => ({ [ID]: Object.fromEntries([1, 2, 3].filter(() => r(4)).map(n => [n, m(S[r(3)], r(3), BY[r(3)])])) });
  for (let i = 0; i < 500; i++) {
    const [a, b, c] = [make(), make(), make()], ab = mergeProgress(a, b);
    assert.deepEqual(ab, mergeProgress(b, a)); assert.deepEqual(mergeProgress(ab, b), ab);
    assert.deepEqual(mergeProgress(ab, c), mergeProgress(a, mergeProgress(b, c)));
  }
  assert.equal(mergeProgress({ [ID]: { 1: { s: 'passed', by: 'quiz' } } }, { [ID]: { 1: m('open', 1) } })[ID][1].s, 'open');
});
test('雲端或匯入的資料格式不對時丟掉，不會污染物件或畫面', () => {
  const evil = JSON.parse(`{"__proto__":{"1":{"s":"passed","at":1}},"<img>/1":{"1":{"s":"passed","at":1}},"${ID}":{"1":{"s":"<b>","at":1},"0":{"s":"passed","at":1},"2":{"s":"passed","by":"<i>","at":"x"},"3":{"s":"constructor","at":1}}}`);
  assert.deepEqual(cleanProgress(evil), { [ID]: { 2: m('passed', 0) } });
  assert.equal({}[1], undefined);
  assert.equal(cleanProgress({ [ID]: { 1: m('passed', 1e300) } })[ID][1].at, 0, '時間離譜的不能永遠贏');
  assert.throws(() => unpack('linux', { course: 'zephyr', format: 1, progress: {} }), /另一套教材/);
  assert.throws(() => unpack('linux', { course: 'linux', format: 2, progress: {} }), /較新的版本/);
  for (const bad of [null, [], 5, {}]) assert.throws(() => unpack('linux', bad), /不是學習進度檔/);
});

// ---- Drive ----
const device = start => { let d = start; return { all: () => d, replace: x => { d = x; }, get data() { return d; } }; };
const driveOf = g => createDrive({ token: 'tok', base: 'http://drive', fetchImpl: g.fetch });
test('Drive：兩台離線各改一次，都同步後兩台相同，而且都沒有掉', async () => {
  const g = fakeDrive(), run = d => syncProgress({ drive: driveOf(g), course: 'linux', progress: d });
  const a = device({ [ID]: { 1: m('passed', 1) } }), b = device({ [ID]: { 2: m('review', 2) } });
  const seen = await run(a); await run(b); await run(a);
  assert.deepEqual(a.data, { [ID]: { 1: m('passed', 1), 2: m('review', 2) } }); assert.deepEqual(b.data, a.data);
  assert.equal(g.files.size, 1); assert.ok(changedSince(a, seen));
  const writes = g.writes; await run(a); await run(b); assert.equal(g.writes, writes, '沒有變更就不寫');
  a.replace({ [ID]: { ...a.data[ID], 1: m('open', 9) } }); await run(a); await run(b);
  assert.equal(b.data[ID][1].s, 'open', '改回沒學過要傳到另一台');
});
test('Drive：同時寫被蓋掉的那一次，下次同步會補回去；重複的檔案合成一個', async () => {
  const g = fakeDrive(), a = device({ [ID]: { 1: m('passed', 1) } }), run = d => syncProgress({ drive: driveOf(g), course: 'linux', progress: d });
  await run(a);
  g.files.set([...g.files.keys()][0], { name: 'linux-progress.json', text: JSON.stringify(pack('linux', { [B]: { 1: m('passed', 3) } })) }); // 另一台沒看到 a 的版本就寫了
  g.files.set('dup', { name: 'linux-progress.json', text: JSON.stringify(pack('linux', { [B]: { 2: m('passed', 3) } })) });
  await run(a);
  assert.equal(g.files.size, 1);
  assert.deepEqual(unpack('linux', JSON.parse([...g.files.values()][0].text)), { [ID]: { 1: m('passed', 1) }, [B]: { 1: m('passed', 3), 2: m('passed', 3) } });
});
test('Drive：檔案壞掉、權限不足、斷線時說明原因，不動本機也不覆寫雲端', async () => {
  const g = fakeDrive(); g.files.set('x', { name: 'linux-progress.json', text: '{' });
  const a = device({ [ID]: { 1: m('passed', 1) } }), run = () => syncProgress({ drive: driveOf(g), course: 'linux', progress: a, replace: true });
  await assert.rejects(run(), /壞掉/); assert.equal(g.files.get('x').text, '{');
  g.fail = 401; await assert.rejects(run(), e => e.status === 401); g.fail = 403; await assert.rejects(run(), /權限/);
  g.fail = 'net'; await assert.rejects(run(), /連不到/);
  assert.equal(a.data[ID][1].s, 'passed');
});
test('Drive：403 分得出配額、空間滿和權限；429 是配額；看不懂的 403 當成權限', async () => {
  const ask = (status, body) => createDrive({ token: 'tok', fetchImpl: async () => new Response(body, { status }) }).list('x').then(() => null, e => e);
  const why = reason => JSON.stringify({ error: { errors: [{ domain: 'x', reason, message: '' }], code: 403, message: '' } });
  for (const [status, body, re] of [
    [403, why('rateLimitExceeded'), /更多請求/], [403, why('userRateLimitExceeded'), /更多請求/], [403, why('dailyLimitExceeded'), /更多請求/], [429, why('rateLimitExceeded'), /更多請求/], [429, '', /更多請求/],
    [403, why('storageQuotaExceeded'), /空間滿了/],
    [403, why('insufficientFilePermissions'), /權限/], [403, '{}', /權限/], [403, '<html>', /權限/], [403, 'null', /權限/], [403, '{"error":{"errors":[]}}', /權限/],
  ]) { const e = await ask(status, body); assert.equal(e?.name, 'Error', body); assert.match(e.message, re, `${status} ${body}`); assert.equal(e.status, status); }
});
test('Drive：只要求應用程式資料夾，token 只放在標頭', async () => {
  const g = fakeDrive(); await syncProgress({ drive: driveOf(g), course: 'linux', progress: device({ [ID]: { 1: m('passed', 1) } }) });
  assert.ok(g.log.length >= 2);
  for (const r of g.log) { assert.ok(!r.url.includes('tok'), r.url); assert.equal(r.auth, 'Bearer tok'); }
  assert.ok(g.log.some(r => r.url.includes('spaces=appDataFolder')) && g.log.some(r => String(r.body).includes('"parents":["appDataFolder"]')));
});

// ---- 登入狀態（sync.mjs）：兩個分頁、換帳號、登出、刪除。每個分頁是一份獨立的模組和 sessionStorage ----
async function tabs(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-')), google = await startGoogle(), out = path.join(dir, 'dist'), B2 = fakeDrive();
  B2.user = { displayName: '乙', permissionId: 'p2' }; google.drive.others.tokB = B2;
  build({ out, site: { googleClientId: 'x', driveBase: google.base, syncDelay: 1e6 } });
  const box = () => { const d = new Map(); return { getItem: k => d.get(k) ?? null, setItem: (k, v) => d.set(k, String(v)), removeItem: k => d.delete(k) }; };
  const old = ['window', 'localStorage', 'sessionStorage'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]), put = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
  t.after(() => { for (const [k, d] of old) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; google.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const P = Object.assign(device({}), { refreshView() {}, onChange() {} }); put('window', { TutorProgress: P }); put('localStorage', box());
  let n = 0;
  const open = async (ss = box()) => { const m = await import(`file://${out}/tutor/web/static/sync.mjs?tab=${++n}`); return { ss, m, on: () => { put('sessionStorage', ss); return m; } }; };
  const has = g => { const f = [...g.files.values()][0]; return f ? Object.keys(JSON.parse(f.text).progress).sort() : null; };
  return { A: google.drive, B: B2, P, open, has, inA: { token: 'tok', expiresIn: 3600 }, inB: { token: 'tokB', expiresIn: 3600 } };
}
const one = (id, at = 1) => ({ [id]: { 1: m('passed', at) } });
test('登入：另一個分頁換了帳號，舊分頁不會把兩個帳號混在一起', async t => {
  const r = await tabs(t), a = await r.open(), b = await r.open();
  r.P.replace(one(ID)); r.B.files.set('b', { name: 'linux-progress.json', text: JSON.stringify(pack('linux', one(B))) });
  await a.on().signedIn(r.inA); assert.deepEqual(r.has(r.A), [ID]);
  await b.on().signedIn(r.inB); assert.equal(b.m.state().state, 'choose'); assert.deepEqual(r.has(r.B), [B]);
  await b.m.choose('replace'); assert.deepEqual(Object.keys(r.P.data), [B]);
  await a.on().sync(); assert.equal(a.m.state().state, 'choose');
  assert.deepEqual([r.has(r.A), r.has(r.B), Object.keys(r.P.data)], [[ID], [B], [B]]);
});
test('登入：選了「改用」但還沒成功就換頁或失敗，仍然要重選，不會變成合併', async t => {
  const r = await tabs(t), a = await r.open(); r.P.replace(one(ID)); await a.on().signedIn(r.inA);
  const b = await r.open(); await b.on().signedIn(r.inB); r.B.fail = 500;
  await b.m.choose('replace'); assert.equal(b.m.state().state, 'choose'); assert.match(b.m.state().error, /500/); r.B.fail = null;
  const next = await r.open(b.ss); await next.on().sync(); // 同一個分頁的下一頁
  assert.equal(next.m.state().state, 'choose'); assert.equal(r.has(r.B), null); assert.deepEqual(Object.keys(r.P.data), [ID]);
});
test('登入：第一次上傳失敗、或刪過雲端進度之後，換帳號仍然會先問', async t => {
  const r = await tabs(t), a = await r.open(); r.P.replace(one(ID));
  const real = r.A.handle; r.A.handle = (me, ...x) => (me === 'POST' ? [500, '{}'] : real(me, ...x)); await a.on().signedIn(r.inA); assert.equal(a.m.state().state, 'error'); r.A.handle = real;
  const b = await r.open(); await b.on().signedIn(r.inB); assert.equal(b.m.state().state, 'choose'); assert.equal(r.has(r.B), null);
  await a.on().sync(); assert.deepEqual(r.has(r.A), [ID]); await a.m.removeCloud();
  const c = await r.open(); await c.on().signedIn(r.inB); assert.equal(c.m.state().state, 'choose'); assert.equal(r.has(r.B), null);
});
test('登入：刪除會等進行中的同步做完，其他分頁不會又傳上去；同步途中登出就不再改東西', async t => {
  const r = await tabs(t), a = await r.open(), b = await r.open(); r.P.replace(one(ID)); await a.on().signedIn(r.inA); await b.on().signedIn(r.inA);
  r.P.replace(one(ID, 9)); a.on(); await Promise.all([a.m.sync(), a.m.removeCloud()]); assert.equal(r.has(r.A), null);
  await b.on().sync(); assert.equal(r.has(r.A), null); assert.equal(b.m.state().state, 'out');
  const c = await r.open(); await c.on().signedIn(r.inA); assert.deepEqual(r.has(r.A), [ID], '使用者自己再登入就照常同步');
  r.P.replace({}); let go; r.A.hold = () => new Promise(x => { go = x; }); const run = c.m.sync(); while (!go) await new Promise(x => setTimeout(x, 5));
  c.m.signOut(); r.A.hold = null; go(); await run; assert.equal(c.m.state().state, 'out'); assert.deepEqual(r.P.data, {});
});

// ---- 瀏覽器裡的課堂 ----
test('同步失敗：重試間隔每次加倍，有上限；有新進度也不會提早或延後；成功後從頭算', async t => {
  const r = await tabs(t), a = await r.open(), MIN = 60000; let changed; r.P.onChange = f => { changed = f; };
  assert.deepEqual([1, 2, 3, 4, 5, 6, 2000].map(n => a.m.retryDelay(n, () => 0) / MIN), [1, 2, 4, 8, 16, 16, 16]);
  assert.equal(a.m.retryDelay(1, () => 1), 0.8 * MIN);
  await a.on().signedIn(r.inA); a.m.watch();
  // 只攔下 sync.mjs 排的重試，其他計時器照常
  const real = globalThis.setTimeout, waits = []; t.after(() => { globalThis.setTimeout = real; });
  globalThis.setTimeout = (f, ms, ...x) => (f === a.m.sync ? (waits.push(ms), undefined) : real(f, ms, ...x));
  t.mock.method(Math, 'random', () => 0);
  const next = async () => { waits.length = 0; await a.m.sync(); return waits.map(ms => Math.round(ms / 1000)); };
  r.P.replace(one(ID)); r.A.fail = 429;
  for (const s of [60, 120, 240, 480, 960, 960]) assert.deepEqual(await next(), [s]);
  assert.equal(a.m.state().state, 'error');
  waits.length = 0; t.mock.method(Date, 'now', (now => () => now + 100000)(Date.now())); changed(); assert.equal(Math.round(waits[0] / 1000), 860, '等待中有新進度，仍在原本的時間重試');
  r.A.fail = null; assert.deepEqual(await next(), []); assert.equal(a.m.state().state, 'done'); assert.deepEqual(r.has(r.A), [ID]);
  r.A.fail = 500; assert.deepEqual(await next(), [60], '成功後從 1 分鐘重新算');
});

const memory = () => { const d = { lessons: new Map(), notes: new Map() }, k = { lessons: 'bank', notes: 'file' }; return { d, get: async (s, i) => structuredClone(d[s].get(i)), put: async (s, v) => { d[s].set(v[k[s]], structuredClone(v)); }, del: async (s, i) => { d[s].delete(i); } }; };
function rig(over = {}) {
  const marks = [], db = memory();
  const progress = { status: (b, n) => marks.findLast(x => x[0] === b && x[1] === n)?.[2] || 'open', set: (...a) => marks.push(a) };
  const opts = { cfg: {}, load: async id => ({ bank: loadBank(id), page: loadPage(`codestory/${id}.html`) }), db, progress, getKey: () => 'k', ...over };
  return { marks, db: opts.db, api: createApi(opts), again: () => createApi(opts) };
}
const letter = (s, id, right) => { const q = [s.probe, ...s.confirm].find(x => x.id === id); return 'ABCD'[q.options.findIndex(o => (q === s.probe ? o.level === 'solid' : !!o.correct === right))]; };
const S = n => loadBank(ID).sections[n - 1];
async function pass(api, id, n, right = true) {
  const p = (await api('tool', { id, name: 'show_question', args: { kind: 'probe' } })).result;
  await api('answer', { id, question_id: p.question_id, choice: letter(S(n), p.question_id) });
  const c = (await api('tool', { id, name: 'show_question', args: { kind: 'confirm' }, said: 100 })).result;
  assert.equal(JSON.stringify([p, c]).includes('"correct"'), false, '作答前不能洩漏答案');
  return (await api('answer', { id, question_id: c.question_id, choice: letter(S(n), c.question_id, right) })).result;
}
test('網站版課堂：確認後立刻記進度，關掉分頁後接得回來，下課存筆記', async () => {
  const r = rig(), { id } = await r.api('start', { bank: ID });
  assert.equal((await pass(r.api, id, 1)).correct, true);
  assert.deepEqual(r.marks, [[ID, 1, 'passed', 'lesson']]);
  await r.api('tool', { id, name: 'next_section' });
  const q = (await r.api('tool', { id, name: 'show_question', args: { kind: 'probe' } })).result;
  await r.api('transcript', { id, lines: [{ t: 1, who: 'me', text: '我說的話' }] });

  const api = r.again(); // 重新整理：記憶體裡的課不在了
  assert.equal((await api('unfinished', { bank: ID })).lesson.section.n, 2);
  const l = await api('start', { bank: ID, resume: true });
  assert.equal(l.section.n, 2); assert.equal(l.pending.question_id, q.question_id); assert.equal(l.records[0].status, 'passed');
  const { lesson } = await api('end', { id: l.id });
  const n = await api('note', { file: lesson.ended.file });
  assert.match(n.text, /第 1 到第 2 節，1 \/ \d+ 節通過/); assert.match(n.transcript.text, /我說的話/);
  assert.equal(lesson.ended.kept, true); assert.equal((await api('unfinished', { bank: ID })).lesson, null);
});
test('網站版課堂：沒接續就重開時，上次的先存成筆記；沒上過的不留空筆記', async () => {
  const r = rig(), a = await r.api('start', { bank: ID }); await pass(r.api, a.id, 1);
  const b = await r.again()('start', { bank: ID, section: 2 });
  assert.ok(r.db.d.notes.has(b.previous.file)); assert.equal(b.section.n, 2);
  assert.equal((await r.again()('start', { bank: ID })).previous, undefined);
  assert.equal(r.db.d.notes.size, 1);
});
test('網站版課堂：模型收尾和按結束同時發生，只有一份筆記；同一分鐘的兩堂課檔名不同', async () => {
  const now = () => new Date(2026, 0, 2, 3, 4), r = rig({ now }), a = await r.api('start', { bank: ID }); await pass(r.api, a.id, 1);
  await Promise.all([r.api('tool', { id: a.id, name: 'end_session', args: { summary: 's' } }), r.api('end', { id: a.id })]);
  assert.equal(r.db.d.notes.size, 1);
  const b = await r.api('start', { bank: ID }); await pass(r.api, b.id, 1); await r.api('end', { id: b.id });
  assert.equal(r.db.d.notes.size, 2);
});
test('網站版課堂：瀏覽器不給存、題庫改過、別的分頁在上、沒有 key，都有說明', async () => {
  const no = async () => { throw new Error('denied'); }, r = rig({ db: { get: no, put: no, del: no } }), a = await r.api('start', { bank: ID });
  await pass(r.api, a.id, 1);
  const { ended } = (await r.api('end', { id: a.id })).lesson;
  assert.equal(ended.kept, false); assert.match((await r.api('note', { file: ended.file })).text, /^---/);
  const o = rig(), l = await o.api('start', { bank: ID }); await pass(o.api, l.id, 1); o.db.d.lessons.get(ID).sig = 'old';
  assert.equal((await o.again()('unfinished', { bank: ID })).lesson, null);
  await assert.rejects(o.again()('start', { bank: ID, resume: true }), /接不回來/);
  await assert.rejects(rig({ lock: async () => null }).api('start', { bank: ID }), /另一個分頁/);
  const k = rig({ getKey: () => '' }), y = await k.api('start', { bank: ID }); await assert.rejects(k.api('connect', { id: y.id }), /還沒有 API key/);
});
test('網站版課堂：筆記存不進去時，課堂的存檔留著，也不會說已經存好', async () => {
  const r = rig(), a = await r.api('start', { bank: ID }), put = r.db.put; await pass(r.api, a.id, 1);
  r.db.put = async (s, v) => { if (s === 'notes') throw new Error('quota'); return put(s, v); };
  await r.api('end', { id: a.id }); assert.ok(r.db.d.lessons.has(ID));
  const api = r.again(), { previous } = await api('start', { bank: ID });
  assert.equal(previous.kept, false); assert.match((await api('note', { file: previous.file })).text, /1 \/ \d+ 節通過/);
});
test('網站版課堂：題庫改過之後，上次沒上完的課仍存成筆記；節數不同就說明存不了', async () => {
  const r = rig(), a = await r.api('start', { bank: ID }); await pass(r.api, a.id, 1); r.db.d.lessons.get(ID).sig = 'old';
  const { previous } = await r.again()('start', { bank: ID }); assert.equal(previous.kept, true); assert.ok(r.db.d.notes.has(previous.file));
  const b = await r.again()('start', { bank: ID }); assert.equal(b.previous, undefined);
  const o = rig(), c = await o.api('start', { bank: ID }); await pass(o.api, c.id, 1); o.db.d.lessons.get(ID).lesson.records.pop();
  assert.deepEqual((await o.again()('start', { bank: ID })).previous, { bank: ID, file: null });
});
test('網站版課堂：下課後的第二次收尾，不會刪掉別的分頁剛開的新課；存不了時會警告', async () => {
  const r = rig(), a = await r.api('start', { bank: ID }); await pass(r.api, a.id, 1); await r.api('tool', { id: a.id, name: 'end_session' });
  const two = r.again(), b = await two('start', { bank: ID }); await pass(two, b.id, 1);
  await r.api('end', { id: a.id }); assert.equal(r.db.d.lessons.get(ID).lesson.id, b.id);
  r.db.put = async () => { throw new Error('quota'); }; await two('tool', { id: b.id, name: 'next_section' }); await new Promise(x => setImmediate(x));
  assert.equal((await two('tool', { id: b.id, name: 'show_question', args: { kind: 'probe' } })).lesson.volatile, true);
});
test('網站版課堂：key 只在送往 Google 的標頭；網址、存檔、筆記、錯誤訊息裡都沒有', async t => {
  const key = 'SECRET-test-key-0123456789', mock = await startMock(), bad = await startMock({ badKey: true }); t.after(() => { mock.close(); bad.close(); });
  const cfg = x => ({ model: 'm', apiVersion: 'v1beta', httpBase: x.httpBase, wsBase: x.wsBase });
  const r = rig({ cfg: cfg(mock), getKey: () => key }), a = await r.api('start', { bank: ID }), c = await r.api('connect', { id: a.id });
  await pass(r.api, a.id, 1); const saved = JSON.stringify([...r.db.d.lessons.values()]); await r.api('end', { id: a.id });
  assert.equal(mock.log.mints[0].key, key);
  assert.ok(saved.length > 100); for (const s of [JSON.stringify(c), saved, JSON.stringify([...r.db.d.notes.values()])]) assert.ok(!s.includes(key));
  const w = rig({ cfg: cfg(bad), getKey: () => key }), b = await w.api('start', { bank: ID });
  await assert.rejects(w.api('connect', { id: b.id }), e => !e.message.includes(key) && /換一把/.test(e.message) && !/\.env/.test(e.message));
});

// ---- 發佈 ----
test('發佈：只有白名單的檔案，沒有內部資料；多出來的檔案、金鑰、壞連結都會擋下', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'dist'), { count, lessons } = build({ out });
  assert.equal(lessons, 150); assert.ok(count > 400);
  const all = fs.readdirSync(out, { recursive: true }).map(String);
  assert.deepEqual(all.filter(f => /(^|\/)\.|^pm|^verify|^apps|^kernel|notes|reviews|series\.json|\.md$|(server|claude)\.js$|\.env/.test(f)), []);
  for (const f of all.filter(f => f.endsWith('.html'))) assert.equal(fs.readFileSync(path.join(out, f), 'utf8').includes('stats-site.mjs'), /^(index|settings)\.html$|^codestory\//.test(f), `人數和排名：${f}`);
  assert.ok(!fs.readFileSync(path.join(REPO, 'codestory', `${ID}.html`), 'utf8').includes('stats'), 'GitHub Pages 用的原檔沒有');
  const config = fs.readFileSync(path.join(out, 'tutor/web/static/site-config.mjs'), 'utf8');
  assert.equal(config, fs.readFileSync(path.join(REPO, 'tutor/web/static/site-config.mjs'), 'utf8')); assert.doesNotMatch(config, /127\.0\.0\.1|localhost|mock/);
  const plant = (f, text, re) => { const p = path.join(out, f), old = fs.existsSync(p) && fs.readFileSync(p); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, old ? old + text : text); assert.throws(() => audit(out), re, f); if (old) fs.writeFileSync(p, old); else fs.rmSync(p); };
  plant('.env', 'x', /\.env 不在/); plant('.ai/RECORD.md', 'x', /RECORD\.md 不在/); plant('pm/BRIEF.md', 'x', /BRIEF\.md 不在/); plant('tutor/server.js', 'x', /server\.js 不在/);
  plant('tutor/web/quiz.js', `// AIza${'a'.repeat(35)}`, /像金鑰/); plant('index.html', '<a href="/nope.html">', /nope\.html 不存在/);
  assert.match(fs.readFileSync(path.join(out, '_headers'), 'utf8'), /^\/\*\n(?:  .+\n)*  Strict-Transport-Security: max-age=31536000\n/m);
  assert.equal(audit(out), count);
});
test('發佈：每個 JS 和 CSS 的引用都帶同一個內容版本；漏掉一個或版本不同就擋下；內容一改版本就換', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const out = path.join(dir, 'a'), two = path.join(dir, 'b'); build({ out }); build({ out: two, site: { googleClientId: 'other' } });
  const read = (d, f) => fs.readFileSync(path.join(d, f), 'utf8'), all = fs.readdirSync(out, { recursive: true }).map(String).filter(f => /\.(html|m?js)$/.test(f));
  // 不用 build-site.js 的規則，另外用寬的規則找：任何引號裡以 .js、.mjs、.css 結尾、而且指得到檔案的字
  const has = new Set(fs.readdirSync(out, { recursive: true }).map(String)), seen = new Set(), v = read(out, 'index.html').match(/\?v=\w{12}/)[0]; let n = 0;
  for (const f of all) for (const [, url, q] of read(out, f).matchAll(/["'`]([\w./-]+\.(?:m?js|css))(\?[^"'`]*)?["'`]/g)) {
    if (![path.posix.join(path.posix.dirname(f), url), url.replace(/^\//, '')].some(x => has.has(x))) continue;
    assert.equal(q, v, `${f} → ${url}`); n++; seen.add(path.posix.basename(url));
  }
  assert.ok(n > 800, String(n)); for (const f of ['voice.mjs', 'mic-worklet.js', 'panel.mjs', 'sync.mjs', 'engine.mjs', 'site.css', 'theme.js', 'stats-cache.mjs']) assert.ok(seen.has(f), f);
  assert.notEqual(read(two, 'index.html').match(/\?v=\w{12}/)[0], v, '內容不同，版本也不同');
  const edit = (f, change, re) => { const old = read(out, f); fs.writeFileSync(path.join(out, f), change(old)); assert.notEqual(read(out, f), old, f); assert.throws(() => audit(out), re, f); fs.writeFileSync(path.join(out, f), old); };
  for (const f of ['index.html', `codestory/${ID}.html`, 'tutor/web/stats-site.mjs', 'tutor/web/quiz.js', 'tutor/web/audio.mjs']) edit(f, s => s.replace(v, ''), /沒有內容版本/);
  edit('settings.html', s => s.replace(v, '?v=000000000000'), /2 種內容版本/);
  assert.ok(audit(out) > 400);
});
test('發佈：沒有加進 git 的檔案不會跟著發佈', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'site-')), repo = path.join(dir, 'r'); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const d of ['codestory', 'codeviz', 'site', 'tutor', 'tools', 'worker', 'LICENSES', 'LICENSE', 'OUTLINE.md']) fs.cpSync(path.join(REPO, d), path.join(repo, d), { recursive: true });
  const git = (...a) => assert.equal(spawnSync('git', a, { cwd: repo }).status, 0), run = () => spawnSync(process.execPath, ['tools/build-site.js'], { cwd: repo, encoding: 'utf8' });
  git('init', '-q'); git('add', '-A'); assert.equal(run().status, 0);
  fs.writeFileSync(path.join(repo, 'codestory/02-data-structures/draft.html'), '草稿'); const r = run();
  assert.equal(r.status, 1); assert.match(r.stderr, /draft\.html/);
});
test('CSP：教材頁不能連 Google 登入，圖解頁只能連自己；沒有 unsafe-inline script', () => {
  const h = '<script>1</script><script src="a.js"></script>', get = (k, d) => csp(h, k, {}).split('; ').find(x => x.startsWith(d));
  for (const k of ['plain', 'lesson', 'settings']) assert.match(get(k, 'script-src'), /^script-src 'self' 'sha256-[\w+/=]+'( https:\/\/accounts\.google\.com\/gsi\/client)?$/);
  assert.equal(get('plain', 'connect-src'), "connect-src 'self'"); assert.doesNotMatch(csp(h, 'lesson', {}), /accounts\.google/);
  assert.equal(get('lesson', 'connect-src'), "connect-src 'self' https://generativelanguage.googleapis.com wss://generativelanguage.googleapis.com https://www.googleapis.com");
});

test('首頁分部：照 OUTLINE.md，26 章都有；部以外的章不算', () => {
  const of = parts(fs.readFileSync(path.join(REPO, 'OUTLINE.md'), 'utf8'));
  assert.equal(Object.keys(of).length, 26); assert.equal(new Set(Object.values(of)).size, 9);
  assert.deepEqual([of[1], of[4], of[26]], ['第一部：基礎', '第二部：執行與排程', '第九部：開發實務']);
  assert.deepEqual(parts('### Ch1 甲\n## 第一部：乙\n### Ch2 丙 — `B1`\n## 附錄\n### Ch3 丁'), { 2: '第一部：乙' });
});
