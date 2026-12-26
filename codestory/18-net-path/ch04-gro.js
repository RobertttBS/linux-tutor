'use strict';
const W = { href: '../../codeviz/18-net-path/packet.html', label: '逐步看：一個封包從中斷到 IP 層，每步的執行脈絡和 skb->data' };
const { P, r, series } = require('./_common.js');
const D = 'net/core/dev.c';
const G = 'net/core/gro.c';
const V = 'drivers/net/virtio_net.c';

P.chapter({ series, n: 4 })
.recall('上回的 <code>virtnet_poll</code> 一次從 ring 拿出十幾個封包。每個包成一個 skb 之後，交給 <code>napi_gro_receive()</code>。')

.section('讓同一條連線的封包先在底層相認', {
  goal: '新到的封包能很快找出「有沒有可以接上去的前一個封包」。',
  problem: '可能同時有很多連線的封包交錯到達。每來一個就跟所有暫存的封包逐欄比對，太貴。' })
.p('driver 交出 skb 的那一刻，<code>virtnet_receive_done()</code> 做完最後的整理：')
.code({ file: V, fn: 'static void virtnet_receive_done(struct virtnet_info *vi, struct receive_queue *rq,', near: 2529, from: 'skb_record_rx_queue(skb, vq2rxq(rq->vq));', to: 'napi_gro_receive(&rq->napi, skb);', title: 'virtnet_receive_done()（節錄）',
  focus: { q: 'skb_record_rx_queue(skb, vq2rxq(rq->vq));', p: 'skb->protocol = eth_type_trans(skb, dev);', g: 'napi_gro_receive(&rq->napi, skb);' } })
.p('每個 napi 有自己的暫存區 <code>gro_node</code>：8 個 bucket，用 skb 上<b>現成的</b> flow hash 選，每個 bucket 最多暫存 8 個 skb。GRO 不會自己算 hash。網卡沒給時值通常是 0，所有封包都進 bucket 0。本章 VM 的網卡就是這樣：<code>receive-hashing</code> 是 off（在 VM 裡用 <code>/nettool rxhash eth0 -</code> 查）。結果仍然正確，因為接下來會逐一比對 header，只是串列比較長，也比較早擠滿。', { cite: [[G, 'u32 bucket = skb_get_hash_raw(skb) & (GRO_HASH_BUCKETS - 1);'], [V, 'if (dev->features & NETIF_F_RXHASH && vi->has_rss_hash_report)']] })
.p('選好 bucket，先在裡面粗篩：')
.code({ file: G, fn: 'static void gro_list_prepare(const struct list_head *head,', from: 'list_for_each_entry(p, head, list) {', to: 'skb_mac_header(skb));', toNear: 402, title: 'gro_list_prepare()（節錄）',
  focus: { h: 'if (hash != skb_get_hash_raw(p)) {', dev: 'diffs = (unsigned long)p->dev ^ (unsigned long)skb->dev;', vlan: 'diffs |= p->vlan_all ^ skb->vlan_all;', mac: 'diffs |= compare_ether_header(skb_mac_header(p),' } })
.p('比的是「任何一項不同就一定不能併」的東西：hash、進來的裝置、ethertype、VLAN、MAC header。通過的標上 <code>same_flow</code>，細節留給上層比。')
.fig({ type: 'tree', id: 'gn', title: '每個 napi 一份暫存區，先選 bucket 再比對',
  alt: '新的 skb 用 hash 的最低 3 個位元選出 bucket 1，只和 bucket 1 裡暫存的 skb 比對。bucket 0 到 bucket 7 各自最多暫存 8 個',
  width: 390, height: 262, legend: '假設這個 skb 的 hash & 7 是 1。bucket 2 到 6 省略。poll 同一時間只有一個執行者，所以這些串列不需要鎖。',
  items: {
    n: { shape: 'box', x: 195, y: 32, w: 190, h: 48, label: '新的 skb', sub: '帶著 flow hash', tone: 'accent' },
    b0: { shape: 'box', x: 64, y: 144, w: 112, h: 48, label: 'bucket 0', sub: '最多 8 個' },
    b1: { shape: 'box', x: 195, y: 144, w: 112, h: 48, label: 'bucket 1', sub: '最多 8 個', tone: 'ok' },
    b7: { shape: 'box', x: 326, y: 144, w: 112, h: 48, label: 'bucket 7', sub: '最多 8 個' },
    h1: { shape: 'box', x: 195, y: 232, w: 190, h: 44, label: '暫存中的 skb', sub: '只和這裡的比對', tone: 'ok' } },
  edges: { a: { from: 'n', to: 'b1', label: 'hash & 7' }, b: { from: 'b1', to: 'h1' } }, hot: ['b1'] })
