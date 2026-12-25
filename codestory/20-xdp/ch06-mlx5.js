'use strict';
const C = require('./_common');
const { r, MLX } = C;
const EQ = MLX + 'eq.c', TXRX = MLX + 'en_txrx.c', RX = MLX + 'en_rx.c', XDP = MLX + 'en/xdp.c', XRX = MLX + 'en/xsk/rx.c', SETUP = MLX + 'en/xsk/setup.c', EN = MLX + 'en.h';
const HW = '讀碼結論，未在硬體上執行。';

C.chapter(6)
.recall('<p>XDP 在 driver 的收包迴圈裡跑；redirect 在 NAPI 結束前 flush；AF_XDP zero-copy 讓網卡直接寫 UMEM。</p><p><b>本回全部只讀原始碼。QEMU 沒有 mlx5 硬體，下面沒有任何路徑在硬體上執行過。</b>B3 開了 <code>CONFIG_MLX5_CORE_EN</code>，只能確認這些函式編得進去。</p>')

.section('把硬體完成事件變成 NAPI 排程', {
  goal: '網卡寫完資料後，對應的 channel 在 softirq 裡被輪詢。',
  problem: 'mlx5 有很多 queue。每個 queue 有自己的 completion queue（CQ），裡面是硬體寫的完成紀錄（CQE）。幾十個 CQ 不能各佔一個中斷向量。中斷來時怎麼知道是哪個 CQ 有事？' })
.p('中間多一層 <b>event queue</b>（EQ）。一個中斷向量對一個 completion EQ。硬體把「CQ 號碼幾有新東西」寫進 EQ。中斷處理函式逐筆讀出：')
.code({ file: EQ, fn: 'static int mlx5_eq_comp_int(struct notifier_block *nb,', from: 'while ((eqe = next_eqe_sw(eq))) {', to: 'eq_update_ci(eq, 1);',
  focus: { rmb: 'dma_rmb();', cqn: 'cqn = be32_to_cpu(eqe->data.comp.cqn) & 0xffffff;', comp: 'cq->comp(cq, eqe);', ci: 'eq_update_ci(eq, 1);' } })
.p('<code>dma_rmb()</code> 保證先看到 ownership bit，才讀內容。跟第 4 回的 acquire 是同一個問題，對象換成裝置。以太網 CQ 的 <code>comp</code> 是 <code>mlx5e_completion_event()</code>，它只排程 NAPI：')
.code({ file: TXRX, fn: 'void mlx5e_completion_event(struct mlx5_core_cq *mcq, struct mlx5_eqe *eqe)', focus: { s: 'napi_schedule(cq->napi);' } })
.fig({ type: 'flow', id: 'irq', title: '從硬體到 NAPI', nodes: [
    { id: 'hw', label: '網卡', sub: '寫 CQE', kind: 'hw', col: 1, row: 1 }, { id: 'eq', label: 'completion EQ', sub: 'EQE 含 cqn', kind: 'mem', col: 2, row: 1 },
    { id: 'int', label: 'mlx5_eq_comp_int', sub: 'hardirq', kind: 'code', col: 3, row: 1 }, { id: 'ev', label: 'mlx5e_completion_event', kind: 'code', col: 3, row: 2 },
    { id: 'np', label: 'mlx5e_napi_poll', sub: 'softirq', kind: 'code', col: 2, row: 2 } ],
  edges: [ { from: 'hw', to: 'eq', kind: 'data' }, { from: 'eq', to: 'int', kind: 'call' }, { from: 'int', to: 'ev', kind: 'call' }, { from: 'ev', to: 'np', kind: 'call' } ] })
.conclude('<b>手法：多個完成佇列共用一個事件佇列</b>，中斷裡只做分派。', { proof: HW + 'B3 的 <code>vmlinux</code> 裡有 <code>mlx5_eq_comp_int</code>、<code>mlx5e_completion_event</code> 符號。', cite: [MLX + 'en_main.c', 'mcq->comp       = mlx5e_completion_event;'] })

