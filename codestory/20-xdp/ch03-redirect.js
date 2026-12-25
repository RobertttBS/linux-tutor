'use strict';
const C = require('./_common');
const { r, XDP_H, FILTER, DEV, VIO, VETH } = C;
const DM = 'kernel/bpf/devmap.c', CM = 'kernel/bpf/cpumap.c', FH = 'include/linux/filter.h';

C.chapter(3)
.recall('<p>driver 依回傳值處理 buffer。要非同步送出時，描述資訊寫進 headroom，成為 <code>xdp_frame</code>。</p>')

.section('讓 helper 只記下目標，不動封包', {
  goal: '程式指定目的地，實際搬動交給程式返回後的核心碼。',
  problem: 'helper 在程式<b>執行中</b>被呼叫。程式之後還可能改封包，也可能最後回傳 <code>XDP_DROP</code>。在 helper 裡就送出是錯的。目標要暫存在哪裡，才不用拿鎖？' })
.p('<code>bpf_redirect_map()</code> 轉給各 map 型別的 <code>map_redirect</code>，最後都到同一段共用碼：')
.code({ file: FH, fn: 'static __always_inline long __bpf_xdp_redirect_map(struct bpf_map *map, u64 index,', from: 'ri = bpf_net_ctx_get_ri();', to: 'ri->map_type = map->map_type;',
  focus: { look: 'ri->tgt_value = lookup_elem(map, index);', fail: 'return flags & action_mask;', save: 'ri->map_type = map->map_type;' } })
.p('它查一次 map，把結果寫進 <code>ri</code>，回傳 <code>XDP_REDIRECT</code>。查不到時回傳 <code>flags</code> 的低位元，所以 <code>bpf_redirect_map(&amp;m, i, XDP_PASS)</code> 的意思是「沒有目標就放行」。')
.p('<code>ri</code> 在哪裡？它掛在目前的 task 上，實體是收包迴圈在自己 stack 上宣告的區域變數：')
.code({ file: FH, fn: 'struct bpf_net_context {', focus: { ri: 'struct bpf_redirect_info ri;', l1: 'struct list_head cpu_map_flush_list;', l2: 'struct list_head dev_map_flush_list;', l3: 'struct list_head xskmap_map_flush_list;' } })
.code({ file: DEV, fn: 'static __latent_entropy void net_rx_action(void)', from: 'bpf_net_ctx = bpf_net_ctx_set(&__bpf_net_ctx);', to: 'sd->in_net_rx_action = true;', focus: { set: 'bpf_net_ctx = bpf_net_ctx_set(&__bpf_net_ctx);' } })
.p('掛在 task 而不是 per-CPU 變數，是因為 PREEMPT_RT 上 softirq 可以被搶占。generic XDP 和 tc 也各自設一份。')
.aside('<p><code>ri</code> 用 lazy 初始化：<code>bpf_net_ctx_set()</code> 只清 <code>kern_flags</code>，第一次存取才 <code>memset</code>。三條 flush list 也是第一次用到才初始化。沒有任何 XDP 的 softirq 幾乎不付成本。</p>', { kind: 'deep' })
.conclude('helper 的效果只有「寫 <code>ri</code>」。程式若最後不回傳 <code>XDP_REDIRECT</code>，什麼都不會發生。', { proof: '<code>verify/ch20-redirect-b3</code>：進 <code>xdp_do_redirect</code> 時讀到 <code>map_type=14</code>（<code>BPF_MAP_TYPE_DEVMAP</code>）、<code>tgt_index=0</code>。', cite: [FH, 'bpf_net_ctx->ri.kern_flags = 0;'] })

.section('把封包排進目標自己的批次佇列', {
  goal: '每個目的地在每顆 CPU 上累積一批 frame，檢查不過的立刻丟掉。',
  problem: '送一個封包要叫一次 driver、寫一次 doorbell。成本在每次呼叫。要累積成批，就得有地方放還沒送的 frame，而且目標裝置可能根本不能收。' })
