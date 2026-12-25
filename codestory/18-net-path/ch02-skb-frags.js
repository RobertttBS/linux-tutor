'use strict';
const { P, r, series } = require('./_common.js');
const H = 'include/linux/skbuff.h';
const C = 'net/core/skbuff.c';

P.chapter({ series, n: 2 })
.recall('上回看到一個封包是「描述塊 <code>sk_buff</code>」加「資料塊」。各層只移 <code>data</code> 指標，不搬資料。那時的資料都是一整塊。')

.section('讓一個封包的資料分散在很多塊', {
  goal: '幾十 KB 的封包不需要一塊幾十 KB 的連續記憶體，檔案的 page 也能直接掛進去送。',
  problem: '連續多個 page 的配置在記憶體碎片化時容易失敗。<code>sendfile()</code> 的資料本來就在 page cache 的許多 page 上。如果 skb 只能指一塊，就得先配大塊再複製。' })
.p('線性區尾端那個 <code>skb_shared_info</code> 放的就是「線性區以外的資料在哪」：')
.code({ file: H, fn: 'struct skb_shared_info {', focus: {
  nf: { has: '__u8		nr_frags;', refs: ['s-frags'] }, fl: { has: 'struct sk_buff	*frag_list;', refs: ['s-list'] }, gso: 'unsigned short	gso_size;', ref: 'atomic_t	dataref;', fr: { has: 'skb_frag_t	frags[MAX_SKB_FRAGS];', refs: ['s-frags'] } } })
.p('資料有三個去處。<b>線性區</b>（<code>head</code> 那塊）。<b><code>frags[]</code></b>：每格是一個（page, offset, len）。<b><code>frag_list</code></b>：一串子 skb，每個子 skb 又可以有自己的線性區和 frags。<code>MAX_SKB_FRAGS</code> 由 <code>CONFIG_MAX_SKB_FRAGS</code> 決定，B3 是 17。')
.fig({ type: 'flow', id: 'nl', title: '非線性的 skb', nodes: [
  { id: 's-skb', label: 'sk_buff', sub: 'len、data_len', kind: 'note', col: 1, row: 1 },
  { id: 's-lin', label: '線性區', sub: 'header + 一些資料', kind: 'mem', col: 2, row: 1 },
  { id: 's-si', label: 'skb_shared_info', sub: '在線性區尾端', kind: 'mem', col: 2, row: 2 },
  { id: 's-frags', label: 'frags[0..16]', sub: '每格指到某個 page 的一段', kind: 'mem', col: 1, row: 3 },
  { id: 's-list', label: 'frag_list', sub: '下一個 skb', kind: 'mem', col: 3, row: 3 } ],
  edges: [ { from: 's-skb', to: 's-lin', kind: 'data', label: 'head' }, { from: 's-lin', to: 's-si', kind: 'pass', label: 'end' }, { from: 's-si', to: 's-frags', kind: 'data' }, { from: 's-si', to: 's-list', kind: 'data' } ] })
.p('長度的算法要記牢：<code>len</code> = 全部。<code>data_len</code> = <code>frags</code> 加 <code>frag_list</code>。<code>len - data_len</code> = <code>skb_headlen()</code> = 線性區。<code>data_len != 0</code> 的 skb 叫 nonlinear。')
.p('要遍歷或複製資料時，不要自己走 <code>frags</code>。用 <code>skb_copy_bits()</code> 或 <code>skb_header_pointer()</code> 這類 helper，三個去處它們都處理。', { cite: ['net/core/skbuff.c', 'int skb_copy_bits(const struct sk_buff *skb, int offset, void *to, int len)'] })
.conclude('<code>len - data_len</code> 才是能直接用指標讀的長度。<b>手法：一個小陣列處理常見情況，一條串列處理超出上限的情況。</b>',
  { proof: '實驗 module 組出的 skb：<code>len=1100 headlen=100 data_len=1000 nr_frags=1</code>。page 的 reference 從 1 變 2，因為 frag 握著一份。' })

