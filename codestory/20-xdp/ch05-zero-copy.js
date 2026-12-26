'use strict';
const C = require('./_common');
const { r, XDPC, XSK, POOL, VIO, XDP_H } = C;
const DRV = 'include/net/xdp_sock_drv.h';

C.chapter(5)
.recall('<p>copy 模式：網卡寫進 driver 的 buffer，XDP redirect 到 xskmap，kernel 複製進 fill ring 給的 chunk。</p>')

.section('讓 driver 直接向 fill ring 要收包 buffer', {
  goal: '網卡 DMA 的目的地本身就是 UMEM 的 chunk，redirect 時只寫一筆 RX descriptor。',
  problem: '複製的原因是網卡事先被交付的是 driver 自己的頁。要省掉它，driver 補 RX ring 時就得拿 user 的 chunk。chunk 是使用者空間的位址，driver 要的是 <code>xdp_buff</code> 和 DMA 位址。' })
.p('<code>struct xsk_buff_pool</code> 是轉接層。bind 時為每個 chunk 預建一個 <code>xdp_buff_xsk</code>（裡面包一個 <code>xdp_buff</code>），並對整個 UMEM 做一次 DMA map。driver 用這個介面：')
.code({ file: POOL, fn: 'struct xdp_buff *xp_alloc(struct xsk_buff_pool *pool)', from: 'if (!pool->free_list_cnt) {', to: 'return &xskb->xdp;',
  focus: { fq: 'xskb = __xp_alloc(pool);', data: 'xskb->xdp.data = xskb->xdp.data_hard_start + XDP_PACKET_HEADROOM;', sync: 'xp_dma_sync_for_device(pool, xskb->dma, pool->frame_len);' } })
.code({ file: POOL, fn: 'static struct xdp_buff_xsk *__xp_alloc(struct xsk_buff_pool *pool)', from: 'for (;;) {', to: 'xskq_cons_release(pool->fq);', toNear: 619,
  focus: { peek: 'if (!xskq_cons_peek_addr_unchecked(pool->fq, &addr)) {', chk: 'xp_check_aligned(pool, &addr);', bad: 'pool->fq->invalid_descs++;' } })
.p('收到封包後，<code>xsk_rcv()</code> 看記憶體種類分路。是 pool 的 buffer 就不複製：')
.code({ file: XSK, fn: 'static int xsk_rcv(struct xdp_sock *xs, struct xdp_buff *xdp)', focus: { zc: 'if (xdp->rxq->mem.type == MEM_TYPE_XSK_BUFF_POOL) {', call: 'return xsk_rcv_zc(xs, xdp, len);', cp: 'err = __xsk_rcv(xs, xdp, len);' } })
.p('兩種模式差在哪裡？從網卡開始往下看，左邊比右邊多一次複製：')
.fig({ type: 'tree', id: 'two', title: '差別在網卡事先拿到的是哪一塊記憶體',
  alt: 'copy 模式：網卡寫進 page pool 的頁，再用 memcpy 複製到 UMEM chunk。zero-copy：網卡直接寫進 UMEM chunk。兩種都只在 RX ring 放偏移和長度',
  width: 390, height: 326, legend: 'zero-copy 那邊是讀碼結論，本章環境沒有跑起來。',
  items: {
    a: { shape: 'text', x: 96, y: 18, size: 14, label: 'copy', tone: 'accent' },
    d1: { shape: 'text', x: 110, y: 96, size: 13, anchor: 'start', label: 'DMA' }, d2: { shape: 'text', x: 110, y: 175, size: 13, anchor: 'start', label: 'memcpy' }, d3: { shape: 'text', x: 308, y: 138, size: 13, anchor: 'start', label: 'DMA' },
    n1: { shape: 'box', x: 96, y: 58, w: 156, h: 44, label: '網卡', sub: '先拿到 driver 的頁' },
    p: { shape: 'box', x: 96, y: 138, w: 156, h: 44, label: 'page pool 的頁', tone: 'warn' },
    u1: { shape: 'box', x: 96, y: 218, w: 156, h: 44, label: 'UMEM chunk', tone: 'ok' },
    r1: { shape: 'box', x: 96, y: 294, w: 156, h: 44, label: 'RX ring', sub: '只放偏移和長度' },
    b: { shape: 'text', x: 294, y: 18, size: 14, label: 'zero-copy', tone: 'accent' },
    n2: { shape: 'box', x: 294, y: 58, w: 156, h: 44, label: '網卡', sub: '先拿到 chunk' },
    u2: { shape: 'box', x: 294, y: 218, w: 156, h: 44, label: 'UMEM chunk', tone: 'ok' },
    r2: { shape: 'box', x: 294, y: 294, w: 156, h: 44, label: 'RX ring', sub: '只放偏移和長度' } },
  edges: { a1: { from: 'n1', to: 'p' }, a2: { from: 'p', to: 'u1' }, a3: { from: 'u1', to: 'r1' },
    b1: { from: 'n2', to: 'u2' }, b2: { from: 'u2', to: 'r2' } }, hot: ['a2', 'b1'] })
