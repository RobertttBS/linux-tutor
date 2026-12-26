'use strict';
const { P, r, series } = require('./lib');
const OUT = 'net/ipv4/tcp_output.c';
const TCP = 'net/ipv4/tcp.c';

// 本回圖用的小工具
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });

const pk = (i, y, tone = 'accent') => B(176 + 50 * (i - 1), y, 42, 36, String(i), { tone });
const move = { type: 'anim', id: 'move', title: '送出去的是分身，本尊留到被確認',
  alt: '四個封包先在寫入佇列。送出時分身上網路，本尊搬到重傳樹。SACK 只減少在途數，累積 ACK 才釋放本尊',
  width: 390, height: 294, legend: '假設 cwnd 固定是 3，1 和 3 只是比較慢到，沒有掉；灰色是已釋放。程式碼節錄自 3 個函式，有縮短。第二段的 skb 是分身，第三段的 skb 是本尊。',
  code: { cite: OUT, lines: [
      '/* tcp_cwnd_test() */', 'if (in_flight >= cwnd)', '    return 0;',
      '/* __tcp_transmit_skb()：oskb=本尊 */', 'if (unlikely(skb_cloned(oskb)))', '    skb = pskb_copy(oskb, gfp_mask);', 'else', '    skb = skb_clone(oskb, gfp_mask);',
      '/* …new_data_sent()：skb=本尊 */', '__skb_unlink(skb, &…write_queue);', 'tcp_rbtree_insert(&…rtx_queue, skb);', 'tp->packets_out += …;' ],
    src: [[], null, null, [], null, null, null, null, [], '__skb_unlink(skb, &sk->sk_write_queue);', 'tcp_rbtree_insert(&sk->tcp_rtx_queue, skb);', 'tp->packets_out += tcp_skb_pcount(skb);'] },
  items: { f1: B(195, 34, 382, 52), l1: L(10, 34, '還沒送'), f2: B(195, 98, 382, 52), l2: L(10, 98, '等確認（本尊）'), f3: B(195, 162, 382, 52), l3: L(10, 162, '網路上（分身）'),
    p1: pk(1, 34), p2: pk(2, 34), p3: pk(3, 34), p4: pk(4, 34), c1: pk(1, 162, 'plain'), c2: pk(2, 162, 'plain'), c3: pk(3, 162, 'plain'), c4: pk(4, 162, 'plain'),
    fly: B(76, 224, 140, 40, '在途 0'), cw: B(236, 224, 140, 40, 'cwnd 3'), m: L(8, 272, '在途比 cwnd 少，才能再送') },
  edges: {}, hidden: ['c1', 'c2', 'c3', 'c4'],
  steps: [
    { say: '佇列裡有四個封包。送 1：先做一個分身，上網路的是分身，本尊還在佇列裡。在途等一下才加。', line: 7, show: ['c1'], hot: ['c1'] },
    { say: '分身交給下層之後，本尊從佇列搬到重傳樹，等對端確認。', line: 10, set: { p1: { y: 98 } }, hot: ['p1'] },
    { say: '記帳：多一個封包在網路上，在途變成 1。', line: 11, set: { fly: { label: '在途 1' } }, hot: ['fly'] },
    { say: '2 和 3 照同樣的步驟送出，在途變成 3。', set: { p2: { y: 98 }, p3: { y: 98 }, fly: { label: '在途 3' } }, show: ['c2', 'c3'], hot: ['p2', 'p3', 'c2', 'c3', 'fly'] },
    { say: '輪到 4：在途已經等於 cwnd，檢查不過，4 留在佇列裡。', line: 2, set: { fly: { tone: 'warn' } }, hot: ['p4', 'fly', 'cw'] },
    { say: 'SACK 說 2 到了，在途減 1。本尊 2 還不能丟，因為對端可以反悔，把還沒累積確認的資料丟掉。', set: { fly: { label: '在途 2', tone: 'plain' } }, hide: ['c2'], hot: ['p2', 'fly'] },
    { say: '空出一個位置，4 通過檢查，照同樣的步驟送出。', set: { p4: { y: 98 }, fly: { label: '在途 3' } }, show: ['c4'], hot: ['p4', 'c4', 'fly'] },
    { say: '累積 ACK 說 1 到 3 全部收到。這三個本尊現在才釋放，在途剩下 4 這一個。', set: { p1: { tone: 'mute' }, p2: { tone: 'mute' }, p3: { tone: 'mute' }, fly: { label: '在途 1' } }, hide: ['c1', 'c3'], hot: ['p1', 'p2', 'p3', 'fly'] } ] };

