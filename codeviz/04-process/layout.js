'use strict';
// 共用地圖：父子兩份位址空間、它們的 page table、共用的實體頁
module.exports = {
  boxes: [
    { id: 'fork', label: 'fork 路徑（dup_mmap）', kind: 'code', at: [0, 0], span: [12, 1.5] },
    { id: 'pmm', label: '父行程的 mm', kind: 'struct', at: [0, 2.5], span: [2.4, 2], value: true },
    { id: 'tlb', label: 'TLB', kind: 'hw', at: [4.8, 2.5], span: [2.4, 2], value: true },
    { id: 'cmm', label: '子行程的 mm', kind: 'struct', at: [9.6, 2.5], span: [2.4, 2], value: true },
    { id: 'ppt', label: '父的 page table', kind: 'mem', at: [0, 5.5], span: [3.8, 2], value: true },
    { id: 'ram', label: '實體頁（folio）', kind: 'mem', at: [4.1, 5.5], span: [3.8, 2], value: true },
    { id: 'cpt', label: '子的 page table', kind: 'mem', at: [8.2, 5.5], span: [3.8, 2], value: true },
    { id: 'fault', label: 'page fault 路徑（do_wp_page）', kind: 'code', at: [0, 8.7], span: [12, 1.5] },
  ],
  links: [
    { id: 'dupvma', from: 'fork', to: 'cmm', kind: 'mem-w', label: '複製 VMA 樹' },
    { id: 'wrp', from: 'fork', to: 'ppt', kind: 'mem-w', label: '改唯讀', off: 0.82 },
    { id: 'setc', from: 'fork', to: 'cpt', kind: 'mem-w', label: '填 PTE', off: 0.18 },
    { id: 'flush', from: 'fork', to: 'tlb', kind: 'signal', label: 'flush' },
    { id: 'ref', from: 'fork', to: 'ram', kind: 'mem-w', label: '加參考', off: 0.92 },
    { id: 'rd', from: 'fault', to: 'ram', kind: 'mem-r', label: '檢查參考', off: 0.3 },
    { id: 'cp', from: 'fault', to: 'ram', kind: 'mem-w', label: '複製頁', off: 0.7 },
    { id: 'newpte', from: 'fault', to: 'cpt', kind: 'mem-w', label: '換 PTE' },
    { id: 'pw', from: 'fault', to: 'ppt', kind: 'mem-w', label: '改回可寫' },
  ],
};