.conclude('<b>手法：暫存區掛在已經保證單一執行者的物件上（napi），就不用鎖。</b>',
  { proof: '原始碼的常數：<code>GRO_HASH_BUCKETS</code> 是 8，<code>MAX_GRO_SKBS</code> 是 8。超過時最舊的先送出。', cite: ['net/core/gro.c', '#define MAX_GRO_SKBS 8'] })

.section('讓每層協定自己決定能不能併', {
  goal: 'kernel 的 GRO 骨架不認識 IP 或 TCP，各層只回答自己那一層的 header 能不能併。',
  problem: '「能併」的條件完全看協定：IP 要比位址，TCP 要看序號是否剛好接上。寫在同一個函式裡，每加一個協定就要改共用的主流程。' })
.p('每個協定註冊一組 <code>gro_receive</code>／<code>gro_complete</code> callback。<code>dev_gro_receive()</code> 依 <code>skb-&gt;protocol</code> 找到 L3 的那個，由它再往上呼叫 L4：')
.code({ walk: W, file: G, fn: 'static enum gro_result dev_gro_receive(struct gro_node *gro,', from: 'gro_list_prepare(&gro_list->list, skb);', to: 'found_ptype:', title: 'dev_gro_receive()：找協定',
  focus: { it: 'list_for_each_entry_rcu(ptype, head, list) {', m: 'if (ptype->type == type && ptype->callbacks.gro_receive)', no: { has: 'goto normal;', near: 521 } } })
.p('IPv4 這層先擋掉不能併的：有 IP option、是分片、checksum 錯。再跟暫存的封包比來源和目的位址：')
.code({ file: 'net/ipv4/af_inet.c', fn: 'struct sk_buff *inet_gro_receive(struct list_head *head, struct sk_buff *skb)', from: 'if (*(u8 *)iph != 0x45)', to: 'goto out;', toNear: 1501, title: 'inet_gro_receive()：不能併的情況（節錄）',
  focus: { opt: 'if (*(u8 *)iph != 0x45)', frag: 'if (ip_is_fragment(iph))', csum: 'if (unlikely(ip_fast_csum((u8 *)iph, 5)))' } })
.p('TCP 這層比得最嚴。下面每一行算出的值只要非 0，就不能併：')
.code({ file: 'net/ipv4/tcp_offload.c', fn: 'struct sk_buff *tcp_gro_receive(struct list_head *head, struct sk_buff *skb,', from: 'th2 = tcp_hdr(p);', to: 'flush |= (len - 1) >= mss;', title: 'tcp_gro_receive()：比對（節錄）',
  skip: [['/* If skb is a GRO packet', 'flush |= len <= (segs - 1) * mss || len > segs * mss;']],
  focus: { fl: 'flush = (__force int)((flags ^ tcp_flag_word(th2)) &', ack: 'flush |= (__force int)(th->ack_seq ^ th2->ack_seq);', opt: 'flush |= *(u32 *)((u8 *)th + i) ^' } })
.p('旗標（<code>FIN</code>、<code>PSH</code> 以外）、ACK 序號、TCP option 都要一樣；長度不能超過第一個的 MSS；序號要剛好接上（下一段）。')
.code({ file: 'net/ipv4/tcp_offload.c', fn: 'struct sk_buff *tcp_gro_receive(struct list_head *head, struct sk_buff *skb,', from: 'flush |= (ntohl(th2->seq) + skb_gro_len(p)) ^ ntohl(th->seq);', to: 'goto out_check_final;', toNear: 356, title: 'tcp_gro_receive()：序號與合併（節錄）',
  skip: [['if (unlikely(NAPI_GRO_CB(p)->is_flist)) {', 'goto out_check_final;']],
  focus: { seq: 'flush |= (ntohl(th2->seq) + skb_gro_len(p)) ^ ntohl(th->seq);', merge: 'if (flush || skb_gro_receive(p, skb)) {' } })
