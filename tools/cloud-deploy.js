#!/usr/bin/env node
// Cloudflare Workers Builds（push 到 main 就自動部署）用的入口。任何一關沒過、或沒辦法確認，都不部署，線上維持原狀。
//   node tools/cloud-deploy.js check    Build command：核對分支和 Worker、查資料庫更新、跑不用 Chrome 的測試、產生 dist/
//   node tools/cloud-deploy.js deploy   Deploy command：再核對一次，然後 wrangler deploy
//   node tools/cloud-deploy.js upload   想自己按上線時，用這個當 Deploy command：只上傳新版本，讀者看到的不變
// 需要 Chrome 的測試在這裡跑不了，會列出來。不套用 migration，也不寫資料庫。設定步驟在 docs/auto-deploy.md。
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const REPO = path.join(__dirname, '..'), BRANCH = 'main', NODE = 24;
const WRANGLER = 'wrangler@4.177.0'; // 和手動部署的指令同一版
const TESTS = ['tutor/test', 'checks', 'apps/harness/test', 'template']; // 沒有的資料夾就略過
const STAMP = path.join('.wrangler', 'cloud-check.json'); // check 全過才寫，deploy 沒看到就停
/** 這裡只有這兩種理由可以略過。第一種就是沒有擋住部署的測試 */
const NO_CHROME = /找不到 Chrome/, NO_SIBLING = /旁邊沒有另一個 repo/;

/** 停下來的理由。same：確定線上沒有改變 */
class Stop extends Error { constructor(m, same = true) { super(m); this.same = same; } }
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** wrangler.jsonc 的註解都自己佔一行 */
function readConfig(repo) {
  try { return JSON.parse(fs.readFileSync(path.join(repo, 'wrangler.jsonc'), 'utf8').replace(/^\s*\/\/.*$/gm, '')); }
  catch (e) { throw new Stop(`讀不懂 wrangler.jsonc：${e.message}`); }
}

/** 這次建置是不是「main → 自己的 Worker」。Workers Builds 會把設定檔的名稱換成連接的那個 Worker，所以接錯 repo 不會報錯，要自己擋 */
function guard(config, env, mode) {
  const cloud = env.WORKERS_CI === '1', major = Number(process.versions.node.split('.')[0]);
  if (!config.name) throw new Stop('wrangler.jsonc 沒有 name');
  if (mode !== 'check' && !cloud) throw new Stop(`${mode} 只能在 Cloudflare 的建置環境執行。要從自己的電腦部署，照 README 的手動步驟`);
  if (cloud && env.WORKERS_CI_BRANCH !== BRANCH) throw new Stop(`只有 ${BRANCH} 可以上線，這次是 ${env.WORKERS_CI_BRANCH || '不明的分支'}`);
  if (env.WRANGLER_CI_OVERRIDE_NAME && env.WRANGLER_CI_OVERRIDE_NAME !== config.name) throw new Stop(`這個 repo 是 ${config.name}，卻接到 Worker「${env.WRANGLER_CI_OVERRIDE_NAME}」。到 Cloudflare 把 repo 接到同名的 Worker`);
  if (major < NODE) throw new Stop(`Node 要 ${NODE} 以上，現在是 ${process.versions.node}。在 Build variables 加上 NODE_VERSION = ${NODE}`);
}

