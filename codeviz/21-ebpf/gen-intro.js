'use strict';
const path = require('path');
const { trace, stepOf, VARIANT } = require('./project.js');
const T = trace({
  kind: 'intro',
  title: 'eBPF 的角色',
  gist: '使用者交一支小程式給 kernel，kernel 先證明它安全，才讓它在 kernel 裡跑。',
  variant: VARIANT,
  scale: '方塊裡的值是示意。',
  up: { href: '../../codestory/21-ebpf/index.html', label: '回 Ch21 故事' },
});
T.panel({ id: 'map', type: 'diagram', title: '誰在誰那裡', layout: require('./layout') });
const step = (text, o) => T.step(null, text, { exec: 'concept', short: o.short, simple: o.simple, ask: o.ask, answer: o.answer, link: o.link,
  P: { map: { active: o.links || [], focus: o.focus || [], values: o.v || {} } } });
step('使用者端的 loader（通常用 libbpf）拿到編譯好的 bytecode，透過 <code>bpf()</code> 交給 kernel。', { short: 'loader', simple: '使用者把程式交進 kernel。', links: ['call'], focus: ['libbpf'] });
step('kernel 保存自己的一份指令。', { short: '指令', simple: 'kernel 留一份自己的副本。', links: ['copy'], focus: ['insns'] });
step('verifier 不執行程式。它維護一份「每個暫存器是什麼」的描述，照指令更新。', { short: 'verifier', simple: '檢查器只追蹤每個值是什麼。', links: ['upd'], focus: ['ver', 'cur'] });
step('遇到分支，一條先走，另一條記在 stack。', { short: '分支', simple: '每一條路都要走到。', links: ['push'], focus: ['todo'] });
step('在會合點存下狀態。之後到同一點、而且被舊狀態蓋住，就不重走。', { short: '修剪', simple: '走過的就不重走。', links: ['look'], focus: ['seen'] });
step('通過後改寫指令並 JIT。之後執行時不再檢查。', { short: 'JIT', simple: '驗完才翻成機器碼。', links: ['emit'], focus: ['rew', 'image'] });
step('使用者拿到 fd。掛到掛載點後，事件發生時 kernel 直接呼叫那段機器碼。', { short: 'fd', simple: '使用者拿到一個握把。', links: ['ret'], focus: ['fd'] });
step('想一想。', { short: '問 1', simple: '檢查什麼時候付成本。',
  ask: '程式每處理一個封包，verifier 要跑幾次？', answer: '0 次。verifier 只在載入時跑一次；JIT 後的碼直接執行。' });
step('再想一想。', { short: '問 2', simple: '安全的程式也可能被拒絕。', link: { href: stepOf(path.join(__dirname, 'overview.html'), '複製指令'), label: '看完整路徑' },
  ask: '一支程式實際上永遠不會越界，verifier 一定接受嗎？', answer: '不一定。它只接受自己證得出來的；描述寧可寬，寬到證不出來就拒絕。' });
T.emit('intro.html');
