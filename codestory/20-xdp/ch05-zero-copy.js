'use strict';
const C = require('./_common');
const { r, XDPC, XSK, POOL, VIO, XDP_H } = C;
const DRV = 'include/net/xdp_sock_drv.h';

C.chapter(5)
.recall('<p>copy 模式：網卡寫進 driver 的 buffer，XDP redirect 到 xskmap，核心複製進 fill ring 給的 chunk。</p>')

.section('讓 driver 直接向 fill ring 要收包 buffer', {
  goal: '網卡 DMA 的目的地本身就是 UMEM 的 chunk，redirect 時只寫一筆 RX descriptor。',
  problem: '複製的原因是網卡事先被交付的是 driver 自己的頁。要省掉它，driver 補 RX ring 時就得拿 user 的 chunk。chunk 是 user space 的位址，driver 要的是 <code>xdp_buff</code> 和 DMA 位址。' })
.p('<code>struct xsk_buff_pool</code> 是轉接層。bind 時為每個 chunk 預建一個 <code>xdp_buff_xsk</code>（裡面包一個 <code>xdp_buff</code>），並對整個 UMEM 做一次 DMA map。driver 用這個介面：')
.code({ file: POOL, fn: 'struct xdp_buff *xp_alloc(struct xsk_buff_pool *pool)', from: 'if (!pool->free_list_cnt) {', to: 'return &xskb->xdp;',
  focus: { fq: 'xskb = __xp_alloc(pool);', data: 'xskb->xdp.data = xskb->xdp.data_hard_start + XDP_PACKET_HEADROOM;', sync: 'xp_dma_sync_for_device(pool, xskb->dma, pool->frame_len);' } })
.code({ file: POOL, fn: 'static struct xdp_buff_xsk *__xp_alloc(struct xsk_buff_pool *pool)', from: 'for (;;) {', to: 'xskq_cons_release(pool->fq);', toNear: 619,
  focus: { peek: 'if (!xskq_cons_peek_addr_unchecked(pool->fq, &addr)) {', chk: 'xp_check_aligned(pool, &addr);', bad: 'pool->fq->invalid_descs++;' } })
.p('收到封包後，<code>xsk_rcv()</code> 看記憶體種類分路。是 pool 的 buffer 就不複製：')
.code({ file: XSK, fn: 'static int xsk_rcv(struct xdp_sock *xs, struct xdp_buff *xdp)', focus: { zc: 'if (xdp->rxq->mem.type == MEM_TYPE_XSK_BUFF_POOL) {', call: 'return xsk_rcv_zc(xs, xdp, len);', cp: 'err = __xsk_rcv(xs, xdp, len);' } })
.fig({ type: 'flow', id: 'two', title: '兩種模式的 buffer 路線', nodes: [
    { id: 'n1', label: '網卡', kind: 'hw', col: 1, row: 1 }, { id: 'pp', label: 'page pool 的頁', sub: 'copy 模式', kind: 'mem', col: 1, row: 2 },
    { id: 'um', label: 'UMEM chunk', sub: 'copy 模式靠 memcpy', kind: 'mem', col: 2, row: 2 }, { id: 'rx', label: 'RX ring', sub: '只放偏移和長度', kind: 'mem', col: 3, row: 2 } ],
  edges: [ { from: 'n1', to: 'pp', kind: 'data', label: 'DMA' }, { from: 'pp', to: 'um', kind: 'data' }, { from: 'n1', to: 'um', kind: 'redirect', label: 'zero-copy DMA', route: 'hv' }, { from: 'um', to: 'rx', kind: 'data' } ] })
.aside('<p>UMEM 是 user 可寫的。zero-copy 的 <code>xdp_buff</code> 不能把 <code>skb_shared_info</code> 放在 buffer 尾端（user 能改它）。7.4 用 <code>XDP_FLAGS_SINFO_EXT</code> 讓它改放在 pool 裡。</p>', { kind: 'deep' })
.conclude('zero-copy 把 fill ring 變成網卡的 buffer 來源。<b>user 不補 fill ring，網卡就沒有地方收。</b>', { proof: '未確認：zero-copy 收包沒有在本章環境跑起來（原因見第 3 節）。要確認可在 bind 成功的機器上對 <code>xsk_rcv_zc</code> 下中斷點。', cite: [C.XDP_H, 'XDP_FLAGS_SINFO_EXT', 93] })

