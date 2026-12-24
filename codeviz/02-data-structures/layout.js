'use strict';
// 所有頁面共用的地圖：誰寫樹、誰讀樹
module.exports = {
  boxes: [
    { id: 'fair', label: 'fair 排程器（使用者）', kind: 'code', at: [0, 0], span: [4, 2] },
    { id: 'helper', label: 'rbtree_augmented.h：往下找位置', kind: 'code', at: [4, 0], span: [4, 2] },
    { id: 'core', label: 'lib/rbtree.c：變色與旋轉', kind: 'code', at: [8, 0], span: [4, 2] },
    { id: 'tree', label: 'tasks_timeline（記憶體裡的樹）', kind: 'mem', at: [4, 3.5], span: [4, 2], value: true },
    { id: 'cb', label: '使用者宣告的摘要 callback', kind: 'code', at: [8, 3.5], span: [4, 2] },
    { id: 'pick', label: '挑下一個 task', kind: 'code', at: [0, 3.5], span: [4, 2] },
  ],
  links: [
    { id: 'enq', from: 'fair', to: 'helper', kind: 'call', label: '插入' },
    { id: 'merge', from: 'helper', to: 'tree', kind: 'mem-w', label: '併摘要、掛節點' },
    { id: 'fix', from: 'helper', to: 'core', kind: 'call', label: '重新平衡' },
    { id: 'rot', from: 'core', to: 'tree', kind: 'mem-w', label: '旋轉' },
    { id: 'aug', from: 'core', to: 'cb', kind: 'call', label: 'rotate callback' },
    { id: 'cbw', from: 'cb', to: 'tree', kind: 'mem-w', label: '修正摘要' },
    { id: 'read', from: 'pick', to: 'tree', kind: 'mem-r', label: '讀摘要剪枝' },
  ],
};
