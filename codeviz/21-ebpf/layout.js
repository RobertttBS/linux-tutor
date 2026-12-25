'use strict';
module.exports = {
  boxes: [
    { id: 'user', label: 'user space', kind: 'group', at: [0, 0], span: [3, 9] },
    { id: 'libbpf', label: 'libbpf / loader', kind: 'code', parent: 'user', at: [0, 1.3], span: [3, 1.05], value: true },
    { id: 'fd', label: 'prog fd', kind: 'mem', parent: 'user', at: [0, 0.1], span: [3, 1.05], value: true },

    { id: 'kern', label: 'kernel', kind: 'group', at: [4, 0], span: [8, 9] },
    { id: 'sys', label: 'bpf() / bpf_prog_load', kind: 'code', parent: 'kern', at: [0, 0.2], span: [3.2, 1.5], value: true },
    { id: 'insns', label: 'prog->insnsi', kind: 'mem', parent: 'kern', at: [4.4, 1.9], span: [3.4, 1], value: true },
    { id: 'ver', label: 'verifier', kind: 'code', parent: 'kern', at: [0, 2], span: [3.2, 5.2], value: true },
    { id: 'cur', label: '目前狀態', kind: 'struct', parent: 'kern', at: [4.4, 3.1], span: [3.4, 2.1], fields: ['R0', 'R1', 'R2', 'R3'] },
    { id: 'todo', label: '待走的分支', kind: 'mem', parent: 'kern', at: [4.4, 5.3], span: [3.4, 0.9], value: true },
    { id: 'seen', label: '存下的狀態', kind: 'mem', parent: 'kern', at: [4.4, 6.3], span: [3.4, 0.9], value: true },
    { id: 'rew', label: '改寫與 JIT', kind: 'code', parent: 'kern', at: [0, 7.8], span: [3.2, 1.1], value: true },
    { id: 'image', label: 'arm64 機器碼', kind: 'mem', parent: 'kern', at: [4.4, 7.8], span: [3.4, 1.1], value: true },
  ],
  links: [
    { id: 'call', from: 'libbpf', to: 'sys', kind: 'call', label: 'bpf()' },
    { id: 'copy', from: 'sys', to: 'insns', kind: 'mem-w', route: 'hv' },
    { id: 'check', from: 'sys', to: 'ver', kind: 'call', label: 'bpf_check' },
    { id: 'read', from: 'ver', to: 'insns', kind: 'mem-r' },
    { id: 'upd', from: 'ver', to: 'cur', kind: 'mem-w' },
    { id: 'push', from: 'ver', to: 'todo', kind: 'mem-w' },
    { id: 'look', from: 'ver', to: 'seen', kind: 'mem-r' },
    { id: 'go', from: 'ver', to: 'rew', kind: 'call' },
    { id: 'emit', from: 'rew', to: 'image', kind: 'mem-w' },
    { id: 'ret', from: 'sys', to: 'fd', kind: 'signal', label: 'fd' },
  ],
};
