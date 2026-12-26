'use strict';
const C = require('./_common');
const { r, XDPC, XSK, POOL, Q, VIO, XDP_H } = C;

C.chapter(4)
.recall('<p>redirect 分兩階段：<code>xdp_do_redirect</code> 排入，NAPI 結束前 <code>xdp_do_flush</code>。目標可以是裝置、CPU，或這一回的主角：AF_XDP socket。</p>')

.section('劃出一塊雙方都看得到的緩衝區', {
  goal: '使用者空間配置 buffer，kernel 釘住它，雙方用偏移量指稱同一塊資料。',
  problem: '一般 socket 收包要把資料從 kernel buffer 複製到 user buffer，每次 <code>recv</code> 還要一次系統呼叫。要共用記憶體，雙方的虛擬位址不同，而且 kernel 在 softirq 裡不能缺頁。另外，一塊 buffer 現在歸誰，要有明確的規則。' })
.p('這塊記憶體叫 <b>UMEM</b>，切成固定大小的 chunk。使用者空間用 <code>mmap</code> 配好，再用 <code>setsockopt(XDP_UMEM_REG)</code> 交給 kernel。kernel 把每一頁釘住：')
.code({ file: 'net/xdp/xdp_umem.c', fn: 'static int xdp_umem_pin_pages(struct xdp_umem *umem, unsigned long address)', from: 'npgs = pin_user_pages(address, umem->npgs,', to: 'npgs = pin_user_pages(address, umem->npgs,', focus: { pin: 'npgs = pin_user_pages(address, umem->npgs,' } })
.p('釘住的頁計入 <code>RLIMIT_MEMLOCK</code>，超過時回 <code>-ENOBUFS</code>；有 <code>CAP_IPC_LOCK</code> 的行程不受限。chunk 大小要在 2048 和一頁之間；aligned 模式還要是 2 的次方。傳遞時只用<b>相對 UMEM 開頭的偏移</b>，所以兩邊的位址不同也沒關係。')
.p('所有權用四個 ring 傳遞。每個 ring 只能有一個生產者、一個消費者，這是使用時要守的規則：')
.fig({ type: 'table', id: 'rings', title: '四個 ring', cols: ['ring', '內容', '生產者 → 消費者', '意思'], rows: [
  { id: 'r-fq', cells: ['fill（FQ）', '<code>u64</code> addr', 'user → kernel', '這塊空的給你收包'] },
  { id: 'r-rx', cells: ['RX', '<code>xdp_desc</code>', 'kernel → user', '收到了，在這裡'] },
  { id: 'r-tx', cells: ['TX', '<code>xdp_desc</code>', 'user → kernel', '請送這塊'] },
  { id: 'r-cq', cells: ['completion（CQ）', '<code>u64</code> addr', 'kernel → user', '送完了，還你'] } ],
  })
