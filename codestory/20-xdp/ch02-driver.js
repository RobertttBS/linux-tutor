'use strict';
const C = require('./_common');
const { r, XDP_H, VIO, VETH, XDPC, DEV } = C;
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const bar = (x1, x2, y, label, tone = 'plain', h = 28) => ({ shape: 'bar', x: x1, y, w: x2 - x1, h, label, tone });
const E = (from, to, label, o = {}) => ({ from, to, ...(label ? { label } : {}), ...o });

C.chapter(2)
.recall('<p>XDP 的輸入是 <code>xdp_buff</code>：四個指標描述一塊 buffer。driver 依回傳值處理。native 模式跑在 driver 的收包迴圈裡。</p>')

.section('讓每塊收包 buffer 都長得符合約定', {
  goal: '沒宣告 frags 的程式看到的封包一定是線性的，前面有 256 位元組可用，後面留得下 <code>skb_shared_info</code>。',
  problem: '一般收包路徑為了省記憶體，可能把幾個封包塞在一頁，或把一個大封包分散在幾塊。上一回實測到 veth 收進來的 skb 只有 16 位元組 headroom。要加一層 header 就沒地方放。不符合約定的封包怎麼辦？' })
.p('<code>veth</code> 的做法最直白：檢查四個條件，任何一個不成立就<b>複製</b>到自己的 page pool：')
.code({ file: VETH, fn: 'static int veth_convert_skb_to_xdp_buff(struct veth_rq *rq,', from: 'if (skb_shared(skb) || skb_head_is_locked(skb) ||', to: 'xdp_prepare_buff(xdp, skb->head, skb_headroom(skb),',
  focus: { cond: 'skb_headroom(skb) < XDP_PACKET_HEADROOM) {', cow: 'if (skb_pp_cow_data(rq->page_pool, pskb, XDP_PACKET_HEADROOM))', fsz: 'frame_sz = skb_end_pointer(skb) - skb->head;' } })
.p('所以 veth 上的 native XDP <b>不一定省下配置</b>。本機行程送出的封包，headroom 通常不夠，每個都要複製一次。veth 上量到的數字不能套到實體網卡。')
.p('<code>virtio_net</code> 走另一條路：程式掛上時就改變配 buffer 的方式。<code>virtnet_get_headroom()</code> 在開 XDP 後回傳 256，之後補進 ring 的 buffer 都留好空間。只有掛上之前就放進 ring 的舊 buffer 要在收到時搬一次（<code>xdp_linearize_page()</code>）。')
.p('MTU 也因此受限。一塊 buffer 要放下 headroom、整個封包、tailroom，而且不超過一頁：')
.code({ title: 'virtnet_xdp_set（節錄）', file: VIO, fn: 'static int virtnet_xdp_set(struct net_device *dev, struct bpf_prog *prog,', from: 'if (prog && !prog->aux->xdp_has_frags && dev->mtu > max_sz) {', to: 'return -EINVAL;', toNear: 6106, focus: { c: 'if (prog && !prog->aux->xdp_has_frags && dev->mtu > max_sz) {' } })
.p('要收更大的封包，程式得宣告支援 frags（section 名稱 <code>xdp.frags</code>）。這時 <code>data</code> 到 <code>data_end</code> 只涵蓋第一段，其他段放在 tailroom 的 <code>skb_shared_info</code> 裡，要用 helper 讀。')
.fig({ type: 'table', id: 't1', title: '不符合約定時各 driver 怎麼辦', cols: ['情況', 'veth', 'virtio_net'], rows: [
  { cells: ['headroom 不足', '<code>skb_pp_cow_data()</code> 複製', '舊 buffer 用 <code>xdp_linearize_page()</code> 搬到新頁'] },
  { cells: ['非線性', '複製', '程式沒宣告 frags 就併成一頁'] },
  { cells: ['MTU 太大', '掛載時回 <code>-ERANGE</code>（依對端 MTU）', '掛載時回 <code>-EINVAL</code>'] },
  { cells: ['硬體 offload 開著', '掛載時改對端的 feature', '掛載時關 guest offload；關不掉就拒絕'] } ] })