/** 資料庫裡已經套用的 migration。只送一個 SELECT。查不到、看不懂都要丟出錯誤，不能當成沒問題 */
async function applied(db, env, { fetch = globalThis.fetch, wait = 3000 } = {}) {
  const account = env.D1_ACCOUNT_ID, token = env.D1_READ_TOKEN;
  if (!account || !token) throw new Stop(`沒辦法確認資料庫更新了沒：建置設定少了 ${[!account && 'D1_ACCOUNT_ID', !token && 'D1_READ_TOKEN'].filter(Boolean).join(' 和 ')}`);
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(account)}/d1/database/${encodeURIComponent(db.database_id)}/query`;
  const table = db.migrations_table || 'd1_migrations';
  if (!/^\w+$/.test(table)) throw new Stop(`migrations_table 的名稱不對：${table}`);
  let why = '';
  for (let i = 0; i < 3; i++) {
    if (i) await sleep(wait * i);
    let r, body;
    try {
      r = await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ sql: `SELECT name FROM ${table}` }), signal: AbortSignal.timeout(20000) });
      body = await r.json().catch(() => null);
    } catch (e) { why = `連不到 Cloudflare（${e.cause?.code || e.name}）`; continue; }
    const rows = body?.success === true && body.result?.length === 1 && body.result[0].success !== false && body.result[0].results;
    if (r.ok && Array.isArray(rows) && rows.every(x => typeof x?.name === 'string')) return rows.map(x => x.name);
    why = `Cloudflare 回 ${r.status}${body?.errors?.length ? `：${body.errors.map(e => e.message).join('；')}` : ''}`;
    if (r.status < 500 && r.status !== 429) break; // 權限不對、沒有這張表：重試也一樣
  }
  throw new Stop(`沒辦法確認資料庫 ${db.database_name} 更新了沒：${why}`);
}

/** main 需要的 migration 都套用了才往下 */
async function database(config, repo, env, opts) {
  const list = config.d1_databases || [];
  if (!list.length) return '這個網站沒有資料庫，不用查';
  const notes = [];
  for (const db of list) {
    const dir = db.migrations_dir || 'migrations', full = path.join(repo, dir);
    const want = fs.existsSync(full) ? fs.readdirSync(full).filter(f => f.endsWith('.sql')).sort() : [];
    if (!want.length) throw new Stop(`${dir} 裡沒有 .sql，沒辦法確認資料庫 ${db.database_name} 要更新到哪裡`);
    const done = new Set(await applied(db, env, opts)), missing = want.filter(f => !done.has(f));
    if (missing.length) throw new Stop(`資料庫 ${db.database_name} 還沒套用：${missing.join('、')}。自動部署不會更新資料庫。先手動套用，再到 Cloudflare 對這次建置按 Retry build`);
    notes.push(`${db.database_name} 的 ${want.length} 個 migration 都套用了`);
  }
  return notes.join('；');
}

/** node --test 的 TAP 結果。回傳 { line, bad: [問題], chrome: [因為沒有 Chrome 而沒跑的測試] } */
function judge({ code, out }) {
  const n = k => Number([...out.matchAll(new RegExp(`^# ${k} (\\d+)$`, 'gm'))].at(-1)?.[1] ?? NaN), bad = [];
  const skips = [...out.matchAll(/^\s*ok \d+ - (.*?) # SKIP ?(.*)$/gm)].map(m => ({ name: m[1], why: m[2] })), chrome = skips.filter(s => NO_CHROME.test(s.why)).map(s => s.name);
  if (!(n('pass') > 0)) bad.push('沒有任何測試通過，或讀不到測試數');
  if (code) bad.push(`結束碼 ${code}`);
  for (const k of ['fail', 'cancelled', 'todo']) if (n(k) !== 0) bad.push(`${k} 是 ${n(k)}，應該是 0`);
  for (const s of skips) if (!NO_CHROME.test(s.why) && !NO_SIBLING.test(s.why)) bad.push(`略過「${s.name}」：${s.why || '沒有理由'}`);
  if (n('skipped') !== skips.length) bad.push(`略過 ${n('skipped')} 項，但只認得 ${skips.length} 項的理由`);
  return { line: `${n('pass')} 過、${n('fail')} 失敗、${n('skipped')} 略過`, bad, chrome };
}

/** 測試和建置不需要 Cloudflare 的權限，不把 token 給它們；也不讓外面的變數換掉教材或設定 */
const plainEnv = env => Object.fromEntries(Object.entries(env).filter(([k]) => !/^(D1_|CLOUDFLARE_|CF_|TUTOR_|GEMINI_)|^(NOTES_DIR|NODE_OPTIONS|NODE_TEST_CONTEXT|UPDATE)$/.test(k)));
function run(repo, env, args) {
  return new Promise(ok => {
    const c = spawn(process.execPath, args, { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] }); let out = '';
    for (const s of [c.stdout, c.stderr]) { s.setEncoding('utf8'); s.on('data', d => { out += d; }); }
    c.on('error', e => ok({ code: 1, out: e.message })); c.on('close', code => ok({ code: code ?? 1, out }));
  });
}
/** 失敗時的輸出：測試先挑失敗的，其他只留最後 40 行 */
function digest(out) {
  const lines = out.trimEnd().split('\n'), at = lines.flatMap((l, i) => (/^\s*not ok /.test(l) ? [i] : []));
  return (at.length ? at.slice(0, 8).flatMap(i => lines.slice(i, i + 14)) : lines.slice(-40)).map(l => `    ${l.slice(0, 300)}`).join('\n');
}
function git(repo, ...a) {
  const r = spawnSync('git', a, { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) throw new Stop(`git ${a[0]} 失敗：${(r.stderr || String(r.error)).trim()}`);
  return r.stdout.trim();
}
/** 部署的內容要和 commit 相同。安裝套件留下的新檔不算 */
function sameAsCommit(repo, when) {
  const changed = git(repo, 'status', '--porcelain', '--untracked-files=no');
  if (changed) throw new Stop(`${when}，有檔案和 commit 不同${when === '建置之後' ? '（忘了重新產生就 commit）' : ''}：\n${changed}`);
}

async function check(repo, env, log) {
  const stamp = path.join(repo, STAMP), clean = plainEnv(env); fs.rmSync(stamp, { force: true });
  sameAsCommit(repo, '建置之前');
  const files = TESTS.flatMap(d => (fs.existsSync(path.join(repo, d)) ? fs.readdirSync(path.join(repo, d)).filter(f => f.endsWith('.test.js')).sort().map(f => `${d}/${f}`) : []));
  if (!files.length) throw new Stop('找不到測試檔');
  const step = async (name, args, look) => {
    const t = Date.now(), r = await run(repo, clean, args), { line, bad, chrome = [] } = look(r);
    log(`${bad.length ? '✗' : '✓'} ${name}：${line}（${Math.round((Date.now() - t) / 1000)} 秒）`);
    if (bad.length) throw new Stop(`${name}沒過\n${bad.map(b => `  - ${b}`).join('\n')}\n${digest(r.out)}`);
    return chrome;
  };
  const last = r => ({ line: r.out.trim().split('\n').at(-1), bad: r.code ? [`結束碼 ${r.code}`] : [] });
  const chrome = await step('測試', ['--test', '--test-reporter=tap', '--test-concurrency=2', ...files], judge);
  await step('題庫', ['tutor/check.js'], last);
  await step('建置', ['tools/build-site.js'], last);
  if (!fs.existsSync(path.join(repo, 'dist', 'index.html'))) throw new Stop('建置後沒有 dist/index.html');
  sameAsCommit(repo, '建置之後');
  log(chrome.length ? `注意：這裡沒有 Chrome，以下 ${chrome.length} 項沒有跑，也沒有擋住這次部署。合併前要在有 Chrome 的電腦跑過：\n${chrome.map(c => `  - ${c}`).join('\n')}` : '注意：需要 Chrome 的檢查不在這裡跑，合併前要在有 Chrome 的電腦跑過');
  fs.mkdirSync(path.dirname(stamp), { recursive: true }); fs.writeFileSync(stamp, JSON.stringify({ commit: git(repo, 'rev-parse', 'HEAD') }));
}

function publish(repo, env, mode) {
  let done = {}; try { done = JSON.parse(fs.readFileSync(path.join(repo, STAMP), 'utf8')); } catch { /* 下面一起報 */ }
  if (done.commit !== git(repo, 'rev-parse', 'HEAD') || !fs.existsSync(path.join(repo, 'dist', 'index.html'))) throw new Stop('這個 commit 還沒通過檢查。Build command 要設成 node tools/cloud-deploy.js check');
  sameAsCommit(repo, '部署之前');
  const { D1_READ_TOKEN, D1_ACCOUNT_ID, ...rest } = env;
  const r = spawnSync('npx', ['--yes', WRANGLER, ...(mode === 'upload' ? ['versions', 'upload'] : ['deploy'])], { cwd: repo, env: rest, stdio: 'inherit' });
  if (r.status !== 0) throw new Stop(`wrangler 沒有成功（結束碼 ${r.status ?? r.error?.code ?? r.signal}）。到 Cloudflare 的 Deployments 確認現在是哪一版`, false);
}

async function main(mode, { repo = REPO, env = process.env, log = console.log, db } = {}) {
  if (!['check', 'deploy', 'upload'].includes(mode)) throw new Stop('用法：node tools/cloud-deploy.js check|deploy|upload');
  const config = readConfig(repo);
  guard(config, env, mode); log(`✓ ${config.name}，${env.WORKERS_CI_BRANCH || '本機'}，${git(repo, 'rev-parse', '--short', 'HEAD')}`);
  log(`✓ 資料庫：${await database(config, repo, env, db)}`);
  if (mode === 'check') { await check(repo, env, log); log('✓ 檢查通過'); } else { publish(repo, env, mode); log(mode === 'upload' ? '✓ 已上傳，還沒上線。到 Cloudflare 的 Deployments 按 Promote deployment' : '✓ 已部署'); }
}

if (require.main === module) main(process.argv[2]).catch(e => { console.error(`✗ 停止${e.same === false ? '' : '，沒有部署，線上維持原狀'}：${e instanceof Stop ? e.message : e.stack}`); process.exitCode = 1; });
module.exports = { main, guard, database, judge, readConfig, plainEnv, WRANGLER };