.p('網卡事先拿到的就是 chunk，所以資料一落地就在 user 看得到的地方，不必再複製。')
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
.p('下面把這幾行拆成八步。看舊頁什麼時候離開 ring，來源又在什麼時候才換。圖裡「網卡的 ring」是 virtqueue，不是 user 看到的 RX ring：')
.fig({ type: 'anim', id: 'swap', title: '先清空網卡的 ring，才換 buffer 的來源',
  alt: '停掉 NAPI，停用佇列，把舊頁全部退回 page pool，佇列重新啟用，改掉來源，再用 UMEM chunk 補滿 ring，最後重新啟動 NAPI',
  width: 390, height: 252, legend: '讀碼結論，本章環境在更早的 DMA map 就失敗。假設 ring 只有 3 格，user 已在 fill ring 放好 3 個 chunk。第 1 步還沒開始，沒有重點行；程式碼節錄自 2 個函式，省略失敗處理。',
  code: { cite: 'drivers/net/virtio_net.c', lines: ['// virtnet_rq_bind_xsk_pool()', 'virtnet_rx_pause(vi, rq);', '// 下一行：停用、退回舊頁、再啟用', 'err = virtqueue_reset(rq->vq, …);', 'rq->xsk_pool = pool;', 'virtnet_rx_resume(vi, rq, true);', '// virtnet_rx_resume()', 'if (netif_running(vi->dev)) {', '    if (refill)', '        try_fill_recv(vi, rq, …);', '    virtnet_napi_enable(rq);'],
    src: [[], null, [], 'err = virtqueue_reset(rq->vq, virtnet_rq_unmap_free_buf, NULL);', null, null, [], null, null, 'try_fill_recv(vi, rq, GFP_KERNEL);', null] },
  items: {
    ao: { shape: 'box', x: 96, y: 210, w: 184, h: 54 }, bo: { shape: 'box', x: 294, y: 210, w: 184, h: 54 }, ro: { shape: 'box', x: 195, y: 116, w: 246, h: 54 },
    napi: { shape: 'box', x: 66, y: 32, w: 116, h: 44, label: 'NAPI', sub: '在收包', tone: 'accent' },
    dev: { shape: 'box', x: 195, y: 32, w: 116, h: 44, label: '網卡', sub: '可以寫 ring', tone: 'accent' },
    src: { shape: 'box', x: 324, y: 32, w: 116, h: 44, label: 'buffer 來源', sub: 'page pool' },
    rt: { shape: 'text', x: 195, y: 76, size: 13, label: '網卡的 ring' },
    a: { shape: 'text', x: 96, y: 172, size: 13, label: 'page pool' }, b: { shape: 'text', x: 294, y: 172, size: 13, label: 'fill ring（空的 chunk）' },
    p1: { shape: 'box', x: 117, y: 116, w: 64, h: 34, label: '頁', tone: 'warn' }, p2: { shape: 'box', x: 195, y: 116, w: 64, h: 34, label: '頁', tone: 'warn' }, p3: { shape: 'box', x: 273, y: 116, w: 64, h: 34, label: '頁', tone: 'warn' },
    c1: { shape: 'box', x: 236, y: 210, w: 56, h: 34, label: 'chunk', tone: 'ok' }, c2: { shape: 'box', x: 294, y: 210, w: 56, h: 34, label: 'chunk', tone: 'ok' }, c3: { shape: 'box', x: 352, y: 210, w: 56, h: 34, label: 'chunk', tone: 'ok' } },
  edges: {},
  steps: [
    { say: 'bind 之前：ring 裡是 page pool 的頁，網卡隨時會寫進去。', hot: ['p1', 'p2', 'p3'] },
    { say: '先停 NAPI。driver 不再收包，也不再補 ring。', line: 1, set: { napi: { sub: '停了', tone: 'mute' } }, hot: ['napi'] },
    { say: '重置 virtqueue，第一件事是停用這個佇列。網卡不再寫。', line: 3, set: { dev: { sub: '佇列停用', tone: 'mute' } }, hot: ['dev'] },
    { say: '網卡停手了，才把舊頁一張張退回 page pool。', line: 3, set: { p1: { x: 38, y: 210, w: 54 }, p2: { x: 96, y: 210, w: 54 }, p3: { x: 154, y: 210, w: 54 } }, hot: ['p1', 'p2', 'p3'] },
    { say: '佇列重新啟用。ring 是空的，網卡還沒有地方寫。', line: 3, set: { dev: { sub: '沒有地方寫', tone: 'accent' } }, hot: ['dev'] },
    { say: '這時才換來源。ring 裡已經沒有舊頁，兩種 buffer 不會混在一起。', line: 4, set: { src: { sub: 'UMEM', tone: 'ok' } }, hot: ['src'] },
    { say: '照新的來源，從 fill ring 拿 chunk 補進 ring。換手的是位址，chunk 本身一直在 UMEM 裡。', line: 9, set: { dev: { sub: '可以寫 ring' }, c1: { x: 117, y: 116 }, c2: { x: 195, y: 116 }, c3: { x: 273, y: 116 } }, hot: ['c1', 'c2', 'c3'] },
    { say: '最後才啟動 NAPI。之後收到的封包已經在 UMEM 裡。', line: 10, set: { napi: { sub: '在收包', tone: 'accent' } }, hot: ['napi'] } ] })