.p('不能併不是丟掉。回傳舊的那個 <code>pp</code>，讓它先往上送，新的自己開始累積。順序因此保持。')
.p('下圖是三種情況，看新封包的位置和旗標怎麼決定暫存的那個何時往上送：')
.fig({ type: 'tree', id: 'fit', title: '接得上才併，接不上就先送走舊的',
  alt: '三種情況：序號剛好接上就併；中間缺一段，舊的先往上送，新的自己暫存；接得上但帶 PSH，併進去後整個往上送',
  width: 390, height: 328, legend: '橫向是 TCP 序號，每段 1460 B。灰色是還沒到的那一段。假設圖上沒寫的條件都相符。',
  items: {
    t1: { shape: 'text', x: 12, y: 18, label: '剛好接上', size: 14, anchor: 'start' },
    a1: { shape: 'bar', x: 12, y: 48, w: 120, h: 28, label: '暫存的' },
    a2: { shape: 'bar', x: 134, y: 48, w: 120, h: 28, label: '新的', tone: 'ok' },
    r1: { shape: 'text', x: 12, y: 82, label: '併成一個，繼續等下一段', size: 14, anchor: 'start', tone: 'ok' },
    t2: { shape: 'text', x: 12, y: 132, label: '中間缺一段', size: 14, anchor: 'start' },
    b1: { shape: 'bar', x: 12, y: 162, w: 120, h: 28, label: '暫存的' },
    bg: { shape: 'bar', x: 134, y: 162, w: 120, h: 28, label: '還沒到', tone: 'mute' },
    b2: { shape: 'bar', x: 256, y: 162, w: 120, h: 28, label: '新的', tone: 'warn' },
    r2: { shape: 'text', x: 12, y: 196, label: '不併。舊的先往上送，新的自己開始暫存', size: 14, anchor: 'start', tone: 'warn' },
    t3: { shape: 'text', x: 12, y: 246, label: '接得上，但帶著 PSH', size: 14, anchor: 'start' },
    c1: { shape: 'bar', x: 12, y: 276, w: 120, h: 28, label: '暫存的' },
    c2: { shape: 'bar', x: 134, y: 276, w: 120, h: 28, label: '新的，PSH', tone: 'accent' },
    r3: { shape: 'text', x: 12, y: 310, label: '併成一個就往上送，不等下一段', size: 14, anchor: 'start', tone: 'accent' } },
  edges: {}, hot: ['a2', 'b2', 'c2'] })
.p('接不上時舊的一定比新的先走，所以同一條連線的順序不會亂。')
.conclude('<b>手法：骨架負責暫存和清出，協定用 callback 回答「能不能併」。</b>不變量：併完的封包必須能被原樣切回去（轉送時 GSO 要用），所以不一樣的 header 不能併。',
  { proof: '<code>Documentation/networking/segmentation-offloads.rst</code> 把 GRO 定位為 GSO 的反向操作。', cite: ['Documentation/networking/segmentation-offloads.rst', 'assembled by GRO should be segmented to create an identical sequence of'] })

.section('在併包之前先確認資料沒壞', {
  goal: '併出來的大封包裡，每一段的 checksum 都驗過了。',
  problem: '每個 TCP 段有自己的 checksum。併成一個之後只剩一份 header，個別的 checksum 就丟了。壞掉的段混進去，之後再也查不出來。' })
.p('所以 TCP 的 <code>gro_receive</code> 第一件事是驗 checksum，不過就不併：')
.code({ file: 'net/ipv4/tcp_offload.c', fn: 'struct sk_buff *tcp4_gro_receive(struct list_head *head, struct sk_buff *skb)', from: 'if (!NAPI_GRO_CB(skb)->flush &&', to: 'return tcp_gro_receive(head, skb, th);', title: 'tcp4_gro_receive()（節錄）',
  focus: { v: 'skb_gro_checksum_validate(skb, IPPROTO_TCP,', fail: { has: 'goto flush;', near: 447 }, m: 'return tcp_gro_receive(head, skb, th);' } })
.p('網卡已經驗過（<code>CHECKSUM_UNNECESSARY</code>）時這一步不用算。否則在這裡用 CPU 算。驗過的結果跟著大封包走，上層不重算。', { cite: ['net/core/gro.c', 'NAPI_GRO_CB(skb)->csum_cnt = skb->csum_level + 1;'] })
.fig({ type: 'flow', id: 'cs', title: 'TCP 段進 GRO 的三道關', nodes: [
  { id: 'c1', label: 'checksum', sub: '壞的：不併', kind: 'code', col: 1, row: 1 }, { id: 'c2', label: '找同一條流', sub: '沒有：自己暫存', kind: 'code', col: 2, row: 1 }, { id: 'c3', label: '旗標、ACK、序號', sub: '不合：先放行舊的', kind: 'code', col: 3, row: 1 } ],
  edges: [ { from: 'c1', to: 'c2', kind: 'pass' }, { from: 'c2', to: 'c3', kind: 'pass' } ] })
