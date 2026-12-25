'use strict';
const { trace, VARIANT } = require('./project');
const I = 'net/ipv4/tcp_ipv4.c', IN = 'net/ipv4/tcp_input.c', T_ = 'net/ipv4/tcp.c', S = 'net/core/sock.c', OUT = 'net/ipv4/tcp_output.c';
const T = trace({ kind: 'detail', title: '應用正在 recv()，新資料到了', variant: VARIANT,
  gist: '鎖被別人持有時，新資料先排隊，持有者稍後自己處理。',
  scale: '玩具大小：每個 segment 100 bytes，序號從 1000 開始。rcvbuf、sndbuf 用 lab 量到的 131072、16384。',
  lanes: ['process（recv）', 'softirq（收包）'],
  up: { href: 'overview.html', label: '回總覽' },
  notes: ['假設：A 到達時的 ACK 還沒送（rcv_wup=1000）；處理 backlog 時可通告的視窗不小於原本的視窗，所以 ACK 條件成立。', '只走資料依序到達的情況。亂序、急迫資料、MSG_PEEK、busy poll 不在內。', 'backlog 合併、是否延後 ACK 的判斷條件很多，這裡只畫本情境成立的那一支。'] });
T.fn('rcv', { file: T_, name: 'tcp_recvmsg()', start: 2951 });
T.fn('lk', { file: T_, name: 'tcp_recvmsg_locked()', start: 2677 });
T.fn('v4', { file: I, name: 'tcp_v4_rcv()', start: 2118 });
T.fn('add', { file: I, name: 'tcp_add_backlog()', start: 1942 });
T.fn('rel', { file: S, name: '__release_sock()', start: 3332 });
T.fn('q', { file: IN, name: 'tcp_queue_rcv()', start: 5604 });
T.fn('ackc', { file: IN, name: '__tcp_ack_snd_check()', start: 6218 });
T.fn('fl', { file: S, name: '__sk_flush_backlog()', start: 3367 });
T.fn('cb', { file: OUT, name: 'tcp_release_cb()', start: 1393 });
T.fn('rs', { file: S, name: 'release_sock()', start: 3941 });
T.anchors({
  lock: ['rcv', 2964, 'lock_sock(sk);'],
  copy: ['lk', 2861, 'err = skb_copy_datagram_msg(skb, offset, msg,'],
  owned: ['v4', 2293, 'if (!sock_owned_by_user(sk)) {'],
  add: ['add', 2074, 'err = sk_add_backlog(sk, skb, limit);'],
  coal: ['add', 2020, 'if (skb_try_coalesce(tail, skb, &fragstolen, &delta)) {'],
  check: ['lk', 2755, 'if (copied >= target && !READ_ONCE(sk->sk_backlog.tail))'],
  flush: ['lk', 2812, '__sk_flush_backlog(sk);'],
  take: ['rel', 3340, 'sk->sk_backlog.head = sk->sk_backlog.tail = NULL;'],
  run: ['rel', 3349, 'sk_backlog_rcv(sk, skb);'],
  queue: ['q', 5617, 'tcp_rcv_nxt_update(tcp_sk(sk), TCP_SKB_CB(skb)->end_seq);'],
  defer: ['ackc', 6243, 'set_bit(TCP_ACK_DEFERRED, &sk->sk_tsq_flags);'],
  cbc: ['fl', 3373, 'INDIRECT_CALL_INET_1(sk->sk_prot->release_cb,'],
  send: ['cb', 1423, 'tcp_send_ack(sk);'],
  copy2: ['lk', 2894, 'WRITE_ONCE(*seq, *seq + used);'],
  own0: ['rs', 3952, 'sock_release_ownership(sk);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: require('./layout'), show: ['wire', 'sirq', 'lock', 'tcp', 'bl', 'rq', 'rapp'] });
T.panel({ id: 'q', type: 'ds', title: '兩個佇列' });
T.panel({ id: 'v', type: 'kv', title: '這一步的變數' });

// ---- port ----
const rcvbuf = 131072, sndbuf = 16384;
const s = { owned: 0, slock: '—', rq: [{ n: 'A', seq: 1000, end: 1100 }], bl: [], blLen: 0, rcv_nxt: 1100, rcv_wup: 1000, copied_seq: 1000, deferred: 0, app: 0 };
const TS = 768; // 玩具值：一個 skb 的 truesize
const limit = rcvbuf * 2 + (sndbuf >> 1) + 64 * 1024;
const cell = (x, c) => [`${x.n} ${x.seq}–${x.end}`, c || 'good'];
const snap = (map) => ({
  map: { ...map, values: { 'lock.owned': String(s.owned), 'lock.slock': s.slock,
    bl: s.bl.length ? s.bl.map((x) => x.n).join(' → ') : '空', rq: s.rq.length ? s.rq.map((x) => x.n).join(' → ') : '空', rapp: `已讀 ${s.app} B` } },
  q: { items: [
    { id: 'rq', shape: 'array', label: 'sk_receive_queue', cells: s.rq.length ? s.rq.map((x) => cell(x)) : [['空', 'ff']], index: false },
    { id: 'bl', shape: 'array', label: 'sk_backlog', cells: s.bl.length ? s.bl.map((x) => cell(x, 'need')) : [['空', 'ff']], index: false } ] },
  v: { rcv_nxt: s.rcv_nxt, rcv_wup: s.rcv_wup, copied_seq: s.copied_seq, 'sk_backlog.len': s.blLen, 'TCP_ACK_DEFERRED': s.deferred },
});
const st = (a, text, o, map) => T.step(a, text, { exec: 'run', ...o, P: snap(map) });

T.phase('① recv() 持有 socket');
s.owned = 1; s.slock = '已放開';
st('lock', '<code>tcp_recvmsg()</code> 先呼叫 <code>lock_sock()</code>：拿 <code>slock</code>，設 <code>owned=1</code>，再放開 <code>slock</code>。之後整段讀取期間這個 socket 都歸它。',
  { lane: 0, short: '上鎖', simple: '讀資料的人先掛上「使用中」。', deep: '<code>owned</code> 表示有 process 在用；<code>slock</code> 是 spinlock，只在改狀態的短時間持有。所以持有期間可以睡覺、可以缺頁。' },
  { focus: ['lock', 'rapp'] });
const A = s.rq.shift(); s.app += A.end - A.seq; s.copied_seq = A.end;
st('copy', '複製 A 到使用者緩衝區。複製可能很久（要處理缺頁），這段時間仍持有 <code>owned</code>。圖上直接把 A 移出佇列（原始碼在複製後呼叫 <code>tcp_eat_recv_skb()</code>）。',
  { lane: 0, short: '複製 A', simple: '把第一塊資料搬給應用。' }, { active: ['copy'], focus: ['rq', 'rapp'] });

T.phase('② softirq 撞上鎖');
const B = { n: 'B', seq: 1100, end: 1200 };
s.slock = 'softirq 持有';
st('owned', 'B 到達。<code>tcp_v4_rcv()</code> 找到 socket，拿 <code>slock</code>，看 <code>owned</code>：是 1，不能直接處理。',
  { lane: 1, short: '看 owned', simple: '新資料到了，發現有人在用。', ask: '這時 softirq 能不能睡著等 process 用完？', answer: '不能。softirq 不能睡眠，所以只能把封包留下來讓持有者處理。畫面上 <code>owned=1</code> 就是走另一支的條件。' },
  { active: ['arrive', 'lk'], focus: ['sirq', 'lock.owned'] });
if (s.blLen > limit) throw new Error('full');
s.bl.push(B); s.blLen += TS;
st('add', `<code>tcp_add_backlog()</code> 把 B 掛到 <code>sk_backlog</code> 尾端，<code>sk_backlog.len</code> 加上 <code>truesize</code>。上限是 <code>rcvbuf×2 + sndbuf/2 + 64K</code> = ${limit}，超過就丟掉封包。`,
  { lane: 1, short: '掛 backlog', simple: '先掛到待辦清單上。', deep: '超過上限時計數器是 <code>TCPBacklogDrop</code>。這裡的 <code>truesize</code> 用玩具值 768。', cite: [I, 'limit += 64 * 1024;'] },
  { active: ['enq'], focus: ['bl'] });
B.end = 1300; B.n = 'B+C';
st('coal', 'C（1200–1300）也到了，仍然 <code>owned=1</code>。C 和清單尾端的 B 序號相接，<code>skb_try_coalesce()</code> 把它併進 B，清單上還是一個 skb。',
  { lane: 1, short: '併 C', simple: '接得上的新資料直接併進前一塊。', deep: '合併條件還包含旗標、ack 序號等，不符合就照樣串在後面。lab 的 <code>TCPBacklogCoalesce</code> 有數千次。' },
  { active: ['arrive', 'enq'], focus: ['bl'] });
s.slock = '已放開';

T.phase('③ 持有者自己收尾');
st('check', '回到 <code>recv()</code>。A 讀完，receive queue 空了。已經讀到資料，但 backlog 有東西，所以不返回。',
  { lane: 0, short: '查 backlog', simple: '手上做完一塊，回頭看待辦清單。' }, { focus: ['bl', 'rapp'] });
st('flush', '既然已經夠 <code>target</code>，不需要睡，直接呼叫 <code>__sk_flush_backlog()</code> 處理清單。',
  { lane: 0, short: '清 backlog', simple: '不睡覺，現在就處理待辦。', cite: [T_, '/* Do not sleep, just process backlog. */'] }, { focus: ['bl'] });
const list = s.bl.splice(0);
st('take', '<code>__release_sock()</code> 把整條清單摘下，放開 <code>slock</code> 再逐一處理。新到的封包可以同時掛到已清空的清單上。',
  { lane: 0, short: '摘清單', simple: '整串拿走，讓新來的能繼續排。', deep: '<code>sk_backlog.len</code> 要等整個迴圈結束才歸 0，避免惡意來源讓迴圈永遠跑不完。', cite: [S, 'Doing the zeroing here guarantee we can not loop forever'] },
  { active: ['take'], focus: ['bl', 'tcp'] });
st('run', '每個 skb 交給 <code>sk_backlog_rcv()</code>，也就是 <code>tcp_v4_do_rcv()</code>。和平常 softirq 走的是同一支函式，只是這次跑在 process 脈絡。',
  { lane: 0, short: '處理', simple: '用同一套收包程式處理排隊的資料。' }, { focus: ['tcp'] });
for (const x of list) { s.rq.push(x); s.rcv_nxt = x.end; }
st('queue', '資料依序，<code>tcp_queue_rcv()</code> 更新 <code>rcv_nxt</code> 並排進 receive queue。',
  { lane: 0, short: '排入', simple: '資料進收件匣，記下下一個序號。' }, { active: ['put'], focus: ['rq', 'tcp'] });
s.deferred = 1;
st('defer', '該送 ACK 了，但現在是在持有者的脈絡裡清 backlog。<code>__tcp_ack_snd_check()</code> 只設 <code>TCP_ACK_DEFERRED</code> 旗標就返回。',
  { lane: 0, short: '延後 ACK', simple: '回覆先記一筆，等全部處理完再送。', ask: '為什麼不現在就送 ACK？', answer: '清單裡可能還有資料。全部處理完再送一個累積 ACK 就夠了。條件是 <code>sock_owned_by_user_nocheck</code> 成立且 sysctl <code>tcp_backlog_ack_defer</code> 開著（預設開）。', deep: '是否要送 ACK 的前置條件見第 3 回；本情境用假設讓它成立。' },
  { focus: ['tcp'] });
s.bl.length = 0; s.blLen = 0; s.slock = 'process 持有';
st('cbc', '清單處理完，<code>__sk_flush_backlog()</code> 仍持有 <code>slock</code>，呼叫協定的 <code>release_cb</code>。',
  { lane: 0, short: 'release_cb', simple: '收尾時檢查有沒有欠下的事。' }, { focus: ['lock', 'tcp'] });
s.deferred = 0; s.rcv_wup = s.rcv_nxt;
st('send', `<code>tcp_release_cb()</code> 用 cmpxchg 清掉旗標，<code>tcp_send_ack()</code> 送出一個 ACK，確認到 ${s.rcv_nxt}。`,
  { lane: 0, short: '送 ACK', simple: '一次回覆，涵蓋剛才全部的資料。', cite: [OUT, 'if ((flags & TCPF_ACK_DEFERRED) && inet_csk_ack_scheduled(sk))'] },
  { active: ['ack'], focus: ['tcp'] });
s.slock = '已放開';
const x = s.rq.shift(); s.app += x.end - x.seq; s.copied_seq = x.end;
st('copy2', `迴圈 <code>continue</code>，這次 receive queue 有 ${x.n}，複製給應用。<code>copied_seq</code> 到 ${s.copied_seq}。`,
  { lane: 0, short: '複製 B+C', simple: '剛處理好的資料同一次呼叫就拿到。' }, { active: ['copy'], focus: ['rq', 'rapp'] });
s.owned = 0; s.slock = 'process 持有';
st('own0', '返回前 <code>release_sock()</code> 清 <code>owned</code>。它清之前會再看一次 backlog 和延後旗標，有等鎖的人就叫醒，最後才放開 <code>slock</code>。',
  { lane: 0, short: '解鎖', simple: '拿掉「使用中」，下一個人可以進來。', cite: [S, 'if (unlikely(sk->sk_backlog.tail))'] }, { focus: ['lock.owned'] });
T.emit(require('path').join(__dirname, 'backlog.html'));