const gate = (y, a, s) => B(98, y, 176, 50, a, { sub: s, tone: 'warn' }), wake = (y, a, s) => B(306, y, 152, 50, a, { sub: s, tone: 'ok' });
const gates = { type: 'tree', id: 'gates', title: '停在哪一關，就等哪一件事來叫',
  alt: '四道關卡依序是 pacing、cwnd、rwnd、TSQ。停下之後，分別由計時器到期、ACK 讓在途變少、ACK 讓可送範圍變大、下層送完來叫它再試',
  width: 390, height: 380, legend: '左邊由上往下檢查，一關不過就停；被叫之後從第一關重新檢查。省略 rwnd 和 TSQ 之間的 Nagle、TSO 延遲判斷。app 再寫入資料時也會試一次。',
  items: { h1: T(98, 16, '停下的理由'), h2: T(306, 16, '誰叫它再試'), pace: gate(58, 'pacing', '還沒到時間'), cwnd: gate(136, 'cwnd', '網路上太多'), rwnd: gate(214, 'rwnd', '對端收不下'), tsq: gate(292, 'TSQ', '下層積太多'),
    e1: wake(58, '計時器到期', '可以送的時間到了'), e2: wake(136, 'ACK 進來', '在途變少'), e3: wake(214, 'ACK 進來', '可送範圍變大'), e4: wake(292, '下層送完', '分身被釋放'), go: T(98, 362, '全部通過，送出') },
  edges: { a: { from: 'pace', to: 'cwnd' }, b: { from: 'cwnd', to: 'rwnd' }, c: { from: 'rwnd', to: 'tsq' }, d: { from: 'tsq', to: 'go' },
    w1: { from: 'e1', to: 'pace', dashed: true }, w2: { from: 'e2', to: 'cwnd', dashed: true }, w3: { from: 'e3', to: 'rwnd', dashed: true }, w4: { from: 'e4', to: 'tsq', dashed: true } }, hot: ['w1', 'w2', 'w3', 'w4'] };

const ms = t => 14 + 1.42 * t;
const dot = (t, y, tone) => ({ shape: 'circle', x: ms(t), y, r: 6, tone });
const idle = (a, b, y, label) => ({ shape: 'bar', x: ms(a) + 10, y, w: ms(b) - ms(a) - 20, h: 24, ...(label ? { label } : {}), tone: 'mute' });
const tail = { type: 'timeline', id: 'tail', title: '最後幾個掉了，先探一下比等逾時快',
  alt: '送出四個，3 和 4 掉了，後面沒有封包能逼出 SACK。有探測時約 62 毫秒重送 4，82 毫秒知道 3 掉了；沒有探測要等到約 240 毫秒',
  width: 390, height: 326, legend: '橫軸按比例，圓點是送出或收到 ACK，灰色是空等。假設 RTT 固定 20 ms，0 ms 送出 1 到 4，3 和 4 掉了，之後沒有資料要送。時間是照公式推算的，不是實測，沒算計時器進位。',
  items: { x0: T(16, 16, '0', { size: 13 }), x100: T(ms(100), 16, '100', { size: 13 }), x200: T(ms(200), 16, '200', { size: 13 }), u: T(372, 16, 'ms', { size: 13 }),
    t1: L(6, 46, '有探測（TLP）'), a0: dot(0, 80, 'plain'), a1: dot(20, 80, 'ok'), aw: idle(20, 62, 80), a2: dot(62, 80, 'accent'), a3: dot(82, 80, 'accent'), a4: dot(102, 80, 'ok'),
    k1: L(6, 110, '20：1、2 被 ACK，3、4 沒消息'), k2: L(6, 134, '62：約等了 2 個 RTT，重送最後一個（4）', { tone: 'accent' }), k3: L(6, 158, '82：4 被 SACK，所以 3 掉了，重送 3', { tone: 'accent' }), k4: L(6, 182, '102：全部補齊', { tone: 'ok' }),
    t2: L(6, 220, '沒有探測，等 RTO'), b0: dot(0, 254, 'plain'), b1: dot(20, 254, 'ok'), bw: idle(20, 240, 254, '沒有任何消息'), b2: dot(240, 254, 'warn'),
    k5: L(6, 288, '240：逾時，cwnd 縮到 1，才重送 3', { tone: 'warn' }), k6: L(6, 312, 'RTO 是 20 + 200 ms，從 20 那一刻起算') },
  edges: {}, hot: [] };

