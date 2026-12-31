// 自動部署的關卡（tools/cloud-deploy.js）：該停的都要停。用暫存的小 repo、假的 Cloudflare 和假的 npx，不連網、不部署
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { main, guard, database, judge, readConfig, plainEnv, WRANGLER } = require('../../tools/cloud-deploy');

const REPO = path.join(__dirname, '../..'), DB = { binding: 'DB', database_name: 'stats', database_id: 'db-1', migrations_dir: 'worker/migrations' };
const CLOUD = { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main', WRANGLER_CI_OVERRIDE_NAME: 'demo', D1_ACCOUNT_ID: 'acc', D1_READ_TOKEN: 'secret-token' };
const reply = (status, body) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
const rows = (...names) => reply(200, { success: true, errors: [], result: [{ success: true, results: names.map(name => ({ name })) }] });

/** 最小的 repo：一個測試、題庫檢查、建置，和一個記下參數的 npx */
function rig(t, { db = true, test: body = "require('node:test')('a', () => {});", build = "require('fs').mkdirSync('dist', { recursive: true }); require('fs').writeFileSync('dist/index.html', 'x'); console.log('ok');" } = {}) {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'cloud-')), repo = path.join(dir, 'repo'), bin = path.join(dir, 'bin'), calls = path.join(dir, 'calls');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(repo, f)), { recursive: true }); fs.writeFileSync(path.join(repo, f), s); };
  put('wrangler.jsonc', `// 說明\n${JSON.stringify({ name: 'demo', ...(db && { d1_databases: [DB] }) }, null, 1)}`);
  put('worker/migrations/0001_init.sql', '--'); put('worker/migrations/0002_more.sql', '--');
  put('tutor/test/a.test.js', body); put('tutor/check.js', "console.log('全部通過')"); put('tools/build-site.js', build); put('.gitignore', 'dist/\n.wrangler/\n');
  fs.mkdirSync(bin); fs.writeFileSync(path.join(bin, 'npx'), `#!/bin/sh\necho "$@" >> '${calls}'\nenv >> '${calls}.env'\nexit \${NPX_EXIT:-0}\n`, { mode: 0o755 });
  const git = (...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: repo, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'x');
  const log = [];
  const go = (mode, { env = {}, fetch = rows('0001_init.sql', '0002_more.sql') } = {}) => { // main 直接用 process.env.PATH 找 npx
    const old = process.env.PATH; process.env.PATH = `${bin}:${old}`;
    return main(mode, { repo, env: { ...process.env, ...CLOUD, ...env }, log: x => log.push(x), db: { fetch, wait: 0 } }).finally(() => { process.env.PATH = old; });
  };
  return { repo, put, git, go, log, calls: () => (fs.existsSync(calls) ? fs.readFileSync(calls, 'utf8').trim().split('\n') : []), childEnv: () => fs.readFileSync(`${calls}.env`, 'utf8') };
}

test('分支和 Worker：只有 main、只有同名的 Worker、只有在 Cloudflare 才能部署', () => {
  const c = { name: 'demo' };
  guard(c, CLOUD, 'deploy'); guard(c, {}, 'check');
  for (const [env, re] of [[{ ...CLOUD, WORKERS_CI_BRANCH: 'feat/x' }, /只有 main/], [{ ...CLOUD, WORKERS_CI_BRANCH: undefined }, /不明的分支/], [{ ...CLOUD, WRANGLER_CI_OVERRIDE_NAME: 'other' }, /卻接到 Worker「other」/]]) for (const mode of ['check', 'deploy', 'upload']) assert.throws(() => guard(c, env, mode), re);
  assert.throws(() => guard(c, {}, 'deploy'), /只能在 Cloudflare/); assert.throws(() => guard({}, CLOUD, 'check'), /沒有 name/);
});

