'use strict';
// 共用地圖：左邊是硬體描述，中間是 core，右邊是兩個 module；下排是兩個裝置物件和等待清單
module.exports = {
  boxes: [
    { id: 'dt', label: 'device tree', kind: 'mem', at: [0, 0], span: [3, 1.8], value: true },
    { id: 'core', label: 'driver core', kind: 'code', at: [4.5, 0], span: [3, 1.8], value: true },
    { id: 'udev', label: '使用者 insmod', kind: 'code', at: [9, 0], span: [3, 1.8], value: true },
    { id: 'dsup', label: 'tutor-sup（裝置）', kind: 'struct', at: [0, 6], span: [3.4, 2], fields: [['', 'driver', 'drv'], ['', 'drvdata', 'data']] },
    { id: 'dcon', label: 'tutor-con（裝置）', kind: 'struct', at: [0, 2.8], span: [3.4, 2.2], fields: [['', 'driver', 'drv'], ['', 'devres', 'res']] },
    { id: 'drsup', label: 'sup driver', kind: 'code', at: [9, 3], span: [3, 1.8], value: true },
    { id: 'drcon', label: 'con driver', kind: 'code', at: [9, 6], span: [3, 2], value: true },
    { id: 'pend', label: 'deferred pending', kind: 'mem', at: [4.5, 9.6], span: [3, 1.8], value: true },
    { id: 'act', label: 'deferred active', kind: 'mem', at: [9, 9.6], span: [3, 1.8], value: true },
  ],
  links: [
    { id: 'mk', from: 'dt', to: 'core', kind: 'mem-r', label: '讀節點' },
    { id: 'new', from: 'core', to: 'dsup', kind: 'mem-w', label: '建物件', route: 'vh' },
    { id: 'newc', from: 'core', to: 'dcon', kind: 'mem-w', label: '建物件', route: 'vh', off: 0.3 },
    { id: 'reg', from: 'udev', to: 'core', kind: 'call', label: '註冊 driver' },
    { id: 'pcon', from: 'core', to: 'drcon', kind: 'call', label: 'probe', route: 'vh', off: 0.75, offTo: 0.25 },
    { id: 'psup', from: 'core', to: 'drsup', kind: 'call', label: 'probe', route: 'vh', off: 0.9 },
    { id: 'look', from: 'drcon', to: 'dsup', kind: 'mem-r', label: '查 drvdata', offTo: 0.6 },
    { id: 'put', from: 'core', to: 'pend', kind: 'mem-w', label: '掛上清單', off: 0.5 },
    { id: 'mv', from: 'pend', to: 'act', kind: 'signal', label: 'trigger' },
    { id: 're', from: 'act', to: 'drcon', kind: 'call', label: '重試' },
  ],
};
