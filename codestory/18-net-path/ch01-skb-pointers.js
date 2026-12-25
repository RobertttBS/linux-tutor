'use strict';
const { P, r, series } = require('./_common.js');
const H = 'include/linux/skbuff.h';
const C = 'net/core/skbuff.c';

P.chapter({ series, n: 1 })

.section('把描述封包的資料和封包本身分開', {
  goal: '一個封包由兩塊記憶體組成：一塊描述它，一塊裝位元組。兩塊可以各自配置、各自共用。',
  problem: '課本把封包畫成一個陣列。可是核心要記的東西很多：屬於哪張網卡、哪個 socket、checksum 驗了沒、排在哪條佇列。這些如果和資料放在一起，資料一被共用，這些欄位也得一起共用。' })
.p('Linux 用兩塊。描述用的那塊是 <code>struct sk_buff</code>（大家叫它 skb）。它有幾百個欄位和旗標，這裡只看跟位置和長度有關的幾個：')
.code({ file: H, fn: 'struct sk_buff {', from: 'unsigned int		len,', to: '__u16			mac_len,', title: 'struct sk_buff（長度欄位）',
  focus: { len: 'unsigned int		len,', dlen: 'data_len;' } })
.code({ file: H, fn: 'struct sk_buff {', from: '/* These elements must be at the end, see alloc_skb() for details.  */', to: 'refcount_t		users;', title: 'struct sk_buff（指向資料的欄位）',
  focus: { tail: 'sk_buff_data_t		tail;', end: 'sk_buff_data_t		end;', head: { has: 'unsigned char		*head,', refs: ['b-head'] }, data: { has: '*data;', refs: ['b-data'] } } })
.p(`<code>head</code> 和 <code>end</code> 框住整塊緩衝區，配好之後不動。<code>data</code> 和 <code>tail</code> 框住<b>目前有效的資料</b>，會一直移。在 64 位元的機器上，<code>tail</code> 和 <code>end</code> 不是指標，是<b>相對 <code>head</code> 的偏移</b>。所以在 GDB 裡要算 <code>head + tail</code> 才是位址。`)
.p('配置時，描述塊從專用的 slab cache 拿，資料塊用 <code>kmalloc</code> 或 page fragment 拿。資料塊的<b>最尾端</b>留給另一個結構 <code>struct skb_shared_info</code>（下一回的主角）：')
.code({ file: C, fn: 'struct sk_buff *__alloc_skb(', from: 'data = kmalloc_reserve(&size, gfp_mask, node, skb);', to: '__finalize_skb_around(skb, data, size);',
  focus: { d: 'data = kmalloc_reserve(&size, gfp_mask, node, skb);', f: '__finalize_skb_around(skb, data, size);' } })
.fig({ type: 'memory', id: 'two', title: '一個 skb 佔的兩塊記憶體（下面那塊）', regions: [
    { id: 'b-hr', label: 'headroom', sub: '前面的空位', w: 3, cls: 'head' },
    { id: 'b-pkt', label: '有效資料', sub: 'data 到 tail', w: 6, cls: 'data' },
    { id: 'b-tr', label: 'tailroom', sub: '後面的空位', w: 3, cls: 'tail' },
    { id: 'b-si', label: 'skb_shared_info', sub: '320 B', w: 3, cls: 'meta' } ],
  ptrs: [ { id: 'b-head', label: 'head', at: 'b-hr' }, { id: 'b-data', label: 'data', at: 'b-pkt' }, { id: 'b-tail', label: 'head + tail', at: 'b-tr', side: 'top' }, { id: 'b-end', label: 'head + end', at: 'b-si', side: 'top' } ],
  caption: '寬度只是示意。struct sk_buff 本身在另一塊記憶體，用 head、data、tail、end 指向這裡。' })
.conclude('描述和資料分開放。<b>手法：把「常改的描述」和「可能被很多人看的內容」放在不同物件。</b>',
  { proof: 'GDB 量到 <code>sizeof(struct sk_buff)=224</code>、<code>sizeof(struct skb_shared_info)=320</code>（B3）。' })

.section('在前面留空位，讓送出時加 header 只是移指標', {
  goal: 'TCP、IP、Ethernet 依序在資料前面加 header，已經寫好的位元組一個都不搬。',
  problem: '送出時資料先有，header 後加，而且要加在<b>前面</b>。陣列不能往前長。除非一開始就把資料放在中間。' })
