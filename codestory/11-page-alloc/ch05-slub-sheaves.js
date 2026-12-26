'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config'), encoding: 'utf8' });
const SL = 'mm/slub.c';
// 圖的座標小工具：T 置中文字、L 靠左文字、B 方塊
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });

P.chapter({ series: __dirname + '/series.json', n: 5 })
.recall('上回說到，配置器的單位是頁。可是 kernel 最常配置的是幾十到幾千位元組的物件。一頁只放一個 <code>task_struct</code> 或一個 64 位元組的節點，浪費太大。')

.section('把整頁切成同一種大小的格子', {
  goal: '同一種物件放在同一批頁裡，配置和釋放都不用找合適的洞。',
  problem: '通用的 <code>malloc</code> 要處理任意大小，需要維護空洞清單、合併鄰居、面對碎片化。kernel 的物件大小種類有限、生滅頻繁，不需要那麼複雜。' })
.p('Linux 的做法（<b>SLUB</b>）：每一種物件有一個 <code>kmem_cache</code>；它向 buddy 拿一小塊頁，切成固定大小的格子，這塊頁叫 <b>slab</b>。slab 的描述子不另外配置，直接借用第一頁的 <code>struct page</code>：')
.code({ file: 'mm/slab.h', fn: 'struct slab {', focus: { c: 'struct kmem_cache *slab_cache;', l: 'struct list_head slab_list;', f: 'struct freelist_counters;' } })
.p('空閒的格子不需要額外的串列。<b>指向下一個空格的指標，就放在空格自己裡面</b>，位置是 <code>s-&gt;offset</code>：')
.code({ file: SL, fn: 'static inline void set_freepointer(struct kmem_cache *s, void *object, void *fp)', focus: { a: 'unsigned long freeptr_addr = (unsigned long)object + s->offset;', w: '*(freeptr_t *)freeptr_addr = freelist_ptr_encode(s, fp, freeptr_addr);' } })
.p('看綠色的空格：每一格裡都記著下一個空格在哪裡。')
.fig({ type: 'tree', id: 'slabmem', title: '空格自己記著下一個空格', alt: 'freelist 指向第一個空格，空格裡的指標依序指向下一個空格，最後是 NULL',
  width: 390, height: 190, legend: '一個 slab 只畫 5 格，kmalloc-256 實際是 16 格。空格的先後是舉例，不一定照位址。',
  items: { fl: B(117, 34, 110, 38, 'freelist', { tone: 'accent' }), F: B(195, 120, 382, 76), a: B(39, 120, 50, 52, '使用'), b: B(117, 120, 50, 52, '空', { sub: 'next', tone: 'ok' }), c: B(195, 120, 50, 52, '空', { sub: 'next', tone: 'ok' }), d: B(273, 120, 50, 52, '空', { sub: 'NULL', tone: 'ok' }), e: B(351, 120, 50, 52, '使用'), t: T(195, 176, '一個 slab') },
  edges: { h: { from: 'fl', to: 'b' }, n1: { from: 'b', to: 'c' }, n2: { from: 'c', to: 'd' } }, hot: ['n1', 'n2'] })
.p('從 slab 拿一格時，拿走第一個空格，再把 <code>freelist</code> 改成它裡面記的位址。圖中把 next 畫在格子裡，實際通常放在格子中間，不在開頭。格子發出去之後，這個位置就歸使用者寫。')
.aside('<p>把指標放在物件中間（<code>offset = object_size / 2</code>）是為了避開緊鄰物件的小幅越界覆寫。<code>CONFIG_SLAB_FREELIST_HARDENED</code> 會把指標和隨機數做 XOR（<code>freelist_ptr_encode</code>），B1 沒開。大小相近的 cache 會被合併（<code>/proc/slabinfo</code> 上看不到你的名字）；要獨立觀察就用 <code>SLAB_NO_MERGE</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：固定大小加上侵入式空閒串列</b>，配置和釋放是取和放串列頭，沒有外部碎片。',
  { proof: 'GDB 讀到 <code>kmalloc-256 size=256 order=0 objs=16</code>（<code>verify/run.sh ch11-slub-b1</code>）。', cite: ['mm/slab.h', 'struct slab {'] })

