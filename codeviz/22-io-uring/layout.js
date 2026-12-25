'use strict';
// 三頁共用的地圖。由上往下排，連線都是垂直線：應用程式 → 兩個環 → io_uring → io_read → folio／callback → 磁碟。
// 共享記憶體左邊留一條空道給 應用程式 → io_uring 的系統呼叫。
// io_read 的左緣要比「解鎖 callback」的右緣更左，掛 callback 的線才會是垂直的。
// 環往右放，連到 SQ 的線才不會穿過「共享記憶體」這幾個字。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。
module.exports = {
  boxes: [
    { id: 'user', label: '應用程式', kind: 'code', at: [0, 0], span: [4.7, 0.95], value: true },
    { id: 'shm', label: '共享記憶體', kind: 'mem', at: [0.65, 1.75], span: [4.05, 2.7] },
    { id: 'core', label: 'io_uring 提交與完成', kind: 'code', at: [0, 5.25], span: [4.7, 0.95], value: true },
    { id: 'tw', label: 'task_work 清單', kind: 'mem', at: [0, 6.95], span: [1.77, 0.95], value: true },
    { id: 'rw', label: 'io_read', kind: 'code', at: [1.8, 6.95], span: [2.9, 0.95], value: true },
    { id: 'wake', label: '解鎖 callback', kind: 'code', at: [0, 8.65], span: [2.2, 0.95], value: true },
    { id: 'pc', label: 'page cache 的 folio', kind: 'mem', at: [2.28, 8.65], span: [2.42, 0.95], value: true },
    { id: 'disk', label: '磁碟', kind: 'hw', at: [0, 10.35], span: [4.7, 0.95], value: true },
  ],
  rings: [
    { id: 'sq', label: 'SQ', parent: 'shm', at: [0.75, 0], span: [1.5, 2.7], size: 4 },
    { id: 'cq', label: 'CQ', parent: 'shm', at: [2.35, 0], span: [1.5, 2.7], size: 4 },
  ],
  links: [
    { id: 'fill', from: 'user', to: 'sq', kind: 'mem-w', label: '填 SQE、推 tail' },
    { id: 'enter', verb: '系統呼叫', from: 'user', to: 'core', kind: 'call', label: 'enter', off: 0.07 },
    { id: 'take', from: 'core', to: 'sq', kind: 'mem-r', label: '取 SQE' },
    { id: 'issue', from: 'core', to: 'rw', kind: 'call', label: 'issue' },
    { id: 'look', from: 'rw', to: 'pc', kind: 'mem-r', label: '查／複製' },
    { id: 'io', from: 'disk', to: 'pc', kind: 'dma-w', label: '讀進 folio' },
    { id: 'arm', from: 'rw', to: 'wake', kind: 'mem-w', label: '掛 callback' },
    { id: 'irq', from: 'disk', to: 'wake', kind: 'irq', label: '完成、解鎖' },
    { id: 'queue', from: 'wake', to: 'tw', kind: 'signal', label: '排 task_work' },
    { id: 'run', from: 'tw', to: 'core', kind: 'call', label: '重新提交' },
    { id: 'post', from: 'core', to: 'cq', kind: 'mem-w', label: '寫 CQE' },
    { id: 'reap', from: 'user', to: 'cq', kind: 'mem-r', label: '收 CQE' },
  ],
};