.section('在一次 poll 裡照固定順序處理一個 channel', {
  goal: '一個 channel 的送出完成、XDP 完成、AF_XDP、一般收包都由同一個 NAPI 做完。',
  problem: '收包會產生 <code>XDP_TX</code>，需要 XDP SQ 有空位。AF_XDP 的 RX 和一般 RX 要分同一份 budget。順序怎麼排，佇列之間才不用鎖？' })
.p('一個 <code>mlx5e_channel</code> 綁一組佇列和一個 NAPI：')
.code({ file: EN, fn: 'struct mlx5e_channel {', from: '/* data path */', to: 'struct mlx5e_xdpsq         xsksq;',
  focus: { rq: 'struct mlx5e_rq            rq;', rxsq: 'struct mlx5e_xdpsq         rq_xdpsq;', napi: 'struct napi_struct         napi;', red: 'struct mlx5e_xdpsq        *xdpsq;', xrq: 'struct mlx5e_rq            xskrq;', xsq: 'struct mlx5e_xdpsq         xsksq;' } })
.fig({ type: 'table', id: 'sq', title: '三個 XDP 用的送出佇列', cols: ['欄位', '誰放東西進去'], rows: [
  { cells: ['<code>rq_xdpsq</code>', '這個 channel 的 RQ 收到後 <code>XDP_TX</code>'] }, { cells: ['<code>xdpsq</code>', '別的裝置 redirect 過來（<code>ndo_xdp_xmit</code>）'] }, { cells: ['<code>xsksq</code>', 'AF_XDP 的 TX ring'] } ] })
.p('分開的好處：每個佇列只有一個生產者情境。poll 的順序是先回收送出完成，再收包：')
.code({ file: TXRX, fn: 'int mlx5e_napi_poll(struct napi_struct *napi, int budget)', from: 'if (c->xdp) {', to: 'busy |= work_done == budget;',
  focus: { a: 'busy |= mlx5e_poll_xdpsq_cq(&c->rq_xdpsq.cq);', x: 'work_done += mlx5e_poll_rx_cq(&xskrq->cq, budget);', n: 'work_done += mlx5e_poll_rx_cq(&rq->cq, budget - work_done);' } })
.p('XSK 的 RQ 先收，一般 RQ 用剩下的 budget。之後補兩邊的 RX ring；忙就回報用滿 budget 讓核心再排一次；不忙才 <code>napi_complete_done()</code>，然後對每個 CQ 重新 arm 中斷。')
.conclude('<b>budget 只算 RX</b>；TX 和 XDP 完成的回收不佔，但能讓 poll 回報「還很忙」。', { proof: HW, cite: [TXRX, 'mlx5e_cq_arm(&rq->cq);'] })

.section('從 CQE 走到 XDP 程式和它的結果', {
  goal: '每個完成紀錄變成一個 <code>xdp_buff</code>，依結果建 skb 或送走。',
  problem: 'CQE 只給索引和長度。buffer 是 page pool 的頁，一頁可能切給好幾個封包。<code>XDP_TX</code> 之後硬體還在讀那一段，頁不能太早回收。' })
.p('<code>mlx5e_poll_rx_cq()</code> 走完 CQE 後做收尾。XDP 有關的是這一行：')
.code({ file: RX, fn: 'int mlx5e_poll_rx_cq(struct mlx5e_cq *cq, int budget)', from: 'if (test_bit(MLX5E_RQ_STATE_MINI_CQE_ENHANCED, &rq->state))', to: 'return work_done;',
  focus: { done: 'mlx5e_xdp_rx_poll_complete(rq);', db: 'mlx5_cqwq_update_db_record(cqwq);' } })