.p('先把起點往後退。<code>skb_reserve()</code> 只改兩個數字，而且只能用在還是空的 skb 上：')
.code({ file: H, fn: 'static inline void skb_reserve(struct sk_buff *skb, int len)', focus: { d: 'skb->data += len;', t: 'skb->tail += len;' } })
.p('TCP 配置送出用的 skb 時，一次留足所有下層 header 的空間：')
.code({ file: 'net/ipv4/tcp.c', fn: 'struct sk_buff *tcp_stream_alloc_skb(', from: 'if (likely(mem_scheduled)) {', to: 'skb_reserve(skb, MAX_TCP_HEADER);', title: 'tcp_stream_alloc_skb()（節錄）', focus: { r: 'skb_reserve(skb, MAX_TCP_HEADER);' } })
.p('之後資料用 <code>skb_put()</code> 接在尾端，header 用 <code>skb_push()</code> 加在前面。兩個函式是一對鏡像：')
.code({ file: C, fn: 'void *skb_put(struct sk_buff *skb, unsigned int len)', focus: { lin: 'SKB_LINEAR_ASSERT(skb);', t: 'skb->tail += len;', over: 'skb_over_panic(skb, len, __builtin_return_address(0));' } })
.code({ file: C, fn: 'void *skb_push(struct sk_buff *skb, unsigned int len)', focus: { d: { has: 'skb->data -= len;', state: 'tx:tcp' }, l: 'skb->len  += len;', under: 'skb_under_panic(skb, len, __builtin_return_address(0));' } })
.p('超出緩衝區不是回傳錯誤，是 <b>panic</b>。空間夠不夠要由呼叫者事先保證。')
.fig({ type: 'memory', id: 'tx', title: '送出一段資料：data 一路往前移', states: [
  { name: 'data', note: 'skb_reserve 之後放進 payload。', regions: [ { id: 't-hr', label: 'headroom', w: 8, cls: 'head' }, { id: 't-pl', label: 'payload', w: 6, cls: 'data' }, { id: 't-tr', label: 'tailroom', w: 3, cls: 'tail' } ], ptrs: [ { id: 't-d', label: 'data', at: 't-pl' } ] },
  { name: 'tcp', note: 'TCP：data 往前移，寫 TCP header。', regions: [ { id: 't-hr', label: 'headroom', w: 6, cls: 'head' }, { id: 't-th', label: 'TCP', w: 2, cls: 'hot' }, { id: 't-pl', label: 'payload', w: 6, cls: 'data' }, { id: 't-tr', label: 'tailroom', w: 3, cls: 'tail' } ], ptrs: [ { id: 't-d', label: 'data', at: 't-th' } ] },
  { name: 'eth', note: 'IP 和 Ethernet 各做一次同樣的事。payload 從頭到尾沒有動。', regions: [ { id: 't-hr', label: 'headroom', w: 3, cls: 'head' }, { id: 't-eh', label: 'ETH', w: 1.5, cls: 'hot' }, { id: 't-ih', label: 'IP', w: 1.5, cls: 'hot' }, { id: 't-th', label: 'TCP', w: 2, cls: 'meta' }, { id: 't-pl', label: 'payload', w: 6, cls: 'data' }, { id: 't-tr', label: 'tailroom', w: 3, cls: 'tail' } ], ptrs: [ { id: 't-d', label: 'data', at: 't-eh' } ] } ] })
.p('Ethernet header 常常是從一份事先組好的範本整段複製進 headroom，再移指標：')
.code({ file: 'include/net/neighbour.h', fn: 'static inline int neigh_hh_output(', from: 'if (WARN_ON_ONCE(skb_headroom(skb) < hh_alen)) {', to: 'return dev_queue_xmit(skb);',
  focus: { chk: 'if (WARN_ON_ONCE(skb_headroom(skb) < hh_alen)) {', p: '__skb_push(skb, hh_len);', x: 'return dev_queue_xmit(skb);' } })
.aside('<p><code>skb_put</code>、<code>skb_push</code> 前面加兩個底線的版本（<code>__skb_push</code>）不檢查邊界。上面這段自己先用 <code>skb_headroom()</code> 檢查過，才敢用。自己寫的程式沒有先檢查，就用不帶底線的版本。</p>', { kind: 'deep' })
.conclude('加 header 是 <code>data -= n; len += n;</code>。<b>手法：配置時就替之後的層預留空間，之後的操作就不會失敗、也不用複製。</b>',
  { proof: 'GDB 停在第一個送出的封包：<code>__dev_queue_xmit</code> 看到 <code>data - head = 18</code>、<code>len = 590</code>、<code>tail = 608</code>。18 + 590 = 608。' })

