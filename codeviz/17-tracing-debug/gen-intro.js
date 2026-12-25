'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'kprobe 的六個角色',
  gist: 'kernel 程式不能直接插一段進去，只能換掉一條指令，讓處理器自己跳出來。',
  variant: VARIANT, scale: '概念頁' });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const s = (short, simple, text, hl, o = {}) => T.step(null, text, { exec: 'concept', short, simple, ...o, P: { map: hl } });
s('被探的指令', '每條指令固定佔四個位元組，可以整條換掉。', 'kernel 程式碼是唯讀的。換指令要透過另一個可寫的映射。', { focus: ['text'] });
s('斷點', '斷點是一條會讓處理器跳出來的指令。', 'arm64 是 <code>brk #imm</code>。立即數用來分辨是誰放的。', { focus: ['text.i1', 'exc'], active: ['patch'] });
s('slot', '被換掉的指令搬到別處執行。', '原地已經放了斷點，原指令要有地方跑。這就是 out-of-line。', { focus: ['slot'], active: ['fill'] });
s('例外框', '跳出來時，回去的位置存在記憶體裡，可以改。', '改例外框的 pc，返回時就去別的地方。', { focus: ['cpu'], active: ['setpc'] });
s('每 CPU 狀態', '每顆處理器各自記著正在處理哪一根探針。', '<code>current_kprobe</code> 與 <code>kprobe_status</code>。所以中途不能換 CPU。', { focus: ['kcb'], active: ['state'] });
s('你的函式', '你寫的函式在例外裡被呼叫。', '不可睡眠，盡量不印訊息。', { focus: ['user'], active: ['call'] });
s('自我檢查', '原地只放得下一條指令。', '整套機制都從這個限制推出來。', { focus: ['text', 'slot'] },
  { ask: '一次命中需要幾次例外？（原指令用 slot 執行時）', answer: '兩次：原地的 <code>brk</code> 一次，slot 後面的 <code>brk</code> 一次。', link: { href: 'overview.html', label: '下一頁：整條路徑' } });
T.emit(path.join(__dirname, 'intro.html'));
