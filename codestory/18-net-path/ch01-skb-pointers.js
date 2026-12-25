'use strict';
const { P, r, series } = require('./_common.js');
const H = 'include/linux/skbuff.h';
const C = 'net/core/skbuff.c';

P.chapter({ series, n: 1 })

.section('把描述封包的資料和封包本身分開', {
  goal: '一個封包由兩塊記憶體組成：一塊描述它，一塊裝位元組。兩塊可以各自配置、各自共用。',
  problem: '課本把封包畫成一個陣列。可是 kernel 要記的東西很多：屬於哪張網卡、哪個 socket、checksum 驗了沒、排在哪條佇列。這些如果和資料放在一起，資料一被共用，這些欄位也得一起共用。' })
.p('Linux 用兩塊。描述用的那塊是 <code>struct sk_buff</code>（大家叫它 skb）。它有約一百個欄位和旗標，這裡只看跟位置和長度有關的幾個：')
.code({ file: H, fn: 'struct sk_buff {', from: 'unsigned int		len,', to: '__u16			mac_len,', title: 'struct sk_buff（長度欄位）',
  focus: { len: 'unsigned int		len,', dlen: 'data_len;' } })
.code({ file: H, fn: 'struct sk_buff {', from: '/* These elements must be at the end, see alloc_skb() for details.  */', to: 'refcount_t		users;', title: 'struct sk_buff（指向資料的欄位）',
  focus: { tail: 'sk_buff_data_t		tail;', end: 'sk_buff_data_t		end;', head: { has: 'unsigned char		*head,', refs: ['two-head'] }, data: { has: '*data;', refs: ['two-data'] } } })
.p(`<code>head</code> 和 <code>end</code> 框住整塊緩衝區，配好之後不動。<code>data</code> 和 <code>tail</code> 框住<b>目前有效的資料</b>，會一直移。在 64 位元的機器上，<code>tail</code> 和 <code>end</code> 不是指標，是<b>相對 <code>head</code> 的偏移</b>。所以在 GDB 裡要算 <code>head + tail</code> 才是位址。`)
.p('配置時，描述塊從專用的 slab cache 拿，資料塊（圖上的緩衝區）用 <code>kmalloc</code> 或 page fragment 拿。資料塊的<b>最尾端</b>留給另一個結構 <code>struct skb_shared_info</code>（下一回的主角）：')
.code({ file: C, fn: 'struct sk_buff *__alloc_skb(', from: 'data = kmalloc_reserve(&size, gfp_mask, node, skb);', to: '__finalize_skb_around(skb, data, size);',
  focus: { d: 'data = kmalloc_reserve(&size, gfp_mask, node, skb);', f: '__finalize_skb_around(skb, data, size);' } })
.p('看左邊的四個位置各指到右邊那塊的哪一條邊界：')
.fig({ type: 'tree', id: 'two', title: '描述和資料是兩塊，四個位置框出兩段',
  alt: '左邊是 sk_buff 的 head、data、tail、end，右邊是緩衝區。head 和 end 框住可用的空間，data 和 tail 框住目前的有效資料，end 之後是 skb_shared_info',
  width: 390, height: 330, legend: '高度不按比例。tail 和 end 存的是距離 head 的偏移，箭頭畫的是換算後的位置。',
  items: {
    ts: { shape: 'text', x: 76, y: 16, size: 14, label: 'sk_buff（描述）' }, tb: { shape: 'text', x: 296, y: 16, size: 14, label: '緩衝區（資料）' },
    f: { shape: 'box', x: 76, y: 164, w: 132, h: 264 },
    head: { shape: 'box', x: 76, y: 62, w: 100, h: 40, label: 'head' }, data: { shape: 'box', x: 76, y: 126, w: 100, h: 40, label: 'data', tone: 'accent' },
    tail: { shape: 'box', x: 76, y: 194, w: 100, h: 40, label: 'tail', tone: 'accent' }, end: { shape: 'box', x: 76, y: 262, w: 100, h: 40, label: 'end' },
    hr: { shape: 'box', x: 296, y: 64, w: 160, h: 56, label: 'headroom', sub: '前面的空位', tone: 'mute' }, pkt: { shape: 'box', x: 296, y: 144, w: 160, h: 96, label: '有效資料', sub: '位元組在這裡', tone: 'accent' },
    tr: { shape: 'box', x: 296, y: 222, w: 160, h: 52, label: 'tailroom', sub: '後面的空位', tone: 'mute' }, si: { shape: 'box', x: 296, y: 280, w: 160, h: 56, label: 'skb_shared_info', sub: '320 B' },
    p1: { shape: 'circle', x: 206, y: 38, r: 5 }, p2: { shape: 'circle', x: 206, y: 96, r: 5, tone: 'accent' }, p3: { shape: 'circle', x: 206, y: 194, r: 5, tone: 'accent' }, p4: { shape: 'circle', x: 206, y: 252, r: 5 } },
  edges: { a: { from: 'head', to: 'p1' }, b: { from: 'data', to: 'p2' }, c: { from: 'tail', to: 'p3' }, d: { from: 'end', to: 'p4' } }, hot: ['pkt'] })
