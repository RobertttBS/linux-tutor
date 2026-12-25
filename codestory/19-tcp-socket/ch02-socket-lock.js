'use strict';
const { P, r, series } = require('./lib');
const SOCK = 'net/core/sock.c';

P.chapter({ series, n: 2 })

.recall('上回說到：收到的 segment 和使用者的 fd，都走到同一個 <code>struct sock</code>。收封包的一方跑在 softirq，使用者的一方是一般 thread。兩邊都會改序號和佇列。')

.section('用一把分成兩半的鎖滿足兩種使用者', {
  goal: 'thread 可以長時間持有 socket 而且能睡；softirq 只用很短的時間，永遠不睡。',
  problem: 'spinlock 持有者不能睡，但 <code>recv()</code> 要把資料複製到 user space，可能 page fault。mutex 可以睡，但 softirq 不能拿會睡的鎖。兩種鎖單獨用都不行。' })
.p('<code>socket_lock_t</code> 把它們合起來：一個 spinlock、一個 <code>owned</code> 旗標、一個 wait queue。')
.code({ file: 'include/net/sock.h', fn: 'typedef struct {', from: 'typedef struct {', to: 'wait_queue_head_t	wq;', title: 'socket_lock_t（節錄）', focus: { o: { has: 'int		owned;', refs: ['two-own'] }, s: { has: 'spinlock_t	slock;', refs: ['two-s2'] }, w: { has: 'wait_queue_head_t	wq;', refs: ['two-wq'] } } })
.p('thread 用 <code>lock_sock()</code>。它拿 spinlock 只是為了改 <code>owned</code>，設好就放掉：')
.code({ file: SOCK, fn: 'void noinline lock_sock_nested(struct sock *sk, int subclass)', from: 'spin_lock_bh(&sk->sk_lock.slock);', to: 'spin_unlock_bh(&sk->sk_lock.slock);', title: 'lock_sock_nested()（慢速路徑）', focus: {
    a: 'spin_lock_bh(&sk->sk_lock.slock);', b: 'if (unlikely(sock_owned_by_user_nocheck(sk)))', c: { has: 'sk->sk_lock.owned = 1;', refs: ['two-own'] }, d: 'spin_unlock_bh(&sk->sk_lock.slock);' } })
.p('<code>owned</code> 已經是 1 時，<code>__lock_sock()</code> 讓 thread 睡在 wait queue 上。<b>「持有 socket」指的是 <code>owned = 1</code>，不是持有 spinlock。</b>持有期間 spinlock 是放開的、BH 是開的、可以睡。')
.p('softirq 那邊在 <code>tcp_v4_rcv()</code> 的尾端：拿 spinlock，看旗標，二選一。')
.code({ file: 'net/ipv4/tcp_ipv4.c', fn: 'int tcp_v4_rcv(struct sk_buff *skb)', from: 'bh_lock_sock_nested(sk);', to: 'bh_unlock_sock(sk);', toNear: 2308, title: 'tcp_v4_rcv()（節錄）', focus: {
    l: { has: 'bh_lock_sock_nested(sk);', refs: ['two-s2'] }, free: { has: 'ret = tcp_v4_do_rcv(sk, skb);', refs: ['two-run'], near: 2303 }, busy: { has: 'drop_reason = tcp_add_backlog(sk, skb);', refs: ['two-back'] } } })
