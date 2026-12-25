'use strict';
// 共用地圖：由上往下排，連線都是垂直線。
// 鎖字在中間，CPU0、CPU1 從上面碰它，CPU2、CPU3 從下面碰它；最下面是排隊用的 per-CPU 節點。
// CPU2 的節點左右各留一條空道：左邊給 CPU2 → CPU3 的節點（交棒），右邊給 CPU3 → 自己的節點。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。
module.exports = {
  boxes: [
    { id: 'c0', label: 'CPU0', kind: 'code', at: [0, 0], span: [2.25, 0.95], value: true },
    { id: 'c1', label: 'CPU1', kind: 'code', at: [2.45, 0], span: [2.25, 0.95], value: true },
    { id: 'lk', label: '鎖字 qspinlock（32 bit）', kind: 'struct', at: [0, 1.85], span: [4.7, 1.97], fields: [['16-31', 'tail', 'tail'], ['8-15', 'pending', 'pend'], ['0-7', 'locked', 'locked']] },
    { id: 'c2', label: 'CPU2', kind: 'code', at: [0, 4.72], span: [2.25, 0.95], value: true },
    { id: 'c3', label: 'CPU3', kind: 'code', at: [2.45, 4.72], span: [2.25, 0.95], value: true },
    { id: 'n2', label: 'CPU2 的 qnodes[0]', kind: 'struct', at: [0.65, 6.57], span: [2.5, 1.53], fields: [['', 'locked', 'l'], ['', 'next', 'next']] },
    { id: 'n3', label: 'CPU3 的 qnodes[0]', kind: 'struct', at: [0, 8.65], span: [4.7, 1.53], fields: [['', 'locked', 'l'], ['', 'next', 'next']] },
  ],
  links: [
    { id: 'w0', from: 'c0', to: 'lk', kind: 'mem-w', label: '寫鎖字' },
    { id: 'w1', from: 'c1', to: 'lk', kind: 'mem-w', label: '寫鎖字', off: 0.3 },
    { id: 'r1', from: 'c1', to: 'lk', kind: 'mem-r', label: '等 locked', off: 0.7 },
    { id: 'w2', from: 'c2', to: 'lk', kind: 'mem-w', label: '寫鎖字', off: 0.3 },
    { id: 'r2', from: 'c2', to: 'lk', kind: 'mem-r', label: '盯鎖字', off: 0.7 },
    { id: 'w3', from: 'c3', to: 'lk', kind: 'mem-w', label: '寫鎖字', off: 0.3 },
    { id: 'r3', from: 'c3', to: 'lk', kind: 'mem-r', label: '盯鎖字', off: 0.7 },
    { id: 'link', from: 'c3', to: 'n2', kind: 'mem-w', label: '接 next' },
    { id: 'spin3', from: 'c3', to: 'n3', kind: 'mem-r', label: '盯自己', off: 0.75 },
    { id: 'hand', from: 'c2', to: 'n3', kind: 'mem-w', label: '交棒', off: 0.14 },
  ],
};
