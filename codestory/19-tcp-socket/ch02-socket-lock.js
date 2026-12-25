'use strict';
const { P, r, series } = require('./lib');
const SOCK = 'net/core/sock.c';

P.chapter({ series, n: 2 })

.recall('上回說到：收到的 segment 和使用者的 fd，都走到同一個 <code>struct sock</code>。收封包的一方跑在 softirq，使用者的一方是一般 thread。兩邊都會改序號和佇列。')

.section('用一把分成兩半的鎖滿足兩種使用者', {
  goal: 'thread 可以長時間持有 socket 而且能睡；softirq 只用很短的時間，永遠不睡。',
  problem: 'spinlock 持有者不能睡，但 <code>recv()</code> 要把資料複製到 user space，可能 page fault。mutex 可以睡，但 softirq 不能拿會睡的鎖。兩種鎖單獨用都不行。' })
.p('<code>socket_lock_t</code> 把它們合起來：一個 spinlock、一個 <code>owned</code> 旗標、一個 wait queue。')
.code({ file: 'include/net/sock.h', fn: 'typedef struct {', from: 'typedef struct {', to: 'wait_queue_head_t	wq;', title: 'socket_lock_t（節錄）', focus: { o: { has: 'int		owned;', refs: ['k-owned'] }, s: { has: 'spinlock_t	slock;', refs: ['k-slock'] }, w: { has: 'wait_queue_head_t	wq;', refs: ['k-wq'] } } })
.p('thread 用 <code>lock_sock()</code>。它拿 spinlock 只是為了改 <code>owned</code>，設好就放掉：')
.code({ file: SOCK, fn: 'void noinline lock_sock_nested(struct sock *sk, int subclass)', from: 'spin_lock_bh(&sk->sk_lock.slock);', to: 'spin_unlock_bh(&sk->sk_lock.slock);', title: 'lock_sock_nested()（慢速路徑）', focus: {
    a: 'spin_lock_bh(&sk->sk_lock.slock);', b: 'if (unlikely(sock_owned_by_user_nocheck(sk)))', c: { has: 'sk->sk_lock.owned = 1;', refs: ['k-owned'] }, d: 'spin_unlock_bh(&sk->sk_lock.slock);' } })
.p('<code>owned</code> 已經是 1 時，<code>__lock_sock()</code> 讓 thread 睡在 wait queue 上。<b>「持有 socket」指的是 <code>owned = 1</code>，不是持有 spinlock。</b>持有期間 spinlock 是放開的、BH 是開的、可以睡。')
.p('softirq 那邊在 <code>tcp_v4_rcv()</code> 的尾端：拿 spinlock，看旗標，二選一。')
.code({ file: 'net/ipv4/tcp_ipv4.c', fn: 'int tcp_v4_rcv(struct sk_buff *skb)', from: 'bh_lock_sock_nested(sk);', to: 'bh_unlock_sock(sk);', toNear: 2308, title: 'tcp_v4_rcv()（節錄）', focus: {
    l: { has: 'bh_lock_sock_nested(sk);', refs: ['k-slock'] }, free: { has: 'ret = tcp_v4_do_rcv(sk, skb);', refs: ['k-run'], near: 2303 }, busy: { has: 'drop_reason = tcp_add_backlog(sk, skb);', refs: ['k-back'] } } })
.fig({ type: 'flow', id: 'two', title: '同一個 sock，兩種進法', nodes: [
    { id: 'k-thr', label: 'thread：lock_sock()', sub: '可以睡', kind: 'code', col: 1, row: 1 },
    { id: 'k-irq', label: 'softirq：tcp_v4_rcv()', sub: '不能睡', kind: 'code', col: 2, row: 1 },
    { id: 'k-slock', label: 'slock', sub: '兩邊都拿，只拿很短', kind: 'mem', col: 1, row: 2, span: 2 },
    { id: 'k-owned', label: 'owned = 1', sub: 'thread 持有中', kind: 'note', col: 1, row: 3 },
    { id: 'k-run', label: 'owned = 0', sub: '直接處理', kind: 'ok', col: 2, row: 3 },
    { id: 'k-back', label: 'owned = 1', sub: '掛到 backlog，走人', kind: 'mem', col: 3, row: 3 },
    { id: 'k-wq', label: 'wq', sub: '其他 thread 在這裡睡', kind: 'mem', col: 1, row: 4 } ],
  edges: [ { from: 'k-thr', to: 'k-slock', kind: 'call' }, { from: 'k-irq', to: 'k-slock', kind: 'call' }, { from: 'k-slock', to: 'k-owned', kind: 'data', label: '設旗標' }, { from: 'k-slock', to: 'k-run', kind: 'pass' }, { from: 'k-slock', to: 'k-back', kind: 'data' }, { from: 'k-owned', to: 'k-wq', kind: 'call', label: '別的 thread 也要' } ] })