.p('把兩邊放在同一條時間線上。看 <code>owned</code> 和 slock 各拿多久，以及封包 2 到的時候 softirq 做了什麼。')
.fig({ type: 'timeline', id: 'two', title: '長時間靠 owned，slock 只拿一下',
  alt: 'thread 甲持有 owned 很久，slock 只在頭尾各拿一下。封包 1 在持有之前到，softirq 直接處理。封包 2 在持有期間到，softirq 掛進 backlog 就走。thread 乙睡著等，甲放手後才持有',
  width: 390, height: 262, legend: '時間由左到右，不按比例。slock 依序是封包 1、甲、封包 2、乙、甲、乙拿的。甲放手前處理封包 2 時會暫時放開 slock，這裡沒畫。',
  items: {
    l1: { shape: 'text', x: 4, y: 28, label: 'thread 甲', size: 14, anchor: 'start' }, own: { shape: 'bar', x: 152, y: 28, w: 178, h: 28, label: 'owned = 1，可以睡', tone: 'accent' },
    l2: { shape: 'text', x: 4, y: 76, label: 'slock', size: 14, anchor: 'start' }, s0: { shape: 'bar', x: 78, y: 76, w: 58, h: 28, tone: 'warn' }, s1: { shape: 'bar', x: 146, y: 76, w: 10, h: 28, tone: 'warn' }, s2: { shape: 'bar', x: 206, y: 76, w: 10, h: 28, tone: 'warn' }, s3: { shape: 'bar', x: 254, y: 76, w: 10, h: 28, tone: 'warn' }, s4: { shape: 'bar', x: 322, y: 76, w: 10, h: 28, tone: 'warn' }, s5: { shape: 'bar', x: 342, y: 76, w: 10, h: 28, tone: 'warn' },
    l3: { shape: 'text', x: 4, y: 124, label: 'softirq', size: 14, anchor: 'start' }, run: { shape: 'bar', x: 78, y: 124, w: 58, h: 28, label: '封包 1', tone: 'ok' }, p2: { shape: 'bar', x: 182, y: 124, w: 58, h: 28, label: '封包 2' },
    t1: { shape: 'text', x: 107, y: 154, label: '直接處理', size: 13 }, t2: { shape: 'text', x: 211, y: 154, label: '掛上就走', size: 13 },
    l4: { shape: 'text', x: 4, y: 192, label: 'backlog', size: 14, anchor: 'start' }, back: { shape: 'bar', x: 212, y: 192, w: 112, h: 28, label: '封包 2 等著' },
    l5: { shape: 'text', x: 4, y: 240, label: 'thread 乙', size: 14, anchor: 'start' }, wq: { shape: 'bar', x: 260, y: 240, w: 78, h: 28, label: '睡在 wq', tone: 'mute' }, w2: { shape: 'bar', x: 348, y: 240, w: 40, h: 28, label: '持有', tone: 'accent' } },
  edges: {}, hot: ['own', 's2'] })
