'use strict';
const C = require('./_common');
const { r, XDP_H, DEV, VIO, XDPC } = C;

C.chapter(1)

.section('讓程式在協定堆疊碰到封包之前就看到它', {
  goal: '程式拿到封包的起點、終點和前後可用的空間，不多配置任何物件。',
  problem: 'Ch18 看到 driver 收包後要建 <code>sk_buff</code>。它有兩百多個位元組的欄位要初始化。丟棄攻擊封包時，這些工作全部白做。driver 手上其實只有一塊 buffer 和一個長度。要讓程式看封包，最少需要傳什麼？' })
.p('答案是 <code>struct xdp_buff</code>。它放在 driver 的 stack 上或 driver 的結構裡，只描述 buffer，不擁有任何東西：')
.code({ file: XDP_H, fn: 'struct xdp_buff {', focus: {
  data: { has: 'void *data;', refs: ['b-pkt'] }, end: { has: 'void *data_end;', refs: ['b-tail'] },
  meta: { has: 'void *data_meta;', refs: ['b-meta'] }, hard: { has: 'void *data_hard_start;', refs: ['b-head'] },
  rxq: 'struct xdp_rxq_info *rxq;', fsz: 'u32 frame_sz;' } })
.p('四個指標切出一塊 buffer。<code>rxq</code> 說明封包從哪個裝置的哪個接收佇列來，也記著這塊記憶體要用什麼方式歸還。<code>frame_sz</code> 是整塊 buffer 的大小。driver 用兩個 inline 函式填好它：')
.code({ file: XDP_H, fn: 'xdp_prepare_buff(struct xdp_buff *xdp, unsigned char *hard_start,', focus: {
  d: { has: 'unsigned char *data = hard_start + headroom;', refs: ['b-head', 'b-pkt'] },
  e: { has: 'xdp->data_end = data + data_len;', refs: ['b-tail'] },
  m: { has: 'xdp->data_meta = meta_valid ? data : data + 1;', refs: ['b-meta'] } } })
.p('<code>data_meta = data</code> 表示 metadata 區是空的。<code>data + 1</code> 是「這個 driver 不支援 metadata」的記號：<code>data_meta</code> 比 <code>data</code> 大。')
.fig({ type: 'memory', id: 'buf', title: '一塊收包 buffer 在 XDP 眼中的樣子', regions: [
    { id: 'b-head', label: 'headroom', sub: '要加 header 時用', w: 4, cls: 'head' },
    { id: 'b-meta', label: 'metadata', sub: '可為 0', w: 2, cls: 'meta' },
    { id: 'b-pkt', label: '封包', sub: '從 MAC header 開始', w: 6, cls: 'data' },
    { id: 'b-tail', label: 'tailroom', w: 3, cls: 'tail' },
    { id: 'b-sh', label: 'skb_shared_info', sub: '保留區', w: 3, cls: 'info' } ],
  ptrs: [ { id: 'p-hs', label: 'data_hard_start', at: 'b-head' }, { id: 'p-dm', label: 'data_meta', at: 'b-meta', side: 'top' },
    { id: 'p-d', label: 'data', at: 'b-pkt' }, { id: 'p-de', label: 'data_end', at: 'b-tail', side: 'top' }, { id: 'p-he', label: 'data_hard_end', at: 'b-sh' } ],
  spans: [ { id: 's-fr', label: 'frame_sz', from: 'b-head', to: 'b-sh', side: 'bottom' } ],
  caption: 'data_hard_end 不是欄位，是由 frame_sz 算出來的。保留區讓這塊 buffer 之後能原地變成 sk_buff。' })
.p('尾端的保留區來自這個巨集。<code>XDP_PASS</code> 之後要用 <code>build_skb()</code> 就地建 <code>sk_buff</code>，所以程式碰不到那一段：')
.code({ file: XDP_H, fn: '#define xdp_data_hard_end(xdp)', end: 'SKB_DATA_ALIGN(sizeof(struct skb_shared_info)))' })
.aside('<p>程式看到的型別是 <code>struct xdp_md</code>，欄位是 32 bit 的 <code>data</code>、<code>data_end</code>。verifier 載入時把這些存取改寫成讀 <code>xdp_buff</code> 的 64 bit 指標。程式每次存取封包前要自己跟 <code>data_end</code> 比較，否則 verifier 拒絕載入。細節在 Ch21。</p>', { kind: 'deep' })
.conclude('XDP 的輸入是四個指標加一個佇列資訊，不含任何協定狀態。', { proof: 'B3 的 <code>p sizeof(struct xdp_buff)</code> 是 56 位元組。', cite: [XDP_H, 'struct xdp_buff {'] })

