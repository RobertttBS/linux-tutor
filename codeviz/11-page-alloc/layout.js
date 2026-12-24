'use strict';
// 共用地圖：呼叫端、buddy 的兩條路、free_area、struct page
module.exports = {
  boxes: [
    { id: 'caller', label: '呼叫端（alloc / free）', kind: 'code', at: [0, 0], span: [12, 1.4] },
    { id: 'alloc', label: '__rmqueue_smallest() + expand()', kind: 'code', at: [0, 2.8], span: [5.5, 1.8] },
    { id: 'free', label: '__free_one_page()', kind: 'code', at: [6.5, 2.8], span: [5.5, 1.8] },
    { id: 'area', label: 'zone->free_area[order]', kind: 'mem', at: [0, 6.2], span: [5.5, 2], value: true },
    { id: 'page', label: 'struct page：PageBuddy、private', kind: 'struct', at: [6.5, 6.2], span: [5.5, 2], value: true },
  ],
  links: [
    { id: 'ca', from: 'caller', to: 'alloc', kind: 'call', label: '要 order N' },
    { id: 'cf', from: 'caller', to: 'free', kind: 'call', label: '還一塊' },
    { id: 'take', from: 'alloc', to: 'area', kind: 'mem-w', label: '摘下／放回' },
    { id: 'mark', from: 'alloc', to: 'page', kind: 'mem-w', label: '記 order' },
    { id: 'look', from: 'free', to: 'page', kind: 'mem-r', label: '看 buddy' },
    { id: 'put', from: 'free', to: 'area', kind: 'mem-w', label: '摘鄰居／掛回' },
  ],
};
