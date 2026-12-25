'use strict';
// 三頁共用的地圖：由上往下排，連線都是垂直線。
// KASAN 紀錄和 quarantine → 物件 → module 和全域指標 → shadow → 回報。
// module 和全域指標中間留一條空道給 物件 → shadow；空道要比標籤「標記」寬。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。高度不要再加：1200×900 的首屏要看得到下面的資料表。
module.exports = {
  legend: { arrow: '箭頭 = 由誰發起；「標記、記錄、扣住」是 KASAN 程式替物件做的' },
  boxes: [
    { id: 'meta', label: 'KASAN 紀錄', kind: 'struct', at: [0, 0], span: [2.65, 1.45], fields: [['', 'alloc_track', 'at'], ['', 'free_track', 'ft']] },
    { id: 'qua', label: 'quarantine', kind: 'mem', at: [2.75, 0], span: [1.95, 1.45], fields: [['', '佇列', 'q']] },
    { id: 'obj', label: 'note 物件（kmalloc-64）', kind: 'mem', at: [0, 2.1], span: [4.7, 2.2], fields: [['+0', 'node', 'o0'], ['+16', 'text', 'o16'], ['+24', 'opens', 'o24'], ['+28', 'name', 'o28']] },
    { id: 'mod', label: 'notes module', kind: 'code', at: [0, 4.95], span: [1.95, 0.95], value: true },
    { id: 'glob', label: '全域指標', kind: 'struct', at: [2.75, 4.95], span: [1.95, 0.95], fields: [['', 'last', 'last']] },
    { id: 'sh', label: 'shadow（1 格管 8 bytes）', kind: 'mem', at: [0, 6.55], span: [4.7, 1.82], fields: [['[0]', '+0', 's0'], ['[3]', '+24', 's3'], ['[6]', '+48', 's6']] },
    { id: 'rep', label: '回報', kind: 'struct', at: [0, 9.02], span: [4.7, 1.45], fields: [['', '類型', 'bt'], ['', '位置', 'loc']] },
  ],
  links: [
    { id: 'call', verb: '配置／釋放／讀', from: 'mod', to: 'obj', kind: 'call', label: '' },
    { id: 'ptr', verb: '指向', from: 'glob', to: 'obj', kind: 'mem-r', label: '指向' },
    { id: 'chk', from: 'mod', to: 'sh', kind: 'mem-r', label: '檢查' },
    { id: 'poison', from: 'obj', to: 'sh', kind: 'mem-w', label: '標記' },
    { id: 'rec', from: 'obj', to: 'meta', kind: 'mem-w', label: '記錄' },
    { id: 'hold', from: 'obj', to: 'qua', kind: 'mem-w', label: '扣住' },
    { id: 'fill', from: 'rep', to: 'sh', kind: 'mem-r', label: '判讀' },
  ],
};