.section('複製描述塊，不複製資料', {
  goal: '一個封包要交給兩個人時，只多一個 <code>sk_buff</code>。',
  problem: 'tcpdump 要看一份，協定層也要處理同一個封包。TCP 要送出資料，又要留著等 ACK，沒收到就重送。兩邊會各自移 <code>data</code>，所以描述塊不能共用。可是資料有幾十 KB。' })
.p('<code>skb_clone()</code> 配一個新的 <code>sk_buff</code>，把指標抄過去：')
.code({ file: C, fn: 'static struct sk_buff *__skb_clone(struct sk_buff *n, struct sk_buff *skb)', from: 'C(tail);', to: 'skb->cloned = 1;',
  focus: { h: 'C(head);', d: 'C(data);', ref: { has: 'atomic_inc(&(skb_shinfo(skb)->dataref));', refs: ['c-data'] }, c: 'skb->cloned = 1;' }, title: '__skb_clone()（節錄）' })
.p(`兩個 <code>sk_buff</code> 指向同一塊 ${r('c-data', '資料')}。<code>dataref</code> 記有幾個人指著這塊資料。兩邊都被標上 <code>cloned</code>。`)
.fig({ type: 'flow', id: 'cl', title: 'clone 之後', nodes: [
  { id: 'c-a', label: '原本的 sk_buff', sub: 'cloned=1', kind: 'note', col: 1, row: 1 },
  { id: 'c-b', label: 'clone 出的 sk_buff', sub: 'cloned=1', kind: 'note', col: 3, row: 1 },
  { id: 'c-data', label: '資料塊 + shared_info', sub: 'dataref=2', kind: 'mem', col: 2, row: 2 } ],
  edges: [ { from: 'c-a', to: 'c-data', kind: 'data', route: 'vh' }, { from: 'c-b', to: 'c-data', kind: 'data', route: 'vh' } ] })
.aside('<p>不要跟另一個計數 <code>sk_buff.users</code> 混在一起。<code>users</code> 數的是「幾個人握著<b>同一個</b> <code>sk_buff</code>」，<code>skb_shared()</code> 看它。shared 的 skb 連 <code>data</code> 都不能移。收包路徑上常見的 <code>skb_share_check()</code> 就是：被共用就 clone 一個自己的。</p>', { kind: 'note' })
.conclude('<code>users</code> 管描述塊，<code>dataref</code> 管資料塊。<b>手法：兩層物件各有自己的引用計數。</b>',
  { proof: 'module 裡 clone 後印出 <code>same_head=1 same_data=1</code>，兩邊都是 <code>cloned=1 dataref=0x2</code>。' })

.section('讓共用資料的下層還能寫 header', {
  goal: 'TCP 留著原本的 skb 等重傳，IP 和 driver 仍然能在 clone 的 headroom 寫 header，不用複製。',
  problem: '資料塊被共用時，一般規則是不准寫。可是每個 TCP 封包送出前都要在前面加 header。如果每次都複製，clone 就白省了。' })
.p('觀察：原本那份的擁有者（TCP）之後只會用 payload，它不需要 headroom。所以它可以先宣告放棄：')
.code({ file: H, fn: 'static inline void __skb_header_release(struct sk_buff *skb)', focus: { n: 'skb->nohdr = 1;', r: 'atomic_set(&skb_shinfo(skb)->dataref, 1 + (1 << SKB_DATAREF_SHIFT));' } })
.p('<code>dataref</code> 的 32 bit 分成兩半。低位數「總共幾個引用」。第 30 bit 以上數「其中幾個只碰 payload」。判斷能不能寫 header 時，把後者扣掉：')
.code({ file: H, fn: 'static inline int skb_header_cloned(const struct sk_buff *skb)', focus: { calc: 'dataref = (dataref & SKB_DATAREF_MASK) - (dataref >> SKB_DATAREF_SHIFT);', one: 'return dataref != 1;' } })
.p('剩下 1，表示在乎 header 的只有我。TCP 送出時就是這樣 clone 的：')
.code({ file: 'net/ipv4/tcp_output.c', fn: 'static int __tcp_transmit_skb(struct sock *sk, struct sk_buff *skb,', from: 'if (clone_it) {', to: 'skb = skb_clone(oskb, gfp_mask);', title: '__tcp_transmit_skb()（節錄）',
  focus: { chk: 'if (unlikely(skb_cloned(oskb)))', pc: 'skb = pskb_copy(oskb, gfp_mask);', cl: 'skb = skb_clone(oskb, gfp_mask);' } })