.p('第 3 到 5 步都在 <code>virtqueue_reset()</code> 裡面，所以重點行相同。順序不能反：退回舊 buffer 的 <code>virtnet_rq_unmap_free_buf()</code> 也看 <code>rq-&gt;xsk_pool</code>，先換來源的話，ring 裡還是舊頁，它會把 page pool 的頁當成 chunk 還。')
.p('之後補 ring 時改從 pool 批次要 buffer：')
.code({ title: 'virtnet_add_recvbuf_xsk（節錄）', file: VIO, fn: 'static int virtnet_add_recvbuf_xsk(struct virtnet_info *vi, struct receive_queue *rq,', from: 'num = xsk_buff_alloc_batch(pool, xsk_buffs, rq->vq->num_free);', to: 'xsk_clear_rx_need_wakeup(pool);',
  focus: { a: 'num = xsk_buff_alloc_batch(pool, xsk_buffs, rq->vq->num_free);', w: 'xsk_set_rx_need_wakeup(pool);', zero: 'return 0;' } })
.p('拿不到任何 chunk 時，設 need_wakeup 並回傳 0，讓 NAPI 停下來，不要空轉。user 補完 fill ring 後用 <code>poll()</code> 或 <code>recvfrom()</code> 叫醒，落到 <code>virtnet_xsk_wakeup()</code>：')
.code({ file: VIO, fn: 'static void xsk_wakeup(struct napi_struct *napi, struct virtqueue *vq)', focus: { m: 'if (napi_if_scheduled_mark_missed(napi))', s: 'virtqueue_napi_schedule(napi, vq);' } })
.conclude('<b>改 buffer 來源前先停佇列、重置硬體 ring、收回所有舊 buffer。</b>', { proof: '讀碼依據如上；本章環境停在更早的 DMA map。', cite: [VIO, 'rq->xsk_pool = pool;'] })