test('資料庫：都套用了才過；少一個就停，並說出是哪一個；只送 SELECT', async t => {
  const { repo } = rig(t), c = readConfig(repo); let sent;
  const spy = async (url, o) => { sent = { url, ...o }; return rows('0001_init.sql', '0002_more.sql')(); };
  assert.match(await database(c, repo, CLOUD, { fetch: spy }), /2 個 migration 都套用了/);
  assert.equal(sent.url, 'https://api.cloudflare.com/client/v4/accounts/acc/d1/database/db-1/query'); assert.equal(sent.headers.authorization, 'Bearer secret-token');
  assert.deepEqual(JSON.parse(sent.body), { sql: 'SELECT name FROM d1_migrations' });
  await assert.rejects(database(c, repo, CLOUD, { fetch: rows('0001_init.sql') }), /還沒套用：0002_more\.sql。/);
  await assert.rejects(database(c, repo, CLOUD, { fetch: rows() }), /0001_init\.sql、0002_more\.sql/);
  assert.match(await database(c, repo, CLOUD, { fetch: rows('0001_init.sql', '0002_more.sql', '0003_later.sql') }), /都套用了/, '回滾到舊的 commit 時，資料庫比較新');
  assert.match(await database({ name: 'x' }, repo, {}, { fetch: () => assert.fail('不該連線') }), /沒有資料庫/);
  await assert.rejects(database({ d1_databases: [{ ...DB, migrations_dir: 'nope' }] }, repo, CLOUD, { fetch: spy }), /沒有 \.sql/);
});

test('資料庫：檢查本身做不了時要停，不能放行；訊息裡沒有 token', async t => {
  const { repo } = rig(t), c = readConfig(repo); let n = 0;
  const count = f => async (...a) => { n++; return f(...a); }, ask = (fetch, env = CLOUD) => database(c, repo, env, { fetch, wait: 0 }).then(() => assert.fail('應該要停'), e => { assert.doesNotMatch(e.message, /secret-token/); return e.message; });
  for (const k of ['D1_ACCOUNT_ID', 'D1_READ_TOKEN']) assert.match(await ask(rows(), { ...CLOUD, [k]: '' }), new RegExp(`少了 ${k}`));
  for (const [f, re, times] of [
    [reply(401, { success: false, errors: [{ message: 'Authentication error' }] }), /401：Authentication error/, 1],
    [reply(400, { success: false, errors: [{ message: 'no such table: d1_migrations' }] }), /no such table/, 1],
    [reply(500, 'x'), /回 500/, 3], [reply(429, '{}'), /回 429/, 3], [async () => { throw new TypeError('fetch failed'); }, /連不到/, 3],
    [reply(200, '<html>'), /回 200/, 1], [reply(200, { success: true, result: [] }), /回 200/, 1], [reply(200, { success: false, result: [{ results: [] }] }), /回 200/, 1],
    [reply(200, { success: true, result: [{ success: false, results: [] }] }), /回 200/, 1], [reply(200, { success: true, result: [{ results: [{ id: 1 }] }] }), /回 200/, 1],
  ]) { n = 0; assert.match(await ask(count(f)), re); assert.equal(n, times); }
  let first = true; assert.match(await database(c, repo, CLOUD, { wait: 0, fetch: async () => { if (first) { first = false; throw new Error('x'); } return rows('0001_init.sql', '0002_more.sql')(); } }), /都套用了/, '暫時連不到會重試');
});

test('測試結果：失敗、零項、不認得的略過都算沒過；沒有 Chrome 的列出來', () => {
  const tap = (o, extra = '') => `${extra}\n${Object.entries({ tests: 3, pass: 3, fail: 0, cancelled: 0, skipped: 0, todo: 0, ...o }).map(([k, v]) => `# ${k} ${v}`).join('\n')}\n`;
  assert.deepEqual(judge({ code: 0, out: tap() }).bad, []);
  const r = judge({ code: 0, out: tap({ skipped: 2 }, 'ok 1 - 看畫面 # SKIP 找不到 Chrome（/x）\n    ok 2 - 兩邊相同 # SKIP 旁邊沒有另一個 repo') }); assert.deepEqual([r.bad, r.chrome], [[], ['看畫面']]);
  for (const [x, re] of [[{ code: 0, out: tap({ fail: 1 }) }, /fail 是 1/], [{ code: 1, out: tap() }, /結束碼 1/], [{ code: 0, out: tap({ pass: 0 }) }, /沒有任何測試/], [{ code: 0, out: '' }, /沒有任何測試/], [{ code: 0, out: tap({ todo: 1 }) }, /todo/],
    [{ code: 0, out: tap({ skipped: 1 }, 'ok 1 - x # SKIP 先不測') }, /先不測/], [{ code: 0, out: tap({ skipped: 1 }) }, /只認得 0 項/]]) assert.match(judge(x).bad.join('\n'), re);
});