.p('如果上一次送出的 clone 還沒釋放（<code>skb_cloned</code> 為真，例如還排在網卡佇列裡就要重傳），header 區可能正被別人用著。這時用 <code>pskb_copy()</code> 複製線性區，frags 照樣共用。')
.fig({ type: 'table', id: 'dr', title: 'dataref 兩半的例子', cols: ['情況', 'dataref', 'clone 能寫 header 嗎'], rows: [
  { cells: ['一般 clone', '0x00000002', '不能：2 − 0 = 2'] }, { cells: ['先 release 再 clone', '0x40000002', '能：2 − 1 = 1'] } ] })
.conclude('<b>手法：引用者先聲明自己只用哪一部分，計數就能分部分判斷能不能寫。</b>',
  { proof: 'module 加 <code>release=1</code>：<code>dataref=0x40000002</code>、<code>header_cloned(clone)=0</code>，之後 <code>skb_cow_head()</code> 沒有換緩衝區。不加時 <code>header_cloned(clone)=1</code>，換了。' })

.section('寫之前先拿到自己的一份', {
  goal: '任何要改封包內容的程式，改之前都能確定不會改到別人看到的資料。',
  problem: '收到一個 skb 的函式不知道它有沒有被 clone 過。直接寫 <code>ip_hdr(skb)-&gt;ttl</code>，可能連 tcpdump 那一份或重傳佇列那一份一起改掉。' })
.p('規則是寫之前呼叫對應的 helper。它在沒被共用時什麼都不做，被共用時才複製：')
.fig({ type: 'table', id: 'w', title: '要寫哪裡，就呼叫哪一個', cols: ['要做的事', '呼叫', '效果'], rows: [
  { cells: ['只在前面 push header', '<code>skb_cow_head(skb, n)</code>', '確保 n 位元組 headroom，header 區可寫'] },
  { cells: ['改線性區現有的內容', '<code>skb_cow(skb, n)</code> 或 <code>skb_unclone()</code>', '線性區變成自己的；frags 仍共用'] },
  { cells: ['改前 N 個位元組（可能在 frags 裡）', '<code>skb_ensure_writable(skb, N)</code>', '先 pull 進線性區，再確保可寫'] },
  { cells: ['整個封包要一塊連續且私有', '<code>skb_copy()</code>', '全部複製並線性化'] } ] })
.p('<code>skb_cow()</code> 這一類最後都走到 <code>pskb_expand_head()</code>。它換的是線性區，不是 frags：')
.code({ file: C, fn: 'int pskb_expand_head(struct sk_buff *skb, int nhead, int ntail,', from: 'memcpy(data + nhead, skb->head, skb_tail_pointer(skb) - skb->head);', to: 'skb->data    += off;', title: 'pskb_expand_head()（節錄）',
  focus: { cp: 'memcpy(data + nhead, skb->head, skb_tail_pointer(skb) - skb->head);', rel: 'skb_release_data(skb, SKB_CONSUMED);', head: 'skb->head     = data;', d: 'skb->data    += off;' } })
