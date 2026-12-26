'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config'), encoding: 'utf8' });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const PA = 'mm/page_alloc.c';

// 圖 seq：945 頁 = 374 px：每頁 374/945，每段右邊留 2 px 空隙
const X0 = 8, K = 374 / 945, seg = (from, n, tone, label) => ({ shape: 'bar', x: X0 + from * K, y: tone === 'ok' ? 52 : 134, w: n * K - 2, h: 28, tone, ...(label ? { label } : {}) });
const seqItems = {
  l1: { shape: 'text', x: 8, y: 18, label: '每次加倍（實測）：拿鎖 4 次', size: 14, anchor: 'start' },
  l2: { shape: 'text', x: 8, y: 100, label: '固定 63 頁（假設）：拿鎖 15 次', size: 14, anchor: 'start' } };
let at = 0;
[63, 126, 252, 504].forEach((n, i) => { seqItems['g' + i] = seg(at, n, 'ok', String(n)); at += n; });
for (let i = 0; i < 15; i++) seqItems['f' + i] = seg(i * 63, 63, 'warn', '63');

// 圖 res：min = 5632 頁 = 212 px
const M = 166, W = 212;

P.chapter({ series: __dirname + '/series.json', n: 3 })
.recall('上回說到，buddy 能切能併，但它的串列由每個 zone 一把 <code>zone-&gt;lock</code> 保護。kernel 配置單頁的頻率極高：缺頁、slab 補貨、網路收包都在要。')

.section('讓單頁配置不碰全機的鎖', {
  goal: '多數的小配置只動自己這顆 CPU 的資料。',
  problem: '64 顆 CPU 同時缺頁，全部排隊等同一把 <code>zone-&gt;lock</code>，鎖的 cache line 在 CPU 之間彈來彈去。buddy 的演算法沒問題，問題在共享。' })
.p('解法是在每個 zone 前面，給每顆 CPU 一個小倉庫 <code>per_cpu_pages</code>（以下稱 pcp）：')
.code({ file: 'include/linux/mmzone.h', fn: 'struct per_cpu_pages {', focus: { lock: { has: 'spinlock_t lock;', refs: ['f-lock'] }, count: { has: 'int count;', refs: ['f-count'] }, high: { has: 'int high;', refs: ['f-high'] }, batch: { has: 'int batch;', refs: ['f-batch'] }, lists: { has: 'struct list_head lists[NR_PCP_LISTS];', refs: ['f-lists'] } } })
.fig({ type: 'struct', id: 'pcp', name: 'per_cpu_pages（每個 zone × 每顆 CPU）', fields: [
    { id: 'f-lock', name: 'lock', type: 'spinlock_t', note: '保護下面的串列' },
    { id: 'f-count', name: 'count', type: 'int', note: '倉庫裡現在有幾頁' },
    { id: 'f-high', name: 'high', type: 'int', note: '超過就退貨給 buddy', cls: 'hot' },
    { id: 'f-batch', name: 'batch', type: 'int', note: '一次進出貨的量', cls: 'hot' },
    { id: 'f-lists', name: 'lists[14]', type: 'list_head', note: '按 migratetype 和 order 分開' } ] })
.p('收哪些大小？order 0 到 <code>PAGE_ALLOC_COSTLY_ORDER</code>（3），加上 huge page 的大小：')
.code({ file: PA, fn: 'static inline bool pcp_allowed_order(unsigned int order)', focus: { c: 'if (order <= PAGE_ALLOC_COSTLY_ORDER)', thp: 'if (is_pmd_order(order))' } })
.p('3 種 migratetype × 4 種 order，加上 2 條 THP 串列，正好 14 條。')
.conclude('<b>手法：在共享資源前面放每 CPU 的快取，成批補貨和退貨</b>，鎖的次數除以批量。',
  { proof: 'GDB 讀到 <code>NR_PCP_LISTS=14</code>；module 讀到 <code>pcp batch=63</code>。', cite: ['include/linux/mmzone.h', '#define NR_LOWORDER_PCP_LISTS (MIGRATE_PCPTYPES * (PAGE_ALLOC_COSTLY_ORDER + 1))'] })