.p('driver 看到 <code>XDP_REDIRECT</code> 就呼叫 <code>xdp_do_redirect()</code>。它分兩路：xskmap 直接用 <code>xdp_buff</code>，其他先轉成 <code>xdp_frame</code>：')
.code({ file: FILTER, fn: 'int xdp_do_redirect(struct net_device *dev, struct xdp_buff *xdp,', focus: { xsk: 'return __xdp_do_redirect_xsk(ri, dev, xdp, xdp_prog);', fr: 'return __xdp_do_redirect_frame(ri, dev, xdp_convert_buff_to_frame(xdp),' } })
.p('devmap 的路在排入前先檢查目標：')
.code({ file: DM, fn: 'static inline int __xdp_enqueue(struct net_device *dev, struct xdp_frame *xdpf,', focus: { nd: 'if (!(dev->xdp_features & NETDEV_XDP_ACT_NDO_XMIT))', sg: 'xdp_frame_has_frags(xdpf)))', len: 'err = xdp_ok_fwd_dev(dev, xdp_get_frame_len(xdpf));', q: 'bq_enqueue(dev, xdpf, dev_rx, xdp_prog);' } })
.p('<code>NETDEV_XDP_ACT_NDO_XMIT</code> 沒設就回 <code>-EOPNOTSUPP</code>。上一回的 veth 對端沒程式時，就是少了這個旗標。')
.code({ file: DM, fn: 'static void bq_enqueue(struct net_device *dev, struct xdp_frame *xdpf,', from: 'if (unlikely(bq->count == DEV_MAP_BULK_SIZE))', to: 'bq->q[bq->count++] = xdpf;',
  focus: { full: { has: 'if (unlikely(bq->count == DEV_MAP_BULK_SIZE))', refs: ['q-bq'] }, list: 'list_add(&bq->flush_node, flush_list);', put: { has: 'bq->q[bq->count++] = xdpf;', refs: ['q-bq'] } } })
.fig({ type: 'queue', id: 'q-bq', title: 'bq：每個目標裝置、每顆 CPU 一個（16 格）', slots: [
    { id: 's0', label: 'frame', cls: 'data' }, { id: 's1', label: 'frame', cls: 'data' }, { id: 's2', label: 'frame', cls: 'data' }, { id: 's3', label: '…' }, { id: 's4', label: '空' } ],
  ptrs: [ { id: 'qc', label: 'count', at: 4 } ], caption: '第一個 frame 進來時，整個 bq 掛上這次 NAPI 的 flush list。滿 16 個就當場送掉一批。' })
.conclude('<b>手法：per-CPU 批次佇列加「這一輪用過哪些佇列」的串列</b>，flush 時只走用過的。', { proof: '實測 E 組：目標沒有 <code>NDO_XMIT</code> 時 <code>xdp_redirect_err … err=-95</code> 出現 100 次，目標收到 0。', cite: [DM, 'return -EOPNOTSUPP;', 505] })

.section('在 NAPI 結束前把批次送完', {
  goal: '沒有任何 frame 或 map 指標活過這一輪 poll。',
  problem: 'bq 裡存著 frame；<code>ri</code> 和 bq 裡存著從 map 查到的目標指標。user space 可以隨時刪掉 map 裡的項目。核心碼沒有自己呼叫 <code>rcu_read_lock()</code>，這些指標憑什麼還有效？' })
.p('靠順序。driver <b>必須</b>在 <code>napi_complete_done()</code> 之前呼叫 <code>xdp_do_flush()</code>：')
.code({ title: 'virtnet_poll（節錄）', file: VIO, fn: 'static int virtnet_poll(struct napi_struct *napi, int budget)', from: 'received = virtnet_receive(rq, budget, &xdp_xmit);', to: 'napi_complete = virtqueue_napi_complete(napi, rq->vq, received);',
  focus: { flush: 'xdp_do_flush();', done: 'napi_complete = virtqueue_napi_complete(napi, rq->vq, received);' } })
.p('整個「查 map → 排入 → flush」都在同一次 poll、同一段 <code>local_bh_disable()</code> 裡。map 端刪除項目時要等 RCU grace period，所以指標在 flush 完成前不會被釋放。這個約定寫在 <code>filter.c</code> 的註解裡：')
.code({ file: FILTER, fn: 'void xdp_do_flush(void)', focus: { get: 'bpf_net_ctx_get_all_used_flush_lists(&lh_map, &lh_dev, &lh_xsk);', d: '__dev_flush(lh_dev);', c: '__cpu_map_flush(lh_map);', x: '__xsk_map_flush(lh_xsk);' } })
.p('<code>__dev_flush()</code> 對用過的每個 bq 呼叫 <code>bq_xmit_all()</code>，最後才呼叫目標 driver：')
.code({ file: DM, fn: 'static void bq_xmit_all(struct xdp_dev_bulk_queue *bq, u32 flags)', from: 'sent = dev->netdev_ops->ndo_xdp_xmit(dev, to_send, bq->q, flags);', to: 'xdp_return_frame_rx_napi(bq->q[i]);',
  focus: { x: 'sent = dev->netdev_ops->ndo_xdp_xmit(dev, to_send, bq->q, flags);', free: 'xdp_return_frame_rx_napi(bq->q[i]);' } })