.section('收的時候剝 header 也只移指標', {
  goal: '每一層看到的 <code>data</code> 都剛好指向自己的 header，前面的層讀過的 header 還找得回來。',
  problem: '收包時順序相反：Ethernet 先讀，再來 IP，再來 TCP 或 UDP。每一層讀完，下一層要從後面開始。可是防火牆、socket 回報來源位址時，又要回頭讀前面的 header。' })
.p('driver 把收到的 skb 交上來之前，呼叫 <code>eth_type_trans()</code>。它記下 MAC header 的位置，再把 <code>data</code> 往後移過去：')
.code({ file: 'net/ethernet/eth.c', fn: '__be16 eth_type_trans(struct sk_buff *skb, struct net_device *dev)', from: 'skb->dev = dev;', to: 'eth_skb_pkt_type(skb, dev);',
  focus: { rec: 'skb_reset_mac_header(skb);', pull: { has: 'eth = eth_skb_pull_mac(skb);', state: 'rx:ip' } } })
.p('<code>skb_reset_mac_header()</code> 把「現在的 <code>data</code>」存進 <code>skb-&gt;mac_header</code>。同樣的欄位還有 <code>network_header</code>、<code>transport_header</code>。它們存偏移，不受 <code>data</code> 移動影響。')
.p('剝掉 header 的基本動作叫 pull：')
.code({ file: H, fn: 'static __always_inline void *__skb_pull(struct sk_buff *skb, unsigned int len)', focus: { l: 'skb->len -= len;', bug: 'BUG();', d: 'return skb->data += len;' } })
.p('IP 層要把封包交給 TCP、UDP、ICMP 之前，就用它跳過 IP header：')
.code({ file: 'net/ipv4/ip_input.c', fn: 'static int ip_local_deliver_finish(', from: '__skb_pull(skb, skb_network_header_len(skb));', to: 'ip_protocol_deliver_rcu(net, skb, ip_hdr(skb)->protocol);',
  focus: { p: { has: '__skb_pull(skb, skb_network_header_len(skb));', state: 'rx:l4' }, h: 'ip_protocol_deliver_rcu(net, skb, ip_hdr(skb)->protocol);' } })
.p('注意下一行的 <code>ip_hdr(skb)</code>：IP header 已經剝掉了，還是讀得到。因為它讀的是 <code>head + network_header</code>，不是 <code>data</code>。')
.fig({ type: 'memory', id: 'rx', title: '收一個封包：data 一路往後移', states: [
  { name: 'eth', note: 'driver 剛建好 skb：data 指向 Ethernet header。', regions: [ { id: 'x-hr', label: 'headroom', w: 3, cls: 'head' }, { id: 'x-eh', label: 'ETH', w: 1.5, cls: 'hot' }, { id: 'x-ih', label: 'IP', w: 1.5, cls: 'meta' }, { id: 'x-th', label: 'UDP', w: 1.5, cls: 'meta' }, { id: 'x-pl', label: 'payload', w: 6, cls: 'data' } ], ptrs: [ { id: 'x-d', label: 'data', at: 'x-eh' } ] },
  { name: 'ip', note: 'eth_type_trans 之後：mac_header 記住原處。', regions: [ { id: 'x-hr', label: 'headroom', w: 3, cls: 'head' }, { id: 'x-eh', label: 'ETH', w: 1.5, cls: 'dim' }, { id: 'x-ih', label: 'IP', w: 1.5, cls: 'hot' }, { id: 'x-th', label: 'UDP', w: 1.5, cls: 'meta' }, { id: 'x-pl', label: 'payload', w: 6, cls: 'data' } ], ptrs: [ { id: 'x-d', label: 'data', at: 'x-ih' }, { id: 'x-m', label: 'mac_header', at: 'x-eh', side: 'top' } ] },
  { name: 'l4', note: '交給傳輸層：network_header 記住 IP header。', regions: [ { id: 'x-hr', label: 'headroom', w: 3, cls: 'head' }, { id: 'x-eh', label: 'ETH', w: 1.5, cls: 'dim' }, { id: 'x-ih', label: 'IP', w: 1.5, cls: 'dim' }, { id: 'x-th', label: 'UDP', w: 1.5, cls: 'hot' }, { id: 'x-pl', label: 'payload', w: 6, cls: 'data' } ], ptrs: [ { id: 'x-d', label: 'data', at: 'x-th' }, { id: 'x-n', label: 'network_header', at: 'x-ih', side: 'top' } ] } ] })
