'use strict';
const { trace, VARIANT } = require('./project');
const I = 'net/ipv4/tcp_ipv4.c', IN = 'net/ipv4/tcp_input.c', T_ = 'net/ipv4/tcp.c', OUT = 'net/ipv4/tcp_output.c';
const T = trace({ kind: 'overview', title: '一段資料從 write() 到 recv()',
  gist: '寫入的人把資料排隊，收包的人確認並喚醒讀者，回覆再讓寫端送更多。',
  lanes: ['送端 process', '收端 softirq', '收端 process', '送端 softirq'], variant: VARIANT, scale: '敘述用，沒有真實數值',
  up: { href: 'intro.html', label: '回入門' }, notes: ['只走已建立的連線、資料依序、沒有遺失的路徑。建立連線、亂序、重傳、記憶體壓力見各回文章。', 'IP 層以下（qdisc、driver、GRO）見 Ch18。'] });
T.fn('sm', { file: T_, name: 'tcp_sendmsg_locked()', start: 1122 });
T.fn('wx', { file: OUT, name: 'tcp_write_xmit()', start: 3033 });
T.fn('tx', { file: OUT, name: '__tcp_transmit_skb()', start: 1592 });
T.fn('v4', { file: I, name: 'tcp_v4_rcv()', start: 2118 });
T.fn('est', { file: IN, name: 'tcp_rcv_established()', start: 6607 });
T.fn('rm', { file: T_, name: 'tcp_recvmsg_locked()', start: 2677 });
T.fn('ack', { file: IN, name: 'tcp_ack()', start: 4316 });
T.anchors({
  copy: ['sm', 1324, 'err = skb_copy_to_page_nocache(sk, &msg->msg_iter, skb,'],
  wx: ['wx', 3131, 'if (unlikely(tcp_transmit_skb(sk, skb, 1, gfp)))'],
  out: ['tx', 1772, 'err = INDIRECT_CALL_INET(icsk->icsk_af_ops->queue_xmit,'],
  owned: ['v4', 2293, 'if (!sock_owned_by_user(sk)) {'],
  ready: ['est', 6761, 'tcp_data_ready(sk);'],
  read: ['rm', 2861, 'err = skb_copy_datagram_msg(skb, offset, msg,'],
  cong: ['ack', 4479, 'tcp_cong_control(sk, ack, delivered, flag, sack_state.rate);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: require('./layout') });
const s = (a, text, o) => T.step(a, text, { exec: 'narr', ...o });
const d = (short, label) => ({ page: 'backlog.html', short, label });
s('copy', '<code>tcp_sendmsg_locked()</code> 把使用者資料複製進 skb，排在送出佇列。', { lane: 0, short: '寫入', simple: '寫的人只負責把資料排好隊。', P: { map: { active: ['wr'], focus: ['wapp', 'sq'], values: { sq: '等著送' } } } });
s('wx', '<code>tcp_write_xmit()</code> 依序過 pacing、cwnd、rwnd、TSQ，通過才送。', { lane: 0, short: '放行', simple: '網路和對方都吃得下才送。', P: { map: { active: ['pull', 'ask'], focus: ['tx', 'cc'], values: { sq: '已送、未確認', cc: 'cwnd' } } } });
s('out', '<code>__tcp_transmit_skb()</code> 在 clone 上加 TCP header，交給 IP 層。原 skb 留在重傳樹。', { lane: 0, short: '送出', simple: '送出副本，原件留著備用。', P: { map: { active: ['out'], focus: ['wire'], values: { sq: '已送、未確認' } } } });
s('owned', '收端 <code>tcp_v4_rcv()</code> 查到 socket。沒人持有就直接處理；有人持有就掛 backlog。', { lane: 1, short: '收到', simple: '資料到了，先看有沒有人在用。', drill: d('看 owned', '有人持有鎖時怎麼辦'), P: { map: { active: ['arrive', 'lk', 'direct'], focus: ['sirq', 'lock.owned'], values: { 'lock.owned': '0' } } } });
s('ready', '依序資料排進 receive queue，<code>tcp_data_ready()</code> 喚醒讀者，ACK 立刻或延後送。', { lane: 1, short: '排入', simple: '資料進收件匣，叫醒讀者，回覆對方。', drill: d('排入', '排入 receive queue'), P: { map: { active: ['put', 'ack'], focus: ['tcp', 'rq'], values: { rq: '有資料', tcp: 'ACK' } } } });
s('read', '<code>recv()</code> 持有 socket，把資料複製給應用。', { lane: 2, short: '讀走', simple: '讀資料的人先掛上「使用中」。', drill: d('上鎖', '讀取期間新資料到了'), P: { map: { active: ['copy'], focus: ['rapp', 'rq'], values: { rq: '讀走', 'lock.owned': '1' } } } });
s('cong', '送端收到 ACK：清掉重傳樹裡確認過的 skb，讓擁塞控制更新 cwnd，然後再回到「放行」。', { lane: 3, short: 'ACK 回來', simple: '收到回覆，丟掉舊的、決定能多送多少。', P: { map: { active: ['ask'], focus: ['cc', 'sq'], values: { cc: 'cwnd 更新', sq: '釋放已確認的' } } } });
T.emit(require('path').join(__dirname, 'overview.html'));