.section('用一個回傳值決定封包的去向', {
  goal: '程式回傳一個數字，driver 照著丟棄、放行、彈回或轉走。',
  problem: '程式本身不能呼叫 driver 的內部函式。它看完封包後要怎麼告訴 driver 下一步？錯誤的回傳值又該怎麼辦？' })
.p('回傳值有五個，定義在 UAPI header。這是跟 user space 的約定，數字不能改：')
.code({ file: 'include/uapi/linux/bpf.h', fn: 'enum xdp_action {' })
.p('每個支援 XDP 的 driver 都自己寫一個 <code>switch</code>。這是 <code>virtio_net</code> 的版本：')
.code({ title: 'virtnet_xdp_handler（節錄）', file: VIO, fn: 'static int virtnet_xdp_handler(struct bpf_prog *xdp_prog, struct xdp_buff *xdp,', near: 1703, from: 'act = bpf_prog_run_xdp(xdp_prog, xdp);', to: 'return XDP_DROP;\n'.trim(), toNear: 1754,
  focus: { run: 'act = bpf_prog_run_xdp(xdp_prog, xdp);', pass: 'case XDP_PASS:', tx: 'case XDP_TX:', red: 'case XDP_REDIRECT:', ab: 'trace_xdp_exception(dev, xdp_prog, act);' } })
.fig({ type: 'table', id: 'act', title: '五個動作，driver 各做什麼', cols: ['回傳值', 'driver 做的事', 'buffer 的下場'], rows: [
  { cells: ['<code>XDP_DROP</code>', '什麼都不做', '立刻回收'], cls: 'bad' },
  { cells: ['<code>XDP_PASS</code>', '建 <code>sk_buff</code>，走一般路徑', '交給 stack'], cls: 'ok' },
  { cells: ['<code>XDP_TX</code>', '從收到的同一張網卡送出', '送完才回收'] },
  { cells: ['<code>XDP_REDIRECT</code>', '呼叫 <code>xdp_do_redirect()</code>', '由目標決定'] },
  { cells: ['<code>XDP_ABORTED</code> 或不認識的值', '記 tracepoint <code>xdp:xdp_exception</code>，丟棄', '立刻回收'], cls: 'bad' } ] })
.p('<code>XDP_ABORTED</code> 是 0。程式出錯的路徑容易回傳 0，所以它跟「故意丟棄」分開記錄。兩者都丟封包，只有前者觸發 tracepoint。<code>bpf_warn_invalid_xdp_action()</code> 只印一次警告。')
.conclude('<b>改 XDP driver 時的規則</b>：每條失敗路徑都要收回 buffer，而且要留下可觀察的紀錄（tracepoint 或統計）。', { proof: '實測 veth：掛回傳 <code>XDP_DROP</code> 的程式送 100 個，程式計數 100，對端 packet socket 收到 0。', cite: [C.VETH, 'case XDP_DROP:', 709] })

.section('讓沒有改過的 driver 也能掛 XDP', {
  goal: '任何網卡都能掛同一支程式，即使 driver 完全不認識 XDP。',
  problem: '上一節的 <code>switch</code> 是每個 driver 自己寫的。很多 driver 沒寫。開發和測試程式時，又希望在任何介面上都能跑。核心裡哪個位置是所有收到的封包都會經過的？' })
.p('是 <code>__netif_receive_skb_core()</code>。走到這裡時 <code>sk_buff</code> 已經建好。這就是 <b>generic XDP</b>：')
.code({ title: '__netif_receive_skb_core（節錄）', file: DEV, fn: 'static int __netif_receive_skb_core(struct sk_buff **pskb, bool pfmemalloc,', from: '__this_cpu_inc(softnet_data.processed);', to: 'if (eth_type_vlan(skb->protocol)) {',
  focus: { key: 'if (static_branch_unlikely(&generic_xdp_needed_key)) {', run: 'ret2 = do_xdp_generic(rcu_dereference(skb->dev->xdp_prog),' } })
.p('<code>static_branch_unlikely</code> 是 static key。沒有任何裝置掛 generic 程式時，這個分支在機器碼裡是一個 <code>nop</code>，不花判斷成本。位置在 VLAN 拆解和 packet socket 之前，所以程式看到的順序接近 native。')
.p('代價在這裡。XDP 保證程式有 256 位元組 headroom、封包是線性的。已經建好的 skb 不一定符合，只好補救：')
.code({ file: DEV, fn: 'static u32 netif_receive_generic_xdp(struct sk_buff **pskb,', from: 'mac_len = skb->data - skb_mac_header(skb);', to: 'act = bpf_prog_run_generic_xdp(*pskb, xdp, xdp_prog);',
  focus: { push: '__skb_push(skb, mac_len);', cond: 'if (skb_cloned(skb) || skb_is_nonlinear(skb) ||', cow: 'if (netif_skb_check_for_xdp(pskb, xdp_prog))' } })