.section('讓熱路徑只是陣列的取和放', {
  goal: '多數配置不讀任何 slab，也不碰共用的鎖。',
  problem: '直接操作 <code>slab-&gt;freelist</code> 要原子指令，而且會讀到那個 slab 的 cache line。多顆 CPU 同時配置同一種物件，又回到爭用的老問題。' })
.p('每顆 CPU 為每個 cache 準備兩個<b>物件指標陣列</b>，叫 <b>sheaf</b>：')
.code({ file: SL, fn: 'struct slub_percpu_sheaves {', focus: { l: 'local_trylock_t lock;', m: { has: 'struct slab_sheaf *main; /* never NULL when unlocked */', refs: ['pcsfig-M'] }, s: 'struct slab_sheaf *spare; /* empty or full, may be NULL */', r: 'struct slab_sheaf *rcu_free; /* for batching kfree_rcu() */' } })
.code({ file: SL, fn: 'struct slab_sheaf {', from: 'struct kmem_cache *cache;', to: 'void *objects[];', title: 'struct slab_sheaf（節錄）', focus: { n: 'unsigned int size;', o: 'void *objects[];' } })
.p('配置就是從 <code>main</code> 尾端拿一個指標：')
.code({ file: SL, fn: 'void *alloc_from_pcs(struct kmem_cache *s, gfp_t gfp, unsigned int alloc_flags, int node)', from: 'if (!local_trylock(&s->cpu_sheaves->lock))', to: 'local_unlock(&s->cpu_sheaves->lock);\n'.trim(), toNear: 4913, title: 'alloc_from_pcs()（節錄）', skip: [['if (unlikely(node_requested)) {', 'return NULL;', 4890, 4905]],
  focus: { l: 'if (!local_trylock(&s->cpu_sheaves->lock))', e: 'if (unlikely(pcs->main->size == 0)) {', take: 'object = pcs->main->objects[pcs->main->size - 1];', dec: 'pcs->main->size--;' } })
.p('又是 <code>trylock</code>，理由和 pcp 一樣。非 RT 下 <code>local_trylock</code> 只關搶佔，不做原子操作。')
.p('看箭頭：<code>main</code> 裡只有位址，物件沒有搬進陣列。')
.fig({ type: 'tree', id: 'pcsfig', title: '陣列裡放的是位址，物件還在 slab 裡', alt: 'main 陣列的三個指標分別指向兩個 slab 裡的物件',
  width: 390, height: 270, legend: '只畫 main，容量畫成 4（kmalloc-256 是 28）。每個 slab 只畫 3 格。',
  items: { M: B(195, 64, 300, 64), lm: L(46, 18, 'main（這顆 CPU）'), p0: B(90, 64, 60, 44, '指標'), p1: B(160, 64, 60, 44, '指標'), p2: B(230, 64, 60, 44, '指標', { tone: 'accent' }), p3: B(300, 64, 60, 44, '空', { tone: 'mute' }),
    SA: B(98, 200, 176, 60), a0: B(42, 200, 50, 40, '可拿', { tone: 'ok' }), a1: B(98, 200, 50, 40, '使用'), a2: B(154, 200, 50, 40, '可拿', { tone: 'ok' }),
    SB: B(292, 200, 176, 60), b0: B(236, 200, 50, 40, '使用'), b1: B(292, 200, 50, 40, '可拿', { tone: 'accent' }), b2: B(348, 200, 50, 40, '使用'), ta: T(98, 250, 'slab 甲'), tb: T(292, 250, 'slab 乙') },
  edges: { e0: { from: 'p0', to: 'a0' }, e1: { from: 'p1', to: 'a2' }, e2: { from: 'p2', to: 'b1', label: '下次拿這個' } }, hot: ['p2', 'e2'] })
