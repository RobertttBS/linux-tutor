'use strict';
const path = require('path');
const { trace, stepOf, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'fork 與 copy-on-write：角色', variant: VARIANT, scale: '一張頁；值是示意',
  gist: '兩個行程各有自己的翻譯表，表裡可以指向同一張實體頁。' });
T.panel({ id: 'map', type: 'diagram', title: '誰在哪裡', layout: require('./layout') });
const v = { p: '執行中', k: '—', c: '執行中', 't0.e': '沒有', 't1.e': '沒有', 'pt0.pfn': 'F1', 'pt0.w': '否', 'pt1.pfn': 'F1', 'pt1.w': '否',
  'f1.map': '2', 'f1.ref': '2', 'f1.ex': '0', 'f1.data': 'A', 'f2.map': '—', 'f2.ref': '—', 'f2.ex': '—', 'f2.data': '—' };
const s = (short, simple, text, hl, o = {}) => T.step(null, text, { exec: 'concept', short, simple, ...o, P: { map: { values: { ...v }, ...hl } } });
s('翻譯表', '每個行程有自己的翻譯表。', '一條翻譯叫 <b>PTE</b>（page table entry）：虛擬頁 → 實體頁框號，加上權限。', { focus: ['pt0', 'pt1'] });
s('頁框', '實體記憶體切成固定大小的格子。', '這裡叫 F1。kernel 替每一格記帳：<b>mapcount</b>（幾個 PTE 指著它）、<b>refcount</b>（幾方還需要它活著）。', { focus: ['f1.map', 'f1.ref'] });
s('獨佔旗標', '另外有一個記號：這格是不是只屬於一方。', '<code>PageAnonExclusive</code>。是 1 就能直接寫；<code>fork</code> 時清成 0。', { focus: ['f1.ex'] });
v['t0.e'] = 'F1 唯讀'; v['t1.e'] = 'F1 唯讀';
s('TLB', '硬體把用過的翻譯快取起來。', '快取叫 <b>TLB</b>。CPU 用的是快取內容，所以改 PTE 之後要叫它丟掉舊的。', { active: ['u0', 'u1'], focus: ['t0', 't1'] });
s('fault', '寫到唯讀的頁，硬體會叫 kernel 來處理。', '這叫 <b>page fault</b>。kernel 可以換一張頁、改權限，再讓同一條指令重跑。', { active: ['cf'], focus: ['k'] });
s('想一想 1', '兩邊都唯讀時，讀取會不會出事？', '看兩份 PTE 和兩個 TLB。', { focus: ['pt0.w', 'pt1.w'] }, { ask: '子行程讀這一頁，會 fault 嗎？', answer: '不會。PTE 有效且可讀；唯讀只擋寫入。' });
s('想一想 2', '改了翻譯表，快取會自己更新嗎？', '看 PTE 和 TLB 之間有沒有直接的箭頭。', { active: ['i0'], focus: ['t0.e'] }, { ask: 'kernel 把 PTE 改成唯讀，CPU 馬上照新的做嗎？', answer: '不保證。地圖上要靠 kernel 送「失效」那條線，TLB 才會丟掉舊翻譯。', link: { href: stepOf(path.join(__dirname, 'overview.html'), '複製帳本'), label: '看整條路' } });
T.emit(path.join(__dirname, 'intro.html'));
