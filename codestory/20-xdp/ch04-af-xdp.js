'use strict';
const C = require('./_common');
const { r, XDPC, XSK, POOL, Q, VIO, XDP_H } = C;

C.chapter(4)
.recall('<p>redirect 分兩階段：<code>xdp_do_redirect</code> 排入，NAPI 結束前 <code>xdp_do_flush</code>。目標可以是裝置、CPU，或這一回的主角：AF_XDP socket。</p>')

.section('劃出一塊雙方都看得到的緩衝區', {
  goal: 'user space 配置 buffer，核心釘住它，雙方用偏移量指稱同一塊資料。',
  problem: '一般 socket 收包要把資料從核心 buffer 複製到 user buffer，每次 <code>recv</code> 還要一次系統呼叫。要共用記憶體，雙方的虛擬位址不同，而且核心在 softirq 裡不能 page fault。另外，一塊 buffer 現在歸誰，要有明確的規則。' })
.p('這塊記憶體叫 <b>UMEM</b>，切成固定大小的 chunk。user space 用 <code>mmap</code> 配好，再用 <code>setsockopt(XDP_UMEM_REG)</code> 交給核心。核心把每一頁釘住：')
.code({ file: 'net/xdp/xdp_umem.c', fn: 'static int xdp_umem_pin_pages(struct xdp_umem *umem, unsigned long address)', from: 'npgs = pin_user_pages(address, umem->npgs,', to: 'npgs = pin_user_pages(address, umem->npgs,', focus: { pin: 'npgs = pin_user_pages(address, umem->npgs,' } })
.p('釘住的頁計入 <code>RLIMIT_MEMLOCK</code>。chunk 大小要在 2048 和一頁之間；aligned 模式還要是 2 的次方。傳遞時只用<b>相對 UMEM 開頭的偏移</b>，所以兩邊的位址不同也沒關係。')
.p('所有權用四個 ring 傳遞。每個 ring 只有一個生產者、一個消費者：')
.fig({ type: 'table', id: 'rings', title: '四個 ring', cols: ['ring', '內容', '生產者 → 消費者', '意思'], rows: [
  { id: 'r-fq', cells: ['fill（FQ）', '<code>u64</code> addr', 'user → 核心', '這塊空的給你收包'] },
  { id: 'r-rx', cells: ['RX', '<code>xdp_desc</code>', '核心 → user', '收到了，在這裡'] },
  { id: 'r-tx', cells: ['TX', '<code>xdp_desc</code>', 'user → 核心', '請送這塊'] },
  { id: 'r-cq', cells: ['completion（CQ）', '<code>u64</code> addr', '核心 → user', '送完了，還你'] } ],
  })
.fig({ type: 'flow', id: 'rxloop', title: '收包的循環', nodes: [
    { id: 'u', label: 'user space', kind: 'code', col: 2, row: 1 },
    { id: 'fq', label: 'fill', kind: 'mem', col: 1, row: 2 }, { id: 'rx', label: 'RX', kind: 'mem', col: 3, row: 2 },
    { id: 'k', label: '核心 / driver', kind: 'stack', col: 2, row: 3 } ],
  edges: [ { from: 'u', to: 'fq', kind: 'data' }, { from: 'fq', to: 'k', kind: 'data' }, { from: 'k', to: 'rx', kind: 'data' }, { from: 'rx', to: 'u', kind: 'data' } ] })
.fig({ type: 'flow', id: 'txloop', title: '送包的循環', nodes: [
    { id: 'u', label: 'user space', kind: 'code', col: 2, row: 1 },
    { id: 'tx', label: 'TX', kind: 'mem', col: 1, row: 2 }, { id: 'cq', label: 'completion', kind: 'mem', col: 3, row: 2 },
    { id: 'k', label: '核心 / driver', kind: 'stack', col: 2, row: 3 } ],
  edges: [ { from: 'u', to: 'tx', kind: 'data' }, { from: 'tx', to: 'k', kind: 'data' }, { from: 'k', to: 'cq', kind: 'data' }, { from: 'cq', to: 'u', kind: 'data' } ] })