.p('clone、非線性、headroom 不足，任何一項成立就要複製。所以 <b>generic XDP 的效能數字不能代表 XDP</b>。它用來開發、測試，或在沒有支援的網卡上湊合用。')
.fig({ type: 'flow', id: 'modes', title: '兩個掛點', nodes: [
    { id: 'm-drv', label: 'driver 收包迴圈', sub: 'NAPI poll', kind: 'code', col: 1, row: 1 },
    { id: 'm-nat', label: 'native XDP', sub: '看 xdp_buff', kind: 'hook', col: 1, row: 2 },
    { id: 'm-skb', label: '建 sk_buff、GRO', kind: 'code', col: 1, row: 3 },
    { id: 'm-core', label: 'stack 入口', sub: '收包核心函式', kind: 'code', col: 2, row: 3 },
    { id: 'm-gen', label: 'generic XDP', sub: '看 skb 包出來的 xdp_buff', kind: 'hook', col: 2, row: 2 },
    { id: 'm-up', label: 'tc、IP、socket', kind: 'stack', col: 3, row: 3 } ],
  edges: [ { from: 'm-drv', to: 'm-nat', kind: 'call' }, { from: 'm-nat', to: 'm-skb', kind: 'pass', label: 'PASS' },
    { from: 'm-skb', to: 'm-core', kind: 'data' }, { from: 'm-core', to: 'm-gen', kind: 'call' }, { from: 'm-core', to: 'm-up', kind: 'pass' } ] })
.aside('<p>掛 generic 程式時，<code>generic_xdp_install()</code> 會關掉裝置的 LRO 和硬體 GRO。軟體 GRO 仍在它之前，所以併包後的大 skb 可能走到上面的複製路徑。</p>', { kind: 'deep' })
.conclude('只有 native 模式在 <code>sk_buff</code> 之前執行。generic 模式跑在 stack 入口。', { proof: '<code>verify/ch20-hook-b3</code>：native 的呼叫鏈是 <code>veth_poll → … → veth_xdp_rcv_skb</code>；generic 是 <code>__netif_receive_skb_core → do_xdp_generic</code>。', cite: [DEV, 'netif_disable_lro(dev);', 6621] })

.section('讓程式能在收包中途被換掉', {
  goal: '掛上、換掉、拿掉程式時，不用停止收包就不會用到已釋放的程式。',
  problem: 'NAPI 迴圈在另一顆 CPU 上一直讀 <code>xdp_prog</code> 指標。user space 隨時可能換程式。每個封包拿鎖太貴。還有，使用者沒指定模式時，該選哪一個？' })
.p('模式由旗標決定。沒指定就看 driver 有沒有 <code>ndo_bpf</code>：')
.code({ file: DEV, fn: 'static enum bpf_xdp_mode dev_xdp_mode(struct net_device *dev, u32 flags)', focus: { drv: 'return XDP_MODE_DRV;', auto: 'return dev->netdev_ops->ndo_bpf ? XDP_MODE_DRV : XDP_MODE_SKB;' } })
.p('所以「掛成功」不代表是 native。要確認就明確給 <code>XDP_FLAGS_DRV_MODE</code>，driver 不支援時會回 <code>-EOPNOTSUPP</code>。native 和 generic 不能同時掛在一個裝置上：')
.code({ title: 'dev_xdp_install（節錄）', file: DEV, fn: 'static int dev_xdp_install(struct net_device *dev, enum bpf_xdp_mode mode,', from: 'if (!offload && dev_xdp_prog(dev, other_mode)) {', to: 'NL_SET_ERR_MSG(extack, "Native and generic XDP can\'t be active at the same time");' })
.p('讀的一方用 RCU。driver 在 poll 迴圈裡用 <code>rcu_dereference()</code> 拿程式指標。下面的註解說明：NAPI 在 softirq 裡跑，<code>local_bh_disable()</code> 已經提供 RCU 保護。<code>virtio_net</code> 仍然在外面包了 <code>rcu_read_lock()</code>：')
.code({ title: 'receive_small（節錄）', file: VIO, fn: 'static struct sk_buff *receive_small(struct net_device *dev,', from: 'rcu_read_lock();', to: 'rcu_read_unlock();', focus: { l: 'rcu_read_lock();', d: 'xdp_prog = rcu_dereference(rq->xdp_prog);' } })
.code({ file: XDP_H, fn: 'static __always_inline u32 bpf_prog_run_xdp(const struct bpf_prog *prog,', focus: { why: 'under local_bh_disable(), which provides the needed RCU protection', run: 'u32 act = __bpf_prog_run(prog, xdp, BPF_DISPATCHER_FUNC(xdp));' } })
.aside('<p>寫的一方拿 RTNL。<code>virtnet_xdp_set()</code> 拿掉程式時先把每個 queue 的指標清成 NULL，再 <code>synchronize_net()</code> 等所有進行中的 poll 結束。換程式時它暫停所有 RX queue。</p><p><code>bpf_master_redirect_enabled_key</code> 那幾行處理 bonding：slave 回傳 <code>XDP_TX</code> 時改由 bond 決定從哪個 slave 送。</p>', { kind: 'deep' })
.conclude('<b>手法：讀側靠執行環境（softirq）提供 RCU 保護，寫側換指標後等一個 grace period。</b>', { proof: '<code>verify/ch20-hook-b3</code> 的呼叫鏈都在 <code>__napi_poll</code> 之下；<code>apps/ch20-lab</code> 在同一次開機裡掛、拿掉程式 7 次以上，沒有重開裝置。', cite: [VIO, 'synchronize_net();', 6137] })


