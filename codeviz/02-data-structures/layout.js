'use strict';
// 所有頁面共用的地圖：誰寫樹、誰讀樹
module.exports = {
  // 階梯排列：每個方塊往下寫樹的直線，都不經過別的方塊；右側留白，手機上不用滑就看得到大部分
  boxes: [
    { id: 'fair', label: 'fair 排程器（使用者）', kind: 'code', at: [0, 0], span: [4.2, 1.25] },
    { id: 'helper', label: 'rbtree_augmented.h：往下找位置', kind: 'code', at: [0, 2.3], span: [4.2, 1.25] },
    { id: 'core', label: 'lib/rbtree.c：變色與旋轉', kind: 'code', at: [3.5, 4.6], span: [3.1, 1.25] },
    { id: 'cb', label: '使用者宣告的摘要 callback', kind: 'code', at: [5.7, 6.9], span: [3.2, 1.25] },
    { id: 'pick', label: '挑下一個 task', kind: 'code', at: [0, 6.9], span: [2.4, 1.25] },
    { id: 'tree', label: 'tasks_timeline（記憶體裡的樹）', kind: 'mem', at: [0, 9.2], span: [8.9, 1.5], value: true },
  ],
  links: [
    { id: 'enq', from: 'fair', to: 'helper', kind: 'call', label: '插入' },
    { id: 'merge', from: 'helper', to: 'tree', kind: 'mem-w', off: 0.7, label: '併摘要、掛節點' },
    { id: 'fix', from: 'helper', to: 'core', kind: 'call', label: '重新平衡' },
    { id: 'rot', from: 'core', to: 'tree', kind: 'mem-w', off: 0.36, label: '旋轉' },
    { id: 'aug', from: 'core', to: 'cb', kind: 'call', label: 'rotate callback' },
    { id: 'cbw', from: 'cb', to: 'tree', kind: 'mem-w', label: '修正摘要' },
    { id: 'read', from: 'pick', to: 'tree', kind: 'mem-r', label: '讀摘要剪枝' },
  ],
};
