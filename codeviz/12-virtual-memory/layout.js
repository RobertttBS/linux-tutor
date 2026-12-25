'use strict';
// 共用地圖：上排兩個行程與 kernel，中排各自的 TLB 與 page table，下排實體頁框
const pte = [['', 'pfn', 'pfn'], ['', '可寫', 'w']];
const frame = [['', 'mapcount', 'map'], ['', 'refcount', 'ref'], ['', 'exclusive', 'ex'], ['', '內容', 'data']];
module.exports = {
  boxes: [
    { id: 'p', label: '父行程（CPU0）', kind: 'code', at: [0, 0], span: [3, 1.6], value: true },
    { id: 'k', label: 'kernel fork / fault', kind: 'code', at: [4.5, 0], span: [3, 1.6], value: true },
    { id: 'c', label: '子行程（CPU1）', kind: 'code', at: [9, 0], span: [3, 1.6], value: true },
    { id: 't0', label: 'CPU0 的 TLB', kind: 'mem', at: [0, 2.8], span: [3, 1.6], fields: [['', '這頁', 'e']] },
    { id: 't1', label: 'CPU1 的 TLB', kind: 'mem', at: [9, 2.8], span: [3, 1.6], fields: [['', '這頁', 'e']] },
    { id: 'pt0', label: '父的 PTE', kind: 'struct', at: [0, 5.6], span: [3, 2], fields: pte },
    { id: 'pt1', label: '子的 PTE', kind: 'struct', at: [9, 5.6], span: [3, 2], fields: pte },
    { id: 'f1', label: '頁框 F1', kind: 'struct', at: [3.2, 9], span: [2.6, 3], fields: frame },
    { id: 'f2', label: '頁框 F2', kind: 'struct', at: [6.4, 9], span: [2.6, 3], fields: frame },
  ],
  links: [
    { id: 'pf', from: 'p', to: 'k', kind: 'call', label: 'fork / fault' },
    { id: 'cf', from: 'c', to: 'k', kind: 'call', label: 'fault' },
    { id: 'u0', from: 'p', to: 't0', kind: 'mem-r', label: '翻譯' },
    { id: 'u1', from: 'c', to: 't1', kind: 'mem-r', label: '翻譯' },
    { id: 'i0', from: 'k', to: 't0', kind: 'signal', label: '失效', route: 'vh', off: 0.2, offTo: 0.5 },
    { id: 'i1', from: 'k', to: 't1', kind: 'signal', label: '失效', route: 'vh', off: 0.8, offTo: 0.5 },
    { id: 'w0', from: 'k', to: 'pt0', kind: 'mem-w', label: '改 PTE', route: 'vh', off: 0.4, offTo: 0.3 },
    { id: 'w1', from: 'k', to: 'pt1', kind: 'mem-w', label: '改 PTE', route: 'vh', off: 0.6, offTo: 0.3 },
    { id: 'm1', from: 'k', to: 'f1', kind: 'mem-w', label: '改計數', off: 0.1 },
    { id: 'm2', from: 'k', to: 'f2', kind: 'mem-w', label: '寫新頁', off: 0.9 },
  ],
};