test('整段：檢查過了才部署；token 不會給測試和 wrangler', async t => {
  const r = rig(t, { test: "require('node:test')('a', () => { for (const k of Object.keys(process.env)) if (/^(D1_|CLOUDFLARE_)/.test(k)) throw new Error(k); });" });
  await assert.rejects(r.go('deploy'), /還沒通過檢查/); assert.deepEqual(r.calls(), []);
  await r.go('check', { env: { CLOUDFLARE_API_TOKEN: 'build-token' } }); assert.deepEqual(r.calls(), [], 'check 不能碰線上');
  await r.go('deploy', { env: { CLOUDFLARE_API_TOKEN: 'build-token' } }); assert.deepEqual(r.calls(), [`--yes ${WRANGLER} deploy`]);
  assert.match(r.childEnv(), /CLOUDFLARE_API_TOKEN=build-token/); assert.doesNotMatch(r.childEnv(), /secret-token/);
  await r.go('upload'); assert.equal(r.calls().at(-1), `--yes ${WRANGLER} versions upload`);
  await assert.rejects(r.go('deploy', { fetch: rows('0001_init.sql') }), /0002_more\.sql/); assert.equal(r.calls().length, 2, '檢查之後資料庫變了也要停');
  await assert.rejects(r.go('deploy', { env: { NPX_EXIT: '1' } }), e => /wrangler 沒有成功/.test(e.message) && e.same === false);
  r.put('new.js', ''); r.git('add', '-A'); r.git('commit', '-qm', 'y'); await assert.rejects(r.go('deploy'), /這個 commit 還沒通過檢查/, '換了 commit 要重新檢查');
});

test('整段：測試失敗、題庫失敗、建置改了檔案，都不會留下可以部署的記號', async t => {
  const bad = rig(t, { test: "require('node:test')('壞掉的', () => { throw new Error('x'); });" });
  await assert.rejects(bad.go('check'), /測試沒過[\s\S]*壞掉的/); await assert.rejects(bad.go('deploy'), /還沒通過檢查/);
  const bank = rig(t); bank.put('tutor/check.js', 'process.exit(1)'); await assert.rejects(bank.go('check'), /建置之前，有檔案和 commit 不同/); bank.git('add', '-A'); bank.git('commit', '-qm', 'y'); await assert.rejects(bank.go('check'), /題庫沒過/);
  const stale = rig(t, { build: "const fs = require('fs'); fs.mkdirSync('dist', { recursive: true }); fs.writeFileSync('dist/index.html', 'x'); fs.appendFileSync('wrangler.jsonc', '\\n// 新的');" });
  await assert.rejects(stale.go('check'), /忘了重新產生/); stale.git('checkout', '-q', '.'); await assert.rejects(stale.go('deploy'), /還沒通過檢查/);
  const empty = rig(t, { build: "console.log('ok')" }); await assert.rejects(empty.go('check'), /沒有 dist/);
  for (const r of [bad, bank, stale, empty]) assert.deepEqual(r.calls(), []);
});

test('真的 CLI：停下來時結束碼是 1，並說明線上沒有改變', () => {
  const cli = (env, ...a) => spawnSync(process.execPath, [path.join(REPO, 'tools/cloud-deploy.js'), ...a], { encoding: 'utf8', env: { ...plainEnv(process.env), WORKERS_CI: '', ...env } });
  let r = cli({}, 'deploy'); assert.equal(r.status, 1); assert.match(r.stderr, /沒有部署，線上維持原狀：deploy 只能在 Cloudflare/);
  r = cli({}); assert.equal(r.status, 1); assert.match(r.stderr, /用法/);
  r = cli({ WORKERS_CI: '1', WORKERS_CI_BRANCH: 'feat/x' }, 'check'); assert.equal(r.status, 1); assert.match(r.stderr, /只有 main/);
});

test('這個 repo 的設定讀得懂；wrangler 的版本和其他地方相同', () => {
  const c = readConfig(REPO); assert.ok(c.name); assert.equal(c.assets.directory.replace(/^\.\/|\/$/g, ''), 'dist'); assert.equal(c.preview_urls, false, '每個版本不能有公開網址，那會連到線上的資料庫');
  for (const d of c.d1_databases || []) assert.ok(fs.readdirSync(path.join(REPO, d.migrations_dir)).some(f => f.endsWith('.sql')));
  const pkg = path.join(REPO, 'package.json'), worker = path.join(REPO, 'tools/check-worker.js');
  if (fs.existsSync(pkg)) assert.equal(`wrangler@${JSON.parse(fs.readFileSync(pkg, 'utf8')).devDependencies.wrangler}`, WRANGLER);
  if (fs.existsSync(worker)) assert.ok(fs.readFileSync(worker, 'utf8').includes(`'${WRANGLER}'`));
});