.section('在不關中斷的情況下安全地取貨', {
  goal: '中斷打斷了正在操作倉庫的程式，中斷裡的配置也不會死結。',
  problem: '倉庫只有本 CPU 用，直覺是關中斷就安全。但關中斷有成本，這又是最熱的路徑。不關中斷的話：程式拿著 <code>pcp-&gt;lock</code> 時來了中斷，中斷處理常式也要配置，再拿同一把鎖就永遠等不到。' })
.p('答案是<b>只試不等</b>。拿不到鎖就當快速路徑不存在：')
.code({ file: PA, fn: '#define pcp_spin_trylock(ptr)						\\', from: '#define pcp_spin_trylock(ptr)', to: '_ret = NULL;', end: '})', title: 'pcp_spin_trylock()（節錄）', focus: { pin: 'pcpu_task_pin();', this: '_ret = this_cpu_ptr(ptr);', try: 'if (!spin_trylock(&_ret->lock)) {', unpin: 'pcpu_task_unpin();', nul: '_ret = NULL;' } })
.p('<code>pcpu_task_pin()</code> 在非 RT kernel 是 <code>preempt_disable()</code>：先確保自己不會被搬到別顆 CPU，才能放心取「這顆 CPU 的」倉庫。整個函式沒有 <code>local_irq_save</code>。')
.code({ file: PA, fn: 'static struct page *rmqueue_pcplist(struct zone *preferred_zone,', from: 'pcp = pcp_spin_trylock(zone->per_cpu_pageset);', to: 'pcp_spin_unlock(pcp);', title: 'rmqueue_pcplist()（節錄）',
  focus: { t: 'pcp = pcp_spin_trylock(zone->per_cpu_pageset);', nul: 'return NULL;', fc: 'pcp->free_count >>= 1;', sel: 'list = &pcp->lists[order_to_pindex(migratetype, order)];', call: 'page = __rmqueue_pcplist(zone, order, migratetype, alloc_flags, pcp, list);' } })
.p('回傳 <code>NULL</code> 之後，呼叫者接著走 buddy，那邊用的是關中斷的鎖：')
.code({ file: PA, fn: 'struct page *rmqueue(struct zone *preferred_zone,', focus: { p: 'if (likely(pcp_allowed_order(order))) {', pcp: 'page = rmqueue_pcplist(preferred_zone, zone, order,', b: 'page = rmqueue_buddy(preferred_zone, zone, order, alloc_flags,' }, from: 'if (likely(pcp_allowed_order(order))) {', to: 'out:' , title: 'rmqueue()（節錄：兩條路）' })
.p('看下圖的 pcp 鎖那一列：中斷來了又走，鎖一直在 task 手上。如果中斷是「等」而不是「試」，task 就沒有機會放鎖，變成 Ch8 第 3 回畫過的死結：')
.fig({ type: 'timeline', id: 're',
  title: '中斷試一次拿不到，就改走 buddy',
  alt: '同一顆 CPU 的時間軸。task 拿著 pcp 鎖時被中斷；中斷試 pcp 鎖失敗，改拿 zone 鎖從 buddy 取頁，然後返回；task 接著跑，放掉 pcp 鎖',
  width: 390, height: 222,
  legend: '不按比例，四列都是同一顆 CPU。灰色那段是沒有在跑。假設 zone 鎖沒有別顆 CPU 在用；有的話，中斷只要等對方放鎖。',
  items: {
    v1: { shape: 'vline', x: 134, y: 119, h: 178 },
    v2: { shape: 'vline', x: 318, y: 119, h: 178 },
    t1: { shape: 'text', x: 134, y: 16, label: '中斷來了', size: 14 },
    t2: { shape: 'text', x: 318, y: 16, label: '中斷返回', size: 14 },
    l1: { shape: 'text', x: 6, y: 52, label: 'task', anchor: 'start', size: 14 },
    l2: { shape: 'text', x: 6, y: 96, label: '中斷', anchor: 'start', size: 14 },
    l3: { shape: 'text', x: 6, y: 144, label: 'pcp 鎖', anchor: 'start', size: 14 },
    l4: { shape: 'text', x: 6, y: 188, label: 'zone 鎖', anchor: 'start', size: 14 },
    a1: { shape: 'bar', x: 64, y: 52, w: 70, h: 28, label: '取頁中', tone: 'accent' },
    a2: { shape: 'bar', x: 134, y: 52, w: 184, h: 28, label: '停住', tone: 'mute' },
    a3: { shape: 'bar', x: 318, y: 52, w: 66, h: 28, label: '取完', tone: 'accent' },
    i1: { shape: 'bar', x: 134, y: 96, w: 78, h: 28, label: '試鎖失敗', tone: 'red' },
    i2: { shape: 'bar', x: 212, y: 96, w: 106, h: 28, label: '從 buddy 取頁', tone: 'ok' },
    p1: { shape: 'bar', x: 84, y: 144, w: 276, h: 28, label: 'task 拿著', tone: 'accent' },
    z1: { shape: 'bar', x: 222, y: 188, w: 86, h: 28, label: '中斷拿著', tone: 'ok' } },
  edges: {}, hot: ['i1'] })