.section('搞清楚實際拿到哪一種模式', {
  goal: 'bind 之後知道自己是 copy 還是 zero-copy，以及失敗時的原因。',
  problem: 'driver 宣告了 <code>NETDEV_XDP_ACT_XSK_ZEROCOPY</code>，不代表這台機器的這個佇列做得到。使用者空間要怎麼知道？' })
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
.p('第二列符合預期。第三、四列不是，下面追原因。只想知道怎麼查模式的話，可以直接跳到本節結論。dmesg 寫 <code>rejecting DMA map of vmalloc memory</code>。driver 要先把一個全域的空 virtio header 做 DMA map：')
.code({ title: 'virtnet_xsk_pool_enable（節錄）', file: VIO, fn: 'static int virtnet_xsk_pool_enable(struct net_device *dev,', from: 'hdr_dma = virtqueue_map_single_attrs(sq->vq, &xsk_hdr, vi->hdr_len,', to: 'err = -ENOMEM;', toNear: 6000, focus: { map: 'hdr_dma = virtqueue_map_single_attrs(sq->vq, &xsk_hdr, vi->hdr_len,' } })
.code({ file: 'drivers/virtio/virtio_ring.c', fn: 'dma_addr_t virtqueue_map_single_attrs(const struct virtqueue *_vq, void *ptr,', from: 'if (!vq->use_map_api) {', to: 'return DMA_MAPPING_ERROR;',
  focus: { v: 'is_vmalloc_addr(ptr),', err: 'return DMA_MAPPING_ERROR;' } })
.p('<code>xsk_hdr</code> 是 <code>static</code> 變數，住在 kernel 映像裡。<b>arm64 的 kernel 映像位址落在 vmalloc 區間</b>（<code>KIMAGE_VADDR</code> 等於 <code>MODULES_END</code>，也就是 <code>VMALLOC_START</code>）。所以<b>當 <code>virtio_net</code> 編進 kernel 時</b>（本章 B3 是 <code>CONFIG_VIRTIO_NET=y</code>），這個檢查一定成立。')
.p('把 arm64 的 kernel 位址由低到高排開，看同一個 <code>xsk_hdr</code> 在兩種編法下各落在哪一段：')
.fig({ type: 'tree', id: 'kimg', title: '編進 kernel 的 static 變數，位址落在 vmalloc 區間裡',
  alt: 'arm64 kernel位址由低到高是線性映射、module 區、vmalloc 區。kernel 映像放在 vmalloc 區，所以編進 kernel 的 xsk_hdr 會被當成 vmalloc 位址拒絕',
  width: 390, height: 352, legend: '上面是低位址，高度不按比例。「=y」是編進 kernel，「=m」是編成 module，「檢查」指 is_vmalloc_addr()。畫的是沒開 KASLR 的情形（本章 B3）；「=m」那格是推論，沒有跑。',
  items: {
    lo: { shape: 'box', x: 260, y: 58, w: 244, h: 92 }, mo: { shape: 'box', x: 260, y: 160, w: 244, h: 92 }, vo: { shape: 'box', x: 260, y: 276, w: 244, h: 118 },
    a: { shape: 'text', x: 6, y: 22, size: 12, anchor: 'start', label: 'PAGE_OFFSET' }, lt: { shape: 'text', x: 146, y: 26, size: 13, anchor: 'start', label: '線性映射' },
    k: { shape: 'box', x: 260, y: 72, w: 224, h: 48, label: 'kmalloc() 的 buffer', sub: '可以做 DMA map', tone: 'ok' },
    b: { shape: 'text', x: 6, y: 124, size: 12, anchor: 'start', label: 'MODULES_VADDR' }, mt: { shape: 'text', x: 146, y: 128, size: 13, anchor: 'start', label: 'module 區' },
    m: { shape: 'box', x: 260, y: 174, w: 224, h: 48, label: 'xsk_hdr（=m）', sub: '檢查擋不到，但頁會算錯', tone: 'warn' },
    c: { shape: 'text', x: 6, y: 226, size: 12, anchor: 'start', label: 'VMALLOC_START' }, c2: { shape: 'text', x: 6, y: 246, size: 12, anchor: 'start', label: '＝ KIMAGE_VADDR' },
    vt: { shape: 'text', x: 146, y: 230, size: 13, anchor: 'start', label: 'vmalloc 區，kernel 映像也在這' },
    y: { shape: 'box', x: 260, y: 276, w: 224, h: 56, label: 'xsk_hdr（=y）', sub: '被當成 vmalloc，拒絕', tone: 'red' },
    vv: { shape: 'text', x: 146, y: 320, size: 12, anchor: 'start', label: '再高的位址給 vmalloc() 用' } },
  edges: {}, hot: ['y'] })
