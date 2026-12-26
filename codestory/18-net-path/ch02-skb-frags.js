'use strict';
const { P, r, series } = require('./_common.js');
const H = 'include/linux/skbuff.h';
const C = 'net/core/skbuff.c';
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, ...(label ? { label } : {}), tone });
const E = (from, to, o = {}) => ({ from, to, ...o });

P.chapter({ series, n: 2 })
.recall('上回看到一個封包是「描述塊 <code>sk_buff</code>」加「資料塊」。各層只移 <code>data</code> 指標，不搬資料。那時的資料都是一整塊。')

.section('讓一個封包的資料分散在很多塊', {
  goal: '幾十 KB 的封包不需要一塊幾十 KB 的連續記憶體，檔案的 page 也能直接掛進去送。',
  problem: '連續多個 page 的配置在記憶體碎片化時容易失敗。<code>sendfile()</code> 的資料本來就在 page cache 的許多 page 上。如果 skb 只能指一塊，就得先配大塊再複製。' })
.p('線性區尾端那個 <code>skb_shared_info</code> 放的就是「線性區以外的資料在哪」：')
.code({ file: H, fn: 'struct skb_shared_info {', focus: {
  nf: { has: '__u8		nr_frags;', refs: ['nl-frags'] }, fl: { has: 'struct sk_buff	*frag_list;', refs: ['nl-list'] }, gso: 'unsigned short	gso_size;', ref: 'atomic_t	dataref;', fr: { has: 'skb_frag_t	frags[MAX_SKB_FRAGS];', refs: ['nl-frags'] } } })
.p('資料有三個去處。<b>線性區</b>（<code>head</code> 那塊）。<b><code>frags[]</code></b>：每格是一個（page, offset, len）。<b><code>frag_list</code></b>：一串子 skb，每個子 skb 又可以有自己的線性區和 frags。<code>MAX_SKB_FRAGS</code> 由 <code>CONFIG_MAX_SKB_FRAGS</code> 決定，B3 是 17。')
.p('拿實驗組出的一個 1100 B 封包，看資料分別放在哪裡：')
.fig({ type: 'tree', id: 'nl', title: '一個封包的 1100 B 放在兩個地方',
  alt: 'sk_buff 的 data 指向緩衝區裡 100 B 的線性區；同一塊緩衝區尾端是 skb_shared_info，它的 frags[0] 指向另一個 page 裡的 1000 B，frag_list 這次是空的',
  width: 390, height: 330, legend: '數字是實驗 module 組出來的那個 skb。灰色是這次沒用到的。高度不按比例，前後的空位沒畫。',
  items: { skb: B(102, 32, 188, 48, 'sk_buff', { sub: 'len 1100，data_len 1000' }),
    f: B(100, 206, 188, 224), lin: B(100, 128, 164, 48, '線性區 100 B', { sub: '可以用指標直接讀', tone: 'accent' }), si: T(100, 176, 'skb_shared_info'),
    frags: B(100, 216, 164, 48, 'frags[0]', { sub: 'page、位置、長度' }), list: B(100, 280, 164, 48, 'frag_list', { sub: '這次是空的', tone: 'mute' }),
    pg: B(310, 216, 132, 60, '另一個 page', { sub: '1000 B', tone: 'accent' }), nx: B(310, 280, 132, 48, '子 skb', { sub: '這次沒有', tone: 'mute' }) },
  edges: { h: E('skb', 'lin', { label: 'data' }), g: E('frags', 'pg'), l: E('list', 'nx', { dashed: true }) }, hot: ['frags', 'pg'] })
.p('圖裡能用 <code>data</code> 直接讀的只有前 100 B，另外 1000 B 要透過 <code>frags[0]</code> 找。')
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
.p('<code>dataref</code> 的 32 bit 分成兩段。低 30 位數「總共幾個引用」。高 2 位數「其中幾個只碰 payload」。判斷能不能寫 header 時，把後者扣掉：')
.code({ file: H, fn: 'static inline int skb_header_cloned(const struct sk_buff *skb)', focus: { calc: 'dataref = (dataref & SKB_DATAREF_MASK) - (dataref >> SKB_DATAREF_SHIFT);', one: 'return dataref != 1;' } })
.p('剩下 1，表示在乎 header 的只有我。TCP 送出時就是這樣 clone 的：')
.code({ file: 'net/ipv4/tcp_output.c', fn: 'static int __tcp_transmit_skb(struct sock *sk, struct sk_buff *skb,', from: 'if (clone_it) {', to: 'skb = skb_clone(oskb, gfp_mask);', title: '__tcp_transmit_skb()（節錄）',
  focus: { chk: 'if (unlikely(skb_cloned(oskb)))', pc: 'skb = pskb_copy(oskb, gfp_mask);', cl: 'skb = skb_clone(oskb, gfp_mask);' } })
