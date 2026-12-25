'use strict';
const path = require('path');
const { trace, stepOf, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'timer wheel：先建立畫面',
  gist: '越遠的逾時放在越粗的格子，放進去就不再搬動。',
  variant: VARIANT, scale: '概念頁，沒有數值。', notes: ['細節和實測在 code-story Ch16 第 3 回。'] });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const P = (focus, active = []) => ({ map: { focus, active, values: {} } });
T.step(null, '使用者把 <code>struct timer_list</code> 嵌在自己的結構裡，用 <code>mod_timer()</code> 指定到期的 <code>jiffies</code>。', { exec: 'concept', short: '使用者', simple: '先說好多久以後叫我。', P: P(['caller']) });
T.step(null, '每顆 CPU 有自己的 wheel：分 9 層，每層 64 格。一格是一條串列，另有一張 bitmap 記哪些格有東西。', { exec: 'concept', short: 'wheel', simple: '一排排的格子，分近和遠。', P: P(['wheel']) });
T.step(null, '格號只由「距離現在多遠」決定。第 n 層一格代表 <code>8ⁿ</code> 個 jiffies。', { exec: 'concept', short: '選格', simple: '越遠的格子越粗。', ask: '一支 10 秒後和一支 10.1 秒後的逾時，會分開放嗎？', answer: '通常不會。10 秒在第 2 層，一格是 64 jiffies（HZ=250 時 256 ms），兩者多半在同一格。', P: P(['idx', 'wheel'], ['add', 'put']) });
T.step(null, '每個 tick 只比較一次「最早的到期點到了沒」。到了才舉起 softirq。', { exec: 'concept', short: 'tick', simple: '鬧鐘響了才起來看。', P: P(['tick'], ['raise']) });
T.step(null, 'softirq 把到期的整格摘下，逐支呼叫 callback。上層的 timer 不往下層搬。', { exec: 'concept', short: '到期', simple: '時間到就整格拿出來做。', link: { href: stepOf(path.join(__dirname, 'wheel.html'), '排 A'), label: '下一頁：逐步看一次' }, P: P(['run', 'cb'], ['take', 'fire']) });
T.emit(path.join(__dirname, 'intro.html'));
