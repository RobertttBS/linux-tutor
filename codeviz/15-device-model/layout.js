'use strict';
// 共用地圖：由上往下排，連線都是垂直線。
// 上排是硬體描述和使用者，接著是 driver core 和兩個 driver，下面是兩個裝置物件和兩條等待清單。
// 三條空道：最左邊給 core → tutor-con，兩個 driver 中間給 core → tutor-sup，最右邊給 core → deferred pending。
// 總寬不超過 4.88 欄，390px 不用滑就看得到全部。
module.exports = {
  boxes: [
    { id: 'dt', label: 'device tree', kind: 'mem', at: [0, 0], span: [2.35, 0.95], value: true },
    { id: 'udev', label: '使用者 insmod', kind: 'code', at: [2.5, 0], span: [2.38, 0.95], value: true },
    { id: 'core', label: 'driver core', kind: 'code', at: [0, 1.85], span: [4.88, 0.95], value: true },
    { id: 'drsup', label: 'sup driver', kind: 'code', at: [0.3, 3.75], span: [1.6, 0.95], value: true },
    { id: 'drcon', label: 'con driver', kind: 'code', at: [2.15, 3.75], span: [1.65, 0.95], value: true },
    { id: 'dsup', label: 'tutor-sup（裝置）', kind: 'struct', at: [0.3, 5.6], span: [2.25, 1.4], fields: [['', 'driver', 'drv'], ['', 'drvdata', 'data']] },
    { id: 'act', label: 'deferred active', kind: 'mem', at: [2.65, 5.6], span: [1.94, 0.95], value: true },
    { id: 'dcon', label: 'tutor-con（裝置）', kind: 'struct', at: [0, 7.5], span: [2.55, 1.4], fields: [['', 'driver', 'drv'], ['', 'devres', 'res']] },
    { id: 'pend', label: 'deferred pending', kind: 'mem', at: [2.65, 7.5], span: [2.23, 0.95], value: true },
  ],
  links: [
    { id: 'mk', from: 'dt', to: 'core', kind: 'mem-r', label: '讀節點' },
    { id: 'new', from: 'core', to: 'dsup', kind: 'mem-w', label: '建物件', off: 0.785 },
    { id: 'newc', from: 'core', to: 'dcon', kind: 'mem-w', label: '建物件', off: 0.05 },
    { id: 'reg', from: 'udev', to: 'core', kind: 'call', label: '註冊 driver' },
    { id: 'pcon', from: 'core', to: 'drcon', kind: 'call', label: 'probe' },
    { id: 'psup', from: 'core', to: 'drsup', kind: 'call', label: 'probe' },
    { id: 'look', from: 'drcon', to: 'dsup', kind: 'mem-r', label: '查 drvdata' },
    { id: 'put', from: 'core', to: 'pend', kind: 'mem-w', label: '掛上清單', off: 0.94 },
    { id: 'mv', from: 'pend', to: 'act', kind: 'signal', label: 'trigger' },
    { id: 're', from: 'act', to: 'drcon', kind: 'call', label: '重試' },
  ],
};
