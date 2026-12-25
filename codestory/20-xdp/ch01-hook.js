'use strict';
const C = require('./_common');
const { r, XDP_H, DEV, VIO, XDPC } = C;

C.chapter(1)

.section('讓程式在協定 stack 碰到封包之前就看到它', {
  goal: '程式拿到封包的起點、終點和前後可用的空間，不多配置任何物件。',
  problem: 'Ch18 看到 driver 收包後要建 <code>sk_buff</code>。它有兩百多個位元組的欄位要初始化。丟棄攻擊封包時，這些工作全部白做。driver 手上其實只有一塊 buffer 和一個長度。要讓程式看封包，最少需要傳什麼？' })
.p('答案是 <code>struct xdp_buff</code>。它放在 driver 的 stack 上或 driver 的結構裡，只描述 buffer，不擁有任何東西：')
.code({ file: XDP_H, fn: 'struct xdp_buff {', focus: {
  data: { has: 'void *data;', refs: ['buf-pkt'] }, end: { has: 'void *data_end;', refs: ['buf-tail'] },
  meta: { has: 'void *data_meta;', refs: ['buf-meta'] }, hard: { has: 'void *data_hard_start;', refs: ['buf-head'] },
  rxq: 'struct xdp_rxq_info *rxq;', fsz: 'u32 frame_sz;' } })
.p('四個指標切出一塊 buffer。<code>rxq</code> 說明封包從哪個裝置的哪個接收佇列來，也記著這塊記憶體要用什麼方式歸還。<code>frame_sz</code> 是整塊 buffer 的大小。driver 用兩個 inline 函式填好它：')
.code({ file: XDP_H, fn: 'xdp_prepare_buff(struct xdp_buff *xdp, unsigned char *hard_start,', focus: {
  d: { has: 'unsigned char *data = hard_start + headroom;', refs: ['buf-head', 'buf-pkt'] },
  e: { has: 'xdp->data_end = data + data_len;', refs: ['buf-tail'] },
  m: { has: 'xdp->data_meta = meta_valid ? data : data + 1;', refs: ['buf-meta'] } } })
.p('<code>data_meta = data</code> 表示 metadata 區是空的。<code>data + 1</code> 是「這個 driver 不支援 metadata」的記號：<code>data_meta</code> 比 <code>data</code> 大。')
.p('下圖看每個指標切在哪一條分界，程式碰得到的是哪一段：')
.fig({ type: 'tree', id: 'buf', title: '四個指標切開同一塊 buffer',
  alt: '一塊 buffer 由低位址到高位址是 headroom、metadata、封包、tailroom、保留區。data_hard_start、data_meta、data、data_end 四個指標各指向一條分界，data_hard_end 是算出來的分界',
  width: 390, height: 332, legend: '上面是低位址，高度不按比例。data_hard_end 不是欄位，由 frame_sz 算出來。灰色那段程式碰不到。',
  items: {
    p1: { shape: 'text', x: 6, y: 24, label: 'data_hard_start', size: 14, anchor: 'start' }, k1: { shape: 'bar', x: 132, y: 24, w: 18, h: 2, tone: 'black' },
    head: { shape: 'box', x: 234, y: 52, w: 164, h: 54, label: 'headroom', sub: '往前加 header 用' },
    p2: { shape: 'text', x: 6, y: 82, label: 'data_meta', size: 14, anchor: 'start' }, k2: { shape: 'bar', x: 82, y: 82, w: 68, h: 2, tone: 'black' },
    meta: { shape: 'box', x: 234, y: 104, w: 164, h: 42, label: 'metadata', sub: '有的話也能讀寫', tone: 'accent' },
    p3: { shape: 'text', x: 6, y: 128, label: 'data', size: 14, anchor: 'start', tone: 'accent' }, k3: { shape: 'bar', x: 42, y: 128, w: 108, h: 2, tone: 'black' },
    pkt: { shape: 'box', x: 234, y: 164, w: 164, h: 68, label: '封包', sub: '程式直接讀寫', tone: 'accent' },
    p4: { shape: 'text', x: 6, y: 201, label: 'data_end', size: 14, anchor: 'start', tone: 'accent' }, k4: { shape: 'bar', x: 74, y: 201, w: 76, h: 2, tone: 'black' },
    tail: { shape: 'box', x: 234, y: 230, w: 164, h: 54, label: 'tailroom', sub: '往後加長用' },
    p5: { shape: 'text', x: 6, y: 260, label: 'data_hard_end', size: 14, anchor: 'start', tone: 'mute' }, k5: { shape: 'bar', x: 116, y: 260, w: 34, h: 2, tone: 'black' },
    sh: { shape: 'box', x: 234, y: 292, w: 164, h: 60, label: '保留區', sub: '留給 skb_shared_info', tone: 'mute' },
    fz: { shape: 'bar', x: 320, y: 173, w: 6, h: 298, tone: 'black' }, fl: { shape: 'text', x: 329, y: 173, label: 'frame_sz', size: 13, anchor: 'start' } },
  edges: {}, hot: [] })
