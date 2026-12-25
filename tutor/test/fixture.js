// 測試用的暫存 repo：真的教材 + 自動產生的題庫，不受 tutor/bank 有幾份影響。
// codestory 平常是 symlink，所以服務不會給出教材頁（serveFile 擋掉 repo 外的檔案）。
// 要用瀏覽器開頁面時傳 { pages: true }：只複製用到的回，並加上題庫區塊。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { REPO, loadPage } = require('../lib/page');

const COPY = ['claude.js', 'server.js', 'inject.js', 'check.js', 'lib', 'mock', 'web'];

function makeBank(id) {
  const page = `codestory/${id}.html`;
  const { title, sections } = loadPage(page);
  const confirm = (s, n, k) => ({
    id: `s${n}-c${k}`, q: `第 ${n} 節確認題 ${k}`, evidence: [s.title],
    options: ['甲選項', '乙選項', '丙選項'].map((text, i) => (i === (n + k) % 3 ? { text, correct: true, why: '對的理由' } : { text, why: '錯的理由', misconception: '常見誤解' })),
  });
  return { page, title, sections: sections.map((s, i) => ({
    n: i + 1, title: s.title, reteach: '換個角度', deeper: { q: '再想想', a: '答案' },
    probe: { id: `s${i + 1}-probe`, q: `第 ${i + 1} 節探底題`, evidence: [s.title], options: ['solid', 'partial', 'unsure'].map(level => ({ text: `${level} 選項`, level, reply: '回覆' })) },
    confirm: [confirm(s, i + 1, 1), confirm(s, i + 1, 2)],
  })) };
}

/** 建立暫存 repo；ids 是要有題庫的回 */
function makeRepo(t, ids, { pages = false } = {}) {
  const repo = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'tutor-repo-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  for (const f of COPY) fs.cpSync(path.join(REPO, 'tutor', f), path.join(repo, 'tutor', f), { recursive: true });
  if (!pages) fs.symlinkSync(path.join(REPO, 'codestory'), path.join(repo, 'codestory'));
  else for (const id of ids) for (const f of [`${id}.html`, `${id.split('/')[0]}/series.json`]) {
    fs.mkdirSync(path.dirname(path.join(repo, 'codestory', f)), { recursive: true });
    fs.copyFileSync(path.join(REPO, 'codestory', f), path.join(repo, 'codestory', f));
  }
  const writeBank = (id, bank) => {
    const file = path.join(repo, 'tutor', 'bank', `${id}.json`);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(bank));
  };
  for (const id of ids) writeBank(id, makeBank(id));
  if (pages) for (const id of ids) {
    const file = path.join(repo, 'codestory', `${id}.html`), { withBank } = require(path.join(repo, 'tutor', 'inject.js'));
    fs.writeFileSync(file, withBank(fs.readFileSync(file, 'utf8'), { id, ...makeBank(id) }));
  }
  return { repo, writeBank };
}

/** 暫存 repo 加上跑起來的服務和 CLI */
async function rig(t, ids, opts) {
  const { repo, writeBank } = makeRepo(t, ids, opts);
  const notesDir = path.join(repo, 'notes-out');
  fs.mkdirSync(notesDir);
  const { createServer } = require(path.join(repo, 'tutor', 'server.js'));
  const server = createServer({ key: '', model: 'm', lang: 'zh-Hant', voice: '', notesDir, apiVersion: 'v1beta', httpBase: 'http://127.0.0.1:0', wsBase: 'ws://127.0.0.1:0' });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const { port } = server.address(), base = `http://127.0.0.1:${port}`;
  const cli = (...args) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(repo, 'tutor', 'claude.js'), ...args], { env: { ...process.env, TUTOR_PORT: String(port), NOTES_DIR: notesDir }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8').on('data', d => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', d => { stderr += d; });
    child.on('error', reject);
    child.on('close', code => resolve({ code, stdout, stderr }));
  });
  const post = async (name, body) => {
    const r = await fetch(`${base}/api/tutor/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  /** 現在連上 events 會收到的重播；沒有課堂時是空陣列 */
  const replay = async () => {
    const res = await fetch(`${base}/api/tutor/events`), reader = res.body.getReader(), dec = new TextDecoder();
    setTimeout(() => reader.cancel().catch(() => {}), 80);
    let buf = '';
    for (;;) { const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); }
    return [...buf.matchAll(/^data: (.*)$/gm)].map(m => JSON.parse(m[1]));
  };
  const notes = () => fs.readdirSync(notesDir).filter(f => f.endsWith('.md'));
  /** 下一次有人呼叫這個 API 時完成 */
  const called = name => new Promise(r => { server.on('request', function f(req) { if (req.url === `/api/tutor/${name}`) { server.off('request', f); r(); } }); });
  return { repo, writeBank, called, notesDir, notes, port, base, cli, post, replay };
}

/** 轉文字時漏掉的值。教材自己寫到 undefined（例如 undefined instruction）不算 */
function broken(text, source) {
  const count = (s, w) => s.split(w).length - 1, raw = JSON.stringify(source);
  return ['undefined', 'NaN', '[object '].filter(w => count(text, w) > count(raw, w));
}

module.exports = { makeBank, makeRepo, rig, broken };
