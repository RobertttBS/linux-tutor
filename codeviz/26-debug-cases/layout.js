'use strict';
// 共用地圖：左邊是案例 module，中間是物件和它的 shadow，右邊是 KASAN 的紀錄與報告
module.exports = {
  boxes: [
    { id: 'mod', label: 'notes module', kind: 'code', at: [0, 0], span: [3, 3.4], value: true },
    { id: 'glob', label: '全域指標', kind: 'struct', at: [0, 4.2], span: [2.5, 2], fields: [['', 'last', 'last']] },
    { id: 'obj', label: 'note 物件（kmalloc-64）', kind: 'mem', at: [4, 0], span: [4, 5], fields: [['+0', 'node', 'o0'], ['+16', 'text', 'o16'], ['+24', 'opens', 'o24'], ['+28', 'name', 'o28']] },
    { id: 'sh', label: 'shadow（1 格管 8 bytes）', kind: 'mem', at: [4, 6], span: [4, 3], fields: [['[0]', '+0', 's0'], ['[3]', '+24', 's3'], ['[6]', '+48', 's6']] },
    { id: 'meta', label: 'KASAN 紀錄', kind: 'struct', at: [9, 0], span: [3, 3], fields: [['', 'alloc_track', 'at'], ['', 'free_track', 'ft']] },
    { id: 'qua', label: 'quarantine', kind: 'mem', at: [9, 3.8], span: [3, 2], fields: [['', '佇列', 'q']] },
    { id: 'rep', label: '回報', kind: 'struct', at: [9, 6.6], span: [3, 3], fields: [['', '類型', 'bt'], ['', '位置', 'loc']] },
  ],
  links: [
    { id: 'call', from: 'mod', to: 'obj', kind: 'mem-w', label: '讀寫', off: 0.2 },
    { id: 'ptr', from: 'glob', to: 'obj', kind: 'mem-r', label: '指向', off: 0.12 },
    { id: 'chk', from: 'mod', to: 'sh', kind: 'mem-r', label: '檢查', route: 'vh', off: 0.94 },
    { id: 'poison', from: 'obj', to: 'sh', kind: 'mem-w', label: '標記' },
    { id: 'rec', from: 'obj', to: 'meta', kind: 'mem-w', label: '記錄', off: 0.2 },
    { id: 'hold', from: 'obj', to: 'qua', kind: 'call', label: '扣住', off: 0.08 },
    { id: 'fill', from: 'sh', to: 'rep', kind: 'call', label: '判讀', off: 0.7 },
  ],
};