.p('把四個 ring 接起來看，注意每個 ring 的箭頭都只往一個方向：')
.fig({ type: 'tree', id: 'loop', title: 'chunk 收一圈、送一圈，每個 ring 只走一個方向',
  alt: '收包：user 把空 chunk 放進 fill，kernel 裝好封包放進 RX，user 讀完再放回 fill。送包：user 寫好放進 TX，kernel 送完放進 completion，user 再拿來用',
  width: 390, height: 330, legend: 'ring 裡只放 chunk 的位置，RX 和 TX 多放長度。封包資料一直留在 UMEM。',
  items: {
    h1: { shape: 'text', x: 99, y: 16, label: '收包', size: 14, tone: 'accent' }, h2: { shape: 'text', x: 291, y: 16, label: '送包', size: 14, tone: 'ok' }, uo: { shape: 'box', x: 195, y: 74, w: 384, h: 84 }, ut: { shape: 'text', x: 10, y: 44, label: 'user space', size: 13, anchor: 'start' },
    ko: { shape: 'box', x: 195, y: 264, w: 384, h: 84 }, kt: { shape: 'text', x: 10, y: 294, label: 'kernel／driver', size: 13, anchor: 'start' }, u1: { shape: 'box', x: 52, y: 82, w: 74, h: 40, label: '交出空的' }, u2: { shape: 'box', x: 146, y: 82, w: 74, h: 40, label: '讀完' },
    u3: { shape: 'box', x: 244, y: 82, w: 74, h: 40, label: '寫好' }, u4: { shape: 'box', x: 338, y: 82, w: 74, h: 40, label: '再拿來用' }, fq: { shape: 'box', x: 52, y: 168, w: 78, h: 44, label: 'fill', sub: '空的', tone: 'accent' }, rx: { shape: 'box', x: 146, y: 168, w: 78, h: 44, label: 'RX', sub: '收到的', tone: 'accent' },
    tx: { shape: 'box', x: 244, y: 168, w: 78, h: 44, label: 'TX', sub: '要送的', tone: 'ok' }, cq: { shape: 'box', x: 338, y: 168, w: 78, h: 44, label: 'CQ', sub: '送完的', tone: 'ok' }, k1: { shape: 'box', x: 52, y: 256, w: 74, h: 40, label: '拿去裝' }, k2: { shape: 'box', x: 146, y: 256, w: 74, h: 40, label: '裝好了' },
    k3: { shape: 'box', x: 244, y: 256, w: 74, h: 40, label: '拿去送' }, k4: { shape: 'box', x: 338, y: 256, w: 74, h: 40, label: '送完了' } },
  edges: { a1: { from: 'u1', to: 'fq' }, a2: { from: 'fq', to: 'k1' }, a3: { from: 'k1', to: 'k2' }, a4: { from: 'k2', to: 'rx' }, a5: { from: 'rx', to: 'u2' }, a6: { from: 'u2', to: 'u1' }, b1: { from: 'u3', to: 'tx' }, b2: { from: 'tx', to: 'k3' }, b3: { from: 'k3', to: 'k4' }, b4: { from: 'k4', to: 'cq' }, b5: { from: 'cq', to: 'u4' }, b6: { from: 'u4', to: 'u3' } } })
.p('左邊是收包的循環，右邊是送包的循環。一端只放、另一端只拿，所以每個 ring 都只有一個生產者和一個消費者。')
.conclude('buffer 的所有權跟著 descriptor 走：放進 fill 或 TX 之後，使用者空間不該再碰，直到它從 RX 或 CQ 回來。', { proof: '<code>verify/ch20-xsk-b3</code>：32 個 chunk、<code>chunk_size=4096</code>，<code>frame_len=3840</code>（扣掉 256 的 XDP headroom）。', cite: [POOL, 'pool->frame_len = umem->chunk_size - umem->headroom -'] })

.section('讓兩邊不加鎖也看到一致的資料', {
  goal: '消費者看到 producer 前進時，一定讀得到對應的內容。',
  problem: 'ring 在共享記憶體裡，對方是使用者空間，不能拿 kernel 的鎖。兩邊在不同 CPU 上，arm64 允許記憶體存取重排。先寫資料再寫索引，對方看到的順序不保證。' })
