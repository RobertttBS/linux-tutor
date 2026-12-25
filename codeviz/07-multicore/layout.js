'use strict';
// 共用地圖：左邊喚醒者 CPU0，右邊目標 CPU1，左下是被喚醒的 task
// waker 拉高到和 list、ipi 同高，push、send 才能走橫的直線；兩欄間隔要比「CPU 寫 RAM · 掛上串列」寬。
// sel 讓出左側給 mark，ipi 讓出右側給 drain；上下間隔讓線的標籤落在方塊之間。
module.exports = {
  boxes: [
    { id: 'waker', label: 'CPU0：try_to_wake_up()', kind: 'code', at: [0, 0], span: [3.9, 3.8] },
    { id: 'sel', label: 'select_task_rq()', kind: 'code', at: [1.1, 5.5], span: [2.8, 1.2] },
    { id: 'task', label: '被喚醒的 task', kind: 'struct', at: [0, 8], span: [3.9, 2], fields: [['', '__state', 'st'], ['', 'cpu', 'cpu'], ['', 'on_rq', 'onrq']] },
    { id: 'list', label: 'CPU1 call_single_queue', kind: 'mem', at: [6.4, 0], span: [3.1, 1.6], value: true },
    { id: 'ipi', label: '中斷控制器（IPI）', kind: 'hw', at: [6.4, 2.2], span: [2.3, 1] },
    { id: 'target', label: 'CPU1：中斷與 idle 迴圈', kind: 'code', at: [6.4, 5.5], span: [3.1, 1.2] },
    { id: 'rq', label: 'CPU1 的 rq', kind: 'struct', at: [6.4, 8], span: [3.1, 2], fields: [['', 'ttwu_pending', 'pend'], ['', 'nr_running', 'nr'], ['', 'curr', 'curr']] },
  ],
  links: [
    { id: 'mark', from: 'waker', to: 'task', kind: 'mem-w', label: 'TASK_WAKING', off: 0.12 },
    { id: 'ask', from: 'waker', to: 'sel', kind: 'call', label: '挑 CPU', off: 0.7 },
    { id: 'push', from: 'waker', to: 'list', kind: 'mem-w', label: '掛上串列' },
    { id: 'send', from: 'waker', to: 'ipi', kind: 'signal', label: '送 IPI' },
    { id: 'irq', from: 'ipi', to: 'target', kind: 'irq', label: '中斷' },
    { id: 'drain', from: 'target', to: 'list', kind: 'mem-r', label: '取出', off: 0.88 },
    { id: 'enq', from: 'target', to: 'rq', kind: 'mem-w', label: '入隊' },
  ],
};
