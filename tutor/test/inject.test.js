'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { REPO } = require('../lib/page');
const { lintBank, checkById } = require('../lib/bank');
const { makeBank, makeRepo } = require('./fixture');

const A = '02-data-structures/01-intrusive-list', B = '02-data-structures/02-hlist', C = '03-boot/01-';
const WHOLE = 'codestory/index.html', INDEX = '02-data-structures/index.html';

/** 過得了出題守則的假題庫 */
function goodBank(id) {
  const bank = makeBank(id);
  let k = 0;
  for (const s of bank.sections) {
    s.probe.options = ['solid', 'partial', 'misconception', 'unsure'].map((level, i) => ({ text: i === 3 ? '不確定' : `想法${'一二三'[i]}`, level, reply: '往下讀' }));
    for (const q of s.confirm) {
      const right = k++ % 4;
      q.options = [0, 1, 2, 3].map(i => (i === right ? { text: `說法${'一二三四'[i]}`, correct: true, why: '對的理由' } : { text: `說法${'一二三四'[i]}`, why: '錯的理由', misconception: '以為是這樣' }));
    }
  }
  return bank;
}

/** 可以寫入的暫存 repo：codestory 是複製出來的少量頁面，不是 symlink */
function rig(t, ids = [A, B]) {
  const { repo, writeBank } = makeRepo(t, []);
  const real = path.join(REPO, 'codestory'), dst = path.join(repo, 'codestory');
  fs.unlinkSync(dst);
  assert.ok(fs.existsSync(real));
  const { without } = require('../inject');
  for (const dir of ['02-data-structures', '03-boot']) {
    fs.mkdirSync(path.join(dst, dir), { recursive: true });
    const files = fs.readdirSync(path.join(real, dir)).filter(f => /^(0[12]-.*|index)\.html$/.test(f));
    for (const f of files) fs.writeFileSync(path.join(dst, dir, f), without(fs.readFileSync(path.join(real, dir, f), 'utf8')));
    fs.copyFileSync(path.join(real, dir, 'series.json'), path.join(dst, dir, 'series.json'));
  }
  fs.writeFileSync(path.join(dst, '.DS_Store'), 'x');
  const tpl = 'tools/code-story/assets/story.template.html';
  fs.mkdirSync(path.dirname(path.join(repo, tpl)), { recursive: true });
  fs.copyFileSync(path.join(REPO, tpl), path.join(repo, tpl));
  fs.copyFileSync(path.join(REPO, 'tutor/review.js'), path.join(repo, 'tutor/review.js'));
  for (const id of ids) writeBank(id, goodBank(id));

  const run = (tool, ...args) => { const r = spawnSync(process.execPath, [path.join(repo, 'tutor', `${tool}.js`), ...args], { encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
  const ok = (...args) => { const r = run(...args); assert.equal(r.code, 0, r.out); return r.out; };
  const read = rel => fs.readFileSync(path.join(dst, rel), 'utf8');
  const total = id => goodBank(id).sections.length * 2;
  const pass = id => ok('review', 'pass', id, '--blind', `${total(id)}/${total(id)}`);
  const snapshot = () => Object.fromEntries(fs.readdirSync(dst, { recursive: true }).map(String).sort().filter(f => fs.statSync(path.join(dst, f)).isFile()).map(f => [f, read(f)]));
  const edit = (id, f) => { const b = goodBank(id); f(b); writeBank(id, b); };
  return { repo, dst, run, ok, read, pass, total, snapshot, edit };
}
const has = html => html.includes('window.TUTOR_BANK');
const indexOf = html => JSON.parse(html.match(/window\.TUTOR_INDEX = (.*);(?:<\/script>)?$/m)[1]);

test('沒審過的題庫不會進頁面，審過才會；progress.js 在 quiz.js 前面', t => {
  const r = rig(t);
  assert.match(r.ok('inject'), /02-hlist 未審/);
  assert.ok(!has(r.read(`${A}.html`)));
  assert.ok(!r.read(INDEX).includes('tutor:begin'));
  r.pass(A);
  r.ok('inject');
  const html = r.read(`${A}.html`);
  assert.ok(has(html) && !has(r.read(`${B}.html`)));
  assert.ok(html.indexOf('<script src="../../tutor/web/progress.js" data-root="../../">') > 0);
  assert.ok(html.indexOf('tutor/web/progress.js') < html.indexOf('tutor/web/quiz.js'));
  assert.ok(!html.match(/window\.TUTOR_BANK = .*/)[0].includes('"evidence"'));
});

test('審過之後改內容就失效，舊題目會拿掉；只重新排版不算', t => {
  const r = rig(t);
  r.pass(A); r.ok('inject');
  const file = path.join(r.repo, 'tutor/bank', `${A}.json`);
  fs.writeFileSync(file, JSON.stringify(JSON.parse(fs.readFileSync(file, 'utf8')), null, 4));
  assert.match(r.ok('inject'), /改了 0 個檔案/);
  r.edit(A, b => { b.sections[0].reteach = '改過'; });
  assert.match(r.ok('review', 'status', '2'), /2-1\t審過但題庫後來改了/);
  assert.match(r.run('check', '2').out, /頁面上還有沒通過審題的題目/);
  assert.match(r.ok('inject'), /01-intrusive-list 審過但題庫後來改了/);
  assert.ok(!has(r.read(`${A}.html`)));
  assert.ok(!r.read(INDEX).includes('tutor:begin'));
});

test('刪掉題庫後，舊題目也會拿掉', t => {
  const r = rig(t);
  r.pass(A); r.ok('inject');
  fs.rmSync(path.join(r.repo, 'tutor/bank'), { recursive: true });
  r.ok('inject');
  assert.ok(!has(r.read(`${A}.html`)));
});

test('審過但教材改了、依據不見：不加進頁面，而且回傳 1', t => {
  const r = rig(t);
  r.pass(A); r.ok('inject');
  const f = path.join(r.dst, `${A}.html`), title = goodBank(A).sections[0].title;
  fs.writeFileSync(f, r.read(`${A}.html`).replaceAll(title, '換掉的標題'));
  const x = r.run('inject');
  assert.equal(x.code, 1); assert.match(x.out, /標題對不上/);
  assert.ok(!has(r.read(`${A}.html`)));
});

test('重跑不變，--remove 完全還原並刪掉全書頁', t => {
  const r = rig(t), before = r.snapshot();
  r.pass(A); r.pass(B); r.ok('inject');
  const once = r.snapshot();
  assert.match(r.ok('inject'), /改了 0 個檔案/);
  assert.deepEqual(r.snapshot(), once);
  assert.ok('index.html' in once);
  r.ok('inject', '--remove');
  assert.deepEqual(r.snapshot(), before);
  r.ok('inject', '--remove');
});

test('--id 和 --chapter 只處理一部分，目錄頁跟著更新', t => {
  const r = rig(t);
  r.pass(A); r.pass(B);
  r.ok('inject', '--id', '2-2');
  assert.ok(!has(r.read(`${A}.html`)) && has(r.read(`${B}.html`)));
  assert.deepEqual(indexOf(r.read(INDEX)).lessons.map(l => l.id), [B]);
  r.ok('inject', '--chapter', '03');
  assert.ok(!has(r.read(`${A}.html`)));
  r.ok('inject', '--chapter', '02');
  assert.ok(has(r.read(`${A}.html`)));
  r.ok('inject', '--remove', '--id', A);
  assert.deepEqual(indexOf(r.read(INDEX)).lessons.map(l => l.id), [B]);
  assert.deepEqual(indexOf(r.read('index.html')).lessons.map(l => l.id), [B]);
  for (const bad of [['--id'], ['--id', '2-99'], ['--chapter', '99'], ['--chapter', '2-1'], ['--ids', '2-1']]) assert.equal(r.run('inject', ...bad).code, 1, bad.join(' '));
});

test('目錄頁：一章只列有題目的回；全書頁列出所有章和回', t => {
  const r = rig(t);
  r.pass(A); r.ok('inject');
  const l = { id: A, ch: 2, no: 1, title: goodBank(A).title, page: `codestory/${A}.html`, sections: goodBank(A).sections.length };
  assert.deepEqual(indexOf(r.read(INDEX)), { lessons: [l] });
  assert.ok(!r.read('03-boot/index.html').includes('tutor:begin'));
  const html = r.read('index.html');
  assert.deepEqual(indexOf(html), { whole: true, lessons: [l] });
  assert.equal((html.match(/data-tp-top/g) || []).length, 1);
  assert.deepEqual([...html.matchAll(/data-tp-ch="(\d+)"/g)].map(m => m[1]), ['2', '3']);
  const ids = [...html.matchAll(/data-tp-id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids.length, 4); assert.ok(ids[2].startsWith(C));
  for (const id of ids) assert.ok(html.includes(`href="${id}.html"`));
  assert.ok(html.includes('href="../">回首頁') && html.includes("getElementById('home').style.visibility") && html.includes("localStorage.getItem('cs-theme')"));
  assert.ok(!/transition:\s*all/.test(html));
  const root = fs.readFileSync(path.join(REPO, 'tools/code-story/assets/story.template.html'), 'utf8').match(/^:root\{[\s\S]*?^\}/m)[0];
  assert.ok(html.includes(root));
});

test('不覆寫別人放的 codestory/index.html，也不寫進 symlink', t => {
  const r = rig(t), f = path.join(r.dst, 'index.html');
  fs.writeFileSync(f, '<p>別人的');
  assert.equal(r.run('inject').code, 1);
  assert.equal(r.run('inject', '--remove').code, 1);
  assert.equal(fs.readFileSync(f, 'utf8'), '<p>別人的');
  fs.rmSync(r.dst, { recursive: true });
  fs.symlinkSync(path.join(r.repo, 'tutor'), r.dst);
  assert.match(r.run('inject').out, /symlink/);
});

test('show 不洩漏答案；grade 要全部答完才印答案', t => {
  const r = rig(t);
  const secret = /←|solid|misconception|對的理由|錯的理由|往下讀|換個角度|以為|evidence|題庫答案/;
  const shown = r.ok('review', 'show', '2-1');
  assert.doesNotMatch(shown, secret);
  assert.match(shown, /\[s1-c1\][\s\S]*  A\. 說法一\n  B\. 說法二/);
  const part = r.run('review', 'grade', '2-1', 's1-c1=A');
  assert.equal(part.code, 1); assert.match(part.out, /還有 \d+ 題沒答/); assert.doesNotMatch(part.out, secret);
  const right = goodBank(A).sections.flatMap(s => s.confirm).map(q => `${q.id}=${'ABCD'[q.options.findIndex(o => o.correct)]}`);
  const all = r.ok('review', 'grade', A, ...right);
  assert.ok(all.includes(`盲答 ${right.length}/${right.length}`));
  for (const w of ['reply：', 'why：', 'misconception：', 'reteach：', 'deeper 答：', 'evidence：', '← 答案']) assert.ok(all.includes(w), w);
  assert.match(r.ok('review', 'grade', A, 's1-c1=-', ...right.slice(1)), /✗ s1-c1　你答 -，題庫答案 A/);
  for (const bad of ['s1-c1=E', 's1-probe=A', 'B']) assert.equal(r.run('review', 'grade', A, bad).code, 1, bad);
});

test('pass 記下雜湊、盲答和日期；格式或守則沒過、題數不對都不能通過', t => {
  const r = rig(t), n = r.total(A);
  assert.equal(r.run('review', 'pass', A).code, 1);
  assert.equal(r.run('review', 'pass', A, '--blind', '1/1').code, 1);
  r.ok('review', 'pass', A, '--blind', `${n - 1}/${n}`, '--note', '改過一題');
  r.pass(B);
  const saved = JSON.parse(fs.readFileSync(path.join(r.repo, 'tutor/reviews/02-data-structures.json'), 'utf8'));
  assert.deepEqual(Object.keys(saved), ['01-intrusive-list', '02-hlist']);
  const { hash, date, ...rest } = saved['01-intrusive-list'];
  assert.match(hash, /^[0-9a-f]{16}$/); assert.match(date, /^\d{4}-\d\d-\d\d$/);
  assert.deepEqual(rest, { blind: `${n - 1}/${n}`, note: '改過一題' });
  r.edit(B, b => { b.sections[0].confirm[0].q = '長'.repeat(111); });
  assert.match(r.run('review', 'pass', B, '--blind', `${r.total(B)}/${r.total(B)}`).out, /111 字/);
  assert.match(r.ok('review', 'status'), /合計：缺題庫 2、未審 0、審過但題庫後來改了 1、通過 1/);
});

test('check.js：全部審過又注入才算通過，否則列為待辦', t => {
  const r = rig(t);
  let x = r.run('check', '2');
  assert.equal(x.code, 1); assert.match(x.out, /未審 2[\s\S]*0 個錯誤，2 回待辦/);
  r.pass(A); r.pass(B);
  assert.match(r.run('check', '2').out, /頁面還沒有題目/);
  r.ok('inject');
  assert.match(r.ok('check', '2'), /全部通過/);
  assert.match(r.run('check').out, /共 4 回：通過 2、未審 0、審過但題庫後來改了 0、缺題庫 2\n0 個錯誤，2 回待辦/);
  fs.appendFileSync(path.join(r.dst, 'index.html'), ' ');
  assert.match(r.run('check').out, /codestory\/index\.html：進度目錄不是最新的/);
  fs.writeFileSync(path.join(r.repo, 'tutor/bank', `${A}.json`), '{壞掉');
  assert.match(r.run('check', '2').out, /讀不出來/);
});

test('checkById 會抓到 page 寫錯', t => {
  const r = rig(t);
  r.edit(A, b => { b.page = `codestory/${B}.html`; });
  assert.match(checkById(A, r.repo).join(), /page：應該是/);
});

test('lintBank：好題庫沒有訊息，每條規則都抓得到', () => {
  const fresh = () => ({ id: A, ...goodBank(A) });
  assert.deepEqual(lintBank(fresh()), []);
  const q = b => b.sections[0].confirm[0], wrong = b => q(b).options.find(o => !o.correct);
  const all = b => b.sections.flatMap(s => s.confirm);
  const move = (x, k) => { const i = x.options.findIndex(o => o.correct); [x.options[i], x.options[k]] = [x.options[k], x.options[i]]; };
  const cases = [
    [b => { q(b).q = '字'.repeat(111); }, /第 1 節 確認 1（s1-c1）：題幹 111 字/],
    [b => { b.sections[0].probe.options[0].text = '字'.repeat(39); }, /探底（s1-probe） 選項 A：39 字/],
    [b => { b.sections[0].probe.options.splice(1, 1); }, /探底.*有 3 個選項/],
    [b => { b.sections[0].probe.options[3].text = '不知道'; }, /最後一個選項要是「不確定」/],
    [b => { q(b).options.pop(); }, /確認 1.*有 3 個選項/],
    [b => { wrong(b).misconception = '誤以為'; }, /misconception 要用「以為」或「把」開頭/],
    [b => { q(b).q = '執行緒 A 拿著鎖'; }, /「執行緒 A」會和選項字母撞名/],
    [b => { q(b).options[1].text = 'A 和 B 都在等'; }, /「A 和 B」/],
    [b => { b.sections[0].reteach = '`task B` 先跑'; }, /第 1 節 reteach：「task B」/],
    [b => { all(b).forEach((x, i) => move(x, i % 3 ? 1 : i % 4)); }, /題的答案在 B（/],
    [b => { all(b).forEach((x, i) => move(x, i % 2)); }, /只用到 A、B/],
    [b => { all(b).forEach(x => { x.options.find(o => o.correct).text += '，而且比較長'; }); }, /唯一最長/],
  ];
  assert.ok(all(fresh()).length >= 6);
  for (const [mut, re] of cases) { const b = fresh(); mut(b); assert.match(lintBank(b).join('\n'), re); }
  // 不該誤報的：反引號不算字數、本來就有的名稱、混合開頭
  const b = fresh();
  q(b).q = `${'字'.repeat(110)}\`\``;
  q(b).options[0].text = 'process D 狀態'; q(b).options[1].text = '用 C 語言寫'; q(b).options[2].text = 'CPU 0 的 B+ tree';
  wrong(b).misconception = '`把`它當成別的';
  assert.deepEqual(lintBank(b).filter(e => !/最長/.test(e)), []);
});
