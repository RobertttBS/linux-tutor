'use strict';
// 共用地圖：一顆 CPU 的 fair runqueue 和動到它的程式
module.exports = {
  boxes: [
    { id: 'tick', label: 'tick：update_curr()', kind: 'code', at: [0, 0], span: [5.5, 1.5] },
    { id: 'wake', label: '喚醒：enqueue_task_fair()', kind: 'code', at: [6.5, 0], span: [5.5, 1.5] },
    { id: 'cfs', label: 'rq->cfs 的帳', kind: 'struct', at: [0, 2.8], span: [4, 2], value: true },
    { id: 'tree', label: 'tasks_timeline（deadline 排序）', kind: 'mem', at: [4.5, 2.8], span: [4, 2], value: true },
    { id: 'curr', label: 'curr（不在樹裡）', kind: 'struct', at: [9, 2.8], span: [3, 2], value: true },
    { id: 'pick', label: '挑選：pick_eevdf()', kind: 'code', at: [0, 6], span: [5.5, 1.5] },
    { id: 'sw', label: 'set_next / put_prev', kind: 'code', at: [6.5, 6], span: [5.5, 1.5] },
    { id: 'cpu', label: 'CPU 1', kind: 'hw', at: [4.5, 8.8], span: [4, 1.6], value: true },
  ],
  links: [
    { id: 'acct', from: 'tick', to: 'curr', kind: 'mem-w', label: '加 vruntime' },
    { id: 'flag', from: 'tick', to: 'cpu', kind: 'signal', label: '要求重排', off: 0.05, offTo: 0.05 },
    { id: 'ins', from: 'wake', to: 'tree', kind: 'mem-w', label: '插入' },
    { id: 'readV', from: 'pick', to: 'cfs', kind: 'mem-r', label: '算 eligible' },
    { id: 'readT', from: 'pick', to: 'tree', kind: 'mem-r', label: '走樹' },
    { id: 'take', from: 'sw', to: 'tree', kind: 'mem-w', label: '移出／放回' },
    { id: 'setc', from: 'sw', to: 'curr', kind: 'mem-w', label: '設 curr' },
    { id: 'run', from: 'sw', to: 'cpu', kind: 'signal', label: '執行' },
  ],
};
