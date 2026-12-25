'use strict';
// 共用地圖：左邊是使用者空間，右邊是 kernel。kernel 裡以 verifier 為中心：
// 上面是入口和指令，右邊是分支 stack 和存下的狀態，下面是暫存器狀態和 JIT。
// rew 只有右緣伸到 ver 下方，ver → rew 才是直線，又不會穿過 cur。
// cur 要放得下「pkt(r=BEYOND_PKT_END,imm=14)」。橫向間隔要比「CPU 寫 RAM」寬。
// 會同時亮的方塊（ver／cur、todo／seen）合計不超過 5.5 欄，390px 才看得到全部。
module.exports = {
  boxes: [
    { id: 'user', label: 'user space', kind: 'group', at: [0, 0], span: [2.4, 2.8] },
    { id: 'fd', label: 'prog fd', kind: 'mem', parent: 'user', at: [0, 0], span: [2.4, 1.3], value: true },
    { id: 'libbpf', label: 'libbpf / loader', kind: 'code', parent: 'user', at: [0, 1.5], span: [2.4, 1.3], value: true },

    { id: 'kern', label: 'kernel', kind: 'group', at: [3.4, 0], span: [7.7, 8.2] },
    { id: 'sys', label: 'bpf() / bpf_prog_load', kind: 'code', parent: 'kern', at: [0, 0.2], span: [2.9, 1.5], value: true },
    { id: 'insns', label: 'prog->insnsi', kind: 'mem', parent: 'kern', at: [4.1, 0.2], span: [2, 1.5], value: true },
    { id: 'ver', label: 'verifier', kind: 'code', parent: 'kern', at: [1.4, 2.5], span: [3.4, 2.3], value: true },
    { id: 'todo', label: '待走的分支', kind: 'mem', parent: 'kern', at: [6.05, 2.5], span: [1.65, 1.1], value: true },
    { id: 'seen', label: '存下的狀態', kind: 'mem', parent: 'kern', at: [6.05, 3.7], span: [1.65, 1.1], value: true },
    { id: 'cur', label: '目前狀態', kind: 'struct', parent: 'kern', at: [2.2, 5.6], span: [3.85, 2.55], fields: ['R0', 'R1', 'R2', 'R3'].map((r) => ['', r, r]) },
    { id: 'rew', label: '改寫與 JIT', kind: 'code', parent: 'kern', at: [0, 5.6], span: [2, 0.95], value: true },
    { id: 'image', label: 'arm64 機器碼', kind: 'mem', parent: 'kern', at: [0, 7.2], span: [2, 0.95], value: true },
  ],
  links: [
    { id: 'call', from: 'libbpf', to: 'sys', kind: 'call', label: 'bpf()' },
    { id: 'copy', from: 'sys', to: 'insns', kind: 'mem-w' },
    { id: 'check', from: 'sys', to: 'ver', kind: 'call', label: 'bpf_check' },
    { id: 'read', from: 'ver', to: 'insns', kind: 'mem-r' },
    { id: 'upd', from: 'ver', to: 'cur', kind: 'mem-w' },
    { id: 'push', from: 'ver', to: 'todo', kind: 'mem-w' },
    { id: 'look', from: 'ver', to: 'seen', kind: 'mem-r' },
    { id: 'save', from: 'ver', to: 'seen', kind: 'mem-w' },
    { id: 'go', from: 'ver', to: 'rew', kind: 'call' },
    { id: 'emit', from: 'rew', to: 'image', kind: 'mem-w' },
    { id: 'ret', from: 'sys', to: 'fd', kind: 'signal', label: 'fd' },
  ],
};
