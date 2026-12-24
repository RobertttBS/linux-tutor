'use strict';
// 共用地圖：左邊喚醒者 CPU0，右邊目標 CPU1，中間是被喚醒的 task
module.exports = {
  boxes: [
    { id: 'waker', label: 'CPU0：try_to_wake_up()', kind: 'code', at: [0, 0], span: [4.4, 1.6] },
    { id: 'sel', label: 'select_task_rq()', kind: 'code', at: [0, 2.6], span: [4.4, 1.6] },
    { id: 'task', label: '被喚醒的 task', kind: 'struct', at: [0, 5.4], span: [4.4, 2.6], fields: [['', '__state', 'st'], ['', 'cpu', 'cpu'], ['', 'on_rq', 'onrq']] },
    { id: 'list', label: 'CPU1 call_single_queue', kind: 'mem', at: [6.8, 0], span: [5.2, 1.8], value: true },
    { id: 'ipi', label: '中斷控制器（IPI）', kind: 'hw', at: [6.8, 2.8], span: [5.2, 1.4] },
    { id: 'target', label: 'CPU1：中斷與 idle 迴圈', kind: 'code', at: [6.8, 5.2], span: [5.2, 1.6] },
    { id: 'rq', label: 'CPU1 的 rq', kind: 'struct', at: [6.8, 7.8], span: [5.2, 2.4], fields: [['', 'ttwu_pending', 'pend'], ['', 'nr_running', 'nr'], ['', 'curr', 'curr']] },
  ],
  links: [
    { id: 'mark', from: 'waker', to: 'task', kind: 'mem-w', label: 'TASK_WAKING', off: 0.04 },
    { id: 'ask', from: 'waker', to: 'sel', kind: 'call', label: '挑 CPU', off: 0.6 },
    { id: 'push', from: 'waker', to: 'list', kind: 'mem-w', label: '掛上串列' },
    { id: 'send', from: 'waker', to: 'ipi', kind: 'signal', label: '送 IPI' },
    { id: 'irq', from: 'ipi', to: 'target', kind: 'irq', label: '中斷' },
    { id: 'drain', from: 'target', to: 'list', kind: 'mem-r', label: '取出', off: 0.9, offTo: 0.9 },
    { id: 'enq', from: 'target', to: 'rq', kind: 'mem-w', label: '入隊' },
  ],
};
