'use strict';
// 共用地圖：呼叫端、buddy 的兩條路、free_area、struct page
// 連線全部走直的：free_area 放中間、比上下兩列窄，左右空道留給 alloc／free 直下 struct page。
// 同一步的重點方塊合起來不超過 5 格寬，390px 的手機才放得下。
module.exports = {
  boxes: [
    { id: 'caller', label: '呼叫端（alloc / free）', kind: 'code', at: [1.4, 0], span: [4.8, 0.8] },
    { id: 'alloc', label: '__rmqueue_smallest() + expand()', kind: 'code', at: [0.18, 1.8], span: [3.83, 1] },
    { id: 'free', label: '__free_one_page()', kind: 'code', at: [4.02, 1.8], span: [2.37, 1] },
    { id: 'area', label: 'zone->free_area[order]', kind: 'mem', at: [2.1, 3.9], span: [3.05, 1.2], value: true },
    { id: 'page', label: 'struct page：PageBuddy、private', kind: 'struct', at: [1.42, 5.9], span: [4.55, 1.2], value: true },
  ],
  links: [
    { id: 'ca', from: 'caller', to: 'alloc', kind: 'call', label: '要 order N' },
    { id: 'cf', from: 'caller', to: 'free', kind: 'call', label: '還一塊' },
    { id: 'take', from: 'alloc', to: 'area', kind: 'mem-w', label: '摘下／放回', off: 0.6 },
    { id: 'mark', from: 'alloc', to: 'page', kind: 'mem-w', label: '記 order', off: 0.21 },
    { id: 'put', from: 'free', to: 'area', kind: 'mem-w', label: '摘鄰居／掛回', off: 0.06 },
    { id: 'look', from: 'free', to: 'page', kind: 'mem-r', label: '看 buddy', off: 0.77 },
    { id: 'setord', from: 'free', to: 'page', kind: 'mem-w', label: '記 order', off: 0.6 },
  ],
};
