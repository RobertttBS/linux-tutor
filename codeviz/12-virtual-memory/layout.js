'use strict';
// 三頁共用的地圖：左邊是父行程，右邊是子行程，由上往下排，連線都是垂直線。
// 行程 → TLB → kernel → PTE → 頁框。TLB 和 PTE 都貼著 kernel：上面是要失效的快取，下面是要改的條目。
// 中間留一條空道給 行程 → kernel 和 kernel → 頁框；空道要比標籤「fork / fault」寬。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。
const pte = [['', 'pfn', 'pfn'], ['', '可寫', 'w']];
const frame = [['', 'mapcount', 'map'], ['', 'refcount', 'ref'], ['', 'exclusive', 'ex'], ['', '內容', 'data']];
module.exports = {
  boxes: [
    { id: 'p', label: '父行程（CPU0）', kind: 'code', at: [0, 0], span: [2.3, 0.95], value: true },
    { id: 'c', label: '子行程（CPU1）', kind: 'code', at: [2.4, 0], span: [2.3, 0.95], value: true },
    { id: 't0', label: 'CPU0 的 TLB', kind: 'mem', at: [0, 1.6], span: [1.65, 1], fields: [['', '這頁', 'e']] },
    { id: 't1', label: 'CPU1 的 TLB', kind: 'mem', at: [3.05, 1.6], span: [1.65, 1], fields: [['', '這頁', 'e']] },
    { id: 'k', label: 'kernel fork / fault', kind: 'code', at: [0, 3.25], span: [4.7, 0.95], value: true },
    { id: 'pt0', label: '父的 PTE', kind: 'struct', at: [0, 4.85], span: [1.65, 1.35], fields: pte },
    { id: 'pt1', label: '子的 PTE', kind: 'struct', at: [3.05, 4.85], span: [1.65, 1.35], fields: pte },
    { id: 'f1', label: '頁框 F1', kind: 'struct', at: [0, 6.8], span: [2.3, 2.1], fields: frame },
    { id: 'f2', label: '頁框 F2', kind: 'struct', at: [2.4, 6.8], span: [2.3, 2.1], fields: frame },
  ],
  links: [
    { id: 'pf', verb: '例外', from: 'p', to: 'k', kind: 'call', label: 'fork / fault', off: 0.91 },
    { id: 'cf', verb: '例外', from: 'c', to: 'k', kind: 'call', label: 'fault', off: 0.09 },
    { id: 'u0', verb: '查 TLB', from: 'p', to: 't0', kind: 'mem-r', label: '翻譯', off: 0.3 },
    { id: 'u1', verb: '查 TLB', from: 'c', to: 't1', kind: 'mem-r', label: '翻譯', off: 0.7 },
    { id: 'i0', from: 'k', to: 't0', kind: 'signal', label: '失效' },
    { id: 'i1', from: 'k', to: 't1', kind: 'signal', label: '失效' },
    { id: 'w0', from: 'k', to: 'pt0', kind: 'mem-w', label: '改 PTE' },
    { id: 'w1', from: 'k', to: 'pt1', kind: 'mem-w', label: '改 PTE' },
    { id: 'm1', from: 'k', to: 'f1', kind: 'mem-w', label: '改計數', off: 0.91 },
    { id: 'm2', from: 'k', to: 'f2', kind: 'mem-w', label: '寫新頁', off: 0.09 },
  ],
};