.aside('<p>64-bit 上，<code>lock_sock_nested()</code> 有一條更快的路：<code>owned</code> 和 spinlock 合起來剛好是一個 <code>long</code> 時（沒開 lock 除錯選項的情況），用一次 <code>cmpxchg</code> 同時確認「spinlock 沒人拿、owned 是 0」並設成 1。失敗才走上面的慢速路徑。</p><p>寫改 socket 狀態的程式時：thread context 要 <code>lock_sock()</code>；softirq context 要 <code>bh_lock_sock()</code> 而且<b>自己檢查 <code>sock_owned_by_user()</code></b>。只拿 spinlock 不檢查旗標是常見錯法，編譯器和平常的測試都抓不到。</p>', { kind: 'deep' })
.conclude('<b>手法：把「互斥」拆成一個可以睡的旗標和一把保護旗標的短鎖。</b>',
  { proof: 'GDB 第一次停在 <code>tcp_add_backlog</code>：<code>owned=1</code>、<code>in_serving_softirq=1</code>。當時 client 在 <code>connect()</code> 裡持有 socket（<code>state=2</code>，<code>TCP_SYN_SENT</code>），SYN-ACK 進了 backlog。' })

.section('讓 backlog 有上限，超過就丟', {
  goal: 'thread 持有再久，softirq 堆積的封包也不能無限長。',
  problem: 'backlog 是一條串列。持有者睡著時，對端仍在送。沒有上限的話，一個慢的 reader 就能讓遠端把記憶體灌滿。' })
.code({ file: 'net/ipv4/tcp_ipv4.c', fn: 'enum skb_drop_reason tcp_add_backlog(struct sock *sk, struct sk_buff *skb)', from: 'limit = ((u64)READ_ONCE(sk->sk_rcvbuf)) << 1;', to: 'return SKB_DROP_REASON_SOCKET_BACKLOG;', title: 'tcp_add_backlog()（節錄：上限）', focus: {
    a: 'limit = ((u64)READ_ONCE(sk->sk_rcvbuf)) << 1;', b: 'limit += ((u32)READ_ONCE(sk->sk_sndbuf)) >> 1;', c: 'limit += 64 * 1024;', add: 'err = sk_add_backlog(sk, skb, limit);', drop: 'return SKB_DROP_REASON_SOCKET_BACKLOG;' } })
.p('上限約是 2 倍 <code>sk_rcvbuf</code>，加半個 <code>sk_sndbuf</code>，再加 64 KiB。<code>sk_add_backlog()</code> 比的是「backlog 已用量＋receive queue 已用量」。<b>超過就丟掉封包，softirq 不等</b>。丟掉不會破壞正確性：資料段沒被 ACK，對端會重傳；代價是吞吐。')
.p('丟之前先試著省空間。新 segment 剛好接在 backlog 最後一個後面、flag 和 TCP option 也相容時，<code>tcp_add_backlog()</code> 直接把資料併進去，只多佔一點點。這能省掉很多 skb 的管理開銷。')
.fig({ type: 'queue', id: 'bl', title: 'backlog：尾端可以合併', slots: [ { id: 'b1', label: 'skb 1', cls: 'data' }, { id: 'b2', label: 'skb 2＋新段', cls: 'hot' } ], ptrs: [ { id: 'bh', label: 'sk_backlog.head', at: 0 }, { id: 'bt', label: 'tail', at: 1 } ], caption: '新到的段併進尾端的 skb，串列長度不變。' })
.aside('<p><code>sk_add_backlog()</code> 還有一個拒絕理由：skb 來自記憶體緊急保留區（<code>pfmemalloc</code>）而這個 socket 不是 <code>SOCK_MEMALLOC</code>。那是為了讓保留區只服務「幫忙釋放記憶體」的 socket，例如網路上的 swap。</p><p>觀察：<code>/proc/net/netstat</code> 的 <code>TCPBacklogDrop</code> 和 <code>TCPBacklogCoalesce</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：任何一條「生產者不等」的佇列，都要有用記憶體量算的上限。</b>',
  { proof: 'GDB 讀到 <code>rcvbuf=131072</code>、<code>sndbuf=16384</code>，算出上限 335872 bytes。lab 的大量傳輸只看到 <code>TCPBacklogCoalesce</code>，沒看到 <code>TCPBacklogDrop</code>。' })

.section('讓持有者在放鎖前把欠的帳做完', {
  goal: 'backlog 裡的封包由持有者自己處理，順序不亂，而且處理期間新封包照樣進得來。',
  problem: '封包已經掛在串列上。誰來處理？再叫一次 softirq 要排程，而且持有者還沒放手。最簡單的是持有者自己做，但他做的時候又有新封包到。' })
