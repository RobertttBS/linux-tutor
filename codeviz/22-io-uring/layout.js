'use strict';
module.exports = {
  boxes: [
    { id: 'user', label: '應用程式', kind: 'code', at: [4, 0], span: [5, 1.3], value: true },
    { id: 'shm', label: '共享記憶體', kind: 'mem', at: [4, 2], span: [5, 3] },
    { id: 'core', label: 'io_uring 提交與完成', kind: 'code', at: [4, 5.8], span: [5, 1.6], value: true },
    { id: 'rw', label: 'io_read', kind: 'code', at: [4, 8.2], span: [5, 1.6], value: true },
    { id: 'wake', label: '解鎖 callback', kind: 'code', at: [4, 10.8], span: [5, 1.6], value: true },
    { id: 'pc', label: 'page cache 的 folio', kind: 'mem', at: [9.8, 8.2], span: [2.2, 1.6], value: true },
    { id: 'disk', label: '磁碟', kind: 'hw', at: [9.8, 10.8], span: [2.2, 1.6], value: true },
    { id: 'tw', label: 'task_work 清單', kind: 'mem', at: [0, 10.8], span: [3, 1.6], value: true },
  ],
  rings: [
    { id: 'sq', label: 'SQ', parent: 'shm', at: [0, 0], span: [2, 3], size: 4 },
    { id: 'cq', label: 'CQ', parent: 'shm', at: [3, 0], span: [2, 3], size: 4 },
  ],
  links: [
    { id: 'fill', from: 'user', to: 'sq', kind: 'mem-w', label: '填 SQE、推 tail', off: 0.8 },
    { id: 'enter', from: 'user', to: 'core', kind: 'call', label: 'io_uring_enter' },
    { id: 'take', from: 'core', to: 'sq', kind: 'mem-r', label: '取 SQE' },
    { id: 'issue', from: 'core', to: 'rw', kind: 'call', label: 'issue' },
    { id: 'look', from: 'rw', to: 'pc', kind: 'mem-r', label: '查／複製' },
    { id: 'io', from: 'pc', to: 'disk', kind: 'dma-w', label: '讀進 folio' },
    { id: 'arm', from: 'rw', to: 'wake', kind: 'mem-w', label: '掛 callback' },
    { id: 'irq', from: 'disk', to: 'wake', kind: 'irq', label: '完成、解鎖' },
    { id: 'queue', from: 'wake', to: 'tw', kind: 'signal', label: '排 task_work' },
    { id: 'run', from: 'tw', to: 'core', kind: 'call', label: '重新提交', route: 'vh' },
    { id: 'post', from: 'core', to: 'cq', kind: 'mem-w', label: '寫 CQE' },
    { id: 'reap', from: 'user', to: 'cq', kind: 'mem-r', label: '收 CQE', off: 0.8 },
  ],
};