.p('程式能直接讀寫的是 <code>data</code> 到 <code>data_end</code>；有 metadata 時，再加上 <code>data_meta</code> 到 <code>data</code> 那段。')
.p('尾端的保留區來自這個巨集。<code>XDP_PASS</code> 之後，<code>build_skb()</code> 另外配一個 <code>sk_buff</code>，讓它直接用這塊 buffer，不複製封包。<code>sk_buff</code> 的附屬資訊 <code>skb_shared_info</code> 要放在 buffer 尾端，所以程式碰不到那一段：')
.code({ file: XDP_H, fn: '#define xdp_data_hard_end(xdp)', end: 'SKB_DATA_ALIGN(sizeof(struct skb_shared_info)))' })
.aside('<p>程式看到的型別是 <code>struct xdp_md</code>，欄位是 32 bit 的 <code>data</code>、<code>data_end</code>。verifier 載入時把這些存取改寫成讀 <code>xdp_buff</code> 的 64 bit 指標。程式每次存取封包前要自己跟 <code>data_end</code> 比較，否則 verifier 拒絕載入。細節在 Ch21。</p>', { kind: 'deep' })
.conclude('XDP 的輸入是四個指標加一個佇列資訊，不含任何協定狀態。', { proof: 'B3 的 <code>p sizeof(struct xdp_buff)</code> 是 56 位元組。', cite: [XDP_H, 'struct xdp_buff {'] })

.section('用一個回傳值決定封包的去向', {
  goal: '程式回傳一個數字，driver 照著丟棄、放行、彈回或轉走。',
  problem: '程式本身不能呼叫 driver 的內部函式。它看完封包後要怎麼告訴 driver 下一步？錯誤的回傳值又該怎麼辦？' })
.p('回傳值有五個，定義在 UAPI header。這是跟使用者空間的約定，數字不能改：')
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
  problem: '上一節的 <code>switch</code> 是每個 driver 自己寫的。很多 driver 沒寫。開發和測試程式時，又希望在任何介面上都能跑。kernel 裡哪個位置是所有收到的封包都會經過的？' })
.p('是 <code>__netif_receive_skb_core()</code>。走到這裡時 <code>sk_buff</code> 已經建好。這就是 <b>generic XDP</b>：')
.code({ title: '__netif_receive_skb_core（節錄）', file: DEV, fn: 'static int __netif_receive_skb_core(struct sk_buff **pskb, bool pfmemalloc,', from: '__this_cpu_inc(softnet_data.processed);', to: 'if (eth_type_vlan(skb->protocol)) {',
  focus: { key: 'if (static_branch_unlikely(&generic_xdp_needed_key)) {', run: 'ret2 = do_xdp_generic(rcu_dereference(skb->dev->xdp_prog),' } })
.p('<code>static_branch_unlikely</code> 是 static key。沒有任何裝置掛 generic 程式時，這個分支在機器碼裡是一個 <code>nop</code>，不花判斷成本。位置在 VLAN 拆解和 packet socket 之前，所以程式看到的順序接近 native。')
.p('代價在這裡。XDP 保證程式有 256 位元組 headroom、封包是線性的。已經建好的 skb 不一定符合，只好補救：')
.code({ file: DEV, fn: 'static u32 netif_receive_generic_xdp(struct sk_buff **pskb,', from: 'mac_len = skb->data - skb_mac_header(skb);', to: 'act = bpf_prog_run_generic_xdp(*pskb, xdp, xdp_prog);',
  focus: { push: '__skb_push(skb, mac_len);', cond: 'if (skb_cloned(skb) || skb_is_nonlinear(skb) ||', cow: 'if (netif_skb_check_for_xdp(pskb, xdp_prog))' } })