.p('<code>release_sock()</code> 不只是清旗標：')
.code({ file: SOCK, fn: 'void release_sock(struct sock *sk)', focus: { bl: { has: '__release_sock(sk);', refs: ['r-bl'] }, cb: { has: 'sk->sk_prot->release_cb(sk);', refs: ['r-cb'] }, own: { has: 'sock_release_ownership(sk);', refs: ['r-own'] }, wake: 'wake_up(&sk->sk_lock.wq);' } })
.p('處理 backlog 的迴圈把整條串列摘下來，<b>放掉 spinlock</b>，逐個交給 <code>sk_backlog_rcv()</code>（TCP 是 <code>tcp_v4_do_rcv()</code>），再拿回 spinlock 看有沒有新的：')
.code({ file: SOCK, fn: 'void __release_sock(struct sock *sk)', focus: { take: 'sk->sk_backlog.head = sk->sk_backlog.tail = NULL;', un: 'spin_unlock_bh(&sk->sk_lock.slock);', run: 'sk_backlog_rcv(sk, skb);', re: 'cond_resched();', len: 'sk->sk_backlog.len = 0;' } })
.p('這段期間 <code>owned</code> 仍是 1，所以 softirq 新收到的封包還是進 backlog，不會插隊。<code>len</code> 到最後才歸零：處理中的量仍算在上限裡。這樣對端狂送時，迴圈也會因為超限而停止進貨。')
.fig({ type: 'flow', id: 'rel', title: 'release_sock() 的順序', nodes: [
    { id: 'r-bl', label: '清 backlog', sub: '可能重複很多輪', kind: 'code', col: 1, row: 1 },
    { id: 'r-cb', label: 'tcp_release_cb', sub: '補做延後的工作', kind: 'code', col: 1, row: 2 },
    { id: 'r-own', label: 'owned = 0', sub: '從這裡開始 softirq 直接處理', kind: 'ok', col: 1, row: 3 } ],
  edges: [ { from: 'r-bl', to: 'r-cb', kind: 'pass' }, { from: 'r-cb', to: 'r-own', kind: 'pass' } ] })
.p('持有者不必等到最後。長時間的迴圈會中途清一次：<code>tcp_sendmsg_locked()</code> 每配 16 個 skb 呼叫 <code>sk_flush_backlog()</code>，<code>tcp_recvmsg_locked()</code> 讀夠了但 backlog 有東西時呼叫 <code>__sk_flush_backlog()</code>。要睡之前也會：<code>sk_wait_event()</code> 先 <code>release_sock()</code>，醒來再 <code>lock_sock()</code>。', { cite: [['net/ipv4/tcp.c', 'if (unlikely(process_backlog >= 16)) {'], ['include/net/sock.h', '#define sk_wait_event(__sk, __timeo, __condition, __wait)']] })
.conclude('<b>手法：把工作交給鎖的持有者，在放鎖點批次完成。</b>軟中斷的封包最後在 process context 處理，cache 也是熱的。',
  { proof: 'GDB：<code>__release_sock</code> 被 <code>release_sock ← inet_wait_for_connect</code> 呼叫，<code>in_serving_softirq=0</code>；<code>tcp_v4_do_rcv ← sk_backlog_rcv ← __release_sock</code>，<code>owned=1</code>。' })

.section('讓計時器和送出也能延後', {
  goal: '計時器到期、ACK 該送、送出佇列該推，即使 socket 被持有也不遺失。',
  problem: 'backlog 只裝封包。重傳計時器、delayed ACK 計時器、TX 完成後的再次送出也跑在 softirq 或 BH context，碰到 <code>owned = 1</code> 時同樣不能等。它們沒有 skb 可以掛。' })
