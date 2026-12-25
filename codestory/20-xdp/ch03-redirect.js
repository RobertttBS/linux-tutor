'use strict';
const C = require('./_common');
const { r, XDP_H, FILTER, DEV, VIO, VETH } = C;
const DM = 'kernel/bpf/devmap.c', CM = 'kernel/bpf/cpumap.c', FH = 'include/linux/filter.h';

// 圖的座標小工具
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const bar = (x1, x2, y, label, tone = 'plain', h = 28) => ({ shape: 'bar', x: x1, y, w: x2 - x1, h, ...(label ? { label } : {}), tone });
const Ci = (x, y, r, label, tone = 'plain') => ({ shape: 'circle', x, y, r, label, tone });
const E = (from, to, label, o = {}) => ({ from, to, ...(label ? { label } : {}), ...o });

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
.p('掛在 task 而不是 per-CPU 變數，是因為 PREEMPT_RT 上 softirq 可以被搶佔。generic XDP 和 tc 也各自設一份。')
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
  focus: { full: { has: 'if (unlikely(bq->count == DEV_MAP_BULK_SIZE))', refs: ['bulk-qa'] }, list: { has: 'list_add(&bq->flush_node, flush_list);', refs: ['bulk-list'] }, put: { has: 'bq->q[bq->count++] = xdpf;', refs: ['bulk-qa'] } } })
.p('下面演三個封包、兩個目標，看封包什麼時候才真的離開：')
.fig({ type: 'anim', id: 'bulk', title: '先排進各目標的佇列，poll 結束前一次送出',
  alt: '封包 1、2 給甲，封包 3 給乙，各自排進佇列並掛上 flush list。poll 結束前沿 flush list 送出，丙沒用到所以不看',
  width: 390, height: 262, legend: '甲、乙、丙是目標裝置，灰色的丙這一輪沒用到；每個 bq 有 16 格，只畫 2 格。第 1 步在 helper 裡，不在這段程式碼，所以沒有標行。程式碼節錄自 2 個函式，省略鎖和其他欄位。',
  code: { cite: 'kernel/bpf/devmap.c', lines: ['// bq_enqueue()', 'if (bq->count == DEV_MAP_BULK_SIZE)', '    bq_xmit_all(bq, 0);', 'if (!bq->dev_rx) {', '    bq->dev_rx = dev_rx;', '    list_add(&bq->flush_node, …);', '}', 'bq->q[bq->count++] = xdpf;', '// __dev_flush()', 'list_for_each_entry_safe(…) {', '    bq_xmit_all(bq, XDP_XMIT_FLUSH);', '}'],
    src: [[], 'if (unlikely(bq->count == DEV_MAP_BULK_SIZE))', null, null, null, 'list_add(&bq->flush_node, flush_list);', null, null, [], 'list_for_each_entry_safe(bq, tmp, flush_list, flush_node) {', null, null] },
  items: { da: B(338, 58, 84, 40), db: B(338, 142, 84, 40), dc: B(338, 226, 84, 40, '', { tone: 'mute' }),
    qa: B(212, 58, 84, 40), qb: B(212, 142, 84, 40), ri: B(62, 32, 112, 44, 'ri', { sub: '還沒有目標' }), pt: T(62, 74, '收到的封包', { size: 13 }), p1: Ci(26, 102, 14, '1', 'accent'), p2: Ci(62, 102, 14, '2', 'accent'), p3: Ci(98, 102, 14, '3', 'accent'), list: B(62, 170, 112, 44, 'flush list'),
    ta: T(212, 26, '甲的 bq', { size: 13 }), tb: T(212, 110, '乙的 bq', { size: 13 }), tc: T(212, 194, '丙的 bq', { size: 13 }), qc: B(212, 226, 84, 40, '', { tone: 'mute' }),
    na: T(338, 26, '裝置甲', { size: 13 }), nb: T(338, 110, '裝置乙', { size: 13 }), nc: T(338, 194, '裝置丙', { size: 13 }) },
  edges: { la: E('list', 'qa'), lb: E('list', 'qb'), sa: E('qa', 'da'), sb: E('qb', 'db') },
  hidden: ['la', 'lb', 'sa', 'sb'],
  steps: [
    { say: '程式對封包 1 呼叫 helper。helper 只把目標「甲」寫進 ri，封包沒有動。', set: { ri: { sub: '目標：甲' } }, hot: ['ri'] },
    { say: '程式回傳 XDP_REDIRECT，driver 才來排。這一輪第一次用到甲，先把它的 bq 掛上 flush list。', line: 5, show: ['la'], hot: ['list', 'la'] },
    { say: '封包 1 放進甲的 bq，還沒有送。', line: 7, set: { p1: { x: 192, y: 58 } }, hot: ['p1'] },
    { say: '封包 2 也給甲。甲的 bq 已經掛過了，直接放進下一格。', line: 7, set: { p2: { x: 232, y: 58 } }, hot: ['p2'] },
    { say: '封包 3 的目標是乙，ri 跟著改。乙也是第一次用到，先掛上 flush list。', line: 5, set: { ri: { sub: '目標：乙' } }, show: ['lb'], hot: ['ri', 'list', 'lb'] },
    { say: '封包 3 放進乙的 bq。', line: 7, set: { p3: { x: 192, y: 142 } }, hot: ['p3'] },
    { say: 'poll 快結束，driver 呼叫 xdp_do_flush()。沿 flush list 走，後掛上的乙先送，送完就拿下來。', line: 10, set: { p3: { x: 318, y: 142 } }, hide: ['lb'], show: ['sb'], hot: ['sb', 'p3'] },
    { say: '輪到甲。兩個封包，只呼叫目標的 driver 一次。丙沒掛上，沒有人去看它。', line: 10, set: { p1: { x: 318, y: 58 }, p2: { x: 358, y: 58 } }, hide: ['la', 'sb'], show: ['sa'], hot: ['sa', 'p1', 'p2'] } ] })