.conclude('<b>手法：合併前驗證，合併後就只需要記「驗過了」。</b>',
  { proof: '原始碼：<code>tcp4_gro_receive()</code> 在 checksum 失敗時設 <code>flush = 1</code> 並回傳 <code>NULL</code>。', cite: ['net/ipv4/tcp_offload.c', 'NAPI_GRO_CB(skb)->flush = 1;', 457] })

.section('讓合併只搬指標', {
  goal: '把後面封包的資料接到第一個封包上，不複製 payload。',
  problem: '一直 <code>memcpy</code> 到一塊大緩衝區，省下的協定處理又賠在複製上。' })
.p('<code>skb_gro_receive(p, skb)</code> 把 <code>skb</code> 的資料接到 <code>p</code>。新封包的資料在 frag 裡時，直接把 frag 描述搬過去；資料在 page fragment 做的線性區時，把線性區本身變成一個 frag：')
.code({ file: G, fn: 'int skb_gro_receive(struct sk_buff *p, struct sk_buff *skb)', from: '} else if (skb->head_frag) {', to: 'memcpy(frag + 1, skbinfo->frags, sizeof(*frag) * skbinfo->nr_frags);', title: 'skb_gro_receive()：head_frag 分支（節錄）',
  focus: { full: 'if (nr_frags + 1 + skbinfo->nr_frags > MAX_SKB_FRAGS)', desc: 'skb_frag_fill_page_desc(frag, page, first_offset, first_size);' } })
.p('兩種情況跳到 <code>merge</code>，把整個 skb 掛進 <code>frag_list</code>：<code>frags[]</code> 放不下；或新封包的資料在線性區，但那塊不是 page fragment（<code>head_frag=0</code>），沒辦法當 frag。最後更新三個長度：', { cite: [['net/core/gro.c', '} else if (skb->head_frag) {'], ['net/core/gro.c', 'goto merge;', 168]] })
.code({ file: G, fn: 'int skb_gro_receive(struct sk_buff *p, struct sk_buff *skb)', from: '__skb_pull(skb, offset);', to: 'p->len += len;', title: 'skb_gro_receive()：frag_list 與記帳（節錄）',
  focus: { l: 'skb_shinfo(p)->frag_list = skb;', n: 'NAPI_GRO_CB(p)->last->next = skb;', d: 'p->data_len += len;', t: 'p->truesize += delta_truesize;' } })