.p('改成在 <code>sk_tsq_flags</code> 裡舉一個 bit，並多拿一個 reference。（keepalive 計時器例外：它不舉 bit，50 ms 後重試。）重傳計時器的做法：', { cite: ['net/ipv4/tcp_timer.c', 'tcp_reset_keepalive_timer(sk, HZ/20);'] })
.code({ file: 'net/ipv4/tcp_timer.c', fn: 'static void tcp_write_timer(struct timer_list *t)', focus: { lk: 'bh_lock_sock(sk);', now: 'tcp_write_timer_handler(sk);', flag: 'if (!test_and_set_bit(TCP_WRITE_TIMER_DEFERRED, &sk->sk_tsq_flags))', hold: 'sock_hold(sk);' } })
.p('<code>release_sock()</code> 呼叫 <code>tcp_release_cb()</code>，一次把所有 bit 換成 0，再逐一補做：')
.code({ file: 'net/ipv4/tcp_output.c', fn: 'void tcp_release_cb(struct sock *sk)', from: 'do {', to: 'tcp_send_ack(sk);', title: 'tcp_release_cb()（節錄）', focus: { x: '} while (!try_cmpxchg(&sk->sk_tsq_flags, &flags, nflags));', t: 'tcp_tsq_write(sk);', w: 'tcp_write_timer_handler(sk);', d: 'tcp_delack_timer_handler(sk);', a: 'tcp_send_ack(sk);' } })
.fig({ type: 'table', id: 'def', title: '延後的五種工作', cols: ['bit', '誰設', '放鎖時做什麼'], rows: [
    { cells: ['<code>TSQ_DEFERRED</code>', '送出的再啟動（TX 完成、pacing 計時器）', '<code>tcp_tsq_write()</code>'] },
    { cells: ['<code>WRITE_TIMER_DEFERRED</code>', '重傳／probe 計時器', '<code>tcp_write_timer_handler()</code>'] },
    { cells: ['<code>DELACK_TIMER_DEFERRED</code>', 'delayed ACK 計時器', '<code>tcp_delack_timer_handler()</code>'] },
    { cells: ['<code>MTU_REDUCED_DEFERRED</code>', '收到路徑 MTU 變小', '<code>mtu_reduced()</code>'] },
    { cells: ['<code>ACK_DEFERRED</code>', '處理 backlog 時決定要馬上 ACK', '<code>tcp_send_ack()</code>'] } ] })
.p('最後一種值得注意。處理 backlog 時，只要累積超過一個 MSS 沒確認，就可能想馬上送 ACK。<code>__tcp_ack_snd_check()</code> 看到 socket 被持有，且 <code>tcp_backlog_ack_defer</code> 開著（預設開），就只舉 bit。<b>資料依序到達時，一整批 backlog 只送一個 ACK</b>。亂序時的前幾個重複 ACK 不走這個旗標，立刻送。', { cite: ['net/ipv4/tcp_input.c', 'READ_ONCE(net->ipv4.sysctl_tcp_backlog_ack_defer)) {'] })
.aside('<p>為什麼要 <code>sock_hold()</code>：補做之前 socket 不能消失。<code>tcp_release_cb()</code> 做完各項再 <code>__sock_put()</code>。<code>ACK_DEFERRED</code> 不需要，因為它是持有者自己設、自己做。</p>', { kind: 'deep' })
.conclude('<b>手法：延後的工作用 bit 記，重複觸發自然合併。</b>',
  { proof: 'GDB 停在帶 <code>ACK_DEFERRED</code> 的 <code>tcp_release_cb</code>：<code>owned=1</code>，呼叫鏈看時序，兩種都量到過：<code>__sk_flush_backlog → tcp_release_cb</code>，或 <code>release_sock → tcp_release_cb_cond → tcp_release_cb</code>。' })

.verify('<p>跑 <code>verify/run.sh ch19-lock-b3</code>：</p><pre>ch19 add_backlog owned=1 state=2 backlog_len=0 rcvbuf=131072 sndbuf=16384\nch19 add_backlog limit=335872\nch19 add_backlog in_serving_softirq=1\nch19 __release_sock owned=1 backlog_len_nonzero=1\nch19 __release_sock in_serving_softirq=0\nch19 __release_sock bt __release_sock &lt;- release_sock &lt;-\n    inet_wait_for_connect\nch19 backlog_rcv owned=1\nch19 backlog_rcv in_serving_softirq=0\nch19 backlog_rcv bt tcp_v4_do_rcv &lt;- sk_backlog_rcv &lt;- __release_sock</pre><p>另有一組和時序有關的輸出，<code>verify/run.sh</code> 不比對。延後的 ACK 可能走下面任一條，也可能整輪沒發生：</p><pre>info release_cb bt tcp_release_cb &lt;- __sk_flush_backlog &lt;-\n    tcp_recvmsg_locked\ninfo release_cb bt tcp_release_cb &lt;- tcp_release_cb_cond &lt;- release_sock</pre><p>同一個封包在 softirq 進 backlog（<code>in_serving_softirq=1</code>），在 process context 被處理（0）。全程 <code>owned=1</code>。延後的 ACK 在清 backlog 之後送出。</p><p>逐步圖解：<a href="../../codeviz/19-tcp-socket/backlog.html">recv() 持有 socket 時，新 segment 抵達</a>。</p>')
.next('鎖的分工清楚了。下一回看拿到 segment 之後做什麼：怎麼讓大部分封包走最短的路，亂序的又放到哪裡。')
.emit();
