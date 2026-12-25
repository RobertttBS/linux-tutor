'use strict';
// 共用地圖：左邊是送端，右邊是收端
module.exports = {
  boxes: [
    { id: 'wapp', label: '送端 write()', kind: 'code', at: [0, 0], span: [2.6, 1.6] },
    { id: 'sq', label: '送出佇列', kind: 'mem', at: [0, 2.6], span: [2.6, 1.6], value: true },
    { id: 'tx', label: 'tcp_write_xmit', kind: 'code', at: [0, 5.2], span: [2.6, 1.6] },
    { id: 'cc', label: '擁塞控制', kind: 'code', at: [0, 9], span: [2.6, 1.6], value: true },
    { id: 'wire', label: 'IP／網路', kind: 'bus', at: [3.2, 5.2], span: [1.4, 1.6] },
    { id: 'sirq', label: 'tcp_v4_rcv（softirq）', kind: 'code', at: [5.2, 5.2], span: [3, 1.6] },
    { id: 'lock', label: 'socket lock', kind: 'struct', at: [9, 1.6], span: [3, 2.6], fields: [['', 'owned', 'owned'], ['', 'slock', 'slock']] },
    { id: 'tcp', label: 'TCP 收包處理', kind: 'code', at: [9, 8], span: [3, 1.6], value: true },
    { id: 'bl', label: 'sk_backlog', kind: 'mem', at: [5.2, 11], span: [3, 1.6], value: true },
    { id: 'rq', label: 'sk_receive_queue', kind: 'mem', at: [9, 11], span: [3, 1.6], value: true },
    { id: 'rapp', label: '收端 recv()', kind: 'code', at: [9, 14], span: [3, 1.6], value: true },
  ],
  links: [
    { id: 'wr', from: 'wapp', to: 'sq', kind: 'mem-w', label: '複製' },
    { id: 'pull', from: 'tx', to: 'sq', kind: 'mem-r', label: '取 skb' },
    { id: 'ask', from: 'tx', to: 'cc', kind: 'call', label: 'cwnd' },
    { id: 'out', from: 'tx', to: 'wire', kind: 'call', label: '送出' },
    { id: 'arrive', from: 'wire', to: 'sirq', kind: 'signal' },
    { id: 'lk', from: 'sirq', to: 'lock', kind: 'mem-r', label: '查 owned', route: 'vh' },
    { id: 'direct', from: 'sirq', to: 'tcp', kind: 'call', label: '直接處理', route: 'hv', off: 0.3 },
    { id: 'enq', from: 'sirq', to: 'bl', kind: 'mem-w', label: '掛上' },
    { id: 'take', from: 'tcp', to: 'bl', kind: 'mem-r', label: '取下', route: 'hv', off: 0.8, offTo: 0.85 },
    { id: 'put', from: 'tcp', to: 'rq', kind: 'mem-w', label: '排入' },
    { id: 'copy', from: 'rapp', to: 'rq', kind: 'mem-r', label: '讀走' },
    { id: 'ack', from: 'tcp', to: 'wire', kind: 'signal', label: 'ACK', route: 'hv', off: 0.2 },
  ],
};