P.chapter({ series, n: 4 })

.recall('上回說到：收到的資料進 receive queue，亂序的進 rbtree，ACK 視情況立刻或延後送。ACK 對送端的意義是：可以丟掉舊資料，也可以再送新的。')

.section('讓寫入端只管把資料放進佇列', {
  goal: '<code>write()</code> 把 bytes 放進 kernel 的 skb 就能回傳，不用等網路。',
  problem: '網路能送多快，和 app 產生資料多快，是兩件事。如果 <code>write()</code> 直接送封包，視窗一滿就得卡住，每次小寫入也會變成一個小封包。' })
.p('<code>tcp_sendmsg()</code> 做 <code>lock_sock()</code>、<code>tcp_sendmsg_locked()</code>、<code>release_sock()</code>。迴圈裡先看送出佇列尾端的 skb 還有沒有空間（<code>size_goal - skb-&gt;len</code>），沒有才配新的：')
.code({ file: TCP, fn: 'int tcp_sendmsg_locked(struct sock *sk, struct msghdr *msg, size_t size)', from: 'new_segment:', to: 'copy = size_goal;', title: 'tcp_sendmsg_locked()（節錄：配新 skb）', focus: {
    full: { has: 'if (!sk_stream_memory_free(sk))', refs: ['t-wait'] }, fl: 'if (sk_flush_backlog(sk))', al: 'skb = tcp_stream_alloc_skb(sk, sk->sk_allocation,', en: { has: 'tcp_skb_entail(sk, skb);', refs: ['t-wq'] } } })
.p('資料複製到 page frag，掛在 skb 的 <code>frags[]</code>（Ch18）。<code>sk_stream_memory_free()</code> 說不行時，thread 在 <code>sk_stream_wait_memory()</code> 睡，等 ACK 釋放空間。非阻塞 socket 則回 <code>EAGAIN</code>。這就是 TCP 的 backpressure。')
.code({ file: 'include/net/sock.h', fn: 'static inline bool __sk_stream_memory_free(const struct sock *sk, int wake)', focus: { snd: 'if (READ_ONCE(sk->sk_wmem_queued) >= READ_ONCE(sk->sk_sndbuf))', ns: 'INDIRECT_CALL_INET_1(sk->sk_prot->stream_memory_free,' } })
.p('兩個上限。<code>sk_wmem_queued</code>（已排隊、含已送未確認的）不能超過 <code>sk_sndbuf</code>。TCP 另外限制<b>還沒送出</b>的量：<code>write_seq - snd_nxt</code> 要小於 <code>tcp_notsent_lowat</code>（sockopt <code>TCP_NOTSENT_LOWAT</code>）。前者防記憶體無限長，後者讓在意延遲的 app 不把資料太早塞進 kernel。')
.fig({ type: 'flow', id: 'tx1', title: '寫入端', nodes: [
    { id: 't-app', label: 'write()', kind: 'code', col: 1, row: 1 },
    { id: 't-wq', label: 'sk_write_queue', sub: '還沒送', kind: 'mem', col: 2, row: 1 },
    { id: 't-wait', label: '睡／EAGAIN', sub: '超過 sndbuf', kind: 'bad', col: 1, row: 2 } ],
  edges: [ { from: 't-app', to: 't-wq', kind: 'data', label: '複製' }, { from: 't-app', to: 't-wait', kind: 'drop' } ] })