.p('改走 buddy 時，等 <code>zone-&gt;lock</code> 為什麼沒問題？在非 RT kernel，<code>spin_lock_irqsave</code> 讓拿著它的 CPU 不進中斷。所以中斷裡等這把鎖時，拿著它的一定是別顆 CPU，等一下就會放。兩條路合起來是這樣：')
.fig({ type: 'flow', id: 'two', title: '兩條取貨路', nodes: [
    { id: 'a', label: 'rmqueue()', kind: 'code', col: 1, row: 2 },
    { id: 'p', label: 'trylock pcp', sub: '不關中斷', kind: 'code', col: 2, row: 1 },
    { id: 'z', label: 'zone->lock', sub: '關中斷、進 buddy', kind: 'code', col: 2, row: 3 },
    { id: 'o', label: '拿到頁', kind: 'ok', col: 3, row: 2 } ],
  edges: [ { from: 'a', to: 'p', kind: 'call', label: 'order ≤ 3' }, { from: 'a', to: 'z', kind: 'call', label: '大 order' }, { from: 'p', to: 'z', kind: 'back', label: '拿不到' }, { from: 'p', to: 'o', kind: 'data' }, { from: 'z', to: 'o', kind: 'data' } ] })
.aside('<p>舊版 kernel 和很多文章寫「pcp 靠關中斷保護」。現在不是。寫在中斷或 NMI 附近的程式時，不能假設 pcp 一定拿得到。<code>CONFIG_PREEMPT_RT</code> 下 pin 改用 <code>migrate_disable()</code>，配置器仍可被高優先權的行程搶佔。</p>', { kind: 'deep' })
.conclude('<b>手法：可重入問題用 trylock 加一條備用路徑解決</b>，熱路徑不付關中斷的代價。',
  { proof: '原始碼的 <code>pcp_spin_trylock</code> 只有 pin 和 <code>spin_trylock</code>；<code>zone-&gt;lock</code> 用 <code>spin_lock_irqsave</code>。拿鎖失敗的次數未量測。', cite: [PA, 'spin_trylock may fail due to a parallel drain or IRQ reentrancy.', 3390] })

.section('讓進貨量自己跟著需求長大', {
  goal: '配置一直很猛時一次多拿一些，冷清時少囤一些。',
  problem: '批量太小，還是常常要拿 <code>zone-&gt;lock</code>。批量太大，每顆 CPU 囤一大堆別人用不到的頁，而且拿鎖的時間變長。固定值兩邊不討好。' })