.p('<code>ndo_xdp_xmit</code> 回傳送出幾個。<b>沒送出的由呼叫者釋放</b>。寫這個 callback 時，不要釋放你沒收下的 frame。')
.aside('<p>漏呼叫 <code>xdp_do_flush()</code> 是 driver 的常見 bug。開 <code>CONFIG_DEBUG_NET</code> 時，<code>xdp_do_check_flushed()</code> 在每次 poll 後檢查三條 list，有剩就印 <code>Missing xdp_do_flush() invocation after NAPI by …</code> 並補 flush。B3 沒開這個選項。</p>', { kind: 'warn' })
.conclude('<b>不變量：redirect 排入的東西必須在同一次 NAPI poll 內 flush。</b>', { proof: '<code>verify/ch20-redirect-b3</code>：第二階段呼叫鏈 <code>__dev_flush ← xdp_do_flush ← veth_poll ← __napi_poll</code>。一批超過 16 個時，<code>bq_enqueue</code> 會先呼叫 <code>bq_xmit_all(bq, 0)</code>：40 個 frame 分成 16、16、8，只有最後一次帶 <code>XDP_XMIT_FLUSH</code>（flags=1）。', cite: [FILTER, 'called before napi_complete_done() in the driver'] })

.section('把封包交給另一顆 CPU 處理', {
  goal: '收包 CPU 只做分類，建 <code>sk_buff</code> 和跑 stack 由指定的 CPU 做。',
  problem: '硬體 RSS 只會依固定欄位分流。程式想依自己的規則把重的工作分出去，又不能讓收包 CPU 做完整個 stack。跨 CPU 傳遞要怎麼保持批次？' })
.p('cpumap 的每個項目是一顆目標 CPU，附一條 <code>ptr_ring</code> 和一個綁在那顆 CPU 的 kthread。收包端跟 devmap 一樣先批次（8 個），flush 時一次上鎖放進 ring，再叫醒 kthread：')
.code({ file: CM, fn: 'static void bq_flush_to_queue(struct xdp_bulk_queue *bq)', from: 'q = rcpu->queue;', to: 'spin_unlock(&q->producer_lock);',
  focus: { lock: 'spin_lock(&q->producer_lock);', full: 'if (__ptr_ring_full(q)) {', hold: 'dev_hold(xdpf->dev_rx);' } })
.p('frame 要跨 CPU 了，不能再靠 NAPI 的 RCU 保護來源裝置，所以 <code>dev_hold()</code> 拿一個引用。另一端的 kthread 把 frame 變成 skb，走一般收包：')
.code({ title: 'cpu_map_kthread_run（節錄）', file: CM, fn: 'static int cpu_map_kthread_run(void *data)', from: 'local_bh_disable();', to: 'gro_receive_skb(&rcpu->gro, skbs[i]);',
  skip: [['if (unlikely(m < ret.xdp_n)) {', 'ret.xdp_n = m;']],
  focus: { prog: 'cpu_map_bpf_prog_run(rcpu, frames, skbs, &ret, &stats);', build: '__xdp_build_skb_from_frame(xdpf, skbs[i], xdpf->dev_rx);', gro: 'gro_receive_skb(&rcpu->gro, skbs[i]);' } })
.fig({ type: 'flow', id: 'cpu', title: 'cpumap 把工作切成兩半', nodes: [
    { id: 'c0', label: 'CPU0 NAPI', sub: '跑 XDP', kind: 'code', col: 1, row: 1 },
    { id: 'bq', label: 'bq（8 格）', sub: 'per-CPU', kind: 'mem', col: 2, row: 1 },
    { id: 'rg', label: 'ptr_ring', sub: '跨 CPU', kind: 'mem', col: 3, row: 1 },
    { id: 'kt', label: 'CPU1 kthread', sub: '建 skb、GRO、stack', kind: 'code', col: 3, row: 2 } ],
  edges: [ { from: 'c0', to: 'bq', kind: 'redirect' }, { from: 'bq', to: 'rg', kind: 'data' }, { from: 'rg', to: 'kt', kind: 'call', label: '喚醒' } ] })