.conclude('每層只移 <code>data</code>，並把自己 header 的偏移記下來。<b>手法：移動游標之前先記書籤，之後任何一層都能回頭看。</b>',
  { proof: '同一個收到的封包：<code>mac_header = 12</code>、<code>network_header = 26</code>、<code>data - head = 26</code>、<code>len = 576</code>。26 − 12 = 14，正好是 Ethernet header。到 <code>ip_list_rcv</code> 時是同一個 skb。' })

.section('讀 header 之前先確認它在可直接讀的那一段', {
  goal: '解析任何 header 之前，保證那幾個位元組可以用指標直接讀。',
  problem: '封包的後段可能不在 <code>head</code> 到 <code>end</code> 這塊裡，而是掛在別的 page 上（下一回）。<code>len</code> 夠長，不代表 <code>data</code> 後面那麼多位元組可以直接解參考。' })
.p('<code>len</code> 是整個封包的長度。<code>data_len</code> 是掛在外面的部分。兩者相減叫 <code>skb_headlen()</code>，也就是<b>線性區</b>裡的長度。解析前呼叫 <code>pskb_may_pull()</code>：')
.code({ file: H, fn: 'pskb_may_pull_reason(struct sk_buff *skb, unsigned int len)', focus: {
    m: 'skb_might_realloc(skb);', fast: 'if (likely(len <= skb_headlen(skb)))', short: 'return SKB_DROP_REASON_PKT_TOO_SMALL;', slow: 'if (unlikely(!__pskb_pull_tail(skb, len - skb_headlen(skb))))' } })
.p('三種結果。線性區夠長：什麼都不做。整個封包都不夠長：丟掉。總長夠但線性區不夠：<code>__pskb_pull_tail()</code> 把缺的位元組<b>複製進線性區</b>。')
.p('第三種情況可能配置一塊新的緩衝區。原本指向舊緩衝區的指標就全部失效：')
.code({ file: C, fn: 'void *__pskb_pull_tail(struct sk_buff *skb, int delta)', from: 'int i, k, eat = (skb->tail + delta) - skb->end;', to: 'BUG_ON(skb_copy_bits(skb, skb_headlen(skb),', focus: {
    need: 'if (eat > 0 || skb_cloned(skb)) {', grow: 'if (pskb_expand_head(skb, 0, eat > 0 ? eat + 128 : 0,' } })
.aside('<p><code>skb_might_realloc()</code> 在開了 <code>CONFIG_FAIL_SKB_REALLOC</code>（錯誤注入）的 kernel 上，可以讓呼叫時故意把緩衝區搬家，讓「忘了重抓指標」的 bug 立刻出現。</p>', { kind: 'deep' })
.conclude('<b>常見錯法：先取 <code>iph = ip_hdr(skb)</code>，再呼叫 <code>pskb_may_pull()</code>，然後繼續用舊的 <code>iph</code>。</b>呼叫之後要重新取指標。',
  { proof: '原始碼裡 <code>__pskb_pull_tail()</code> 在線性區放不下、或 skb 是 cloned 時呼叫 <code>pskb_expand_head()</code> 換緩衝區。下一回的實驗會看到它把 frag 裡的位元組搬進線性區。', cite: ['net/core/skbuff.c', 'if (eat > 0 || skb_cloned(skb)) {'] })

.section('讓收包緩衝區直接變成 skb 的資料', {
  goal: '大一點的封包從網卡進來後不必再複製一次。',
  problem: '網卡把封包 DMA 到 driver 事先放好的緩衝區。如果再 <code>alloc_skb</code> 然後 <code>memcpy</code>，每個位元組多走一遍。可是很小的封包佔著一整塊大緩衝區又浪費。' })
