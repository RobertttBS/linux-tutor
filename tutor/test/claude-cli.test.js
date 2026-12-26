'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { createServer } = require('../server');
const { loadBank } = require('../lib/bank');
const { loadPage } = require('../lib/page');

process.env.NOTES_DIR = path.join(os.tmpdir(), 'tutor-cli-none'); // CLI 會讀筆記資料夾，不能讀到使用者真的筆記
const CLI = path.resolve(__dirname, '..', 'claude.js');
const BANK = '02-data-structures/01-intrusive-list';
const bank = loadBank(BANK);
const page = loadPage(bank.page);

function runCli(port, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI, ...args], {
      env: { ...process.env, TUTOR_PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', d => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', d => { stderr += d; });
    child.on('error', reject);
    child.on('close', code => resolve({ code, stdout, stderr }));
  });
}

function startCli(port, args) {
  const child = spawn(process.execPath, [CLI, ...args], {
    env: { ...process.env, TUTOR_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '', stderr = '';
  child.stdout.setEncoding('utf8').on('data', d => { stdout += d; });
  child.stderr.setEncoding('utf8').on('data', d => { stderr += d; });
  const done = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', code => resolve({ code, stdout, stderr }));
  });
  return { child, done };
}

async function rig(t) {
  const notesDir = process.env.NOTES_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tutor-cli-'));
  const cfg = { key: '', model: 'gemini-live-1', lang: 'zh-Hant', voice: '', notesDir, apiVersion: 'v1beta', httpBase: 'http://127.0.0.1:0', wsBase: 'ws://127.0.0.1:0' };
  const server = createServer(cfg);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  const api = async (name, body) => {
    const r = await fetch(`${base}/api/tutor/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    assert.equal(r.ok, true, JSON.stringify(j));
    return j;
  };
  t.after(() => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(notesDir, { recursive: true, force: true });
  });
  return { port, base, notesDir, api };
}

/** 只會回 status 的假服務 */
async function stub(t, status) {
  const seen = [];
  const s = http.createServer((req, res) => {
    seen.push(req.url);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ tutor: true, hasKey: false, model: 'm', mock: false, ...status }));
  });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  t.after(() => { s.closeAllConnections(); s.close(); });
  return { port: s.address().port, seen };
}

test('連到另一套教材的服務時，每個指令都拒絕，也不送出任何動作', async t => {
  for (const status of [{ remote: 7, course: 'zephyr' }, { remote: 4 }]) { // 舊的家教沒有 course
    const s = await stub(t, status);
    for (const args of [['start', '2-1'], ['progress'], ['status'], ['point', '1'], ['ask', 'probe'], ['end']]) {
      const r = await runCli(s.port, args);
      assert.equal(r.code, 1, args.join(' '));
      assert.match(r.stderr, /不是「Linux 核心導讀」的服務/);
      assert.ok(r.stderr.includes(String(s.port)) && r.stderr.includes('TUTOR_PORT'));
      assert.equal(r.stdout, '');
    }
    assert.ok(s.seen.every(u => u === '/api/tutor/status'), s.seen.join());
  }
});

test('舊版服務（status 沒有 remote>=6）會顯示升級訊息並 exit 1', async t => {
  const old = await stub(t, { remote: 5, course: 'linux' });
  const r = await runCli(old.port, ['start']);
  assert.equal(r.code, 1);
  assert.match(r.stderr, /舊版/);
  assert.match(r.stderr, /重新啟動/);
});

test('claude.js 全流程：start/接續/--new、wait 等點選、goto 取消 wait、answer 片段校驗、point 多處、end 存筆記', async t => {
  const r = await rig(t);

  // 還沒 start 時 status exit 1
  const noLesson = await runCli(r.port, ['status']);
  assert.equal(noLesson.code, 1);
  assert.match(noLesson.stderr, /start/);

  // 未知旗標報錯
  const badFlag = await runCli(r.port, ['start', '--bogus']);
  assert.equal(badFlag.code, 1);
  assert.match(badFlag.stderr, /未知旗標/);

  // 1. start 開課並自動標示
  const s1 = await runCli(r.port, ['start', '2-1']);
  assert.equal(s1.code, 0, s1.stderr);
  assert.match(s1.stdout, /課堂 ID：([0-9a-f-]+)/);
  const id1 = s1.stdout.match(/課堂 ID：([0-9a-f-]+)/)[1];

  // 2. ask probe + wait 等到點選才結束
  const ask1 = await runCli(r.port, ['ask', 'probe']);
  assert.equal(ask1.code, 0, ask1.stderr);
  assert.match(ask1.stdout, /run_in_background/);
  const q1id = ask1.stdout.match(/\[probe\] (\S+)/)[1];

  const waiter1 = startCli(r.port, ['wait']);
  await new Promise(ok => setTimeout(ok, 150));
  await r.api('answer', { id: id1, question_id: q1id, choice: 'B' });
  const w1 = await waiter1.done;
  assert.equal(w1.code, 0, w1.stderr);
  const w1Json = JSON.parse(w1.stdout);
  assert.equal(w1Json.choice, 'B');
  assert.equal(w1Json.source, 'click');
  assert.equal(w1Json.already_delivered, undefined);
  // 作答後已標好第一題確認題的依據，並附上那一題
  assert.ok(w1Json.pointed.length >= 1 && w1Json.pointed.length <= 3);
  assert.match(w1Json.next_step, /已經標好/);
  assert.equal(w1Json.next_question.question_id, bank.sections[0].confirm[0].id);
  const again = await runCli(r.port, ['wait']);
  assert.equal(JSON.parse(again.stdout).already_delivered, true);
  assert.equal(JSON.parse(again.stdout).next_step, undefined);

  // 3. ask confirm + answer 片段不符不送出、對得上才送出
  const askC1 = await runCli(r.port, ['ask', 'confirm']);
  assert.equal(askC1.code, 0, askC1.stderr);
  const badAns = await runCli(r.port, ['answer', 'A', '完全對不上的字']);
  assert.equal(badAns.code, 1);
  assert.match(badAns.stderr, /A\./);

  const shortAns = await runCli(r.port, ['answer', 'A', 'a']);
  assert.equal(shortAns.code, 1);

  // answer unsure 不需要片段
  const unsureAns = await runCli(r.port, ['answer', 'unsure']);
  assert.equal(unsureAns.code, 0, unsureAns.stderr);
  assert.equal(JSON.parse(unsureAns.stdout).choice, null);

  // 第二題確認題用正確片段送出
  const askC2 = await runCli(r.port, ['ask', 'confirm']);
  assert.equal(askC2.code, 0, askC2.stderr);
  const c2 = bank.sections[0].confirm[1];
  const rightIdx = c2.options.findIndex(o => o.correct);
  const rightKey = 'ABCD'[rightIdx];
  const frag = c2.options[rightIdx].text.replace(/`/g, '').replace(/\s+/g, '').slice(0, 4);
  const goodAns = await runCli(r.port, ['answer', rightKey, frag]);
  assert.equal(goodAns.code, 0, goodAns.stderr);
  assert.equal(JSON.parse(goodAns.stdout).correct, true);

  // 4. goto 第 2 節後，point 多處與舊空格寫法
  const g2 = await runCli(r.port, ['goto', '2']);
  assert.equal(g2.code, 0, g2.stderr);
  const sec2 = page.sections[1];
  const codeIdx = sec2.blocks.findIndex(b => b.type === 'code');
  const nums = sec2.blocks[codeIdx].lines.filter(l => !l.gap).map(l => l.n);
  const figIdx = sec2.blocks.findIndex(b => b.type === 'fig');
  const mp = await runCli(r.port, ['point', `${codeIdx + 1}:${nums[0]}-${nums[1]}`, `${figIdx + 1}`]);
  assert.equal(mp.code, 0, mp.stderr);
  assert.match(mp.stdout, /①.*②/);

  const oldPt = await runCli(r.port, ['point', '3', '65', '70']);
  assert.equal(oldPt.code, 1);
  assert.match(oldPt.stderr, /用法：/);

  // 5. goto 後 wait 自動結束，且課堂 ID 不變
  const ask2 = await runCli(r.port, ['ask', 'probe']);
  assert.equal(ask2.code, 0, ask2.stderr);
  const waiter2 = startCli(r.port, ['wait']);
  await new Promise(ok => setTimeout(ok, 150));
  const g3 = await runCli(r.port, ['goto', '3']);
  assert.equal(g3.code, 0, g3.stderr);
  const w2 = await waiter2.done;
  assert.equal(w2.code, 0, w2.stderr);
  assert.equal(JSON.parse(w2.stdout).cancelled, true);

  const stAfterGoto = await runCli(r.port, ['status']);
  assert.equal(stAfterGoto.code, 0, stAfterGoto.stderr);
  assert.ok(stAfterGoto.stdout.includes(id1));
  assert.match(stAfterGoto.stdout, /目前：第 3 節/);

  // 6. 第 3 節作答後，start 接續會保留 id1 並顯示等待中題目
  const ask3 = await runCli(r.port, ['ask', 'probe']);
  assert.equal(ask3.code, 0, ask3.stderr);
  const resume = await runCli(r.port, ['start']);
  assert.equal(resume.code, 0, resume.stderr);
  assert.match(resume.stdout, /接續/);
  assert.ok(resume.stdout.includes(id1));
  assert.match(resume.stdout, /等待中的題目/);

  const ans3 = await runCli(r.port, ['answer', 'unsure']);
  assert.equal(ans3.code, 0, ans3.stderr);

  // 7. end 存出一份包含前後節（第 1、3 節）作答的筆記
  const end1 = await runCli(r.port, ['end', '--summary', '測試摘要', '--takeaway', '重點一']);
  assert.equal(end1.code, 0, end1.stderr);
  assert.match(end1.stdout, /筆記已存：(.+\.md)/);
  const file1 = end1.stdout.match(/筆記已存：(.+?\.md)/)[1];
  const note1 = fs.readFileSync(path.join(r.notesDir, file1), 'utf8');
  assert.match(note1, /## 1\./);
  assert.match(note1, /## 3\./);
  assert.match(note1, /測試摘要/);
  assert.match(note1, /重點一/);

  // 8. start --new 開新課堂 ID（舊課堂已有紀錄會先存筆記）
  const s2 = await runCli(r.port, ['start', '2-1', '2', '--new']);
  assert.equal(s2.code, 0, s2.stderr);
  const id2 = s2.stdout.match(/課堂 ID：([0-9a-f-]+)/)[1];
  assert.notEqual(id2, id1);

  await runCli(r.port, ['ask', 'probe']);
  const s3 = await runCli(r.port, ['start', '--new']);
  assert.equal(s3.code, 0, s3.stderr);
  const id3 = s3.stdout.match(/課堂 ID：([0-9a-f-]+)/)[1];
  assert.notEqual(id3, id2);
  const noteFiles = fs.readdirSync(r.notesDir).filter(f => f.endsWith('.md'));
  assert.equal(noteFiles.length, 2);
});

test('作答片段和話題可以用 - 開頭；-- 開頭的仍然是未知旗標', async t => {
  const r = await rig(t), run = (...a) => runCli(r.port, a);
  await run('start', '2-1'); await run('ask', 'probe');
  assert.match((await run('answer', 'B', '-EINVAL')).stderr, /內容片段對不上/); // 有拿去比對，不是當成旗標
  assert.match((await run('answer', 'B', '--bogus')).stderr, /未知旗標：--bogus/);
  assert.match((await run('answer', '-x')).stderr, /未知旗標：-x/);
  const d = await run('defer', '-EBUSY 的意思', '-之後再看');
  assert.equal(d.code, 0, d.stderr); assert.match(d.stdout, /已記下待回頭看：-EBUSY 的意思/);
  assert.match((await run('defer', 'a', 'b', '--usr')).stderr, /未知旗標：--usr/);
});

test('next、goto 走進已經確認完的節時，說接下來要做什麼', async t => {
  const r = await rig(t), run = async (...a) => { const x = await runCli(r.port, a); assert.equal(x.code, 0, x.stderr); return x.stdout; };
  const DONE = /這一節已經確認完。執行 node tutor\/claude\.js (next|end)/, last = bank.sections.length;
  const pass = async n => {
    const { confirm: [c] } = bank.sections[n - 1], k = c.options.findIndex(o => o.correct);
    await run('ask', 'probe'); await run('answer', 'unsure'); await run('ask', 'confirm'); await run('answer', 'ABCD'[k], c.options[k].text);
  };
  assert.doesNotMatch(await run('start', '2-1', '2'), DONE);
  await pass(2);
  assert.doesNotMatch(await run('goto', '1'), DONE);
  assert.equal((await run('next', '--skip')).match(DONE)?.[1], 'next');
  await run('goto', String(last)); await pass(last);
  await run('goto', '1');
  assert.equal((await run('goto', String(last))).match(DONE)?.[1], 'end');
  assert.equal((await run('start')).match(DONE)?.[1], 'end');
});