.code({ file: XDP, fn: 'void mlx5e_xdp_rx_poll_complete(struct mlx5e_rq *rq)', focus: { bell: 'mlx5e_xmit_xdp_doorbell(xdpsq);', flush: 'xdp_do_flush();' } })
.p('整批只敲一次 TX doorbell，整批只 flush 一次。第 3 回的不變量在這裡：<code>poll_rx_cq</code> 在 NAPI poll 裡。封包的組裝函式依 RQ 型別而不同。<code>mlx5e_build_rq_params()</code> 在硬體與設定允許時偏好 <b>striding RQ</b>（一個 WQE 收多個封包），所以預設多半走 <code>_mpwrq</code> 那組函式。本回追比較簡單的非 striding、線性 buffer 版本，XDP 的呼叫方式相同：')
.code({ file: RX, fn: 'mlx5e_skb_from_cqe_linear(struct mlx5e_rq *rq, struct mlx5e_wqe_frag_info *wi,', from: 'prog = rcu_dereference(rq->xdp_prog);', to: 'skb = mlx5e_build_linear_skb(rq, va, frag_size, rx_headroom, cqe_bcnt, metasize);',
  focus: { fill: 'mlx5e_fill_mxbuf(rq, cqe, va, rx_headroom, rq->buff.frame0_sz,', run: 'if (mlx5e_xdp_handle(rq, prog, mxbuf))', adj: 'rx_headroom = mxbuf->xdp.data - mxbuf->xdp.data_hard_start;' } })
.p('程式跑完後重新算 headroom 和長度，因為 <code>bpf_xdp_adjust_head</code> 可能改過指標。<code>mlx5e_xdp_handle()</code> 就是第 1 回那個 <code>switch</code> 的 mlx5 版本：')
.code({ title: 'mlx5e_xdp_handle（節錄）', file: XDP, fn: 'bool mlx5e_xdp_handle(struct mlx5e_rq *rq,', from: 'act = bpf_prog_run_xdp(prog, xdp);', to: 'return true;', toNear: 345,
  focus: { tx: 'if (unlikely(!mlx5e_xmit_xdp_buff(rq->xdpsq, rq, xdp)))', red: 'err = xdp_do_redirect(rq->netdev, xdp, prog);', fl: '__set_bit(MLX5E_RQ_FLAG_XDP_REDIRECT, rq->flags);' } })
.p('頁的引用在呼叫端處理。XDP 把封包拿走送出時，引用加一，送完成回收時才還：')
.code({ title: 'mlx5e_handle_rx_cqe（節錄）', file: RX, fn: 'static void mlx5e_handle_rx_cqe(struct mlx5e_rq *rq, struct mlx5_cqe64 *cqe)', near: 1743, from: 'if (!skb) {', to: 'goto wq_cyc_pop;', toNear: 1769, focus: { f: 'wi->frag_page->frags++;' } })
.conclude('<b>手法：旗標記「這批有沒有用到」，批次結束時才做昂貴的收尾</b>（doorbell、flush）。', { proof: HW + '<code>nm</code> 在 B3 <code>vmlinux</code> 找到 <code>mlx5e_xdp_handle</code>、<code>mlx5e_poll_rx_cq</code>。', cite: [XDP, "__set_bit(MLX5E_RQ_FLAG_XDP_XMIT, rq->flags); /* non-atomic */", 335] })

.section('為 AF_XDP 另開一組佇列', {
  goal: 'zero-copy 的 socket 用自己的 RQ 和 SQ，啟停時不影響一般流量的佇列。',
  problem: 'virtio 的做法是把同一個佇列的 buffer 來源換掉，一般流量跟著走 UMEM。mlx5 的硬體佇列多，可以不這樣做。分開後又多了一個問題：關掉 pool 時，送出中的東西怎麼辦？' })
.code({ file: SETUP, fn: 'int mlx5e_open_xsk(struct mlx5e_priv *priv, struct mlx5e_params *params,', from: 'err = mlx5e_open_xsk_rq(c, params, cparam, pool);', to: 'set_bit(MLX5E_CHANNEL_STATE_XSK, c->state);',
  focus: { rq: 'err = mlx5e_open_xsk_rq(c, params, cparam, pool);', sq: 'err = mlx5e_open_xdpsq(c, params, &cparam->xdp_sq, pool, &c->xsksq, true);', bit: 'set_bit(MLX5E_CHANNEL_STATE_XSK, c->state);' } })
