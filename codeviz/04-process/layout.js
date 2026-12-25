'use strict';
// 三頁共用的地圖：由上往下排，連線都是垂直線。
// fork 路徑放中間：往上複製 VMA 樹、清 TLB，往下改兩份 page table、加參考。缺頁路徑放最下面，往上改。
// 兩份 page table 中間留空道給 fork → 實體頁；實體頁左右留空道給缺頁路徑 → page table。
// TLB 右邊留空，讓 fork → 子行程的 mm 直直通過。
// 總高 8.23 列，不要再加高：1200×900 的視窗不捲動就看得到整張地圖和圖例，下面的資料結構面板要捲動。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。
module.exports = {
  boxes: [
    { id: 'pmm', label: '父行程的 mm', kind: 'struct', at: [0, 0], span: [2.45, 0.95], value: true },
    { id: 'cmm', label: '子行程的 mm', kind: 'struct', at: [2.6, 0], span: [2.1, 0.95], value: true },
    { id: 'tlb', label: 'TLB', kind: 'hw', at: [0, 1.08], span: [2.45, 0.95], value: true },
    { id: 'fork', label: 'fork 路徑（dup_mmap）', kind: 'code', at: [0, 2.78], span: [4.7, 0.65] },
    { id: 'ppt', label: '父的 page table', kind: 'mem', at: [0, 4.18], span: [1.87, 0.95], value: true },
    { id: 'cpt', label: '子的 page table', kind: 'mem', at: [2.83, 4.18], span: [1.87, 0.95], value: true },
    { id: 'ram', label: '實體頁（folio）', kind: 'mem', at: [1.2, 5.88], span: [2.3, 0.95], value: true },
    { id: 'fault', label: '缺頁路徑（do_wp_page）', kind: 'code', at: [0, 7.58], span: [4.7, 0.65] },
  ],
  links: [
    { id: 'dupvma', from: 'fork', to: 'cmm', kind: 'mem-w', label: '複製 VMA 樹' },
    { id: 'wrp', from: 'fork', to: 'ppt', kind: 'mem-w', label: '改唯讀' },
    { id: 'setc', from: 'fork', to: 'cpt', kind: 'mem-w', label: '填 PTE' },
    { id: 'flush', from: 'fork', to: 'tlb', kind: 'signal', label: 'flush' },
    { id: 'ref', from: 'fork', to: 'ram', kind: 'mem-w', label: '加參考' },
    { id: 'rd', from: 'fault', to: 'ram', kind: 'mem-r', label: '檢查參考', off: 0.3 },
    { id: 'cp', from: 'fault', to: 'ram', kind: 'mem-w', label: '複製頁', off: 0.7 },
    { id: 'putref', from: 'fault', to: 'ram', kind: 'mem-w', label: '放參考', off: 0.5 },
    { id: 'newpte', from: 'fault', to: 'cpt', kind: 'mem-w', label: '換 PTE', off: 0.75 },
    { id: 'pw', from: 'fault', to: 'ppt', kind: 'mem-w', label: '改回可寫', off: 0.25 },
  ],
};