.p('<code>is_vmalloc_addr()</code> 只比位址範圍，分不出 kernel 映像和 <code>vmalloc()</code> 配來的記憶體。kernel 映像的起點定義成 <code>MODULES_END</code>，和 <code>VMALLOC_START</code> 是同一個值：')
.code({ file: 'arch/arm64/include/asm/memory.h', fn: '#define KIMAGE_VADDR', end: '#define KIMAGE_VADDR' })
.aside('<p>由此推論：arm64 上 <code>virtio_net</code> 編進 kernel、網卡又走 DMA API 時，AF_XDP zero-copy 啟用不了。本章只驗證了 QEMU 的 <code>virtio-net-pci</code>。</p><p><code>CONFIG_VIRTIO_NET=m</code> 不會更好。沒開 KASLR 時（本章 B3）， <code>xsk_hdr</code> 在 module 區（<code>MODULES_VADDR</code> 到 <code>MODULES_END</code>），位址低於 <code>VMALLOC_START</code>，<code>is_vmalloc_addr()</code> 回 false，檢查擋不到。但 module 位址也不在線性映射裡，接下來的 <code>virt_to_page()</code> 會算出錯的頁。推論：bind 可能成功，裝置卻從錯的記憶體讀 header。開了 KASLR（arm64 <code>defconfig</code> 的預設），kernel 映像和 module 會一起搬進 vmalloc 區中間，=m 也會被這個檢查拒絕。=m 的實際 bind 沒有跑。</p><p>其他架構的位址配置不同，未確認。上游是否已修正，未確認：查 <code>drivers/net/virtio_net.c</code> 裡 <code>xsk_hdr</code> 之後的 commit。</p><p><b>教訓：不要對 <code>static</code> 變數做 DMA map。</b>要給裝置讀的資料用 <code>kmalloc()</code> 配置。</p>', { kind: 'warn' })
.conclude('<b>不要從 feature 旗標推論模式，要查 <code>XDP_OPTIONS</code></b>；開發時用 <code>XDP_ZEROCOPY</code> 讓失敗浮出來。', { proof: '<code>verify/ch20-zc-b3</code>：<code>flags=0xc</code>、<code>use_map_api=1 ptr 在 kernel image 裡=1</code>、回傳 <code>0xffffffffffffffff</code>。', cite: [VIO, 'static struct virtio_net_common_hdr xsk_hdr;'] })

.section('知道 zero-copy 模式下其他動作的代價', {
  goal: '同一個佇列上，<code>XDP_PASS</code>、<code>XDP_TX</code> 和 redirect 到裝置或 CPU 的封包，要比一般模式多一次複製。',
  problem: 'ring 裡全是 UMEM 的 chunk。程式對某個封包回 <code>XDP_PASS</code> 或 <code>XDP_TX</code>，但這塊記憶體使用者空間看得到也改得到，不能交給 stack 或長時間佔住。' })
.p('答案是複製。<code>XDP_PASS</code> 時配一個新的 skb 抄過去：')
.code({ file: VIO, fn: 'static struct sk_buff *xsk_construct_skb(struct receive_queue *rq,', from: 'size = xdp->data_end - xdp->data_hard_start;', to: 'xsk_buff_free(xdp);', toNear: 1130,
  focus: { alloc: 'skb = napi_alloc_skb(&rq->napi, size);', cp: 'memcpy(__skb_put(skb, size), xdp->data_meta, size);', free: 'xsk_buff_free(xdp);' } })