.conclude('<b>手法：跨 CPU 傳遞只在批次邊界上鎖和發喚醒。</b>', { proof: '實測 G 組：<code>cpu=1</code> 的 <code>xdp_cpumap_enqueue</code> 100 行、<code>xdp_cpumap_kthread</code> 13 行（一次處理多個），<code>veth1</code> 仍收到 100。', cite: [CM, '#define CPUMAP_BATCH 8'] })


.section('讓 generic 模式也能轉送', {
  goal: '沒有 driver 支援時，同一支 redirect 程式照樣能用。',
  problem: 'generic 模式手上已經是 <code>sk_buff</code>。沒有 <code>xdp_frame</code>，目標裝置也未必有 <code>ndo_xdp_xmit</code>。helper 寫下的 <code>ri</code> 是一樣的。' })
.p('generic 路徑呼叫另一個函式。它依 map 種類處理<b>單一個 skb</b>，沒有 bulk queue：')
.code({ title: 'xdp_do_generic_redirect_map（節錄）', file: FILTER, fn: 'static int xdp_do_generic_redirect_map(struct net_device *dev,', from: 'case BPF_MAP_TYPE_XSKMAP:', to: 'goto err;', toNear: 4855,
  focus: { x: 'err = xsk_generic_rcv(fwd, xdp);', c: 'err = cpu_map_generic_redirect(fwd, skb);' } })
.p('devmap 目標走 <code>generic_xdp_tx()</code>，直接交給目標的 <code>ndo_start_xmit</code>。它刻意繞過 qdisc 和 packet tap，行為才跟 native 一致：')
.code({ file: DEV, fn: 'void generic_xdp_tx(struct sk_buff *skb, const struct bpf_prog *xdp_prog)', focus: { txq: 'txq = netdev_core_pick_tx(dev, skb, NULL);', x: 'rc = netdev_start_xmit(skb, dev, txq, 0);', drop: 'trace_xdp_exception(dev, xdp_prog, XDP_TX);' } })
.p('所以 generic 模式不需要對端裝置支援 <code>NDO_XMIT</code>。同一支程式在 native 模式失敗、在 generic 模式成功是可能的。除錯時先確認自己掛在哪個模式。')
.p('送不出去就丟。這裡沒有 qdisc 可以排隊。')
.conclude('generic redirect 是相容性路徑，不能拿來推論 native 的行為或效能。', { proof: '讀碼依據如上；lab 只量了 native redirect。', cite: [DEV, 'bypass the qdisc layer and the', 5868] })

.verify('<p>實測 E、F 組（<code>veth1</code> redirect 到 <code>veth2</code>，封包從對端 <code>veth3</code> 出來）：</p><pre>ch20 E redirect veth3 沒程式  程式看到 100，veth3 收到 0\nch20     trace xdp_redirect_err: … to_ifindex=6 err=-95 …\nch20 E redirect veth3 掛 PASS  程式看到 100，veth3 收到 100\nch20 F live frames 40 個  ret=0 程式看到 40，veth3 收到 40\nch20     trace xdp_devmap_xmit: … sent=16 …\nch20     trace xdp_devmap_xmit: … sent=16 …\nch20     trace xdp_devmap_xmit: … sent=8 …</pre><p>E 組一般送包時每次 flush 只有 1 個（<code>sent=1</code>），因為每送一個就觸發一次 NAPI。F 組用 <code>BPF_F_TEST_XDP_LIVE_FRAMES</code> 讓 40 個 frame 在同一段迴圈裡 redirect，批次才看得出來。批次大小取決於一次 poll 收到多少。</p><p><b>怎麼觀察。</b>redirect 失敗不會回報給程式，因為程式早就返回了。只能靠 tracepoint：</p><ul><li><code>xdp_redirect_err</code>：排入階段失敗，<code>err</code> 欄位說原因（<code>-95</code> 是目標不支援）。</li><li><code>xdp_devmap_xmit</code>：flush 時實際送出幾個、丟幾個。</li><li><code>xdp_cpumap_enqueue</code> 和 <code>xdp_cpumap_kthread</code>：跨 CPU 前後各一筆。</li></ul><p>成功的 <code>xdp_redirect</code> 只表示「排進去了」，不表示送到了。兩個 tracepoint 要一起看。</p>')
.next('devmap 和 cpumap 都留在核心裡。第三種 map 是 xskmap：目標是一個 user space 的 socket。')
.emit();
