'use strict';
// 所有頁面共用的地圖：收包路徑
module.exports = {
  boxes: [
    { id: 'nic', label: 'virtio 網卡', kind: 'hw', at: [0, 0], span: [3, 2], value: true },
    { id: 'irq', label: 'skb_recv_done', kind: 'code', at: [4.5, 0], span: [3, 2], value: true },
    { id: 'poll', label: 'virtnet_poll', kind: 'code', at: [4.5, 3.5], span: [3, 2], value: true },
    { id: 'buf', label: '收包緩衝區（page 的一段）', kind: 'mem', at: [0, 3.5], span: [3, 2], value: true },
    { id: 'gro', label: 'GRO', kind: 'code', at: [9, 3.5], span: [3, 2], value: true },
    { id: 'list', label: 'gro->rx_list', kind: 'mem', at: [9, 7], span: [3, 2], value: true },
    { id: 'core', label: '__netif_receive_skb', kind: 'code', at: [4.5, 7], span: [3, 2], value: true },
    { id: 'ip', label: 'IP 層', kind: 'code', at: [0, 7], span: [3, 2], value: true },
  ],
  links: [
    { id: 'dma', from: 'nic', to: 'buf', kind: 'dma-w', label: '寫入封包' },
    { id: 'int', from: 'nic', to: 'irq', kind: 'irq', label: '中斷' },
    { id: 'sched', from: 'irq', to: 'poll', kind: 'signal', label: '排程 NAPI' },
    { id: 'read', from: 'poll', to: 'buf', kind: 'mem-r' },
    { id: 'togro', from: 'poll', to: 'gro', kind: 'call' },
    { id: 'put', from: 'gro', to: 'list', kind: 'mem-w', label: '掛上清單' },
    { id: 'flush', from: 'list', to: 'core', kind: 'call', label: '整串交出' },
    { id: 'toip', from: 'core', to: 'ip', kind: 'call' },
  ],
};
