// 從下課筆記還原進度，以及「開始學習」時的建議
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadPage } = require('../lib/page');
const { Lesson } = require('../lib/engine');
const { saveNote, saveTranscript } = require('../lib/note');
const { readProgress, suggest } = require('../lib/progress');
const { makeBank, makeRepo, rig } = require('./fixture');

const A = '05-sched/05-mq-best', B = '05-sched/06-time-slice', C = '06-irq/01-two-tables';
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
  assert.deepEqual(suggest([], null, repo).map(o => o.args), ['5-5']);
});

test('讀出每一節的狀態，忽略逐字稿和其他檔案', t => {
  const { repo, dir } = setup(t);
  const f = note(dir, A, 1, { 2: 'skipped', 3: 'review', 4: 'open' }, '2026-12-01T10:00');
  const bank = { id: A, ...makeBank(A) };
  saveTranscript({ dir, note: path.basename(f), lesson: { bank }, page: loadPage(bank.page), lines: [] });
  fs.writeFileSync(path.join(dir, '別的.md'), '# 無關');
  fs.writeFileSync(path.join(dir, '壞的.md'), 'source: "codestory/99-x/01-y.html"\n> 走過第 1 節');
  const p = readProgress({ dir, repo });
  assert.deepEqual(brief(p), [[A, '2skipped 3review 4open']]);
  assert.deepEqual(suggest(p, null, repo).map(o => o.args), ['5-5 2', '5-6']);
});

test('從中間開始的課，前面的節算還沒上；之後補上就完成；通過的不會退回', t => {
  const { repo, dir } = setup(t);
  note(dir, A, 3, {}, '2026-12-01T10:00');
  assert.deepEqual(brief(readProgress({ dir, repo })), [[A, '1open 2open']]);
  note(dir, A, 1, { 3: 'open', 4: 'skipped' }, '2026-12-02T10:00');
  const p = readProgress({ dir, repo });
  assert.deepEqual(brief(p), [[A, '']]);
  assert.deepEqual(suggest(p, null, repo).map(o => o.args), ['5-6']);
});

test('使用者在 TODO 打勾或刪掉未完成清單，就不再建議補', t => {
  const { repo, dir } = setup(t);
  const f = note(dir, A, 1, { 2: 'skipped' }, '2026-12-01T10:00');
  const text = fs.readFileSync(f, 'utf8');
  assert.ok(text.includes('- [ ] 補上第 2 節'));
  fs.writeFileSync(f, text.replace('- [ ] 補上', '- [x] 補上'));
  assert.deepEqual(brief(readProgress({ dir, repo })), [[A, '']]);
});

test('最近的在前；跳過已完成的下一回，再建議較早沒上完的', t => {
  const { repo, dir } = setup(t);
  note(dir, B, 1, {}, '2026-12-01T10:00');
  note(dir, C, 1, { 1: 'review' }, '2026-12-02T10:00');
  note(dir, A, 1, {}, '2026-12-03T10:00');
  const p = readProgress({ dir, repo });
  assert.deepEqual(brief(p), [[A, ''], [C, '1review'], [B, '']]);
  assert.deepEqual(suggest(p, null, repo).map(o => o.args), ['6-1 1']);
  note(dir, C, 1, {}, '2026-12-04T10:00');
  assert.deepEqual(suggest(readProgress({ dir, repo }), null, repo), []);
});

test('CLI：真的上課後 progress 看得到沒下課的課和下課筆記；服務沒開也能用', async t => {
  const r = await rig(t, [A, B]);
  const run = async (...a) => { const x = await r.cli(...a); assert.equal(x.code, 0, x.stderr); return x.stdout; };
  assert.match(await run('progress'), /還沒有下課筆記[\s\S]*start 5-5\n/);
  await run('start', '5-5');
  assert.match(await run('progress'), /1\. 還沒下課，接續第 1 節：.*start 5-5\n/);
  await run('ask', 'probe'); await run('end');
  assert.match(await run('progress'), /上過 1 回，其中 0 回全部完成[\s\S]*start 5-5 1\n[\s\S]*start 5-6\n/);
  assert.equal((await r.cli('progress', 'x')).code, 1);
});
