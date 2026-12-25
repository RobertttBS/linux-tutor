'use strict';
// 本章共用地圖：一個 virtio 要求
// 兩端放左右兩條直欄，中間由上到下放雙方都碰的東西，箭頭全部水平。總寬 4.9 欄，390px 螢幕放得下。
module.exports = {
  boxes: [
    { id: 'drv', label: 'driver', kind: 'code', at: [1.55, 0], span: [1.2, 11.2], value: true },
    { id: 'kvm', label: 'KVM', kind: 'code', at: [3.25, 0], span: [1.5, 1.4], value: true },
    { id: 'dev', label: '裝置端', kind: 'code', at: [5.25, 0], span: [1.2, 11.2], value: true },
    { id: 'desc', label: 'desc 表', kind: 'mem', at: [3.25, 2.1], span: [1.5, 1.5], value: true },
    { id: 'vgic', label: 'vGIC', kind: 'hw', at: [3.25, 9.8], span: [1.5, 1.4], value: true },
  ],
  rings: [
    { id: 'avail', label: 'avail', at: [3.1, 4], span: [1.8, 2.6], size: 4 },
    { id: 'used', label: 'used', at: [3.1, 7], span: [1.8, 2.6], size: 4 },
  ],
  links: [
    { id: 'fill', from: 'drv', to: 'desc', kind: 'mem-w', label: '填格子' },
    { id: 'pub', from: 'drv', to: 'avail', kind: 'mem-w', label: '發布' },
    { id: 'kick', from: 'drv', to: 'kvm', kind: 'mmio-w', label: '敲門' },
    { id: 'ev', from: 'kvm', to: 'dev', kind: 'signal', label: 'eventfd' },
    { id: 'rda', from: 'dev', to: 'avail', kind: 'mem-r', label: '讀 head' },
    { id: 'rdd', from: 'dev', to: 'desc', kind: 'mem-r', label: '讀描述' },
    { id: 'wu', from: 'dev', to: 'used', kind: 'mem-w', label: '寫完成' },
    { id: 'sig', from: 'dev', to: 'vgic', kind: 'signal', label: 'irqfd' },
    { id: 'irq', from: 'vgic', to: 'drv', kind: 'irq', label: '中斷' },
    { id: 'rdu', from: 'drv', to: 'used', kind: 'mem-r', label: '收回' },
  ],
};
