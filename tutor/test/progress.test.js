// 從下課筆記還原進度，以及「開始學習」時的建議
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadPage } = require('../lib/page');
const { Lesson } = require('../lib/engine');
const { saveNote, saveTranscript } = require('../lib/note');
const { MARKS, readMarks, setMark, clearMarks, readProgress, suggest } = require('../lib/progress');
const { makeBank, makeRepo, rig } = require('./fixture');

const A = '02-data-structures/04-xarray', B = '02-data-structures/05-maple-tree', C = '03-boot/01-primary-entry';
/** 用真的 saveNote 存一份筆記；status 是 { 節: 狀態 }，沒寫的是通過 */
function note(dir, id, start, status, now) {
  const bank = { id, ...makeBank(id) }, page = loadPage(bank.page), lesson = new Lesson({ bank, start });
  for (const r of lesson.records) r.status = status[r.n] || 'passed';
  return saveNote({ dir, lesson, page, now: new Date(now) });
}
const setup = t => { const { repo } = makeRepo(t, [A, B, C]); const dir = path.join(repo, 'n'); fs.mkdirSync(dir); return { repo, dir }; };
const brief = p => p.map(x => [x.lesson.id, x.left.map(l => `${l.n}${l.status}`).join(' ')]);

test('沒有筆記：建議從第一回開始；資料夾不存在也可以', t => {
  const { repo, dir } = setup(t);
  assert.deepEqual(readProgress({ dir: path.join(dir, 'x'), repo }), []);
  assert.deepEqual(suggest([], null, repo).map(o => o.args), ['2-4']);
});

test('讀出每一節的狀態，忽略逐字稿和其他檔案', t => {
  const { repo, dir } = setup(t);
  const f = note(dir, A, 1, { 2: 'skipped', 3: 'review', 4: 'open' }, '2023-12-01T10:00');
  const bank = { id: A, ...makeBank(A) };
  saveTranscript({ dir, note: path.basename(f), lesson: { bank }, page: loadPage(bank.page), lines: [] });
  fs.writeFileSync(path.join(dir, '別的.md'), '# 無關');
  fs.writeFileSync(path.join(dir, '壞的.md'), 'source: "codestory/99-x/01-y.html"\n> 走過第 1 節');
  const p = readProgress({ dir, repo });
  assert.deepEqual(brief(p), [[A, '2skipped 3review 4open']]);
  assert.deepEqual(suggest(p, null, repo).map(o => o.args), ['2-4 2', '2-5']);
});

test('從中間開始的課，前面的節算還沒上；之後補上就完成；通過的不會退回', t => {
  const { repo, dir } = setup(t);
  note(dir, A, 3, {}, '2023-12-01T10:00');
  assert.deepEqual(brief(readProgress({ dir, repo })), [[A, '1open 2open']]);
  note(dir, A, 1, { 3: 'open', 4: 'skipped' }, '2023-12-02T10:00');
  const p = readProgress({ dir, repo });
  assert.deepEqual(brief(p), [[A, '']]);
  assert.deepEqual(suggest(p, null, repo).map(o => o.args), ['2-5']);
});

test('使用者在 TODO 打勾或刪掉未完成清單，就不再建議補', t => {
  const { repo, dir } = setup(t);
  const f = note(dir, A, 1, { 2: 'skipped' }, '2023-12-01T10:00');
  const text = fs.readFileSync(f, 'utf8');
  assert.ok(text.includes('- [ ] 補上第 2 節'));
  fs.writeFileSync(f, text.replace('- [ ] 補上', '- [x] 補上'));
  assert.deepEqual(brief(readProgress({ dir, repo })), [[A, '']]);
});

test('記下的話題寫成「複習第 n 節…」，不會改掉那一節的進度', t => {
  const { repo, dir } = setup(t);
  const bank = { id: A, ...makeBank(A) }, lesson = new Lesson({ bank, start: 1 });
  for (const r of lesson.records) r.status = 'passed';
  for (const topic of ['複習第 2 節的走訪', '補上第 3 節「走訪」']) lesson.deferTopic({ topic, reason: '想再看一次' });
  const f = saveNote({ dir, lesson, page: loadPage(bank.page) });
  assert.deepEqual(brief(readProgress({ dir, repo })), [[A, '']]);
  assert.match(fs.readFileSync(f, 'utf8'), /複習第 2 節的走訪：想再看一次[\s\S]*補上第 3 節「走訪」：想再看一次/);
});

