'use strict';
// 本章共用地圖：一個 virtio 要求。由上往下排：driver 在最上面，裝置端在最下面，中間是雙方都碰的東西，連線都是垂直線。
// 左右兩邊各留一條空道給 KVM → 裝置端、裝置端 → vGIC；兩個環中間留空道給 driver → desc 表。
// 環的指標名（idx、seen、last）寫在右上和右下，所以連到環的線都落在環的中線或左半邊。
// 總寬不超過 4.75 欄，390px 不用滑就看得到全部。
module.exports = {
  boxes: [
    { id: 'drv', label: 'driver', kind: 'code', at: [0, 0], span: [4.7, 0.95], value: true },
    { id: 'kvm', label: 'KVM', kind: 'code', at: [0, 1.95], span: [1.45, 0.95], value: true },
    { id: 'vgic', label: 'vGIC', kind: 'hw', at: [3.25, 1.95], span: [1.45, 0.95], value: true },
    { id: 'desc', label: 'desc 表', kind: 'mem', at: [1.65, 7.1], span: [1.6, 0.95], value: true },
    { id: 'dev', label: '裝置端', kind: 'code', at: [0, 9.35], span: [4.7, 0.95], value: true },
  ],
  rings: [
    { id: 'avail', label: 'avail', at: [0.65, 3.3], span: [1.7, 2.6], size: 4 },
    { id: 'used', label: 'used', at: [2.6, 3.3], span: [1.7, 2.6], size: 4 },
  ],
  links: [
    { id: 'fill', from: 'drv', to: 'desc', kind: 'mem-w', label: '填格子', off: 0.62 },
    { id: 'pub', from: 'drv', to: 'avail', kind: 'mem-w', label: '發布', off: 0.52 },
    { id: 'kick', from: 'drv', to: 'kvm', kind: 'mmio-w', label: '敲門' },
    { id: 'ev', from: 'kvm', to: 'dev', kind: 'signal', label: 'eventfd', off: 0.2 },
    { id: 'rda', from: 'dev', to: 'avail', kind: 'mem-r', label: '讀 head', off: 0.23 },
    { id: 'rdd', from: 'dev', to: 'desc', kind: 'mem-r', label: '讀描述', off: 0.85 },
    { id: 'wu', from: 'dev', to: 'used', kind: 'mem-w', label: '寫完成', off: 0.46 },
    { id: 'sig', from: 'dev', to: 'vgic', kind: 'signal', label: 'irqfd', off: 0.9 },
    { id: 'irq', from: 'vgic', to: 'drv', kind: 'irq', label: '中斷' },
    { id: 'rdu', from: 'drv', to: 'used', kind: 'mem-r', label: '收回', off: 0.28 },
  ],
};