.conclude('buffer 的所有權跟著 descriptor 走：放進 fill 或 TX 之後，user space 不該再碰，直到它從 RX 或 CQ 回來。', { proof: '<code>verify/ch20-xsk-b3</code>：32 個 chunk、<code>chunk_size=4096</code>，<code>frame_len=3840</code>（扣掉 256 的 XDP headroom）。', cite: [POOL, 'pool->frame_len = umem->chunk_size - umem->headroom -'] })

.section('讓兩邊不加鎖也看到一致的資料', {
  goal: '消費者看到 producer 前進時，一定讀得到對應的內容。',
  problem: 'ring 在共享記憶體裡，對方是 user space，不能拿核心的鎖。兩邊在不同 CPU 上，arm64 允許記憶體存取重排。先寫資料再寫索引，對方看到的順序不保證。' })
.p('ring 的版面把兩個索引放在不同的 cache line：')
.code({ file: Q, fn: 'struct xdp_ring {', focus: { p: 'u32 producer ____cacheline_aligned_in_smp;', c: 'u32 consumer ____cacheline_aligned_in_smp;', f: 'u32 flags;' } })
.p('索引是一直遞增的 32 位元數，取格子時才 <code>&amp; ring_mask</code>，所以 ring 大小要是 2 的次方。核心各存一份私有的 <code>cached_prod</code>、<code>cached_cons</code>，不用每次讀共享的那個。順序靠成對的 release 和 acquire：')
.code({ file: Q, fn: 'static inline void __xskq_cons_release(struct xsk_queue *q)', focus: { rel: 'smp_store_release(&q->ring->consumer, q->cached_cons);' } })
.code({ file: Q, fn: 'static inline void __xskq_cons_peek(struct xsk_queue *q)', focus: { acq: 'q->cached_prod = smp_load_acquire(&q->ring->producer);' } })
.code({ file: Q, fn: 'static inline void __xskq_prod_submit(struct xsk_queue *q, u32 idx)', focus: { sub: 'smp_store_release(&q->ring->producer, idx);' } })
.p('user space 要做對稱的事：讀對方的索引用 acquire，公布自己的索引用 release。<code>apps/ch20-lab/xsklab.c</code> 的 <code>load()</code>、<code>store()</code> 就是這兩個。漏掉時在 x86 上常常看不出問題，在 arm64 上會讀到舊 descriptor。')
.p('<b>核心不信任 user space 寫的值。</b>fill ring 裡的位址、TX descriptor 的位址和長度都要檢查，不合格就跳過並記在 <code>invalid_descs</code>：')
.code({ file: Q, fn: 'static inline bool xskq_cons_is_valid_desc(struct xsk_queue *q,', focus: { v: 'if (!xp_validate_desc(pool, d)) {', n: 'q->invalid_descs++;' } })
.conclude('<b>手法：單生產者單消費者 ring 加 acquire/release，再把兩端索引分到不同 cache line。</b>', { proof: '實測 lab：40 次收送後四個 ring 的索引是 <code>FQ p=56 c=40  RX p=40 c=40  TX p=40 c=40  CQ p=40 c=40</code>，超過 ring 大小 16 仍一直遞增。', cite: [Q, 'producer                         consumer'] })

.section('把 socket 綁到某一個接收佇列', {
  goal: '指定裝置的第幾號佇列歸這個 socket，XDP 程式找得到它。',
  problem: 'fill ring 只有一個消費者。多個接收佇列在不同 CPU 上收包，若都往同一個 socket 送，單一消費者的假設就破了。程式又要怎麼指名一個 user space 的 socket？' })