.section('看一個 driver 怎麼接上 pool', {
  goal: '知道 driver 要實作哪三件事：啟停 pool、用 chunk 補 ring、提供喚醒。',
  problem: '同一個佇列原本掛著 page pool 的 buffer。換成 UMEM 時，ring 裡的舊 buffer 不能留著，硬體也不能正在寫。virtio 又要求 DMA 位址由 driver 事先算好。' })
.p('<code>virtio_net</code> 的啟用函式先檢查條件。DMA 裝置拿不到就不支援：')
.code({ title: 'virtnet_xsk_pool_enable（節錄）', file: VIO, fn: 'static int virtnet_xsk_pool_enable(struct net_device *dev,', from: 'if (vi->hdr_len > xsk_pool_get_headroom(pool))', to: 'return -EINVAL;', toNear: 5990,
  skip: [['/* xsk assumes that tx and rx must have the same dma device.', 'return -EINVAL;', 5978, 5986]],
  focus: { hdr: 'if (vi->hdr_len > xsk_pool_get_headroom(pool))', pp: 'if (!vi->rq[qid].page_pool)', dma: 'dma_dev = virtqueue_dma_dev(rq->vq);', no: 'if (!dma_dev)' } })
.p('接著重置 virtqueue、換掉 buffer 來源。<code>virtqueue_reset()</code> 把 ring 裡的舊 buffer 全部退回來：')
.code({ file: VIO, fn: 'static int virtnet_rq_bind_xsk_pool(struct virtnet_info *vi, struct receive_queue *rq,', from: 'virtnet_rx_pause(vi, rq);', to: 'virtnet_rx_resume(vi, rq, true);',
  focus: { p: 'virtnet_rx_pause(vi, rq);', reset: 'err = virtqueue_reset(rq->vq, virtnet_rq_unmap_free_buf, NULL);', sw: 'rq->xsk_pool = pool;' } })
.p('之後補 ring 時改從 pool 批次要 buffer：')
.code({ title: 'virtnet_add_recvbuf_xsk（節錄）', file: VIO, fn: 'static int virtnet_add_recvbuf_xsk(struct virtnet_info *vi, struct receive_queue *rq,', from: 'num = xsk_buff_alloc_batch(pool, xsk_buffs, rq->vq->num_free);', to: 'xsk_clear_rx_need_wakeup(pool);',
  focus: { a: 'num = xsk_buff_alloc_batch(pool, xsk_buffs, rq->vq->num_free);', w: 'xsk_set_rx_need_wakeup(pool);', zero: 'return 0;' } })
.p('拿不到任何 chunk 時，設 need_wakeup 並回傳 0，讓 NAPI 停下來，不要空轉。user 補完 fill ring 後用 <code>poll()</code> 或 <code>recvfrom()</code> 叫醒，落到 <code>virtnet_xsk_wakeup()</code>：')
.code({ file: VIO, fn: 'static void xsk_wakeup(struct napi_struct *napi, struct virtqueue *vq)', focus: { m: 'if (napi_if_scheduled_mark_missed(napi))', s: 'virtqueue_napi_schedule(napi, vq);' } })
.conclude('<b>改 buffer 來源前先停佇列、重置硬體 ring、收回所有舊 buffer。</b>', { proof: '讀碼依據如上；本章環境停在更早的 DMA map。', cite: [VIO, 'rq->xsk_pool = pool;'] })

.section('搞清楚實際拿到哪一種模式', {
  goal: 'bind 之後知道自己是 copy 還是 zero-copy，以及失敗時的原因。',
  problem: 'driver 宣告了 <code>NETDEV_XDP_ACT_XSK_ZEROCOPY</code>，不代表這台機器的這個佇列做得到。user space 要怎麼知道？' })
.p('<code>xp_assign_dev()</code> 是決定點。注意結尾的退路：')
.code({ title: 'xp_assign_dev（節錄）', file: POOL, fn: 'int xp_assign_dev(struct xsk_buff_pool *pool,', from: 'if (force_copy)', to: 'err = 0; /* fallback to copy mode */',
  skip: [['if (mbuf) {', 'err = -EBUSY;'], ['pool->umem->zc = true;', 'xp_disable_drv_zc(pool);']],
  focus: { fc: 'if (force_copy)', feat: 'if ((netdev->xdp_features & NETDEV_XDP_ACT_XSK) != NETDEV_XDP_ACT_XSK) {', call: 'err = netdev->netdev_ops->ndo_bpf(netdev, &bpf);', fb: 'if (!force_zc)' } })