.aside('<p>寫完一段是否馬上推出去，由 <code>tcp_push()</code> 和 autocork 決定。佇列裡還有封包在下層沒送完、而這個 skb 還沒裝滿時，先不推，讓後續的小寫入併進來。TX 完成時再推。</p>', { kind: 'deep' })
.conclude('<b>手法：用有上限的佇列隔開生產和消費，滿了就把壓力傳回生產者。</b>',
  { proof: 'GDB 停在 <code>tcp_write_xmit</code>：呼叫鏈是 <code>tcp_sendmsg_locked → tcp_push → __tcp_push_pending_frames → tcp_write_xmit</code>。', cite: [TCP, 'err = sk_stream_wait_memory(sk, &timeo);'] })

.section('讓送出去的資料留到被確認', {
  goal: '送出一個封包後，原始資料還在，需要時能重傳，也能快速找到被 SACK 的那一段。',
  problem: '下層會修改 skb（加 IP header、可能分割），送完就釋放。但 TCP 要在 ACK 回來前保留資料。而且 ACK 可能指向中間某一段。' })
.p('送出的是 <b>clone</b>：metadata 複製一份，payload 共用。原本的 skb 從 <code>sk_write_queue</code>（串列）搬到 <code>tcp_rtx_queue</code>（依序號排的 rbtree）：')
.code({ file: OUT, fn: 'static void tcp_event_new_data_sent(struct sock *sk, struct sk_buff *skb)', focus: { nxt: { has: 'WRITE_ONCE(tp->snd_nxt, TCP_SKB_CB(skb)->end_seq);', refs: ['s-nxt'] }, un: { has: '__skb_unlink(skb, &sk->sk_write_queue);', refs: ['s-wq'] }, ins: { has: 'tcp_rbtree_insert(&sk->tcp_rtx_queue, skb);', refs: ['s-rtx'] }, cnt: 'tp->packets_out += tcp_skb_pcount(skb);', t: 'tcp_rearm_rto(sk);' } })
.p('看四個封包走一遍，注意本尊什麼時候搬家、什麼時候才釋放：')
.fig(move)
.p('SACK 只讓在途數變少，累積 ACK 才讓本尊釋放；在途數的公式在下一節，圖裡沒有演遺失和重傳那兩項。')
.fig({ type: 'memory', id: 'snd', title: '送端的序號空間', regions: [
    { id: 's-acked', label: '已 ACK', sub: '已釋放', w: 4, cls: 'dim' },
    { id: 's-rtx', label: 'tcp_rtx_queue', sub: '送了，沒確認', w: 5, cls: 'meta' },
    { id: 's-wq', label: 'sk_write_queue', sub: '還沒送', w: 5, cls: 'data' } ],
  ptrs: [ { id: 's-una', label: 'snd_una', at: 's-rtx' }, { id: 's-nxt', label: 'snd_nxt', at: 's-wq' }, { id: 's-ws', label: 'write_seq', at: 's-wq:end' } ] })
.p('為什麼用兩種結構：沒送的只從頭拿、從尾加，串列就夠。送了的要依序號找任意一段（SACK、重傳），用 rbtree。<code>packets_out</code> 從 0 變正（或原本掛的是 loss probe），才重新掛重傳計時器。')
.aside('<p>clone 在 <code>__tcp_transmit_skb()</code> 裡。原 skb 已經是 cloned（例如重傳時上一份還沒釋放，但已經不歸這個 socket）就改用 <code>pskb_copy()</code>。收到累積 ACK 時，<code>tcp_clean_rtx_queue()</code> 從樹的最小端移除整段被確認的 skb。</p>', { kind: 'deep' })
.conclude('<b>手法：依存取型態選容器，同一個 skb 在生命週期中換一次容器。</b>',
  { proof: 'GDB 第一次進 <code>tcp_write_xmit</code> 時 <code>packets_out=0</code>。', cite: [OUT, 'skb = skb_clone(oskb, gfp_mask);'] })

.section('讓每個封包過四道關卡才能走', {
  goal: '對端收不下、網路吃不下、速率太快時，資料留在佇列。',
  problem: '課本的 sliding window 只有一個視窗。實際上限制來源不只一個：接收端的緩衝、網路的容量、送出的速率、下層佇列。' })