.p('如果上一次送出的 clone 還沒釋放（<code>skb_cloned</code> 為真，例如 driver 已經 <code>skb_orphan()</code>、clone 不再歸這個 socket，這時要重傳；如果還歸這個 socket，TCP 會先不重傳），header 區可能正被別人用著。這時用 <code>pskb_copy()</code> 複製線性區，frags 照樣共用。')
.p('比較兩種 clone，看相減之後剩多少：')
.fig({ type: 'tree', id: 'dr', title: '扣掉只碰 payload 的人，剩 1 就能寫 header',
  alt: '一般 clone：全部引用 2，減去只碰 payload 的 0，等於 2，不能寫。TCP 先宣告再 clone：2 減 1 等於 1，能寫',
  width: 390, height: 224, legend: '兩個數字都從同一個 32 位元的 dataref 拆出來，括號裡是它的值。0x40000002 的高 2 位是 1，低 30 位是 2。',
  items: { c1: T(68, 18, '全部引用'), c2: T(195, 18, '只碰 payload'), c3: T(326, 18, '會碰 header'),
    t1: L(10, 50, '一般 clone（0x00000002）'), a1: B(68, 88, 92, 44, '2'), m1: T(131, 88, '−', { size: 20 }), b1: B(195, 88, 92, 44, '0'), q1: T(257, 88, '=', { size: 20 }), r1: B(326, 88, 104, 44, '2', { sub: '不能寫', tone: 'warn' }),
    t2: L(10, 154, 'TCP 先宣告，再 clone（0x40000002）'), a2: B(68, 192, 92, 44, '2'), m2: T(131, 192, '−', { size: 20 }), b2: B(195, 192, 92, 44, '1', { tone: 'accent' }), q2: T(257, 192, '=', { size: 20 }), r2: B(326, 192, 104, 44, '1', { sub: '能寫', tone: 'ok' }) },
  edges: {}, hot: ['b2', 'r2'] })
.p('一般 clone 剩 2，要寫 header 就得先複製；TCP 先宣告再 clone，剩 1，clone 可以直接寫。')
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
.p('<code>skb_cow()</code> 這一類最後都走到 <code>pskb_expand_head()</code>。它換一塊新的緩衝區：線性區和 <code>frags[]</code> 陣列各抄一份，陣列指到的 page 不抄：')
.code({ file: C, fn: 'int pskb_expand_head(struct sk_buff *skb, int nhead, int ntail,', from: 'memcpy(data + nhead, skb->head, skb_tail_pointer(skb) - skb->head);', to: 'skb->data    += off;', title: 'pskb_expand_head()（節錄）',
  focus: { cp: 'memcpy(data + nhead, skb->head, skb_tail_pointer(skb) - skb->head);', rel: 'skb_release_data(skb, SKB_CONSUMED);', head: 'skb->head     = data;', d: 'skb->data    += off;' } })
