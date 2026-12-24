'use strict';
// 共用地圖：上排四顆 CPU，中間是 4 位元組的鎖字，下排是排隊用的 per-CPU 節點
module.exports = {
  boxes: [
    { id: 'c0', label: 'CPU0', kind: 'code', at: [0, 0], span: [2.7, 1.8], value: true },
    { id: 'c1', label: 'CPU1', kind: 'code', at: [3.1, 0], span: [2.7, 1.8], value: true },
    { id: 'c2', label: 'CPU2', kind: 'code', at: [6.2, 0], span: [2.7, 1.8], value: true },
    { id: 'c3', label: 'CPU3', kind: 'code', at: [9.3, 0], span: [2.7, 1.8], value: true },
    { id: 'lk', label: '鎖字 qspinlock（32 bit）', kind: 'struct', at: [0, 3.6], span: [5.8, 2.8], fields: [['16-31', 'tail', 'tail'], ['8-15', 'pending', 'pend'], ['0-7', 'locked', 'locked']] },
    { id: 'n2', label: 'CPU2 的 qnodes[0]', kind: 'struct', at: [6, 7.6], span: [2.7, 2.2], fields: [['', 'locked', 'l'], ['', 'next', 'next']] },
    { id: 'n3', label: 'CPU3 的 qnodes[0]', kind: 'struct', at: [9.6, 7.6], span: [2.4, 2.2], fields: [['', 'locked', 'l'], ['', 'next', 'next']] },
  ],
  links: [
    { id: 'w0', from: 'c0', to: 'lk', kind: 'mem-w', label: '寫鎖字' },
    { id: 'w1', from: 'c1', to: 'lk', kind: 'mem-w', label: '寫鎖字' },
    { id: 'r1', from: 'c1', to: 'lk', kind: 'mem-r', label: '等 locked', off: 0.8 },
    { id: 'w2', from: 'c2', to: 'lk', kind: 'mem-w', label: '寫鎖字', route: 'vh', off: 0.3, offTo: 0.35 },
    { id: 'r2', from: 'c2', to: 'lk', kind: 'mem-r', label: '盯鎖字', route: 'vh', off: 0.6, offTo: 0.35 },
    { id: 'w3', from: 'c3', to: 'lk', kind: 'mem-w', label: '寫鎖字', route: 'vh', off: 0.5, offTo: 0.75 },
    { id: 'link', from: 'c3', to: 'n2', kind: 'mem-w', label: '接 next', route: 'vh', off: 0.02, offTo: 0.5 },
    { id: 'spin3', from: 'c3', to: 'n3', kind: 'mem-r', label: '盯自己', off: 0.8 },
    { id: 'hand', from: 'c2', to: 'n3', kind: 'mem-w', label: '交棒', route: 'vh', off: 0.97, offTo: 0.3 },
  ],
};
