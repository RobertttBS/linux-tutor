'use strict';
// 本章共用地圖
// 中間由上到下是 行程 → 記帳 → 子層計數 → 父層計數；左上是 stock，右邊是回收與 OOM。連線都是垂直線。
// 會同時亮的方塊（cg 配 stock／rc／victim、task 配 rc）合計不超過 4.75 欄，390px 才看得到全部。
// oom 要比字寬多留一點：模板會低估大寫字母的寬度。
module.exports = {
  boxes: [
    { id: 'stock', label: '本 CPU 的 stock', kind: 'struct', at: [0.95, 0], span: [2, 1.4], value: true },
    { id: 'task', label: '配置中的行程 A', kind: 'code', at: [3.2, 0], span: [1.95, 1.4], value: true },
    { id: 'rc', label: '這一組的回收', kind: 'code', at: [5.35, 0], span: [1.85, 1.4], value: true },
    { id: 'try', label: 'try_charge_memcg()', kind: 'code', at: [2.1, 2.6], span: [4.5, 1.4], value: true },
    { id: 'cg', label: '子 cgroup 的 page_counter', kind: 'struct', at: [2.45, 5.2], span: [3.05, 1.4], value: true },
    { id: 'oom', label: 'memcg OOM', kind: 'code', at: [5.6, 5.2], span: [1.95, 1.4], value: true },
    { id: 'top', label: '父層的 page_counter', kind: 'struct', at: [2.45, 7.8], span: [3.05, 1.4], value: true },
    { id: 'victim', label: '組內的行程 B', kind: 'mem', at: [5.65, 7.8], span: [1.55, 1.4], value: true },
  ],
  links: [
    { id: 'call', from: 'task', to: 'try', kind: 'call', label: '記帳' },
    { id: 'take', from: 'try', to: 'stock', kind: 'mem-w', label: '存取預支' },
    { id: 'add', from: 'try', to: 'cg', kind: 'mem-w', label: '加 usage' },
    { id: 'up', from: 'cg', to: 'top', kind: 'mem-w', label: '往父層加' },
    { id: 'reclaim', from: 'try', to: 'rc', kind: 'call', label: '回收' },
    { id: 'ask', from: 'try', to: 'oom', kind: 'call', label: '放棄回收' },
    { id: 'kill', from: 'oom', to: 'victim', kind: 'signal', label: 'SIGKILL' },
  ],
};