.p('配置從右端拿，釋放也從右端放。對 slab 來說，這些「可拿」的格子已經算是發出去了，不在它的 <code>freelist</code> 上。')
.p('釋放是鏡像操作，<code>free_to_pcs()</code> 把指標放回 <code>objects[size++]</code>。所以剛 free 的物件下一次就被拿走，它還在 cache 裡。')
.aside('<p>遠端 node 的物件不進 sheaf（<code>can_free_to_pcs()</code>），直接還回它的 slab，避免本地快取裡混進慢的記憶體。<code>kfree_rcu()</code> 用第三個 <code>rcu_free</code> sheaf 收集一批，一次交給 RCU。</p>', { kind: 'deep' })
.conclude('<b>手法：把「空閒物件」的快取從串列換成指標陣列</b>，取放不用讀物件本身。',
  { proof: 'module <code>mode=slub</code>：<code>free then alloc returns the same object: 1</code>。GDB：<code>kmalloc-64</code> 的 sheaf 容量 60、<code>kmalloc-256</code> 28、<code>task_struct</code> 4。', cite: [SL, 'SLUB assigns two object arrays called sheaves for caching allocations and'] })

.section('在 CPU 之間搬整個陣列', {
  goal: '一顆 CPU 只配置、另一顆只釋放時，物件仍能成批流動。',
  problem: '網路收包在 CPU0 配置，CPU1 釋放。CPU0 的 sheaf 永遠空，CPU1 的永遠滿。兩邊都退回慢路徑，快取形同虛設。' })
.p('每個 node 有一個 <b>barn</b>（穀倉），放著滿的和空的 sheaf：')
.code({ file: SL, fn: 'struct node_barn {', focus: { l: 'spinlock_t lock;', f: 'struct list_head sheaves_full;', e: 'struct list_head sheaves_empty;' } })
.p('<code>main</code> 空了時，按代價順序找貨：')
.code({ file: SL, fn: '__pcs_replace_empty_main(struct kmem_cache *s, struct slub_percpu_sheaves *pcs,', from: 'if (pcs->spare && pcs->spare->size > 0) {', to: 'stat(s, BARN_GET_FAIL);', title: '__pcs_replace_empty_main()（節錄）',
  focus: { sp: 'swap(pcs->main, pcs->spare);', b: 'full = barn_replace_empty_sheaf(barn, pcs->main, allow_spin);' } })
.p('順序是：換 <code>spare</code>（不碰共用的鎖），向 barn 換一個滿的（拿 <code>barn-&gt;lock</code>，一次換一整批），都不行才向 slab 補。')
.p('逐步看 <code>main</code> 空掉之後，換進來的是什麼。')
.fig({ type: 'anim', id: 'barnf', title: '空了就換整個陣列，不是一個一個補', alt: 'main 用完先和 spare 對調，再和 barn 換一個滿的，都沒有才從 slab 補一整批',
  width: 390, height: 372, legend: '陣列容量畫成 4（kmalloc-256 是 28），數字是裡面有幾個物件。三種補法由上往下試，成功就停；省略補貨失敗後的處理。程式碼節錄自 2 個函式。',
  code: { cite: 'mm/slub.c', lines: ['pcs->main->size--;', 'swap(pcs->main, pcs->spare);', 'full = barn_replace_empty_sheaf(barn, …', 'if (refill_sheaf(s, empty, …)) {', '    return NULL;', 'pcs->spare = pcs->main;', 'pcs->main = full;'],
    src: [null, null, 'full = barn_replace_empty_sheaf(barn, pcs->main, allow_spin);', 'if (refill_sheaf(s, empty, gfp | __GFP_NOMEMALLOC | __GFP_NOWARN)) {', null, null, null] },
  items: { cpu: B(100, 118, 180, 164), bn: B(295, 118, 176, 164), tc: L(12, 20, '這顆 CPU'), tb: L(210, 20, 'barn（同 node 共用）'),
    lm: L(18, 80, 'main'), ls: L(18, 160, 'spare'), S1: B(128, 80, 100, 48, '0', { tone: 'mute' }), S2: B(128, 160, 100, 48, '4', { tone: 'ok' }), S3: B(295, 80, 100, 48, '4', { tone: 'ok' }),
    sl: B(128, 342, 230, 48, '半滿的 slab', { sub: '不夠再開新的' }) },
  edges: { r: { from: 'sl', to: 'S1' } }, hidden: ['r'],
  steps: [
    { say: 'main 剛用完，spare 是滿的，barn 裡還有一個滿的陣列。這時又要配置一個物件。', hot: ['S1'] },
    { say: 'main 和 spare 兩個指標對調，滿的那個變成 main。沒有碰共用的鎖。', line: 1, set: { S1: { y: 160 }, S2: { y: 80 } }, hot: ['S2'] },
    { say: '這 4 個也配置完，main 又空了。這次 spare 也是空的。', line: 0, set: { S2: { label: '0', tone: 'mute' } }, hot: ['S2'] },
    { say: '拿一次 barn 的鎖：交出空的，換回滿的。一次就換到 4 個物件。', line: 2, set: { S2: { x: 295 }, S3: { x: 128 } }, hot: ['S3', 'S2'] },
    { say: '又用完了。spare 是空的，barn 裡也沒有滿的。', line: 0, set: { S3: { label: '0', tone: 'mute' } }, hot: ['S3'] },
    { say: '拿出空的 spare，從半滿的 slab 收集空格，填滿一整批。這要拿整個 node 共用的串列鎖，還要改 slab，最貴。', line: 3, set: { S1: { y: 250, label: '4', tone: 'ok' } }, show: ['r'], hot: ['S1', 'r'] },
    { say: '原本空的 main 改當 spare。', line: 5, set: { S3: { y: 160 } }, hide: ['r'], hot: ['S3'] },
    { say: '填好的裝成 main。接下來又是從陣列拿。', line: 6, set: { S1: { y: 80 } }, hot: ['S1'] } ] })