.p('<code>struct sk_buff</code> 只記位置，封包的位元組都在右邊那塊。')
.conclude('描述和資料分開放。<b>手法：把「常改的描述」和「可能被很多人看的內容」放在不同物件。</b>',
  { proof: 'GDB 量到 <code>sizeof(struct sk_buff)=224</code>、<code>sizeof(struct skb_shared_info)=320</code>（B3）。' })

.section('在前面留空位，讓送出時加 header 只是移指標', {
  goal: 'TCP、IP、Ethernet 依序在資料前面加 header，已經寫好的位元組一個都不搬。',
  problem: '送出時資料先有，header 後加，而且要加在<b>前面</b>。陣列不能往前長。除非一開始就把資料放在中間。' })
.p('先把起點往後退。<code>skb_reserve()</code> 只改兩個數字，而且只能用在還是空的 skb 上：')
.code({ file: H, fn: 'static inline void skb_reserve(struct sk_buff *skb, int len)', focus: { d: 'skb->data += len;', t: 'skb->tail += len;' } })
.p('TCP 配置送出用的 skb 時，一次留足所有下層 header 的空間：')
.code({ file: 'net/ipv4/tcp.c', fn: 'struct sk_buff *tcp_stream_alloc_skb(', from: 'if (likely(mem_scheduled)) {', to: 'skb_reserve(skb, MAX_TCP_HEADER);', title: 'tcp_stream_alloc_skb()（節錄）', focus: { r: 'skb_reserve(skb, MAX_TCP_HEADER);' } })
.p('之後每一層用 <code>skb_push()</code> 把 header 加在前面。要把資料接在尾端，用 <code>skb_put()</code>。兩個函式是一對鏡像。現在的 TCP 不用 <code>skb_put()</code> 放 payload，而是把它放在另外的 page 上（下一回）：')
.code({ file: C, fn: 'void *skb_put(struct sk_buff *skb, unsigned int len)', focus: { lin: 'SKB_LINEAR_ASSERT(skb);', t: 'skb->tail += len;', over: 'skb_over_panic(skb, len, __builtin_return_address(0));' } })
.code({ file: C, fn: 'void *skb_push(struct sk_buff *skb, unsigned int len)', focus: { d: { has: 'skb->data -= len;', refs: ['push-dl'] }, l: 'skb->len  += len;', under: 'skb_under_panic(skb, len, __builtin_return_address(0));' } })
.p('超出緩衝區不是回傳錯誤，是 <b>panic</b>。空間夠不夠要由呼叫者事先保證。')
.p('看 <code>data</code> 每一步往哪裡移，也看 payload 有沒有動：')
.fig({ type: 'anim', id: 'push', title: '加 header 只把 data 往前移，payload 不動',
  alt: '動畫：先把 data 和 tail 往後退留出 headroom，放進 payload，再依序往前加 TCP、IP、Ethernet header，payload 的位置從頭到尾沒變',
  width: 390, height: 196, legend: '寬度不按比例，TCP header 不帶 option。程式碼節錄自三個函式，省略 len 的加減。現在的 TCP 會把 payload 放在別的 page（第 2 回），這裡為了看位置畫在同一塊。',
  code: { cite: H, lines: ['/* skb_reserve() */', 'skb->data += len;', 'skb->tail += len;', '/* __skb_put() */', 'skb->tail += len;', '/* __skb_push() */', 'skb->data -= len;'],
    src: [[], null, null, [], null, [], null] },
  items: { fr: { shape: 'box', x: 195, y: 104, w: 374, h: 60 },
    tl: { shape: 'text', x: 28, y: 30, size: 14, label: 'tail' }, tv: { shape: 'vline', x: 12, y: 56, h: 28 },
    dl: { shape: 'text', x: 28, y: 176, size: 14, label: 'data', tone: 'accent' }, dv: { shape: 'vline', x: 12, y: 150, h: 28 },
    e: { shape: 'box', x: 74, y: 104, w: 48, h: 48, label: 'ETH', tone: 'ok' }, i: { shape: 'box', x: 126, y: 104, w: 48, h: 48, label: 'IP', tone: 'ok' }, t: { shape: 'box', x: 178, y: 104, w: 48, h: 48, label: 'TCP', tone: 'ok' },
    p: { shape: 'box', x: 262, y: 104, w: 112, h: 48, label: 'payload', tone: 'accent' } },
  edges: {}, hidden: ['e', 'i', 't', 'p'],
  steps: [
    { say: '剛配好的緩衝區是空的，data 和 tail 都在最前面。', hot: ['dl', 'tl'] },
    { say: '要在前面留空位，先把 data 往後退。', line: 1, set: { dv: { x: 204 }, dl: { x: 204 } }, hot: ['dl'] },
    { say: 'tail 也退到同一個位置。兩個又相等，表示還沒有資料，前面那段就是 headroom。', line: 2, set: { tv: { x: 204 }, tl: { x: 204 } }, hot: ['tl'] },
    { say: 'tail 往後移，讓出的地方放 payload。', line: 4, set: { tv: { x: 320 }, tl: { x: 320 } }, show: ['p'], hot: ['p', 'tl'] },
    { say: 'TCP 把 data 往前移 20，在空出來的地方寫 header。', line: 6, set: { dv: { x: 152 }, dl: { x: 152 } }, show: ['t'], hot: ['t', 'dl'] },
    { say: 'IP 做同樣的事，再往前 20。', line: 6, set: { dv: { x: 100 }, dl: { x: 100 } }, show: ['i'], hot: ['i', 'dl'] },
    { say: 'Ethernet 再往前 14。payload 一次都沒搬過，前面還剩一點空位。', line: 6, set: { dv: { x: 48 }, dl: { x: 48 } }, show: ['e'], hot: ['e', 'dl'] } ] })