.p('ring 的版面把兩個索引放在不同的 cache line：')
.code({ file: Q, fn: 'struct xdp_ring {', focus: { p: 'u32 producer ____cacheline_aligned_in_smp;', c: 'u32 consumer ____cacheline_aligned_in_smp;', f: 'u32 flags;' } })
.p('索引是一直遞增的 32 位元數，取格子時才 <code>&amp; ring_mask</code>，所以 ring 大小要是 2 的次方。kernel 各存一份私有的 <code>cached_prod</code>、<code>cached_cons</code>，不用每次讀共享的那個。')
.p('索引不歸零有什麼好處？看兩個索引落在同一格的時候：')
.fig({ type: 'tree', id: 'idx', title: '兩個索引落在同一格，相減才知道是滿還是空',
  alt: '16 格的 ring。fill 的 producer 56、consumer 40，都落在第 8 格，相差 16 是滿的。RX 兩個都是 40，也落在第 8 格，相差 0 是空的',
  width: 390, height: 274, legend: '數字是本章 lab 結束時的實測值，格子從 0 數起。綠色是有東西的格子，灰色是空的。藍色是第 8 格：上排有東西，下排是空的。',
  items: {
    t1: { shape: 'text', x: 8, y: 18, label: 'fill：producer 56，consumer 40', size: 14, anchor: 'start' }, f0: { shape: 'box', x: 18, y: 78, w: 21, h: 28, tone: 'ok' }, f1: { shape: 'box', x: 41.6, y: 78, w: 21, h: 28, tone: 'ok' }, f2: { shape: 'box', x: 65.2, y: 78, w: 21, h: 28, tone: 'ok' },
    f3: { shape: 'box', x: 88.8, y: 78, w: 21, h: 28, tone: 'ok' }, f4: { shape: 'box', x: 112.4, y: 78, w: 21, h: 28, tone: 'ok' }, f5: { shape: 'box', x: 136, y: 78, w: 21, h: 28, tone: 'ok' }, f6: { shape: 'box', x: 159.6, y: 78, w: 21, h: 28, tone: 'ok' },
    f7: { shape: 'box', x: 183.2, y: 78, w: 21, h: 28, tone: 'ok' }, f8: { shape: 'box', x: 206.8, y: 78, w: 21, h: 28, tone: 'accent' }, f9: { shape: 'box', x: 230.4, y: 78, w: 21, h: 28, tone: 'ok' }, f10: { shape: 'box', x: 254, y: 78, w: 21, h: 28, tone: 'ok' },
    f11: { shape: 'box', x: 277.6, y: 78, w: 21, h: 28, tone: 'ok' }, f12: { shape: 'box', x: 301.2, y: 78, w: 21, h: 28, tone: 'ok' }, f13: { shape: 'box', x: 324.8, y: 78, w: 21, h: 28, tone: 'ok' }, f14: { shape: 'box', x: 348.4, y: 78, w: 21, h: 28, tone: 'ok' },
    f15: { shape: 'box', x: 372, y: 78, w: 21, h: 28, tone: 'ok' }, a1: { shape: 'text', x: 206.8, y: 46, label: '56 和 40 都在這格', size: 13, tone: 'accent' }, m1: { shape: 'text', x: 8, y: 112, label: '56 − 40 = 16，等於格數：滿的', size: 14, anchor: 'start', tone: 'ok' }, t2: { shape: 'text', x: 8, y: 162, label: 'RX：producer 40，consumer 40', size: 14, anchor: 'start' },
    r0: { shape: 'box', x: 18, y: 222, w: 21, h: 28, tone: 'mute' }, r1: { shape: 'box', x: 41.6, y: 222, w: 21, h: 28, tone: 'mute' }, r2: { shape: 'box', x: 65.2, y: 222, w: 21, h: 28, tone: 'mute' }, r3: { shape: 'box', x: 88.8, y: 222, w: 21, h: 28, tone: 'mute' },
    r4: { shape: 'box', x: 112.4, y: 222, w: 21, h: 28, tone: 'mute' }, r5: { shape: 'box', x: 136, y: 222, w: 21, h: 28, tone: 'mute' }, r6: { shape: 'box', x: 159.6, y: 222, w: 21, h: 28, tone: 'mute' }, r7: { shape: 'box', x: 183.2, y: 222, w: 21, h: 28, tone: 'mute' },
    r8: { shape: 'box', x: 206.8, y: 222, w: 21, h: 28, tone: 'accent' }, r9: { shape: 'box', x: 230.4, y: 222, w: 21, h: 28, tone: 'mute' }, r10: { shape: 'box', x: 254, y: 222, w: 21, h: 28, tone: 'mute' }, r11: { shape: 'box', x: 277.6, y: 222, w: 21, h: 28, tone: 'mute' },
    r12: { shape: 'box', x: 301.2, y: 222, w: 21, h: 28, tone: 'mute' }, r13: { shape: 'box', x: 324.8, y: 222, w: 21, h: 28, tone: 'mute' }, r14: { shape: 'box', x: 348.4, y: 222, w: 21, h: 28, tone: 'mute' }, r15: { shape: 'box', x: 372, y: 222, w: 21, h: 28, tone: 'mute' },
    a2: { shape: 'text', x: 206.8, y: 190, label: '兩個 40 都在這格', size: 13, tone: 'accent' }, m2: { shape: 'text', x: 8, y: 256, label: '40 − 40 = 0：空的', size: 14, anchor: 'start' } },
  edges: {},
  hot: [ 'f8', 'r8' ] })
