#!/usr/bin/env node
// 審題工具。沒看過出題過程的人先盲答，再核對，最後記下「通過」。
//   node tutor/review.js show 2-1                         只印題目和選項
//   node tutor/review.js grade 2-1 s1-c1=B s1-c2=A …      對答案，並印出核對用的說明。每題確認題都要答，答不出來寫 s1-c1=-
//   node tutor/review.js pass 2-1 --blind 9/10 [--note 文字]   記下審題通過。題庫內容之後一改就失效
//   node tutor/review.js status [2]                       每一回的審題狀態
// 回也可以寫成 02-data-structures/01-intrusive-list。
'use strict';
const { STATES, loadBank, checkById, lintBank, lessonNo, pageIds, resolveLesson, reviewOf, savePass } = require('./lib/bank');
const { scope } = require('./inject');

const KEYS = ['A', 'B', 'C', 'D'];
const USAGE = require('fs').readFileSync(__filename, 'utf8').split('\n').slice(1, 7).map(l => l.replace(/^\/\/ ?/, '')).join('\n');

function bankOf(text) {
  if (!text) throw new Error(USAGE);
  const r = resolveLesson(text);
  if (!r.id) throw new Error(r.error || `「${text}」是一整章，請寫到回，例如 2-1`);
  return loadBank(r.id);
}
const confirms = bank => bank.sections.flatMap(s => s.confirm);

function show(bank) {
  const out = [`${bank.id}　${bank.title}`, `頁面：${bank.page}`];
  for (const s of bank.sections) {
    out.push('', `== 第 ${s.n} 節　${s.title} ==`);
    for (const [kind, q] of [['探底，不計分', s.probe], ['確認 1', s.confirm[0]], ['確認 2', s.confirm[1]]]) {
      out.push('', `[${q.id}]（${kind}）${q.q}`, ...q.options.map((o, i) => `  ${KEYS[i]}. ${o.text}`));
    }
  }
  out.push('', `作答：node tutor/review.js grade ${bank.id} ${confirms(bank).map(q => `${q.id}=?`).join(' ')}`, '把 ? 換成 A、B、C、D；只靠教材答不出來就寫 -');
  console.log(out.join('\n'));
}

function grade(bank, args) {
  const qs = confirms(bank), ans = new Map();
  for (const a of args.flatMap(x => x.split(/[\s,]+/)).filter(Boolean)) {
    const m = a.match(/^([^=]+)=([A-Da-d-])$/), q = m && qs.find(x => x.id === m[1]);
    if (!m) throw new Error(`看不懂「${a}」，請寫成 s1-c1=B；答不出來寫 s1-c1=-`);
    if (!q) throw new Error(`沒有確認題「${m[1]}」。探底題不用作答`);
    if (ans.has(q.id)) throw new Error(`「${q.id}」答了兩次`);
    const key = m[2].toUpperCase();
    if (key !== '-' && KEYS.indexOf(key) >= q.options.length) throw new Error(`「${q.id}」沒有選項 ${key}`);
    ans.set(q.id, key);
  }
  // 先擋下來，才不會只答一題就看到全部答案
  const left = qs.filter(q => !ans.has(q.id)).map(q => q.id);
  if (left.length) throw new Error(`還有 ${left.length} 題沒答：${left.join('、')}。全部答完才會印出答案；答不出來寫 -`);

  const rightKey = q => KEYS[q.options.findIndex(o => o.correct)];
  const wrong = qs.filter(q => ans.get(q.id) !== rightKey(q));
  const out = [`${bank.id}　盲答 ${qs.length - wrong.length}/${qs.length}`, ...qs.map(q => `  ${wrong.includes(q) ? '✗' : '✓'} ${q.id}　你答 ${ans.get(q.id)}，題庫答案 ${rightKey(q)}`)];
  for (const s of bank.sections) {
    out.push('', `== 第 ${s.n} 節　${s.title} ==`, '', `[${s.probe.id}] ${s.probe.q}`);
    s.probe.options.forEach((o, i) => out.push(`  ${KEYS[i]}. ${o.text}（${o.level}）`, `     reply：${o.reply}`));
    s.probe.evidence.forEach(e => out.push(`  evidence：${e}`));
    for (const q of s.confirm) {
      out.push('', `[${q.id}] ${wrong.includes(q) ? '✗' : '✓'} ${q.q}`);
      q.options.forEach((o, i) => out.push(`  ${KEYS[i]}. ${o.text}${o.correct ? '　← 答案' : ''}`, ...(o.misconception ? [`     misconception：${o.misconception}`] : []), `     why：${o.why}`));
      q.evidence.forEach(e => out.push(`  evidence：${e}`));
    }
    out.push('', `reteach：${s.reteach}`, `deeper 問：${s.deeper.q}`, `deeper 答：${s.deeper.a}`);
  }
  console.log(out.join('\n'));
}

function pass(bank, args) {
  const o = {};
  for (let i = 0; i < args.length; i += 2) {
    const k = args[i].replace(/^--/, '');
    if (!['--blind', '--note'].includes(args[i]) || args[i + 1] == null) throw new Error(`看不懂「${args[i]}」。用法：pass <id> --blind 9/10 [--note 文字]`);
    o[k] = args[i + 1];
  }
  const m = String(o.blind ?? '').match(/^(\d+)\/(\d+)$/), total = confirms(bank).length;
  if (!m) throw new Error('要寫盲答結果，例如 --blind 9/10');
  if (+m[2] !== total || +m[1] > total) throw new Error(`這一回有 ${total} 題確認題，盲答結果要寫成 <對>/${total}`);
  savePass(bank.id, { blind: o.blind, note: o.note });
  console.log(`✓ ${bank.id} 審題通過，盲答 ${o.blind}。題庫內容之後一改就要重審`);
}

function status(chapter) {
  const count = {};
  for (const id of chapter ? scope({ chapter }) : pageIds()) {
    const { state, review } = reviewOf(id), { ch, no } = lessonNo(id);
    count[state] = (count[state] || 0) + 1;
    console.log(`${ch}-${no}\t${STATES[state]}${review ? `（盲答 ${review.blind}，${review.date}${review.note ? `，${review.note}` : ''}）` : ''}\t${id}`);
  }
  console.log(`合計：${Object.entries(STATES).map(([k, name]) => `${name} ${count[k] || 0}`).join('、')}`);
}

function main([cmd, id, ...rest]) {
  if (cmd === 'status') return status(id);
  if (!['show', 'grade', 'pass'].includes(cmd)) throw new Error(USAGE);
  const bank = bankOf(id);
  // 格式壞掉的題庫印不出完整的題目，也不能通過
  const err = checkById(bank.id);
  if (cmd === 'pass' && !err.length) err.push(...lintBank(bank));
  if (err.length) throw new Error(`題庫有 ${err.length} 個問題，先修好再${cmd === 'pass' ? '記通過' : '審題'}：\n${err.map(e => `  ${e}`).join('\n')}`);
  if (cmd === 'show') show(bank); else if (cmd === 'grade') grade(bank, rest); else pass(bank, rest);
}

try { main(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exitCode = 1; }
