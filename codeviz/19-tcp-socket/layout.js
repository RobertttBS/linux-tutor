'use strict';
// 三頁共用的地圖：上半是送端，下半是收端，由上往下排，連線都是垂直線。
// 送端：write() → 送出佇列 ← tcp_write_xmit → IP／網路。
// 收端：tcp_v4_rcv 查 socket lock，再直接交給 TCP 收包處理，或掛到 sk_backlog。
// 鎖和 TCP 收包處理之間留一條窄道給「掛上」；tcp_v4_rcv 右邊留一條給 ACK。
// 總寬不超過 4.85 欄，390px 不用滑就看得到全部。
module.exports = {
  boxes: [
    { id: 'wapp', label: '送端 write()', kind: 'code', at: [0, 0], span: [2.35, 0.7] },
    { id: 'sq', label: '送出佇列', kind: 'mem', at: [0, 1.35], span: [2.35, 0.95], value: true },
    { id: 'cc', label: '擁塞控制', kind: 'code', at: [2.5, 1.35], span: [2.35, 0.95], value: true },
    { id: 'tx', label: 'tcp_write_xmit', kind: 'code', at: [0, 2.95], span: [4.85, 0.7] },
    { id: 'wire', label: 'IP／網路', kind: 'bus', at: [0, 4.3], span: [4.85, 0.65] },
    { id: 'sirq', label: 'tcp_v4_rcv（softirq）', kind: 'code', at: [0, 5.6], span: [4.1, 0.7] },
    { id: 'lock', label: 'socket lock', kind: 'struct', at: [0, 7.05], span: [2.07, 1.3], fields: [['', 'owned', 'owned'], ['', 'slock', 'slock']] },
    { id: 'tcp', label: 'TCP 收包處理', kind: 'code', at: [2.3, 7.05], span: [2.55, 1.3], value: true },
    { id: 'bl', label: 'sk_backlog', kind: 'mem', at: [0, 9], span: [2.65, 0.95], value: true },
    { id: 'rq', label: 'sk_receive_queue', kind: 'mem', at: [2.7, 9], span: [2.15, 0.95], value: true },
    { id: 'rapp', label: '收端 recv()', kind: 'code', at: [2.7, 10.6], span: [2.15, 0.95], value: true },
  ],
  links: [
    { id: 'wr', from: 'wapp', to: 'sq', kind: 'mem-w', label: '複製' },
    { id: 'pull', from: 'tx', to: 'sq', kind: 'mem-r', label: '取 skb' },
    { id: 'ask', verb: '查', from: 'tx', to: 'cc', kind: 'mem-r', label: 'cwnd' },
    { id: 'out', from: 'tx', to: 'wire', kind: 'call', label: '送出' },
    { id: 'arrive', verb: '封包到達', from: 'wire', to: 'sirq', kind: 'signal' },
    { id: 'lk', from: 'sirq', to: 'lock', kind: 'mem-r', label: '查 owned' },
    { id: 'direct', from: 'sirq', to: 'tcp', kind: 'call', label: '直接處理' },
    { id: 'enq', from: 'sirq', to: 'bl', kind: 'mem-w', label: '掛上', off: 0.826 },
    { id: 'take', from: 'tcp', to: 'bl', kind: 'mem-r', label: '取下' },
    { id: 'put', from: 'tcp', to: 'rq', kind: 'mem-w', label: '排入' },
    { id: 'copy', from: 'rapp', to: 'rq', kind: 'mem-r', label: '讀走' },
    { id: 'ack', verb: '送出', from: 'tcp', to: 'wire', kind: 'signal', label: 'ACK', off: 0.86 },
  ],
};