.p('相減就分得出滿和空，不必另外記數量。索引本身還要讓對方在正確的時機看到，順序靠成對的 release 和 acquire（為什麼需要，見 Ch9 第 2 回）：')
.code({ file: Q, fn: 'static inline void __xskq_cons_release(struct xsk_queue *q)', focus: { rel: 'smp_store_release(&q->ring->consumer, q->cached_cons);' } })
.code({ file: Q, fn: 'static inline void __xskq_cons_peek(struct xsk_queue *q)', focus: { acq: 'q->cached_prod = smp_load_acquire(&q->ring->producer);' } })
.code({ file: Q, fn: 'static inline void __xskq_prod_submit(struct xsk_queue *q, u32 idx)', focus: { sub: 'smp_store_release(&q->ring->producer, idx);' } })
.p('使用者空間要做對稱的事：讀對方的索引用 acquire，公布自己的索引用 release。<code>apps/ch20-lab/xsklab.c</code> 的 <code>load()</code>、<code>store()</code> 就是這兩個。漏掉時在 x86 上常常看不出問題，在 arm64 上可能讀到舊 descriptor。')
.p('<b>kernel 不信任使用者空間寫的值。</b>fill ring 裡的位址、TX descriptor 的位址和長度都要檢查，不合格就跳過並記在 <code>invalid_descs</code>：')
.code({ file: Q, fn: 'static inline bool xskq_cons_is_valid_desc(struct xsk_queue *q,', focus: { v: 'if (!xp_validate_desc(pool, d)) {', n: 'q->invalid_descs++;' } })
.conclude('<b>手法：單生產者單消費者 ring 加 acquire/release，再把兩端索引分到不同 cache line。</b>', { proof: '實測 lab：40 次收送後四個 ring 的索引是 <code>FQ p=56 c=40  RX p=40 c=40  TX p=40 c=40  CQ p=40 c=40</code>，超過 ring 大小 16 仍一直遞增。', cite: [Q, 'producer                         consumer'] })

.section('把 socket 綁到某一個接收佇列', {
  goal: '指定裝置的第幾號佇列歸這個 socket，XDP 程式找得到它。',
  problem: 'fill ring 只有一個消費者。多個接收佇列在不同 CPU 上收包，若都往同一個 socket 送，單一消費者的假設就破了。程式又要怎麼指名一個使用者空間的 socket？' })