.p('獨立的 SQ 讓停用時能直接關掉它，不會再收到舊 pool 的完成。最後才設 state bit，NAPI 看到 bit 才碰這些佇列；關閉時反過來，先清 bit，<code>synchronize_net()</code>，再拆。')
.p('收包端的 buffer 是 <code>xdp_buff</code> 本身，不用自己填指標：')
.code({ file: XRX, fn: 'struct sk_buff *mlx5e_xsk_skb_from_cqe_linear(struct mlx5e_rq *rq,', from: 'mxbuf->cqe = cqe;', to: 'return mlx5e_xsk_construct_skb(rq, &mxbuf->xdp);',
  focus: { sz: 'xsk_buff_set_size(&mxbuf->xdp, cqe_bcnt);', run: 'if (likely(prog && mlx5e_xdp_handle(rq, prog, mxbuf))) {', pass: 'return mlx5e_xsk_construct_skb(rq, &mxbuf->xdp);' } })
.p('need_wakeup 的旗標在每次 poll 裡依佇列狀態設定。順序很重要：<b>先設旗標，再取東西</b>，否則 user 剛放進去、核心又沒看到、也沒要求喚醒，就卡住：')
.code({ file: TXRX, fn: 'static bool mlx5e_napi_xsk_post(struct mlx5e_xdpsq *xsksq, struct mlx5e_rq *xskrq)', from: 'if (need_wakeup && xsksq->pc == xsksq->cc)', to: 'xsk_set_rx_need_wakeup(xskrq->xsk_pool);', toNear: 129,
  focus: { set: 'xsk_set_tx_need_wakeup(xsksq->xsk_pool);', tx: 'busy_xsk |= mlx5e_xsk_tx(xsksq, MLX5E_TX_XSK_POLL_BUDGET);', rx: 'if (need_wakeup && !mlx5e_rqwq_get_cur_sz(xskrq))' } })
.aside('<p>striding RQ（一個 WQE 收多個封包）和 XSK 的組合走另一組函式（<code>mlx5e_xsk_alloc_rx_mpwqe</code>），需要重寫裝置的位址對映（UMR）。本回只跟線性 buffer 的路徑。</p>', { kind: 'deep' })
.conclude('<b>手法：功能開關用「資源建好才設 bit；清 bit、等讀者、才拆」</b>。', { proof: HW, cite: [SETUP, 'synchronize_net(); /* Sync with NAPI. */'] })

.section('把硬體已經算好的資訊交給程式', {
  goal: '程式讀得到硬體時間戳、RSS hash、VLAN tag，而不用自己解析或重算。',
  problem: 'CQE 裡有 hash 和時間戳，但 <code>xdp_buff</code> 沒有欄位放。每張網卡的 CQE 格式不同。全部先抄進共同結構會讓不用的人付錢。' })
.p('做法是 driver 把 <code>xdp_buff</code> 包在自己的結構<b>開頭</b>，旁邊放原始 CQE 指標：')
.code({ file: EN, fn: 'struct mlx5e_xdp_buff {', focus: { x: 'struct xdp_buff xdp;', c: 'struct mlx5_cqe64 *cqe;', q: 'struct mlx5e_rq *rq;' } })
.p('程式呼叫 kfunc 時，driver 的實作把指標轉回自己的型別，<b>需要時才</b>讀 CQE：')
.code({ file: XDP, fn: 'static int mlx5e_xdp_rx_hash(const struct xdp_md *ctx, u32 *hash,', focus: { cast: 'const struct mlx5e_xdp_buff *_ctx = (void *)ctx;', h: '*hash = be32_to_cpu(cqe->rss_hash_result);', nd: 'return -ENODATA;' } })
.p('用這些 kfunc 的程式要在載入時綁定裝置（<code>BPF_F_XDP_DEV_BOUND_ONLY</code>），verifier 才能把呼叫換成那個 driver 的函式。綁定後不能掛到別的裝置，也不能掛 generic 模式。')
.p('這一段可以在 <code>veth</code> 上實跑，它實作了同一組 ops：hash 來自原本的 skb。')
.code({ file: C.VETH, fn: 'static int veth_xdp_rx_hash(const struct xdp_md *ctx, u32 *hash,', focus: { n: 'if (!skb)', h: '*hash = skb_get_hash(skb);' } })
.p('經過 redirect 進來的 frame 沒有 skb，回 <code>-ENODATA</code>。所以程式一定要檢查回傳值。要讓下游拿到，用 <code>bpf_xdp_adjust_meta()</code> 把值寫進 metadata 區。')
.conclude('<b>手法：基底結構放在 driver 結構開頭，需要時才向下轉型取值</b>，不用的人零成本。', { proof: 'mlx5 部分未在硬體上執行。veth 實測 H 組：<code>rx_hash kfunc（來自 skb）  ok=100 err=0</code>。B3 上 <code>ptype/o struct mlx5e_xdp_buff</code>：<code>xdp</code> 在偏移 0（56 位元組）、<code>cqe</code> 在 56。', cite: ['Documentation/networking/xdp-rx-metadata.rst', 'Every device driver that wishes to expose additional packet metadata'] })


