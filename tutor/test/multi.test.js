// 多回題庫：選回、切換、下一回、筆記檔名
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const { spawn } = require('child_process');
const path = require('path');
const { REPO, loadPage, sectionText } = require('../lib/page');
const { checkBank, listLessons, loadBank, resolveLesson, nextLesson, lessonName } = require('../lib/bank');
const { makeBank, makeRepo, rig } = require('./fixture');

const A = '02-data-structures/04-xarray', B = '02-data-structures/05-maple-tree', C = '03-boot/01-primary-entry';
const TEN = '06-scheduler/10-made-up';
const pageOf = id => loadPage(`codestory/${id}.html`);
const name = id => { const [, ch, no] = id.match(/^(\d+)-.*\/(\d+)-/).map(Number); return `第 ${ch} 章第 ${no} 回「${pageOf(id).title}」（${ch}-${no}）`; };
const ok = r => { assert.equal(r.code, 0, r.stderr); return r.stdout; };
const fails = r => { assert.equal(r.code, 1, r.stdout); return r.stderr; };
const idIn = out => out.match(/課堂 ID：([0-9a-f-]+)/)[1];
const current = async r => { const [s] = await r.replay(); return s && { id: s.lesson.id, bank: s.bank, section: s.lesson.section.n, ended: !!s.lesson.ended }; };
const until = async f => { for (let i = 0; i < 100; i++) { const v = await f(); if (v) return v; await new Promise(x => setTimeout(x, 20)); } throw new Error('等不到'); };

test('自動產生的題庫通過檢查', () => {
  for (const id of [A, B, C]) assert.deepEqual(checkBank({ id, ...makeBank(id) }, pageOf(id)), []);
});

test('listLessons 依章、回的數字排序；nextLesson 可以跨章，最後是 null', t => {
  const { repo, writeBank } = makeRepo(t, [C, '06-scheduler/02-virtual-time', B, A]);
  writeBank(TEN, { ...makeBank(A), title: '第十回' }); // 現在沒有哪一章到 10 回，只放題庫來測數字排序
  const all = listLessons(repo);
  assert.deepEqual(all.map(l => [l.ch, l.no]), [[2, 4], [2, 5], [3, 1], [6, 2], [6, 10]]);
  assert.deepEqual(all[0], { id: A, ch: 2, no: 4, title: pageOf(A).title, chapter: 'Ch2 kernel 的資料結構', page: `codestory/${A}.html` });
  assert.equal(lessonName(all[0]), name(A));
  assert.equal(nextLesson(A, repo).id, B);
  assert.equal(nextLesson(B, repo).id, C);
  assert.equal(nextLesson(TEN, repo), null);
});

test('listLessons 只掃一次題庫資料夾；loadBank 仍擋掉題庫以外的路徑', t => {
  const { repo } = makeRepo(t, [A, B, C]), real = fs.readdirSync;
  let scans = 0;
  fs.readdirSync = (...a) => { scans++; return real(...a); };
  try { assert.equal(listLessons(repo).length, 3); } finally { fs.readdirSync = real; }
  assert.equal(scans, 3); // bank/ 和兩章的資料夾
  fs.writeFileSync(path.join(repo, 'tutor', 'x.json'), '{}');
  fs.writeFileSync(path.join(repo, 'x.json'), '{}');
  for (const id of ['../x', '../../x', `${A.split('/')[0]}/../../x`, `${A}x`, '', undefined]) assert.throws(() => loadBank(id, repo), /沒有這份題庫/, String(id));
});

