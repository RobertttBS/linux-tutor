'use strict';
const { P, r, series } = require('./lib');
const OUT = 'net/ipv4/tcp_output.c';
const TCP = 'net/ipv4/tcp.c';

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
.fig({ type: 'memory', id: 'snd', title: '送端的序號空間', regions: [
    { id: 's-acked', label: '已 ACK', sub: '已釋放', w: 4, cls: 'dim' },
    { id: 's-rtx', label: 'tcp_rtx_queue', sub: '送了，沒確認', w: 5, cls: 'meta' },
    { id: 's-wq', label: 'sk_write_queue', sub: '還沒送', w: 5, cls: 'data' } ],
  ptrs: [ { id: 's-una', label: 'snd_una', at: 's-rtx' }, { id: 's-nxt', label: 'snd_nxt', at: 's-wq' }, { id: 's-ws', label: 'write_seq', at: 's-wq:end' } ] })
.p('為什麼用兩種結構：沒送的只從頭拿、從尾加，串列就夠。送了的要依序號找任意一段（SACK、重傳），用 rbtree。<code>packets_out</code> 從 0 變正（或原本掛的是 loss probe），才重新掛重傳計時器。')
.aside('<p>clone 在 <code>__tcp_transmit_skb()</code> 裡。原 skb 已經是 cloned（例如重傳時上一份還在 qdisc）就改用 <code>pskb_copy()</code>。收到累積 ACK 時，<code>tcp_clean_rtx_queue()</code> 從樹的最小端移除整段被確認的 skb。</p>', { kind: 'deep' })
.conclude('<b>手法：依存取型態選容器，同一個 skb 在生命週期中換一次容器。</b>',
  { proof: 'GDB 第一次進 <code>tcp_write_xmit</code> 時 <code>packets_out=0</code>。', cite: [OUT, 'skb = skb_clone(oskb, gfp_mask);'] })

.section('讓每個封包過四道關卡才能走', {
  goal: '對端收不下、網路吃不下、速率太快時，資料留在佇列。',
  problem: '課本的 sliding window 只有一個視窗。實際上限制來源不只一個：接收端的緩衝、網路的容量、送出的速率、下層佇列。' })
.p('<code>tcp_write_xmit()</code> 對 <code>sk_write_queue</code> 頭上的 skb 依序檢查，任何一關不過就停：')
.code({ file: OUT, fn: 'static bool tcp_write_xmit(struct sock *sk, unsigned int mss_now, int nonagle,', near: 3033, from: 'if (tcp_pacing_check(sk))', to: 'is_rwnd_limited = true;', title: 'tcp_write_xmit()（節錄）', focus: { p: { has: 'if (tcp_pacing_check(sk))', refs: ['g-pace'] }, c: { has: 'cwnd_quota = tcp_cwnd_test(tp);', refs: ['g-cwnd'] }, w: { has: 'if (unlikely(!tcp_snd_wnd_test(tp, skb, mss_now))) {', refs: ['g-rwnd'] } } })
.p('<b>pacing</b>：還沒到可以送的時間就等。<b>cwnd</b>：在途封包數不能超過 <code>snd_cwnd</code>。<b>rwnd</b>：序號不能超過 <code>snd_una + snd_wnd</code>，也就是對端通告的視窗。之後是 Nagle／TSO 延遲判斷、切割、最後 TSQ（下一節）。')
.code({ file: OUT, fn: 'static u32 tcp_cwnd_test(const struct tcp_sock *tp)', focus: { inf: 'in_flight = tcp_packets_in_flight(tp);', half: 'halfcwnd = max(cwnd >> 1, 1U);', ret: 'return min(halfcwnd, cwnd - in_flight);' } })
.p('一次最多拿 cwnd 的一半，讓大的 TSO 封包不會吃掉整個視窗。<code>in_flight</code> 是 <code>packets_out - (sacked_out + lost_out) + retrans_out</code>：已經離開網路的要扣掉，重傳的要加回來。<b><code>snd_cwnd</code> 的單位是封包，不是 byte。</b>', { cite: ['include/net/tcp.h', 'return tp->packets_out - tcp_left_out(tp) + tp->retrans_out;'] })
.fig({ type: 'flow', id: 'gates', title: '四道關卡，各防一件事', nodes: [
    { id: 'g-pace', label: 'pacing', sub: '防突發', kind: 'note', col: 1, row: 1 },
    { id: 'g-cwnd', label: 'cwnd', sub: '防網路壅塞', kind: 'note', col: 2, row: 1 },
    { id: 'g-rwnd', label: 'rwnd', sub: '防撐爆對端', kind: 'note', col: 3, row: 1 },
    { id: 'g-tsq', label: 'TSQ', sub: '防下層佇列堆積', kind: 'note', col: 4, row: 1 },
    { id: 'g-go', label: 'tcp_transmit_skb', kind: 'ok', col: 4, row: 2 } ],
  edges: [ { from: 'g-pace', to: 'g-cwnd', kind: 'pass' }, { from: 'g-cwnd', to: 'g-rwnd', kind: 'pass' }, { from: 'g-rwnd', to: 'g-tsq', kind: 'pass' }, { from: 'g-tsq', to: 'g-go', kind: 'pass' } ] })