.p('舊緩衝區如果被共用，新的這份要替每個 frag 多拿一份 reference，再放掉舊緩衝區。<code>head</code>、<code>data</code> 全部換新。<b>呼叫後舊指標一律失效。</b>')
.p('接著上面 clone 之後的狀態，看 clone 要寫 header 時哪些東西多了一份、哪些沒有：')
.fig({ type: 'anim', id: 'cow', title: '要寫時換一塊新緩衝區，page 一直共用',
  alt: '動畫：clone 後兩個 sk_buff 共用一塊緩衝區。clone 要寫之前，先配新緩衝區、抄線性區和 frags、替 page 加一個引用、放掉舊緩衝區的引用，最後改指新緩衝區',
  width: 390, height: 372, legend: '程式碼節錄自 pskb_expand_head()，省略了配置失敗、沒被共用（else）和零複製的處理。page 的引用有 1 個是實驗 module 自己拿的。',
  code: { cite: 'net/core/skbuff.c',
    lines: ['data = kmalloc_reserve(&size, …);', 'memcpy(data + nhead, skb->head, …);', 'memcpy(…(data + size), …);', 'if (skb_cloned(skb)) {', '  if (… || !skb_frags_try_ref(skb))', '    goto nofrags;', '  skb_release_data(skb, SKB_CONSUMED);', '}', 'skb->head     = data;', 'atomic_set(&…->dataref, 1);'],
    src: ['data = kmalloc_reserve(&size, gfp_mask, NUMA_NO_NODE, NULL);', 'memcpy(data + nhead, skb->head, skb_tail_pointer(skb) - skb->head);',
      ['memcpy((struct skb_shared_info *)(data + size),', 'skb_shinfo(skb),', 'offsetof(struct skb_shared_info, frags[skb_shinfo(skb)->nr_frags]));'],
      null, 'if (skb_orphan_frags(skb, gfp_mask) || !skb_frags_try_ref(skb))', null, null, ['} else {', 'skb_free_head(skb);', '}'], null, 'atomic_set(&skb_shinfo(skb)->dataref, 1);'] },
  items: { o: B(92, 32, 160, 44, '原本的 sk_buff'), n: B(298, 32, 160, 44, 'clone 的 sk_buff'),
    a: B(92, 186, 172, 164), at: T(92, 120, '舊緩衝區'), ad: T(92, 144, 'dataref 2'), al: B(92, 182, 148, 36, '線性區 100 B'), af: B(92, 236, 148, 36, 'frags[0]'),
    b: B(298, 186, 172, 164, null, { tone: 'ok' }), bt: T(298, 120, '新緩衝區'), bd: T(298, 144, 'dataref 1'), bl: B(298, 182, 148, 36, '線性區 100 B'), bf: B(298, 236, 148, 36, 'frags[0]'),
    pg: B(195, 334, 180, 52, 'page 1000 B', { sub: '引用 2', tone: 'accent' }) },
  edges: { oa: E('o', 'a'), na: E('n', 'a'), nb: E('n', 'b'), ap: E('af', 'pg'), bp: E('bf', 'pg') },
  hidden: ['b', 'bt', 'bd', 'bl', 'bf', 'nb', 'bp'],
  steps: [
    { say: 'clone 之後：只多一個描述塊。100 B 和 1000 B 都還是一份，兩邊共用。', hot: ['n', 'na'] },
    { say: 'clone 這邊要寫 header。舊緩衝區有人共用，不能直接寫，所以先配一塊新的。', line: 0, show: ['b', 'bt'], hot: ['b', 'bt'] },
    { say: '把線性區的 100 B 抄過去。', line: 1, show: ['bl'], hot: ['bl'] },
    { say: '再抄 frags 陣列。抄的是「資料在哪」，所以新的這格也指向同一個 page。', line: 2, show: ['bf', 'bp'], hot: ['bf', 'bp'] },
    { say: '多了一格指著 page，skb_frags_try_ref() 替它加引用，2 變 3。成功了，不走 goto。', line: 4, set: { pg: { sub: '引用 3' } }, hot: ['pg'] },
    { say: 'clone 不再用舊緩衝區，先還掉一份引用：dataref 從 2 變 1。', line: 6, set: { ad: { label: 'dataref 1' } }, hot: ['ad'] },
    { say: 'clone 改指新緩衝區。', line: 8, hide: ['na'], show: ['nb'], hot: ['nb'] },
    { say: '新緩衝區只有 clone 在用，dataref 設成 1。現在可以放心寫 header。', line: 9, show: ['bd'], hot: ['bd'] } ] })
.p('最後一步就是實驗印出的狀態：<code>page_ref=3</code>，兩塊緩衝區的 <code>dataref</code> 都是 <code>0x1</code>。')
.aside('<p><code>skb_ensure_writable()</code> 在 <code>net/core/skbuff.c</code>。netfilter、tc、BPF 改封包前都要先保證可寫。自己寫 module 時，看到要寫 <code>skb-&gt;data</code> 就回頭查：這條路上誰 clone 過？不確定就呼叫。</p>', { kind: 'deep' })
.conclude('<b>常見錯法：沒呼叫 cow 就改 header。</b>平常沒事，有人開 tcpdump 或發生重傳時才壞。',
  { proof: 'module 對 clone 呼叫 <code>skb_cow_head(clone, 32)</code>：<code>ret=0 new_head=1</code>。之後 page 的 reference 是 3：原本的 1、舊緩衝區的 frag、新緩衝區的 frag。' })

.section('讓記帳反映實際佔用的記憶體', {
  goal: '不論資料怎麼分散，kernel 都知道一個 skb 綁住了多少記憶體，socket 的上限才擋得住。',
  problem: '一個只裝 1 位元組的封包，可能讓一整個 page 不能釋放。如果緩衝區上限按 <code>len</code> 算，對方用大量小封包就能讓你吃掉遠超過上限的記憶體。' })