.p('下圖看三個封包併成一個時，什麼東西動了、payload 在哪裡：')
.fig({ type: 'anim', id: 'merge', title: '併包搬的是「資料在哪」，資料本身不動',
  alt: '動畫：第一個封包先暫存；後面的封包來了，只把指向 payload 的那一格搬到第一個封包的 frags，payload 留在原來的位置',
  width: 390, height: 334, legend: '只畫 3 段，每段 payload 1460 B；灰色是還沒用到或等著釋放。畫的是新封包的 payload 已在 frag 裡的那條路，另外兩條在正文。程式碼節錄自 2 個函式，省略其他檢查和記帳的行。',
  code: { cite: 'net/core/gro.c', lines: [
    '/* dev_gro_receive()：第 1 個封包 */', 'if (same_flow) goto ok;', 'if (…->flush) goto normal;', 'list_add(&skb->list, &gro_list->list);',
    '/* skb_gro_receive()：p 是大封包 */', 'if (headlen <= offset) {', '  if (nr_frags > …) goto merge;', '  *--frag = *--frag2;', '  NAPI_GRO_CB(skb)->free = …_FREE;', '  goto done;', '}  /* 另外兩條路省略 */', 'p->len += len;  /* done: 之後 */'],
    src: [[], ['if (same_flow)', 'goto ok;'], ['if (NAPI_GRO_CB(skb)->flush)', 'goto normal;'], null,
      [], null, ['if (nr_frags > MAX_SKB_FRAGS)', 'goto merge;'], null, 'NAPI_GRO_CB(skb)->free = NAPI_GRO_FREE;', null, '}', 'p->len += len;'] },
  items: {
    tp: { shape: 'text', x: 12, y: 14, label: '暫存中的大封包', size: 14, anchor: 'start' },
    ln: { shape: 'text', x: 300, y: 14, label: 'payload 共 1460 B', size: 14, tone: 'accent' },
    fp: { shape: 'box', x: 195, y: 62, w: 374, h: 64 },
    h: { shape: 'box', x: 54, y: 62, w: 80, h: 48, label: 'header', sub: '只留一份' },
    f0: { shape: 'box', x: 144, y: 62, w: 84, h: 48, label: 'frags[0]', tone: 'accent' },
    f1: { shape: 'box', x: 234, y: 62, w: 84, h: 48, label: 'frags[1]', tone: 'mute' },
    f2: { shape: 'box', x: 324, y: 62, w: 84, h: 48, label: 'frags[2]', tone: 'mute' },
    pa: { shape: 'box', x: 70, y: 196, w: 112, h: 52, label: 'payload 1', sub: '1460 B', tone: 'accent' },
    pb: { shape: 'box', x: 195, y: 196, w: 112, h: 52, label: 'payload 2', sub: '1460 B', tone: 'accent' },
    pc: { shape: 'box', x: 320, y: 196, w: 112, h: 52, label: 'payload 3', sub: '1460 B', tone: 'accent' },
    n: { shape: 'box', x: 195, y: 294, w: 150, h: 52, label: '第 2 個封包', sub: 'header 和一格 frag', tone: 'warn' } },
  edges: { a: { from: 'f0', to: 'pa' }, b: { from: 'f1', to: 'pb' }, c: { from: 'f2', to: 'pc' }, n2: { from: 'n', to: 'pb' } },
  hidden: ['b', 'c', 'n', 'n2', 'pb', 'pc'],
  steps: [
    { say: '第 1 個封包沒有同伴可以接，先暫存起來，當大封包的開頭。它的 payload 在另一塊記憶體裡。', line: 3, hot: ['fp'] },
    { say: '第 2 個封包到。同一條連線，序號剛好接上，可以併。', show: ['n', 'n2', 'pb'], hot: ['n', 'pb'] },
    { say: '把它的那一格（frag2）抄到大封包的 frags[1]（frag）。payload 2 留在原地。', line: 7, set: { f1: { tone: 'accent' }, n: { sub: '只剩 header' } }, show: ['b'], hide: ['n2'], hot: ['f1', 'b'] },
    { say: '第 2 個封包只剩用不到的 header，標記成可以釋放。', line: 8, set: { n: { sub: '等著釋放', tone: 'mute' } }, hot: ['n'] },
    { say: '大封包的長度加上這一段。', line: 11, set: { ln: { label: 'payload 共 2920 B' } }, hot: ['ln'] },
    { say: '返回之後，第 2 個封包的 skb 被釋放。payload 2 還在，現在歸大封包。', hide: ['n'], hot: ['pb'] },
    { say: '第 3 個封包照做一次：它的那一格 frag 搬到 frags[2]。', line: 7, set: { f2: { tone: 'accent' } }, show: ['c', 'pc'], hot: ['f2', 'c'] },
    { say: '長度再加一段。上層只會看到一個大封包。', line: 11, set: { ln: { label: 'payload 共 4380 B' } }, hot: ['ln'] } ] })
.p('搬過去的那一格會把起點往後移，跳過第 2 個封包的 IP 和 TCP header，所以接起來的只有 payload。走 <code>head_frag</code> 分支時，線性區也變成一格 <code>frags[]</code>，payload 一樣不動；<code>frags[]</code> 預設最多 17 格，放不下時就把整個 skb 串到 <code>frag_list</code>，總段數記在 <code>gso_segs</code>。', { cite: ['net/ipv4/tcp_offload.c', 'shinfo->gso_segs = NAPI_GRO_CB(skb)->count;'] })
.p('第一個封包被暫存時，<code>gso_size</code> 記下每段的 payload 大小。之後如果這個大封包要轉送出去，靠它切回原樣。', { cite: ['net/core/gro.c', 'skb_shinfo(skb)->gso_size = skb_gro_len(skb);'] })
.conclude('合併只改 <code>frags</code>、<code>frag_list</code> 和長度欄位。',
  { proof: 'kprobe 掛在 <code>tcp_v4_rcv</code>：threaded 那一輪看到 <code>max_len=58420 max_nr_frags=17 max_frag_list=2</code>。兩個是各自的最大值，不能看出 <code>frag_list</code> 是哪個原因造成的。' })

