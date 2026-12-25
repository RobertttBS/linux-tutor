'use strict';
// 移植 net/xdp/xsk.c 的 __xsk_rcv / xsk_flush 與 xsk_queue.h 的索引操作，實際執行。ring 大小 4。
const path = require('path');
const { trace, code, VARIANT } = require('./project');
const T = trace({ kind: 'detail', title: 'copy 模式收三個封包：第三個沒有 chunk 可用',
  gist: 'kernel 向 fill ring 要一塊空位、把封包抄進去、整批做完才告訴使用者空間。',
  variant: VARIANT,
  scale: 'ring 4 格、UMEM 4 個 chunk、fill ring 開始時只放了 2 個位址。封包長度 60。三個封包在同一次 NAPI poll 裡。',
  model: '網卡 DMA 與使用者空間的讀寫照 Documentation/networking/af_xdp.rst 與 apps/ch20-lab/xsklab.c 的做法模擬；kernel 端的索引照 net/xdp/xsk_queue.h 移植。',
  notes: ['只走單一 buffer（沒有 frags）。', '不畫 XDP 程式內部與 xskmap 查找。', 'chunk 內偏移 256 是 XDP headroom。'],
  up: { href: 'overview.html', label: '回總覽' } });
code(T, {
  umain: ['apps/ch20-lab/xsklab.c', 'int main(', 'xsklab 的 main()（使用者空間）'],
  submit_hw: ['drivers/net/virtio_net.c', 'static int virtnet_rq_submit(struct receive_queue *rq, char *buf,', 'virtnet_rq_submit()'],
  handler: ['drivers/net/virtio_net.c', 'static int virtnet_xdp_handler(struct bpf_prog *xdp_prog, struct xdp_buff *xdp,', 'virtnet_xdp_handler()', 1600],
  redir: ['net/xdp/xsk.c', 'int __xsk_map_redirect(struct xdp_sock *xs, struct xdp_buff *xdp)', '__xsk_map_redirect()'],
  rcv: ['net/xdp/xsk.c', 'static int __xsk_rcv(struct xdp_sock *xs, struct xdp_buff *xdp, u32 len)', '__xsk_rcv()'],
  xrcv: ['net/xdp/xsk.c', 'static int xsk_rcv(struct xdp_sock *xs, struct xdp_buff *xdp)', 'xsk_rcv()'],
  zc: ['net/xdp/xsk.c', 'static int __xsk_rcv_zc(struct xdp_sock *xs, struct xdp_buff_xsk *xskb, u32 len,', '__xsk_rcv_zc()'],
  alloc: ['net/xdp/xsk_buff_pool.c', 'static struct xdp_buff_xsk *__xp_alloc(struct xsk_buff_pool *pool)', '__xp_alloc()'],
  get: ['net/xdp/xsk_queue.h', 'static inline void xskq_cons_get_entries(struct xsk_queue *q)', 'xskq_cons_get_entries()'],
  flush: ['net/xdp/xsk.c', 'static void xsk_flush(struct xdp_sock *xs)', 'xsk_flush()'],
  poll: ['drivers/net/virtio_net.c', 'static int virtnet_poll(struct napi_struct *napi, int budget)', 'virtnet_poll()'],
}, {
  ufill: ['umain', 'store(fq.prod, NRX);'],
  uread: ['umain', 'struct xdp_desc r = ((struct xdp_desc *)rx.desc)[rc % RING];'],
  urefill: ['umain', 'store(fq.prod, fp + 1);'],
  hw: ['submit_hw', 'return virtqueue_add_inbuf_ctx(rq->vq, rq->sg, 1, buf, ctx, gfp);'],
  run: ['handler', 'act = bpf_prog_run_xdp(xdp_prog, xdp);'],
  redir: ['handler', 'err = xdp_do_redirect(dev, xdp, xdp_prog);'],
  check: ['xrcv', 'err = xsk_rcv_check(xs, xdp, len);'],
  peek: ['alloc', 'if (!xskq_cons_peek_addr_unchecked(pool->fq, &addr)) {'],
  rel: ['alloc', 'xskq_cons_release(pool->fq);', 'xskb = xp_get_xskb(pool, addr);'],
  cp: ['rcv', 'memcpy(xsk_xdp->data - meta_len, copy_from, rem);'],
  desc: ['zc', 'err = xskq_prod_reserve_desc(xs->rx, addr, len, flags);'],
  ret: ['xrcv', 'xdp_return_buff(xdp);'],
  list: ['redir', 'list_add(&xs->flush_node, flush_list);'],
  get: ['get', '__xskq_cons_release(q);'],
  drop: ['rcv', 'xs->rx_dropped++;'],
  flush: ['poll', 'xdp_do_flush();'],
  submit: ['flush', 'xskq_prod_submit(xs->rx);'],
});
T.panel({ id: 'map', type: 'diagram', title: '封包與 ring', layout: require('./layout') });
T.panel({ id: 'idx', type: 'kv', title: '索引與統計' });

