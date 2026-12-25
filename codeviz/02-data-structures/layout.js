'use strict';
// 所有頁面共用的地圖：誰寫樹、誰讀樹
// 樹放中間：上面是插入時往下找位置和挑 task，下面是旋轉和摘要 callback。連線都是垂直線。
// 樹的右邊留一條空道給 helper → core，core 左邊留一條給 cb → tree。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。
// pick 貼著 helper、core 貼著樹，長連線的標籤才會落在方塊之間的空白。
module.exports = {
  boxes: [
    { id: 'fair', label: 'fair 排程器（使用者）', kind: 'code', at: [0, 0], span: [4.7, 0.95] },
    { id: 'helper', label: 'rbtree_augmented.h：往下找位置', kind: 'code', at: [0, 1.75], span: [4.7, 0.95] },
    { id: 'pick', label: '挑下一個 task', kind: 'code', at: [0, 2.9], span: [1.9, 0.9] },
    { id: 'tree', label: 'tasks_timeline（記憶體裡的樹）', kind: 'mem', at: [0, 5.5], span: [3.25, 1.1], value: true },
    { id: 'core', label: 'lib/rbtree.c：變色與旋轉', kind: 'code', at: [2, 7.45], span: [2.7, 0.9] },
    { id: 'cb', label: '使用者宣告的摘要 callback', kind: 'code', at: [0, 10.95], span: [4.7, 0.95] },
  ],
  links: [
    { id: 'enq', from: 'fair', to: 'helper', kind: 'call', label: '插入' },
    { id: 'merge', from: 'helper', to: 'tree', kind: 'mem-w', off: 0.72, label: '併摘要、掛節點' },
    { id: 'fix', from: 'helper', to: 'core', kind: 'call', off: 0.67, label: '重新平衡' },
    { id: 'rot', from: 'core', to: 'tree', kind: 'mem-w', off: 0.5, label: '旋轉' },
    { id: 'aug', from: 'core', to: 'cb', kind: 'call', label: 'rotate callback' },
    { id: 'cbw', from: 'cb', to: 'tree', kind: 'mem-w', off: 0.33, label: '修正摘要' },
    { id: 'read', from: 'pick', to: 'tree', kind: 'mem-r', label: '讀摘要剪枝' },
  ],
};
