'use strict';
// 共用地圖：process、VFS、dcache、page cache、block 層、裝置
// 左欄由上到下是呼叫的方向，右欄是快取和裝置。
// look、page、wake 先水平走一長段再轉進方塊，標籤（含種類，約 2.8 欄）才放得下，不蓋到方塊。
// dev 在 blk 右下方：io 由上方進，irq 由下方回，390px 停在 blk 時「中斷」標籤才放得下。
// 左欄不超過 3.2 欄，390px（看得到約 4.9 欄）才放得下重點方塊和標籤。
module.exports = {
  boxes: [
    { id: 'user', label: 'process：open / read', kind: 'code', at: [0, 0], span: [3.25, 0.85] },
    { id: 'dc', label: 'dentry cache', kind: 'mem', at: [5.6, 0], span: [2.4, 1.05], value: true },
    { id: 'vfs', label: 'VFS：path walk、vfs_read', kind: 'code', at: [0, 1.75], span: [3.25, 1.15], value: true },
    { id: 'fs', label: '檔案系統：ext4', kind: 'code', at: [0, 3.8], span: [2.15, 1.1], value: true },
    { id: 'pc', label: 'page cache', kind: 'mem', at: [5, 3.8], span: [3, 1.1], value: true },
    { id: 'blk', label: 'block 層：bio → request', kind: 'code', at: [0, 5.8], span: [3.25, 1.25], value: true },
    { id: 'dev', label: 'virtio 磁碟', kind: 'hw', at: [5.8, 7.55], span: [2.2, 1.05], value: true },
  ],
  links: [
    { id: 'sys', from: 'user', to: 'vfs', kind: 'call', label: 'system call' },
    { id: 'look', from: 'vfs', to: 'dc', kind: 'mem-r', label: '查 (父, 名字)', off: 0.3, offTo: 0.6 },
    { id: 'ask', from: 'vfs', to: 'fs', kind: 'call', label: '->lookup / ->read_iter' },
    { id: 'page', from: 'vfs', to: 'pc', kind: 'mem-r', label: '找 folio', off: 0.75, offTo: 0.65 },
    { id: 'fill', from: 'fs', to: 'pc', kind: 'mem-r', label: '取 folio' },
    { id: 'bio', from: 'fs', to: 'blk', kind: 'call', label: 'submit_bio' },
    { id: 'io', from: 'blk', to: 'dev', kind: 'mmio-w', label: 'queue_rq', off: 0.82, offTo: 0.5 },
    { id: 'irq', from: 'dev', to: 'blk', kind: 'irq', label: '完成', off: 0.5, offTo: 0.7 },
    { id: 'wake', from: 'blk', to: 'pc', kind: 'signal', label: 'folio_end_read', off: 0.15, offTo: 0.65 },
  ],
};