.p('<code>bind()</code> 給的是（介面、佇列號）。pool 記在該佇列的結構上，一個佇列只能有一個：')
.code({ file: XSK, fn: 'static int __xsk_reg_pool_at_qid(struct net_device *dev,', focus: { busy: 'if (xsk_get_pool_from_qid(dev, queue_id))', rx: 'dev->_rx[queue_id].pool = pool;' } })
.p('收包時再核對一次：封包的來源佇列必須等於 socket 綁的佇列。')
.code({ file: XSK, fn: 'static int xsk_rcv_check(struct xdp_sock *xs, struct xdp_buff *xdp, u32 len)', focus: { b: 'if (!xsk_is_bound(xs))', q: 'if (!xsk_dev_queue_valid(xs, xdp->rxq))' } })
.p('程式指名 socket 的方法是 <code>BPF_MAP_TYPE_XSKMAP</code>。user space 把 socket 的 fd 寫進去，核心換成指標存起來。慣用寫法用佇列號當 key：')
.code({ title: 'xdp_to_xsk（節錄）', file: 'apps/ch20-lab/xdp.bpf.c', fn: 'SEC("xdp") int xdp_to_xsk(struct xdp_md *ctx)' , near: 0, end: 'return bpf_redirect_map(&xsks, ctx->rx_queue_index, XDP_PASS);' })
.p('只把 ARP 交給 socket，其他放行。<b>AF_XDP 不接管整張網卡</b>：同一個佇列上沒被 redirect 的封包照常走 stack。要讓特定流量固定落在某個佇列，得另外用網卡的 flow steering 設定（<code>ethtool -N</code>）。')
.p('同一個佇列也可以給多個 socket：第二個之後用 <code>XDP_SHARED_UMEM</code> bind，指定第一個 socket 的 fd。同裝置同佇列時它們共用同一個 pool 和同一組 fill、completion ring，各自有 RX 和 TX ring；不能再指定 copy、zero-copy 等旗標。這時 XSKMAP 的 key 就不能只用佇列號，由程式決定分給誰。換佇列或裝置也能共用 UMEM，但要有自己的 fill 和 completion ring。')
.code({ title: 'xsk_bind（節錄：同佇列共用）', file: XSK, fn: 'static int xsk_bind(struct socket *sock, struct sockaddr_unsized *addr, int addr_len)', from: '/* Share the buffer pool with the other socket. */', to: 'xs->pool = umem_xs->pool;', focus: { g: 'xp_get_pool(umem_xs->pool);' } })
.conclude('一個（裝置、佇列）對一組 fill/completion ring。多佇列就各開 socket。', { proof: '<code>verify/ch20-xsk-b3</code>：<code>xp_assign_dev queue=0 flags=0xa</code>（<code>XDP_COPY | XDP_USE_NEED_WAKEUP</code>）。', cite: [C.XSK, 'One fill and completion ring required for each queue id.'] })

.section('把收到的封包複製進 UMEM', {
  goal: '封包出現在 RX ring，原本的收包 buffer 立刻還給 driver。',
  problem: 'copy 模式下網卡照常寫進 driver 的 page pool。資料要搬進 user space 給的 chunk。chunk 從哪裡來？RX ring 什麼時候公布？' })
.p('xskmap 的 redirect 不走 bulk queue，<code>__xsk_map_redirect()</code> 當場處理每個封包：')
.code({ file: XSK, fn: 'int __xsk_map_redirect(struct xdp_sock *xs, struct xdp_buff *xdp)', focus: { rcv: 'err = xsk_rcv(xs, xdp);', list: 'list_add(&xs->flush_node, flush_list);' } })
.code({ title: '__xsk_rcv（節錄）', file: XSK, fn: 'static int __xsk_rcv(struct xdp_sock *xs, struct xdp_buff *xdp, u32 len)', from: 'if (len <= frame_size && !xdp_buff_has_frags(xdp)) {', to: 'return 0;', toNear: 342,
  focus: { alloc: 'xsk_xdp = xsk_buff_alloc(xs->pool);', drop: 'xs->rx_dropped++;', cp: { has: 'memcpy(xsk_xdp->data - meta_len, copy_from, rem);' }, post: 'err = __xsk_rcv_zc(xs, xskb, len, 0);' } })
