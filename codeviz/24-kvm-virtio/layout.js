'use strict';
// 本章共用地圖：一個 virtio 要求
module.exports = {
  boxes: [
    { id: 'drv', label: 'guest 的 virtio driver', kind: 'code', at: [0, 0], span: [3.4, 1.6], value: true },
    { id: 'kvm', label: 'host KVM', kind: 'code', at: [4.6, 0], span: [2.8, 1.6], value: true },
    { id: 'dev', label: '裝置端（QEMU 或 vhost）', kind: 'code', at: [8.6, 0], span: [3.4, 1.6], value: true },
    { id: 'desc', label: 'descriptor table', kind: 'mem', at: [4.6, 3.2], span: [2.8, 1.6], value: true },
    { id: 'vgic', label: 'vGIC', kind: 'hw', at: [4.6, 8.4], span: [2.8, 1.4], value: true },
  ],
  rings: [
    { id: 'avail', label: 'available ring', at: [0.2, 4.4], span: [3, 3], size: 4 },
    { id: 'used', label: 'used ring', at: [8.8, 4.4], span: [3, 3], size: 4 },
  ],
  links: [
    { id: 'fill', from: 'drv', to: 'desc', kind: 'mem-w', label: '填格子', route: 'vh', off: 0.8 },
    { id: 'pub', from: 'drv', to: 'avail', kind: 'mem-w', label: '發布' },
    { id: 'kick', from: 'drv', to: 'kvm', kind: 'mmio-w', label: '敲門' },
    { id: 'ev', from: 'kvm', to: 'dev', kind: 'signal', label: 'eventfd' },
    { id: 'rda', from: 'dev', to: 'avail', kind: 'mem-r', label: '讀 head', route: 'vh', off: 0.05, offTo: 0.5 },
    { id: 'rdd', from: 'dev', to: 'desc', kind: 'mem-r', label: '讀描述', route: 'vh', off: 0.12 },
    { id: 'wu', from: 'dev', to: 'used', kind: 'mem-w', label: '寫完成' },
    { id: 'sig', from: 'dev', to: 'vgic', kind: 'signal', label: 'irqfd', route: 'vh', off: 0.93, offTo: 0.5 },
    { id: 'irq', from: 'vgic', to: 'drv', kind: 'irq', label: '中斷', off: 0.1, offTo: 0.97 },
    { id: 'rdu', from: 'drv', to: 'used', kind: 'mem-r', label: '收回', route: 'vh', off: 0.9, offTo: 0.8 },
  ],
};
