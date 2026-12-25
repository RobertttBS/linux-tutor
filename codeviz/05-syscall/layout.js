'use strict';
// 共用地圖：user、CPU 例外硬體、entry 組語、C handler、系統呼叫、task 的 kernel stack
// 由上往下排，連線都是垂直線。kernel stack 右邊留一條空道給 entry → C handler，要比標籤「函式呼叫 · bl」寬。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。
// 總高 11.14 列，不要再加高：write 頁下面還有 pt_regs 面板。
module.exports = {
  boxes: [
    { id: 'user', label: 'user 程式（EL0）', kind: 'code', at: [0, 0], span: [4.7, 0.85], value: true },
    { id: 'cpu', label: 'CPU 例外硬體', kind: 'hw', at: [0, 1.47], span: [4.7, 0.85], value: true },
    { id: 'vec', label: 'vectors（VBAR_EL1）', kind: 'code', at: [0, 2.94], span: [4.7, 0.85], value: true },
    { id: 'entry', label: 'entry.S：存／還原', kind: 'code', at: [0, 4.41], span: [4.7, 0.85], value: true },
    { id: 'stack', label: 'task 的 kernel stack', kind: 'mem', at: [0, 5.88], span: [2.9, 0.85], value: true },
    { id: 'c', label: 'C handler（el0_svc）', kind: 'code', at: [0, 7.35], span: [4.7, 0.85], value: true },
    { id: 'table', label: 'sys_call_table[]', kind: 'mem', at: [0, 8.82], span: [2.25, 0.85], value: true },
    { id: 'fn', label: 'sys_write()', kind: 'code', at: [2.4, 8.82], span: [2.3, 0.85], value: true },
    { id: 'ubuf', label: 'user 緩衝區 buf', kind: 'mem', at: [2.4, 10.29], span: [2.3, 0.85], value: true },
  ],
  links: [
    { id: 'svc', verb: '例外指令', from: 'user', to: 'cpu', kind: 'signal', label: 'svc' },
    { id: 'jump', from: 'cpu', to: 'vec', kind: 'signal', label: '跳轉' },
    { id: 'br', verb: '跳轉', from: 'vec', to: 'entry', kind: 'call', label: 'b' },
    { id: 'save', from: 'entry', to: 'stack', kind: 'mem-w', label: '存', off: 0.25 },
    { id: 'load', from: 'entry', to: 'stack', kind: 'mem-r', label: '讀回', off: 0.75 },
    { id: 'toc', from: 'entry', to: 'c', kind: 'call', label: 'bl', off: 0.81 },
    { id: 'look', from: 'c', to: 'table', kind: 'mem-r', label: '查表' },
    { id: 'call', from: 'c', to: 'fn', kind: 'call', label: 'blr' },
    { id: 'rd', from: 'fn', to: 'ubuf', kind: 'mem-r', label: '讀' },
    { id: 'eret', from: 'cpu', to: 'user', kind: 'signal', label: 'eret' },
  ],
};
