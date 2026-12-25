'use strict';
// 共用地圖：左邊是被探的函式和 out-of-line 的 slot，中間是例外處理，右邊是探針的 handler
module.exports = {
  boxes: [
    { id: 'text', label: 'kernel 程式碼（唯讀）', kind: 'mem', at: [0, 0], span: [4, 3], fields: [['+0', '第 1 條指令', 'i0'], ['+4', '第 2 條指令', 'i1']] },
    { id: 'cpu', label: 'CPU 暫存器（例外框）', kind: 'regs', at: [0, 4.4], span: [4, 3], fields: [['', 'pc', 'pc'], ['', 'DAIF', 'daif']] },
    { id: 'slot', label: 'slot（另一頁可執行記憶體）', kind: 'mem', at: [0, 8.8], span: [4, 3], fields: [['[0]', '原指令', 's0'], ['[1]', '第二個斷點', 's1']] },
    { id: 'exc', label: '例外處理與註冊程式', kind: 'code', at: [5.4, 0], span: [2.8, 7.4], value: true },
    { id: 'user', label: '你的 handler', kind: 'code', at: [9.2, 0], span: [2.8, 3], value: true },
    { id: 'kcb', label: '每 CPU 探針狀態', kind: 'struct', at: [9.2, 4], span: [2.8, 3.4], fields: [['', 'current', 'cur'], ['', 'status', 'st'], ['', 'saved', 'saved']] },
  ],
  links: [
    { id: 'patch', from: 'exc', to: 'text', kind: 'mem-w', label: '改指令' },
    { id: 'trap', from: 'cpu', to: 'exc', kind: 'signal', label: '同步例外', off: 0.3 },
    { id: 'setpc', from: 'exc', to: 'cpu', kind: 'mem-w', label: '改返回位址', off: 0.75 },
    { id: 'fill', from: 'exc', to: 'slot', kind: 'mem-w', label: '填 slot', route: 'vh', off: 0.5, offTo: 0.5 },
    { id: 'call', from: 'exc', to: 'user', kind: 'call', label: '呼叫' },
    { id: 'state', from: 'exc', to: 'kcb', kind: 'mem-w', label: '記狀態' },
    { id: 'fetch', from: 'cpu', to: 'text', kind: 'mem-r', label: '取指令' },
    { id: 'run', from: 'cpu', to: 'slot', kind: 'mem-r', label: '取指令' },
  ],
};