.p('兩邊都會等 slock，但每次只等一下；softirq 從來不等 <code>owned</code>。封包 2 留在 backlog，由甲放手前自己處理（第 3 節）。')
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
.code({ file: SOCK, fn: 'void release_sock(struct sock *sk)', focus: { bl: { has: '__release_sock(sk);', refs: ['drain-k1'] }, cb: 'sk->sk_prot->release_cb(sk);', own: { has: 'sock_release_ownership(sk);', refs: ['drain-own'] }, wake: 'wake_up(&sk->sk_lock.wq);' } })
.p('處理 backlog 的迴圈把整條串列摘下來，<b>放掉 spinlock</b>，逐個交給 <code>sk_backlog_rcv()</code>（TCP 是 <code>tcp_v4_do_rcv()</code>），再拿回 spinlock 看有沒有新的：')
.code({ file: SOCK, fn: 'void __release_sock(struct sock *sk)', focus: { take: 'sk->sk_backlog.head = sk->sk_backlog.tail = NULL;', un: 'spin_unlock_bh(&sk->sk_lock.slock);', run: 'sk_backlog_rcv(sk, skb);', re: 'cond_resched();', len: 'sk->sk_backlog.len = 0;' } })
.p('這段期間 <code>owned</code> 仍是 1，所以 softirq 新收到的封包還是進 backlog，不會插隊。<code>len</code> 到最後才歸零：處理中的量仍算在上限裡。這樣對端狂送時，迴圈也會因為超限而停止進貨。')
.p('處理封包時 slock 是放開的。看封包 3 這時候到會怎樣，以及長度什麼時候才歸零。')
.fig({ type: 'anim', id: 'drain', title: '摘下整串，放開鎖處理，再回頭看一次',
  alt: '持有者把 backlog 的 1、2 整串摘下，放開 slock 處理。這時封包 3 進來，掛在 backlog。持有者處理完 1、2，再看一次，處理 3。backlog 空了，長度才歸零',
  width: 390, height: 256, legend: '長度實際算 bytes，這裡用封包個數表示。程式碼節錄自 __release_sock()。步驟 4 由 softirq 執行，不在這段程式碼裡。',
  code: { cite: 'net/core/sock.c', lines: ['while ((skb = sk->sk_backlog.head)) {', '    backlog.head = ….tail = NULL;', '    spin_unlock_bh(&sk->sk_lock.slock);', '    do {', '        next = skb->next;', '        sk_backlog_rcv(sk, skb);', '        skb = next;', '    } while (skb);', '    spin_lock_bh(&sk->sk_lock.slock);', '}', 'sk->sk_backlog.len = 0;'],
    src: ['while ((skb = sk->sk_backlog.head) != NULL) {', 'sk->sk_backlog.head = sk->sk_backlog.tail = NULL;', null, null, null, null, null, null, null, null, null] },
  items: {
    own: { shape: 'box', x: 68, y: 28, w: 116, h: 40, label: 'owned = 1', tone: 'accent' }, sl: { shape: 'box', x: 258, y: 28, w: 236, h: 40, label: 'slock：持有者拿著', tone: 'warn' },
    f1: { shape: 'box', x: 195, y: 92, w: 378, h: 56 }, n1: { shape: 'text', x: 14, y: 92, label: 'backlog', size: 14, anchor: 'start' }, len: { shape: 'text', x: 340, y: 92, label: '長度 2', size: 14 },
    f2: { shape: 'box', x: 195, y: 156, w: 378, h: 56 }, n2: { shape: 'text', x: 14, y: 156, label: '持有者手上', size: 14, anchor: 'start' },
    f3: { shape: 'box', x: 195, y: 220, w: 378, h: 56 }, n3: { shape: 'text', x: 14, y: 220, label: '處理完', size: 14, anchor: 'start' },
    k1: { shape: 'box', x: 130, y: 92, w: 38, h: 36, label: '1' }, k2: { shape: 'box', x: 184, y: 92, w: 38, h: 36, label: '2' }, k3: { shape: 'box', x: 130, y: 92, w: 38, h: 36, label: '3' } },
  edges: {}, hidden: ['k3'],
  steps: [
    { say: '持有者要放手了，發現 backlog 有 1、2。它自己處理。', line: 0, hot: ['k1', 'k2'] },
    { say: '先把整串摘下來。backlog 空了，可以再收新的，但長度還是 2。', line: 1, set: { k1: { y: 156 }, k2: { y: 156 } }, hot: ['k1', 'k2'] },
    { say: '放開 slock。處理封包要一段時間，不能讓 softirq 一直轉圈等。', line: 2, set: { sl: { label: 'slock：沒有人拿', tone: 'ok' } }, hot: ['sl'] },
    { say: '封包 3 到了。softirq 拿一下 slock，看到 owned 還是 1，就把 3 掛進 backlog 走人。3 不會插隊。', set: { len: { label: '長度 3' } }, show: ['k3'], hot: ['k3', 'len'] },
    { say: '持有者依序處理完 1、2。', line: 5, set: { k1: { y: 220, tone: 'ok' }, k2: { y: 220, tone: 'ok' } }, hot: ['k1', 'k2'] },
    { say: '拿回 slock，回到迴圈開頭再看一次：backlog 還有 3。', line: 8, set: { sl: { label: 'slock：持有者拿著', tone: 'warn' } }, hot: ['sl'] },
    { say: '3 也走一遍：摘下、放鎖、處理、拿回 slock。處理的順序是 1、2、3。', line: 8, set: { k3: { x: 238, y: 220, tone: 'ok' } }, hot: ['k3'] },
    { say: 'backlog 空了，長度才歸零。中途不歸零，對端一直灌就會撞到上限、開始丟包，迴圈才一定會結束。', line: 10, set: { len: { label: '長度 0' } }, hot: ['len'] } ] })
.p('清完 backlog，<code>release_sock()</code> 先補做延後的工作（TCP 是 <code>tcp_release_cb()</code>，見下一節），最後才把 <code>owned</code> 改成 0。從那時起，softirq 直接處理封包。「整串摘下、放開、處理、再看一次」，和 Ch8 第 3 回先清空待辦再開中斷是同一個手法。')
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
