'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: '抓 use-after-free 的五個角色',
  gist: '另外開一張小表記哪些位元組能碰，每次讀寫前先查表。',
  variant: VARIANT, scale: '概念頁' });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const s = (short, simple, text, hl, o = {}) => T.step(null, text, { exec: 'concept', short, simple, ...o, P: { map: hl } });
s('物件', '程式向系統要一塊記憶體，用完還回去。', '案例是 <code>struct note</code>，放在 <code>kmalloc-64</code> 的一格。', { focus: ['mod', 'obj'], active: ['call'] });
s('舊指標', '還回去之後，別處可能還留著它的位址。', '全域變數 <code>last</code> 沒有被清掉。這就是 use-after-free 的前提。', { focus: ['glob'], active: ['ptr'] });
s('影子表', '另一張小表記著每一段能不能碰。', 'generic KASAN：8 bytes 對 1 個影子位元組。編譯器在讀寫前插入查表。', { focus: ['sh'], active: ['chk', 'poison'] });
s('經歷紀錄', '配置和釋放時各記一次是誰做的。', '回報的 <code>Allocated by</code>、<code>Freed by</code> 不是事後推理，是當時存的。', { focus: ['meta'], active: ['rec'] });
s('扣住佇列', '剛還回來的記憶體先不借出去。', '延後重用，舊指標才有機會在影子還是「已釋放」時被抓到。', { focus: ['qua'], active: ['hold'] });
s('回報', '查表不過就把手上的資料印出來。', '類型來自影子值，經歷來自紀錄。', { focus: ['rep'], active: ['fill'] },
  { ask: '如果沒有扣住佇列，影子表還抓得到這次讀取嗎？', answer: '重用之後影子又變成可讀，就抓不到了；重用之前仍抓得到。', link: { href: 'overview.html', label: '下一頁：整條路徑' } });
T.emit(path.join(__dirname, 'intro.html'));