test('最近的在前；跳過已完成的下一回，再建議較早沒上完的', t => {
  const { repo, dir } = setup(t);
  note(dir, B, 1, {}, '2023-12-01T10:00');
  note(dir, C, 1, { 1: 'review' }, '2023-12-02T10:00');
  note(dir, A, 1, {}, '2023-12-03T10:00');
  const p = readProgress({ dir, repo });
  assert.deepEqual(brief(p), [[A, ''], [C, '1review'], [B, '']]);
  assert.deepEqual(suggest(p, null, repo).map(o => o.args), ['3-1 1']);
  note(dir, C, 1, {}, '2023-12-04T10:00');
  assert.deepEqual(suggest(readProgress({ dir, repo }), null, repo), []);
});

test('CLI：真的上課後 progress 看得到沒下課的課和下課筆記；服務沒開也能用', async t => {
  const r = await rig(t, [A, B]);
  const run = async (...a) => { const x = await r.cli(...a); assert.equal(x.code, 0, x.stderr); return x.stdout; };
  assert.match(await run('progress'), /還沒有學習紀錄[\s\S]*start 2-4\n/);
  await run('start', '2-4');
  assert.match(await run('progress'), /1\. 還沒下課，接續第 1 節：.*start 2-4\n/);
  await run('ask', 'probe'); await run('end');
  assert.match(await run('progress'), /有紀錄的有 1 回，其中 0 回全部完成[\s\S]*start 2-4 1\n[\s\S]*start 2-5\n/);
  assert.equal((await r.cli('progress', 'x')).code, 1);
});

// ---- 頁面上標的（學習進度.json）和筆記合併 ----
const states = p => Object.fromEntries(p.map(x => [x.lesson.id, Object.fromEntries(x.sections)]));

test('標記：沒有筆記也算進度；只標過「沒學過」的回不列出；超出範圍的節忽略', t => {
  const { repo, dir } = setup(t);
  setMark(dir, A, 1, 'passed', 'quiz', new Date('2026-12-01T10:00')); setMark(dir, A, 2, 'review', 'manual', new Date('2026-12-01T10:01'));
  setMark(dir, B, 1, 'open', 'manual', new Date('2026-12-02T10:00'));
  setMark(dir, C, 99, 'passed', 'manual', new Date('2026-12-02T10:00'));
  const p = readProgress({ dir, repo });
  assert.deepEqual(states(p), { [A]: { 1: 'passed', 2: 'review' } });
  assert.deepEqual(brief(p), [[A, '2review 3open 4open']]);
  assert.equal(p[0].at, '2026-12-01 1001');
  assert.deepEqual(suggest(p, null, repo).map(o => o.args), ['2-4 3', '2-5']); // 先上還沒上過的，再回去複習
});

test('標記和筆記：標記蓋過筆記，通過不因為跳過或沒上到而退回，手動標「沒學過」算數', t => {
  const { repo, dir } = setup(t);
  setMark(dir, A, 1, 'passed', 'manual', new Date('2026-12-01T10:00')); setMark(dir, A, 2, 'passed', 'quiz', new Date('2026-12-01T10:00'));
  note(dir, A, 1, { 1: 'skipped', 2: 'open', 3: 'review' }, '2026-12-02T10:00');
  assert.deepEqual(brief(readProgress({ dir, repo })), [[A, '3review']]);
  setMark(dir, A, 4, 'open', 'manual', new Date('2026-12-03T10:00'));
  assert.deepEqual(brief(readProgress({ dir, repo })), [[A, '3review 4open']]);
  // 最近標過的回排到前面
  note(dir, B, 1, {}, '2026-12-04T10:00');
  assert.deepEqual(readProgress({ dir, repo }).map(x => x.lesson.id), [B, A]);
  setMark(dir, A, 3, 'passed', 'quiz', new Date('2026-12-05T10:00'));
  assert.deepEqual(readProgress({ dir, repo }).map(x => x.lesson.id), [A, B]);
});