.section('讓暫存的封包不會等太久', {
  goal: '併包只省 CPU，不能明顯增加延遲。',
  problem: '暫存著等下一個封包，可是下一個可能永遠不來。' })
.p('有三種常見情況不等。第一，同一條連線但接不上（序號不連續，或 ACK 號、option 不同）：舊的那包立刻往上送，新的留下來等。第二，併進去的那段小於 MSS，或帶 <code>PSH</code>、<code>FIN</code>：併完後整個立刻往上送。第三，新封包沒有併進去，自己又帶 <code>PSH</code>、<code>FIN</code>，或沒有 payload（純 ACK）：不暫存，直接往上送。其他的在 poll 結束時清：收完時在 <code>napi_complete_done()</code>，用滿 budget 時在 <code>__napi_poll()</code>。', { cite: [['net/ipv4/tcp_offload.c', 'if (p && (!NAPI_GRO_CB(skb)->same_flow || flush))'], ['net/ipv4/tcp_offload.c', 'NAPI_GRO_CB(skb)->flush |= (flush != 0);']] })
.code({ file: D, fn: 'static int __napi_poll(struct napi_struct *n, bool *repoll)', from: '/* Flush too old packets. If HZ < 1000, flush all packets */', to: 'gro_flush_normal(&n->gro, HZ >= 1000);', title: '__napi_poll()（節錄）',
  focus: { f: 'gro_flush_normal(&n->gro, HZ >= 1000);' } })
.p('<code>HZ &lt; 1000</code> 時全部清出；<code>HZ &gt;= 1000</code> 時只清超過一個 jiffy 的。B3 是 250，全部清。所以 <code>HZ &gt;= 1000</code> 的機器用滿 budget 時，這個 jiffy 才進來的封包會留到下一輪。清出時 <code>gro_complete()</code> 讓各層修好 header（總長度、checksum 狀態）。')
.p('例外：設了 <code>gro_flush_timeout</code> 時，未滿 budget 的 poll 結束可以讓封包多留一會兒，由 hrtimer 保底。預設沒設。', { cite: ['net/core/dev.c', 'gro_flush_normal(&n->gro, !!timeout);'] })
.conclude('B3 的預設設定下，暫存不超過一輪 poll。<b>手法：批次靠「本來就同時到的東西」，不主動等待。</b>',
  { proof: '下載量測中 <code>netif_receive_skb=983</code>，RX poll 也是 982 次：每次 poll 大約送出一個合併好的大封包。' })

.section('在需要逐包處理時能關掉它', {
  goal: '知道什麼時候 GRO 會讓你看到「不像網路上那樣」的封包，以及怎麼關。',
  problem: '寫封包處理程式的人常以為每個 skb 就是線上的一個封包，大小不超過 MTU。GRO 開著時這是錯的。' })
.p('<code>dev_gro_receive()</code> 一開始就檢查要不要整個跳過：')
.code({ file: 'include/linux/netdevice.h', fn: 'static inline bool netif_elide_gro(const struct net_device *dev)', focus: { c: 'if (!(dev->features & NETIF_F_GRO) || dev->xdp_prog)' } })
.p('兩種情況跳過：裝置的 GRO 功能關掉（<code>ethtool -K eth0 gro off</code>），或掛了 generic XDP 程式（XDP 要看原本的每一個封包）。')
.fig({ type: 'table', id: 'see', title: '掛在不同位置，看到的 skb 不一樣', cols: ['位置', '看到的封包'], rows: [
  { cells: ['driver 的 XDP（GRO 之前）', '線上的原始大小'] }, { cells: ['tcpdump、tc ingress、netfilter、協定層（GRO 之後）', '可能是併好的大封包，len 遠超過 MTU'] } ] })
.p('所以自己寫的 netfilter 或 tc 程式要：不假設 <code>len &lt;= MTU</code>；不假設資料在線性區；要切回原樣時看 <code>skb_is_gso()</code> 和 <code>gso_size</code>。')
.conclude('<b>常見錯法：用 <code>skb-&gt;len</code> 當「線上封包大小」做限速或統計。</b>要數線上的段數，用 <code>max_t(u16, 1, gso_segs)</code>：沒併過的 skb，<code>gso_segs</code> 是 0。',
  { proof: '關掉 GRO 的那一輪：<code>netif_receive_skb=11494</code>，<code>max_len=1500</code>。開著時 <code>max_len</code> 超過 20000。', cite: ['include/net/tcp.h', 'segs_in = max_t(u16, 1, skb_shinfo(skb)->gso_segs);'] })

