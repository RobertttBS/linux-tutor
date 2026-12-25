#!/usr/bin/env node
// 檢查題庫格式、依據，以及頁面裡的題庫是不是最新的
'use strict';
const { listBanks, checkById } = require('./lib/bank');
const { pageState } = require('./inject');

let fail = 0;
for (const id of listBanks()) {
  const err = checkById(id);
  const st = pageState(id);
  if (st !== 'current') err.push(`${id}：頁面${st === 'missing' ? '還沒有題庫' : '裡的題庫是舊的'}，請執行 node tutor/inject.js`);
  for (const e of err) console.error(`  錯誤 ${e}`);
  console.log(`${err.length ? '✗' : '✓'} ${id}`);
  fail += err.length;
}
console.log(fail ? `共 ${fail} 個錯誤` : '全部通過');
process.exitCode = fail ? 1 : 0;