.p('不帶旗標時，driver 回任何錯誤都被吞掉，退回 copy。只有 <code>XDP_ZEROCOPY</code> 會把錯誤交給你。查實際模式用 <code>getsockopt(SOL_XDP, XDP_OPTIONS)</code>。')
.p('本章環境量了三種組合。virtio 裝置預設不走 DMA API；加上 <code>iommu_platform=on</code> 後走 DMA API：')
.fig({ type: 'table', id: 'res', title: 'bind 的實測結果（QEMU 10.2，arm64，B3）', cols: ['網卡設定', 'bind 旗標', '結果'], rows: [
  { cells: ['預設', '無', '成功，<code>zerocopy=0</code>'] },
  { cells: ['預設', '<code>XDP_ZEROCOPY</code>', '<code>errno=22</code>（<code>dma_dev</code> 是 NULL）'], cls: 'bad' },
  { cells: ['<code>iommu_platform=on</code>', '無', '成功，<code>zerocopy=0</code>，dmesg 有 WARNING'], cls: 'hot' },
  { cells: ['<code>iommu_platform=on</code>', '<code>XDP_ZEROCOPY</code>', '<code>errno=12</code>，dmesg 有 WARNING'], cls: 'bad' } ] })
.p('第二列符合預期。第三、四列不是。dmesg 寫 <code>rejecting DMA map of vmalloc memory</code>。driver 要先把一個全域的空 virtio header 做 DMA map：')
.code({ title: 'virtnet_xsk_pool_enable（節錄）', file: VIO, fn: 'static int virtnet_xsk_pool_enable(struct net_device *dev,', from: 'hdr_dma = virtqueue_map_single_attrs(sq->vq, &xsk_hdr, vi->hdr_len,', to: 'err = -ENOMEM;', toNear: 6000, focus: { map: 'hdr_dma = virtqueue_map_single_attrs(sq->vq, &xsk_hdr, vi->hdr_len,' } })
.code({ file: 'drivers/virtio/virtio_ring.c', fn: 'dma_addr_t virtqueue_map_single_attrs(const struct virtqueue *_vq, void *ptr,', from: 'if (!vq->use_map_api) {', to: 'return DMA_MAPPING_ERROR;',
  focus: { v: 'is_vmalloc_addr(ptr),', err: 'return DMA_MAPPING_ERROR;' } })
.p('<code>xsk_hdr</code> 是 <code>static</code> 變數，住在核心映像裡。<b>arm64 的核心映像位址落在 vmalloc 區間</b>（<code>KIMAGE_VADDR</code> 等於 <code>MODULES_END</code>，也就是 <code>VMALLOC_START</code>）。所以<b>當 <code>virtio_net</code> 編進核心時</b>（本章 B3 是 <code>CONFIG_VIRTIO_NET=y</code>），這個檢查一定成立。')
.code({ file: 'arch/arm64/include/asm/memory.h', fn: '#define KIMAGE_VADDR', end: '#define KIMAGE_VADDR' })
.aside('<p>由此推論：arm64 上 <code>virtio_net</code> 編進核心、網卡又走 DMA API 時，AF_XDP zero-copy 啟用不了。本章只驗證了 QEMU 的 <code>virtio-net-pci</code>。</p><p><code>CONFIG_VIRTIO_NET=m</code> 不會更好。這時 <code>xsk_hdr</code> 在 module 區（<code>MODULES_VADDR</code> 到 <code>MODULES_END</code>），位址低於 <code>VMALLOC_START</code>，<code>is_vmalloc_addr()</code> 回 false，檢查擋不到。但 module 位址也不在線性映射裡，接下來的 <code>virt_to_page()</code> 會算出錯的頁。推論：bind 可能成功，裝置卻從錯的記憶體讀 header。=m 的實際 bind 沒有跑。</p><p>其他架構的位址配置不同，未確認。上游是否已修正，未確認：查 <code>drivers/net/virtio_net.c</code> 裡 <code>xsk_hdr</code> 之後的 commit。</p><p><b>教訓：不要對 <code>static</code> 變數做 DMA map。</b>要給裝置讀的資料用 <code>kmalloc()</code> 配置。</p>', { kind: 'warn' })
.conclude('<b>不要從 feature 旗標推論模式，要查 <code>XDP_OPTIONS</code></b>；開發時用 <code>XDP_ZEROCOPY</code> 讓失敗浮出來。', { proof: '<code>verify/ch20-zc-b3</code>：<code>flags=0xc</code>、<code>use_map_api=1 ptr 在 kernel image 裡=1</code>、回傳 <code>0xffffffffffffffff</code>。', cite: [VIO, 'static struct virtio_net_common_hdr xsk_hdr;'] })