.section('把併好的封包成批交給協定層', {
  goal: '一批封包只走一次進入協定層的路。',
  problem: '沒被併的封包（不同連線、UDP、ACK）很多。一個一個呼叫進去，每次都要重新把指令載進 cache。' })
.p('GRO 不併的和併完的，都先放進 <code>rx_list</code>，滿 <code>gro_normal_batch</code>（預設 8 個原始封包）或 poll 結束時，整串交出去：')
.code({ file: 'include/net/gro.h', fn: 'static inline void gro_normal_one(struct gro_node *gro, struct sk_buff *skb,', focus: { add: 'list_add_tail(&skb->list, &gro->rx_list);', batch: 'if (gro->rx_count >= READ_ONCE(net_hotdata.gro_normal_batch))', go: 'gro_normal_list(gro);' } })
.p('接著是 <code>__netif_receive_skb_core()</code>。它依序給：generic XDP（有掛的話）、抓包的 tap（tcpdump）、tc ingress、netfilter ingress、裝置的 <code>rx_handler</code>（bridge、bonding），最後依 ethertype 給協定。IPv4 有 list 版本：')
.code({ file: D, fn: 'static inline void __netif_receive_skb_list_ptype(struct list_head *head,', from: 'if (pt_prev->list_func != NULL)', to: 'pt_prev->func(skb, skb->dev, pt_prev, orig_dev);', title: '__netif_receive_skb_list_ptype()（節錄）',
  focus: { list: 'ip_list_rcv, head, pt_prev, orig_dev);', one: 'pt_prev->func(skb, skb->dev, pt_prev, orig_dev);' } })
.p('想看丟在哪一關，順序就是查找順序。tcpdump 在很前面，所以「tcpdump 看得到、socket 收不到」代表問題在它之後。', { cite: ['net/core/dev.c', 'list_for_each_entry_rcu(ptype, &dev_net_rcu(skb->dev)->ptype_all,'] })
.fig({ type: 'chain', id: 'up', title: '量到的呼叫 stack（上到下是呼叫者到被呼叫者）', items: [
  { id: 'u1', fn: 'virtnet_poll()', depth: 0 }, { id: 'u2', fn: 'napi_complete_done()', depth: 1 }, { id: 'u3', fn: 'gro_normal_list()', depth: 2 }, { id: 'u4', fn: 'netif_receive_skb_list_internal()', depth: 3 }, { id: 'u5', fn: '__netif_receive_skb_list_core()', depth: 4 }, { id: 'u6', fn: 'ip_list_rcv()', depth: 5 }, { id: 'u7', fn: 'ip_rcv_finish_core()', depth: 6, cls: 'hot' } ] })
.conclude('<b>手法：用串列傳一批物件，讓每一層的程式碼 cache 只熱一次。</b>',
  { proof: 'GDB 的 backtrace：<code>ip_rcv_finish_core &lt;- ... &lt;- gro_normal_list &lt;- gro_flush_normal &lt;- napi_complete_done &lt;- virtqueue_napi_complete &lt;- virtnet_poll</code>。整條路在同一個 softirq 裡。' })

.verify('<p>跑 <code>apps/ch18-lab/measure.sh rx</code>。腳本用 ioctl 關掉 GRO 再下載一次：</p>' +
 '<pre>[grostat] tcp_v4_rcv=981 merged=979 with_frag_list=0 max_len=21920 max_nr_frags=15\n[gro-on]  rx_packets=11496 netif_receive_skb=983   max_len=21940\n[grostat] tcp_v4_rcv=11494 merged=0\n[gro-off] rx_packets=11494 netif_receive_skb=11494 max_len=1500</pre>' +
 '<p>（合併的大小每次開機不同。）對照目標：同樣 16 MiB，TCP 被呼叫的次數從 11494 降到 981。合併的資料在 <code>frags</code> 裡。</p>')
.next('收的方向到 IP 層為止。反方向呢？下回看一個 skb 怎麼從 <code>__dev_queue_xmit</code> 走到網卡。')
.emit();