.p('舊緩衝區如果被共用，新的這份要替每個 frag 多拿一份 reference，再放掉舊緩衝區。<code>head</code>、<code>data</code> 全部換新。<b>呼叫後舊指標一律失效。</b>')
.aside('<p><code>skb_ensure_writable()</code> 在 <code>net/core/skbuff.c</code>。netfilter、tc、BPF 改封包前都要先保證可寫。自己寫 module 時，看到要寫 <code>skb-&gt;data</code> 就回頭查：這條路上誰 clone 過？不確定就呼叫。</p>', { kind: 'deep' })
.conclude('<b>常見錯法：沒呼叫 cow 就改 header。</b>平常沒事，有人開 tcpdump 或發生重傳時才壞。',
  { proof: 'module 對 clone 呼叫 <code>skb_cow_head(clone, 32)</code>：<code>ret=0 new_head=1</code>。之後 page 的 reference 是 3：原本的 1、舊緩衝區的 frag、新緩衝區的 frag。' })

.section('讓記帳反映實際佔用的記憶體', {
  goal: '不論資料怎麼分散，核心都知道一個 skb 綁住了多少記憶體，socket 的上限才擋得住。',
  problem: '一個只裝 1 位元組的封包，可能讓一整個 page 不能釋放。如果緩衝區上限按 <code>len</code> 算，對方用大量小封包就能讓你吃掉遠超過上限的記憶體。' })
.p('<code>sk_buff</code> 有兩個長度。<code>len</code> 是資料有多長。<code>truesize</code> 是<b>這個 skb 綁住了多少記憶體</b>，包括描述塊、整個緩衝區和掛上去的 page fragment。加 frag 的函式同時改三個數字：')
.code({ file: H, fn: 'static inline void skb_add_rx_frag_netmem(', focus: { l: 'skb->len += size;', d: 'skb->data_len += size;', t: { has: 'skb->truesize += truesize;', refs: ['ts-ts'] } } })
.p('注意參數有兩個大小：<code>size</code> 是這段資料多長，<code>truesize</code> 是這段佔住多少。driver 要傳<b>實際切給這個緩衝區的大小</b>，不是封包長度。')
.p('socket 收下 skb 時用 <code>truesize</code> 記帳，超過 <code>sk_rcvbuf</code> 就丟：')
.code({ file: 'net/core/sock.c', fn: 'int __sock_queue_rcv_skb(struct sock *sk, struct sk_buff *skb)', from: 'if (atomic_read(&sk->sk_rmem_alloc) >= READ_ONCE(sk->sk_rcvbuf)) {', to: 'skb_set_owner_r(skb, sk);', title: '__sock_queue_rcv_skb()（節錄）',
  focus: { lim: 'if (atomic_read(&sk->sk_rmem_alloc) >= READ_ONCE(sk->sk_rcvbuf)) {', sch: 'if (!sk_rmem_schedule(sk, skb, skb->truesize)) {', own: 'skb_set_owner_r(skb, sk);' } })
.code({ file: 'include/net/sock.h', fn: 'static inline void skb_set_owner_r(struct sk_buff *skb, struct sock *sk)', focus: { des: 'skb->destructor = sock_rfree;', add: 'atomic_add(skb->truesize, &sk->sk_rmem_alloc);' } })
.p('記帳記在 socket 上，扣帳掛在 <code>skb-&gt;destructor</code>。skb 釋放時自動歸還，不管是誰釋放的。')
.fig({ type: 'struct', id: 'ts', name: '兩種長度', fields: [
  { id: 'ts-len', name: 'len', note: '資料位元組數：協定用' }, { id: 'ts-ts', name: 'truesize', note: '綁住的記憶體：記帳用', cls: 'hot' }, { id: 'ts-d', name: 'destructor', note: '釋放時扣帳' } ] })