.p('clone、非線性、headroom 不足，任何一項成立就要複製。所以 <b>generic XDP 的效能數字不能代表 XDP</b>。它用來開發、測試，或在沒有支援的網卡上湊合用。')
.p('下圖比較兩種模式：程式回 <code>XDP_DROP</code> 時，<code>sk_buff</code> 建好了沒有。')
.fig({ type: 'tree', id: 'modes', title: '同樣回 DROP，generic 已經付了建 sk_buff 的成本',
  alt: '左欄 native 依序是 driver 收到封包、XDP 程式、建 sk_buff、stack。右欄 generic 依序是 driver 收到封包、建 sk_buff、XDP 程式、stack 其餘部分',
  width: 390, height: 326, legend: '黃色是建 sk_buff 的成本。',
  items: {
    a: { shape: 'text', x: 96, y: 18, label: 'native', size: 15, tone: 'accent' },
    n1: { shape: 'box', x: 96, y: 58, w: 168, h: 40, label: 'driver 收到封包' },
    n2: { shape: 'box', x: 96, y: 130, w: 168, h: 48, label: 'XDP 程式', sub: 'DROP：還沒建 sk_buff', tone: 'accent' },
    n3: { shape: 'box', x: 96, y: 214, w: 168, h: 40, label: '建 sk_buff', tone: 'warn' },
    n4: { shape: 'box', x: 96, y: 292, w: 168, h: 40, label: 'stack' },
    b: { shape: 'text', x: 294, y: 18, label: 'generic', size: 15, tone: 'accent' },
    g1: { shape: 'box', x: 294, y: 58, w: 168, h: 40, label: 'driver 收到封包' },
    g2: { shape: 'box', x: 294, y: 130, w: 168, h: 40, label: '建 sk_buff', tone: 'warn' },
    g3: { shape: 'box', x: 294, y: 206, w: 168, h: 48, label: 'XDP 程式', sub: 'DROP：sk_buff 白建了', tone: 'accent' },
    g4: { shape: 'box', x: 294, y: 292, w: 168, h: 40, label: 'stack 其餘部分' } },
  edges: { e1: { from: 'n1', to: 'n2' }, e2: { from: 'n2', to: 'n3', label: 'PASS' }, e3: { from: 'n3', to: 'n4' },
    f1: { from: 'g1', to: 'g2' }, f2: { from: 'g2', to: 'g3' }, f3: { from: 'g3', to: 'g4', label: 'PASS' } }, hot: ['n2', 'g3'] })
.p('native 省下的就是黃色那一步。veth 是例外：從 stack 送進來的封包本來就是 skb，native 也省不到（第 2 回第 1 節）。')
.aside('<p>掛 generic 程式時，<code>generic_xdp_install()</code> 會關掉裝置的 LRO 和硬體 GRO。軟體 GRO 也會跳過這個裝置（<code>netif_elide_gro()</code>，見 Ch18 第 4 回），因為程式要看到原本的每一個封包。</p>', { kind: 'deep' })
.conclude('只有 native 模式在 <code>sk_buff</code> 之前執行。generic 模式跑在 stack 入口。', { proof: '<code>verify/ch20-hook-b3</code>：native 的呼叫鏈是 <code>veth_poll → … → veth_xdp_rcv_skb</code>；generic 是 <code>__netif_receive_skb_core → do_xdp_generic</code>。', cite: [[DEV, 'netif_disable_lro(dev);', 6621], ['include/linux/netdevice.h', 'if (!(dev->features & NETIF_F_GRO) || dev->xdp_prog)']] })

.section('讓程式能在收包中途被換掉', {
  goal: '掛上、換掉、拿掉程式時，不會有 poll 用到已釋放的程式。',
  problem: 'NAPI 迴圈在另一顆 CPU 上一直讀 <code>xdp_prog</code> 指標。使用者空間隨時可能換程式。每個封包拿鎖太貴。還有，使用者沒指定模式時，該選哪一個？' })
