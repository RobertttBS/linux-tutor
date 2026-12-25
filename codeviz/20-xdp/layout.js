'use strict';
// 三頁共用地圖：AF_XDP copy 模式收包。由上往下排，連線都是垂直線。
// 左欄是資料（網卡 → 收包頁 → UMEM），右欄是程式（driver → XDP 程式、AF_XDP kernel 端），下面是兩個 ring 和使用者空間。
// redirect 由 driver 呼叫 xdp_do_redirect()，不是 XDP 程式呼叫；收包頁和 XDP 程式之間的空道就是留給它的。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。
module.exports = {
  boxes: [
    { id: 'nic', label: '網卡（virtio-net）', kind: 'hw', at: [0, 0], span: [2.25, 1.1] },
    { id: 'drv', label: 'driver NAPI poll', kind: 'code', at: [2.3, 0], span: [2.4, 1.1], value: true },
    { id: 'page', label: '收包頁（page pool）', kind: 'mem', at: [0, 1.85], span: [2.4, 1.1], value: true },
    { id: 'xdp', label: 'XDP 程式', kind: 'code', at: [2.75, 1.85], span: [1.95, 1.1], value: true },
    { id: 'umem', label: 'UMEM 4×4 KB', kind: 'struct', at: [0, 3.7], span: [2, 2.3],
      fields: [['', 'chunk 0', 'c0'], ['', 'chunk 1', 'c1'], ['', 'chunk 2', 'c2'], ['', 'chunk 3', 'c3']] },
    { id: 'xsk', label: 'AF_XDP kernel 端', kind: 'code', at: [2.1, 3.7], span: [2.6, 2.3], value: true },
    { id: 'app', label: '使用者空間程式', kind: 'code', at: [0, 9.8], span: [4.7, 1.1], value: true },
  ],
  rings: [
    { id: 'fq', label: 'fill ring', at: [1.24, 6.45], span: [1.92, 3], size: 4 },
    { id: 'rx', label: 'RX ring', at: [2.78, 6.45], span: [1.92, 3], size: 4 },
  ],
  links: [
    { id: 'dma', from: 'nic', to: 'page', kind: 'dma-w', label: '封包' },
    { id: 'run', from: 'drv', to: 'xdp', kind: 'call', label: '執行' },
    { id: 'redir', from: 'drv', to: 'xsk', kind: 'call', label: 'redirect', off: 0.1 },
    { id: 'ret', from: 'xsk', to: 'page', kind: 'call', label: '歸還頁' },
    { id: 'fqr', from: 'xsk', to: 'fq', kind: 'mem-r', label: '取位址', off: 0.3 },
    { id: 'copy', verb: '複製', from: 'page', to: 'umem', kind: 'mem-w', label: 'memcpy' },
    { id: 'rxw', from: 'xsk', to: 'rx', kind: 'mem-w', label: 'RX ring' },
    { id: 'appf', from: 'app', to: 'fq', kind: 'mem-w', label: '補位址' },
    { id: 'appr', from: 'app', to: 'rx', kind: 'mem-r', label: 'descriptor' },
    { id: 'appu', verb: '讀', from: 'app', to: 'umem', kind: 'mem-r', label: '封包', off: 0.3 },
  ],
};