.p('<code>tcp_write_xmit()</code> 對 <code>sk_write_queue</code> 頭上的 skb 依序檢查，任何一關不過就停：')
.code({ file: OUT, fn: 'static bool tcp_write_xmit(struct sock *sk, unsigned int mss_now, int nonagle,', near: 3033, from: 'if (tcp_pacing_check(sk))', to: 'is_rwnd_limited = true;', title: 'tcp_write_xmit()（節錄）', focus: { p: { has: 'if (tcp_pacing_check(sk))', refs: ['gates-pace'] }, c: { has: 'cwnd_quota = tcp_cwnd_test(tp);', refs: ['gates-cwnd'] }, w: { has: 'if (unlikely(!tcp_snd_wnd_test(tp, skb, mss_now))) {', refs: ['gates-rwnd'] } } })
.p('<b>pacing</b>：還沒到可以送的時間就等。<b>cwnd</b>：在途封包數不能超過 <code>snd_cwnd</code>。<b>rwnd</b>：序號不能超過 <code>snd_una + snd_wnd</code>，也就是對端通告的視窗。之後是 Nagle／TSO 延遲判斷、切割、最後 TSQ（下一節）。')
.code({ file: OUT, fn: 'static u32 tcp_cwnd_test(const struct tcp_sock *tp)', focus: { inf: 'in_flight = tcp_packets_in_flight(tp);', half: 'halfcwnd = max(cwnd >> 1, 1U);', ret: 'return min(halfcwnd, cwnd - in_flight);' } })
.p('一次最多拿 cwnd 的一半，讓大的 TSO 封包不會吃掉整個視窗。<code>in_flight</code> 是 <code>packets_out - (sacked_out + lost_out) + retrans_out</code>：已經離開網路的要扣掉，重傳的要加回來。<b><code>snd_cwnd</code> 的單位是封包，不是 byte。</b>', { cite: ['include/net/tcp.h', 'return tp->packets_out - tcp_left_out(tp) + tp->retrans_out;'] })
.p('四道關卡各防一件事：pacing 防突發，cwnd 防網路壅塞，rwnd 防撐爆對端，TSQ 防下層佇列堆積。停下之後不輪詢，看各由哪件事叫它再試：')
.fig(gates)
.p('例外是對端視窗為 0、又沒有在途資料：這時沒有 ACK 會來，要靠 PROBE0 計時器去探測（第 5 節）。')
.aside('<p><b>pacing 預設沒有生效。</b><code>sk_pacing_status</code> 是 <code>SK_PACING_NONE</code> 時，<code>tcp_pacing_check()</code> 直接放行。<code>fq</code> qdisc 會把它設成 <code>SK_PACING_FQ</code>，由 qdisc 做 pacing。要求 pacing 但沒有 <code>fq</code> 時（BBR 設 <code>SK_PACING_NEEDED</code>），TCP 自己用 per-socket 的 hrtimer。</p><p>速率在 <code>tcp_update_pacing_rate()</code> 算：<code>mss × cwnd / srtt</code>（在途封包數比 <code>cwnd</code> 大時用在途數）。<code>cwnd</code> 還不到 <code>ssthresh</code> 的一半時乘 200%，之後乘 120%，所以慢啟動的後半段已經放慢。這個值 pacing 關著時也會拿來決定 TSO 大小。</p>', { kind: 'deep', })
.conclude('<b>手法：把不同來源的限制寫成獨立的小函式，依序判斷，各自可以單獨理解和統計。</b>',
  { proof: 'GDB 第一次進 <code>tcp_write_xmit</code>：<code>cwnd=10</code>、<code>ssthresh=2147483647</code>（無限）、<code>snd_wnd=65483</code>、<code>pacing_status=0</code>（<code>SK_PACING_NONE</code>）。', cite: [['include/net/tcp.h', 'define TCP_INIT_CWND'], ['net/ipv4/tcp_input.c', 'if (tcp_snd_cwnd(tp) < tp->snd_ssthresh / 2)']] })

.section('讓一條連線不能塞滿下面的佇列', {
  goal: '單一 socket 停在 qdisc 和網卡佇列裡的資料只夠大約 1 毫秒。',
  problem: 'cwnd 很大時，TCP 可以一次把幾 MB 丟給 qdisc。它們在那裡排隊，量到的 RTT 變大，同一台機器上的其他連線也被排在後面。' })