.section('知道 zero-copy 模式下其他動作的代價', {
  goal: '同一個佇列上沒被 redirect 到 socket 的封包，走的是比一般模式更貴的路。',
  problem: 'ring 裡全是 UMEM 的 chunk。程式對某個封包回 <code>XDP_PASS</code> 或 <code>XDP_TX</code>，但這塊記憶體 user space 看得到也改得到，不能交給 stack 或長時間佔住。' })
.p('答案是複製。<code>XDP_PASS</code> 時配一個新的 skb 抄過去：')
.code({ file: VIO, fn: 'static struct sk_buff *xsk_construct_skb(struct receive_queue *rq,', from: 'size = xdp->data_end - xdp->data_hard_start;', to: 'xsk_buff_free(xdp);', toNear: 1130,
  focus: { alloc: 'skb = napi_alloc_skb(&rq->napi, size);', cp: 'memcpy(__skb_put(skb, size), xdp->data_meta, size);', free: 'xsk_buff_free(xdp);' } })
.p('<code>XDP_TX</code> 和 redirect 到裝置時，<code>xdp_convert_buff_to_frame()</code> 走 zc 分支：配一整頁，複製，chunk 立刻還給 pool：')
.code({ file: XDPC, fn: 'struct xdp_frame *xdp_convert_zc_to_xdp_frame(struct xdp_buff *xdp)', from: 'page = dev_alloc_page();', to: 'xsk_buff_free(xdp);', focus: { pg: 'page = dev_alloc_page();', cp: 'memcpy(addr, data_to_copy, totsize);', free: 'xsk_buff_free(xdp);' } })
.fig({ type: 'table', id: 'cost', title: '每個動作多做什麼', cols: ['動作', '一般佇列', 'zero-copy 佇列'], rows: [
  { cells: ['redirect 到本 socket', '1 次複製', '0 次複製'], cls: 'ok' }, { cells: ['<code>XDP_DROP</code>', '還給 page pool', '還給 pool 的 free list'] },
  { cells: ['<code>XDP_PASS</code>', '就地建 skb', '配 skb，複製'], cls: 'bad' }, { cells: ['<code>XDP_TX</code>', '不複製', '配一頁，複製'], cls: 'bad' } ] })
.p('寫 driver 時最容易錯的是「誰歸還這塊 buffer」。下表是讀碼結果，以 <code>virtio_net</code> 為例：')
.fig({ type: 'table', id: 'own', title: '誰在什麼時候歸還收包 buffer', cols: ['動作', 'page pool 佇列', 'XSK zero-copy 佇列'], rows: [
  { cells: ['<code>XDP_PASS</code>', 'skb 接手；skb 釋放時頁回到 pool', 'driver 複製進新 skb 後立刻 <code>xsk_buff_free()</code>'] },
  { cells: ['<code>XDP_DROP</code>', 'driver 立刻 <code>page_pool_put_page()</code>', 'driver 立刻 <code>xsk_buff_free()</code>'] },
  { cells: ['<code>XDP_TX</code>', '送完，回收 SQ 時 <code>xdp_return_frame()</code>', '轉 frame 時複製到新頁，chunk 立刻歸還 pool；新頁送完才釋放'] },
  { cells: ['<code>XDP_REDIRECT</code> 到裝置或 CPU', '由目標決定：目標送完，或目標 CPU 的 skb 釋放時', '同上，先複製，chunk 立刻歸還 pool'] },
  { cells: ['<code>XDP_REDIRECT</code> 到 socket', 'copy 模式：<code>memcpy</code> 完立刻歸還', 'chunk 交給 user（RX ring）；user 放回 fill ring 才能再用'], cls: 'hot' } ] })
.p('redirect 失敗時 driver 當作 <code>XDP_DROP</code> 處理。')
.conclude('zero-copy 佇列適合「大部分都交給 socket」的流量。混著大量 <code>XDP_PASS</code> 會更慢。', { proof: '讀碼結論；本章沒有量效能（QEMU TCG 的時間不代表實機）。', cite: [XDPC, '/* Clone into a MEM_TYPE_PAGE_ORDER0 xdp_frame. */'] })


