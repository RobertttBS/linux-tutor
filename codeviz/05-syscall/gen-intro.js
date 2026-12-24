'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: '系統呼叫：誰做事，狀態放哪裡',
  gist: '使用者程式不能直接進 kernel，只能經由 CPU 提供的固定入口。', variant: VARIANT, scale: '概念圖' });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const c = (short, simple, text, map, o) => T.step(null, text, { exec: 'concept', short, simple, ...o, P: { map } });
c('兩種權限', '使用者程式和 kernel 用不同的權限執行。', 'arm64 的使用者程式在 EL0，kernel 在 EL1。EL0 不能直接呼叫 kernel 函式。', { focus: ['user'] });
c('固定入口', '要進 kernel，只能從 CPU 規定的入口進去。', '<code>svc</code> 指令觸發例外。CPU 跳到 <code>VBAR_EL1</code> 指向的向量表。位址由 kernel 事先設定，使用者改不了。', { active: ['svc', 'jump'], focus: ['cpu', 'vec'] });
c('存現場', '進來後先把使用者的暫存器抄下來。', '每個任務有自己的 kernel stack。抄下來的那塊叫 <code>pt_regs</code>。', { active: ['save'], focus: ['stack'] });
c('查表', '號碼決定要做哪件事。', '系統呼叫號碼放在 <code>x8</code>，kernel 用它查 <code>sys_call_table</code>。', { active: ['look', 'call'], focus: ['table', 'fn'] });
c('不信任指標', '使用者給的位址要用特別的方式讀。', '<code>buf</code> 是使用者填的數字，可能指到任何地方。kernel 用 <code>copy_from_user()</code> 讀它。', { active: ['rd'], focus: ['ubuf'] });
c('考考你 1', '回傳值放在哪裡。', '函式做完了，結果要交給使用者的 <code>x0</code>。', { focus: ['stack'] },
  { ask: 'kernel 是直接把結果寫進 CPU 的 x0 嗎？', answer: '不是。寫進 <code>pt_regs</code> 的 <code>regs[0]</code>，返回時還原暫存器才載入 CPU。' });
c('考考你 2', '下一頁看完整路徑。', '回程資訊存在 <code>pt_regs</code> 裡，kernel 可以改它。', { focus: ['stack'] },
  { ask: 'signal handler 怎麼「插隊」執行？', answer: '返回前改 <code>pt_regs</code> 的 pc 和 sp。<code>eret</code> 就回到 handler，不是原本的位置。', link: { href: 'overview.html', label: '下一頁：完整路徑' } });
T.emit(path.join(__dirname, 'intro.html'));