test('筆記打勾和標記，以較晚的為準', t => {
  const { repo, dir } = setup(t);
  const f = note(dir, A, 1, { 2: 'review', 3: 'review' }, '2026-12-01T10:00');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replaceAll('- [ ] 複習', '- [x] 複習'));
  const ticked = new Date('2026-12-02T10:00'); fs.utimesSync(f, ticked, ticked);
  assert.deepEqual(brief(readProgress({ dir, repo })), [[A, '']]);
  setMark(dir, A, 2, 'review', 'quiz', new Date('2026-12-02T09:59')); // 打勾之前標的
  setMark(dir, A, 3, 'review', 'quiz', new Date('2026-12-02T10:01')); // 打勾之後又答錯
  assert.deepEqual(brief(readProgress({ dir, repo })), [[A, '3review']]);
  setMark(dir, A, 2, 'open', 'manual', new Date('2026-12-02T10:02'));
  assert.deepEqual(brief(readProgress({ dir, repo })), [[A, '2open 3review']]);
});

test('clearMarks 只拿掉符合條件的，其他節和其他回不動', t => {
  const { dir } = setup(t);
  setMark(dir, A, 1, 'passed', 'quiz'); setMark(dir, A, 2, 'review', 'manual'); setMark(dir, B, 1, 'passed', 'quiz');
  clearMarks(dir, A, m => m.by === 'quiz');
  const left = () => Object.fromEntries(Object.entries(readMarks(dir)).map(([id, s]) => [id, Object.keys(s)]));
  assert.deepEqual(left(), { [A]: ['2'], [B]: ['1'] });
  clearMarks(dir, A, m => m.n === 2); clearMarks(dir, C, () => true);
  assert.deepEqual(left(), { [B]: ['1'] });
  assert.deepEqual(fs.readdirSync(dir), [MARKS]); // 沒有留下暫存檔
});

test('學習進度.json 壞掉：說出是哪個檔，不會被蓋掉', async t => {
  const { repo, dir } = setup(t), file = path.join(dir, MARKS);
  for (const text of ['{"a": {', '', 'null', '[]', '3']) {
    fs.writeFileSync(file, text);
    for (const f of [() => setMark(dir, A, 1, 'passed', 'manual'), () => clearMarks(dir, A, () => true), () => readProgress({ dir, repo })]) assert.throws(f, e => e.message.includes(file) && /不是正確的 JSON/.test(e.message), text);
    assert.equal(fs.readFileSync(file, 'utf8'), text);
  }
});

test('服務遇到壞掉的學習進度.json：不蓋掉，照樣能上課和存筆記', async t => {
  const r = await rig(t, [A]), file = path.join(r.notesDir, MARKS);
  fs.writeFileSync(file, '{"壞掉');
  const errors = t.mock.method(console, 'error', () => {});
  assert.equal((await r.post('mark', { bank: A, n: 1, status: 'passed', by: 'manual' })).status, 500);
  assert.equal((await fetch(`${r.base}/api/tutor/progress`)).status, 500);
  const { id } = (await r.post('start', { bank: A, remote: true })).body;
  await answer(r, id, 1, true);
  assert.equal((await r.post('end', { id })).body.result.saved, true);
  assert.equal(r.notes().length, 1); assert.equal(fs.readFileSync(file, 'utf8'), '{"壞掉');
  assert.ok(errors.mock.calls.some(c => String(c.arguments[0]).includes(MARKS)), '終端機要說明是哪個檔');
  const cli = await r.cli('progress');
  assert.equal(cli.code, 1); assert.ok(cli.stderr.includes(MARKS));
});

const server = async r => (await (await fetch(`${r.base}/api/tutor/progress`)).json()).progress;
const mark = async (r, n, status, by = 'manual', bank = A) => { const x = await r.post('mark', { bank, n, status, by }); assert.equal(x.status, 200, JSON.stringify(x.body)); return x.body.progress; };
/** 做完目前這一節的確認題；ok 是 false 時兩題都答錯 */
async function answer(r, id, n, ok) {
  const bank = makeBank(A), tool = (name, args) => r.post('tool', { id, name, args });
  await tool('show_question', { kind: 'probe' }); await r.post('answer', { id, question_id: `s${n}-probe`, choice: 'A' });
  for (const q of bank.sections[n - 1].confirm.slice(0, ok ? 1 : 2)) {
    const { result } = (await tool('show_question', { kind: 'confirm' })).body;
    assert.equal(result.question_id, q.id);
    await r.post('answer', { id, question_id: q.id, choice: 'ABC'[q.options.findIndex(o => !!o.correct === ok)] });
  }
}

