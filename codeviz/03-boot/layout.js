'use strict';
// 兩頁共用的地圖：由上往下排，連線都是垂直線。
// 上排是 bootloader 和 CPU1，中間是開機 CPU0，下面是 RAM。CPU0 往上叫醒 CPU1，往下讀寫 RAM。
// RAM 裡先是 CPU0 碰的三塊，再來是 PID 0 → PID 1、2 → initcall 表、/init。
// bootloader 是 QEMU，標籤不寫：上排要留寬度給 CPU1 的「目前的 task swapper/1 (idle)」。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。
module.exports = {
  boxes: [
    { id: 'bl', label: 'bootloader', kind: 'code', at: [0, 0], span: [1.55, 1.44] },
    { id: 'cpu1', label: 'CPU1', kind: 'struct', at: [1.65, 0], span: [3.05, 1.44], fields: [['', 'MMU', 'mmu'], ['', '目前的 task', 'cur']] },
    { id: 'cpu0', label: '開機 CPU0', kind: 'struct', at: [0, 2.1], span: [4.7, 1.8], fields: [['', 'MMU', 'mmu'], ['', '目前的 task', 'cur'], ['', 'PC 在', 'pc']] },
    { id: 'ram', label: 'RAM', kind: 'group', at: [0, 4.4], span: [4.7, 6.3] },
    { id: 'fdt', label: 'FDT', kind: 'mem', parent: 'ram', at: [0, 0.15], span: [1.1, 1] },
    { id: 'pgt', label: 'page table', kind: 'mem', parent: 'ram', at: [1.2, 0.15], span: [1.65, 1], value: true },
    { id: 'kern', label: 'kernel 子系統', kind: 'code', parent: 'ram', at: [2.95, 0.15], span: [1.75, 1], value: true },
    { id: 't0', label: 'PID 0', kind: 'code', parent: 'ram', at: [0, 1.45], span: [4.7, 0.95], value: true },
    { id: 't1', label: 'PID 1', kind: 'code', parent: 'ram', at: [0, 3.25], span: [3, 0.95], value: true },
    { id: 't2', label: 'PID 2', kind: 'code', parent: 'ram', at: [3.15, 3.25], span: [1.55, 0.95], value: true },
    { id: 'ic', label: 'initcall 表', kind: 'mem', parent: 'ram', at: [0, 5.05], span: [1.7, 1.1], value: true },
    { id: 'user', label: '/init（user, EL0）', kind: 'code', parent: 'ram', at: [1.85, 5.05], span: [2.4, 1.1] },
  ],
  links: [
    { id: 'jump', from: 'bl', to: 'cpu0', kind: 'call', label: '跳到 Image' },
    { id: 'mkpt', from: 'cpu0', to: 'pgt', kind: 'mem-w', label: '建表' },
    { id: 'rdfdt', from: 'cpu0', to: 'fdt', kind: 'mem-r', off: 0.8, label: '讀 FDT' },
    { id: 'init', from: 'cpu0', to: 'kern', kind: 'call', label: '初始化' },
    { id: 'mk1', from: 't0', to: 't1', kind: 'call', label: '建立' },
    { id: 'mk2', from: 't0', to: 't2', kind: 'call', label: '建立' },
    { id: 'wake', from: 'cpu0', to: 'cpu1', kind: 'signal', label: '叫醒' },
    { id: 'walk', from: 't1', to: 'ic', kind: 'mem-r', label: '走訪' },
    { id: 'exec', from: 't1', to: 'user', kind: 'call', label: 'exec' },
  ],
};