.section('讓程式安全地讀和改封包內容', {
  goal: '程式在任何長度的封包上都不會讀到界外，改過的內容直接出現在網卡的 buffer 裡。',
  problem: '程式拿到的是裸指標。封包可能只有 14 位元組，也可能是偽造的。核心不能相信程式作者記得檢查。改 MAC 位址時又沒有複製品可改。' })
.p('每次解參考前，程式要自己比較 <code>data_end</code>。本章 lab 的共用函式就是這個形狀：')
.code({ file: 'apps/ch20-lab/xdp.bpf.c', fn: 'static __always_inline struct ethhdr *lab_frame(struct xdp_md *ctx)', to: 'return eth;', from: 'void *data = (void *)(long)ctx->data, *end', title: 'lab_frame（節錄）' })
.p('<code>(void *)(eth + 1) &gt; end</code> 是「整個 Ethernet header 放得下嗎」。拿掉這一行，程式載入時就被拒絕，不會等到執行期。<code>xdp_md</code> 的欄位是 32 位元，所以要先轉成 <code>long</code> 再轉指標。')
.p('改封包就是直接寫。<code>XDP_TX</code> 範例交換來源和目的 MAC：')
.code({ title: 'SEC("xdp") int xdp_tx（節錄）', file: 'apps/ch20-lab/xdp.bpf.c', fn: 'SEC("xdp") int xdp_tx(struct xdp_md *ctx)', from: 'if (!eth)', to: 'return XDP_TX;', focus: { sw: '__builtin_memcpy(eth->h_dest, eth->h_source, ETH_ALEN);', ret: 'return XDP_TX;' } })
.p('寫進去的就是 DMA 收到的那塊記憶體。沒有 <code>sk_buff</code>，也沒有 copy-on-write。')
.p('程式要留下紀錄時用 map。lab 用 <code>BPF_MAP_TYPE_PERCPU_ARRAY</code> 計數：每顆 CPU 寫自己的一份，不需要 atomic，user space 讀出後自己加總。')
.conclude('<b>常見錯誤</b>：只檢查一次固定長度，之後用變動的 offset 讀下一層 header。每一次用新的 offset 都要重新跟 <code>data_end</code> 比。', { proof: '<code>apps/ch20-lab/xdp.bpf.c</code> 的所有程式都經過這個檢查，並通過 B3 的 verifier 載入。', cite: ['apps/ch20-lab/xdp.bpf.c', 'if ((void *)(eth + 1) > end || eth->h_proto != bpf_htons(ETH_LAB))'] })

.verify('<p><code>apps/ch20-lab/run.sh veth</code> 建兩對 veth。<code>veth0</code> 送 100 個實驗封包（ethertype <code>0x88b5</code>），看 <code>veth1</code> 收到幾個：</p><pre>ch20 A 沒掛程式        veth1 收到 100\nch20 B native DROP     程式看到 100，veth1 收到 0\nch20 C generic DROP    程式看到 100，veth1 收到 0</pre><p><code>verify/run.sh ch20-hook-b3</code> 顯示兩個模式停在不同位置，而且進來的 skb headroom 都只有 16：</p><pre>ch20 native: veth_xdp_rcv_skb &lt;- veth_xdp_rcv &lt;- veth_poll &lt;- __napi_poll\nch20 native 進來的 skb headroom=16 XDP_PACKET_HEADROOM=256\nch20 generic: do_xdp_generic &lt;- __netif_receive_skb_core &lt;- __netif_receive_skb_one_core</pre><p>行為相同（都丟掉），位置不同。headroom 16 的後果是下一回的主題。</p>')
.next('程式要能改封包、彈回封包，driver 得先保證 buffer 的樣子。下回看 driver 為 XDP 多做了哪些事。')
.emit();