.p('要的那一條串列空了才進貨，其他串列有貨也不算。進多少由 <code>nr_pcp_alloc()</code> 決定：')
.code({ file: PA, fn: 'static int nr_pcp_alloc(struct per_cpu_pages *pcp, struct zone *zone, int order)', from: 'batch = (base_batch << pcp->alloc_factor);', to: 'batch = min(batch, max_nr_alloc);', title: 'nr_pcp_alloc()（節錄）',
  focus: { b: 'batch = (base_batch << pcp->alloc_factor);', grow: 'pcp->alloc_factor++;', cap: 'batch = min(batch, max_nr_alloc);' } })
.p('連續只配置不釋放，<code>alloc_factor</code> 就加一，下次進兩倍。一有釋放它就減半。真正進貨時拿一次鎖，搬一整批：')
.code({ file: PA, fn: 'static int rmqueue_bulk(struct zone *zone, unsigned int order,', from: 'spin_lock_irqsave(&zone->lock, flags);', to: 'spin_unlock_irqrestore(&zone->lock, flags);', title: 'rmqueue_bulk()（節錄）',
  focus: { l: 'spin_lock_irqsave(&zone->lock, flags);', f: 'for (i = 0; i < count; ++i) {', t: 'list_add_tail(&page->pcp_list, list);' } })
.p('退貨的方向對稱。超過 <code>high</code> 就分批交還 buddy：')
.code({ file: PA, fn: 'static bool free_frozen_page_commit(struct zone *zone,', from: 'high = nr_pcp_high(pcp, zone, batch, free_high);', to: 'free_pcppages_bulk(zone, to_free_batched, pcp, pindex);', title: 'free_frozen_page_commit()（節錄）',
  focus: { h: 'if (pcp->count < high)', w: 'while (to_free > 0 && pcp->count > 0) {', b: 'free_pcppages_bulk(zone, to_free_batched, pcp, pindex);' } })
.p('加倍省下多少次鎖？比較兩列的格子數：')
.fig({ type: 'timeline', id: 'seq', title: '一次多搬一些，就少拿幾次鎖',
  alt: '同樣搬 945 頁。每次加倍是 63、126、252、504 四批，拿 4 次鎖；固定每次 63 頁要 15 批，拿 15 次鎖',
  width: 390, height: 160,
  legend: '一格是拿一次 zone->lock 搬進來的一批，格子裡是頁數。寬度按頁數比例，不是時間。兩列都是 945 頁。',
  items: seqItems, edges: {} })
.p('上列是 module 量到的，四次進貨發生在第 187、250、376、628 次配置。進貨量是 <code>count</code>（所有串列的總和）的增加量加 1，例如 2374 → 2436 是 63 頁，因為觸發進貨的那一頁馬上被拿走。加倍有上限，<code>alloc_factor</code> 在 B1 最多加到 5（<code>CONFIG_PCP_BATCH_SCALE_MAX</code>）。')
.aside('<p>開頭 187 次沒有進貨，是因為倉庫裡本來就有存貨。交還時一次只處理一批，中間放掉 <code>pcp-&gt;lock</code> 再重拿，避免鎖佔太久；重拿後發現被搬到別顆 CPU 就放棄。非本地 node 的倉庫會在閒置時清空（<code>drain_zone_pages()</code>）。</p>', { kind: 'deep' })
.conclude('<b>手法：批量隨行為自適應</b>，連續要就加倍，一釋放就收斂。',
  { proof: 'module <code>mode=pcp</code> 量到四次進貨的間隔是 63、126、252、504 頁，每次加倍。', cite: [PA, 'subsequent allocation of order-0 pages without any freeing.'] })

