'use strict';
// 所有頁面共用的地圖：收包路徑，U 形，連線都是垂直線。
// 左邊往下：網卡 → 緩衝區／中斷 → virtnet_poll → GRO → rx_list；右邊往上：rx_list → __netif_receive_skb → IP 層。
// 只排五列，桌機才看得到下面的指標圖。總寬不超過 4.75 欄，390px 不用滑就看得到全部。
module.exports = {
  boxes: [
    { id: 'nic', label: 'virtio 網卡', kind: 'hw', at: [0, 0], span: [4.7, 0.95], value: true },
    { id: 'buf', label: '收包緩衝區（page 的一段）', kind: 'mem', at: [0, 1.6], span: [2.6, 0.95], value: true },
    { id: 'irq', label: 'skb_recv_done', kind: 'code', at: [2.7, 1.6], span: [2, 0.95], value: true },
    { id: 'poll', label: 'virtnet_poll', kind: 'code', at: [0, 3.2], span: [3.1, 0.95], value: true },
    { id: 'gro', label: 'GRO', kind: 'code', at: [0, 4.8], span: [2.15, 0.95], value: true },
    { id: 'list', label: 'gro->rx_list', kind: 'mem', at: [0, 6.4], span: [4.7, 0.95], value: true },
    { id: 'core', label: '__netif_receive_skb', kind: 'code', at: [2.25, 4.8], span: [2.45, 0.95], value: true },
    { id: 'ip', label: 'IP 層', kind: 'code', at: [3.2, 3.2], span: [1.5, 0.95], value: true },
  ],
  links: [
    { id: 'dma', from: 'nic', to: 'buf', kind: 'dma-w', label: '寫入封包' },
    { id: 'int', from: 'nic', to: 'irq', kind: 'irq', label: '中斷' },
    { id: 'sched', from: 'irq', to: 'poll', kind: 'signal', label: '排程 NAPI' },
    { id: 'read', from: 'poll', to: 'buf', kind: 'mem-r' },
    { id: 'togro', from: 'poll', to: 'gro', kind: 'call' },
    { id: 'put', from: 'gro', to: 'list', kind: 'mem-w', label: '掛上清單' },
    { id: 'flush', verb: '整串交出', from: 'list', to: 'core', kind: 'call' },
    { id: 'toip', from: 'core', to: 'ip', kind: 'call' },
  ],
};
