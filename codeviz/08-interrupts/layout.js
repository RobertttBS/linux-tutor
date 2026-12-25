'use strict';
// 共用地圖：一條裝置中斷從硬體走到 irq thread
// 左欄由上到下是裝置、GIC、irq_desc、thread；右欄是 CPU 上跑的程式。
// irq_desc 左邊留一條空道給 unmask 直上 GIC；GIC 和 flow 拉高，讓 mask／eoi、改狀態走橫的直線。
module.exports = {
  boxes: [
    { id: 'dev', label: '裝置', kind: 'hw', at: [0, 0], span: [2.5, 1.4], value: true },
    { id: 'gic', label: 'GICv3（INTID 232）', kind: 'regs', at: [0, 2.4], span: [2.5, 2.9], fields: ['pending', 'active', 'enabled'] },
    { id: 'cpu', label: 'CPU', kind: 'hw', at: [4.3, 1.4], span: [1.7, 1.6], value: true },
    { id: 'flow', label: 'handle_fasteoi_irq()', kind: 'code', at: [5, 4.1], span: [2.9, 3.8], value: true },
    { id: 'prim', label: 'primary handler', kind: 'code', at: [5, 9.1], span: [2.9, 1.6], value: true },
    { id: 'desc', label: 'irq_desc（virq 22）', kind: 'struct', at: [0.5, 6.2], span: [2.4, 2.4], fields: ['INPROGRESS', 'masked', 'threads_oneshot', 'RUNTHREAD'] },
    { id: 'thr', label: 'irq/22-ch08 thread', kind: 'code', at: [0, 9.8], span: [2.9, 1.6], value: true },
  ],
  links: [
    { id: 'line', from: 'dev', to: 'gic', kind: 'signal', label: '拉訊號' },
    { id: 'irq', from: 'gic', to: 'cpu', kind: 'irq', label: 'IRQ' },
    { id: 'disp', from: 'cpu', to: 'flow', kind: 'call', label: '讀 IAR 後分派' },
    { id: 'call', from: 'flow', to: 'prim', kind: 'call', label: '呼叫' },
    { id: 'mmio', from: 'flow', to: 'gic', kind: 'mmio-w', label: 'mask／eoi' },
    { id: 'state', from: 'flow', to: 'desc', kind: 'mem-w', label: '改狀態' },
    { id: 'wake', from: 'desc', to: 'thr', kind: 'signal', label: '喚醒', off: 0.25 },
    { id: 'fin', from: 'thr', to: 'desc', kind: 'mem-w', label: 'finalize', off: 0.75 },
    { id: 'unmask', from: 'thr', to: 'gic', kind: 'mmio-w', label: 'unmask', off: 0.1 },
  ],
};
