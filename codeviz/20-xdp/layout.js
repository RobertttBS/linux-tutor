'use strict';
// 本章共用地圖：AF_XDP copy 模式收包
module.exports = {
  boxes: [
    { id: 'nic', label: '網卡（virtio-net）', kind: 'hw', at: [0, 0], span: [2.8, 1.4] },
    { id: 'drv', label: 'driver 的 NAPI poll', kind: 'code', at: [3.8, 0], span: [3, 1.4], value: true },
    { id: 'xdp', label: 'XDP 程式', kind: 'code', at: [8, 0], span: [3, 1.4], value: true },
    { id: 'page', label: '收包頁（page pool）', kind: 'mem', at: [0, 2.8], span: [2.8, 1.6], value: true },
    { id: 'xsk', label: 'AF_XDP 核心端', kind: 'code', at: [8, 2.8], span: [3, 1.6], value: true },
    { id: 'umem', label: 'UMEM（4 個 chunk）', kind: 'struct', at: [0, 5.8], span: [3, 3.4],
      fields: [['0x0000', 'chunk 0', 'c0'], ['0x1000', 'chunk 1', 'c1'], ['0x2000', 'chunk 2', 'c2'], ['0x3000', 'chunk 3', 'c3']] },
    { id: 'app', label: 'user space 程式', kind: 'code', at: [3.8, 9.6], span: [7.2, 1.4], value: true },
  ],
  rings: [
    { id: 'fq', label: 'fill ring', at: [3.8, 5.6], span: [3, 3], size: 4 },
    { id: 'rx', label: 'RX ring', at: [8, 5.6], span: [3, 3], size: 4 },
  ],
  links: [
    { id: 'dma', from: 'nic', to: 'page', kind: 'dma-w', label: 'DMA 寫入' },
    { id: 'run', from: 'drv', to: 'xdp', kind: 'call', label: '執行' },
    { id: 'redir', from: 'xdp', to: 'xsk', kind: 'call', label: 'redirect' },
    { id: 'ret', from: 'xsk', to: 'page', kind: 'mem-w', label: '歸還頁', off: 0.25 },
    { id: 'fqr', from: 'xsk', to: 'fq', kind: 'mem-r', label: '取位址', off: 0.8 },
    { id: 'copy', from: 'page', to: 'umem', kind: 'mem-w', label: 'memcpy' },
    { id: 'rxw', from: 'xsk', to: 'rx', kind: 'mem-w', label: '寫 descriptor' },
    { id: 'appf', from: 'app', to: 'fq', kind: 'mem-w', label: '補位址' },
    { id: 'appr', from: 'app', to: 'rx', kind: 'mem-r', label: '讀' },
  ],
};
