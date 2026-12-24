'use strict';
// 共用地圖：左邊寫者，中間串列，右邊兩個讀者，下面是寬限期與回收
module.exports = {
  boxes: [
    { id: 'writer', label: '寫者（拿 spinlock）', kind: 'code', at: [0, 0], span: [3.6, 1.8] },
    { id: 'list', label: '受 RCU 保護的串列', kind: 'mem', at: [4.4, 0], span: [3.4, 1.8], value: true },
    { id: 'old', label: '舊讀者', kind: 'code', at: [8.6, 0], span: [3.4, 1.8], value: true },
    { id: 'new', label: '新讀者', kind: 'code', at: [8.6, 2.8], span: [3.4, 1.8], value: true },
    { id: 'cb', label: '等著回收的舊節點', kind: 'mem', at: [0, 4.4], span: [3.6, 1.8], value: true },
    { id: 'gp', label: '寬限期', kind: 'struct', at: [4.4, 4.4], span: [3.4, 1.8], fields: [['', '狀態', 'st']] },
  ],
  links: [
    { id: 'upd', from: 'writer', to: 'list', kind: 'mem-w', label: '改指標' },
    { id: 'rdo', from: 'old', to: 'list', kind: 'mem-r', label: '走訪' },
    { id: 'rdn', from: 'new', to: 'list', kind: 'mem-r', label: '走訪', route: 'hv' },
    { id: 'queue', from: 'writer', to: 'cb', kind: 'mem-w', label: 'kfree_rcu' },
    { id: 'qs', from: 'old', to: 'gp', kind: 'signal', label: '離開', route: 'vh', off: 0.9 },
    { id: 'free', from: 'gp', to: 'cb', kind: 'signal', label: '可以釋放' },
  ],
};