.p('<code>XDP_TX</code> 和 redirect 到裝置時，<code>xdp_convert_buff_to_frame()</code> 走 zc 分支：配一整頁，複製，chunk 立刻還給 pool：')
.code({ file: XDPC, fn: 'struct xdp_frame *xdp_convert_zc_to_xdp_frame(struct xdp_buff *xdp)', from: 'page = dev_alloc_page();', to: 'xsk_buff_free(xdp);', focus: { pg: 'page = dev_alloc_page();', cp: 'memcpy(addr, data_to_copy, totsize);', free: 'xsk_buff_free(xdp);' } })
.fig({ type: 'table', id: 'cost', title: '每個動作多做什麼', cols: ['動作', '一般佇列', 'zero-copy 佇列'], rows: [
  { cells: ['redirect 到本 socket', '1 次複製', '0 次複製'], cls: 'ok' }, { cells: ['<code>XDP_DROP</code>', '還給 page pool', '還給 pool 的 free list'] },
  { cells: ['<code>XDP_PASS</code>', 'skb 直接用這塊 buffer', '配 skb，複製'], cls: 'bad' }, { cells: ['<code>XDP_TX</code>', '不複製', '配一頁，複製'], cls: 'bad' } ] })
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
.p('driver 把「我需要叫醒」寫在共享的 ring 旗標裡，kernel 另存一份私有的快取避免重複寫：')
.code({ file: XSK, fn: 'void xsk_set_rx_need_wakeup(struct xsk_buff_pool *pool)', focus: { c: 'if (READ_ONCE(pool->cached_rx_need_wakeup))', f: 'pool->fq->ring->flags |= XDP_RING_NEED_WAKEUP;' } })
.p('收的方向旗標放在 fill ring，因為 user 補的是 fill ring。送的方向放在每個 socket 的 TX ring，因為 user 放的是 TX ring。')
.p('user 端的基本寫法是：補完 ring，看旗標，有設就呼叫。收用 <code>poll()</code> 或 <code>recvfrom()</code>，送用 <code>sendto()</code>。')
.p('只看一次旗標夠不夠，要看 driver 的順序。安全的順序是<b>先設旗標，再看一次 ring</b>（道理和 Ch7 第 2 回的「先宣告要睡，再檢查一次」相同）。下一回的 mlx5 在 RX queue 空的時候就是這樣：先設旗標，再去 fill ring 拿 buffer。')
.p('<code>virtio_net</code> 不是。它先拿，拿不到才設旗標，之後沒有重查：')
.code({ title: 'virtnet_add_recvbuf_xsk（節錄）', file: VIO, fn: 'static int virtnet_add_recvbuf_xsk(struct virtnet_info *vi, struct receive_queue *rq,', from: 'num = xsk_buff_alloc_batch(pool, xsk_buffs, rq->vq->num_free);', to: 'return 0;',
  focus: { a: 'num = xsk_buff_alloc_batch(pool, xsk_buffs, rq->vq->num_free);', w: 'xsk_set_rx_need_wakeup(pool);' } })
.p('user 若在這兩步之間補了 chunk，看到的旗標還沒設，就不會叫。所以 user 端不能只看一次。要在睡前再查一次旗標，或直接用帶 timeout 的 <code>poll()</code> 迴圈：<code>xsk_poll()</code> 看到旗標會代為喚醒。')
.aside('<p>不帶 <code>XDP_USE_NEED_WAKEUP</code> 時，driver 靠 busy poll 撐著，fill ring 空了也持續排程。單核心上 app 和 NAPI 會互搶 CPU。</p>', { kind: 'note' })
.conclude('<b>手法：消費者宣告自己要睡，生產者看到宣告才付喚醒成本</b>。', { proof: '<code>apps/ch20-lab</code> copy 模式的輸出中 <code>fq.flags=0</code>：copy 模式下收包不靠這個旗標。TX 的旗標一直設著，所以每次送都要 <code>sendto</code>。', cite: [POOL, 'pool->cached_tx_need_wakeup = XDP_WAKEUP_TX;'] })

.verify('<p><code>verify/run.sh ch20-zc-b3</code>（網卡加 <code>disable-legacy=on,iommu_platform=on</code>）：</p><pre>ch20 flags=0xc (XDP_ZEROCOPY=0x4) xdp_features=0x6f\nch20 map_single use_map_api=1 ptr 在 kernel image 裡=1\nch20 回傳 dma_addr=0xffffffffffffffff (DMA_MAPPING_ERROR=~0)</pre><p>自己跑：<code>apps/ch20-lab/run.sh zc</code> 得到 <code>errno=22</code>；<code>apps/ch20-lab/run.sh zc iommu</code> 得到 WARNING 和 <code>errno=12</code>；<code>apps/ch20-lab/run.sh auto iommu</code> 成功但 <code>zerocopy=0</code>。<code>xdp_features=0x6f</code> 裡有 <code>XSK_ZEROCOPY</code> 位元（<code>0x8</code>），三次都沒有拿到 zero-copy。</p>')
.next('virtio 和 veth 是軟體裝置。下回看一個實體網卡 driver 把這些概念放在哪裡。')
.emit();
