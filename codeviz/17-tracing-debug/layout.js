'use strict';
// 共用地圖：由上往下排，連線都是垂直線，總寬 4.75 欄，390px 不用滑就看得到全部。
// 上排是兩處指令記憶體（原地、slot），中間是 CPU，下面是例外處理，最下排是 handler 和探針狀態。
// CPU 左右各留一條空道，給 例外處理 → 原地（改指令）和 例外處理 → slot（填 slot）。
module.exports = {
  boxes: [
    { id: 'text', label: 'kernel 程式碼（唯讀）', kind: 'mem', at: [0, 0], span: [2.3, 1.45], fields: [['+0', '指令 1', 'i0'], ['+4', '指令 2', 'i1']] },
    { id: 'slot', label: 'slot（可執行記憶體）', kind: 'mem', at: [2.45, 0], span: [2.3, 1.45], fields: [['+0', '指令 1', 's0'], ['+4', '斷點 2', 's1']] },
    { id: 'cpu', label: 'CPU 和例外框', kind: 'regs', at: [1.1, 2.25], span: [2.55, 2.4], fields: [['', 'pc', 'pc'], ['', 'DAIF', 'daif'], ['', '例外框 pc', 'fpc'], ['', '例外框 DAIF', 'fdaif']] },
    { id: 'exc', label: '例外處理與註冊程式', kind: 'code', at: [0, 5.35], span: [4.75, 0.95], value: true },
    { id: 'user', label: '你的 handler', kind: 'code', at: [0, 7], span: [2.3, 1.8], value: true },
    { id: 'kcb', label: '每 CPU 探針狀態', kind: 'struct', at: [2.45, 7], span: [2.3, 1.8], fields: [['', 'current', 'cur'], ['', 'status', 'st'], ['', 'saved', 'saved']] },
  ],
  links: [
    { id: 'patch', from: 'exc', to: 'text', kind: 'mem-w', label: '改指令', off: 0.24 },
    { id: 'fill', from: 'exc', to: 'slot', kind: 'mem-w', label: '填 slot', off: 0.76 },
    { id: 'trap', from: 'cpu', to: 'exc', kind: 'signal', label: '同步例外', off: 0.25 },
    { id: 'setpc', from: 'exc', to: 'cpu', kind: 'mem-w', label: '改例外框', off: 0.6 },
    { id: 'call', from: 'exc', to: 'user', kind: 'call', label: '呼叫' },
    { id: 'state', from: 'exc', to: 'kcb', kind: 'mem-w', label: '記狀態' },
    { id: 'fetch', from: 'cpu', to: 'text', kind: 'mem-r', label: '取指令' },
    { id: 'run', from: 'cpu', to: 'slot', kind: 'mem-r', label: '取指令' },
  ],
};