.aside('<p><b>pacing 預設沒有生效。</b><code>sk_pacing_status</code> 是 <code>SK_PACING_NONE</code> 時，<code>tcp_pacing_check()</code> 直接放行。<code>fq</code> qdisc 會把它設成 <code>SK_PACING_FQ</code>，由 qdisc 做 pacing。要求 pacing 但沒有 <code>fq</code> 時（BBR 設 <code>SK_PACING_NEEDED</code>），TCP 自己用 per-socket 的 hrtimer。</p><p>速率在 <code>tcp_update_pacing_rate()</code> 算：<code>mss × cwnd / srtt</code>，慢啟動乘 200%，之後乘 120%。這個值 pacing 關著時也會拿來決定 TSO 大小。</p>', { kind: 'deep', })
.conclude('<b>手法：把不同來源的限制寫成獨立的小函式，依序判斷，各自可以單獨理解和統計。</b>',
  { proof: 'GDB 第一次進 <code>tcp_write_xmit</code>：<code>cwnd=10</code>、<code>ssthresh=2147483647</code>（無限）、<code>snd_wnd=65483</code>、<code>pacing_status=0</code>（<code>SK_PACING_NONE</code>）。', cite: ['include/net/tcp.h', 'define TCP_INIT_CWND'] })

.section('讓一條連線不能塞滿下面的佇列', {
  goal: '單一 socket 停在 qdisc 和網卡佇列裡的資料只夠大約 1 毫秒。',
  problem: 'cwnd 很大時，TCP 可以一次把幾 MB 丟給 qdisc。它們在那裡排隊，量到的 RTT 變大，同一台機器上的其他連線也被排在後面。' })
