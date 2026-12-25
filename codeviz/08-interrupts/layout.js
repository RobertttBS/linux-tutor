'use strict';
// 共用地圖：一條裝置中斷從硬體走到 irq thread。由上往下排，連線都是垂直線。
// 左邊留一條空道給 thread → GIC 的 unmask；右邊留一條空道給 CPU → flow → primary handler。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。
module.exports = {
  boxes: [
    { id: 'dev', label: '裝置', kind: 'hw', at: [0, 0], span: [2.25, 0.95], value: true },
    { id: 'cpu', label: 'CPU', kind: 'hw', at: [2.45, 0], span: [2.25, 0.95], value: true },
    { id: 'gic', label: 'GICv3（INTID 232）', kind: 'regs', at: [0, 1.85], span: [3.9, 1.97], fields: ['pending', 'active', 'enabled'] },
    { id: 'flow', label: 'handle_fasteoi_irq()', kind: 'code', at: [1.1, 4.72], span: [3.6, 0.95], value: true },
    { id: 'desc', label: 'irq_desc（virq 22）', kind: 'struct', at: [1.1, 6.57], span: [2.8, 2.4], fields: ['INPROGRESS', 'masked', 'threads_oneshot', 'RUNTHREAD'] },
    { id: 'thr', label: 'irq/22-ch08 thread', kind: 'code', at: [0, 9.87], span: [2.25, 0.95], value: true },
    { id: 'prim', label: 'primary handler', kind: 'code', at: [2.45, 9.87], span: [2.25, 0.95], value: true },
  ],
  links: [
    { id: 'line', from: 'dev', to: 'gic', kind: 'signal', label: '拉訊號' },
    { id: 'irq', from: 'gic', to: 'cpu', kind: 'irq', label: 'IRQ' },
    { id: 'disp', from: 'cpu', to: 'flow', kind: 'call', label: '讀 IAR 後分派', off: 0.82 },
    { id: 'call', from: 'flow', to: 'prim', kind: 'call', label: '呼叫', off: 0.82 },
    { id: 'mmio', from: 'flow', to: 'gic', kind: 'mmio-w', label: 'mask／eoi' },
    { id: 'state', from: 'flow', to: 'desc', kind: 'mem-w', label: '改狀態' },
    { id: 'wake', from: 'desc', to: 'thr', kind: 'signal', label: '喚醒', off: 0.2 },
    { id: 'fin', from: 'thr', to: 'desc', kind: 'mem-w', label: 'finalize', off: 0.8 },
    { id: 'unmask', from: 'thr', to: 'gic', kind: 'mmio-w', label: 'unmask', off: 0.22 },
  ],
};