.p('<code>bind()</code> 給的是（介面、佇列號）。pool 記在該佇列的結構上，一個佇列只能有一個：')
.code({ file: XSK, fn: 'static int __xsk_reg_pool_at_qid(struct net_device *dev,', focus: { busy: 'if (xsk_get_pool_from_qid(dev, queue_id))', rx: 'dev->_rx[queue_id].pool = pool;' } })
.p('收包時再核對一次：封包的來源佇列必須等於 socket 綁的佇列。')
.code({ file: XSK, fn: 'static int xsk_rcv_check(struct xdp_sock *xs, struct xdp_buff *xdp, u32 len)', focus: { b: 'if (!xsk_is_bound(xs))', q: 'if (!xsk_dev_queue_valid(xs, xdp->rxq))' } })
.p('程式指名 socket 的方法是 <code>BPF_MAP_TYPE_XSKMAP</code>。使用者空間把 socket 的 fd 寫進去，kernel 換成指標存起來。慣用寫法用佇列號當 key：')
.code({ title: 'xdp_to_xsk（節錄）', file: 'apps/ch20-lab/xdp.bpf.c', fn: 'SEC("xdp") int xdp_to_xsk(struct xdp_md *ctx)' , near: 0, end: 'return bpf_redirect_map(&xsks, ctx->rx_queue_index, XDP_PASS);' })
.p('只把 ARP 交給 socket，其他放行。<b>AF_XDP 不接管整張網卡</b>：同一個佇列上沒被 redirect 的封包照常走 stack。要讓特定流量固定落在某個佇列，得另外用網卡的 flow steering 設定（<code>ethtool -N</code>）。')
.p('同一個佇列也可以給多個 socket：第二個之後用 <code>XDP_SHARED_UMEM</code> bind，指定第一個 socket 的 fd。同裝置同佇列時它們共用同一個 pool 和同一組 fill、completion ring，各自有 RX 和 TX ring；不能再指定 copy、zero-copy 等旗標。這時 XSKMAP 的 key 就不能只用佇列號，由程式決定分給誰。換佇列或裝置也能共用 UMEM，但要有自己的 fill 和 completion ring。')
.p('<b>共用之後，fill 和 completion ring 在 user 這邊仍然只能有一個人操作。</b>兩個行程或 thread 都要碰同一個 ring 時，要自己加鎖。kernel 這邊往共用的 completion ring 預留位置時也會拿鎖。', { cite: [['Documentation/networking/af_xdp.rst', 'TX. All rings are single-producer/single-consumer, so the user-space'], [XSK, 'spin_lock(&pool->cq->cq_cached_prod_lock);', 794]] })
.code({ title: 'xsk_bind（節錄：同佇列共用）', file: XSK, fn: 'static int xsk_bind(struct socket *sock, struct sockaddr_unsized *addr, int addr_len)', from: '/* Share the buffer pool with the other socket. */', to: 'xs->pool = umem_xs->pool;', focus: { g: 'xp_get_pool(umem_xs->pool);' } })
.conclude('一個（裝置、佇列）對一組 fill/completion ring。多佇列就各開 socket。', { proof: '<code>verify/ch20-xsk-b3</code>：<code>xp_assign_dev queue=0 flags=0xa</code>（<code>XDP_COPY | XDP_USE_NEED_WAKEUP</code>）。', cite: [C.XSK, 'One fill and completion ring required for each queue id.'] })

.section('把收到的封包複製進 UMEM', {
  goal: '封包出現在 RX ring，原本的收包 buffer 立刻還給 driver。',
  problem: 'copy 模式下網卡照常寫進 driver 的 page pool。資料要搬進使用者空間給的 chunk。chunk 從哪裡來？RX ring 什麼時候公布？' })
.p('xskmap 的 redirect 不走 bulk queue，<code>__xsk_map_redirect()</code> 當場處理每個封包：')
.code({ file: XSK, fn: 'int __xsk_map_redirect(struct xdp_sock *xs, struct xdp_buff *xdp)', focus: { rcv: 'err = xsk_rcv(xs, xdp);', list: 'list_add(&xs->flush_node, flush_list);' } })
.code({ title: '__xsk_rcv（節錄）', file: XSK, fn: 'static int __xsk_rcv(struct xdp_sock *xs, struct xdp_buff *xdp, u32 len)', from: 'if (len <= frame_size && !xdp_buff_has_frags(xdp)) {', to: 'return 0;', toNear: 342,
  focus: { alloc: 'xsk_xdp = xsk_buff_alloc(xs->pool);', drop: 'xs->rx_dropped++;', cp: { has: 'memcpy(xsk_xdp->data - meta_len, copy_from, rem);' }, post: 'err = __xsk_rcv_zc(xs, xskb, len, 0);' } })
.p('<code>xsk_buff_alloc()</code> 從 fill ring 取一個位址。fill ring 空了就丟封包，<code>rx_dropped</code> 加一。錯誤碼 <code>-ENOMEM</code> 一路傳回去：redirect 觸發 tracepoint <code>xdp_redirect_err</code>（第 3 回），<code>virtio_net</code> 再把這個封包當成 <code>XDP_DROP</code>，<code>xdp_drops</code> 加一。這裡的 <code>__xsk_rcv_zc()</code> 只負責寫 RX descriptor（預留格子，還沒公布）。', { cite: [['net/core/filter.c', '_trace_xdp_redirect_map_err(dev, xdp_prog, fwd, map_type, map_id, ri->tgt_index, err);', 4707], [VIO, 'err = xdp_do_redirect(dev, xdp, xdp_prog);']] })
.p('公布發生在 flush。NAPI 這一批全部處理完，才推進 RX 的 producer，並補齊 fill ring 的 consumer，再喚醒等在 <code>poll()</code> 的行程：')
.code({ file: XSK, fn: 'static void xsk_flush(struct xdp_sock *xs)', focus: { rx: 'xskq_prod_submit(xs->rx);', fq: '__xskq_cons_release(xs->pool->fq);', wake: 'sock_def_readable(&xs->sk);' } })
.fig({ type: 'table', id: 'st', title: '一個封包前後的索引（實測）', cols: ['欄位', 'flush 前', 'flush 後'], rows: [
  { cells: ['RX <code>cached_prod</code>（私有）', '1', '1'] }, { cells: ['RX <code>ring-&gt;producer</code>（user 看得到）', '0', '1'], cls: 'hot' },
  { cells: ['FQ <code>cached_cons</code>（私有）', '1', '1'] }, { cells: ['FQ <code>ring-&gt;consumer</code>', '0', '1'], cls: 'hot' } ] })