.p('bq 是每個目標裝置、每顆 CPU 各一個，有 16 格。第 17 個 frame 要放進來時，先當場送掉那 16 個。')
.conclude('<b>手法：per-CPU 批次佇列加「這一輪用過哪些佇列」的串列</b>，flush 時只走用過的。', { proof: '實測 E 組：目標沒有 <code>NDO_XMIT</code> 時 <code>xdp_redirect_err … err=-95</code> 出現 100 次，目標收到 0。', cite: [DM, 'return -EOPNOTSUPP;', 505] })

.section('在 NAPI 結束前把批次送完', {
  goal: '沒有任何 frame 或 map 指標活過這一輪 poll。',
  problem: 'bq 裡存著 frame；<code>ri</code> 和 bq 裡存著從 map 查到的目標指標。user space 可以隨時刪掉 map 裡的項目。核心碼沒有自己呼叫 <code>rcu_read_lock()</code>，這些指標憑什麼還有效？' })
.p('靠順序。driver <b>必須</b>在 <code>napi_complete_done()</code> 之前呼叫 <code>xdp_do_flush()</code>：')
.code({ title: 'virtnet_poll（節錄）', file: VIO, fn: 'static int virtnet_poll(struct napi_struct *napi, int budget)', from: 'received = virtnet_receive(rq, budget, &xdp_xmit);', to: 'napi_complete = virtqueue_napi_complete(napi, rq->vq, received);',
  focus: { flush: 'xdp_do_flush();', done: 'napi_complete = virtqueue_napi_complete(napi, rq->vq, received);' } })
