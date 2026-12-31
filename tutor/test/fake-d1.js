// 測試用的假 D1：用 Node 內建的 SQLite 跑真的 migration 和 SQL。兩個 repo 的這個檔逐字相同。
// 需要 Node 22.13 以上（node:sqlite）。
'use strict';
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

function fakeD1() {
  const db = new DatabaseSync(':memory:'), dir = path.join(__dirname, '..', '..', 'worker', 'migrations');
  for (const f of fs.readdirSync(dir).sort()) db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  const state = { fail: false, writes: 0, rows: 0, log: [] }; // rows：讀出幾列；log：跑過的 SQL
  const run = (sql, args) => {
    if (state.fail) throw new Error('D1_ERROR: exceeded daily limit');
    // node:sqlite 不收多給的編號參數，D1 也不收，所以照編號放進去，少了或多了都會出錯
    const rows = db.prepare(sql).all(Object.fromEntries(args.map((v, i) => [`?${i + 1}`, v])));
    if (!/^\s*SELECT/i.test(sql)) state.writes += db.prepare('SELECT changes() AS n').get().n;
    state.rows += rows.length; state.log.push(sql);
    return rows.map(r => ({ ...r }));
  };
  const stmt = (sql, args = []) => ({ bind: (...a) => stmt(sql, a), sql, args,
    async first() { return run(sql, args)[0] ?? null; }, async all() { return { results: run(sql, args) }; }, async run() { run(sql, args); return {}; } });
  return { state, raw: db, prepare: sql => stmt(sql),
    async batch(list) { db.exec('BEGIN'); try { const r = list.map(s => ({ results: run(s.sql, s.args) })); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } } };
}

/** 給本機測試伺服器用：把 /api/* 交給真的 worker/app.mjs。回傳 true 代表處理好了 */
function fakeWorker() {
  const app = require('../../worker/app.mjs').createApp(require('../../worker/site.mjs')), DB = fakeD1();
  return async (req, res) => {
    if (!req.url.startsWith('/api/')) return false;
    let body = ''; for await (const c of req) body += c;
    const r = await app.fetch(new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, body: body || undefined }), { DB });
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text());
    return true;
  };
}
module.exports = { fakeD1, fakeWorker };