.p('想看索引怎麼一步步變，開<a href="../../codeviz/20-xdp/rx.html">收包的逐步頁</a>。')
.p('複製從 <code>data_meta</code> 開始，所以程式寫的 metadata 也跟過去，放在 <code>desc.addr</code> <b>之前</b>。<code>struct xdp_desc</code> 有 <code>addr</code>、<code>len</code>、<code>options</code> 三個欄位（<code>options</code> 放旗標），沒有 metadata 長度，雙方要自己約定。')
.conclude('copy 模式是「一次複製、批次公布」。fill ring 供不上時就丟包，不會通知 user。查法有三個：socket 的 <code>XDP_STATISTICS</code>、tracepoint <code>xdp_redirect_err</code>，以及 <code>virtio_net</code> 的 <code>rx_xdp_drops</code>（<code>ethtool -S</code>，也算進其他原因的丟棄）。', { proof: '<code>verify/ch20-xsk-b3</code>：呼叫鏈 <code>__xsk_rcv ← xsk_rcv ← __xsk_map_redirect</code>；<code>__xsk_map_flush ← xdp_do_flush ← virtnet_poll</code> 前後的值如上表。實測 lab 收到的 <code>desc.addr=0x100</code>（chunk 0 偏移 256）。不補 fill ring、送 40 收 16 時，三個查法都是 24：<code>fill_ring_empty=24</code>、<code>xdp_redirect_err</code> 24 筆 <code>err=-12</code>、<code>rx_xdp_drops</code> 從 0 到 24（<code>run.sh drops</code>）。', cite: ['Documentation/networking/xdp-rx-metadata.rst', 'descriptor does _not_ explicitly carry the size of the metadata'] })

.section('從 UMEM 送出並把 chunk 還給使用者', {
  goal: 'user 寫好 TX descriptor 後叫醒 kernel，送完的位址出現在 completion ring。',
  problem: 'TX ring 的生產者是使用者空間，kernel 不會自己知道有新東西。送出是非同步的，完成前 chunk 不能還。completion ring 萬一滿了呢？' })
.p('user 用 <code>sendto(fd, NULL, 0, MSG_DONTWAIT, …)</code> 踢一下。copy 模式在這次系統呼叫裡把 descriptor 變成 <code>sk_buff</code> 送出：')
.code({ title: '__xsk_generic_xmit（節錄）', file: XSK, fn: 'static int __xsk_generic_xmit(struct sock *sk)', from: 'while (xskq_cons_peek_desc(xs->tx, &desc, xs->pool)) {', to: 'skb = xsk_build_skb(xs, &desc);',
  skip: [['if (max_batch-- == 0) {', 'goto out;'], ['if (unlikely(xs->drain_cont)) {', 'continue;']],
  focus: { peek: 'while (xskq_cons_peek_desc(xs->tx, &desc, xs->pool)) {', res: 'err = xsk_cq_reserve_locked(xs->pool);', build: 'skb = xsk_build_skb(xs, &desc);' } })
