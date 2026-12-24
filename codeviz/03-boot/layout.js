'use strict';
module.exports = {
  boxes: [
    { id: 'bl', label: 'bootloader（QEMU）', kind: 'code', at: [0, 0], span: [3, 1.6] },
    { id: 'cpu0', label: '開機 CPU0', kind: 'struct', at: [0, 1.8], span: [4, 4.8], fields: [['', 'MMU', 'mmu'], ['', '目前的 task', 'cur'], ['', 'PC 在', 'pc']] },
    { id: 'cpu1', label: 'CPU1', kind: 'struct', at: [0, 7.4], span: [4, 2.4], fields: [['', 'MMU', 'mmu'], ['', '目前的 task', 'cur']] },
    { id: 'ram', label: 'RAM', kind: 'group', at: [5, 0], span: [7, 9.6] },
    { id: 'fdt', label: 'FDT', kind: 'mem', parent: 'ram', at: [0, 1.8], span: [2.8, 1.2] },
    { id: 'pgt', label: 'page table', kind: 'mem', parent: 'ram', at: [0, 3.5], span: [2.8, 1.3], value: true },
    { id: 'kern', label: 'kernel 子系統', kind: 'code', parent: 'ram', at: [0, 5.2], span: [2.8, 1.4], value: true },
    { id: 'ic', label: 'initcall 表', kind: 'mem', parent: 'ram', at: [5.5, 2.8], span: [1.5, 1.6], value: true },
    { id: 't0', label: 'PID 0', kind: 'code', parent: 'ram', at: [3.8, 0.3], span: [1.5, 1.6], value: true },
    { id: 't1', label: 'PID 1', kind: 'code', parent: 'ram', at: [3.8, 2.8], span: [1.5, 1.6], value: true },
    { id: 't2', label: 'PID 2', kind: 'code', parent: 'ram', at: [5.5, 0.3], span: [1.5, 1.6], value: true },
    { id: 'user', label: '/init（user, EL0）', kind: 'code', parent: 'ram', at: [3.8, 5.4], span: [1.5, 1.5] },
  ],
  links: [
    { id: 'jump', from: 'bl', to: 'cpu0', kind: 'call', label: '跳到 Image' },
    { id: 'mkpt', from: 'cpu0', to: 'pgt', kind: 'mem-w', label: '建表' },
    { id: 'rdfdt', from: 'cpu0', to: 'fdt', kind: 'mem-r', label: '讀 FDT' },
    { id: 'init', from: 'cpu0', to: 'kern', kind: 'call', label: '初始化' },
    { id: 'mk1', from: 't0', to: 't1', kind: 'call', label: '建立' },
    { id: 'mk2', from: 't0', to: 't2', kind: 'call', label: '建立' },
    { id: 'wake', from: 'cpu0', to: 'cpu1', kind: 'signal', label: '叫醒' },
    { id: 'walk', from: 't1', to: 'ic', kind: 'mem-r', label: '走訪' },
    { id: 'exec', from: 't1', to: 'user', kind: 'call', label: 'exec' },
  ],
};