.conclude('<b>手法：把例外情況在進入熱路徑的入口一次轉成標準形狀</b>，程式和後面的碼只處理一種版面。', { proof: '<code>verify/ch20-hook-b3</code>：headroom=16 的 skb 走進 <code>skb_pp_cow_data ← veth_convert_skb_to_xdp_buff</code>。<code>verify/ch20-xsk-b3</code>：virtio 的 xdp_buff headroom=268（256 加 12 位元組 virtio header），frame_sz=4096。', cite: [VETH, 'if (prog->aux->xdp_has_frags)'] })

.section('讓丟掉的 buffer 不經過頁配置器就重用', {
  goal: '丟棄一個封包的成本只有跑程式加上把指標放回 cache。',
  problem: 'DDoS 時幾乎每個封包都丟。每次丟都 <code>free_page()</code>、下次又 <code>alloc_page()</code> 加 DMA map，成本會蓋過程式本身。buffer 該還給誰？' })
.p('native XDP driver 通常用 <code>page_pool</code>（Ch11 的配置器之上再加一層每佇列的快取）。丟棄路徑直接放回：')
.code({ file: VIO, fn: 'static struct sk_buff *receive_small_xdp(struct net_device *dev,', from: 'err_xdp:', to: 'return NULL;', toNear: 1956, focus: { put: { has: 'page_pool_put_page(rq->page_pool, page, -1, true);', near: 1955 } } })
.p('最後一個參數 <code>true</code> 是 <code>allow_direct</code>：「我正在這個 pool 的 NAPI 裡，可以放進不加鎖的那層」。pool 內部有兩層：')
.code({ file: 'net/core/page_pool.c', fn: '__page_pool_put_page(struct page_pool *pool, netmem_ref netmem,', from: 'if (likely(__page_pool_page_can_be_recycled(netmem))) {', to: 'return 0;', toNear: 883,
  focus: { ok: 'if (likely(__page_pool_page_can_be_recycled(netmem))) {', direct: 'if (allow_direct && page_pool_recycle_in_cache(netmem, pool))', other: 'page_pool_return_netmem(pool, netmem);' } })
.p('看兩條歸還的路：哪一條不用上鎖，頁之後又從哪裡被拿出來。')
.fig({ type: 'tree', id: 'pp', title: '自己丟的頁走不加鎖的快取，別人還的頁走 ring',
  alt: '這個佇列的 NAPI 丟棄的頁直接放回快取，補收包 buffer 時再從快取拿；別的 CPU 還的頁上鎖放進 ptr_ring；快取空了整批從 ring 補，都空了才找頁配置器',
  width: 390, height: 340, legend: '箭頭是頁移動的方向。快取滿了改放 ring，ring 也滿了才還給頁配置器，這兩條沒畫。',
  items: { o: B(98, 170, 184, 308), ot: T(98, 34, '這個佇列的 NAPI', { size: 13 }), drop: B(98, 74, 140, 44, '丟棄封包', { tone: 'accent' }), cache: B(98, 164, 140, 48, '快取', { sub: '只有這裡會碰', tone: 'ok' }), rx: B(98, 288, 140, 44, '補收包 buffer'),
    far: B(304, 74, 140, 44, '別的 CPU', { sub: '送完或釋放 skb' }), ring: B(304, 164, 140, 48, 'ptr_ring', { sub: '放進去要上鎖', tone: 'warn' }), al: B(304, 288, 140, 44, '頁配置器', { sub: '最慢' }) },
  edges: { a: E('drop', 'cache', '不加鎖'), b: E('far', 'ring', '上鎖'), c: E('ring', 'cache', '整批補'), d: E('al', 'cache', '都空了才要'), e: E('cache', 'rx', '先拿') }, hot: ['cache', 'a'] })