.p('<code>xsk_buff_alloc()</code> 從 fill ring 取一個位址。fill ring 空了就丟封包，<code>rx_dropped</code> 加一。這裡的 <code>__xsk_rcv_zc()</code> 只負責寫 RX descriptor（預留格子，還沒公布）。')
.p('公布發生在 flush。NAPI 這一批全部處理完，才一次推進 RX 的 producer 和 fill ring 的 consumer，再喚醒等在 <code>poll()</code> 的行程：')
.code({ file: XSK, fn: 'static void xsk_flush(struct xdp_sock *xs)', focus: { rx: 'xskq_prod_submit(xs->rx);', fq: '__xskq_cons_release(xs->pool->fq);', wake: 'sock_def_readable(&xs->sk);' } })
.fig({ type: 'table', id: 'st', title: '一個封包前後的索引（實測）', cols: ['欄位', 'flush 前', 'flush 後'], rows: [
  { cells: ['RX <code>cached_prod</code>（私有）', '1', '1'] }, { cells: ['RX <code>ring-&gt;producer</code>（user 看得到）', '0', '1'], cls: 'hot' },
  { cells: ['FQ <code>cached_cons</code>（私有）', '1', '1'] }, { cells: ['FQ <code>ring-&gt;consumer</code>', '0', '1'], cls: 'hot' } ] })
.p('複製從 <code>data_meta</code> 開始，所以程式寫的 metadata 也跟過去，放在 <code>desc.addr</code> <b>之前</b>。<code>struct xdp_desc</code> 有 <code>addr</code>、<code>len</code>、<code>options</code> 三個欄位（<code>options</code> 放旗標），沒有 metadata 長度，雙方要自己約定。')
.conclude('copy 模式是「一次複製、批次公布」。fill ring 供不上時靜默丟包，只有 <code>XDP_STATISTICS</code> 看得到。', { proof: '<code>verify/ch20-xsk-b3</code>：呼叫鏈 <code>__xsk_rcv ← xsk_rcv ← __xsk_map_redirect</code>；<code>__xsk_map_flush ← xdp_do_flush ← virtnet_poll</code> 前後的值如上表。實測 lab 收到的 <code>desc.addr=0x100</code>（chunk 0 偏移 256）。', cite: ['Documentation/networking/xdp-rx-metadata.rst', 'descriptor does _not_ explicitly carry the size of the metadata'] })

.section('從 UMEM 送出並把 chunk 還給使用者', {
  goal: 'user 寫好 TX descriptor 後叫醒核心，送完的位址出現在 completion ring。',
  problem: 'TX ring 的生產者是 user space，核心不會自己知道有新東西。送出是非同步的，完成前 chunk 不能還。completion ring 萬一滿了呢？' })
.p('user 用 <code>sendto(fd, NULL, 0, MSG_DONTWAIT, …)</code> 踢一下。copy 模式在這次系統呼叫裡把 descriptor 變成 <code>sk_buff</code> 送出：')
.code({ title: '__xsk_generic_xmit（節錄）', file: XSK, fn: 'static int __xsk_generic_xmit(struct sock *sk)', from: 'while (xskq_cons_peek_desc(xs->tx, &desc, xs->pool)) {', to: 'skb = xsk_build_skb(xs, &desc);',
  skip: [['if (max_batch-- == 0) {', 'goto out;'], ['if (unlikely(xs->drain_cont)) {', 'continue;']],
  focus: { peek: 'while (xskq_cons_peek_desc(xs->tx, &desc, xs->pool)) {', res: 'err = xsk_cq_reserve_locked(xs->pool);', build: 'skb = xsk_build_skb(xs, &desc);' } })