.p('模式由旗標決定。沒指定就看 driver 有沒有 <code>ndo_bpf</code>：')
.code({ file: DEV, fn: 'static enum bpf_xdp_mode dev_xdp_mode(struct net_device *dev, u32 flags)', focus: { drv: 'return XDP_MODE_DRV;', auto: 'return dev->netdev_ops->ndo_bpf ? XDP_MODE_DRV : XDP_MODE_SKB;' } })
.p('所以「掛成功」不代表是 native。要確認就明確給 <code>XDP_FLAGS_DRV_MODE</code>，driver 不支援時會回 <code>-EOPNOTSUPP</code>。native 和 generic 不能同時掛在一個裝置上：')
.code({ title: 'dev_xdp_install（節錄）', file: DEV, fn: 'static int dev_xdp_install(struct net_device *dev, enum bpf_xdp_mode mode,', from: 'if (!offload && dev_xdp_prog(dev, other_mode)) {', to: 'NL_SET_ERR_MSG(extack, "Native and generic XDP can\'t be active at the same time");' })
.p('讀的一方用 RCU（讀者和寬限期見 Ch10 第 2 回）。driver 在 poll 迴圈裡用 <code>rcu_dereference()</code> 拿程式指標。下面的註解說明：NAPI 在 softirq 裡跑，<code>local_bh_disable()</code> 已經提供 RCU 保護。<code>virtio_net</code> 仍然在外面包了 <code>rcu_read_lock()</code>：')
.code({ title: 'receive_small（節錄）', file: VIO, fn: 'static struct sk_buff *receive_small(struct net_device *dev,', from: 'rcu_read_lock();', to: 'rcu_read_unlock();', focus: { l: 'rcu_read_lock();', d: 'xdp_prog = rcu_dereference(rq->xdp_prog);' } })
.code({ file: XDP_H, fn: 'static __always_inline u32 bpf_prog_run_xdp(const struct bpf_prog *prog,', focus: { why: 'under local_bh_disable(), which provides the needed RCU protection', run: 'u32 act = __bpf_prog_run(prog, xdp, BPF_DISPATCHER_FUNC(xdp));' } })
.aside('<p>寫的一方拿 RTNL。<code>virtnet_xdp_set()</code> 掛上、換掉、拿掉程式時，都先暫停所有 RX queue。拿掉程式時，接著把每個 queue 的指標清成 NULL，再 <code>synchronize_net()</code> 等還在用舊指標的 RCU 讀者離開。</p><p><code>bpf_master_redirect_enabled_key</code> 那幾行處理 bonding：slave 回傳 <code>XDP_TX</code> 時改由 bond 決定從哪個 slave 送。</p>', { kind: 'deep' })
.conclude('<b>手法：讀側靠執行環境（softirq）提供 RCU 保護，寫側換指標後等一個寬限期。</b>', { proof: '<code>verify/ch20-hook-b3</code> 的呼叫鏈都在 <code>__napi_poll</code> 之下；<code>apps/ch20-lab</code> 在同一次開機裡掛、拿掉程式 7 次以上，沒有重開裝置。', cite: [VIO, 'synchronize_net();', 6137] })


.section('讓程式安全地讀和改封包內容', {
  goal: '程式在任何長度的封包上都不會讀到界外，改過的內容直接出現在網卡的 buffer 裡。',
  problem: '程式拿到的是裸指標。封包可能只有 14 位元組，也可能是偽造的。kernel 不能相信程式作者記得檢查。改 MAC 位址時又沒有複製品可改。' })