.p('<code>virtio_net</code> 有零複製和複製兩條路，主要用長度分：')
.code({ file: 'drivers/net/virtio_net.c', fn: 'static struct sk_buff *page_to_skb(', from: 'if (!NET_IP_ALIGN && len > GOOD_COPY_LEN && tailroom >= shinfo_size) {', to: 'skb_put_data(skb, p, copy);', title: 'page_to_skb()（節錄）',
  skip: [['/* Big packets mode chains pages', 'give_pages(rq, page);']],
  focus: { big: 'if (!NET_IP_ALIGN && len > GOOD_COPY_LEN && tailroom >= shinfo_size) {', build: 'skb = virtnet_build_skb(buf, truesize, p - buf, len);', small: 'skb = napi_alloc_skb(&rq->napi, GOOD_COPY_LEN);', cp: 'skb_put_data(skb, p, copy);', hdr: 'copy = ETH_HLEN;' } })
.p('三種結果。一，超過 <code>GOOD_COPY_LEN</code>（128）而且尾端放得下 <code>skb_shared_info</code>：直接在原緩衝區上蓋一個 skb，零複製。否則配一個小的 skb，再看它的大小。二，整個封包放得進它的 tailroom：全部複製，緩衝區還回去重用。三，放不下：只複製 14 位元組的 Ethernet header，其餘留在原緩衝區掛成 frag。這塊緩衝區歸 skb 所有，不能歸還。')
.p(`蓋出來的 skb，headroom 只有 <code>p - buf</code> 這麼大。在我們量的這台上是 12 位元組，就是 virtio 自己放在封包前面的 header。要在這種封包前面加東西（轉送、封裝），headroom 不夠。所以 push 之前要先問：`, { cite: ['include/uapi/linux/virtio_net.h', '__virtio16 num_buffers;', 191] })
.code({ file: H, fn: 'static inline int __skb_cow(struct sk_buff *skb, unsigned int headroom,', focus: { need: 'if (headroom > skb_headroom(skb))', re: 'return pskb_expand_head(skb, ALIGN(delta, NET_SKB_PAD), 0,' } })
.p('<code>skb_cow()</code> 和 <code>skb_cow_head()</code> 都走這裡。空間不夠或緩衝區被共用時，換一塊新的。回傳值一定要檢查。IP 轉送就先呼叫 <code>skb_cow()</code> 才改 header。', { cite: ['net/ipv4/ip_forward.c', 'if (skb_cow(skb, LL_RESERVED_SPACE(rt->dst.dev)+rt->dst.header_len))'] })
.fig({ type: 'table', id: 'alloc', title: 'virtio_net 三種建法', cols: ['', '蓋在原緩衝區', '全部複製', '只複製 header'], rows: [
  { cells: ['條件', '超過 128 B 且 tailroom 夠', '放得進小 skb', '其他'] }, { cells: ['線性區', '收包緩衝區', '整個封包', 'Ethernet header'] }, { cells: ['其餘資料', '無', '無', '原緩衝區，掛 frag'] }, { cells: ['原緩衝區', '歸 skb', '歸還重用', '歸 skb'] } ],
  caption: '第一種還要求架構的 NET_IP_ALIGN 是 0，arm64 符合。表中第三欄是 mergeable 緩衝區的做法（這台用的）。' })
.conclude('<b>手法：能直接用就不複製，小的就複製。</b>門檻是一個常數，換到的是記憶體利用率。',
  { proof: 'GDB 量到收到的 576 位元組封包 <code>head_frag=1</code>、<code>mac_header=12</code>、<code>end=1216</code>、<code>data_len=0</code>：資料就在原本的 page fragment 裡。' })

.verify('<p>跑 <code>verify/run.sh ch18-skb-b3</code>。它在開機時讓 kernel 做一次 DHCP，停在路上的幾個函式：</p>' +
 '<pre>ch18 __dev_queue_xmit       head+data=18   headlen=590  len=590  data_len=0 tail=608 end=704\nch18 start_xmit             head+data=18   headlen=590  len=590  data_len=0 tail=608 end=704\nch18 gro_receive_skb        head+data=26   headlen=576  len=576  data_len=0 tail=602 end=1216\nch18 ip_list_rcv            head+data=26   headlen=576  len=576  data_len=0 tail=602 end=1216</pre>' +
 '<p>（第一欄的 <code>head+data</code> 其實是 <code>data - head</code>，也就是 headroom。省略了每行結尾的 <code>nr_frags=0</code>。）送出的兩行位置相同：qdisc 和 driver 沒有搬資料。收進來的兩行也相同：從 driver 到 IP 層是同一塊緩衝區。</p>')
.next('這一回的封包都是一整塊。可是送大檔案時資料散在很多 page 上，TCP 又要自己留一份等重傳。下回看資料怎麼分散、怎麼共用。')
.emit();