.section('只在對方睡著時才叫醒', {
  goal: 'user 和 driver 都忙的時候不做任何系統呼叫，任一方停下來時另一方知道要叫它。',
  problem: 'fill ring 空了，driver 停止輪詢。user 之後補了 chunk，driver 不會知道。每次補完都呼叫一次系統呼叫又把省下的成本花回去。' })
.p('driver 把「我需要叫醒」寫在共享的 ring 旗標裡，核心另存一份私有的快取避免重複寫：')
.code({ file: XSK, fn: 'void xsk_set_rx_need_wakeup(struct xsk_buff_pool *pool)', focus: { c: 'if (READ_ONCE(pool->cached_rx_need_wakeup))', f: 'pool->fq->ring->flags |= XDP_RING_NEED_WAKEUP;' } })
.p('收的方向旗標放在 fill ring，因為 user 補的是 fill ring。送的方向放在每個 socket 的 TX ring，因為 user 放的是 TX ring。')
.p('user 端的基本寫法是：補完 ring，看旗標，有設就呼叫。收用 <code>poll()</code> 或 <code>recvfrom()</code>，送用 <code>sendto()</code>。')
.p('只看一次旗標夠不夠，要看 driver 的順序。安全的順序是<b>先設旗標，再看一次 ring</b>。下一回的 mlx5 在 RX queue 空的時候就是這樣：先設旗標，再去 fill ring 拿 buffer。')
.p('<code>virtio_net</code> 不是。它先拿，拿不到才設旗標，之後沒有重查：')
.code({ title: 'virtnet_add_recvbuf_xsk（節錄）', file: VIO, fn: 'static int virtnet_add_recvbuf_xsk(struct virtnet_info *vi, struct receive_queue *rq,', from: 'num = xsk_buff_alloc_batch(pool, xsk_buffs, rq->vq->num_free);', to: 'return 0;',
  focus: { a: 'num = xsk_buff_alloc_batch(pool, xsk_buffs, rq->vq->num_free);', w: 'xsk_set_rx_need_wakeup(pool);' } })
.p('user 若在這兩步之間補了 chunk，看到的旗標還沒設，就不會叫。所以 user 端不能只看一次。要在睡前再查一次旗標，或直接用帶 timeout 的 <code>poll()</code> 迴圈：<code>xsk_poll()</code> 看到旗標會代為喚醒。')
.aside('<p>不帶 <code>XDP_USE_NEED_WAKEUP</code> 時，driver 靠 busy poll 撐著，fill ring 空了也持續排程。單核心上 app 和 NAPI 會互搶 CPU。</p>', { kind: 'note' })
.conclude('<b>手法：消費者宣告自己要睡，生產者看到宣告才付喚醒成本</b>。', { proof: '<code>apps/ch20-lab</code> copy 模式的輸出中 <code>fq.flags=0</code>：copy 模式下收包不靠這個旗標。TX 的旗標一直設著，所以每次送都要 <code>sendto</code>。', cite: [POOL, 'pool->cached_tx_need_wakeup = XDP_WAKEUP_TX;'] })

.verify('<p><code>verify/run.sh ch20-zc-b3</code>（網卡加 <code>disable-legacy=on,iommu_platform=on</code>）：</p><pre>ch20 flags=0xc (XDP_ZEROCOPY=0x4) xdp_features=0x6f\nch20 map_single use_map_api=1 ptr 在 kernel image 裡=1\nch20 回傳 dma_addr=0xffffffffffffffff (DMA_MAPPING_ERROR=~0)</pre><p>自己跑：<code>apps/ch20-lab/run.sh zc</code> 得到 <code>errno=22</code>；<code>apps/ch20-lab/run.sh zc iommu</code> 得到 WARNING 和 <code>errno=12</code>；<code>apps/ch20-lab/run.sh auto iommu</code> 成功但 <code>zerocopy=0</code>。<code>xdp_features=0x6f</code> 裡有 <code>XSK_ZEROCOPY</code> 位元（<code>0x8</code>），三次都失敗。</p>')
.next('virtio 和 veth 是軟體裝置。下回看一個實體網卡 driver 把這些概念放在哪裡。')
.emit();
