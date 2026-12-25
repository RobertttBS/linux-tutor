'use strict';
// 共用地圖：一顆 CPU 的 fair runqueue 和動到它的程式
// 左欄是正在跑的 task 與 CPU，右欄是隊伍與帳；連線都走直的，只有 take 橫越兩欄：從 tree 和 pick 之間的空白轉上去。
module.exports = {
  boxes: [
    { id: 'tick', label: 'tick：update_curr()', kind: 'code', at: [0, 0], span: [3.7, 0.9] },
    { id: 'curr', label: 'curr（不在樹裡）', kind: 'struct', at: [1.6, 1.7], span: [2.1, 1.2], value: true },
    { id: 'sw', label: 'set_next / put_prev', kind: 'code', at: [0.8, 3.7], span: [2.7, 0.9] },
    { id: 'cpu', label: 'CPU 1', kind: 'hw', at: [0, 5.4], span: [3.7, 1.2], value: true },
    { id: 'wake', label: '喚醒：enqueue_task_fair()', kind: 'code', at: [4.7, 0], span: [3.6, 0.9] },
    { id: 'tree', label: 'tasks_timeline（deadline 排序）', kind: 'mem', at: [4.7, 1.7], span: [3.6, 1.2], value: true },
    { id: 'pick', label: '挑選：pick_eevdf()', kind: 'code', at: [4.2, 4.8], span: [4.1, 0.9] },
    { id: 'cfs', label: 'rq->cfs 的帳', kind: 'struct', at: [4.2, 6.5], span: [2, 1.2], value: true },
  ],
  links: [
    { id: 'acct', from: 'tick', to: 'curr', kind: 'mem-w', label: '加 vruntime' },
    { id: 'flag', from: 'tick', to: 'cpu', kind: 'signal', label: '要求重排', off: 0.1 },
    { id: 'ins', from: 'wake', to: 'tree', kind: 'mem-w', label: '插入' },
    { id: 'readV', from: 'pick', to: 'cfs', kind: 'mem-r', label: '算 eligible' },
    { id: 'readT', from: 'pick', to: 'tree', kind: 'mem-r', label: '走樹', off: 0.75 },
    { id: 'take', from: 'sw', to: 'tree', kind: 'mem-w', label: '移出／放回', offTo: 0.42 },
    { id: 'setc', from: 'sw', to: 'curr', kind: 'mem-w', label: '設 curr' },
    { id: 'run', from: 'sw', to: 'cpu', kind: 'signal', label: '執行' },
  ],
};
