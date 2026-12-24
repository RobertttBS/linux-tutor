'use strict';
// 共用地圖：一條裝置中斷從硬體走到 irq thread
module.exports = {
  boxes: [
    { id: 'dev', label: '裝置', kind: 'hw', at: [0, 0], span: [2.5, 1.6], value: true },
    { id: 'gic', label: 'GICv3（INTID 232）', kind: 'regs', at: [3.5, 0], span: [4, 2.6], fields: ['pending', 'active', 'enabled'] },
    { id: 'cpu', label: 'CPU', kind: 'hw', at: [9, 0], span: [3, 1.6], value: true },
    { id: 'flow', label: 'handle_fasteoi_irq()', kind: 'code', at: [8, 3.4], span: [4, 1.6], value: true },
    { id: 'prim', label: 'primary handler', kind: 'code', at: [8, 6], span: [4, 1.6], value: true },
    { id: 'desc', label: 'irq_desc（virq 22）', kind: 'struct', at: [3.5, 3.4], span: [3.8, 3], fields: ['INPROGRESS', 'masked', 'threads_oneshot', 'RUNTHREAD'] },
    { id: 'thr', label: 'irq/22-ch08 thread', kind: 'code', at: [0, 4], span: [2.7, 1.8], value: true },
  ],
  links: [
    { id: 'line', from: 'dev', to: 'gic', kind: 'signal', label: '拉訊號' },
    { id: 'irq', from: 'gic', to: 'cpu', kind: 'irq', label: 'IRQ' },
    { id: 'disp', from: 'cpu', to: 'flow', kind: 'call', label: '讀 IAR 後分派' },
    { id: 'call', from: 'flow', to: 'prim', kind: 'call', label: '呼叫' },
    { id: 'mmio', from: 'flow', to: 'gic', kind: 'mmio-w', label: 'mask／eoi', off: 0.1, offTo: 0.9 },
    { id: 'state', from: 'flow', to: 'desc', kind: 'mem-w', label: '改狀態' },
    { id: 'wake', from: 'desc', to: 'thr', kind: 'signal', label: '喚醒' },
    { id: 'fin', from: 'thr', to: 'desc', kind: 'mem-w', label: 'finalize', off: 0.9, offTo: 0.9 },
    { id: 'unmask', from: 'thr', to: 'gic', kind: 'mmio-w', label: 'unmask' },
  ],
};