.conclude('<b>常見錯法：driver 把 <code>truesize</code> 填成資料長度。</b>結果是記憶體上限失效。<b>手法：資源限制要用實際佔用量記帳，歸還掛在物件的解構函式上。</b>',
  { proof: '原始碼：<code>skb_add_rx_frag_netmem()</code> 分開收 <code>size</code> 和 <code>truesize</code>，debug 版會警告 <code>size &gt; truesize</code>。上一回量到的收包 skb，緩衝區 <code>end=1216</code> 加上 <code>skb_shared_info</code> 是 1536 位元組，資料只有 576。', cite: ['include/linux/skbuff.h', 'DEBUG_NET_WARN_ON_ONCE(size > truesize);'] })

.section('最後一個引用者才釋放資料', {
  goal: '不管 clone 了幾份、誰先釋放，資料和 page 都剛好釋放一次。',
  problem: '原本和 clone 的釋放順序不固定。太早放會 use-after-free，沒放會漏 page。' })
.code({ file: C, fn: 'static void skb_release_data(struct sk_buff *skb, enum skb_drop_reason reason)', focus: {
  un: 'if (!skb_data_unref(skb, shinfo))', fr: 'skb_netmem_unref(skb_frag_netmem(&shinfo->frags[i]),', fl: 'kfree_skb_list_reason(shinfo->frag_list, reason);', head: 'skb_free_head(skb);' } })
.p('<code>skb_data_unref()</code> 把 <code>dataref</code> 減掉自己那一份（header 已放棄的那一方要減兩半）。還有人在用就直接回頭。最後一個人才放 frags、<code>frag_list</code> 和線性區。', { cite: ['include/linux/skbuff.h', 'bias = skb->nohdr ? (1 << SKB_DATAREF_SHIFT) + 1 : 1;'] })
.fig({ type: 'chain', id: 'free', title: 'kfree_skb 往下做的事', items: [
  { id: 'f1', fn: 'skb_release_data()', depth: 0 }, { id: 'f2', fn: 'skb_data_unref()', depth: 1, note: '不是最後一個就停' }, { id: 'f3', fn: '放每個 frag 的 page', depth: 1 }, { id: 'f4', fn: '放 frag_list', depth: 1 }, { id: 'f5', fn: 'skb_free_head()', depth: 1 } ] })
.p('丟包用 <code>kfree_skb_reason()</code>，正常用完用 <code>consume_skb()</code>。兩者都釋放，差別在 tracepoint：前者帶丟棄原因。追丟包時看它就知道封包死在哪。', { cite: ['include/linux/skbuff.h', 'kfree_skb_reason(struct sk_buff *skb, enum skb_drop_reason reason)'] })
.conclude('資料塊的壽命由 <code>dataref</code> 決定。<b>自己寫丟包路徑時用 <code>kfree_skb_reason()</code> 並給原因。</b>',
  { proof: 'module 把原本、clone、copy 全部釋放後，<code>after free page_ref=1</code>：只剩 module 自己配 page 時的那一份。' })

.verify('<p>跑 <code>apps/ch18-lab/lab.sh</code>（不需要網卡），預設第一組輸出：</p>' +
 '<pre>build    len=1100 headlen=100 data_len=1000 nr_frags=1 cloned=0 dataref=0x1 page_ref=2\nclone    same_head=1 same_data=1 header_cloned(clone)=1\norig     ... cloned=1 dataref=0x2 page_ref=2\ncow_head ret=0 new_head=1\nclone    ... cloned=0 dataref=0x1 page_ref=3\norig     ... cloned=1 dataref=0x1 page_ref=3\ncopy     len=1100 headlen=1100 data_len=0    nr_frags=0 cloned=0 dataref=0x1 page_ref=3\nafter free page_ref=1</pre>' +
 '<p>對照目標：clone 沒有複製資料。要寫時才換線性區，frag 的 page 一直共用。<code>orig</code> 的 <code>cloned</code> 旗標沒清掉，但 <code>dataref</code> 回到 1，所以 <code>skb_cloned()</code> 回傳假。</p>')
.next('資料結構準備好了。下一個問題是封包怎麼進來：每個封包中斷一次，CPU 會被淹沒。下回看 NAPI。')
.emit();
