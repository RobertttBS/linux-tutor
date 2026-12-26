'use strict';
// 每一份題庫都從第一節上到下課，全部走 HTTP API。題庫有幾份就跑幾回。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createServer } = require('../server');
const { listBanks, loadBank, reviewOf } = require('../lib/bank');
const { REPO, loadPage, pointTarget } = require('../lib/page');
const { KEYS } = require('../lib/engine');

const PATHS = ['第一題答對', '第二題才答對', '兩題都答錯'];
const BROKEN = /undefined|\[object/;

async function rig(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-all-'));
  const cfg = { key: '', model: 'gemini-live-1', lang: 'zh-Hant', voice: '', notesDir: dir, apiVersion: 'v1beta', httpBase: 'http://127.0.0.1:0', wsBase: 'ws://127.0.0.1:0' };
  const server = createServer(cfg);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const api = async (name, body) => {
    const r = await fetch(`${base}/api/tutor/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    assert.equal(r.ok, true, JSON.stringify(j));
    assert.equal(j.result?.error, undefined, `${name} ${JSON.stringify(body)}`);
    return j;
  };
  return { base, dir, api };
}

// 作答前的回應不能帶答案的欄位
const sealed = j => { assert.doesNotMatch(JSON.stringify(j), /"(correct|misconception|why|level|reply)":/); return j; };

async function takeLesson({ base, dir, api }, id, turn, seen) {
  const bank = loadBank(id), page = loadPage(bank.page);
  const res = await fetch(`${base}/${bank.page}`);
  assert.equal(res.status, 200);
  // 審過的題庫才會放進頁面；沒審過的，頁面上不能有題目
  const reviewed = reviewOf(id).state === 'passed';
  assert.equal((await res.text()).includes(`window.TUTOR_BANK = {"id":"${id}"`), reviewed, `頁面${reviewed ? '沒有這一回的題目' : '上有還沒審過的題目'}，請執行 node tutor/inject.js`);

  const snap = sealed(await api('start', { bank: id, remote: true }));
  const tool = (name, args = {}) => api('tool', { id: snap.id, name, args });
  const ask = async (kind, q) => {
    const { result, lesson } = sealed(await tool('show_question', { kind }));
    assert.equal(result.question_id, q.id);
    assert.deepEqual(result.options, q.options.map((o, i) => ({ key: KEYS[i], text: o.text })));
    assert.equal(lesson.pending.question_id, q.id);
  };
  const statusOf = (lesson, n) => lesson.records.find(r => r.n === n).status;
  const expected = [];

  for (const [i, s] of bank.sections.entries()) {
    const at = `第 ${s.n} 節`, way = (turn + i) % PATHS.length;
    const block = page.sections[i].blocks.findIndex((_, k) => pointTarget(page.sections[i], k + 1)) + 1;
    assert.ok(block > 0, `${at}沒有可標的區塊`);
    const { result: point } = sealed(await tool('point_at', { block }));
    assert.deepEqual(point.target, pointTarget(page.sections[i], block));

    // 探底：輪流選每一個選項
    await ask('probe', s.probe);
    const pick = (turn + i) % s.probe.options.length;
    const { result: probe } = await api('answer', { id: snap.id, question_id: s.probe.id, choice: KEYS[pick] });
    assert.equal(probe.level, s.probe.options[pick].level);
    assert.equal(probe.reply, s.probe.options[pick].reply);

    // 確認：前 way 題答錯，接著答對；way 是 2 時兩題都答錯
    let last;
    for (const [k, q] of s.confirm.slice(0, way + 1).entries()) {
      const right = q.options.findIndex(o => o.correct);
      const wrong = q.options.map((_, j) => j).filter(j => j !== right);
      const choice = k === way ? right : wrong[(turn + i + k) % wrong.length];
      await ask('confirm', q);
      last = await tool('submit_answer', { question_id: q.id, choice: KEYS[choice] });
      assert.equal(last.result.correct, k === way, `${at}第 ${k + 1} 題`);
      assert.equal(last.result.why, q.options[choice].why);
      if (k === 1 && way === 2) assert.equal(last.result.answer.key, KEYS[right]);
    }
    expected.push(way === 2 ? 'review' : 'passed');
    assert.equal(statusOf(last.lesson, s.n), expected[i], `${at}${PATHS[way]}`);
    seen.add(way);

    if (i < bank.sections.length - 1) {
      const { result } = sealed(await tool('next_section'));
      assert.equal(result.section.n, s.n + 1);
    }
  }

  // 跳回前一節再回來，紀錄不變
  const end = bank.sections.length;
  for (const n of [end - 1, end]) {
    const { result, lesson } = sealed(await tool('goto_section', { section: n }));
    assert.equal(result.moved, true);
    assert.equal(lesson.section.n, n);
    assert.deepEqual(lesson.records.map(r => r.status), expected);
  }
  assert.equal((await tool('next_section')).result.finished, true);

  const { result: saved } = await tool('end_session', { summary: '走完一堂課', takeaways: ['我的理解'] });
  assert.equal(saved.saved, true);
  assert.equal(saved.wip, expected.includes('review'));
  const note = fs.readFileSync(path.join(dir, saved.file), 'utf8');
  for (const [i, s] of bank.sections.entries()) {
    assert.ok(note.includes(`\n## ${s.n}. ${s.title}\n`), `筆記缺第 ${s.n} 節`);
    assert.equal(note.includes(`- [ ] 複習第 ${s.n} 節「`), expected[i] === 'review');
  }
  // 題目本身可能提到 undefined（例如 undefined reference），先拿掉再檢查
  const own = bank.sections.flatMap(s => [s.probe, ...s.confirm]).flatMap(q => [q.q, ...q.options.flatMap(o => [o.text, o.misconception])]);
  const rest = own.filter(x => BROKEN.test(x || '')).reduce((n, x) => n.replaceAll(x, ''), note);
  assert.doesNotMatch(rest, BROKEN);
}

test('每一份題庫都能完整上完一堂課', async t => {
  const r = await rig(t), seen = new Set();
  const ids = listBanks();
  let ran = 0, slow = ['', 0];
  const begin = performance.now();
  for (const [turn, id] of ids.entries()) {
    await t.test(id, async () => {
      const t0 = performance.now();
      await takeLesson(r, id, turn, seen); ran++;
      const ms = performance.now() - t0; if (ms > slow[1]) slow = [id, ms];
    });
  }
  const total = performance.now() - begin;
  t.diagnostic(`${ran} 回共 ${(total / 1000).toFixed(1)} 秒，平均 ${Math.round(total / Math.max(1, ran))} ms，最慢的是 ${slow[0]}（${Math.round(slow[1])} ms）`);
  assert.ok(slow[1] < 5000, '上完一堂課花太久，服務的回應變慢了'); // 平均時間隨電腦忙碌程度變動，只印出來
  assert.ok(ran > 0, '一回都沒有跑到');
  assert.equal(ran, listBanks().length, '有題庫沒有跑完');
  assert.equal(seen.size, PATHS.length, '三種作答路徑沒有都走到');
});

test('列出還沒有題庫的頁面', t => {
  const root = path.join(REPO, 'codestory');
  const pages = fs.readdirSync(root).flatMap(d => fs.statSync(path.join(root, d)).isDirectory()
    ? fs.readdirSync(path.join(root, d)).filter(f => /^\d+-.*\.html$/.test(f)).map(f => `${d}/${f.slice(0, -5)}`) : []);
  const banks = listBanks();
  assert.ok(pages.length > 0);
  assert.deepEqual(banks.filter(id => !pages.includes(id)), [], '題庫沒有對應的頁面');
  const missing = pages.filter(id => !banks.includes(id));
  t.diagnostic(`${pages.length} 頁裡有 ${missing.length} 頁還沒有題庫${missing.length ? `：${missing.join('、')}` : ''}`);
});