.p('圖上只有別人還頁的那一條要上鎖。沒畫的第三種結果是：頁還有別人引用時（<code>page_ref_count</code> 不是 1）不能重用，直接退出 pool。')
.p('封包離開收包的 CPU 之後，要靠 buffer 自帶的資訊歸還。<code>xdp_rxq_info</code> 註冊時記下記憶體種類，<code>__xdp_return()</code> 依它分派：')
.code({ title: '__xdp_return（節錄）', file: XDPC, fn: 'void __xdp_return(netmem_ref netmem, enum xdp_mem_type mem_type,', from: 'switch (mem_type) {', to: 'xsk_buff_free(xdp);',
  focus: { pp: 'case MEM_TYPE_PAGE_POOL:', nd: 'if (napi_direct && xdp_return_frame_no_direct())', sh: 'case MEM_TYPE_PAGE_SHARED:', xsk: 'case MEM_TYPE_XSK_BUFF_POOL:' } })
.aside('<p><code>xdp_return_frame_no_direct()</code> 讓某些呼叫者否決 direct 回收。<code>veth_poll()</code> 和 cpumap 處理別人交來的 frame，frame 的 pool 不屬於目前的 NAPI，所以先設這個旗標。</p>', { kind: 'deep' })
.conclude('<b>手法：每佇列一個私有快取，靠「只有這個 NAPI 會用」省掉鎖；離開這個前提就走有鎖的 ring。</b>', { proof: '<code>verify/ch20-xsk-b3</code>：AF_XDP 複製完後歸還原 buffer，<code>mem_type=2</code>（<code>MEM_TYPE_PAGE_POOL</code>）、<code>napi_direct=1</code>。', cite: ['Documentation/networking/page_pool.rst', 'The number of pools created **must** match the number of NAPI contexts'] })

.section('讓封包原路彈回去', {
  goal: '改好 MAC 位址的封包從收到它的網卡送出，不建 <code>sk_buff</code>。',
  problem: '<code>xdp_buff</code> 在 driver 的 stack 上，poll 函式一返回就沒了。送出是非同步的：硬體稍後才讀完 buffer。描述資訊要放哪裡才活得夠久，又不多配置？' })
.p('放在 buffer 自己的 headroom 裡。<code>xdp_buff</code> 轉成 <code>struct xdp_frame</code>：')
.code({ file: XDP_H, fn: 'struct xdp_frame *xdp_convert_buff_to_frame(struct xdp_buff *xdp)', focus: {
  zc: 'return xdp_convert_zc_to_xdp_frame(xdp);', top: { has: 'xdp_frame = xdp->data_hard_start;', refs: ['frm-fr'] }, mem: 'xdp_frame->mem_type = xdp->rxq->mem.type;' } })
