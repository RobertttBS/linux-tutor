'use strict';
// 本章共用地圖
module.exports = {
  boxes: [
    { id: 'app', label: '行程（read / mmap / write）', kind: 'code', at: [0, 0], span: [4, 1.6] },
    { id: 'rc', label: '回收（kswapd 或配置者自己）', kind: 'code', at: [8, 0], span: [4, 1.6] },
    { id: 'xa', label: 'address_space 的 XArray', kind: 'struct', at: [0, 3.2], span: [3.6, 2], value: true },
    { id: 'folio', label: 'folio', kind: 'struct', at: [4.2, 3.2], span: [3.6, 2], value: true },
    { id: 'in', label: 'inactive LRU', kind: 'mem', at: [8.4, 2.8], span: [3.6, 1.6], value: true },
    { id: 'ac', label: 'active LRU', kind: 'mem', at: [8.4, 5.2], span: [3.6, 1.6], value: true },
    { id: 'disk', label: '磁碟：檔案系統與 swap', kind: 'mem', at: [0, 7], span: [7.8, 1.4], value: true },
  ],
  links: [
    { id: 'look', from: 'app', to: 'xa', kind: 'mem-r', label: '查找' },
    { id: 'ins', from: 'app', to: 'folio', kind: 'call', label: '建立／標記' },
    { id: 'io', from: 'disk', to: 'folio', kind: 'dma-w', label: '讀入' },
    { id: 'wb', from: 'folio', to: 'disk', kind: 'dma-r', label: '寫出' },
    { id: 'lru', from: 'folio', to: 'in', kind: 'mem-w', label: '掛上串列' },
    { id: 'scan', from: 'rc', to: 'in', kind: 'mem-r', label: '從尾端摘' },
    { id: 'drop', from: 'rc', to: 'xa', kind: 'mem-w', label: '換成 shadow' },
    { id: 'up', from: 'in', to: 'ac', kind: 'mem-w', label: '升降' },
  ],
};