.p('<b>先在 completion ring 預留位置，才建 skb。</b>預留不到就回 <code>-EAGAIN</code>。所以 kernel 不需要任何暫存佇列，user 不收 CQ 就自然送不出去。')
.p('一次 <code>sendto()</code> 也不保證送完整個 TX ring。每次最多處理 <code>max_tx_budget</code> 個（預設 32，可用 <code>XDP_MAX_TX_SKB_BUDGET</code> 改），超過就回 <code>-EAGAIN</code>，要再呼叫一次。')
.p('skb 的 destructor 是 <code>xsk_destruct_skb()</code>。裝置送完釋放 skb 時，位址才寫進 completion ring。')
.p('下面送三個封包，但 CQ 只有兩個名額。注意名額什麼時候被佔走、什麼時候空出來：')
.fig({ type: 'anim', id: 'cq', title: '先要到歸還的名額，才開始送',
  alt: 'CQ 有 2 個名額。甲、乙各拿一個名額後交給網卡，丙拿不到就留在 TX ring。甲送完寫進 CQ，user 領走後才空出一個名額',
  width: 390, height: 258, legend: 'CQ 縮成 2 格；名額只是數量，不指定是哪一格；黃色的丙沒拿到名額。程式碼節錄自 2 個函式，省略其他檢查和錯誤處理。最後一步是 user 做的，所以沒有重點行。',
  code: { cite: 'net/xdp/xsk.c', lines: [ '// __xsk_generic_xmit()', 'while (xskq_cons_peek_desc(…)) {', '    err = xsk_cq_reserve_locked(…);', '    if (err) {', '        err = -EAGAIN;', '        goto out;', '    }', '    xskq_cons_release(xs->tx);', '    err = __dev_direct_xmit(…);', '}', '// xsk_destruct_skb()，釋放 skb 時', 'xsk_cq_submit_addr_locked(…);' ], src: [ [], 'while (xskq_cons_peek_desc(xs->tx, &desc, xs->pool)) {', 'err = xsk_cq_reserve_locked(xs->pool);', null, null, null, null, null, 'err = __dev_direct_xmit(skb, xs->queue_id);', null, [], 'xsk_cq_submit_addr_locked(xdp_sk(skb->sk)->pool, skb);' ] },
  items: {
    t1: { shape: 'text', x: 60, y: 16, label: 'TX ring', size: 13 }, s1: { shape: 'box', x: 60, y: 50, w: 84, h: 40 }, s2: { shape: 'box', x: 60, y: 94, w: 84, h: 40 }, s3: { shape: 'box', x: 60, y: 138, w: 84, h: 40 },
    t2: { shape: 'text', x: 326, y: 16, label: 'CQ', size: 13 }, q1: { shape: 'box', x: 326, y: 50, w: 84, h: 40 }, q2: { shape: 'box', x: 326, y: 94, w: 84, h: 40 }, left: { shape: 'box', x: 326, y: 144, w: 108, h: 40, label: '名額剩 2', tone: 'warn' },
    nt: { shape: 'text', x: 192, y: 178, label: '網卡送出中', size: 13 }, no: { shape: 'box', x: 192, y: 216, w: 190, h: 48 }, a: { shape: 'box', x: 60, y: 50, w: 68, h: 30, label: '甲', tone: 'accent' }, b: { shape: 'box', x: 60, y: 94, w: 68, h: 30, label: '乙', tone: 'accent' },
    c: { shape: 'box', x: 60, y: 138, w: 68, h: 30, label: '丙', tone: 'accent' } },
  edges: {},
  steps: [
    { say: 'user 在 TX ring 放了甲、乙、丙，呼叫 sendto()。kernel 從甲開始看。CQ 是空的，名額有 2 個。', line: 1, hot: [ 'a' ] },
    { say: '輪到甲。先向 CQ 要一個名額，還沒建 skb。', line: 2, set: { left: { label: '名額剩 1' } }, hot: [ 'left' ] },
    { say: '有名額了，才把甲包成 skb，從 TX ring 取走，交給網卡。', line: 8, set: { a: { x: 148, y: 216 } }, hot: [ 'a' ] },
    { say: '輪到乙，一樣先要名額。', line: 2, set: { left: { label: '名額剩 0' } }, hot: [ 'left' ] },
    { say: '乙也交給網卡。', line: 8, set: { b: { x: 236, y: 216 } }, hot: [ 'b' ] },
    { say: '丙要不到名額，kernel 回 -EAGAIN，丙留在 TX ring。CQ 看起來是空的，但兩個名額都被送出中的甲和乙佔著。', line: 4, set: { c: { tone: 'warn' } }, hot: [ 'c' ] },
    { say: '甲送完，skb 被釋放，位址這時才寫進 CQ。名額早就要到了，一定放得下。名額還是 0。', line: 11, set: { a: { x: 326, y: 50, tone: 'ok' } }, hot: [ 'a' ] },
    { say: 'user 從 CQ 領走甲，名額才空出一個。再呼叫一次 sendto()，丙就要得到名額。', set: { left: { label: '名額剩 1' } }, hide: [ 'a' ], hot: [ 'left' ] } ] })