.p('圖裡是前面加兩個底線的版本。<code>skb_put()</code>、<code>skb_push()</code> 做同樣的加減，只多了超出邊界就 panic 的檢查。')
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
  focus: { rec: 'skb_reset_mac_header(skb);', pull: { has: 'eth = eth_skb_pull_mac(skb);', refs: ['marks-m'] } } })
.p('<code>skb_reset_mac_header()</code> 把「現在的 <code>data</code>」存進 <code>skb-&gt;mac_header</code>。同樣的欄位還有 <code>network_header</code>、<code>transport_header</code>。它們存偏移，不受 <code>data</code> 移動影響。')
.p('剝掉 header 的基本動作叫 pull：')
.code({ file: H, fn: 'static __always_inline void *__skb_pull(struct sk_buff *skb, unsigned int len)', focus: { l: 'skb->len -= len;', bug: 'BUG();', d: 'return skb->data += len;' } })
.p('IP 層要把封包交給 TCP、UDP、ICMP 之前，就用它跳過 IP header：')
.code({ file: 'net/ipv4/ip_input.c', fn: 'static int ip_local_deliver_finish(', from: '__skb_pull(skb, skb_network_header_len(skb));', to: 'ip_protocol_deliver_rcu(net, skb, ip_hdr(skb)->protocol);',
  focus: { p: { has: '__skb_pull(skb, skb_network_header_len(skb));', refs: ['marks-d'] }, h: 'ip_protocol_deliver_rcu(net, skb, ip_hdr(skb)->protocol);' } })
