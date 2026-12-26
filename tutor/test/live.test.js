'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createServer } = require('../server');
const { startMock } = require('../mock/live');
const { loadBank, listBanks } = require('../lib/bank');
const { loadPage } = require('../lib/page');

const BANK = '02-data-structures/01-intrusive-list', bank = loadBank(BANK);
const page = loadPage(bank.page), KEY = 'secret-test-key';

async function rig(t, opts = {}) {
  const mock = await startMock(opts);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-'));
  const cfg = { key: KEY, model: 'gemini-live-1', lang: 'zh-Hant', voice: '', notesDir: dir, apiVersion: 'v1beta', httpBase: mock.httpBase, wsBase: mock.wsBase, ...opts.cfg };
  const server = createServer(cfg);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const { LiveClient } = await import('../web/live-client.mjs');
  const ev = [], waiters = [];
  const on = (type, data) => { ev.push({ type, data }); for (const w of [...waiters]) if (w.f(type, data)) { waiters.splice(waiters.indexOf(w), 1); w.r(data); } };
  const until = (f, what = '') => new Promise((r, j) => { waiters.push({ f, r }); setTimeout(() => j(new Error('等不到 ' + what + '：' + JSON.stringify(ev.slice(-4)))), 4000).unref(); });
  const seen = [];
  const api = async (name, body) => {
    const r = await fetch(`${base}/api/tutor/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const text = await r.text(); seen.push(text); const j = JSON.parse(text);
    if (!r.ok) throw new Error(j.error); return j;
  };
  const speaker = { played: 0, cleared: 0, play() { this.played++; }, clear() { this.cleared++; }, drained: async () => {}, playing() { return !!this.busy; } };
  const mic = { on: false, start(cb) { this.on = true; this.cb = cb; }, stop() { this.on = false; } };
  const client = new LiveClient({ api, speaker, mic, on, retryMs: 5, ...opts.client });
  t.after(() => { client.drop(); server.closeAllConnections(); server.close(); mock.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { mock, server, client, until, ev, dir, base, seen, speaker, mic, api };
}
// 電腦忙的時候固定等幾十毫秒不夠，改成等到條件成立
const waitFor = async f => { for (let i = 0; i < 200 && !f(); i++) await new Promise(x => setTimeout(x, 20)); };
const pickFor = (q, ok) => { const c = bank.sections.flatMap(s => s.confirm).find(x => x.id === q.question_id); return 'ABCD'[c.options.findIndex(o => !!o.correct === ok)]; };
const isQ = (kind, n) => (t, d) => t === 'question' && d.kind === kind && [bank.sections[n - 1].probe, ...bank.sections[n - 1].confirm].some(q => q.id === d.question_id);
const N = bank.sections.length;

test('用示範走完一堂課：每節新連線、只帶當節教材、存下筆記、金鑰不外流', async t => {
  const r = await rig(t);
  let next = r.until(isQ('probe', 1), 's1 探底');
  await r.client.start({ bank: BANK, section: 1 });
  for (let n = 1; n <= N; n++) {
    let q = await next;
    let p = r.until(isQ('confirm', n), `s${n} 確認`);
    if (n % 2) await r.client.pick(q.question_id, 'B'); else r.client.type('B');
    q = await p;
    if (n === 2) { p = r.until((t, d) => isQ('confirm', 2)(t, d) && d.question_id !== q.question_id, '換題'); await r.client.pick(q.question_id, pickFor(q, false)); q = await p; }
    next = n < N ? r.until(isQ('probe', n + 1), `s${n + 1} 探底`) : r.until(t => t === 'ended', '結束');
    const said = r.until((t, d) => t === 'tutor' && /還有沒有想問/.test(d), '問還有沒有問題');
    if (n % 2) await r.client.pick(q.question_id, pickFor(q, true)); else r.client.type(pickFor(q, true));
    await said; assert.equal(r.mock.log.conns.length, n, '沒有同意就不換節');
    if (n < N && n % 2) await r.client.nextSection(); else r.client.type(n < N ? '進下一節' : '沒有問題了');
  }
  const end = await next;
  assert.equal(end.wip, false);
  assert.equal(r.mock.log.conns.length, N);
  assert.equal(new Set(r.mock.log.mints.map(m => m.body.bidiGenerateContentSetup.systemInstruction.parts[0].text)).size, N);
  const note = fs.readFileSync(path.join(r.dir, end.file), 'utf8');
  assert.ok(note.includes(`${N} / ${N} 節通過`)); assert.match(note, /沒答對/); assert.ok(!note.includes('wip'));
  assert.ok(r.speaker.played > 0); assert.equal(r.mic.on, false);
  const talk = fs.readFileSync(path.join(r.dir, end.transcript), 'utf8');
  assert.equal(end.unsaved, 0); assert.equal((talk.match(/^## 第 \d 節/gm) || []).length, N);
  // 畫面上出現過的每一句都要在檔案裡
  for (const e of r.ev.filter(e => e.type === 'tutor' || e.type === 'me')) assert.ok(talk.includes(e.data.replace(/\s+/g, ' ').trim().replace(/</g, '\\<')), e.data);
  assert.match(talk, /作答\*\*：選 B/); assert.match(talk, /沒答對/); assert.ok(!talk.includes(KEY));
  assert.ok(r.mock.log.mints.every(m => m.key === KEY && m.body.uses === 1));
  assert.ok(!r.seen.join('').includes(KEY), '金鑰出現在回應裡');
  assert.ok(!r.seen.join('').includes('教材開始'), '指令出現在回應裡');
  const all = r.ev.filter(e => e.type === 'point').map(e => e.data), points = all.filter(p => !Array.isArray(p)); // 陣列是程式標的，其他是模型標的
  assert.ok(all.length - points.length >= N, '每一節作答後，程式都會標');
  assert.equal(points.length, N);
  // 有動畫的節先停在動畫的某一步，其他節標程式碼的行號
  const anims = page.sections.map(s => s.blocks.find(b => b.fig?.type === 'anim'));
  assert.ok(anims.some(Boolean) && !anims.every(Boolean));
  points.forEach((p, i) => (anims[i] ? assert.deepEqual([p.type, p.step, p.steps], ['fig', 2, anims[i].fig.steps.length]) : assert.ok(p.type === 'code' && p.lines.length === 2, `第 ${i + 1} 節`)));
});

test('用說的要停：存成 wip', async t => {
  const r = await rig(t);
  const q = r.until(isQ('probe', 1)); await r.client.start({ bank: BANK, section: 1 }); await q;
  const e = r.until(t => t === 'ended'); r.client.type('先到這裡，幫我記錄');
  const end = await e; assert.equal(end.wip, true);
  assert.match(fs.readFileSync(path.join(r.dir, end.file), 'utf8'), /\[!warning\] 還沒走完/);
});

test('斷線會用續接代碼接回，不重新開場', async t => {
  const r = await rig(t);
  const q = r.until(isQ('probe', 1)); await r.client.start({ bank: BANK, section: 1 }); await q;
  await new Promise(x => setTimeout(x, 30));
  const live = r.until((t, d) => t === 'state' && d.state === 'live');
  r.mock.log.conns[0].close(1011, 'internal'); await live;
  await new Promise(x => setTimeout(x, 30));
  const c = r.mock.log.conns[1];
  assert.match(c.setup.sessionResumption.handle, /^h-/);
  assert.equal(c.received.filter(m => m.clientContent).length, 0);
  r.mic.cb('AAAA', 'audio/pcm;rate=48000'); await new Promise(x => setTimeout(x, 30));
  assert.equal(c.received.at(-1).realtimeInput.audio.mimeType, 'audio/pcm;rate=48000');
});

test('GoAway 會換連線；暫停後可以繼續', async t => {
  const r = await rig(t);
  const q = r.until(isQ('probe', 1)); await r.client.start({ bank: BANK, section: 1 }); await q;
  await new Promise(x => setTimeout(x, 30));
  let live = r.until((t, d) => t === 'state' && d.state === 'live');
  r.mock.log.conns[0].send({ goAway: { timeLeft: '30s' } }); await live;
  assert.equal(r.mock.log.conns.length, 2);
  r.client.pause(); assert.equal(r.mic.on, false);
  live = r.until((t, d) => t === 'state' && d.state === 'live'); await r.client.resume(); await live;
  assert.equal(r.mock.log.conns.length, 3);
});

test('打斷時清掉還沒播的聲音；被取消的工具呼叫不執行', async t => {
  const r = await rig(t, { manual: true });
  const live = r.until((t, d) => t === 'state' && d.state === 'live'); await r.client.start({ bank: BANK, section: 1 }); await live; await new Promise(x => setTimeout(x, 30));
  const c = r.mock.log.conns[0], n = r.speaker.cleared;
  c.send({ serverContent: { interrupted: true } });
  c.send({ toolCallCancellation: { ids: ['fc-1'] } }); c.call('show_question', { kind: 'probe' });
  const bad = c.received.length; c.call('show_question', { kind: 'confirm' });
  await waitFor(() => c.received.slice(bad).some(m => m.toolResponse)); await new Promise(x => setTimeout(x, 60));
  assert.equal(r.speaker.cleared, n + 1);
  assert.ok(!r.ev.some(e => e.type === 'question'));
  assert.match(c.received.slice(bad).at(-1).toolResponse.functionResponses[0].response.error, /還沒探底/);
});

for (const [name, opt] of [['token', 'rejectOptional'], ['連線', 'rejectSetup']]) {
  test(`${name}階段不接受選用設定時，會改用最少設定`, async t => {
    const r = await rig(t, { [opt]: true });
    const q = r.until(isQ('probe', 1)); await r.client.start({ bank: BANK, section: 1 }); await q;
    assert.equal(r.mock.log.mints.at(-1).body.bidiGenerateContentSetup.realtimeInputConfig, undefined);
  });
}

test('金鑰錯誤：說明原因，但遮掉金鑰；沒有金鑰也有說明', async t => {
  const a = await rig(t, { badKey: true });
  let e = a.until((t, d) => t === 'state' && d.state === 'error'); await a.client.start({ bank: BANK, section: 1 });
  const { detail } = await e; assert.match(detail, /API key not valid/); assert.ok(!detail.includes(KEY));
  const b = await rig(t, { cfg: { key: '' } });
  e = b.until((t, d) => t === 'state' && d.state === 'error'); await b.client.start({ bank: BANK, section: 1 });
  assert.match((await e).detail, /還沒有金鑰/);
});

test('5 分鐘沒互動會自動暫停（測試用短時間）', async t => {
  const r = await rig(t, { client: { idleMs: 80 } });
  const p = r.until((t, d) => t === 'state' && d.state === 'paused'); await r.client.start({ bank: BANK, section: 1 });
  assert.match((await p).detail, /自動暫停/);
});

test('本機服務只開放教材，擋掉其他網站', async t => {
  const r = await rig(t);
  const raw = (p, headers = {}, method = 'GET', body) => new Promise((ok, no) => {
    const u = new URL(r.base); const q = http.request({ host: u.hostname, port: u.port, path: p, method, headers }, s => { let b = ''; s.on('data', d => { b += d; }); s.on('end', () => ok({ status: s.statusCode, body: b })); });
    q.on('error', no); q.end(body);
  });
  assert.equal((await raw('/codestory/02-data-structures/01-intrusive-list.html')).status, 200);
  assert.equal((await raw('/tutor/web/quiz.js')).status, 200);
  for (const p of ['/tutor/.env', '/tutor/.env.example', '/.git/config', '/tutor/web/../.env', '/tutor/web/%2e%2e/.env', '/codestory/..%2f.git/config', '/tutor/notes/x.md', '/tutor/server.js', '/codestory/', '/tutor/web/%00'])
    assert.notEqual((await raw(p)).status, 200, p);
  assert.equal((await raw('/')).status, listBanks().length === 1 ? 302 : 200);
  assert.equal((await raw('/', { host: 'evil.example' })).status, 403);
  const J = { 'content-type': 'application/json' };
  assert.equal((await raw('/api/tutor/start', { ...J, origin: 'https://evil.example' }, 'POST', '{}')).status, 403);
  assert.equal((await raw('/api/tutor/start', { 'content-type': 'text/plain' }, 'POST', '{}')).status, 415);
  assert.equal((await raw('/api/tutor/start', J, 'POST', '{"bank":"../../x"}')).status, 400);
  assert.equal((await raw('/api/tutor/toString', J, 'POST', '{}')).status, 404);
  assert.equal((await raw('/api/tutor/tool', J, 'POST', '{"id":"nope"}')).status, 404);
});

test('格式不對的請求回 400；頁面不能被其他網站放進 iframe', async t => {
  const r = await rig(t);
  for (const body of ['null', '[]', '1', '{']) assert.equal((await fetch(`${r.base}/api/tutor/answer`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status, 400, body);
  assert.equal((await fetch(`${r.base}//`)).status, 400);
  for (const p of ['/', `/${bank.page}`]) assert.equal((await fetch(r.base + p)).headers.get('content-security-policy'), "frame-ancestors 'self'", p);
});

test('連不到 Google：說是網路問題', async t => {
  const r = await rig(t, { cfg: { httpBase: 'http://127.0.0.1:1' } });
  const { id } = await r.api('start', { bank: BANK });
  await assert.rejects(r.api('connect', { id }), /連不到 Google，請檢查網路/);
});

test('逐字稿有總量上限：超過的丟掉並註明，請求照樣成功', async t => {
  const r = await rig(t), { id } = await r.api('start', { bank: BANK });
  await r.api('transcript', { id, lines: [{ t: 1, who: 'me', text: '第一句' }] });
  for (let i = 0; i < 25; i++) await r.api('transcript', { id, lines: [{ t: 1, who: 'me', text: 'x'.repeat(60000) }] });
  const { result } = await r.api('end', { id }), talk = fs.readFileSync(path.join(r.dir, result.transcript), 'utf8');
  assert.match(talk, /第一句/);
  assert.ok(talk.length < 1.1e6, `${talk.length}`);
  assert.equal(talk.split('逐字稿太長，之後的對話沒有記下').length, 2);
});

test('drained 還沒完成就 interrupted，不會發出 point', async t => {
  let release;
  const r = await rig(t, { manual: true });
  r.speaker.drained = () => new Promise(ok => { release = ok; });
  const live = r.until((t, d) => t === 'state' && d.state === 'live');
  await r.client.start({ bank: BANK, section: 1 }); await live;
  const c = r.mock.log.conns[0];
  c.call('point_at', { block: 1 });
  await new Promise(x => setTimeout(x, 40));
  assert.ok(release, '應已呼叫 drained');
  assert.ok(!r.ev.some(e => e.type === 'point'));
  c.send({ serverContent: { interrupted: true } });
  await new Promise(x => setTimeout(x, 20));
  release();
  await new Promise(x => setTimeout(x, 20));
  assert.ok(!r.ev.some(e => e.type === 'point'));
});

test('用喇叭時，家教講話期間只送靜音；戴耳機或按插話就收音', async t => {
  const r = await rig(t, { manual: true });
  const live = r.until((t, d) => t === 'state' && d.state === 'live'); await r.client.start({ bank: BANK, section: 1 }); await live; await new Promise(x => setTimeout(x, 30));
  const c = r.mock.log.conns[0], sent = async () => { r.mic.cb('EjRW', 'audio/pcm;rate=16000'); await new Promise(x => setTimeout(x, 20)); return c.received.at(-1).realtimeInput.audio.data; };
  assert.equal(await sent(), 'EjRW');
  r.speaker.busy = true; assert.equal(await sent(), 'AAAA');
  r.client.duplex = true; assert.equal(await sent(), 'EjRW'); r.client.duplex = false;
  c.speak('講到一半'); await new Promise(x => setTimeout(x, 20));
  const n = r.speaker.played; r.client.hush(); r.speaker.busy = false;
  c.speak('剩下的話'); await new Promise(x => setTimeout(x, 20));
  assert.equal(r.speaker.played, n); assert.equal(await sent(), 'EjRW');
  c.turn(); c.speak('下一輪'); await new Promise(x => setTimeout(x, 20)); assert.equal(r.speaker.played, n + 1);
  // 這一輪已經說完、只剩餘音時按插話，下一輪照常播
  c.turn(); await new Promise(x => setTimeout(x, 20)); r.client.hush();
  c.speak('再下一輪'); await new Promise(x => setTimeout(x, 20)); assert.equal(r.speaker.played, n + 2);
});

test('只標示沒開口就結束時，會請家教接著講', async t => {
  const r = await rig(t, { manual: true });
  const live = r.until((t, d) => t === 'state' && d.state === 'live'); await r.client.start({ bank: BANK, section: 1 }); await live; await new Promise(x => setTimeout(x, 30));
  const c = r.mock.log.conns[0], p = r.until(t => t === 'point'); c.call('point_at', { block: 1 }); await p; await waitFor(() => c.received.some(m => m.toolResponse));
  const nudges = () => c.received.filter(m => /請直接接著講解/.test(JSON.stringify(m.clientContent || ''))).length;
  assert.equal(c.received.find(m => m.toolResponse).toolResponse.functionResponses[0].scheduling, 'SILENT');
  c.turn(); await waitFor(() => nudges() > 0); assert.equal(nudges(), 1);
  c.call('point_at', { block: 1 }); c.speak('這一段講得夠長，'.repeat(8)); c.turn(); await new Promise(x => setTimeout(x, 40)); assert.equal(nudges(), 1);
});

test('家教沒有真的出題就結束一輪時，由程式補上探底題', async t => {
  const r = await rig(t, { manual: true });
  const q = r.until(isQ('probe', 1)); await r.client.start({ bank: BANK, section: 1 });
  await new Promise(x => setTimeout(x, 30));
  const c = r.mock.log.conns[0]; c.speak('我們來看一題。'); c.turn(); await q;
  c.turn(); await new Promise(x => setTimeout(x, 30));
  assert.equal(r.ev.filter(e => e.type === 'question').length, 1);
});

test('講解夠長之後，使用者回一句話，不會讓確認題又被擋下', async t => {
  const r = await rig(t, { manual: true });
  const live = r.until((t, d) => t === 'state' && d.state === 'live'); await r.client.start({ bank: BANK, section: 1 }); await live;
  await new Promise(x => setTimeout(x, 30));
  const c = r.mock.log.conns[0]; c.speak('這一段講得夠長，'.repeat(10)); await new Promise(x => setTimeout(x, 20));
  r.client.content({ inputTranscription: { text: '嗯，懂了' } });
  assert.ok(r.client.said >= 60);
});

test('逐字稿：一次沒送成會補送，打斷和道別都有記到', async t => {
  let fail = true;
  const r = await rig(t, { manual: true });
  const real = r.client.api; r.client.api = (n, b) => n === 'transcript' && fail ? (fail = false, Promise.reject(new Error('斷線'))) : real(n, b);
  const live = r.until((t, d) => t === 'state' && d.state === 'live'); await r.client.start({ bank: BANK, section: 1 }); await live;
  r.client.content({ outputTranscription: { text: '第一句<x' } }); r.client.content({ interrupted: true });
  r.client.content({ inputTranscription: { text: '等一' } }); r.client.content({ inputTranscription: { text: '下' } });
  await r.api('end', { id: r.client.id }); // 模型先存了筆記，之後才道別
  r.client.content({ outputTranscription: { text: '再見' } });
  const e = r.until(t => t === 'ended'); await r.client.stop(); const end = await e;
  const talk = fs.readFileSync(path.join(r.dir, end.transcript), 'utf8');
  assert.match(talk, /家教\*\*：第一句\\<x（說到這裡被打斷）[\s\S]*我\*\*：等一下[\s\S]*家教\*\*：再見/);
  assert.equal(end.unsaved, 0); assert.equal(fs.readdirSync(r.dir).length, 2);
});

test('音訊轉換來回一致', async () => {
  const a = await import('../web/audio.mjs');
  const f = Float32Array.from([0, 0.5, -0.5, 1, -1, 2]);
  const back = a.pcm16ToFloat(a.toBase64(a.floatToPcm16(f).buffer));
  [0, 0.5, -0.5, 1, -1, 1].forEach((v, i) => assert.ok(Math.abs(back[i] - v) < 1e-3));
  assert.equal(a.rateOf('audio/pcm;rate=48000'), 48000); assert.equal(a.rateOf(''), 24000);
});

test('暫停時點選作答，續接後把結果補送給家教一次', async t => {
  const r = await rig(t);
  const asked = r.until(isQ('probe', 1), 's1 探底');
  await r.client.start({ bank: BANK, section: 1 });
  const q = await asked;
  await waitFor(() => r.client.handle);
  assert.ok(r.client.handle, '示範服務沒有給續接代碼');
  r.client.pause();
  const said = [], say = r.client.say; r.client.say = function (x) { said.push(x); return say.call(this, x); };
  await r.client.pick(q.question_id, 'B');
  assert.deepEqual(said, []);
  await r.client.resume(); await waitFor(() => said.length);
  assert.match(said[0], /使用者點選作答/);
  assert.equal(said.filter(x => /使用者點選作答/.test(x)).length, 1); assert.equal(r.client.missed, null);
});

test('沒按結束就開另一回，前一堂先存成筆記；舊分頁不能再作答', async t => {
  const r = await rig(t), notes = () => fs.readdirSync(r.dir).filter(f => f.endsWith('.md'));
  const empty = await r.api('start', { bank: BANK });
  const { id } = await r.api('start', { bank: BANK });
  assert.equal(notes().length, 0, '沒有紀錄的課不留空筆記');
  const { result } = await r.api('tool', { id, name: 'show_question', args: { kind: 'probe' } });
  await r.api('answer', { id, question_id: result.question_id, choice: 'A' });
  const next = await r.api('start', { bank: '02-data-structures/04-xarray' });
  assert.deepEqual(notes(), [next.previous.file]);
  assert.match(fs.readFileSync(path.join(r.dir, next.previous.file), 'utf8'), /一開始的想法/);
  await assert.rejects(r.api('answer', { id, question_id: result.question_id, choice: 'B' }), /這堂課已經結束/);
  // 換課時還沒有紀錄的舊分頁可以繼續上，關閉服務時也要存
  const { result: q } = await r.api('tool', { id: empty.id, name: 'show_question', args: { kind: 'probe' } });
  await r.api('answer', { id: empty.id, question_id: q.question_id, choice: 'A' });
  r.server.saveActive();
  assert.equal(notes().length, 2);
});

// ---- 家教把工具呼叫說成文字（2026-12-27 真實上課的逐字稿） ----
const LEAK_PROBE = '<tools><tool_call>show_question{kind:probe}</tool_call></tools>', LEAK_CONFIRM = '<tools> <tool_call> show_question{kind:confirm} </tool_call> </tools>';
const TEACH = '剛進來的時候，CPU 會把原因記在暫存器，用來分辨是系統呼叫還是缺頁。確認是系統呼叫後，再拿號碼當索引去查表，找到對應的函式來執行。你可以想一下會有什麼安全問題呢？';
async function talk(t, client = {}) {
  const r = await rig(t, { manual: true, client }), live = r.until((t, d) => t === 'state' && d.state === 'live');
  await r.client.start({ bank: BANK, section: 1 }); await live;
  const c = r.mock.log.conns[0]; await waitFor(() => c.received.some(m => m.clientContent));
  const told = re => c.received.filter(m => m.clientContent && re.test(JSON.stringify(m.clientContent))).length;
  // 每 3 個字送一次：真的轉文字也是一小段一小段來，標籤會被切開
  const tutor = s => { for (const x of s.match(/[\s\S]{1,3}/g)) c.speak(x); c.turn(); };
  const me = text => c.send({ serverContent: { inputTranscription: { text } } });
  const ask = async (kind, act) => { const q = r.until(isQ(kind, 1), kind); act(); return q; };
  const asked = () => r.ev.filter(e => e.type === 'question').length, quiet = () => new Promise(x => setTimeout(x, 80));
  const heard = () => r.ev.filter(e => e.type === 'tutor').map(e => e.data).join('');
  return { ...r, c, told, tutor, me, ask, asked, quiet, heard };
}

test('工具呼叫變成文字：照真實逐字稿走，兩題都會出，標籤不顯示也不進逐字稿', async t => {
  const r = await talk(t);
  await r.ask('probe', () => r.tutor(`我們這一節要來看看單一入口。 ${LEAK_PROBE}`));
  r.tutor('題目問的是，kernel 怎麼知道這次是哪一種呢？選項 A 是看參數，B 是 CPU 會記下原因，C 是走不同入口，或是 D 不確定。你可以選一個。');
  // 使用者用自己的話回答，家教沒有送出作答就往下講：探底題還掛在畫面上
  r.me('是某一個 syscall 然後帶的參數。'); r.tutor(TEACH); r.me('好，確認什麼觀念？');
  const q = await r.ask('confirm', () => r.tutor(`我們來確認整個流程。 ${LEAK_CONFIRM}`));
  await waitFor(() => r.told(/題目已經顯示在畫面上/) === 2); assert.equal(r.told(/題目已經顯示在畫面上/), 2, '要告訴家教題目真的出來了');
  await r.client.pick(q.question_id, pickFor(q, true)); assert.equal(r.client.lesson.records[0].status, 'passed');
  assert.doesNotMatch(r.heard(), /tool|show_question|[<>]/); assert.match(r.heard(), /單一入口。[\s\S]*整個流程。/);
  const e = r.until(t => t === 'ended'); await r.client.stop(); const file = fs.readFileSync(path.join(r.dir, (await e).transcript), 'utf8');
  assert.doesNotMatch(file, /tool_call|show_question/); assert.match(file, /我們來確認整個流程。/);
});

for (const [name, leak] of [['沒有空白', LEAK_CONFIRM.replace(/\s/g, '')], ['有空白', LEAK_CONFIRM], ['換行、引號', '<tools>\n<tool_call>\nshow_question { "kind": "confirm" }\n</tool_call>\n</tools>'], ['沒有結尾標籤', '<tool_call> show_question{kind:confirm}']]) {
  test(`工具呼叫變成文字：探底題答完後，確認題照樣出（${name}）`, async t => {
    const r = await talk(t), p = await r.ask('probe', () => r.tutor('來看一題。'));
    await r.client.pick(p.question_id, 'B');
    r.tutor(TEACH); await r.ask('confirm', () => r.tutor(`抱歉，我先補上確認題目。${leak}`));
    await r.quiet(); assert.equal(r.asked(), 2); assert.doesNotMatch(r.heard(), /tool|show_question/);
  });
}

test('家教只說「請看畫面上的題目」卻沒有出題，也會補上；一般講解不會', async t => {
  const r = await talk(t), p = await r.ask('probe', () => r.tutor('來看一題。'));
  await r.client.pick(p.question_id, 'B');
  r.tutor(TEACH); r.tutor('剛才畫面上的題目提到入口，如果 a < b，這裡會怎麼做？'); await r.quiet(); assert.equal(r.asked(), 1);
  assert.match(r.heard(), /如果 a < b，這裡/, '不是標籤的 < 要留著');
  await r.ask('confirm', () => r.tutor('我會透過一個選擇題讓你回想整個流程。請看畫面上的題目，選擇正確的觀念。'));
});

test('探底題還沒回答、也還沒講解時，不會被確認題換掉', async t => {
  const r = await talk(t); await r.ask('probe', () => r.tutor('來看一題。'));
  r.tutor(`${TEACH}${TEACH}`); r.tutor(LEAK_CONFIRM); r.c.call('show_question', { kind: 'confirm' }); await r.quiet();
  assert.equal(r.client.lesson.pending.kind, 'probe');
  // 使用者說過話、家教也講解過，真的工具呼叫就能換到確認題
  r.me('是帶參數嗎'); r.tutor(TEACH); await r.ask('confirm', () => r.c.call('show_question', { kind: 'confirm' }));
});

test('工具呼叫變成文字：還沒講解就出題，或是其他工具，會告訴家教沒有成功', async t => {
  const r = await talk(t), p = await r.ask('probe', () => r.tutor('來看一題。'));
  await r.client.pick(p.question_id, 'B');
  r.tutor(LEAK_CONFIRM); await waitFor(() => r.told(/題目沒有出現/)); assert.equal(r.told(/題目沒有出現/), 1); assert.equal(r.asked(), 1);
  const next = '<tool_call>next_section{}</tool_call>';
  r.tutor(next); r.tutor(next); await waitFor(() => r.told(/沒有執行/)); await r.quiet(); assert.equal(r.told(/沒有執行/), 1, '只提醒一次，不會來回一直送');
});

// ---- 講解時的標示（2026-12-27 使用者回報講解時沒有標示） ----
const evidence = async (n, q) => { const { evidencePoints, pointTarget } = await import('../web/core/page.mjs'), sec = page.sections[n - 1]; return evidencePoints(sec, q.evidence).map(p => pointTarget(sec, p.block, p.from, p.to, { step: p.step })); };
const isPoint = t => t === 'point';

test('作答後由程式標出要講的地方，並告訴家教標在哪裡；用點的和用說的都一樣', async t => {
  for (const voice of [false, true]) {
    const r = await talk(t), want = await evidence(1, bank.sections[0].confirm[0]); assert.ok(want.length);
    const q = await r.ask('probe', () => r.tutor('來看一題。')), p = r.until(isPoint, '標示');
    if (voice) r.c.call('submit_answer', { question_id: q.question_id, choice: 'B' }); else await r.client.pick(q.question_id, 'B');
    assert.deepEqual(await p, want);
    await waitFor(() => /pointed/.test(JSON.stringify(r.c.received.at(-1)))); assert.match(JSON.stringify(r.c.received.at(-1)), /pointed/);
  }
});

test('確認題答錯，標出重講要看的地方；答對就不再標', async t => {
  const r = await talk(t), q = await r.ask('probe', () => r.tutor('來看一題。')); await r.client.pick(q.question_id, 'B');
  r.tutor(TEACH); let c = await r.ask('confirm', () => r.c.call('show_question', { kind: 'confirm' }));
  let p = r.until(isPoint, '重講的標示'); await r.client.pick(c.question_id, pickFor(c, false));
  assert.deepEqual(await p, await evidence(1, bank.sections[0].confirm.find(x => x.id === c.question_id)));
  r.tutor(TEACH); c = await r.ask('confirm', () => r.c.call('show_question', { kind: 'confirm' }));
  const n = r.ev.filter(e => isPoint(e.type)).length; await r.client.pick(c.question_id, pickFor(c, true)); await r.quiet();
  assert.equal(r.ev.filter(e => isPoint(e.type)).length, n);
});

test('口頭回應探底題、家教沒送出作答就開始講解，也會標一次；家教自己標過就不搶', async t => {
  for (const own of [false, true]) {
    const r = await talk(t); await r.ask('probe', () => r.tutor('來看一題。'));
    r.tutor('題目問的是哪一種呢？'); r.me('是帶參數嗎');
    if (own) { const p = r.until(isPoint); r.c.call('point_at', { block: 1 }); await p; }
    r.tutor(TEACH); r.tutor(TEACH); await r.quiet();
    const got = r.ev.filter(e => isPoint(e.type)).map(e => e.data);
    assert.equal(got.length, 1); assert.equal(Array.isArray(got[0]), !own); assert.equal(r.client.lesson.pending.kind, 'probe', '標示不影響題目');
  }
});

test('標示變成文字：這一輪還沒說完就標，只標一次；同一輪的出題也不會漏', async t => {
  const r = await talk(t), q = await r.ask('probe', () => r.tutor('來看一題。')); await r.client.pick(q.question_id, 'B'); await r.quiet();
  const code = page.sections[0].blocks.findIndex(b => b.type === 'code') + 1, line = page.sections[0].blocks[code - 1].lines.find(l => !l.gap).n;
  const p = r.until(isPoint, '標示');
  for (const x of `看這一行。<tools> <tool_call> point_at{block: ${code}, "from":${line}} </tool_call> </tools>`.match(/[\s\S]{1,3}/g)) r.c.speak(x);
  assert.deepEqual((await p)[0].lines, [line, line]); const n = r.ev.filter(e => isPoint(e.type)).length;
  await r.ask('confirm', () => r.tutor(`${TEACH}<tool_call>show_question{kind:confirm}</tool_call>`)); await r.quiet();
  assert.equal(r.ev.filter(e => isPoint(e.type)).length, n); assert.equal(r.told(/沒有執行/), 0); assert.doesNotMatch(r.heard(), /point_at/);
});

// ---- 換節由使用者決定（2026-12-27 真實上課：講到一半就換節，也沒機會發問） ----
/** 走到第 1 節兩題確認題都答錯，家教剛要講答案 */
async function failedTwice(t, client = { lateMs: 30 }) {
  const r = await talk(t, client), q = await r.ask('probe', () => r.tutor('來看一題。')); await r.client.pick(q.question_id, 'B');
  for (let i = 0; i < 2; i++) { r.tutor(TEACH); const c = await r.ask('confirm', () => r.c.call('show_question', { kind: 'confirm' })); r.c.turn(); await r.client.pick(c.question_id, pickFor(c, false)); }
  assert.equal(r.client.lesson.records[0].status, 'review'); assert.equal(r.client.done, true);
  const conns = () => r.mock.log.conns.length, refused = () => r.c.received.filter(m => m.toolResponse && /還沒有表示同意/.test(JSON.stringify(m))).length;
  const n2 = () => r.until((t, d) => t === 'lesson' && d.section.n === 2, '第 2 節');
  return { ...r, conns, refused, n2 };
}
const stays = (r, why) => { assert.equal(r.conns(), 1, why); assert.equal(r.client.lesson.section.n, 1, why); assert.equal(r.client.state, 'live', why); };

test('答錯兩次、講到一半家教自己呼叫 next_section：擋下，講解不中斷，講完仍停在第 1 節', async t => {
  const r = await failedTwice(t);
  r.c.speak('其實它會通過檢查，呼叫到最早'); r.c.call('next_section'); await waitFor(() => r.refused()); assert.equal(r.refused(), 1);
  r.c.speak(`填好的那個函式。${TEACH}`); r.c.turn(); await r.quiet(); stays(r, '講完也不換');
  assert.match(r.heard(), /呼叫到最早填好的那個函式。/);
  // 使用者繼續發問，家教答完又想換，還是不換
  r.me('為什麼要先全部填好？'); r.tutor(TEACH); r.c.call('next_section'); await waitFor(() => r.refused() === 2); assert.equal(r.refused(), 2); r.c.turn(); await r.quiet(); stays(r, '發問不是同意');
  const n = r.n2(); await r.client.nextSection(); await n; await waitFor(() => r.conns() === 2); assert.equal(r.conns(), 2, '按按鈕才換');
});

test('這一節結束後等超過 8 秒，沒有人說話也不會換節', async t => {
  const r = await failedTwice(t); r.tutor(TEACH); r.c.call('next_section'); await waitFor(() => r.refused());
  await new Promise(x => setTimeout(x, 9000)); stays(r, '9 秒後');
});

test('口頭同意才換節：說「進下一節」就換，家教沒呼叫工具也換；說「沒有」要家教也呼叫', async t => {
  const a = await failedTwice(t); a.tutor(TEACH); a.me('好，進'); a.me('下一節'); let n = a.n2(); a.tutor('好，我們往下。'); await n; await waitFor(() => a.conns() === 2); assert.equal(a.conns(), 2);
  const b = await failedTwice(t); b.tutor(TEACH); b.me('沒有了'); b.tutor('好的。'); await b.quiet(); stays(b, '只說沒有'); n = b.n2(); b.c.call('next_section'); await n;
  // 轉成文字比工具呼叫晚到
  const c = await failedTwice(t, { lateMs: 200 }); c.tutor(TEACH); n = c.n2(); c.c.call('next_section'); c.me('沒問題'); await n; assert.equal(c.refused(), 0);
  // 正要換的時候改口
  const d = await failedTwice(t); d.tutor(TEACH); d.me('進下一節'); let free; d.speaker.drained = () => new Promise(x => { free = x; }); d.c.call('next_section'); await waitFor(() => free);
  d.me('等一下，我還有問題'); await d.quiet(); d.speaker.drained = async () => {}; free(); await d.quiet(); stays(d, '改口');
});

// ---- 2026-12-27 04:53 真實上課：第一題確認題答錯後，家教自己說可以進下一節；使用者說了，卻又被問一次並塞進備題 ----
/** 走到第 1 節第一題確認題答錯、第二題還沒出 */
async function failedOnce(t, client = { lateMs: 60 }) {
  const r = await talk(t, client), q = await r.ask('probe', () => r.tutor('來看一題。')); await r.client.pick(q.question_id, 'B');
  r.tutor(TEACH); const c = await r.ask('confirm', () => r.c.call('show_question', { kind: 'confirm' })); r.c.turn(); await r.client.pick(c.question_id, pickFor(c, false));
  r.tutor('這一節的邏輯就通了。還有沒有想問的問題？沒問題的話可以按「進入下一節」，或是跟我說要進下一節。'); await r.quiet();
  assert.equal(r.client.done, false, '程式認為這一節還沒確認完');
  return { ...r, n2: () => r.until((t, d) => t === 'lesson' && d.section.n === 2, '第 2 節'), conns: () => r.mock.log.conns.length };
}
test('明說「要進下一節」就由程式直接換：不再問一次，也不塞備題', async t => {
  for (const said of ['要進下一節。', '進下一節', '下一節']) {
    const r = await failedOnce(t), n = r.n2(), asked = r.asked(); r.me(said);
    r.c.speak('沒問題，我們準備進入下一節。還有沒有想問的問題？'); r.c.call('show_question', { kind: 'confirm' }); r.c.speak('來看看這題。');
    await n; await waitFor(() => r.conns() === 2); await r.quiet();
    assert.equal(r.client.lesson.section.n, 2, said); assert.equal(r.asked(), asked, '沒有備題'); assert.doesNotMatch(r.heard(), /準備進入下一節|來看看這題/); assert.equal(r.client.lesson.records[0].status, 'skipped');
  }
});
test('打字說「下一節」也直接換；家教完全沒回話也換', async t => {
  const r = await failedOnce(t), n = r.n2(), told = r.c.received.length; r.client.type('下一節'); await n; assert.equal(r.c.received.length, told, '不用再送給家教');
});
test('說要換節後馬上改口：不換，扣住的回應照樣說完、題目照樣出', async t => {
  const r = await failedOnce(t, { lateMs: 300 }), q = r.until(isQ('confirm', 1), '第二題');
  r.me('進下一節'); r.c.speak(`好的，那先看你的問題。${TEACH}`); r.c.call('show_question', { kind: 'confirm' }); r.me('，等一下，我還有問題'); await q; await r.quiet();
  assert.equal(r.client.lesson.section.n, 1); assert.equal(r.conns(), 1); assert.match(r.heard(), /先看你的問題/);
});
test('這一節還沒確認完時，只有整句就是要換節才算', async () => {
  const { command } = await import('../web/live-client.mjs');
  for (const x of ['要進下一節。', '進下一節', '下一節', '好，我們進下一節吧', '可以進下一節了嗎？', '跳過這一節', '沒問題，進入下一節，謝謝', 'next section please']) assert.equal(command(x), true, x);
  for (const x of ['', '好', '沒有', '下一節會講什麼？', '這個到下一節才會講嗎', '這題跳過', '跳過', '先不要進下一節', '是不是講到下一節了', '我看下一節的標題寫到 VHE 所以想問一下']) assert.equal(command(x), false, x);
});
test('「跳過這一節」按鈕：講解到一半也能換，連按不會跳兩節，最後一節沒有作用', async t => {
  const r = await talk(t), q = await r.ask('probe', () => r.tutor('來看一題。')); await r.client.pick(q.question_id, 'B'); r.c.speak('講到一半');
  await Promise.all([r.client.nextSection({ skip: true }), r.client.nextSection({ skip: true })]); assert.equal(r.client.lesson.section.n, 2); assert.equal(r.client.lesson.records[0].status, 'skipped');
  for (let n = 3; n <= N; n++) { await waitFor(() => r.client.state === 'live'); await r.client.nextSection({ skip: true }); assert.equal(r.client.lesson.section.n, n); }
  await waitFor(() => r.client.state === 'live'); const conns = r.mock.log.conns.length; await r.client.nextSection({ skip: true }); assert.equal(r.client.lesson.section.n, N); assert.equal(r.mock.log.conns.length, conns);
});
test('問「我自己按結束，是嗎」：不替他結束，請他按按鈕；要家教結束時照常，道別不會被切斷', async t => {
  const r = await failedTwice(t, { lateMs: 30, byeMs: 60 }); r.me('那我自己按結束，是嗎？'); r.c.call('end_session', { summary: '' });
  await waitFor(() => /請按面板的「結束並存筆記」/.test(JSON.stringify(r.c.received.at(-1)))); assert.match(JSON.stringify(r.c.received.at(-1)), /請按面板的「結束並存筆記」/); assert.equal(r.client.lesson.ended, null);
  r.tutor('對，請按面板的「結束並存筆記」。'); r.me('幫我結束'); r.c.call('end_session', { summary: '' }); await waitFor(() => r.client.finishing);
  r.c.speak('今天先到這裡，'); await new Promise(x => setTimeout(x, 100)); assert.equal(r.client.state, 'live', '話還沒說完');
  const e = r.until(t => t === 'ended'); r.c.speak('下次見。'); r.c.turn(); await e; assert.match(r.heard(), /先到這裡，下次見。/);
});
test('指令帶著前面各節的重點和術語；第一節沒有，篇幅有上限', async () => {
  const { systemText } = await import('../web/core/prompt.mjs'), { recap } = await import('../web/core/page.mjs'), { Lesson } = await import('../web/core/engine.mjs');
  const b = loadBank('01-overview/01-where-it-runs'), p = loadPage(b.page), text = n => systemText({ lesson: new Lesson({ id: 'x', bank: b, start: n }), page: p });
  const five = text(5); // 05:03 真實上課：從第 3 節開始上，在第 5 節問 VHE 是什麼、怎麼從 EL2 降到 EL1
  assert.match(five, /VHE（Virtualization Host Extensions）讓 EL2 能直接當/); assert.match(five, /用 eret 降到 EL1/); assert.match(five, /第 4 節「/); assert.doesNotMatch(five.split('教材開始')[0], /- 第 5 節「/);
  assert.doesNotMatch(text(1), /前面教過的重點（/); assert.match(five, /請按面板的「結束並存筆記」/);
  for (const id of listBanks()) { const x = loadBank(id), s = loadPage(x.page).sections, r = recap(s.slice(0, -1), x.vocab); assert.ok(r.length <= 1500, `${id}：${r.length}`); assert.equal(r.split('\n').filter(l => l.startsWith('- 第')).length, s.length - 1, id); assert.doesNotMatch(r, /undefined|<\/?(b|i|code|span|sup|br|p)\b/, id); }
});

test('按鈕連按兩次只換一節；沒確認完不能用按鈕跳過', async t => {
  const r = await failedTwice(t); await Promise.all([r.client.nextSection(), r.client.nextSection()]); await r.quiet(); assert.equal(r.client.lesson.section.n, 2);
  await r.client.nextSection(); assert.equal(r.client.lesson.section.n, 2);
});

test('要跳過沒確認完的一節，使用者要明說', async t => {
  const r = await talk(t, { lateMs: 30 }); await r.ask('probe', () => r.tutor('來看一題。'));
  r.me('好'); r.c.call('next_section', { skip: true }); await waitFor(() => /跳過這一節/.test(JSON.stringify(r.c.received.at(-1)))); assert.equal(r.client.lesson.section.n, 1);
  r.c.turn(); r.me('跳過這一節'); const n = r.until((t, d) => t === 'lesson' && d.section.n === 2); r.c.call('next_section', { skip: true }); await n;
});

test('最後一節：使用者還沒說話，家教不能自己結束；說了沒有問題才收尾', async t => {
  const r = await rig(t, { manual: true, client: { lateMs: 30 } }), live = r.until((t, d) => t === 'state' && d.state === 'live');
  await r.client.start({ bank: BANK, section: N }); await live; const c = r.mock.log.conns[0]; await waitFor(() => c.received.some(m => m.clientContent));
  let q = r.until(isQ('probe', N)); c.speak('來看一題。'); c.turn(); q = await q; await r.client.pick(q.question_id, 'B');
  c.speak(TEACH); let k = r.until(isQ('confirm', N)); c.call('show_question', { kind: 'confirm' }); k = await k; await r.client.pick(k.question_id, pickFor(k, true));
  assert.equal(r.client.last, true); c.call('end_session', { summary: '' }); await waitFor(() => /還沒有表示同意/.test(JSON.stringify(c.received.at(-1)))); assert.equal(r.client.lesson.ended, null);
  c.send({ serverContent: { inputTranscription: { text: '沒有問題了' } } }); const e = r.until(t => t === 'ended'); c.call('end_session', { summary: '' }); c.turn(); await e;
});

test('分得出使用者是不是同意換節', async () => {
  const { consent } = await import('../web/live-client.mjs');
  for (const x of ['進下一節', '好，我們進入下一節吧。', '可以進下一節了嗎？', '下一節', '那就繼續下一節', '没问题，进下一节', '跳過這一節', "let's move on", 'Next section please']) assert.equal(consent(x), 'go', x);
  for (const x of ['沒有', '沒問題', '沒有了，謝謝', '沒有什麼問題', '好', '好，繼續', '可以', 'OK', 'no']) assert.equal(consent(x), 'ok', x);
  for (const x of ['', '好，那為什麼要這樣？', '先不要進下一節', '等一下再進下一節', '下一節會講什麼？', '我還有問題', '沒有檢查的話會怎樣', '所以是跳到下一個節點嗎', 'kernel 會跳過檢查', '看下一節點的指標', '應該是擋住吧', 'what is the next section about']) assert.equal(consent(x), '', x);
});

test('還沒確認就呼叫 next_section，照樣擋下', async t => {
  const r = await talk(t), q = await r.ask('probe', () => r.tutor('來看一題。')); await r.client.pick(q.question_id, 'B');
  r.c.call('next_section'); await waitFor(() => /還沒確認/.test(JSON.stringify(r.c.received.at(-1)))); assert.match(JSON.stringify(r.c.received.at(-1)), /還沒確認/);
  r.tutor(TEACH); await r.quiet(); assert.equal(r.mock.log.conns.length, 1);
});

test('句子講到一半就呼叫出題：這一句講完題目才出現；一直沒講完也會出', async t => {
  const r = await talk(t); r.c.speak('我們這個單元要解決系統呼叫是怎麼從使用者程式，'); r.c.call('show_question', { kind: 'probe' });
  await waitFor(() => r.c.received.some(m => m.toolResponse)); await r.quiet(); assert.equal(r.asked(), 0);
  const q = r.until(isQ('probe', 1)); r.c.speak('一路進到 kernel 裡面的。'); await q;
  const seq = r.ev.map(e => e.type); assert.ok(seq.lastIndexOf('tutor') < seq.indexOf('question'));
  const s = await talk(t, { sentenceMs: 60 }), p = s.until(isQ('probe', 1)); s.c.speak('講到一半，'); s.c.call('show_question', { kind: 'probe' }); await p;
});