.p('逐步看：<code>xdp_buff</code> 消失之後，還有誰記得封包在哪裡、該還給誰。')
.fig({ type: 'anim', id: 'frm', title: 'poll 返回後，描述資訊還留在 buffer 裡',
  alt: 'xdp_buff 的內容抄進 buffer 最前面的 xdp_frame。poll 返回後 xdp_buff 消失，送出佇列靠 xdp_frame 找回 buffer，再依它記的種類還給 page pool',
  width: 390, height: 290, legend: '畫的是有送出佇列的網卡，不按比例，省略 zero-copy 的分支。灰色是已經消失。步驟 1 和 5 到 8 不在這個函式裡，所以沒有重點行。',
  code: { cite: 'include/net/xdp.h', lines: ['// xdp_convert_buff_to_frame()', 'xdp_frame = xdp->data_hard_start;', 'if (xdp_update_frame_from_buff(…) < 0)', '    return NULL;', 'xdp_frame->mem_type = …->mem.type;'],
    src: [[], null, 'if (unlikely(xdp_update_frame_from_buff(xdp, xdp_frame) < 0))', null, 'xdp_frame->mem_type = xdp->rxq->mem.type;'] },
  items: { tx: B(76, 48, 116, 40, '送出佇列'), so: B(76, 128, 136, 84), st: T(76, 100, 'poll 的 stack', { size: 13 }), xb: B(76, 138, 112, 44, 'xdp_buff', { tone: 'accent' }), nic: B(76, 232, 116, 40, '網卡'),
    bo: B(286, 110, 188, 200), bt: T(286, 22, '同一塊 buffer', { size: 13 }), fr: B(286, 62, 172, 44, 'xdp_frame', { tone: 'warn' }), hd: B(286, 84, 172, 88, 'headroom'), pkt: B(286, 166, 172, 64, '封包'), pool: B(286, 264, 172, 36, 'page pool') },
  edges: { xp: E('xb', 'pkt'), tf: E('tx', 'fr'), np: E('nic', 'pkt', '讀'), back: E('bo', 'pool') },
  hidden: ['fr', 'tf', 'np', 'back'],
  steps: [
    { say: '程式回傳 XDP_TX。記著封包在哪裡的只有 xdp_buff，它在 poll 的 stack 上。', hot: ['xb', 'xp'] },
    { say: '從 headroom 最前面劃出 xdp_frame，不另外配置記憶體。', line: 1, set: { hd: { y: 109, h: 38, label: '剩下的 headroom' } }, show: ['fr'], hot: ['fr'] },
    { say: '把封包的位置和長度抄進去。', line: 2, set: { fr: { sub: '位置、長度' } }, hot: ['fr'] },
    { say: '再抄「這塊記憶體是哪一種」，之後才知道還給誰。', line: 4, set: { fr: { sub: '位置、長度、記憶體種類' } }, hot: ['fr'] },
    { say: '送出佇列記下 xdp_frame 的位址，送完要靠它找回來。', show: ['tf'], hot: ['tx', 'tf'] },
    { say: 'poll 返回，stack 上的 xdp_buff 沒了。xdp_frame 還在。', set: { xb: { tone: 'mute' } }, hide: ['xp'], hot: ['xb'] },
    { say: '網卡可能到這時才來讀封包，所以 buffer 還不能還。', show: ['np'], hot: ['nic', 'np'] },
    { say: '送完，從佇列找回 xdp_frame，依它記的種類，把整塊 buffer 還給 page pool。', hide: ['np'], show: ['back'], hot: ['back', 'pool'] } ] })
.p('描述資訊跟著 buffer 走，所以 poll 返回後還找得到。headroom 扣掉 metadata 後小於 <code>sizeof(xdp_frame)</code> 時轉換失敗，回傳 NULL。driver 沒留夠 tailroom 時也會失敗，那是 driver 的 bug。')
.p('<code>rxq</code> 指標只在這次 NAPI 內有效，所以把記憶體種類抄一份進 frame。之後在任何 CPU 上都能歸還。')
.p('<code>veth</code> 把 frame 先收集起來，16 個一批交給對端：')
.code({ file: VETH, fn: 'static int veth_xdp_tx(struct veth_rq *rq, struct xdp_buff *xdp,', focus: { conv: 'struct xdp_frame *frame = xdp_convert_buff_to_frame(xdp);', full: 'if (unlikely(bq->count == VETH_XDP_TX_BULK_SIZE))', put: 'bq->q[bq->count++] = frame;' } })
.p('實體網卡沒有「對端」，要放進 TX queue。問題是 TX queue 也給一般送包用。<code>virtio_net</code> 的解法是開 XDP 時多要「CPU 數」個佇列，每顆 CPU 獨占一個。要不到時退回跟一般送包共用並上鎖：')
.code({ title: 'virtnet_xdp_set（節錄）', file: VIO, fn: 'static int virtnet_xdp_set(struct net_device *dev, struct bpf_prog *prog,', from: 'curr_qp = vi->curr_queue_pairs - vi->xdp_queue_pairs;', to: 'xdp_qp = 0;', toNear: 6118,
  focus: { q: 'xdp_qp = nr_cpu_ids;', warn: { has: 'netdev_warn_once(dev, "XDP request %i queues but max is %i.' } } })
.conclude('<b>手法：把非同步操作需要的描述資訊放進資料本身的閒置空間</b>，生命週期自動跟著 buffer。', { proof: 'QEMU 的單佇列 virtio 網卡掛 XDP 時印出 <code>XDP request 3 queues but max is 1. XDP_TX and XDP_REDIRECT will operate in a slower locked tx mode.</code>（2 個 CPU 加原本 1 個）。', cite: [VIO, 'Caller handle free/refcnt'] })