.p('<code>sk_buff</code> 有兩個長度。<code>len</code> 是資料有多長。<code>truesize</code> 是<b>這個 skb 綁住了多少記憶體</b>，包括描述塊、整個緩衝區和掛上去的 page fragment。加 frag 的函式同時改三個數字：')
.code({ file: H, fn: 'static inline void skb_add_rx_frag_netmem(', focus: { l: 'skb->len += size;', d: 'skb->data_len += size;', t: { has: 'skb->truesize += truesize;', refs: ['ts-ts'] } } })
.p('注意參數有兩個大小：<code>size</code> 是這段資料多長，<code>truesize</code> 是這段佔住多少。driver 要傳<b>實際切給這個緩衝區的大小</b>，不是封包長度。')
.p('socket 收下 skb 時用 <code>truesize</code> 記帳，超過 <code>sk_rcvbuf</code> 就丟：')
.code({ file: 'net/core/sock.c', fn: 'int __sock_queue_rcv_skb(struct sock *sk, struct sk_buff *skb)', from: 'if (atomic_read(&sk->sk_rmem_alloc) >= READ_ONCE(sk->sk_rcvbuf)) {', to: 'skb_set_owner_r(skb, sk);', title: '__sock_queue_rcv_skb()（節錄）',
  focus: { lim: 'if (atomic_read(&sk->sk_rmem_alloc) >= READ_ONCE(sk->sk_rcvbuf)) {', sch: 'if (!sk_rmem_schedule(sk, skb, skb->truesize)) {', own: 'skb_set_owner_r(skb, sk);' } })
.code({ file: 'include/net/sock.h', fn: 'static inline void skb_set_owner_r(struct sk_buff *skb, struct sock *sk)', focus: { des: 'skb->destructor = sock_rfree;', add: 'atomic_add(skb->truesize, &sk->sk_rmem_alloc);' } })
.p('記帳記在 socket 上，扣帳掛在 <code>skb-&gt;destructor</code>。skb 釋放時自動歸還，不管是誰釋放的。')
.p('拿上一回收到的 576 位元組封包，比較兩種長度：')
.fig({ type: 'tree', id: 'ts', title: '收到 576 B，卻綁住 1792 B 的記憶體',
  alt: '依比例的長條：len 是 576 B；truesize 是 1792 B，由緩衝區 1216 B、skb_shared_info 320 B、描述塊 256 B 組成',
  width: 390, height: 214, legend: '長度大致按比例，單位是位元組；shared_info 是 skb_shared_info。576、1216、320 是實測；256 是 sk_buff 的 224 對齊到 64，1792 是照 SKB_TRUESIZE() 相加的結果。',
  items: { len: L(12, 18, 'len 576：協定看的'), a: bar(17, 137, 46, '576', 'accent'),
    ts: L(12, 88, 'truesize 1792：記帳用的'), f: B(195, 122, 374, 44), hr: { shape: 'bar', x: 12, y: 122, w: 5, h: 28, tone: 'plain' }, b: bar(17, 137, 122, '資料', 'accent'), c: bar(137, 265, 122, '空位', 'plain'), d: bar(265, 331, 122, '320', 'plain'), e: bar(331, 378, 122, '256', 'plain'),
    n1: T(120, 162, '資料＋空位 1216'), n2: T(283, 162, 'shared_info', { size: 13 }), n3: T(354, 162, '描述塊', { size: 13 }), r: L(12, 194, '用 len 記帳，會少算三分之二', { tone: 'warn' }) },
  edges: {}, hot: ['a', 'b'] })
.p('協定看 <code>len</code>，記帳看 <code>truesize</code>：空位、<code>skb_shared_info</code> 和描述塊也佔記憶體，都要算進去。')
.conclude('<b>常見錯法：driver 把 <code>truesize</code> 填成資料長度。</b>結果是記憶體上限失效。<b>手法：資源限制要用實際佔用量記帳，歸還掛在物件的解構函式上。</b>',
  { proof: '原始碼：<code>skb_add_rx_frag_netmem()</code> 分開收 <code>size</code> 和 <code>truesize</code>，debug 版會警告 <code>size &gt; truesize</code>。上一回量到的收包 skb，緩衝區 <code>end=1216</code> 加上 <code>skb_shared_info</code> 是 1536 位元組，資料只有 576。', cite: ['include/linux/skbuff.h', 'DEBUG_NET_WARN_ON_ONCE(size > truesize);'] })

.section('最後一個引用者才釋放資料', {
  goal: '不管 clone 了幾份、誰先釋放，資料和 page 都剛好釋放一次。',
  problem: '原本和 clone 的釋放順序不固定。太早放會 use-after-free，沒放會漏 page。' })
.code({ file: C, fn: 'static void skb_release_data(struct sk_buff *skb, enum skb_drop_reason reason)', focus: {
  un: 'if (!skb_data_unref(skb, shinfo))', fr: 'skb_netmem_unref(skb_frag_netmem(&shinfo->frags[i]),', fl: 'kfree_skb_list_reason(shinfo->frag_list, reason);', head: 'skb_free_head(skb);' } })
.p('<code>skb_data_unref()</code> 把 <code>dataref</code> 減掉自己那一份（header 已放棄的那一方兩段計數都要減 1）。還有人在用就直接回頭。最後一個人才放 frags、<code>frag_list</code> 和線性區。', { cite: ['include/linux/skbuff.h', 'bias = skb->nohdr ? (1 << SKB_DATAREF_SHIFT) + 1 : 1;'] })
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