.p('這叫 <b>TCP Small Queues</b>（TSQ）。每個送出的資料 clone 把自己的 <code>truesize</code> 記到 <code>sk_wmem_alloc</code>，並掛上 destructor：')
.code({ file: OUT, fn: 'static int __tcp_transmit_skb(struct sock *sk, struct sk_buff *skb,', near: 1592, from: 'skb_orphan(skb);', to: 'refcount_add(skb->truesize, &sk->sk_wmem_alloc);', title: '__tcp_transmit_skb()（節錄）', focus: { d: 'skb->destructor = skb_is_tcp_pure_ack(skb) ? __sock_wfree : tcp_wfree;', a: 'refcount_add(skb->truesize, &sk->sk_wmem_alloc);' } })
.code({ file: OUT, fn: 'static bool tcp_small_queue_check(struct sock *sk, const struct sk_buff *skb,', from: 'limit = max_t(unsigned long,', to: 'limit <<= factor;', title: 'tcp_small_queue_check()（節錄：上限）', focus: { two: '2 * skb->truesize,', rate: 'READ_ONCE(sk->sk_pacing_rate) >> READ_ONCE(sk->sk_pacing_shift));', sys: 'READ_ONCE(sock_net(sk)->ipv4.sysctl_tcp_limit_output_bytes));' } })
.p('上限是「兩個 skb」和「pacing 速率右移 <code>sk_pacing_shift</code>（預設 10，約 1 ms 的量）」取大者，再不超過 <code>tcp_limit_output_bytes</code>。超過就設下 <code>TSQ_THROTTLED</code>，再比一次才停：下層可能剛好在設旗標之前就送完了（理由和 Ch14 第 5 回停佇列相同）。下層送完、呼叫 destructor <code>tcp_wfree()</code> 時，把 socket 排到 per-CPU 串列，用 BH workqueue 再呼叫 <code>tcp_write_xmit()</code>。socket 被持有就走第 2 回的 <code>TSQ_DEFERRED</code>。')
.fig({ type: 'flow', id: 'tsq', title: 'TSQ 的迴圈', nodes: [
    { id: 'q-x', label: 'tcp_write_xmit', sub: '超過上限就停', kind: 'code', col: 1, row: 1 },
    { id: 'q-q', label: 'qdisc／driver', sub: 'sk_wmem_alloc 計入', kind: 'hw', col: 2, row: 1 },
    { id: 'q-f', label: 'tcp_wfree', sub: 'skb 釋放時', kind: 'code', col: 2, row: 2 },
    { id: 'q-w', label: 'tsq_work', sub: 'system_bh_wq', kind: 'code', col: 1, row: 2 } ],
  edges: [ { from: 'q-x', to: 'q-q', kind: 'data' }, { from: 'q-q', to: 'q-f', kind: 'call', label: 'TX 完成' }, { from: 'q-f', to: 'q-w', kind: 'call' }, { from: 'q-w', to: 'q-x', kind: 'back', label: '再送' } ] })
.aside('<p>driver 太早 <code>skb_orphan()</code> 就會讓 TSQ 看不到這些封包。loopback 正是如此：<code>loopback_xmit()</code> 一進來就 orphan。所以<b>在 loopback 上的實驗看不到 TSQ 的效果</b>。</p><p>rtx queue 是空的或只有一個 skb 時，檢查一律放行，避免 TX 完成太慢時卡死。</p>', { kind: 'note' })
.conclude('<b>手法：用「下層釋放記憶體」當回報，限制自己在別人佇列裡的量。</b>',
  { proof: 'GDB：第一個 <code>tcp_wfree</code> 的呼叫鏈是 <code>loopback_xmit → skb_orphan → tcp_wfree</code>。同時讀到 <code>pacing_shift=10</code>、<code>limit_output=4194304</code>。', cite: [OUT, 'if (tcp_rtx_queue_empty_or_single_skb(sk))'] })

.section('讓沒有回音的封包最終被重送', {
  goal: '封包或 ACK 丟了、對端不再回話時，連線仍能前進或放棄。',
  problem: '沒有 ACK 就沒有事件，TCP 不能只靠收封包驅動。計時器要估得準：太早重傳浪費頻寬，太晚則停很久。' })
