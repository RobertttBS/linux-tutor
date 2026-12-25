'use strict';
// 本章共用地圖
// 中間一欄由上到下是 XArray、folio、串列；連線都是直線。
// xa 左邊留一條空道給 app → folio，xa 和 folio 右邊留一條給 rc → inactive。
// 重點會同時亮的方塊（xa／folio／in、in／ac）合計不超過 4.6 欄，390px 才看得到全部。
// wb 排在 io 前面：io 靠右，手機捲到 folio 時「讀入」的標籤才不會被面板左緣切掉。
module.exports = {
  boxes: [
    { id: 'app', label: '行程（read / mmap / write）', kind: 'code', at: [0, 0], span: [3.8, 0.85] },
    { id: 'rc', label: '回收（kswapd 或配置者自己）', kind: 'code', at: [4.2, 0], span: [3.8, 0.85] },
    { id: 'xa', label: 'address_space 的 XArray', kind: 'struct', at: [1.8, 1.75], span: [2.9, 1], value: true },
    { id: 'folio', label: 'folio', kind: 'struct', at: [1, 3.65], span: [3.7, 1], value: true },
    { id: 'disk', label: '磁碟：檔案系統與 swap', kind: 'mem', at: [0, 5.55], span: [2.6, 1], value: true },
    { id: 'in', label: 'inactive LRU', kind: 'mem', at: [3.4, 5.55], span: [2, 1], value: true },
    { id: 'ac', label: 'active LRU', kind: 'mem', at: [6.3, 5.55], span: [1.7, 1], value: true },
  ],
  links: [
    { id: 'look', from: 'app', to: 'xa', kind: 'mem-r', label: '查找' },
    { id: 'ins', from: 'app', to: 'folio', kind: 'call', label: '建立／標記', off: 0.14 },
    { id: 'wb', from: 'folio', to: 'disk', kind: 'dma-r', label: '寫出' },
    { id: 'io', from: 'disk', to: 'folio', kind: 'dma-w', label: '讀入' },
    { id: 'lru', from: 'folio', to: 'in', kind: 'mem-w', label: '掛上串列' },
    { id: 'scan', from: 'rc', to: 'in', kind: 'mem-r', label: '從尾端摘', off: 0.72 },
    { id: 'drop', from: 'rc', to: 'xa', kind: 'mem-w', label: '換成 shadow' },
    { id: 'up', from: 'in', to: 'ac', kind: 'mem-w', label: '升', off: 0.3 },
    { id: 'dn', from: 'ac', to: 'in', kind: 'mem-w', label: '降', off: 0.7 },
    { id: 'act', from: 'folio', to: 'ac', kind: 'mem-w', label: '直接進 active' },
  ],
};
