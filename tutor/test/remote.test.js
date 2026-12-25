'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createServer } = require('../server');
const { loadBank, listLessons } = require('../lib/bank');
const { loadPage, pointTarget, evidencePoints } = require('../lib/page');

const BANK = '02-data-structures/01-intrusive-list', bank = loadBank(BANK), page = loadPage(bank.page);

async function rig(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-remote-'));
  const cfg = { key: '', model: 'gemini-live-1', lang: 'zh-Hant', voice: '', notesDir: dir, apiVersion: 'v1beta', httpBase: 'http://127.0.0.1:0', wsBase: 'ws://127.0.0.1:0' };
  const server = createServer(cfg);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const api = async (name, body) => {
    const r = await fetch(`${base}/api/tutor/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    assert.equal(r.ok, true, JSON.stringify(j));
    return j;
  };
  const openEvents = async () => {
    const ac = new AbortController();
    const res = await fetch(`${base}/api/tutor/events`, { signal: ac.signal });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /text\/event-stream/);
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    const events = [];
    let buf = '';
    const waiters = [];
    const pump = (async () => {
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) !== -1) {
            const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
            const m = chunk.match(/^data: (.*)$/m);
            if (!m) continue;
            const ev = JSON.parse(m[1]);
            events.push(ev);
            for (const w of [...waiters]) if (w.pred(ev)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(ev); }
          }
        }
      } catch { /* aborted */ }
    })();
    const next = (pred = () => true, label = 'event') => new Promise((resolve, reject) => {
      const hit = events.find(pred);
      if (hit) return resolve(hit);
      const timer = setTimeout(() => reject(new Error(`等不到 ${label}：${JSON.stringify(events)}`)), 3000);
      timer.unref();
      waiters.push({ pred, resolve: ev => { clearTimeout(timer); resolve(ev); } });
    });
    const close = () => { ac.abort(); return pump; };
    return { events, next, close };
  };
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { base, api, openEvents };
}

test('events 廣播 remote 課堂（不洩漏 correct:true），忽略非 remote 課堂', async t => {
  const r = await rig(t);
  const sub = await r.openEvents();
  t.after(() => sub.close());

  // 非 remote 課堂不應廣播
  await r.api('start', { bank: BANK, section: 1 });
  // remote 課堂應廣播 start / point_at / show_question / answer
  const snap = await r.api('start', { bank: BANK, section: 1, remote: true });
  const evStart = await sub.next(e => e.type === 'start', 'start');
  assert.equal(evStart.lesson.id, snap.id);
  assert.equal(evStart.bank, BANK);

  await r.api('tool', { id: snap.id, name: 'point_at', args: { block: 1 } });
  const evPoint = await sub.next(e => e.type === 'tool' && e.name === 'point_at', 'point_at');
  assert.ok(evPoint.result.target);

  await r.api('tool', { id: snap.id, name: 'show_question', args: { kind: 'probe' } });
  const evProbe = await sub.next(e => e.type === 'tool' && e.name === 'show_question', 'probe');
  assert.equal(evProbe.result.kind, 'probe');

  await r.api('answer', { id: snap.id, question_id: evProbe.result.question_id, choice: 'B' });
  const evAns = await sub.next(e => e.type === 'answer', 'answer');
  assert.equal(evAns.result.choice, 'B');

  await r.api('tool', { id: snap.id, name: 'show_question', args: { kind: 'confirm' } });
  const evConfirm = await sub.next(e => e.type === 'tool' && e.name === 'show_question' && e.result.kind === 'confirm', 'confirm');
  assert.ok(!JSON.stringify(evConfirm.result.options).includes('"correct":true'));
  assert.ok(!JSON.stringify(evConfirm.lesson.pending.options).includes('"correct":true'));
  assert.ok(!sub.events.filter(e => e.type === 'start' || e.name === 'show_question').some(e => JSON.stringify(e).includes('"correct":true')));
  assert.equal(sub.events.filter(e => e.type === 'start').length, 1);
});

test('晚連上 events 會重播 section、lastPoint、pending question；換節會清掉 lastPoint', async t => {
  const r = await rig(t);
  const snap = await r.api('start', { bank: BANK, section: 1, remote: true });
  await r.api('tool', { id: snap.id, name: 'point_at', args: { block: 1 } });
  const { result: q } = await r.api('tool', { id: snap.id, name: 'show_question', args: { kind: 'probe' } });

  const sub1 = await r.openEvents();
  const s1 = await sub1.next(e => e.type === 'start', 'replay start');
  const p1 = await sub1.next(e => e.name === 'point_at', 'replay point');
  const q1 = await sub1.next(e => e.name === 'show_question', 'replay question');
  assert.equal(s1.replay, true);
  assert.equal(s1.lesson.section.n, 1);
  assert.ok(p1.result.target);
  assert.equal(q1.result.question_id, q.question_id);
  assert.ok(!JSON.stringify(q1.result.options).includes('"correct":true'));
  await sub1.close();

  // 完成第一節並換到第二節後，重播應為第 2 節且不帶舊的 point_at
  await r.api('answer', { id: snap.id, question_id: q.question_id, choice: 'B' });
  const { result: c1 } = await r.api('tool', { id: snap.id, name: 'show_question', args: { kind: 'confirm' } });
  const rightIdx = bank.sections[0].confirm[0].options.findIndex(o => o.correct);
  await r.api('tool', { id: snap.id, name: 'submit_answer', args: { question_id: c1.question_id, choice: 'ABCD'[rightIdx] } });
  await r.api('tool', { id: snap.id, name: 'next_section', args: {} });

  const sub2 = await r.openEvents();
  const s2 = await sub2.next(e => e.type === 'start', 'replay s2');
  assert.equal(s2.lesson.section.n, 2);
  await new Promise(ok => setTimeout(ok, 40));
  assert.equal(sub2.events.some(e => e.name === 'point_at'), false);
  await sub2.close();
});

test('wait 在作答後立刻回傳完整結果；已作答立即回傳；逾時回傳 waiting:true', async t => {
  const r = await rig(t);
  const snap = await r.api('start', { bank: BANK, section: 1, remote: true });
  const { result: q } = await r.api('tool', { id: snap.id, name: 'show_question', args: { kind: 'probe' } });

  // 逾時
  const timedOut = await r.api('wait', { id: snap.id, question_id: q.question_id, timeout_ms: 60 });
  assert.deepEqual(timedOut, { waiting: true });

  // 等待點選作答
  const pendingWait = r.api('wait', { id: snap.id, question_id: q.question_id, timeout_ms: 5000 });
  await new Promise(ok => setTimeout(ok, 20));
  await r.api('answer', { id: snap.id, question_id: q.question_id, choice: 'B' });
  const fresh = await pendingWait;
  assert.equal(fresh.question_id, q.question_id);
  assert.equal(fresh.choice, 'B');
  assert.ok(fresh.reply);
  assert.ok(fresh.directive);

  // 已作答：立即回傳（經由 Lesson.findAnswer）
  const already = await r.api('wait', { id: snap.id, question_id: q.question_id, timeout_ms: 5000 });
  assert.equal(already.question_id, q.question_id);
  assert.equal(already.choice, 'B');
  assert.equal(already.level, fresh.level);

  // 等待語音作答（confirm）
  const { result: c } = await r.api('tool', { id: snap.id, name: 'show_question', args: { kind: 'confirm' } });
  const rightIdx = bank.sections[0].confirm[0].options.findIndex(o => o.correct);
  const waitConfirm = r.api('wait', { id: snap.id, question_id: c.question_id, timeout_ms: 5000 });
  await new Promise(ok => setTimeout(ok, 20));
  await r.api('tool', { id: snap.id, name: 'submit_answer', args: { question_id: c.question_id, choice: 'ABCD'[rightIdx] } });
  const confirmRes = await waitConfirm;
  assert.equal(confirmRes.correct, true);
  assert.ok(confirmRes.directive);
  assert.ok(confirmRes.why);
});

test('作答後自動標示依據並附下一題；答對不標；非 remote 課堂不變；重送不再標', async t => {
  const r = await rig(t);
  const [sec] = bank.sections, key = (q, ok) => 'ABCD'[q.options.findIndex(o => !!o.correct === ok)];
  const snap = await r.api('start', { bank: BANK, section: 1, remote: true });
  assert.equal(snap.upcoming.question_id, sec.probe.id);
  const sub = await r.openEvents();
  const run = async (kind, choice) => {
    const { result: q, lesson } = await r.api('tool', { id: snap.id, name: 'show_question', args: { kind } });
    assert.equal(lesson.upcoming, null);
    const w = r.api('wait', { id: snap.id, question_id: q.question_id, timeout_ms: 5000 });
    await r.api('answer', { id: snap.id, question_id: q.question_id, choice });
    return w;
  };
  const autos = () => sub.events.filter(e => e.name === 'point_at' && e.result.auto);

  const a = await run('probe', 'B');
  assert.deepEqual(a.pointed, evidencePoints(page.sections[0], sec.confirm[0].evidence));
  assert.equal(a.next_question.question_id, sec.confirm[0].id);
  assert.doesNotMatch(JSON.stringify(a.next_question), /"(correct|why|misconception)"/);
  const ev = await sub.next(e => e.name === 'point_at' && e.result.auto, 'auto point');
  assert.equal(ev.result.targets.length, a.pointed.length);
  assert.ok(sub.events.findIndex(e => e.type === 'answer') < sub.events.indexOf(ev));

  const b = await run('confirm', key(sec.confirm[0], false));
  assert.deepEqual(b.pointed, evidencePoints(page.sections[0], sec.confirm[0].evidence));
  assert.equal(b.next_question.question_id, sec.confirm[1].id);
  const c = await run('confirm', key(sec.confirm[1], true));
  assert.equal(c.pointed, undefined);
  assert.equal(c.next_question, undefined);
  const again = await r.api('answer', { id: snap.id, question_id: sec.confirm[0].id, choice: 'A' });
  assert.equal(again.result.already_answered, true);
  await new Promise(ok => setTimeout(ok, 40));
  assert.equal(autos().length, 2);
  await sub.close();

  const plain = await r.api('start', { bank: BANK, section: 1 });
  await r.api('tool', { id: plain.id, name: 'show_question', args: { kind: 'probe' } });
  const { result } = await r.api('tool', { id: plain.id, name: 'submit_answer', args: { question_id: sec.probe.id, choice: 'A' } });
  assert.equal(result.pointed, undefined);
  assert.equal(result.next_question, undefined);
});

test('evidencePoints：依教材順序、程式碼標到行、最多 3 處、找不到就略過', () => {
  const s = { blocks: [
    { type: 'p', html: '第一段 <code>abc</code> 說明' },
    { type: 'code', file: 'a.c', lines: [{ n: 10, t: 'int x;' }, { gap: 3 }, { n: 14, t: 'x = 1;' }, { n: 15, t: 'dup' }, { n: 16, t: 'dup' }] },
    { type: 'p', html: '第三段' }, { type: 'p', html: '第四段' },
  ] };
  assert.deepEqual(evidencePoints(s, ['x = 1;', 'int x;', '第一段 abc']), [{ block: 1 }, { block: 2, from: 10, to: 14 }]);
  assert.deepEqual(evidencePoints(s, ['dup']), [{ block: 2 }]);
  assert.equal(evidencePoints(s, ['第四段', '第三段', 'int x;', '第一段']).length, 3);
  assert.deepEqual(evidencePoints(s, ['沒有這句']), []);
});

test('每一份題庫作答後的標示都標得到', () => {
  for (const { id } of listLessons()) {
    const b = loadBank(id), p = loadPage(b.page);
    b.sections.forEach((s, i) => s.confirm.forEach(q => {
      for (const { block, from, to, step } of evidencePoints(p.sections[i], q.evidence)) {
        const target = pointTarget(p.sections[i], block, from, to, { step });
        assert.ok(target && (from == null || target.lines) && target.step === step, `${id} ${q.id}`);
      }
    }));
  }
});

test('events 擋掉非 localhost Host；wait 提早斷線不會讓服務出錯', async t => {
  const r = await rig(t);
  const u = new URL(r.base);
  const status = await new Promise((ok, no) => {
    const req = http.request({ host: u.hostname, port: u.port, path: '/api/tutor/events', headers: { host: 'evil.example' } }, res => { res.resume(); ok(res.statusCode); });
    req.on('error', no); req.end();
  });
  assert.equal(status, 403);

  const snap = await r.api('start', { bank: BANK, section: 1, remote: true });
  const { result: q } = await r.api('tool', { id: snap.id, name: 'show_question', args: { kind: 'probe' } });
  const ac = new AbortController();
  const p = fetch(`${r.base}/api/tutor/wait`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: snap.id, question_id: q.question_id, timeout_ms: 5000 }),
    signal: ac.signal,
  }).catch(() => {});
  await new Promise(ok => setTimeout(ok, 20));
  ac.abort();
  await p;
  // 服務仍正常回應
  const again = await r.api('wait', { id: snap.id, question_id: q.question_id, timeout_ms: 40 });
  assert.deepEqual(again, { waiting: true });
});

test('比 wait 早點選，wait 仍拿得到含 directive 的完整結果', async t => {
  const r = await rig(t);
  const snap = await r.api('start', { bank: BANK, section: 1, remote: true });
  const q = (await r.api('tool', { id: snap.id, name: 'show_question', args: { kind: 'probe' } })).result;
  await r.api('answer', { id: snap.id, question_id: q.question_id, choice: 'B' });
  const got = await r.api('wait', { id: snap.id, question_id: q.question_id, timeout_ms: 100 });
  assert.equal(got.choice, 'B');
  assert.ok(got.directive);
  assert.ok(got.reply);
});

test('status 回傳 remote: 6 和教材名稱；goto_section 會換節並清掉 lastPoint', async t => {
  const r = await rig(t);
  const st = await (await fetch(`${r.base}/api/tutor/status`)).json();
  assert.equal(st.remote, 6);
  assert.equal(st.course, 'linux');

  const snap = await r.api('start', { bank: BANK, section: 1, remote: true });
  await r.api('tool', { id: snap.id, name: 'point_at', args: { block: 1 } });
  const { result: g } = await r.api('tool', { id: snap.id, name: 'goto_section', args: { section: 3 } });
  assert.equal(g.moved, true);
  assert.equal(g.section.n, 3);

  const sub = await r.openEvents();
  const s = await sub.next(e => e.type === 'start', 'replay after goto');
  assert.equal(s.lesson.section.n, 3);
  await new Promise(ok => setTimeout(ok, 40));
  assert.equal(sub.events.some(e => e.name === 'point_at'), false);
  await sub.close();
});

test('放棄題目時 wait 立刻與事後都收到 cancelled:true（skip_probe、next skip、goto、end_session、API end）', async t => {
  const r = await rig(t);
  // 1. skip_probe（probe pending）
  let s = await r.api('start', { bank: BANK, section: 1, remote: true });
  let q = (await r.api('tool', { id: s.id, name: 'show_question', args: { kind: 'probe' } })).result;
  let w = r.api('wait', { id: s.id, question_id: q.question_id, timeout_ms: 5000 });
  await new Promise(ok => setTimeout(ok, 20));
  const { result: c1 } = await r.api('tool', { id: s.id, name: 'show_question', args: { kind: 'confirm', skip_probe: true } });
  assert.equal(c1.kind, 'confirm');
  const expected = { question_id: q.question_id, cancelled: true, directive: '這一題已經收掉，不用回應。' };
  assert.deepEqual(await w, expected);
  assert.deepEqual(await r.api('wait', { id: s.id, question_id: q.question_id, timeout_ms: 100 }), expected);

  // 2. next_section skip
  w = r.api('wait', { id: s.id, question_id: c1.question_id, timeout_ms: 5000 });
  await new Promise(ok => setTimeout(ok, 20));
  await r.api('tool', { id: s.id, name: 'next_section', args: { skip: true } });
  assert.equal((await w).cancelled, true);

  // 3. goto_section
  q = (await r.api('tool', { id: s.id, name: 'show_question', args: { kind: 'probe' } })).result;
  w = r.api('wait', { id: s.id, question_id: q.question_id, timeout_ms: 5000 });
  await new Promise(ok => setTimeout(ok, 20));
  await r.api('tool', { id: s.id, name: 'goto_section', args: { section: 4 } });
  assert.equal((await w).cancelled, true);

  // 4. end_session
  q = (await r.api('tool', { id: s.id, name: 'show_question', args: { kind: 'probe' } })).result;
  w = r.api('wait', { id: s.id, question_id: q.question_id, timeout_ms: 5000 });
  await new Promise(ok => setTimeout(ok, 20));
  await r.api('tool', { id: s.id, name: 'end_session', args: {} });
  assert.equal((await w).cancelled, true);
  assert.equal((await r.api('wait', { id: s.id, question_id: q.question_id, timeout_ms: 100 })).cancelled, true);

  // 5. API end（對 remote 課堂廣播 end_session，重播不再送舊 lastPoint/pending）
  s = await r.api('start', { bank: BANK, section: 1, remote: true });
  await r.api('tool', { id: s.id, name: 'point_at', args: { block: 1 } });
  q = (await r.api('tool', { id: s.id, name: 'show_question', args: { kind: 'probe' } })).result;
  const sub = await r.openEvents();
  await sub.next(e => e.type === 'start', 'pre-end start');
  w = r.api('wait', { id: s.id, question_id: q.question_id, timeout_ms: 5000 });
  await new Promise(ok => setTimeout(ok, 20));
  await r.api('end', { id: s.id });
  assert.equal((await w).cancelled, true);
  const endEv = await sub.next(e => e.type === 'tool' && e.name === 'end_session', 'API end broadcast');
  assert.ok(endEv.result.file);
  await sub.close();

  const replaySub = await r.openEvents();
  const rs = await replaySub.next(e => e.type === 'start', 'replay ended');
  assert.ok(rs.lesson.ended);
  await new Promise(ok => setTimeout(ok, 40));
  assert.equal(replaySub.events.some(e => e.name === 'point_at' || e.name === 'show_question'), false);
  await replaySub.close();
});

test('每題結果只算第一次送達：already_delivered、age_seconds、語音作答算第二次送達', async t => {
  const r = await rig(t);
  const s = await r.api('start', { bank: BANK, section: 1, remote: true });
  const q1 = (await r.api('tool', { id: s.id, name: 'show_question', args: { kind: 'probe' } })).result;

  // 點選作答：第一次 wait 不標 already_delivered，且帶整數 age_seconds
  await r.api('answer', { id: s.id, question_id: q1.question_id, choice: 'B' });
  const w1 = await r.api('wait', { id: s.id, question_id: q1.question_id, timeout_ms: 100 });
  assert.equal(w1.already_delivered, undefined);
  assert.equal(w1.source, 'click');
  assert.equal(Number.isInteger(w1.age_seconds), true);
  assert.ok(w1.directive && !w1.directive.includes('剛才已經拿到了'));

  // 第二次 wait 標 already_delivered 並換 directive，但保留完整欄位
  const w2 = await r.api('wait', { id: s.id, question_id: q1.question_id, timeout_ms: 100 });
  assert.equal(w2.already_delivered, true);
  assert.equal(w2.choice, 'B');
  assert.equal(w2.reply, w1.reply);
  assert.equal(w2.directive, '這個結果剛才已經拿到了，不要再回應一次。');
  assert.equal(Number.isInteger(w2.age_seconds), true);

  // 語音作答時，正在等的 wait 算第二次送達
  const c1 = (await r.api('tool', { id: s.id, name: 'show_question', args: { kind: 'confirm' } })).result;
  const wc = r.api('wait', { id: s.id, question_id: c1.question_id, timeout_ms: 5000 });
  await new Promise(ok => setTimeout(ok, 20));
  const rightIdx = bank.sections[0].confirm[0].options.findIndex(o => o.correct);
  await r.api('tool', { id: s.id, name: 'submit_answer', args: { question_id: c1.question_id, choice: 'ABCD'[rightIdx] } });
  const got = await wc;
  assert.equal(got.already_delivered, true);
  assert.equal(got.source, 'voice');
  assert.equal(got.directive, '這個結果剛才已經拿到了，不要再回應一次。');
  assert.ok(got.why);
});

test('point_at 支援多處 points（1..3）、同區塊兩段行號、無效行號整筆 ToolError、單處維持舊行為', async t => {
  const { loadPage } = require('../lib/page');
  const page = loadPage(bank.page);
  const s2 = page.sections[1];
  const codeIdx = s2.blocks.findIndex(b => b.type === 'code');
  const nums = s2.blocks[codeIdx].lines.filter(l => !l.gap).map(l => l.n);
  const figIdx = s2.blocks.findIndex(b => b.type === 'fig');

  const r = await rig(t);
  const s = await r.api('start', { bank: BANK, section: 2, remote: true });

  // 多處（含同區塊兩段行號）
  const { result: multi } = await r.api('tool', {
    id: s.id,
    name: 'point_at',
    args: { points: [{ block: codeIdx + 1, from: nums[0], to: nums[1] }, { block: codeIdx + 1, from: nums[2], to: nums[2] }, { block: figIdx + 1 }] },
  });
  assert.equal(multi.targets.length, 3);
  assert.deepEqual(multi.target, multi.targets[0]);
  assert.deepEqual(multi.targets[0].lines, [nums[0], nums[1]]);
  assert.deepEqual(multi.targets[1].lines, [nums[2], nums[2]]);

  // points 無效行號 → ToolError 指明第幾處
  const { result: badLine } = await r.api('tool', {
    id: s.id,
    name: 'point_at',
    args: { points: [{ block: codeIdx + 1, from: nums[0] }, { block: codeIdx + 1, from: 999999 }] },
  });
  assert.match(badLine.error, /第 2 處.*行號/);

  // 數量超界
  assert.ok((await r.api('tool', { id: s.id, name: 'point_at', args: { points: [] } })).result.error);
  assert.ok((await r.api('tool', { id: s.id, name: 'point_at', args: { points: [{ block: 1 }, { block: 1 }, { block: 1 }, { block: 1 }] } })).result.error);

  // 單處舊行為不變，但帶 targets
  const { result: single } = await r.api('tool', { id: s.id, name: 'point_at', args: { block: codeIdx + 1, from: 999999 } });
  assert.equal(single.target.lines, null);
  assert.equal(single.targets.length, 1);
  assert.deepEqual(single.targets[0], single.target);
});

test('start remote:true 時，舊課堂未結束且有紀錄會先存筆記並 broadcast end_session', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-remote-switch-'));
  const cfg = { key: '', model: 'gemini-live-1', lang: 'zh-Hant', voice: '', notesDir: dir, apiVersion: 'v1beta', httpBase: 'http://127.0.0.1:0', wsBase: 'ws://127.0.0.1:0' };
  const server = createServer(cfg);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const api = async (name, body) => (await fetch(`${base}/api/tutor/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();

  const ac = new AbortController();
  const res = await fetch(`${base}/api/tutor/events`, { signal: ac.signal });
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  const events = [];
  let buf = '';
  const pump = (async () => {
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) !== -1) {
          const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
          const m = chunk.match(/^data: (.*)$/m);
          if (m) events.push(JSON.parse(m[1]));
        }
      }
    } catch {}
  })();

  // 無紀錄的課堂被取代時不存筆記
  await api('start', { bank: BANK, section: 1, remote: true });
  const s1 = await api('start', { bank: BANK, section: 1, remote: true });
  assert.equal(fs.readdirSync(dir).length, 0);

  // 有出題紀錄的課堂被取代時會先存筆記並 broadcast end_session
  await api('tool', { id: s1.id, name: 'show_question', args: { kind: 'probe' } });
  const s2 = await api('start', { bank: BANK, section: 2, remote: true });
  assert.notEqual(s2.id, s1.id);
  await new Promise(ok => setTimeout(ok, 40));
  ac.abort();
  await pump;

  const files = fs.readdirSync(dir).filter(f => f.endsWith('.md'));
  assert.equal(files.length, 1);
  assert.ok(events.some(e => e.type === 'tool' && e.name === 'end_session' && e.lesson.id === s1.id));
});

test('題目收掉後跳回同一節可以重出，wait 會等新的作答', async t => {
  const r = await rig(t);
  const snap = await r.api('start', { bank: BANK, section: 1, remote: true });
  const tool = (name, args) => r.api('tool', { id: snap.id, name, args });
  const q = (await tool('show_question', { kind: 'probe' })).result;
  await tool('goto_section', { section: 2 });
  await tool('goto_section', { section: 1 });
  const again = (await tool('show_question', { kind: 'probe' })).result;
  assert.equal(again.question_id, q.question_id);
  assert.deepEqual(await r.api('wait', { id: snap.id, question_id: q.question_id, timeout_ms: 40 }), { waiting: true });
  await r.api('answer', { id: snap.id, question_id: q.question_id, choice: 'B' });
  const got = await r.api('wait', { id: snap.id, question_id: q.question_id, timeout_ms: 100 });
  assert.equal(got.choice, 'B');
  assert.equal(got.already_delivered, undefined);
});