.p('半滿的 slab 也不夠時，才向 buddy 要新的頁，下一節會講。釋放時方向相反：<code>main</code> 滿了，就換一個空的進來。')
.aside('<p>barn 最多各放 10 個滿的和空的 sheaf（<code>MAX_FULL_SHEAVES</code>、<code>MAX_EMPTY_SHEAVES</code>）。超過就把物件直接還回 slab。這讓單向流動的 cache 不會無限堆積。</p>', { kind: 'deep' })
.conclude('<b>手法：跨 CPU 交換「整個容器」而不是單一物件</b>，拿一次鎖換一批。',
  { proof: '未確認 barn 的命中率：開 <code>CONFIG_SLUB_STATS</code> 後讀 <code>/sys/kernel/slab/&lt;name&gt;/barn_get</code>。', cite: [SL, 'This lock protects the operations on per-NUMA-node barn.'] })

.section('陣列空了再去部分使用的 slab 拿', {
  goal: '先用掉已經半滿的 slab，再向 buddy 要新頁。',
  problem: '每次都開新 slab，舊的半空 slab 永遠填不滿，記憶體佔用只增不減。要有地方記住「哪些 slab 還有空格」。' })
.p('每個 node 一條 <code>partial</code> 串列：')
.code({ file: SL, fn: 'struct kmem_cache_node {', focus: { l: 'spinlock_t list_lock;', p: 'struct list_head partial;', n: 'unsigned long nr_partial;' } })
.p('補貨時先掃本 node 的 partial，不夠再看別的 node，最後才向 buddy 要：')
.code({ file: SL, fn: 'refill_objects(struct kmem_cache *s, void **p, gfp_t gfp, unsigned int min,', near: 7534, from: 'refilled = __refill_objects_node(s, p, gfp, min, max,', to: 'slab = new_slab(s, gfp, SLAB_ALLOC_DEFAULT, local_node);', title: 'refill_objects()（節錄）',
  focus: { a: 'refilled = __refill_objects_node(s, p, gfp, min, max,', b: 'refilled += __refill_objects_any(s, p + refilled, gfp, min - refilled,', c: 'slab = new_slab(s, gfp, SLAB_ALLOC_DEFAULT, local_node);' } })