.p('每個連線只有一個「傳送用」計時器，用 <code>icsk_pending</code> 記它現在代表哪一種事件：')
.code({ file: 'net/ipv4/tcp_timer.c', fn: 'void tcp_write_timer_handler(struct sock *sk)', from: 'switch (event) {', to: 'tcp_probe_timer(sk);', title: 'tcp_write_timer_handler()（節錄）', focus: { reo: 'tcp_rack_reo_timeout(sk);', tlp: 'tcp_send_loss_probe(sk);', rto: 'tcp_retransmit_timer(sk);', probe: 'tcp_probe_timer(sk);' } })
.fig({ type: 'table', id: 'tmr', title: '一個計時器，四種意義', cols: ['事件', '何時', '做什麼'], rows: [
    { cells: ['<code>LOSS_PROBE</code>', '約 2 個 RTT 沒動靜；只有一個在途封包時再加最小 RTO（預設 200 ms）。不會晚於 RTO', '送一個探測封包，逼出 SACK'] },
    { cells: ['<code>REO_TIMEOUT</code>', 'RACK 懷疑丟包，等重排時間', '標記為遺失'] },
    { cells: ['<code>RETRANS</code>', 'RTO 到期', '進 Loss 狀態，重傳隊首'] },
    { cells: ['<code>PROBE0</code>', '對端視窗是 0', '探測視窗是否打開'] } ] })
.p('假設最後兩個封包掉了，比較有沒有先探測（<code>LOSS_PROBE</code>，也叫 TLP）差多久：', { cite: [OUT, 'if (tp->packets_out == 1)'] })
.fig(tail)
.p('探測換來一個 SACK，不必等到逾時就知道 3 也掉了；cwnd 仍會因為丟包調降，但不會一口氣縮到 1。')
.p('RTO 到期是最重的處置。<code>tcp_retransmit_timer()</code> 呼叫 <code>tcp_enter_loss()</code>：cwnd 縮到「在途數＋1」，然後重傳隊首。之後每次再逾時，<code>icsk_rto</code> 加倍，最長 120 秒。重試超過上限就把連線判定失敗。', { cite: [['net/ipv4/tcp_timer.c', 'icsk->icsk_rto = min(icsk->icsk_rto << 1, tcp_rto_max(sk));'], ['include/net/tcp.h', '#define TCP_RTO_MAX_SEC 120'], ['net/ipv4/tcp_input.c', 'tcp_snd_cwnd_set(tp, tcp_packets_in_flight(tp) + 1);']] })
.aside('<p>RTO 的下限預設是 200 ms（<code>TCP_RTO_MIN</code>），可被路由或 sockopt 改。TLP 存在就是因為 RTO 太慢：尾端掉包時沒有後續封包帶來重複 ACK。例外：<code>SYN_SENT</code> 前幾次、和開了 thin-stream 線性逾時的連線不加倍。</p>', { kind: 'deep' })
.conclude('<b>手法：先用便宜的探測（TLP），不行才用昂貴的全面退回（RTO），而且指數退避。</b>',
  { proof: 'lab 在 25% 重排時 <code>RetransSegs=337</code>；小 <code>tcp_mem</code> 那一組 <code>TCPTimeouts=64</code>。', cite: ['include/net/tcp.h', 'define TCP_RTO_MIN'] })

.verify('<p>跑 <code>verify/run.sh ch19-rxtx-b3</code> 的送出部分：</p><pre>ch19 write_xmit cwnd=10 ssthresh=2147483647 mss=32741 packets_out=0\n    snd_wnd=65483\nch19 write_xmit pacing_status=0 pacing_shift=10 limit_output=4194304\n    gso_max_segs=65535\nch19 write_xmit bt tcp_write_xmit &lt;- __tcp_push_pending_frames &lt;-\n    tcp_push &lt;- tcp_sendmsg_locked\nch19 tcp_wfree bt tcp_wfree &lt;- skb_orphan &lt;- loopback_xmit &lt;-\n    __netdev_start_xmit</pre><p>第一次送出時，佇列是從 <code>write()</code> 一路推下來的。限制值是起點：cwnd 10 個封包、視窗 65483 bytes。<code>mss</code> 很大，是因為 loopback 的 MTU 是 65536。</p>')
.next('cwnd 這一關的數字是誰決定的？下一回看擁塞控制 module。')
.emit();