.p('名額在開始送之前就佔走，所以送完時一定有地方寫歸還通知。名額用完後，user 不領走 CQ 裡的位址，kernel 就不會再送。')
.aside('<p>copy 模式的 TX 不一定複製資料。<code>virtio_net</code> 設了 <code>IFF_TX_SKB_NO_LINEAR</code>，<code>xsk_build_skb()</code> 改走 <code>xsk_build_skb_zerocopy()</code>：skb 的 frags 直接指向 UMEM 的頁，只加引用計數。沒設這個旗標的裝置才用 <code>skb_store_bits()</code> 複製。名稱裡的 copy/zero-copy 模式主要指 RX 與 driver 介面。</p>', { kind: 'deep' })
.p('另一個旗標是 <code>XDP_USE_NEED_WAKEUP</code>。kernel 在 ring 的 <code>flags</code> 寫 <code>XDP_RING_NEED_WAKEUP</code>，user 只在看到它時才做系統呼叫：')
.code({ title: '__xsk_sendmsg（節錄）', file: XSK, fn: 'static int __xsk_sendmsg(struct socket *sock, struct msghdr *m, size_t total_len)', from: 'pool = xs->pool;', to: 'return xsk_generic_xmit(sk);',
  focus: { c: 'if (READ_ONCE(pool->cached_tx_need_wakeup)) {', zc: 'return xsk_wakeup(xs, XDP_WAKEUP_TX);', cp: 'return xsk_generic_xmit(sk);' } })
.conclude('<b>手法：先預留完成通知的位置再開始工作</b>，背壓自動傳回生產者。', { proof: '<code>verify/ch20-xsk-b3</code>：TX 呼叫鏈 <code>__xsk_generic_xmit ← … ← xsk_sendmsg</code>。lab 中 CQ 的 producer 每送一個加一。', cite: [XSK, 'This is the backpressure mechanism for the Tx path.', 1302] })

.verify('<p><code>apps/ch20-lab/run.sh copy</code>：用 AF_XDP 送 40 個 ARP request 給 QEMU 的 <code>10.0.2.2</code>，再用同一個 socket 收 reply。</p><pre>ch20 bind(copy) 成功: zerocopy=0\nch20 bind 後   FQ p=16 c=0  RX p=0 c=0  TX p=0 c=0  CQ p=0 c=0  fq.flags=0\nch20 reply #1    RX desc addr=0x100 (chunk 0 + 256) len=64 arp_op=2\nch20 收一個後 FQ p=17 c=1  RX p=1 c=1  TX p=1 c=1  CQ p=1 c=1  fq.flags=0\nch20 reply #18    RX desc addr=0x1100 (chunk 1 + 256) len=64 arp_op=2\nch20 結束     FQ p=56 c=40  RX p=40 c=40  TX p=40 c=40  CQ p=40 c=40  fq.flags=0\nch20 送 40 收 40  rx_dropped=0 rx_ring_full=0 fill_ring_empty=0</pre><p>四個 ring 都走完一輪以上。整個程式沒有用任何 AF_XDP 函式庫，只有 <code>socket</code>、<code>setsockopt</code>、<code>mmap</code>、<code>bind</code>、<code>sendto</code>、<code>poll</code>。要看逐步的圖，開本章的 codeviz 頁。</p>')
.next('收包時還多了一次 <code>memcpy</code>。下回讓網卡直接寫進 UMEM。')
.emit();