.section('接收別的裝置轉過來的封包', {
  goal: '任何 CPU 轉來的 frame 都能送出，而且不拿鎖。',
  problem: 'devmap 的 flush 在來源裝置的 NAPI 裡呼叫目標的 <code>ndo_xdp_xmit</code>。好幾顆 CPU 可能同時呼叫。frame 的記憶體又是別人配的，目標網卡沒做過 DMA map。' })
.p('mlx5 依目前的 CPU 編號挑一個 SQ：')
.code({ title: 'mlx5e_xdp_xmit（節錄）', file: XDP, fn: 'int mlx5e_xdp_xmit(struct net_device *dev, int n, struct xdp_frame **frames,', from: 'sq_num = smp_processor_id();', to: 'xdptxd->len, DMA_TO_DEVICE);',
  focus: { cpu: 'sq_num = smp_processor_id();', lim: 'if (unlikely(sq_num >= priv->channels.num))', sq: 'sq = priv->channels.c[sq_num]->xdpsq;', map: 'xdptxd->dma_addr = dma_map_single(sq->pdev, xdptxd->data,' } })
.p('一顆 CPU 一個 <code>xdpsq</code>，所以不用鎖。代價寫在第二行檢查：channel 數比 CPU 編號少時，那顆 CPU 上的 redirect 一律回 <code>-ENXIO</code>。用 <code>ethtool -L</code> 把 channel 調小後要注意。')
.p('每個 frame 都要 <code>dma_map_single()</code>。同一張卡的 <code>XDP_TX</code> 可以用收包時已經 map 好的位址，跨裝置 redirect 不行。送完成後在 <code>xdpsq</code> 的 CQ 裡 unmap 並歸還 frame。')
.conclude('<b>手法：用 CPU 編號索引私有佇列取代鎖</b>；佇列不夠時明確回錯，不默默退回共用。', { proof: HW + '對照第 2 回：<code>virtio_net</code> 佇列不夠時選擇上鎖共用。', cite: [XDP, 'if (unlikely(sq_num >= priv->channels.num))'] })

.verify('<p>本回能檢查的只有「編得進去」和型別版面。在 VM 裡：</p><pre>nm ~/build/b3/vmlinux | grep -w -e mlx5e_napi_poll -e mlx5e_xdp_handle -e mlx5e_xsk_skb_from_cqe_linear\ngdb -batch -ex \'ptype/o struct mlx5e_xdp_buff\' ~/build/b3/vmlinux</pre><p>三個符號都在；<code>mlx5e_xdp_buff</code> 共 72 位元組。<b>這些不證明任何執行期行為。</b>有實體 ConnectX 網卡時，可用 <code>ethtool -S &lt;if&gt; | grep -e xdp -e xsk</code> 看各路徑的計數器，再用 <code>bpftrace</code> 對上面的函式下 kprobe 確認呼叫順序。</p>')
.emit();
