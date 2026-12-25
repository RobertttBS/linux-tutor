#!/usr/bin/env node
// 把題庫加進 code-story 建置好的頁面。可以重複執行；--remove 會完全還原。
'use strict';
const fs = require('fs');
const path = require('path');
const { REPO } = require('./lib/page');
const { listBanks, loadBank, checkById } = require('./lib/bank');

const BEGIN = '<!-- tutor:begin（由 tutor/inject.js 產生，不要手改） -->';
const END = '<!-- tutor:end -->';
const RE = /<!-- tutor:begin[^\n]*-->\n[\s\S]*?<!-- tutor:end -->\n/;

// JSON 放進 <script> 時，要擋掉 </script> 和 <!--
const safeJson = o => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

function block(bank) {
  const up = '../'.repeat(bank.page.split('/').length - 1);
  const data = { id: bank.id, sections: bank.sections.map(({ n, title, probe, confirm, reteach, deeper }) => ({ n, title, probe: slim(probe), confirm: confirm.map(slim), reteach, deeper })) };
  return `${BEGIN}
<link rel="stylesheet" href="${up}tutor/web/quiz.css">
<script>window.TUTOR_BANK = ${safeJson(data)};</script>
<script src="${up}tutor/web/quiz.js" data-root="${up}"></script>
${END}
`;
}
const slim = ({ evidence, ...q }) => q;

const without = html => html.replace(RE, '');
function withBank(html, bank) {
  const clean = without(html);
  const i = clean.lastIndexOf('</body>');
  if (i < 0) throw new Error(`${bank.page} 沒有 </body>`);
  return clean.slice(0, i) + block(bank) + clean.slice(i);
}

function pageState(id, repo = REPO) {
  const bank = loadBank(id, repo);
  const html = fs.readFileSync(path.join(repo, bank.page), 'utf8');
  if (!RE.test(html)) return 'missing';
  return withBank(html, bank) === html ? 'current' : 'stale';
}

function main(args) {
  const remove = args.includes('--remove');
  let fail = 0;
  for (const id of listBanks()) {
    const bank = loadBank(id);
    const file = path.join(REPO, bank.page);
    const html = fs.readFileSync(file, 'utf8');
    if (!remove) {
      const err = checkById(id);
      if (err.length) { err.forEach(e => console.error(`  錯誤 ${e}`)); console.error(`✗ ${id} 沒有寫入`); fail++; continue; }
    }
    const next = remove ? without(html) : withBank(html, bank);
    if (next !== html) fs.writeFileSync(file, next);
    console.log(`✓ ${bank.page} ${next === html ? '沒有變動' : remove ? '已還原' : '已更新'}`);
  }
  process.exitCode = fail ? 1 : 0;
}

if (require.main === module) main(process.argv.slice(2));
module.exports = { withBank, without, pageState, block };