.p('<b>先在 completion ring 預留位置，才建 skb。</b>預留不到就回 <code>-EAGAIN</code>。所以核心不需要任何暫存佇列，user 不收 CQ 就自然送不出去。')
.p('一次 <code>sendto()</code> 也不保證送完整個 TX ring。每次最多處理 <code>max_tx_budget</code> 個（預設 32，可用 <code>XDP_MAX_TX_SKB_BUDGET</code> 改），超過就回 <code>-EAGAIN</code>，要再呼叫一次。')
.p('skb 的 destructor 是 <code>xsk_destruct_skb()</code>。裝置送完釋放 skb 時，位址才寫進 completion ring。')
.aside('<p>copy 模式的 TX 不一定複製資料。<code>virtio_net</code> 設了 <code>IFF_TX_SKB_NO_LINEAR</code>，<code>xsk_build_skb()</code> 改走 <code>xsk_build_skb_zerocopy()</code>：skb 的 frags 直接指向 UMEM 的頁，只加引用計數。沒設這個旗標的裝置才用 <code>skb_store_bits()</code> 複製。名稱裡的 copy/zero-copy 模式主要指 RX 與 driver 介面。</p>', { kind: 'deep' })
.p('另一個旗標是 <code>XDP_USE_NEED_WAKEUP</code>。核心在 ring 的 <code>flags</code> 寫 <code>XDP_RING_NEED_WAKEUP</code>，user 只在看到它時才做系統呼叫：')
.code({ title: '__xsk_sendmsg（節錄）', file: XSK, fn: 'static int __xsk_sendmsg(struct socket *sock, struct msghdr *m, size_t total_len)', from: 'pool = xs->pool;', to: 'return xsk_generic_xmit(sk);',
  focus: { c: 'if (READ_ONCE(pool->cached_tx_need_wakeup)) {', zc: 'return xsk_wakeup(xs, XDP_WAKEUP_TX);', cp: 'return xsk_generic_xmit(sk);' } })
.conclude('<b>手法：先預留完成通知的位置再開始工作</b>，背壓自動傳回生產者。', { proof: '<code>verify/ch20-xsk-b3</code>：TX 呼叫鏈 <code>__xsk_generic_xmit ← … ← xsk_sendmsg</code>。lab 中 CQ 的 producer 每送一個加一。', cite: [XSK, 'This is the backpressure mechanism for the Tx path.', 1302] })

.verify('<p><code>apps/ch20-lab/run.sh copy</code>：用 AF_XDP 送 40 個 ARP request 給 QEMU 的 <code>10.0.2.2</code>，再用同一個 socket 收 reply。</p><pre>ch20 bind(copy) 成功: zerocopy=0\nch20 bind 後   FQ p=16 c=0  RX p=0 c=0  TX p=0 c=0  CQ p=0 c=0  fq.flags=0\nch20 reply #1    RX desc addr=0x100 (chunk 0 + 256) len=64 arp_op=2\nch20 收一個後 FQ p=17 c=1  RX p=1 c=1  TX p=1 c=1  CQ p=1 c=1  fq.flags=0\nch20 reply #18    RX desc addr=0x1100 (chunk 1 + 256) len=64 arp_op=2\nch20 結束     FQ p=56 c=40  RX p=40 c=40  TX p=40 c=40  CQ p=40 c=40  fq.flags=0\nch20 送 40 收 40  rx_dropped=0 rx_ring_full=0 fill_ring_empty=0</pre><p>四個 ring 都走完一輪以上。整個程式沒有用任何 AF_XDP 函式庫，只有 <code>socket</code>、<code>setsockopt</code>、<code>mmap</code>、<code>bind</code>、<code>sendto</code>、<code>poll</code>。要看逐步的圖，開本章的 codeviz 頁。</p>')
.next('收包時還多了一次 <code>memcpy</code>。下回讓網卡直接寫進 UMEM。')
.emit();