.p('每次解參考前，程式要自己比較 <code>data_end</code>。本章 lab 的共用函式就是這個形狀：')
.code({ file: 'apps/ch20-lab/xdp.bpf.c', fn: 'static __always_inline struct ethhdr *lab_frame(struct xdp_md *ctx)', to: 'return eth;', from: 'void *data = (void *)(long)ctx->data, *end', title: 'lab_frame（節錄）' })
.p('<code>(void *)(eth + 1) &gt; end</code> 是「整個 Ethernet header 放得下嗎」。拿掉這一行，程式載入時就被拒絕，不會等到執行期。<code>xdp_md</code> 的欄位是 32 位元，所以要先轉成 <code>long</code> 再轉指標。')
.p('下圖用同一個封包比三次，看為什麼前一次比過的不算數：')
.fig({ type: 'tree', id: 'bound', title: '讀得更遠，就要再跟 data_end 比一次',
  alt: '假設封包 60 bytes。第一次比 14，第二次比 34，都在 data_end 之前。IP header 自稱長 60 時要讀到 74，超過 data_end',
  width: 390, height: 300, legend: '長度按比例。20 和 60 是 IP header 的最短和最長長度。',
  items: {
    t0: { shape: 'text', x: 10, y: 18, label: '假設封包長 60 bytes', size: 14, anchor: 'start' }, te: { shape: 'text', x: 310, y: 18, label: 'data_end', size: 14, tone: 'accent' },
    end: { shape: 'vline', x: 310, y: 156, h: 250 },
    p: { shape: 'bar', x: 10, y: 46, w: 298, h: 26, label: '封包 60', tone: 'accent' },
    t1: { shape: 'text', x: 10, y: 84, label: '要讀 Ethernet header', size: 14, anchor: 'start' },
    n1: { shape: 'bar', x: 10, y: 110, w: 70, h: 26, label: '14', tone: 'ok' }, r1: { shape: 'text', x: 90, y: 110, label: '比 14：可以讀', size: 14, anchor: 'start' },
    t2: { shape: 'text', x: 10, y: 148, label: '再讀 IP header 的前 20', size: 14, anchor: 'start' },
    n2: { shape: 'bar', x: 10, y: 174, w: 170, h: 26, label: '14 + 20 = 34', tone: 'ok' }, r2: { shape: 'text', x: 190, y: 174, label: '比 34：可以讀', size: 14, anchor: 'start' },
    t3: { shape: 'text', x: 10, y: 212, label: '假設 IP header 自稱長 60', size: 14, anchor: 'start' },
    n3: { shape: 'bar', x: 10, y: 238, w: 298, h: 26, label: '14 + 60 = 74', tone: 'plain' }, x3: { shape: 'bar', x: 312, y: 238, w: 68, h: 26, label: '超出', tone: 'red' },
    r3: { shape: 'text', x: 10, y: 270, label: '比過 34 不算數，要用 74 再比', size: 14, anchor: 'start', tone: 'red' } },
  edges: {}, hot: ['x3'] })
.p('紅色是不能讀的部分。沒有先比 74 的程式，verifier 會拒絕載入，不會真的讀到界外。')
.p('改封包就是直接寫。<code>XDP_TX</code> 範例交換來源和目的 MAC：')
.code({ title: 'SEC("xdp") int xdp_tx（節錄）', file: 'apps/ch20-lab/xdp.bpf.c', fn: 'SEC("xdp") int xdp_tx(struct xdp_md *ctx)', from: 'if (!eth)', to: 'return XDP_TX;', focus: { sw: '__builtin_memcpy(eth->h_dest, eth->h_source, ETH_ALEN);', ret: 'return XDP_TX;' } })
.p('寫進去的就是 DMA 收到的那塊記憶體。沒有 <code>sk_buff</code>，也沒有 copy-on-write。')
.p('程式要留下紀錄時用 map。lab 用 <code>BPF_MAP_TYPE_PERCPU_ARRAY</code> 計數：每顆 CPU 寫自己的一份，不需要 atomic，使用者空間讀出後自己加總。')
.conclude('<b>常見錯誤</b>：只檢查一次固定長度，之後用變動的 offset 讀下一層 header。每一次用新的 offset 都要重新跟 <code>data_end</code> 比。', { proof: '<code>apps/ch20-lab/xdp.bpf.c</code> 的所有程式都經過這個檢查，並通過 B3 的 verifier 載入。', cite: ['apps/ch20-lab/xdp.bpf.c', 'if ((void *)(eth + 1) > end || eth->h_proto != bpf_htons(ETH_LAB))'] })

.verify('<p><code>apps/ch20-lab/run.sh veth</code> 建兩對 veth。<code>veth0</code> 送 100 個實驗封包（ethertype <code>0x88b5</code>），看 <code>veth1</code> 收到幾個：</p><pre>ch20 A 沒掛程式        veth1 收到 100\nch20 B native DROP     程式看到 100，veth1 收到 0\nch20 C generic DROP    程式看到 100，veth1 收到 0</pre><p><code>verify/run.sh ch20-hook-b3</code> 顯示兩個模式停在不同位置，而且進來的 skb headroom 都只有 16：</p><pre>ch20 native: veth_xdp_rcv_skb &lt;- veth_xdp_rcv &lt;- veth_poll &lt;- __napi_poll\nch20 native 進來的 skb headroom=16 XDP_PACKET_HEADROOM=256\nch20 generic: do_xdp_generic &lt;- __netif_receive_skb_core &lt;- __netif_receive_skb_one_core</pre><p>行為相同（都丟掉），位置不同。headroom 16 的後果是下一回的主題。</p>')
.next('程式要能改封包、彈回封包，driver 得先保證 buffer 的樣子。下回看 driver 為 XDP 多做了哪些事。')
.emit();