test('API：mark 立刻反映在 progress；unmark 只清選擇題標的；格式不對就拒絕', async t => {
  const r = await rig(t, [A, B]);
  assert.deepEqual(await server(r), {});
  assert.deepEqual(await mark(r, 1, 'passed', 'quiz'), { [A]: { 1: 'passed' } });
  await mark(r, 2, 'review', 'quiz'); await mark(r, 3, 'passed'); await mark(r, 1, 'review', 'quiz', B);
  assert.deepEqual(await server(r), { [A]: { 1: 'passed', 2: 'review', 3: 'passed' }, [B]: { 1: 'review' } });
  assert.deepEqual(await mark(r, 3, 'open'), { [A]: { 1: 'passed', 2: 'review' }, [B]: { 1: 'review' } });
  await mark(r, 4, 'passed');
  const only = async n => (await r.post('unmark', { bank: A, n })).body.progress[A];
  assert.deepEqual(await only(4), { 1: 'passed', 2: 'review', 4: 'passed' }); // 自己標的不清
  assert.deepEqual(await only(2), { 1: 'passed', 4: 'passed' }); // 只清這一節
  assert.equal((await r.post('unmark', { bank: A, n: '1' })).status, 400);
  assert.deepEqual((await r.post('unmark', { bank: A })).body.progress, { [A]: { 4: 'passed' }, [B]: { 1: 'review' } });
  const before = fs.readFileSync(path.join(r.notesDir, MARKS), 'utf8'), good = { bank: A, n: 1, status: 'passed', by: 'quiz' };
  for (const x of [{ n: 0 }, { n: 5 }, { n: '1' }, { n: 1.5 }, { status: 'skipped' }, { status: undefined }, { by: 'lesson' }, { bank: '../x' }, { bank: C }]) assert.equal((await r.post('mark', { ...good, ...x })).status, 400, JSON.stringify(x));
  assert.equal((await r.post('unmark', { bank: C })).status, 400);
  assert.equal(fs.readFileSync(path.join(r.notesDir, MARKS), 'utf8'), before);
});

test('下課時清掉這堂課確認過的節的標記；沒確認的、確認之後才改的、別回的都留著', async t => {
  const r = await rig(t, [A, B]);
  await mark(r, 1, 'review'); await mark(r, 2, 'passed'); await mark(r, 3, 'passed'); await mark(r, 4, 'review'); await mark(r, 1, 'review', 'quiz', B);
  const { id } = (await r.post('start', { bank: A, remote: true })).body, next = args => r.post('tool', { id, name: 'next_section', args });
  await answer(r, id, 1, true); await next({}); // 之前標待複習，這次通過
  await answer(r, id, 2, false); await next({}); // 之前標學過，這次兩題都答錯
  await next({ skip: true }); // 第 3 節跳過：之前的學過不退回
  await answer(r, id, 4, false);
  await new Promise(x => setTimeout(x, 5));
  await mark(r, 4, 'passed'); // 確認完之後自己改成學過
  await r.post('end', { id });
  assert.deepEqual(await server(r), { [A]: { 1: 'passed', 2: 'review', 3: 'passed', 4: 'passed' }, [B]: { 1: 'review' } });
  assert.deepEqual(Object.keys(readMarks(r.notesDir)[A]), ['3', '4']);
  const out = await r.cli('progress');
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /有紀錄的有 2 回，其中 0 回全部完成/);
  assert.match(out.stdout, /第 2 節待複習[\s\S]*start 2-4 2\n/);
});

