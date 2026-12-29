#!/usr/bin/env node
// 驗收的單一入口。沒跑到、被略過、測試數是 0 都算失敗，不會「綠燈但沒測」。
//   node tools/verify.js quick    改程式時、commit 前：不開瀏覽器的測試，加題庫檢查
//   node tools/verify.js push     push main 前：全部測試、重建 dist/、打開每一頁
//   node tools/verify.js deploy   部署前：push 全部，加上工作目錄要乾淨、用 wrangler dev 檢查 Worker
// 不部署、不 push。部署後另外跑 tools/smoke.js。
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { CHROME } = require('./shot');

const REPO = path.join(__dirname, '..'), TESTS = path.join(REPO, 'tutor', 'test');
const BROWSERS = 3; // 同時跑幾個瀏覽器測試檔。再多會搶 CPU，計時敏感的測試會偶發失敗
/** 只有這個理由可以略過：電腦上沒有另一個 repo */
const MAY_SKIP = /旁邊沒有另一個 repo/;

function run(args) {
  return new Promise(ok => {
    const c = spawn(process.execPath, args, { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'] }); let out = '';
    for (const s of [c.stdout, c.stderr]) s.on('data', d => { out += d; });
    c.on('error', e => ok({ code: 1, out: e.message })); c.on('close', code => ok({ code: code ?? 1, out }));
  });
}
/** 讀 TAP 的結果。回傳 { line, bad: [問題], note: [提醒] } */
function judge({ code, out }) {
  const n = k => Number(out.match(new RegExp(`^# ${k} (\\d+)`, 'm'))?.[1] ?? NaN), bad = [], note = [];
  const skips = [...out.matchAll(/^\s*ok \d+ - (.*?) # SKIP ?(.*)$/gm)].map(m => ({ name: m[1], why: m[2] }));
  if (!(n('tests') > 0)) bad.push('沒有執行任何測試');
  if (code || n('fail') || n('cancelled') || n('todo')) bad.push(`${n('fail')} 項失敗、${n('cancelled')} 項中斷、${n('todo')} 項未完成（結束碼 ${code}）`, ...[...out.matchAll(/^\s*not ok \d+ - (.*)$/gm)].map(m => `  ✖ ${m[1]}`));
  for (const s of skips) (MAY_SKIP.test(s.why) ? note : bad).push(`略過「${s.name}」：${s.why || '沒有理由'}`);
  if (n('skipped') !== skips.length) bad.push(`略過 ${n('skipped')} 項，但只認得 ${skips.length} 項的理由`);
  return { line: `${n('pass')} 過、${n('fail')} 失敗、${n('skipped')} 略過`, bad, note };
}
const tests = (files, jobs) => async () => { const r = await run(['--test', '--test-reporter=tap', ...(jobs ? [`--test-concurrency=${jobs}`] : []), ...files.map(f => path.join(TESTS, f))]); return { ...judge(r), out: r.out }; };
const script = (...args) => async () => { const r = await run(args.map((a, i) => (i ? a : path.join(REPO, a)))); return { line: r.out.trim().split('\n').at(-1), bad: r.code ? [`結束碼 ${r.code}`] : [], note: [], out: r.out }; };
const dirty = () => { const r = spawnSync('git', ['status', '--porcelain'], { cwd: REPO, encoding: 'utf8' }); return r.status ? '讀不到 git 狀態' : r.stdout.trimEnd(); };

async function main(mode) {
  if (!['quick', 'push', 'deploy'].includes(mode)) throw new Error('用法：node tools/verify.js quick|push|deploy');
  const t0 = Date.now(), all = fs.readdirSync(TESTS).filter(f => f.endsWith('.test.js')).sort(), full = mode !== 'quick';
  const isBrowser = f => /require\('[./]*tools\/shot'\)/.test(fs.readFileSync(path.join(TESTS, f), 'utf8')), web = all.filter(isBrowser), plain = all.filter(f => !isBrowser(f));
  if (!plain.length || !web.length) throw new Error('找不到測試檔');
  if (full && !fs.existsSync(CHROME)) throw new Error(`找不到 Chrome（${CHROME}），瀏覽器測試會全部略過。用環境變數 CHROME 指定位置`);
  if (mode === 'deploy' && dirty()) throw new Error(`工作目錄不乾淨，會把還沒 commit 的內容部署上線：\n${dirty()}`);
  if (os.loadavg()[0] > os.cpus().length * 2) console.log(`提醒：電腦很忙（負載 ${os.loadavg()[0].toFixed(0)}），計時敏感的測試可能失敗`);

  let failed = 0; const notes = [];
  // 同一階段的一起跑，互不影響；瀏覽器測試、整站檢查各自一個階段，不搶 CPU
  const stages = [[[`測試（${plain.length} 個檔，不開瀏覽器）`, tests(plain)], ['題庫檢查', script('tutor/check.js')]]];
  if (full) stages.push([['建置 dist/', script('tools/build-site.js')]], [[`瀏覽器測試（${web.length} 個檔）`, tests(web, BROWSERS)]],
    [['打開每一頁', script('tools/check-site.js')], ...(mode === 'deploy' ? [['Worker（wrangler dev）', script('tools/check-worker.js')]] : [])]);
  for (const stage of stages) {
    if (failed) { console.log(`－ 前面失敗，沒有跑：${stage.map(s => s[0]).join('、')}`); continue; }
    await Promise.all(stage.map(async ([name, f]) => {
      const t = Date.now(), r = await f();
      console.log(`${r.bad.length ? '✗' : '✓'} ${name}：${r.line}（${((Date.now() - t) / 1000).toFixed(0)} 秒）`);
      r.bad.forEach(x => console.log(`    ${x}`)); notes.push(...r.note);
      if (r.bad.length) { failed++; const log = path.join(os.tmpdir(), `lt-verify-${process.pid}-${failed}.log`); fs.writeFileSync(log, r.out); console.log(`    完整輸出：${log}`); }
    }));
  }
  if (mode === 'deploy' && dirty()) { failed++; console.log(`✗ 檢查途中工作目錄變了：\n${dirty()}`); }
  const other = ['zephyr_tutor', 'zephyr-tutor'].map(n => path.join(REPO, '..', n, 'tutor/web/live-client.mjs')).find(f => fs.existsSync(f));
  if (other && fs.readFileSync(other, 'utf8') !== fs.readFileSync(path.join(REPO, 'tutor/web/live-client.mjs'), 'utf8')) notes.push('live-client.mjs 和 zephyr_tutor 不同。修了共通的問題時，記得看另一邊要不要一起修');
  notes.forEach(x => console.log(`提醒：${x}`));
  const head = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  console.log(`${failed ? `✗ 沒有通過（${failed} 項）` : '✓ 全部通過'}：${mode}，${head}${dirty() ? ' 加上未 commit 的修改' : ''}，${((Date.now() - t0) / 1000).toFixed(0)} 秒`);
  if (failed) process.exitCode = 1;
}
if (require.main === module) main(process.argv[2]).catch(e => { console.error(`✗ ${e.message}`); process.exitCode = 1; });
module.exports = { judge };
