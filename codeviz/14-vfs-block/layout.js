'use strict';
// 共用地圖：process、VFS、dcache、page cache、block 層、裝置
module.exports = {
  boxes: [
    { id: 'user', label: 'process：open / read', kind: 'code', at: [0, 0], span: [12, 1.2] },
    { id: 'vfs', label: 'VFS：path walk、vfs_read', kind: 'code', at: [0, 2.4], span: [6, 1.6], value: true },
    { id: 'dc', label: 'dentry cache', kind: 'mem', at: [7, 2.4], span: [5, 1.6], value: true },
    { id: 'fs', label: '檔案系統：ext4', kind: 'code', at: [0, 5.2], span: [6, 1.6], value: true },
    { id: 'pc', label: 'page cache', kind: 'mem', at: [7, 5.2], span: [5, 1.6], value: true },
    { id: 'blk', label: 'block 層：bio → request', kind: 'code', at: [0, 8], span: [6, 1.6], value: true },
    { id: 'dev', label: 'virtio 磁碟', kind: 'hw', at: [7, 8], span: [5, 1.6], value: true },
  ],
  links: [
    { id: 'sys', from: 'user', to: 'vfs', kind: 'call', label: 'system call' },
    { id: 'look', from: 'vfs', to: 'dc', kind: 'mem-r', label: '查 (父, 名字)' },
    { id: 'ask', from: 'vfs', to: 'fs', kind: 'call', label: '->lookup / ->read_iter' },
    { id: 'page', from: 'vfs', to: 'pc', kind: 'mem-r', label: '找 folio' },
    { id: 'fill', from: 'fs', to: 'pc', kind: 'mem-w', label: '配 folio' },
    { id: 'bio', from: 'fs', to: 'blk', kind: 'call', label: 'submit_bio' },
    { id: 'io', from: 'blk', to: 'dev', kind: 'mmio-w', label: 'queue_rq' },
    { id: 'irq', from: 'dev', to: 'blk', kind: 'irq', label: '完成', off: 0.8, offTo: 0.8 },
    { id: 'wake', from: 'blk', to: 'pc', kind: 'signal', label: 'folio_end_read' },
  ],
};