.section('讓 XDP_TX 的失敗看得見', {
  goal: '知道 veth 上 <code>XDP_TX</code> 什麼條件下才會真的送到。',
  problem: '程式回傳 <code>XDP_TX</code>，verifier 沒有意見，掛載也成功。封包卻可能一個都到不了。在哪裡丟的？' })
.p('<code>veth</code> 的「送出」是把 frame 放進對端的 ring，再叫醒對端的 NAPI。對端沒有 NAPI 就沒人收：')
.code({ file: VETH, fn: 'static int veth_xdp_xmit(struct net_device *dev, int n,', from: 'rcv_priv = netdev_priv(rcv);', to: 'goto out;', toNear: 549,
  focus: { napi: 'if (!rcu_access_pointer(rq->napi))', out: { has: 'goto out;', near: 549 } } })
.p('veth 只在兩種情況建 NAPI：掛了 XDP 程式，或開了 GRO。新建的 veth 兩者都沒有。這時回傳值是 <code>-ENXIO</code>，frame 被釋放，只增加 <code>xdp_tx_errors</code> 統計和 tracepoint。')
.aside('<p>同一個條件也決定裝置宣告的能力。<code>veth_set_xdp_features()</code> 只在對端有程式或要求了 GRO 時設 <code>NETDEV_XDP_ACT_NDO_XMIT</code>，而且要求對端的 TX 佇列數不多於本端的 RX 佇列數。</p>', { kind: 'deep' })
.conclude('在 veth 上用 <code>XDP_TX</code> 或 redirect，<b>接收端要掛一支 <code>XDP_PASS</code> 程式（或開 GRO）</b>。', { proof: '實測：對端沒程式時 <code>veth0 收到 0</code>，tracepoint <code>xdp_bulk_tx: sent=0 drops=1 err=-6</code> 出現 100 次；掛 PASS 後收到 100，<code>sent=1 err=0</code>。', cite: [VETH, 'val |= NETDEV_XDP_ACT_NDO_XMIT |'] })


.section('讓程式改變封包大小而不越界', {
  goal: '程式能加外層 header、剝掉 header 或截短封包，且不會蓋到 buffer 以外。',
  problem: '隧道封裝要在封包前面長出幾十個位元組。driver 保留的 headroom 有限，最前面之後還要放 <code>xdp_frame</code>。指標一移動，程式先前算好的位址又怎麼辦？' })
.p('<code>bpf_xdp_adjust_head()</code> 只移動 <code>data</code>，不搬封包：')
.code({ file: C.FILTER, fn: 'BPF_CALL_2(bpf_xdp_adjust_head, struct xdp_buff *, xdp, int, offset)', focus: {
  lim: 'void *xdp_frame_end = xdp->data_hard_start + sizeof(struct xdp_frame);', chk: 'if (unlikely(data < data_start ||', mv: 'memmove(xdp->data_meta + offset,', set: 'xdp->data = data;' } })
.p('負的 offset 是往前長。下限是 <code>data_hard_start</code> 加一個 <code>struct xdp_frame</code>，留給上一節的轉換用。metadata 要跟著搬。')
.p('用 256 bytes 的 headroom 算一次，看往前長多少會被擋下：')
.fig({ type: 'tree', id: 'grow', title: '256 bytes 的 headroom，程式只能往前長 216',
  alt: '最前面 40 bytes 留給 xdp_frame。往前長 50 bytes 可以；往前長 230 bytes 會踩到那 40 bytes，helper 回 -EINVAL',
  width: 390, height: 290, legend: '左邊是低位址，除了封包都按比例。假設沒有 metadata，有的話還要再扣掉它的長度。',
  items: { t1: L(12, 16, '一開始：256 ＝ 40 ＋ 216'), a1: bar(12, 52, 42, '40', 'warn'), b1: bar(54, 268, 42, '216', 'plain'), c1: bar(270, 378, 42, '封包', 'accent'),
    t2: L(12, 86, 'offset = −50：可以', { tone: 'ok' }), a2: bar(12, 52, 112, '40', 'warn'), b2: bar(54, 218, 112, '剩 166', 'plain'), n2: bar(220, 268, 112, '＋50', 'ok'), c2: bar(270, 378, 112, '封包', 'accent'),
    t3: L(12, 156, 'offset = −230：回 -EINVAL', { tone: 'red' }), a3: bar(12, 52, 182, '40', 'warn'), b3: bar(54, 268, 182, '216', 'plain'), c3: bar(270, 378, 182, '封包', 'accent'), n3: bar(38, 268, 214, '想要 230，多了 14', 'red'),
    r1: L(12, 252, '40 是 struct xdp_frame 的大小。'), r2: L(12, 274, '之後 XDP_TX 或 redirect 要寫在那裡。') },
  edges: {}, hot: ['n2', 'n3'] })