test('收到停止訊號時，正在上的課先存成筆記', async t => {
  const { repo } = makeRepo(t, [A]), dir = path.join(repo, 'n');
  const port = await new Promise(r => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const child = spawn(process.execPath, [path.join(repo, 'tutor', 'server.js')], { env: { ...process.env, TUTOR_PORT: String(port), NOTES_DIR: dir }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => child.kill('SIGKILL'));
  const exit = new Promise(r => child.on('exit', r));
  await new Promise((r, j) => { child.stdout.once('data', r); child.once('exit', () => j(new Error('服務沒有啟動'))); });
  const post = async (n, body) => (await fetch(`http://127.0.0.1:${port}/api/tutor/${n}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const { id } = await post('start', { bank: A, remote: true });
  const { result } = await post('tool', { id, name: 'show_question', args: { kind: 'probe' } });
  await post('answer', { id, question_id: result.question_id, choice: 'A' });
  child.kill('SIGTERM');
  assert.equal(await exit, 0);
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.md'));
  assert.equal(files.length, 1);
  assert.match(fs.readFileSync(path.join(dir, files[0]), 'utf8'), /一開始的想法/);
});

test('resolveLesson：每種寫法、只有章、不存在、沒題庫', t => {
  const { repo } = makeRepo(t, [A, C]);
  for (const s of ['2-4', '02-04', '2/4', '2.4', 'ch2-4', 'Ch2-4', '第2章第4回', '第 2 章第 4 回', '02-data-structures/4', '02-data-structures/04', A, '２－４'])
    assert.deepEqual(resolveLesson(s, repo), { id: A }, s);
  for (const s of ['2', '02', 'ch2', '第2章', '02-data-structures']) assert.deepEqual(resolveLesson(s, repo), { chapter: 2 }, s);
  const cases = { '3-2': '第 3 章第 2 回還沒有題庫', '03-boot/02-mmu-on': '第 3 章第 2 回還沒有題庫', '3-9': '沒有第 3 章第 9 回', '99-1': '沒有第 99 章', 'ch99': '沒有第 99 章', '2-0': '沒有第 2 章第 0 回' };
  for (const [s, error] of Object.entries(cases)) assert.deepEqual(resolveLesson(s, repo), { error }, s);
  // 名稱和數字矛盾時不猜
  for (const s of ['02-boot/4', '02-data-structures/04-maple-tree', '02-boot', 'abc', '', '-1', '2-4-5', '5 5', undefined]) assert.ok(resolveLesson(s, repo).error, String(s));
});

test('list 不需要服務在跑，也可以只列一章', async t => {
  const r = await rig(t, [A, B, C]);
  const { execFileSync } = require('child_process');
  const offline = (...a) => execFileSync(process.execPath, [path.join(r.repo, 'tutor', 'claude.js'), 'list', ...a], { env: { ...process.env, TUTOR_PORT: '1' }, encoding: 'utf8' });
  assert.equal(offline(), `Ch2 kernel 的資料結構\n  2-4  ${pageOf(A).title}\n  2-5  ${pageOf(B).title}\nCh3 開機\n  3-1  ${pageOf(C).title}\n`);
  assert.equal(offline('3'), `Ch3 開機\n  3-1  ${pageOf(C).title}\n`);
  assert.match(offline('7'), /第 7 章還沒有題庫/);
  assert.match(fails(await r.cli('list', '99')), /沒有第 99 章/);
});

test('沒有指定回、只給章、給錯回都不開課', async t => {
  const r = await rig(t, [A, C]);
  for (const args of [['start'], ['start', '--new']]) {
    const out = ok(await r.cli(...args));
    assert.equal(out.split('\n')[0], '還沒有開課：請指定要上哪一回，例如 start 2-1');
    assert.match(out, / {2}2-4 {2}/); assert.match(out, / {2}3-1 {2}/);
  }
  for (const args of [['2'], ['ch2'], ['2', '3'], ['2', '--new']]) {
    const err = fails(await r.cli('start', ...args));
    assert.match(err, /請寫成 章-回，例如 start 2-4/); assert.match(err, / {2}2-4 {2}/); assert.doesNotMatch(err, /3-1/);
  }
  for (const [s, re] of [['3-2', /第 3 章第 2 回還沒有題庫/], ['3-9', /沒有第 3 章第 9 回/]]) {
    const err = fails(await r.cli('start', s));
    assert.match(err, re); assert.match(err, /node tutor\/claude\.js list/);
  }
  assert.deepEqual(await r.replay(), [{ type: 'idle' }]);
});

test('切到另一回：先存舊筆記並印出，舊的 wait 自己結束，之後都用新的回', async t => {
  const r = await rig(t, [A, B, C]);
  const first = ok(await r.cli('start', '2-4'));
  assert.ok(first.includes(`開始：${name(A)}`)); assert.doesNotMatch(first, /上一堂課/);
  assert.ok(first.includes(`頁面：http://localhost:${r.port}/codestory/${A}.html?tutor=claude`));
  ok(await r.cli('ask', 'probe'));
  let waited = false;
  const waiting = r.called('wait');
  const wait = r.cli('wait').then(x => { waited = true; return x; });
  await waiting; await new Promise(x => setTimeout(x, 50));
  assert.equal(waited, false);

  const out = ok(await r.cli('start', '3-1'));
  const file = out.match(/還沒下課，已先存成筆記：(.+\.md)/)[1];
  assert.ok(out.includes(`上一堂課（${name(A)}）還沒下課`)); assert.ok(out.includes(`開始：${name(C)}`));
  assert.deepEqual(r.notes(), [file]);
  assert.match(file, /^\d{4}-\d\d-\d\d \d{4} Ch2-4 /);
  assert.ok(fs.readFileSync(path.join(r.notesDir, file), 'utf8').includes(`title: ${JSON.stringify(`Ch2-4 ${pageOf(A).title}（蘇格拉底對話）`)}`));
  const w = JSON.parse(ok(await wait));
  assert.equal(w.cancelled, true); assert.equal(w.next_step, undefined);

  const secs = pageOf(C).sections;
  assert.ok(out.includes(sectionText(secs[0])));
  assert.ok(ok(await r.cli('next', '--skip')).includes(sectionText(secs[1])));
  assert.ok(ok(await r.cli('goto', '1')).includes(sectionText(secs[0])));
  assert.ok(ok(await r.cli('status')).includes(`這堂課：${name(C)}`));
  const [start, point] = await r.replay();
  assert.equal(start.bank, C); assert.equal(point.name, 'point_at');
  assert.equal(start.title, pageOf(C).title);
  assert.ok(!('previous' in start.result) && !('previous' in start.lesson));
});

test('相同的回會接續；--new 才重開；沒給回時接續目前這一回', async t => {
  const r = await rig(t, [A, C]);
  const id = idIn(ok(await r.cli('start', '3-1')));
  for (const args of [['start', '3-1'], ['start']]) {
    const out = ok(await r.cli(...args));
    assert.match(out, /接續 \d\d:\d\d 開始的課堂/); assert.ok(out.includes(id)); assert.ok(out.includes(name(C)));
  }
  assert.ok(ok(await r.cli('start', '3-1', '2')).includes(sectionText(pageOf(C).sections[1])));
  assert.deepEqual(await current(r), { id, bank: C, section: 2, ended: false });
  const out = ok(await r.cli('start', '--new'));
  assert.notEqual(idIn(out), id);
  assert.deepEqual(await current(r), { id: idIn(out), bank: C, section: 1, ended: false });
  assert.deepEqual(r.notes(), []); // 同一回、沒有活動：不存
  ok(await r.cli('defer', '話題', '理由'));
  assert.match(ok(await r.cli('start', '3-1', '--new')), /已先存成筆記/); // 記過話題也算活動
  assert.equal(r.notes().length, 1);
  assert.match(fs.readFileSync(path.join(r.notesDir, r.notes()[0]), 'utf8'), /話題：理由/);
});

test('開不成新課時，目前的課堂和題目都不動', async t => {
  const r = await rig(t, [A, B, C]);
  ok(await r.cli('start', '2-4', '2')); ok(await r.cli('ask', 'probe'));
  const before = await r.replay();
  r.writeBank(B, { ...makeBank(B), title: '對不上的標題' });
  for (const args of [['3-9'], ['3-2'], ['2'], ['3-1', '99'], ['3-1', '0'], ['3-1', 'x'], ['2-5'], ['3-1', '1', '2']]) fails(await r.cli('start', ...args));
  assert.deepEqual(await r.replay(), before);
  assert.deepEqual(r.notes(), []);
});

test('讀不到課堂狀態時報錯，不會當成沒有課堂而重開', async t => {
  const { repo } = makeRepo(t, [A]);
  const seen = [];
  const mute = require('http').createServer((req, res) => {
    seen.push(req.url);
    if (req.url.endsWith('/status')) return res.end(JSON.stringify({ tutor: true, remote: 7, course: 'linux' }));
    res.writeHead(200, { 'content-type': 'text/event-stream' }); res.flushHeaders();
  });
  await new Promise(x => mute.listen(0, '127.0.0.1', x));
  t.after(() => { mute.closeAllConnections(); mute.close(); });
  const child = require('child_process').spawn(process.execPath, [path.join(repo, 'tutor', 'claude.js'), 'start', '2-4'], { env: { ...process.env, TUTOR_PORT: String(mute.address().port) } });
  let err = ''; child.stderr.on('data', d => { err += d; });
  assert.equal(await new Promise(x => child.on('close', x)), 1);
  assert.match(err, /讀不到目前的課堂狀態/); assert.ok(!seen.includes('/api/tutor/start'));
});

test('筆記存不進去時不切換，舊課堂和題目都還在', async t => {
  const r = await rig(t, [A, C]);
  ok(await r.cli('start', '2-4')); ok(await r.cli('ask', 'probe'));
  const before = await r.replay();
  fs.rmdirSync(r.notesDir); fs.writeFileSync(r.notesDir, ''); // 資料夾位置被檔案佔住
  t.mock.method(console, 'error', () => {});
  fails(await r.cli('start', '3-1'));
  assert.deepEqual(await r.replay(), before);
});

test('API：previous 只在存了舊課堂時出現；非 remote 課堂不影響上課', async t => {
  const r = await rig(t, [A, C]);
  const s1 = (await r.post('start', { bank: A, remote: true })).body;
  assert.equal(s1.previous, undefined);
  assert.equal((await r.post('start', { bank: C })).body.previous, undefined);
  assert.equal((await current(r)).id, s1.id);
  const s0 = (await r.post('start', { bank: C, remote: true })).body; // 開錯回馬上換走，不留空的筆記
  assert.equal(s0.previous, undefined); assert.deepEqual(r.notes(), []);
  await r.post('start', { bank: A, remote: true }); await r.post('tool', { id: (await current(r)).id, name: 'show_question', args: { kind: 'probe' } });
  const s2 = (await r.post('start', { bank: C, remote: true })).body; // 出過題就要存
  assert.deepEqual(s2.previous, { bank: A, file: r.notes()[0] });
  await r.post('end', { id: s2.id });
  assert.equal((await r.post('start', { bank: A, remote: true })).body.previous, undefined);
  assert.equal((await (await fetch(`${r.base}/api/tutor/status`)).json()).remote, 7);
});

test('上完一回會印下一回：同章、跨章、最後一回', async t => {
  const r = await rig(t, [A, B, C]);
  for (const [code, id, next] of [['2-4', A, B], ['2-5', B, C], ['3-1', C, null]]) {
    const last = pageOf(id).sections.length;
    const want = next ? `下一回：${name(next)}。要接著上就執行 node tutor/claude.js start ${next === B ? '2-5' : '3-1'}` : '這是最後一回。';
    ok(await r.cli('start', code, String(last)));
    // 從最後一節開始並答對，所以不是 wip
    const { id: lid } = await current(r);
    const tool = async (n, args) => (await r.post('tool', { id: lid, name: n, args, said: 999 })).body.result;
    const q = await tool('show_question', { kind: 'confirm', skip_probe: true });
    await tool('submit_answer', { question_id: q.question_id, choice: 'ABC'[(last + 1) % 3] });
    assert.deepEqual(ok(await r.cli('next')).trim().split('\n'), ['這是最後一節。', want]);
    const end = ok(await r.cli('end')).trim().split('\n');
    assert.equal(end.length, 3); assert.match(end[0], /^筆記已存：.*\.md$/); assert.match(end[1], new RegExp(`start ${code} 1$`)); assert.equal(end[2], want); // 前面的節沒上過，和 progress 一樣說出來
  }
});

test('沒走完就下課：提示從哪一節接著上，先接這堂課的範圍', async t => {
  const r = await rig(t, [A, B]);
  ok(await r.cli('start', '2-4', '2')); ok(await r.cli('ask', 'probe'));
  const out = ok(await r.cli('end')).trim().split('\n');
  assert.match(out[0], /wip/);
  assert.equal(out[1], '這一回還沒走完，要接著上就執行 node tutor/claude.js start 2-4 2');
  assert.match(out[2], /^下一回：第 2 章第 5 回/);
  assert.match(ok(await r.cli('start')), /^還沒有開課/); // 下課後不會自己接回去
});

test('ask --wait 一次完成出題和等待；start、next、goto 先印出下一題', async t => {
  const r = await rig(t, [A]);
  const start = await r.cli('start', '2-4');
  assert.match(start.stdout, /\[probe\] s1-probe/);
  const id = start.stdout.match(/課堂 ID：(\S+)/)[1];
  const waiting = r.called('wait'), asked = r.cli('ask', 'probe', '--wait');
  await waiting;
  await r.post('answer', { id, question_id: 's1-probe', choice: 'A' });
  const { code, stdout } = await asked, got = JSON.parse(stdout);
  assert.equal(code, 0);
  assert.equal(got.choice, 'A');
  assert.equal(got.next_question.question_id, 's1-c1');
  assert.match(got.next_step, /最多先跑一次 point/); // 這份題庫的依據是標題，沒有區塊可標
  const bad = await r.cli('ask', 'probe', '--wait');
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /已經探底過/);
  assert.match((await r.cli('next', '--skip')).stdout, /\[probe\] s2-probe/);
  assert.match((await r.cli('goto', '3')).stdout, /\[probe\] s3-probe/);
});

test('首頁依章分組並 escape；只有一回時直接打開', async t => {
  const r = await rig(t, [A, B, C]);
  r.writeBank(B, { ...makeBank(B), title: '<img src=x>&"' });
  const html = await (await fetch(r.base)).text();
  const at = ['Ch2 kernel', '2-4', '2-5', 'Ch3 開機', '3-1'].map(s => html.indexOf(s));
  assert.ok(at.every((x, i) => x > (i ? at[i - 1] : 0)), String(at));
  assert.ok(html.includes('&lt;img src=x&gt;&amp;&quot;')); assert.ok(!html.includes('<img'));
  assert.ok(html.includes(`href="/codestory/${C}.html?tutor"`)); assert.match(html, /color-scheme:light dark/);
  assert.match(html, /用 Claude Code 或 Antigravity 上課時，不用在這裡選/);
  const one = await rig(t, [C]);
  const res = await fetch(one.base, { redirect: 'manual' });
  assert.equal(res.status, 302); assert.equal(res.headers.get('location'), `/codestory/${C}.html?tutor`);
});

test('廣播的事件有 title；切換時依序送出舊課堂的下課和新課堂的開始', async t => {
  const r = await rig(t, [A, C]);
  await r.post('start', { bank: A, remote: true });
  const ac = new AbortController(), events = [];
  const res = await fetch(`${r.base}/api/tutor/events`, { signal: ac.signal });
  t.after(() => ac.abort());
  (async () => { let buf = ''; const dec = new TextDecoder(); for await (const c of res.body) { buf += dec.decode(c, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { events.push(JSON.parse(buf.slice(6, i))); buf = buf.slice(i + 2); } } })().catch(() => {});
  await until(() => events.length);
  await r.post('start', { bank: C, remote: true });
  await until(() => events.length >= 3);
  assert.deepEqual(events.map(e => [e.name, e.bank, e.title]), [['start', A, pageOf(A).title], ['end_session', A, pageOf(A).title], ['start', C, pageOf(C).title]]);
  assert.ok(!JSON.stringify(events).includes('"previous"'));
});

test('程式碼沒有寫死某一回', () => {
  const dir = path.join(REPO, 'tutor');
  const files = ['claude.js', 'server.js', ...['lib', 'web'].flatMap(d => fs.readdirSync(path.join(dir, d), { recursive: true }).filter(f => /\.\w+$/.test(f)).map(f => `${d}/${f}`))].filter(f => f !== 'web/demo-script.mjs'); // 示範課的講稿本來就是為某一節寫的
  assert.ok(files.length > 10);
  for (const f of files) assert.doesNotMatch(fs.readFileSync(path.join(dir, f), 'utf8'), /05-sched|mq-best|02-data-structures|intrusive-list|03-boot/, f);
});

test('遠端語音：每一步都交代下一題，不用口頭問題收尾', async t => {
  const r = await rig(t, [C]);
  const total = makeBank(C).sections.length;
  ok(await r.cli('start', '3-1'));
  for (let n = 1; n <= total; n++) {
    ok(await r.cli('ask', 'probe'));
    const p = JSON.parse(ok(await r.cli('answer', 'A', 'solid')));
    assert.doesNotMatch(p.directive, /小問題|show_question/);
    assert.match(p.next_step, /ask confirm --wait/);
    ok(await r.cli('ask', 'confirm'));
    const c = makeBank(C).sections[n - 1].confirm[0], i = c.options.findIndex(o => o.correct);
    const g = JSON.parse(ok(await r.cli('answer', 'ABC'[i], c.options[i].text)));
    assert.equal(g.correct, true);
    assert.doesNotMatch(g.directive, /可以問一次|還有沒有想補充/);
    if (n < total) { assert.match(g.next_step, /claude\.js next.*ask probe --wait/); ok(await r.cli('next')); }
    else assert.match(g.next_step, /claude\.js end/);
  }
});