.p('新 slab 的大小由 cache 決定。高 order 是「能拿就拿」：')
.code({ file: SL, fn: 'static struct slab *allocate_slab(struct kmem_cache *s, gfp_t flags,', from: 'alloc_gfp = (flags | __GFP_NOWARN | __GFP_NORETRY) & ~__GFP_NOFAIL;', to: 'oo = s->min;', title: 'allocate_slab()（節錄）',
  focus: { g: 'alloc_gfp = (flags | __GFP_NOWARN | __GFP_NORETRY) & ~__GFP_NOFAIL;', nr: 'alloc_gfp = (alloc_gfp | __GFP_NOMEMALLOC) & ~__GFP_RECLAIM;', m: 'oo = s->min;' } })
.fig({ type: 'table', id: 'orders', cols: ['cache', '物件大小', '每 slab order', '格數'], rows: [
    { cells: ['kmalloc-64', '64', '0', '64'] }, { cells: ['kmalloc-256', '256', '0', '16'] }, { cells: ['kmalloc-4k', '4096', '3', '8'] }, { cells: ['task_struct', '4160', '3', '7'] } ], caption: 'B1 上 GDB 讀到的值。' })
.aside('<p>一個 slab 全空時，只要該 node 的 partial 已超過 <code>min_partial</code> 個，就整塊還給 buddy（<code>__slab_free()</code>）。否則留著，避免剛還又要。釋放到 slab 用 <code>slab_update_freelist()</code> 無鎖更新，只有串列狀態要改變時才拿 <code>list_lock</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：先填滿半滿的，再開新的</b>；大 order 失敗時退回最小 order。',
  { proof: 'module <code>mode=slub</code>：1000 個 256 位元組物件佔 63 個 slab，理論最少 62.5。', cite: [SL, 'Slabs with free elements are kept on a partial list and during regular'] })

.section('只在串列身分改變時才拿鎖', {
  goal: '物件直接還回 slab 時，多數情況不碰 <code>list_lock</code>。',
  problem: '遠端 node 的物件、barn 滿了的物件，要直接還回自己的 slab。很多 CPU 同時還同一個 cache 的物件時，若每次都拿 <code>list_lock</code>，這裡就成了瓶頸。' })
.p('slab 在三種身分之間轉換：滿（不在任何串列）、部分使用（在 partial）、全空。只有<b>換身分</b>才要改串列：')
.code({ file: SL, fn: 'static void __slab_free(struct kmem_cache *s, struct slab *slab,', near: 5837, from: 'old.freelist = slab->freelist;', to: '} while (!slab_update_freelist(s, slab, &old, &new, "__slab_free"));', title: '__slab_free()（節錄：無鎖更新迴圈）',
  focus: { full: 'was_full = (old.freelist == NULL);', link: 'set_freepointer(s, tail, old.freelist);', inuse: 'new.inuse -= cnt;', skip: 'if (!was_full && new.inuse)', lock: 'spin_lock_irqsave(&n->list_lock, flags);' } })
.p('先在本地算出新的 <code>freelist</code> 和 <code>inuse</code>。如果原本不是滿的、還完也不是空的，身分沒變，一次 compare-and-exchange 就完成。否則<b>先拿鎖再做交換</b>，避免和別人改串列撞在一起。')
.fig({ type: 'table', id: 'st', cols: ['還之前', '還之後', '要做什麼', '拿 list_lock'], rows: [
    { cells: ['部分', '部分', '只改 freelist', '否'] }, { cells: ['滿', '部分', '加到 partial', '是'], cls: 'hot' },
    { cells: ['部分', '空', 'partial 夠多就還給 buddy，否則留著', '是'] }, { cells: ['滿', '空', '同上', '是'] } ] })
.aside('<p>要改這段時守的不變量：<code>list_lock</code> 保護 partial 串列和「在串列上」旗標；<code>freelist</code>/<code>inuse</code> 由 <code>slab_update_freelist</code> 原子更新，兩者分開保護。所以拿到鎖之後仍要重新確認 slab 是否在串列上（<code>on_node_partial</code>），因為批量補貨可能暫時把它拿走。</p>', { kind: 'deep' })
.conclude('<b>手法：鎖只保護「集合的成員關係」，元素內部狀態用原子更新</b>；常見情況就不必拿鎖。',
  { proof: '未確認各分支的次數：開 <code>CONFIG_SLUB_STATS</code> 後比較 <code>free_add_partial</code> 和 <code>free_slowpath</code>。', cite: [SL, 'partial->partial: if the slab was on the node partial list,'] })