// ---- 移植的狀態 ----
const q = () => ({ ring: [null, null, null, null], producer: 0, consumer: 0, cachedProd: 0, cachedCons: 0 });
const fq = q(), rx = q();
const stat = { rx_dropped: 0, queue_empty_descs: 0 };
const chunk = ['空', '空', '空', '空'];
let page = '空', listed = false, app = '等待', drv = 'poll 中', prog = '—', xsk = '閒置';
const userFill = c => { fq.ring[fq.producer & 3] = c; chunk[c] = '在 fill'; fq.producer++; };
const consRelease = x => { x.consumer = x.cachedCons; };
const consPeek = x => { x.cachedProd = x.producer; };
const getEntries = x => { consRelease(x); consPeek(x); };
const allocFq = () => {
  if (fq.cachedProd === fq.cachedCons) getEntries(fq);
  if (fq.cachedCons === fq.cachedProd) return null; // queue_empty_descs 由呼叫的 __xp_alloc() 加
  const c = fq.ring[fq.cachedCons & 3]; fq.cachedCons++; return c;
};
const reserveDesc = (c, len) => { rx.ring[rx.cachedProd & 3] = { chunk: c, addr: c * 4096 + 256, len }; rx.cachedProd++; };
const flush = () => { rx.producer = rx.cachedProd; consRelease(fq); };

userFill(0); userFill(1);

function snap(active, focus = []) {
  const cells = (x, f) => x.ring.map((v, i) => {
    for (let k = x.consumer; k < Math.max(x.producer, x.cachedProd); k++) if ((k & 3) === i) return [f(v), k < x.producer ? 'good' : 'need'];
    return null; });
  const ptrs = x => ({ P: x.producer & 3, C: x.consumer & 3 });
  const values = { drv, xdp: prog, page, xsk, app };
  chunk.forEach((v, i) => { values['umem.c' + i] = v; });
  return { map: { active, focus, values, rings: {
      fq: { cells: cells(fq, c => 'c' + c), ptrs: ptrs(fq) }, rx: { cells: cells(rx, d => 'c' + d.chunk), ptrs: ptrs(rx) } } },
    idx: { 'fq.producer（user 寫）': fq.producer, 'fq.consumer（kernel 公布）': fq.consumer, 'fq.cached_prod（kernel 私有）': fq.cachedProd, 'fq.cached_cons（kernel 私有）': fq.cachedCons,
      'rx.producer（kernel 公布）': rx.producer, 'rx.cached_prod（kernel 私有）': rx.cachedProd, 'rx.consumer（user 寫）': rx.consumer,
      rx_dropped: stat.rx_dropped, 'fq 的 queue_empty_descs': stat.queue_empty_descs } };
}
const step = (a, exec, short, simple, text, P, extra) => T.step(a, text, Object.assign({ exec, short, simple, P }, extra));