.section('沿著備援表找第一個合格的 zone', {
  goal: '快速路徑只做便宜的檢查，找到第一個有餘裕的 zone 就拿。',
  problem: '有多個 node、多個 zone 時，要按順序看。每個 zone 都先確認不會拿到水位以下；同時還想盡量留在本地 node、盡量不打亂 migratetype 分區。' })
.p('<code>__alloc_frozen_pages_noprof()</code> 是整個配置器的入口。它先用保守的 <code>ALLOC_WMARK_LOW</code> 試一次，失敗才進慢路徑：')
.code({ file: PA, fn: 'struct page *__alloc_frozen_pages_noprof(gfp_t gfp, unsigned int order,', from: 'page = get_page_from_freelist(alloc_gfp, order, fastpath_alloc_flags, &ac);', to: 'page = __alloc_pages_slowpath(alloc_gfp, order, &ac);', title: '__alloc_frozen_pages_noprof()（節錄）',
  focus: { fast: 'page = get_page_from_freelist(alloc_gfp, order, fastpath_alloc_flags, &ac);', slow: 'page = __alloc_pages_slowpath(alloc_gfp, order, &ac);' } })
.p('<code>get_page_from_freelist()</code> 走訪 zonelist。每個 zone 先看水位，不過就換下一個：')
.code({ file: PA, fn: 'get_page_from_freelist(gfp_t gfp_mask, unsigned int order, int alloc_flags,', from: 'mark = wmark_pages(zone, alloc_flags & ALLOC_WMARK_MASK);', to: 'gfp_mask, alloc_flags, ac->migratetype);', title: 'get_page_from_freelist()（節錄：單一 zone 的判斷）', skip: [['if (cond_accept_memory(zone, order, alloc_flags))', 'goto try_this_zone;'], ['if (deferred_pages_enabled()) {', 'goto try_this_zone;'], ['if (!node_reclaim_enabled() ||', 'continue;', undefined, 3990]],
  focus: { m: 'mark = wmark_pages(zone, alloc_flags & ALLOC_WMARK_MASK);', w: 'if (!zone_watermark_fast(zone, order, mark,', n: 'if (alloc_flags & ALLOC_NO_WATERMARKS)', r: 'page = rmqueue(preferred_zone, zone, order,' } })
.fig({ type: 'flow', id: 'gp', title: '快速路徑的篩選', nodes: [
    { id: 'l', label: '下一個 zone', sub: '照 zonelist', kind: 'code', col: 1, row: 1 },
    { id: 'w', label: '過水位？', sub: '不過就換下一個', kind: 'note', col: 2, row: 1 },
    { id: 'r', label: 'rmqueue()', sub: 'pcp 或 buddy', kind: 'code', col: 3, row: 1 },
    { id: 's', label: 'slowpath', sub: '整輪沒有', kind: 'bad', col: 2, row: 2 } ],
  edges: [ { from: 'l', to: 'w', kind: 'call' }, { from: 'w', to: 'r', kind: 'pass', label: '過' }, { from: 'w', to: 's', kind: 'drop', label: '整輪都不過' } ] })
.aside('<p>進迴圈前還有兩個調整。<code>ALLOC_NOFRAGMENT</code>（第 2 回）讓第一輪不准借別的型別的小塊，整個 pageblock 都空的仍可借。本地 node 看過一輪還拿不到，才放寬。<code>spread_dirty_pages</code> 讓打算寫入的 page cache 頁分散到各 node。入口處還做 <code>current_gfp_context()</code>，第 6 回會講。</p>', { kind: 'deep' })
.conclude('<b>手法：先用保守的條件試一次便宜的路，失敗才花成本算精確的參數。</b>',
  { proof: 'B1 只有一個有頁的 zone，所以整輪只看一個 zone；驗收的兩種配置都走這個迴圈。', cite: [PA, 'The fast path uses conservative alloc_flags to succeed only until'] })