.p('整個「查 map → 排入 → flush」都在同一次 poll、同一段 <code>local_bh_disable()</code> 裡。map 端刪除項目時要等 RCU grace period，所以指標在 flush 完成前不會被釋放。這個約定寫在 <code>filter.c</code> 的註解裡：')
.code({ file: FILTER, fn: 'void xdp_do_flush(void)', focus: { get: 'bpf_net_ctx_get_all_used_flush_lists(&lh_map, &lh_dev, &lh_xsk);', d: '__dev_flush(lh_dev);', c: '__cpu_map_flush(lh_map);', x: '__xsk_map_flush(lh_xsk);' } })
.p('下圖比較 flush 放在 poll 裡和拖到 poll 之後，看舊項目什麼時候釋放：')
.fig({ type: 'timeline', id: 'safe', title: 'flush 在 poll 裡做完，指標就不會過期',
  alt: 'CPU 1 刪掉 map 項目後，舊項目要留到 CPU 0 的 poll 結束才釋放，所以 poll 裡的 flush 用的指標還有效。假設 flush 拖到 poll 之後，用到的就是已釋放的指標',
  width: 390, height: 372, legend: '不按比例。實際上舊項目最早也要等 CPU 0 離開這段 softirq 才釋放，這裡只畫一次 poll。下半是假設的錯誤寫法。',
  items: { t1: L(6, 16, 'flush 在 poll 裡', { tone: 'ok' }), l0: L(6, 46, 'CPU 0'), poll: bar(66, 274, 46, '一次 poll（softirq）', 'accent'), a: bar(66, 120, 80, '查 map'), b: bar(124, 166, 80, '排入'), f: bar(214, 270, 80, 'flush', 'ok'),
    l1: L(6, 114, 'CPU 1'), d: bar(134, 192, 114, '刪項目', 'warn'), l1c: L(6, 148, '舊項目'), w: bar(66, 276, 148, '還在，指標有效', 'ok'), k: bar(280, 336, 148, '釋放', 'plain'),
    t2: L(6, 200, '假設 flush 拖到 poll 之後', { tone: 'red' }), l2: L(6, 230, 'CPU 0'), poll2: bar(66, 204, 230, '一次 poll', 'accent'), a2: bar(66, 120, 264, '查 map'), b2: bar(124, 166, 264, '排入'), f2: bar(310, 366, 264, 'flush', 'red'),
    l3: L(6, 298, 'CPU 1'), d2: bar(134, 192, 298, '刪項目', 'warn'), l3c: L(6, 332, '舊項目'), w2: bar(66, 206, 332, '還在，指標有效', 'ok'), k2: bar(210, 266, 332, '釋放', 'plain'), r2: L(272, 332, '指標已過期', { tone: 'red' }) },
  edges: {}, hot: ['f', 'f2'] })
.p('CPU 1 沒有停下來等：<code>call_rcu()</code> 登記後就返回，釋放由 RCU 稍後做。寬限期怎麼等讀者，見 Ch10 第 2 回。')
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
.p('把兩顆 CPU 的時間排在一起看，誰在什麼時候忙：')
.fig({ type: 'timeline', id: 'cpu', title: '一批只上一次鎖、叫醒一次，重的工作在另一顆 CPU',
  alt: 'CPU 0 對 8 個封包跑 XDP 程式，一次上鎖放進 ptr_ring，叫醒 CPU 1，接著繼續收包；CPU 1 同時建 sk_buff、跑 stack',
  width: 390, height: 200, legend: '不按比例，畫這一輪剛好收到 8 個封包、CPU 1 原本睡著的情形。',
  items: { l0: L(6, 34, 'CPU 0'), l0b: L(6, 54, 'NAPI', { size: 13 }), x: bar(64, 146, 40, '8 次 XDP', 'accent'), q: bar(150, 206, 40, '一次鎖', 'warn'), w: bar(210, 252, 40, '叫醒', 'ok'), n: bar(256, 384, 40, '繼續收包', 'accent'),
    l1: L(6, 104, 'CPU 1'), l1b: L(6, 124, 'kthread', { size: 13 }), z: bar(64, 252, 110, '睡著', 'mute'), s: bar(256, 312, 110, '建 skb'), g: bar(316, 384, 110, '跑 stack'),
    r1: L(6, 160, '鎖住時把 8 個 frame 一起放進 ptr_ring。'), r2: L(6, 184, '建 skb 和跑 stack 不再佔用 CPU 0。') },
  edges: { wk: E('w', 's') }, hot: ['q', 'w'] })
.p('這一輪超過 8 個時，每 8 個上一次鎖，叫醒仍然只在 flush 時做一次。kthread 建好 skb 後，先過 GRO 再進 stack。')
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