step('ufill', 'model', '起點', 'user 先交出兩塊空位。', '使用者空間已把 chunk 0、1 的偏移放進 fill ring，producer=2。kernel 私有的兩個快取都還是 0。', snap(['appf'], ['fq']));
page = '封包 A';
step('hw', 'model', '收到 A', '網卡把封包寫進 driver 自己的頁。', '下面這行是 driver 事先把自己的頁交給網卡。copy 模式下網卡完全不知道 UMEM。封包 A 進了 page pool 的頁。', snap(['dma'], ['page']));
prog = '回傳 XDP_REDIRECT';
step('run', 'narr', '跑程式', '程式決定把它交給這個 socket。', '<code>virtnet_xdp_handler()</code> 執行程式。<code>bpf_redirect_map()</code> 查 xskmap，只記下目標。', snap(['run'], ['xdp']));
xsk = '檢查通過';
step('check', 'narr', '檢查', '先確認這個 socket 收得了。', '<code>xdp_do_redirect()</code> 走到 <code>xsk_rcv()</code>。它檢查 socket 已 bind、封包的裝置和佇列符合、長度放得進一個 chunk。', snap(['redir'], ['xsk']), { cite: [['net/xdp/xsk.c', 'if (!xsk_dev_queue_valid(xs, xdp->rxq))']] });
const a = allocFq(); chunk[a] = 'kernel';
step('peek', 'run', '取 chunk', '向 fill ring 要一塊空位。', '<code>cached_prod == cached_cons</code>，快取用完。<code>xskq_cons_get_entries()</code> 重新讀 producer=2，拿到 chunk 0，<code>cached_cons</code> 變 1。<code>fq.consumer</code> 還是 0。', snap(['fqr'], ['fq', 'umem.c0']), { ask: '取走了一個位址，user 看到的 fq.consumer 變了嗎？', answer: '沒有。只動 kernel 私有的 cached_cons。畫面上 fq.consumer 仍是 0。' });
chunk[a] = 'A';
step('cp', 'run', '複製', '把封包抄進那塊空位。', '<code>memcpy()</code> 從 <code>data_meta</code> 抄到 chunk 的資料位置。這就是 copy 模式多出的成本。', snap(['copy'], ['umem.c0', 'page']));
reserveDesc(a, 60);
step('desc', 'run', '寫 RX', '寫好收件單，但還不公開。', '<code>__xsk_rcv_zc()</code> 在 RX ring 寫 <code>{addr=0x100, len=60}</code>。只有 <code>cached_prod</code> 前進，<code>rx.producer</code> 仍是 0。', snap(['rxw'], ['rx']), { deep: '名稱有 zc，但 copy 模式也用它寫 descriptor。' });
page = '空';
step('ret', 'run', '還頁', '原本那一頁立刻還回去重用。', '複製成功後 <code>xdp_return_buff()</code> 把頁還給 page pool。', snap(['ret'], ['page']));
listed = true; xsk = '在 flush list';
step('list', 'run', '掛名單', '記下這個 socket 有東西待公布。', '<code>__xsk_map_redirect()</code> 把 socket 掛上這個 CPU 的 flush list。之後的封包不會重複掛。', snap(['redir'], ['xsk']));
page = '封包 B';
const b = allocFq(); chunk[b] = 'B'; reserveDesc(b, 60); page = '空';
step('rel', 'run', '收 B', '第二個走同樣的路。', '封包 B 重複同一套動作。這次 <code>cached_prod</code>（2）不等於 <code>cached_cons</code>（1），不必讀共享的 producer，直接拿到 chunk 1。', snap(['fqr', 'copy', 'rxw'], ['umem.c1', 'rx']));
page = '封包 C';
const beforeCons = fq.consumer;
const c = allocFq();
if (c !== null || beforeCons !== 0 || fq.consumer !== 2) throw new Error('port mismatch');
step('get', 'run', '快取用完', '快取空了，順便告訴 user 前兩塊拿走了。', '封包 C 到了。兩個快取相等，<code>xskq_cons_get_entries()</code> 先 release 再讀。<code>fq.consumer</code> 在批次中途變成 2。producer 仍是 2，沒有新位址。', snap(['fqr'], ['fq']), { deep: 'release 和 peek 綁在一起做：既然要碰共享 cache line，就順手公布自己的進度。' });
stat.queue_empty_descs++; stat.rx_dropped++; page = '空';
step('drop', 'run', '丟掉 C', '沒有空位就丟，不會通知 user。', '<code>xsk_buff_alloc()</code> 回 NULL。<code>rx_dropped</code> 和 <code>queue_empty_descs</code> 各加一。讀碼可知：redirect 失敗，觸發 tracepoint <code>xdp_redirect_err</code>，driver 當作 <code>XDP_DROP</code> 回收頁。', snap([], ['page', 'xsk']), { ask: '程式回傳了 XDP_REDIRECT，user 為什麼沒收到 C？', answer: 'fill ring 空了。畫面上 queue_empty_descs=1。' });
drv = 'xdp_do_flush()';
step('flush', 'narr', '結束 poll', '整批做完了，統一收尾。', '<code>virtnet_poll()</code> 在完成 NAPI 前呼叫 <code>xdp_do_flush()</code>，走到每個掛名的 socket。', snap([], ['drv']));
flush(); listed = false; xsk = '已 flush'; app = '被喚醒';
step('submit', 'run', '公布', '現在 user 才看得到兩張收件單。', '<code>xsk_flush()</code> 用 release 寫入讓 <code>rx.producer</code> 變 2，公布 <code>fq.consumer</code>，再喚醒等待者。', snap(['rxw'], ['rx', 'app']), { ask: '公布之前，user 讀 rx.producer 會看到幾？', answer: '0。descriptor 早就寫好了，但索引沒公開。' });
rx.consumer = 2; app = '讀到 A、B'; drv = 'poll 結束';
step('uread', 'model', 'user 讀', 'user 讀走兩個封包。', 'user 用 acquire 讀 <code>rx.producer</code>，依 descriptor 的偏移直接讀 UMEM，再把 <code>rx.consumer</code> 寫成 2。', snap(['appr', 'appu'], ['rx', 'app']));
userFill(a); userFill(b); app = '補回 chunk';
step('urefill', 'model', '補貨', '把用完的空位交回去。', 'user 把 chunk 0、1 放回 fill ring，producer=4。下一個封包才有地方放。漏掉這步就是本章 lab 的 <code>norefill</code>。', snap(['appf'], ['fq', 'umem.c0', 'umem.c1']));
T.emit(path.join(__dirname, 'rx.html'));
