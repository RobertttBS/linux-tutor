#!/usr/bin/env node
// 用 Cloudflare 的本機 runtime（wrangler dev）檢查 dist/ 和 worker/：標頭、轉址、404、D1（包括真的讀了幾列）、限流、排程。
// tutor/test 的 Worker 測試用假的 D1，build-site.js 的 serve() 沒有 /api，那兩邊看不到設定檔寫錯。
//   node tools/build-site.js && node tools/check-worker.js
// 全部在暫存資料夾和本機資料庫，不登入、不碰線上。
'use strict';
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const REPO = path.join(__dirname, '..'), WRANGLER = 'wrangler@4.177.0'; // 和 site/README.md 的部署指令同一版
const ENV = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' };
const LESSON = '/codestory/01-overview/01-where-it-runs', BANK = '01-overview/01-where-it-runs', DB = 'tutor-stats';

async function main() {
  if (!fs.existsSync(path.join(REPO, 'dist', 'index.html'))) throw new Error('沒有 dist/，請先執行 node tools/build-site.js');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-worker-')), conf = path.join(tmp, 'wrangler.jsonc'); let dev = null;
  const stop = () => { if (dev) { try { process.kill(-dev.pid, 'SIGKILL'); } catch { /* 已經停了 */ } dev = null; } fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); };
  process.on('exit', stop); for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(130));
  const wrangler = (...a) => { const r = spawnSync('npx', ['--yes', WRANGLER, ...a, '--config', conf], { cwd: tmp, env: ENV, encoding: 'utf8', timeout: 120000 }); if (r.status !== 0) throw new Error(`wrangler ${a.slice(0, 3).join(' ')} 失敗：\n${(r.stdout + r.stderr).slice(-1500)}`); return r.stdout; };

  // 設定裡的路徑是相對的，所以照原樣放一份
  for (const f of ['worker', 'tutor/web', 'dist']) fs.cpSync(path.join(REPO, f), path.join(tmp, f), { recursive: true });
  // 只換掉入口：同一個 app，另外記下 D1 回報的讀取列數（/api/__reads，讀完歸零）
  fs.writeFileSync(conf, fs.readFileSync(path.join(REPO, 'wrangler.jsonc'), 'utf8').replace('"main": "worker/index.mjs"', '"main": "worker/measure.mjs"'));
  fs.writeFileSync(path.join(tmp, 'worker/measure.mjs'), `import app from './index.mjs';
let n = 0; const add = r => { n += r.meta.rows_read; return r; };
const wrap = s => ({ raw: s, bind: (...a) => wrap(s.bind(...a)), all: async () => add(await s.all()), run: async () => add(await s.run()), first: async () => add(await s.all()).results[0] ?? null });
const env2 = env => ({ ...env, DB: { prepare: q => wrap(env.DB.prepare(q)), batch: async l => (await env.DB.batch(l.map(x => x.raw))).map(add) } });
export default { scheduled: (e, env) => app.scheduled(e, env2(env)), fetch: (req, env) => { if (new URL(req.url).pathname === '/api/__reads') { const r = n; n = 0; return Response.json(r); } return app.fetch(req, env2(env)); } };
`);
  wrangler('d1', 'migrations', 'apply', DB, '--local');
  const PLAYERS = 2000; // 排名裡的其他人，都沒上完
  const token = crypto.randomBytes(32).toString('base64url'), hash = crypto.createHash('sha256').update(token).digest('base64url');
  wrangler('d1', 'execute', DB, '--local', '--command', `INSERT INTO players (site,id,nickname,nick_key,finished,reached) VALUES ('linux','p1','測試員','測試員',3,1); INSERT INTO sessions (token,site,player,expires) VALUES ('${hash}','linux','p1',${Date.now() + 864e5}),('old','linux','p1',1); WITH RECURSIVE i(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM i WHERE x < ${PLAYERS}) INSERT INTO players (site,id,nickname,nick_key,finished,reached) SELECT 'linux','q'||x,'讀者'||x,'讀者'||x,1 + x % 2,x FROM i;`);

  const port = await new Promise(ok => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); }), base = `http://127.0.0.1:${port}`;
  let log = ''; dev = spawn('npx', ['--yes', WRANGLER, 'dev', '--config', conf, '--port', String(port), '--ip', '127.0.0.1', '--inspector-port', '0'], { cwd: tmp, env: ENV, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [dev.stdout, dev.stderr]) s.on('data', d => { log = (log + d).slice(-4000); });
  for (const end = Date.now() + 45000; ; await new Promise(r => setTimeout(r, 300))) {
    if (await fetch(base).then(() => true, () => false)) break;
    if (Date.now() > end || dev.exitCode !== null) throw new Error(`wrangler dev 沒有啟動：\n${log}`);
  }

  const { default: LESSONS } = await import('../worker/lessons.mjs'), bad = []; let n = 0;
  const check = (what, got, want) => { n++; const ok = want instanceof RegExp ? want.test(got) : JSON.stringify(got) === JSON.stringify(want); if (!ok) bad.push(`${what}：是 ${JSON.stringify(got)}，應該是 ${want instanceof RegExp ? want : JSON.stringify(want)}`); };
  const get = (p, o = {}) => fetch(base + p, { redirect: 'manual', signal: AbortSignal.timeout(15000), ...o }), json = async r => r.json().catch(() => null);
  const post = (p, body, h = {}) => get(p, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, ...h }, body: JSON.stringify(body) });

  // 靜態檔：標頭整個值都要對。同名標頭會合併，多寫一次就變成「a, b」
  const HTML = 'public, max-age=0, must-revalidate', ASSET = 'public, max-age=600', asset = fs.readFileSync(path.join(tmp, 'dist/index.html'), 'utf8').match(/\/tutor\/web\/stats-site\.mjs\?v=\w+/)?.[0];
  for (const [p, type, cache] of [['/', /^text\/html/, HTML], [LESSON, /^text\/html/, HTML], ['/settings', /^text\/html/, HTML], [asset, /javascript/, ASSET], ['/site/site.css', /^text\/css/, ASSET], [`/tutor/bank/${BANK}.json`, /json/, HTML], ['/LICENSE', /^text\/plain; charset=utf-8$/, HTML]]) {
    const r = await get(p), h = k => r.headers.get(k); await r.arrayBuffer();
    check(`${p} 狀態`, r.status, 200); check(`${p} 類型`, h('content-type'), type); check(`${p} Cache-Control`, h('cache-control'), cache);
    check(`${p} CSP`, h('content-security-policy'), "frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'");
    check(`${p} HSTS`, h('strict-transport-security'), 'max-age=31536000'); check(`${p} nosniff`, h('x-content-type-options'), 'nosniff');
    // 前一個改成 same-origin，Google 登入視窗就回不來；後一個少了 microphone=(self)，語音家教就不能錄音
    check(`${p} COOP`, h('cross-origin-opener-policy'), 'same-origin-allow-popups'); check(`${p} Permissions-Policy`, h('permissions-policy'), 'microphone=(self), camera=(), geolocation=()');
  }
  for (const [p, to] of [[`${LESSON}.html`, LESSON], ['/index.html', '/'], ['/codestory/index.html', '/codestory/']]) { const r = await get(p); check(`${p} 轉址`, [r.status, (r.headers.get('location') || '').replace(base, '')], [307, to]); }
  for (const p of ['/nope', '/_headers', '/.env', '/.ai/RECORD.md', '/worker/app.mjs', '/wrangler.jsonc']) { const r = await get(p); check(p, [r.status, (await r.text()).includes('找不到這一頁')], [404, true]); }

  // 人數：真的 D1
  let r = await get('/api/stats'); check('GET /api/stats', [r.status, await json(r)], [200, { lessons: {} }]);
  const visitor = crypto.randomUUID();
  r = await post('/api/stats', { visitor, lessons: { [BANK]: 's' } }); check('POST /api/stats', [r.status, await json(r)], [200, { lessons: { [BANK]: [1, 0] } }]);
  r = await post('/api/stats', { visitor, lessons: { [BANK]: 'f' } }); check('POST /api/stats 上完', [r.status, await json(r)], [200, { lessons: { [BANK]: [1, 1] } }]);
  // 讀取量：不用登入、重送舊紀錄，每次只能讀幾列，而且要算進額度
  const reads = async () => json(await get('/api/__reads')), quota = () => JSON.parse(wrangler('d1', 'execute', DB, '--local', '--json', '--command', "SELECT n FROM quota WHERE key = 'events:linux'"))[0].results[0].n;
  const before = quota(); await reads(); for (let i = 0; i < 10; i++) await (await post('/api/stats', { visitor, lessons: { [BANK]: 's' } })).arrayBuffer();
  const again = await reads(); check(`重送 10 次讀了 ${again} 列，每次不超過 15 列`, again > 0 && again <= 150, true); check('重送也算額度', quota() - before, 10);
  r = await post('/api/stats/forget', { visitor }); check('刪掉編號', [r.status, JSON.parse(wrangler('d1', 'execute', DB, '--local', '--json', '--command', 'SELECT COUNT(*) AS n FROM visits'))[0].results[0].n], [200, 0]);
  r = await post('/api/stats', { visitor, lessons: {} }, { origin: 'https://evil.example' }); check('別的網站送來的', r.status, 403);
  r = await get('/api/nope'); check('/api/nope', [r.status, r.headers.get('content-type')], [404, 'application/json; charset=utf-8']);
  // 設成 true 也會通過下面的檢查，但每一頁都會用掉 Worker 的免費額度，所以直接看設定
  check('run_worker_first 只有 /api/*', /"run_worker_first": \["\/api\/\*"\]/.test(fs.readFileSync(conf, 'utf8')), true);
  // 哪些網址交給 Worker（run_worker_first）。瀏覽器直接開網址會帶 navigate，沒設好時拿到的是 404 頁；fetch() 不能自己設這個標頭
  const nav = p => new Promise((ok, no) => http.get(base + p, { headers: { 'sec-fetch-mode': 'navigate' } }, x => { x.resume(); ok([x.statusCode, x.headers['content-type']]); }).on('error', no));
  check('瀏覽器直接開 /api/stats', await nav('/api/stats'), [200, 'application/json; charset=utf-8']);
  // 排名：登入的紀錄是上面直接放進資料庫的，不連 Google
  r = await get('/api/rank', { headers: { authorization: `Bearer ${token}` } }); check('GET /api/rank', [r.status, (await json(r))?.me], [200, { nickname: '測試員', finished: 3, rank: 1, total: PLAYERS + 1 }]);
  const first = await reads(); check(`第一次排名讀了 ${first} 列，要讀全部玩家`, first >= PLAYERS, true);
  for (let i = 0; i < 10; i++) await (await (i % 2 ? post('/api/rank/finished', { lessons: [LESSONS[i % LESSONS.length]] }, { authorization: `Bearer ${token}` }) : get('/api/rank', { headers: { authorization: `Bearer ${token}` } }))).arrayBuffer();
  const next = await reads(); check(`之後 10 次（一半有新紀錄）讀了 ${next} 列，每次不超過 60 列`, next > 0 && next <= 600, true);
  r = await get('/api/rank'); check('沒登入的 /api/rank', r.status, 401);
  r = await post('/api/rank/join', { credential: 'a.b.c', nickname: '某人' }); check('壞憑證', [r.status, (await json(r))?.code], [401, 'credential']);
  // 排程：過期的登入要刪掉
  r = await get('/cdn-cgi/handler/scheduled?cron=10+0+*+*+*'); check('排程', r.status, 200);
  const rows = JSON.parse(wrangler('d1', 'execute', DB, '--local', '--json', '--command', 'SELECT token FROM sessions'))[0].results.map(x => x.token); check('排程刪掉過期的登入', rows, [hash]);
  // 限流：每分鐘 120 次。放最後，因為之後都會被擋
  await Promise.all(Array.from({ length: 150 }, () => get('/api/rank').then(x => x.arrayBuffer())));
  r = await get('/api/stats'); check('超過次數', [r.status, (await json(r))?.code], [429, 'busy']);

  bad.forEach(x => console.log(`  ${x}`)); console.log(`${n} 項檢查，${bad.length} 個問題`);
  if (bad.length) process.exitCode = 1;
}
main().then(() => process.exit(), e => { console.error(e.message); process.exit(1); });