.p('注意下一行的 <code>ip_hdr(skb)</code>：IP header 已經剝掉了，還是讀得到。因為它讀的是 <code>head + network_header</code>，不是 <code>data</code>。')
.p('下圖是 IP 層把封包交給 UDP 的那一刻，數字接著用本回實測的那個封包。看三個位置各指著哪個 header：')
.fig({ type: 'tree', id: 'marks', title: '剝掉的 header 還在原地，偏移就是書籤',
  alt: '交給 UDP 時 data 指著 UDP header，mac_header 是 12，仍指著 Ethernet header，network_header 是 26，仍指著 IP header',
  width: 390, height: 270, legend: '寬度不按比例，數字是距離 head 的位元組，灰色是 data 前面的部分。最前面 12 B 是 virtio 自己的 header。12 和 26 是實測，46 是 26 加上 IP header 的 20。',
  items: {
    h0: { shape: 'text', x: 10, y: 82, size: 14, label: '0' }, h1: { shape: 'text', x: 77, y: 82, size: 14, label: '12' }, h2: { shape: 'text', x: 139, y: 82, size: 14, label: '26' }, h3: { shape: 'text', x: 205, y: 82, size: 14, label: '46' }, h4: { shape: 'text', x: 273, y: 82, size: 14, label: '54' },
    v: { shape: 'box', x: 40, y: 120, w: 66, h: 48, label: 'virtio', tone: 'mute' }, e: { shape: 'box', x: 106, y: 120, w: 58, h: 48, label: 'ETH', tone: 'mute' }, i: { shape: 'box', x: 170, y: 120, w: 62, h: 48, label: 'IP', tone: 'mute' },
    u: { shape: 'box', x: 237, y: 120, w: 64, h: 48, label: 'UDP', tone: 'accent' }, p: { shape: 'box', x: 329, y: 120, w: 112, h: 48, label: 'payload', tone: 'accent' },
    m: { shape: 'box', x: 57, y: 206, w: 106, h: 44, label: 'mac_header', sub: '12' }, n: { shape: 'box', x: 189, y: 206, w: 138, h: 44, label: 'network_header', sub: '26' }, d: { shape: 'box', x: 205, y: 26, w: 104, h: 44, label: 'data', sub: '走到 46', tone: 'accent' },
    r: { shape: 'text', x: 195, y: 254, size: 14, label: 'ip_hdr() 讀 head + 26，和 data 走到哪裡無關' } },
  edges: { a: { from: 'm', to: 'e' }, b: { from: 'n', to: 'i' }, c: { from: 'd', to: 'h3' } }, hot: ['n', 'i'] })
.p('<code>data</code> 走過去了，兩個書籤沒有動，所以後面的層還讀得到前面的 header。')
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
.p('看換了緩衝區之後，你先前存下的 <code>iph</code> 指著哪一塊：')
.fig({ type: 'tree', id: 'stale', title: '緩衝區換了，先前存下的指標還指著舊的那塊',
  alt: 'pskb_may_pull 換了緩衝區之後，skb->head 指向新的，先前取得的 iph 還指著舊的那塊，舊的可能已經釋放',
  width: 390, height: 240, legend: '畫的是總長夠、線性區不夠，而且真的換了緩衝區的情況。灰色那塊不能再用。',
  items: {
    t1: { shape: 'text', x: 85, y: 16, size: 14, label: '指標' }, t2: { shape: 'text', x: 290, y: 16, size: 14, label: '記憶體' },
    iph: { shape: 'box', x: 85, y: 64, w: 150, h: 52, label: 'iph', sub: 'pull 之前取的', tone: 'red' }, old: { shape: 'box', x: 290, y: 64, w: 170, h: 60, label: '舊緩衝區', sub: '已釋放，或歸別人', tone: 'mute' },
    head: { shape: 'box', x: 85, y: 150, w: 150, h: 52, label: 'skb->head', sub: '已經改指新的', tone: 'ok' }, nw: { shape: 'box', x: 290, y: 150, w: 170, h: 60, label: '新緩衝區', sub: 'header 抄在這裡', tone: 'ok' },
    r: { shape: 'text', x: 195, y: 218, size: 14, label: 'pull 之後重新執行 iph = ip_hdr(skb)', tone: 'ok' } },
  edges: { a: { from: 'iph', to: 'old' }, b: { from: 'head', to: 'nw' } }, hot: ['iph'] })
.p('kernel 只更新 skb 裡的位置，不知道你另外存了 <code>iph</code>，所以要自己重取。')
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
