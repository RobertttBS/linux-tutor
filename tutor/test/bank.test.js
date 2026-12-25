'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { REPO, loadPage, sectionText, pointTarget } = require('../lib/page');
const { listBanks, loadBank, checkBank } = require('../lib/bank');
const { withBank, without, pageState } = require('../inject');

const ID = '05-sched/05-mq-best';
const fresh = () => { const b = structuredClone(loadBank(ID)); return { b, p: loadPage(b.page) }; };

test('每份題庫都通過檢查', () => {
  for (const id of listBanks()) { const b = loadBank(id); assert.deepEqual(checkBank(b, loadPage(b.page)), []); }
});

test('檢查會抓到壞掉的題庫', () => {
  const cases = [
    [b => { b.sections[0].confirm[0].evidence = ['教材沒有這句話']; }, /找不到依據/],
    [b => { b.sections[1].confirm[0].options[0].correct = true; }, /剛好 1 個/],
    [b => { delete b.sections[2].confirm[1].options[0].misconception; }, /缺 misconception/],
    [b => { b.sections[3].title = '改過的標題'; }, /標題對不上/],
    [b => { b.sections[0].confirm.pop(); }, /剛好 2 題/],
    [b => { b.sections[0].probe.options[1].level = 'unsure'; }, /solid/],
  ];
  for (const [mut, re] of cases) { const { b, p } = fresh(); mut(b); assert.match(checkBank(b, p).join('\n'), re); }
});

test('加題庫可以重複執行，也能完全還原', () => {
  const b = loadBank(ID), clean = without(fs.readFileSync(path.join(REPO, b.page), 'utf8'));
  const once = withBank(clean, b);
  assert.equal(withBank(once, b), once);
  assert.equal(without(once), clean);
  assert.equal(once.match(/tutor:begin/g).length, 1);
});

test('頁面裡的題庫是最新的，而且沒有夾帶會提早結束 script 的字', () => {
  assert.equal(pageState(ID), 'current');
  const b = structuredClone(loadBank(ID)); b.sections[0].reteach = '</script><b>x';
  assert.ok(!withBank('<body>\n</body>', b).includes('</script><b>'));
});

test('圖表轉成文字時，指標指向、結構名稱、間隔說明和程式碼標題都在', () => {
  const t = sectionText({ title: 'x', blocks: [
    { type: 'fig', fig: { type: 'queue', slots: [{ id: 'a', label: '甲' }, { id: 'b', label: '乙' }], ptrs: [{ label: '先讀', at: 0 }, { label: '最後讀', at: 1 }] } },
    { type: 'fig', fig: { type: 'memory', regions: [{ id: 'r1', label: 'stack' }, { id: 'r2', label: 'heap' }], ptrs: [{ label: 'SP', at: 'r1:end' }], spans: [{ label: '全部', from: 'r1', to: 'r2' }] } },
    { type: 'fig', fig: { type: 'struct', structs: [{ name: '之前', fields: [{ name: 'n', val: '1' }, { gap: '共 48 B' }] }] } },
    { type: 'code', file: 'k.c', title: 'foo（節錄）', lines: [{ n: 1, t: 'int x;' }] },
  ] });
  for (const s of ['先讀（指向 甲）', '最後讀（指向 乙）', 'SP（指向 stack 的結尾）', '全部（範圍 stack 到 heap）', '〈之前〉', '共 48 B', 'k.c（foo（節錄））']) assert.ok(t.includes(s), s);
});

// 出題和「講到哪裡、標到哪裡」都靠這兩個函式，88 回都要能用
test('全部頁面的每一節都能轉成文字，每個有內容的區塊都能標示', () => {
  const root = path.join(REPO, 'codestory');
  let n = 0;
  for (const c of fs.readdirSync(root)) {
    if (!fs.statSync(path.join(root, c)).isDirectory()) continue;
    for (const f of fs.readdirSync(path.join(root, c)).filter(x => /^\d\d-.*\.html$/.test(x))) {
      loadPage(`codestory/${c}/${f}`).sections.forEach((s, i) => {
        n++;
        const at = `${c}/${f} 第 ${i + 1} 節`;
        assert.ok(!/\[object |\bNaN\b/.test(sectionText(s)), at);
        s.blocks.forEach((b, k) => assert.ok(pointTarget(s, k + 1), `${at} 區塊 ${k + 1}`));
      });
    }
  }
  assert.ok(n >= 356, `只看到 ${n} 節`);
});