// ---- 頁面上的進度（web/progress.js），用假的瀏覽器環境 ----
function webProgress(reply, over = {}) {
  const code = require('fs').readFileSync(require('path').join(__dirname, '../web/progress.js'), 'utf8');
  const w = {};
  const ctx = { window: w, document: { currentScript: null, addEventListener() {} }, localStorage: { getItem: () => null, setItem() {} }, location: { hostname: 'localhost' }, addEventListener() {}, fetch: async () => ({ ok: reply.status === 200, status: reply.status, json: async () => reply.body }), ...over };
  require('vm').runInNewContext(code, ctx);
  return w.TutorProgress;
}
test('頁面進度：上課中手動改的狀態，不會被下一個課堂事件改回去；家教有新結果才更新', async () => {
  const P = webProgress({ status: 200, body: { progress: { x: { 1: 'passed' } } } });
  await new Promise(r => setImmediate(r));
  P.setLive('x', [{ n: 1, status: 'review' }]);
  assert.equal(P.status('x', 1), 'review');
  P.set('x', 1, 'passed', 'manual');
  P.setLive('x', [{ n: 1, status: 'review' }, { n: 2, status: 'passed' }]);
  assert.equal(P.status('x', 1), 'passed');
  assert.equal(P.status('x', 2), 'passed');
  P.setLive('x', [{ n: 1, status: 'passed' }]);
  P.setLive('x', [{ n: 1, status: 'review' }]);
  assert.equal(P.status('x', 1), 'review');
});
test('頁面進度：進度檔壞掉時頁面會說明', async () => {
  const P = webProgress({ status: 500, body: { error: '學習進度.json 不是正確的 JSON' } });
  await new Promise(r => setTimeout(r, 10));
  assert.match(P.error, /讀不到學習進度：學習進度\.json/);
});

test('公開頁：瀏覽器不能儲存時會說明，畫面照常更新', () => {
  const P = webProgress(null, { localStorage: { getItem: () => null, setItem() { throw new Error('quota'); } }, location: { hostname: 'example.test' } });
  assert.equal(P.error, '');
  P.set('x', 1, 'passed', 'quiz');
  assert.equal(P.status('x', 1), 'passed');
  assert.match(P.error, /不能儲存/);
});

test('公開頁：進度存成陣列或數字時當成沒有進度，之後存得進去', () => {
  for (const bad of ['[]', '5', '"x"', '{']) {
    let kept = bad;
    const P = webProgress(null, { localStorage: { getItem: () => kept, setItem(_, v) { kept = v; } }, location: { hostname: 'example.test' } });
    P.set('x', 1, 'passed', 'quiz');
    const { at, ...rest } = JSON.parse(kept).x[1];
    assert.deepEqual(rest, { s: 'passed', by: 'quiz' }); assert.ok(Math.abs(Date.now() - at) < 5000);
    P.set('x', 1, 'open', 'manual'); // 改回沒學過要留下刪除標記，合併時才不會被舊結果蓋回來
    const gone = JSON.parse(kept).x[1]; assert.equal(gone.s, 'open'); assert.ok(gone.at > at); assert.equal(P.status('x', 1), 'open');
  }
});

test('待複習的節，不因為後來那堂課沒上到就變回沒學過；上課中的結果馬上看得到', async t => {
  const r = await rig(t, [A]);
  const start = async () => (await r.post('start', { bank: A, remote: true })).body.id;
  let id = await start();
  await answer(r, id, 1, false);
  assert.deepEqual(await server(r), { [A]: { 1: 'review' } }); // 還沒下課
  await r.post('end', { id });
  id = await start();
  await r.post('end', { id });
  assert.deepEqual(await server(r), { [A]: { 1: 'review' } });
});

test('頁面進度：本機服務斷線時退回原本的標記，接上後重新讀', async () => {
  let up = true; const timers = [];
  const P = webProgress(null, { setTimeout: f => timers.push(f), clearTimeout() {}, fetch: async () => { if (!up) throw new TypeError('Failed to fetch'); return { ok: true, status: 200, json: async () => ({ progress: { x: { 1: 'review' } } }) }; } });
  const tick = () => new Promise(r => setTimeout(r, 10));
  await tick(); assert.equal(P.status('x', 1), 'review');
  up = false; P.set('x', 1, 'passed', 'manual'); P.set('x', 2, 'passed', 'manual'); await tick();
  assert.deepEqual([P.status('x', 1), P.status('x', 2)], ['review', 'open']);
  assert.match(P.error, /連不上本機服務/); assert.doesNotMatch(P.error, /Failed to fetch/);
  up = true; timers.at(-1)(); await tick();
  assert.equal(P.error, ''); assert.equal(P.status('x', 1), 'review');
});

