'use strict';
// 共用地圖：user、CPU 例外硬體、entry 組語、C handler、syscall、task 的 kernel stack
module.exports = {
  boxes: [
    { id: 'user', label: 'user 程式（EL0）', kind: 'code', at: [0, 0], span: [3, 1.8], value: true },
    { id: 'cpu', label: 'CPU 例外硬體', kind: 'hw', at: [4.5, 0], span: [3, 1.8], value: true },
    { id: 'vec', label: 'vectors（VBAR_EL1）', kind: 'code', at: [9, 0], span: [3, 1.8], value: true },
    { id: 'entry', label: 'entry.S：存／還原', kind: 'code', at: [9, 3.2], span: [3, 1.8], value: true },
    { id: 'stack', label: 'task 的 kernel stack', kind: 'mem', at: [4.5, 3.2], span: [3, 1.8], value: true },
    { id: 'table', label: 'sys_call_table[]', kind: 'mem', at: [4.5, 6.4], span: [3, 1.8], value: true },
    { id: 'c', label: 'C handler（el0_svc）', kind: 'code', at: [9, 6.4], span: [3, 1.8], value: true },
    { id: 'fn', label: 'sys_write()', kind: 'code', at: [9, 9.6], span: [3, 1.8], value: true },
    { id: 'ubuf', label: 'user 緩衝區 buf', kind: 'mem', at: [4.5, 9.6], span: [3, 1.8], value: true },
  ],
  links: [
    { id: 'svc', from: 'user', to: 'cpu', kind: 'signal', label: 'svc' },
    { id: 'jump', from: 'cpu', to: 'vec', kind: 'signal', label: '跳轉' },
    { id: 'br', from: 'vec', to: 'entry', kind: 'call', label: 'b' },
    { id: 'save', from: 'entry', to: 'stack', kind: 'mem-w', label: '存', off: 0.25 },
    { id: 'load', from: 'entry', to: 'stack', kind: 'mem-r', label: '讀回', off: 0.75 },
    { id: 'toc', from: 'entry', to: 'c', kind: 'call', label: 'bl' },
    { id: 'look', from: 'c', to: 'table', kind: 'mem-r', label: '查表' },
    { id: 'call', from: 'c', to: 'fn', kind: 'call', label: 'blr' },
    { id: 'rd', from: 'fn', to: 'ubuf', kind: 'mem-r', label: '讀' },
    { id: 'eret', from: 'cpu', to: 'user', kind: 'signal', label: 'eret' },
  ],
};