.section('除錯時把快取層拿掉', {
  goal: '需要檢查每一次配置和釋放時，讓它們全部經過看得見的路徑。',
  problem: '快取層讓壞掉的物件在指標陣列裡轉很久才回到 slab。重複釋放要當場抓到，越界覆寫最晚要在那個物件釋放時抓到。' })
.p('開了除錯旗標的 cache，sheaf 容量直接是 0：')
.code({ file: SL, fn: 'static unsigned int calculate_sheaf_capacity(struct kmem_cache *s,', from: 'if (IS_ENABLED(CONFIG_SLUB_TINY) || s->flags & SLAB_DEBUG_FLAGS)', to: 'capacity = 60;', title: 'calculate_sheaf_capacity()（節錄）',
  focus: { z: 'return 0;', c4: 'capacity = 4;', c60: 'capacity = 60;' } })
.p('這幾個 <code>capacity</code> 也解釋了第 2 節的數字：大物件少囤，小物件多囤。<code>kmalloc-256</code> 這裡是 26，第 2 節量到 28，因為函式後面會把整個 sheaf 的大小進位到 kmalloc 的大小，多出的空間也用來放指標。開機參數 <code>slab_debug=FZ</code> 對某個 cache 開檢查（F）和紅區（Z），下面的 lab 就用它。')
.p('紅區不是在寫入的當下比對，平常要等物件配置或釋放時才比對。所以越界的報告指出的是<b>發現</b>的地方，不是寫壞的地方。', { cite: [SL, 'if (!check_object(s, slab, object, SLUB_RED_ACTIVE))'] })
.fig({ type: 'table', id: 'dbg', cols: ['', '原樣', 'slab_debug=FZ'], rows: [
    { cells: ['slab_size', '256', '280'] }, { cells: ['objs_per_slab', '16', '14'] }, { cells: ['sheaf_capacity', '28', '0'], cls: 'hot' }, { cells: ['1000 個物件的 slab 數', '63', '72'] } ] })
.aside('<p>KASAN（B2）是另一套，在編譯期插入檢查，存取的當下就報告，要找寫壞的那一行就用它；下回會看它抓到 use-after-free 的訊息。KFENCE 則用抽樣在正式環境抓。三者觀察角度不同，可以一起開。</p>', { kind: 'deep' })
.conclude('<b>手法：讓除錯模式關掉最佳化</b>，讓每次操作都走檢查。代價是行為和時序都變了，競爭型 bug 可能因此消失。',
  { proof: '實測（lab）：<code>sheaf_capacity</code> 28 變 0，<code>objs_per_slab</code> 16 變 14。', cite: [SL, 'For debug caches, all allocations are forced to go through a list_lock'] })

.verify('<p>跑 module <code>mode=slub</code>（指令和第 2 回的驗收相同，<code>run.sh</code> 會依序跑所有 mode）和 <code>verify/run.sh ch11-slub-b1</code>。</p>' +
  '<pre>ch11 free then alloc returns the same object: 1\nch11 1000 objects live in 63 slabs; objs[1]-objs[0]=-256\n  object_size: 256  slab_size: 256  objs_per_slab: 16  order: 0  sheaf_capacity: 28\nch11 kmalloc-64       size=64 order=0 objs=64 sheaf_capacity=60\nch11 kmalloc-256      size=256 order=0 objs=16 sheaf_capacity=28\nch11 kmalloc-4k       size=4096 order=3 objs=8 sheaf_capacity=4\nch11 kmem_cache       size=256 order=0 objs=16 sheaf_capacity=0</pre>' +
  '<p>對照目標：小物件從陣列拿；相鄰配置差 256 位元組、方向往下，因為 sheaf 是從尾端取。<code>kmem_cache</code> 自己是開機時建立的 cache，沒有 sheaf。</p>')
.next('四層快取都講完了。最後回到呼叫端：你該用哪個 API，給哪個 GFP 旗標？寫錯了怎麼發現？')
.emit();