.p('這叫 <b>TCP Small Queues</b>（TSQ）。每個送出的資料 clone 把自己的 <code>truesize</code> 記到 <code>sk_wmem_alloc</code>，並掛上 destructor：')
.code({ file: OUT, fn: 'static int __tcp_transmit_skb(struct sock *sk, struct sk_buff *skb,', near: 1592, from: 'skb_orphan(skb);', to: 'refcount_add(skb->truesize, &sk->sk_wmem_alloc);', title: '__tcp_transmit_skb()（節錄）', focus: { d: 'skb->destructor = skb_is_tcp_pure_ack(skb) ? __sock_wfree : tcp_wfree;', a: 'refcount_add(skb->truesize, &sk->sk_wmem_alloc);' } })
.code({ file: OUT, fn: 'static bool tcp_small_queue_check(struct sock *sk, const struct sk_buff *skb,', from: 'limit = max_t(unsigned long,', to: 'limit <<= factor;', title: 'tcp_small_queue_check()（節錄：上限）', focus: { two: '2 * skb->truesize,', rate: 'READ_ONCE(sk->sk_pacing_rate) >> READ_ONCE(sk->sk_pacing_shift));', sys: 'READ_ONCE(sock_net(sk)->ipv4.sysctl_tcp_limit_output_bytes));' } })
.p('上限是「兩個 skb」和「pacing 速率右移 <code>sk_pacing_shift</code>（預設 10，約 1 ms 的量）」取大者，再不超過 <code>tcp_limit_output_bytes</code>。超過就停。下層送完、呼叫 destructor <code>tcp_wfree()</code> 時，把 socket 排到 per-CPU 串列，用 BH workqueue 再呼叫 <code>tcp_write_xmit()</code>。socket 被持有就走回 2 的 <code>TSQ_DEFERRED</code>。')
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
    { cells: ['<code>LOSS_PROBE</code>', '約 2 個 RTT 沒動靜', '送一個探測封包，逼出 SACK'] },
    { cells: ['<code>REO_TIMEOUT</code>', 'RACK 懷疑丟包，等重排時間', '標記為遺失'] },
    { cells: ['<code>RETRANS</code>', 'RTO 到期', '進 Loss 狀態，重傳隊首'] },
    { cells: ['<code>PROBE0</code>', '對端視窗是 0', '探測視窗是否打開'] } ] })
.p('RTO 到期是最重的處置。<code>tcp_retransmit_timer()</code> 呼叫 <code>tcp_enter_loss()</code>：cwnd 縮到「在途數＋1」，然後重傳隊首。之後每次再逾時，<code>icsk_rto</code> 加倍，最長 120 秒。重試超過上限就把連線判定失敗。', { cite: [['net/ipv4/tcp_timer.c', 'icsk->icsk_rto = min(icsk->icsk_rto << 1, tcp_rto_max(sk));'], ['include/net/tcp.h', '#define TCP_RTO_MAX_SEC 120'], ['net/ipv4/tcp_input.c', 'tcp_snd_cwnd_set(tp, tcp_packets_in_flight(tp) + 1);']] })
.aside('<p>RTO 的下限預設是 200 ms（<code>TCP_RTO_MIN</code>），可被路由或 sockopt 改。TLP 存在就是因為 RTO 太慢：尾端掉包時沒有後續封包帶來重複 ACK。例外：<code>SYN_SENT</code> 前幾次、和開了 thin-stream 線性逾時的連線不加倍。</p>', { kind: 'deep' })
.conclude('<b>手法：先用便宜的探測（TLP），不行才用昂貴的全面退回（RTO），而且指數退避。</b>',
  { proof: 'lab 在 25% 重排時 <code>RetransSegs=337</code>；小 <code>tcp_mem</code> 那一組 <code>TCPTimeouts=64</code>。', cite: ['include/net/tcp.h', 'define TCP_RTO_MIN'] })

.verify('<p>跑 <code>verify/run.sh ch19-rxtx-b3</code> 的送出部分：</p><pre>ch19 write_xmit cwnd=10 ssthresh=2147483647 mss=32741 packets_out=0\n    snd_wnd=65483\nch19 write_xmit pacing_status=0 pacing_shift=10 limit_output=4194304\n    gso_max_segs=65535\nch19 write_xmit bt tcp_write_xmit &lt;- __tcp_push_pending_frames &lt;-\n    tcp_push &lt;- tcp_sendmsg_locked\nch19 tcp_wfree bt tcp_wfree &lt;- skb_orphan &lt;- loopback_xmit &lt;-\n    __netdev_start_xmit</pre><p>第一次送出時，佇列是從 <code>write()</code> 一路推下來的。限制值是起點：cwnd 10 個封包、視窗 65483 bytes。<code>mss</code> 很大，是因為 loopback 的 MTU 是 65536。</p>')
.next('cwnd 這一關的數字是誰決定的？下一回看擁塞控制模組。')
.emit();