.p('檢查不過時 helper 只回錯誤，<code>data</code> 不動。尾端用 <code>bpf_xdp_adjust_tail()</code>：')
.code({ title: 'BPF_CALL_2(bpf_xdp_adjust_tail)（節錄）', file: C.FILTER, fn: 'BPF_CALL_2(bpf_xdp_adjust_tail, struct xdp_buff *, xdp, int, offset)', from: '/* Notice that xdp_data_hard_end have reserved some tailroom */', to: 'xdp->data_end = data_end;',
  focus: { hi: 'if (unlikely(data_end > data_hard_end))', lo: 'if (unlikely(data_end < xdp->data + ETH_HLEN))', zero: 'memset(xdp->data_end, 0, offset);' } })
.p('往後長出來的部分要清零。那塊記憶體可能留著別的封包或核心資料。兩個 helper 都保證至少剩一個 Ethernet header。')
.p('helper 回來後，程式先前取得的封包指標全部失效。verifier 知道哪些 helper 會改封包，要求重新讀 <code>ctx-&gt;data</code> 並重做邊界檢查。')
.conclude('headroom 與 tailroom 的保證，就是這兩個 helper 能成功的額度。失敗回 <code>-EINVAL</code>，程式要檢查。', { proof: '讀碼依據如上；lab 沒有量這兩個 helper。', cite: [C.FILTER, 'bool bpf_helper_changes_pkt_data(enum bpf_func_id func_id)'] })

.verify('<p><code>apps/ch20-lab/run.sh veth</code> 的 D 組：</p><pre>ch20 D XDP_TX 對端沒程式  程式看到 100，veth0 收到 0\nch20     trace xdp_bulk_tx: ifindex=3 action=TX sent=0 drops=1 err=-6\nch20 D XDP_TX 對端掛 PASS  程式看到 100，veth0 收到 100\nch20     trace xdp_bulk_tx: ifindex=3 action=TX sent=1 drops=0 err=0</pre><p>兩次程式都跑了 100 次。差別完全在接收端。除錯順序：先看程式有沒有跑（map 計數），再看 <code>events/xdp/</code> 底下的 tracepoint。</p><p><b>怎麼觀察。</b>出問題時依這個順序看：</p><ul><li>程式有沒有跑：自己放的 map 計數器。</li><li>程式回了什麼之後發生什麼事：<code>ethtool -S</code>。veth 有 <code>xdp_packets</code>、<code>xdp_drops</code>、<code>xdp_tx</code>、<code>xdp_tx_errors</code>、<code>xdp_redirect</code>。virtio_net 有 <code>xdp_drops</code>、<code>xdp_redirects</code>、<code>xdp_tx_drops</code>。名稱由各 driver 自訂，不能假設一樣。</li><li>異常動作和送出失敗：<code>events/xdp/xdp_exception</code> 和 <code>xdp_bulk_tx</code>。</li></ul><p><b>寫 driver 時的常見錯誤</b>：<code>XDP_TX</code> 轉 <code>xdp_frame</code> 失敗後沒歸還 buffer；把 <code>allow_direct=true</code> 用在不屬於目前 NAPI 的 pool；調整指標後仍用舊的 <code>len</code> 建 skb。</p>')
.next('<code>XDP_TX</code> 只能從原路回去。要送到別的裝置、別的 CPU 或 user space，需要 redirect。')
.emit();