.section('用水位決定誰能拿保留量', {
  goal: '一般呼叫者在 <code>min</code> 就停手，不能睡的急件可以再往下拿一段。',
  problem: '記憶體快用完時，兩種人來要：一種可以睡著等回收；一種在中斷裡，拿不到就丟封包。應該讓誰拿最後那幾千頁？' })
.p('取貨前要先過水位檢查。「能用到多深」由 <code>alloc_flags</code> 決定：')
.code({ file: PA, fn: 'bool __zone_watermark_ok(struct zone *z, unsigned int order, unsigned long mark,', from: 'if (unlikely(alloc_flags & ALLOC_RESERVES)) {', to: 'if (free_pages <= min + z->lowmem_reserve[highest_zoneidx])', title: '__zone_watermark_ok()（節錄）',
  focus: { half: 'min -= min / 2;', q: 'min -= min / 4;', oom: 'if (alloc_flags & ALLOC_OOM)', chk: 'if (free_pages <= min + z->lowmem_reserve[highest_zoneidx])' } })
.p('兩個旗標疊起來：有 <code>__GFP_HIGH</code> 先砍一半，又不能睡（<code>ALLOC_NON_BLOCK</code>）再砍四分之一。<code>GFP_ATOMIC</code> 兩者都有，所以能一直拿到空閒頁只剩 <code>min</code> 的 3/8。這兩個內部旗標在慢路徑上這樣設定：')
.code({ file: PA, fn: 'alloc_flags_slowpath(gfp_t gfp_mask, unsigned int order)', from: 'if (gfp_mask & __GFP_HIGH)', to: 'alloc_flags |= alloc_flags_nonblocking(gfp_mask, order);', title: 'alloc_flags_slowpath()（節錄：前半）', focus: { h: 'alloc_flags |= ALLOC_MIN_RESERVE;', k: 'alloc_flags |= ALLOC_KSWAPD;', nb: 'alloc_flags |= alloc_flags_nonblocking(gfp_mask, order);' } })
.p('還有更深的一層。<code>PF_MEMALLOC</code>（正在回收記憶體的行程）和 <code>__GFP_MEMALLOC</code> 完全不看水位：')
.code({ file: PA, fn: 'static inline int __gfp_pfmemalloc_flags(gfp_t gfp_mask)', focus: { no: 'if (unlikely(gfp_mask & __GFP_NOMEMALLOC))', mem: 'if (gfp_mask & __GFP_MEMALLOC)', pf: { has: 'if (current->flags & PF_MEMALLOC)', near: 4625 }, oom: 'return ALLOC_OOM;' } })
.p('把四種人放在一起比。長條伸得越右邊，停手時剩下的空閒頁越少：')
.fig({ type: 'tree', id: 'res', title: '不同的人，停手的地方不同',
  alt: '四種呼叫者能把空閒頁用到剩多少：一般配置剩 min 5632 頁，OOM 受害者剩一半 2816 頁，GFP_ATOMIC 剩八分之三 2112 頁，回收中的行程可以用到 0',
  width: 390, height: 222,
  legend: 'min 到 0 按比例，min 以上不按比例。數字是 B1 的 min = 5632 頁。省略 lowmem_reserve 和 watermark_boost。',
  items: {
    h0: { shape: 'text', x: 6, y: 18, label: '右端是停手處', size: 14, anchor: 'start' },
    hm: { shape: 'text', x: M, y: 18, label: 'min', size: 14 },
    hz: { shape: 'text', x: M + W, y: 18, label: '0', size: 14 },
    v: { shape: 'vline', x: M, y: 122, h: 184 },
    n1: { shape: 'text', x: 6, y: 54, label: '一般配置', size: 14, anchor: 'start' },
    b1: { shape: 'bar', x: 112, y: 54, w: M - 112, h: 28, tone: 'ok' },
    e1: { shape: 'text', x: M + 8, y: 54, label: '剩 5632 就停', size: 14, anchor: 'start' },
    n2: { shape: 'text', x: 6, y: 100, label: 'OOM 受害者', size: 14, anchor: 'start' },
    b2: { shape: 'bar', x: 112, y: 100, w: M - 112 + W / 2, h: 28, label: '剩 2816（1/2）', tone: 'warn' },
    n3: { shape: 'text', x: 6, y: 146, label: 'GFP_ATOMIC', size: 14, anchor: 'start' },
    b3: { shape: 'bar', x: 112, y: 146, w: M - 112 + W * 5 / 8, h: 28, label: '剩 2112（3/8）', tone: 'accent' },
    n4: { shape: 'text', x: 6, y: 192, label: '回收中的行程', size: 14, anchor: 'start' },
    b4: { shape: 'bar', x: 112, y: 192, w: M - 112 + W, h: 28, label: '可以用到 0', tone: 'red' } },
  edges: {}, hot: ['b3'] })
