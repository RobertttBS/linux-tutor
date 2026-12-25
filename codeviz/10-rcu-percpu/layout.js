'use strict';
// 共用地圖：上排是寫者和兩種讀者，往下是串列 → 寬限期 → 等著回收的舊節點。連線都是垂直線。
// 串列左邊留一條空道給 寫者 → 舊節點，右邊留一條給 舊讀者 → 寬限期。
// 會同時亮的方塊（old／new、gp／cb）合計不超過 4.75 欄，390px 才看得到全部。
// 高度也要省：detail 頁下面還有串列圖，太高會被底部的播放列蓋住。
module.exports = {
  boxes: [
    { id: 'writer', label: '寫者（拿 spinlock）', kind: 'code', at: [0.6, 0], span: [2.6, 0.95] },
    { id: 'new', label: '新讀者', kind: 'code', at: [3.3, 0], span: [1.95, 0.95], value: true },
    { id: 'old', label: '舊讀者', kind: 'code', at: [5.4, 0], span: [2.2, 0.95], value: true },
    { id: 'list', label: '受 RCU 保護的串列', kind: 'mem', at: [2.55, 1.62], span: [3.15, 0.95], value: true },
    { id: 'gp', label: '寬限期', kind: 'struct', at: [3.6, 2.92], span: [2.4, 1.05], fields: [['', '狀態', 'st']] },
    { id: 'cb', label: '等著回收的舊節點', kind: 'mem', at: [2.1, 4.57], span: [2.7, 0.95], value: true },
  ],
  links: [
    { id: 'upd', from: 'writer', to: 'list', kind: 'mem-w', label: '改指標' },
    { id: 'rdo', from: 'old', to: 'list', kind: 'mem-r', label: '走訪' },
    { id: 'rdn', from: 'new', to: 'list', kind: 'mem-r', label: '走訪' },
    { id: 'queue', from: 'writer', to: 'cb', kind: 'mem-w', label: 'kfree_rcu', off: 0.23 },
    { id: 'qs', from: 'old', to: 'gp', kind: 'signal', label: '離開', off: 0.75 },
    { id: 'free', from: 'gp', to: 'cb', kind: 'signal', label: '可以釋放' },
  ],
};