test('CLI：上課中的 progress 列出各節狀態；接續到確認完的節會提示下一步；錯誤訊息用指令的寫法', async t => {
  const r = await rig(t, [A]);
  await r.cli('start', '2-4');
  let out = (await r.cli('progress')).stdout;
  assert.match(out, /正在上：.*目前第 1 節。各節狀態：1:未完成/); assert.doesNotMatch(out, /第一次上課/);
  const early = (await r.cli('next')).stderr;
  assert.match(early, /next --skip/); assert.doesNotMatch(early, /skip=true/);
  const id = (await r.replay())[0].lesson.id;
  await answer(r, id, 1, false);
  assert.match((await r.cli('progress')).stdout, /各節狀態：1:待複習/);
  assert.match((await r.cli('start', '2-4')).stdout, /這一節已經確認完。執行 node tutor\/claude\.js next/);
  const again = (await r.cli('ask', 'confirm')).stderr;
  assert.match(again, /claude\.js next/); assert.doesNotMatch(again, /next_section/);
});

test('複習一節：以前學過的節標出來，全部學過就請家教下課；使用者按了結束，等待中的指令會知道', async t => {
  const r = await rig(t, [A]), { sections } = require('./fixture').makeBank(A);
  for (const s of sections) await r.post('mark', { bank: A, n: s.n, status: s.n === 2 ? 'review' : 'passed', by: 'manual' });
  await r.cli('start', '2-4', '2');
  assert.match((await r.cli('status')).stdout, /1:學過（以前）|2:待複習（以前）/);
  const id = (await r.replay())[0].lesson.id;
  await r.post('tool', { id, name: 'show_question', args: { kind: 'confirm', skip_probe: true } });
  const o = sections[1].confirm[0].options, i = o.findIndex(x => x.correct);
  const out = JSON.parse((await r.cli('answer', 'ABC'[i], o[i].text)).stdout);
  assert.match(out.next_step, /每一節都學過了.*claude\.js end/); assert.doesNotMatch(out.directive, /next_section/);

  await r.cli('goto', '3');
  const waiting = r.called('wait'), wait = r.cli('ask', 'probe', '--wait'); await waiting;
  await r.post('end', { id });
  assert.match(JSON.parse((await wait).stdout).next_step, /使用者在頁面按了「結束並存筆記」/);
});

test('下課說的「接著上」和下次開場的建議是同一節', async t => {
  const r = await rig(t, [A]);
  await r.cli('start', '2-4', '3'); await r.cli('ask', 'probe');
  const end = (await r.cli('end')).stdout.match(/start (2-4 \d)/)[1];
  assert.equal(end, '2-4 3');
  assert.ok((await r.cli('progress')).stdout.includes(`start ${end}\n`));
});

test('以前待複習、這次沒重上的節：下課、progress 和頁面說同一節；換回同一回會提醒接著上', async t => {
  const r = await rig(t, [A]);
  await r.cli('start', '2-4'); await answer(r, (await r.replay())[0].lesson.id, 1, false); await r.cli('end');
  await r.cli('start', '2-4'); await r.cli('goto', '2');
  const end = (await r.cli('end')).stdout, at = end.match(/start 2-4 (\d)/)[1];
  assert.equal(at, '2');
  assert.match((await r.cli('progress')).stdout, new RegExp(`start 2-4 ${at}\n`));
  assert.deepEqual((await (await fetch(`${r.base}/api/tutor/progress`)).json()).next, { bank: A, n: 2 });
  const text = r.notes().map(f => fs.readFileSync(path.join(r.notesDir, f), 'utf8')).find(x => /以前兩題確認題都沒過/.test(x));
  assert.ok(text, '以前待複習的節仍寫成複習'); assert.doesNotMatch(text, /補上第 1 節/);
  const back = (await r.cli('start', '2-4')).stdout;
  assert.match(back, /以前上過這一回：.*goto 2/);
  assert.match((await r.cli('ask', 'confirm')).stderr, /claude\.js ask probe/);
});
