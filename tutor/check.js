#!/usr/bin/env node
// 檢查題庫的格式、依據、出題守則、審題結果，以及頁面裡的題目是不是最新的
//   node tutor/check.js        全部
//   node tutor/check.js 2      只看第 2 章
// 還沒出題或還沒審題列為「待辦」，和「錯誤」分開算；兩者都沒有才回傳 0。
'use strict';
const { STATES, listBanks, loadBank, checkById, lintBank, pageIds, reviewOf } = require('./lib/bank');
const { pageState, scope, staleIndexes } = require('./inject');

function checkLesson(id) {
  const { state } = reviewOf(id);
  let err = [];
  if (state !== 'missing') {
    err = checkById(id);
    // 格式有錯時，守則檢查讀不到需要的欄位
    if (!err.length) err = lintBank(loadBank(id));
  }
  if (state !== 'passed') {
    if (pageState(id) !== 'missing') err.push(`${id}：頁面上還有沒通過審題的題目，請執行 node tutor/inject.js`);
  } else if (!err.length) {
    const st = pageState(id);
    if (st !== 'current') err.push(`${id}：頁面${st === 'missing' ? '還沒有題目' : '裡的題目是舊的'}，請執行 node tutor/inject.js`);
  }
  return { state, err };
}

function main(arg) {
  const only = arg == null ? null : scope({ chapter: arg });
  const ids = only || pageIds();
  const count = { passed: 0, unreviewed: 0, changed: 0, missing: 0 };
  let fail = 0;
  const report = errs => { for (const e of errs) console.error(`  錯誤 ${e}`); fail += errs.length; };
  for (const id of ids) {
    const { state, err } = checkLesson(id);
    count[state]++;
    report(err);
    console.log(`${err.length ? '✗' : state === 'passed' ? '✓' : '－'} ${id}${state === 'passed' ? '' : ` ${STATES[state]}`}`);
  }
  if (!only) report(listBanks().filter(id => !ids.includes(id)).map(id => `${id}：教材裡沒有這一回，題庫的檔名要和頁面相同`));
  try { report(staleIndexes(only && ids[0].split('/')[0]).map(p => `${p}：進度目錄不是最新的，請執行 node tutor/inject.js`)); } catch (e) { report([e.message]); }
  const todo = ids.length - count.passed;
  console.log(`共 ${ids.length} 回：${Object.entries(count).map(([k, n]) => `${STATES[k]} ${n}`).join('、')}`);
  console.log(fail || todo ? `${fail} 個錯誤，${todo} 回待辦` : '全部通過');
  process.exitCode = fail || todo ? 1 : 0;
}

if (require.main === module) { try { main(process.argv[2]); } catch (e) { console.error(e.message); process.exitCode = 1; } }
module.exports = { checkLesson };
