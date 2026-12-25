'use strict';
// 本章共用地圖
module.exports = {
  boxes: [
    { id: 'task', label: '配置中的行程 A', kind: 'code', at: [0, 0], span: [3.4, 1.6], value: true },
    { id: 'try', label: 'try_charge_memcg()', kind: 'code', at: [4.3, 0], span: [3.4, 1.6], value: true },
    { id: 'rc', label: '這一組的回收', kind: 'code', at: [8.6, 0], span: [3.4, 1.6], value: true },
    { id: 'stock', label: '本 CPU 的 stock', kind: 'struct', at: [0, 3], span: [3.4, 1.8], value: true },
    { id: 'cg', label: '子 cgroup 的 page_counter', kind: 'struct', at: [4.3, 3], span: [3.4, 1.8], value: true },
    { id: 'oom', label: 'memcg OOM', kind: 'code', at: [8.6, 3.2], span: [3.4, 1.4], value: true },
    { id: 'top', label: '父層的 page_counter', kind: 'struct', at: [4.3, 6.2], span: [3.4, 1.6], value: true },
    { id: 'victim', label: '組內的行程 B', kind: 'mem', at: [8.6, 6.2], span: [3.4, 1.6], value: true },
  ],
  links: [
    { id: 'call', from: 'task', to: 'try', kind: 'call', label: '記帳' },
    { id: 'take', from: 'try', to: 'stock', kind: 'mem-w', label: '扣預支', route: 'vh', off: 0.15 },
    { id: 'add', from: 'try', to: 'cg', kind: 'mem-w', label: '加 usage' },
    { id: 'up', from: 'cg', to: 'top', kind: 'mem-w', label: '往父層加' },
    { id: 'reclaim', from: 'try', to: 'rc', kind: 'call', label: '回收' },
    { id: 'ask', from: 'try', to: 'oom', kind: 'call', label: '放棄回收', route: 'vh', off: 0.9 },
    { id: 'kill', from: 'oom', to: 'victim', kind: 'signal', label: 'SIGKILL' },
  ],
};