.p('四條都從左邊開始，所以保留量不是切成幾段分給不同的人，只是各自停手的地方不同。3/8 的算法是先砍一半，再砍掉剩下的四分之一：5632 → 2816 → 2112。')
.conclude('<b>手法：保留量分層開放，越不能失敗、越能幫忙還記憶體的人拿得越深。</b>',
  { proof: '下面的 驗收 量到 <code>GFP_NOWAIT</code> 停在 99% of min，<code>GFP_ATOMIC</code> 接著拿到只剩約 3/8 min。99% 是和當時抬高後的 <code>min</code>（7168）比，3/8 是和開機時的 <code>min</code>（5632）比。', cite: [PA, '__GFP_HIGH allows access to 50% of the min reserve as well'] })

.verify('<p>module <code>mode=reserve</code> 先用 <code>GFP_NOWAIT</code> 拿到失敗，再用 <code>GFP_ATOMIC</code> 拿到失敗，記下停下來時的空閒頁（扣掉 CMA 區），最後全部還回去。<code>nopcp=1</code> 把 pcp 暫時改成一次只進 1 頁（只限這個實驗）。SMP=1。<code>run.sh</code> 依序跑所有 mode，看 <code>mode=reserve</code> 那兩段。頁數每次開機都略有不同。</p>' +
  '<pre>tools/module.sh apps/ch11-lab b1\ntools/vm.sh env SMP=1 MODS=apps/ch11-lab/mm11.ko TEST=apps/ch11-lab/run.sh tools/qemu.sh b1</pre>' +
  '<pre>mode=reserve\nch11 GFP_NOWAIT got 222818 pages, stopped at free-cma=4444 (min now 5632, 78%)\nch11 then GFP_ATOMIC got 4032 more, stopped at free-cma=412 (min now 7168, 5%)\nmode=reserve nopcp=1\nch11 GFP_NOWAIT got 222115 pages, stopped at free-cma=7162 (min now 7168, 99%)\nch11 then GFP_ATOMIC got 5058 more, stopped at free-cma=2104 (min now 7168, 29%)</pre>' +
  '<p>先記住預期：<code>NOWAIT</code> 應該停在 <code>min</code>，<code>ATOMIC</code> 應該停在 3/8 <code>min</code>。</p><p>讀法。第二組最乾淨：<code>NOWAIT</code> 停在 7162，就是當時的 <code>min</code> 7168。這個 7168 不是開機時的 5632，因為借用別型別的記憶體觸發了 <code>watermark_boost</code>。<code>ATOMIC</code> 停在 2104，約等於 5632 的 3/8（2112）：<code>zone_watermark_fast()</code> 對 order 0 的 <code>__GFP_HIGH</code> 請求忽略 boost。第一組低於理論值，因為水位只在進貨<b>之前</b>檢查，一大批進貨可以衝過線。所以水位是軟的界線。</p>')
.next('NOWAIT 停在 <code>min</code> 就放棄了。能睡的呼叫者不會放棄，他有一整條慢路徑可走。')
.emit();
