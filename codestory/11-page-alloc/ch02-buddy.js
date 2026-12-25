'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config'), encoding: 'utf8' });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const PA = 'mm/page_alloc.c';
const PH = 'mm/page_alloc.h';

// 圖的資料
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const TONE = { 固定: 'red', 給: 'accent', 空: 'ok', 用: 'plain' };
const row = (pre, xs, y, w, h, labs) => Object.fromEntries(labs.map((l, i) => [pre + i, B(xs[i], y, w, h, l, { tone: TONE[l] })]));
const X8 = [31, 77, 123, 169, 221, 267, 313, 359], XL = [35, 77, 119, 161], XR = [229, 271, 313, 355];
const BUD = { type: 'tree', id: 'bud', title: '隔壁不一定是 buddy', alt: '四塊 16 頁兩兩配對併成 32 頁，再併成 64 頁；0x10 和 0x20 相鄰但不同對',
  width: 390, height: 300, legend: '格子裡的數字是開頭的 pfn，寫相對值。綠色是 0x10 往上併的那一組。只畫到 64 頁，還能繼續往上併。',
  items: { l4: L(8, 18, '16 頁'), no: T(195, 18, '相鄰，不能併', { tone: 'red' }),
    a: B(52, 62, 84, 52, '0x00', { sub: 'buddy 0x10', tone: 'ok' }), b: B(144, 62, 84, 52, '0x10', { sub: 'buddy 0x00', tone: 'ok' }), c: B(246, 62, 84, 52, '0x20', { sub: 'buddy 0x30' }), d: B(338, 62, 84, 52, '0x30', { sub: 'buddy 0x20' }),
    l5: L(8, 124, '32 頁'), ab: B(98, 166, 176, 52, '0x00', { sub: 'buddy 0x20', tone: 'ok' }), cd: B(292, 166, 176, 52, '0x20', { sub: 'buddy 0x00' }),
    l6: L(8, 228, '64 頁'), all: B(195, 268, 370, 48, '0x00', { sub: 'buddy 0x40' }) },
  edges: { e1: { from: 'a', to: 'ab' }, e2: { from: 'b', to: 'ab' }, e3: { from: 'c', to: 'cd' }, e4: { from: 'd', to: 'cd' }, e5: { from: 'ab', to: 'all' }, e6: { from: 'cd', to: 'all' } }, hot: ['no', 'b', 'c'] };
const FRAG = { type: 'tree', id: 'frag', title: '一頁搬不走，整塊都拼不回來', alt: '不分區時兩塊各有一格固定的頁，都不完整；分區後固定的頁集中在左塊，右塊完整',
  width: 390, height: 270, legend: '一大框是一個 2 MiB 的 pageblock，一格代表很多頁。「固定」是裡面有搬不走的頁。可搬的頁當作已經搬走，畫成空。',
  items: { t1: L(8, 18, '不分區：散在兩塊'), F1: B(100, 66, 186, 56), F2: B(290, 66, 186, 56), ...row('x', X8, 66, 42, 40, ['空', '固定', '空', '空', '空', '空', '固定', '空']), v1: T(195, 114, '兩塊都不完整', { tone: 'red' }),
    t2: L(8, 154, '分區：集中在一塊'), G1: B(100, 202, 186, 56), G2: B(290, 202, 186, 56), ...row('y', X8, 202, 42, 40, ['固定', '固定', '空', '空', '空', '空', '空', '空']), v2: T(290, 250, '這塊完整，可以給 2 MiB', { tone: 'ok' }) },
  edges: {}, hot: ['v1', 'v2'] };
const FB = { type: 'tree', id: 'fb', title: '借整塊，下次就不用再借', alt: '左邊 claim 把整塊改成不可搬區，剩下的空頁也歸過來；右邊 steal 只拿一格，區的類型不變',
  width: 390, height: 300, legend: '一大框是一個 pageblock，一格代表很多頁，假設這次是不可搬的請求，剛好要一格。「用」是使用中的可搬的頁，「給」是交給這次請求的頁。',
  items: { h1: T(98, 16, '空的達一半：claim'), h2: T(292, 16, '不到一半：steal'),
    n1: T(98, 44, '可搬區'), P: B(98, 84, 180, 54), ...row('a', XL, 84, 38, 38, ['空', '用', '空', '空']), n2: T(292, 44, '可搬區'), Q: B(292, 84, 180, 54), ...row('b', XR, 84, 38, 38, ['空', '用', '用', '用']),
    R: B(98, 192, 180, 54), ...row('c', XL, 192, 38, 38, ['給', '用', '空', '空']), n3: T(98, 238, '改成不可搬區', { tone: 'ok' }), S: B(292, 192, 180, 54), ...row('d', XR, 192, 38, 38, ['給', '用', '用', '用']), n4: T(292, 238, '還是可搬區', { tone: 'red' }),
    v1: T(98, 272, '剩下的空頁也歸過來'), v2: T(292, 272, '混進搬不走的頁') },
  edges: { e1: { from: 'P', to: 'R' }, e2: { from: 'Q', to: 'S' } }, hot: ['n3', 'n4'] };

P.chapter({ series: __dirname + '/series.json', n: 2 })
.recall('上回說到，每個 page frame 有一個 <code>struct page</code>，frame 分在 node 和 zone 裡，每個 zone 有三條水位線。現在要在一個 zone 裡挑出空的 frame，而且常常要一次挑很多個連續的。')

.section('按大小分開放空閒記憶體', {
  goal: '要多大的一塊，就直接到那一格拿，不用掃描。',
  problem: '課本最簡單的做法是一張 bitmap，一個 bit 代表一頁。要 16 個連續空頁就得掃描，記憶體越大越慢。空閒串列也不行：它只告訴你哪些頁是空的，不告訴你哪些是相鄰的。' })
.p('Linux 只處理大小是<b>二的次方</b>的塊。<code>order</code> 就是次方數：order 0 是 1 頁，order 4 是 16 頁。每個 zone 替每個 order 準備一個 <code>free_area</code>：')
.code({ file: 'include/linux/mmzone.h', fn: 'struct free_area {', focus: { l: { has: 'struct list_head	free_list[MIGRATE_TYPES];', refs: ['fa4', 'fa10'] }, n: { has: 'unsigned long		nr_free;', refs: ['fa4'] } } })
.p('<code>free_list</code> 不只一條，每種 migratetype 一條（下面第四節說明）。<code>MAX_PAGE_ORDER</code> 是 10，所以一次最多要到 1024 頁，也就是 4 MiB。')
.fig({ type: 'table', id: 'fa', cols: ['order', '一塊的大小', 'free_area[order] 掛的是'], rows: [
    { id: 'fa0', cells: ['0', '4 KiB', '單頁'] }, { id: 'fa4', cells: ['4', '64 KiB', '16 頁一塊的開頭頁'] },
    { id: 'fa9', cells: ['9', '2 MiB', '一個 pageblock 大小（huge page）'] }, { id: 'fa10', cells: ['10', '4 MiB', '最大的塊'] } ] })
.p('每一塊只把<b>開頭那一頁</b>掛上串列。那一頁標成 <code>PageBuddy</code>，order 記在 <code>private</code>：')
.code({ file: PA, fn: 'static inline void set_buddy_order(struct page *page, unsigned int order)', focus: { o: 'set_page_private(page, order);', f: '__SetPageBuddy(page);' } })
.aside('<p>在 VM 裡看 <code>/proc/buddyinfo</code>，一行就是一個 zone 的 11 個 <code>nr_free</code>。B1 開機完長這樣：<code>Node 0, zone DMA 1 1 2 1 1 3 3 3 4 4 228</code>。最右邊是 order 10 的塊數，228 塊 × 4 MiB，絕大部分記憶體還完整。實際數字每次開機略有不同。</p>', { kind: 'deep' })
.conclude('<b>手法：按大小分桶，讓「找一塊夠大的」從掃描變成查幾個串列頭。</b>',
  { proof: 'GDB 讀到 <code>NR_PAGE_ORDERS=11</code>、<code>sizeof(struct free_area)=104</code>（<code>verify/run.sh ch11-zone-b1</code>）。', cite: ['include/linux/mmzone.h', '#define MAX_PAGE_ORDER 10'] })

.section('從大塊切出需要的大小', {
  goal: '需要的 order 沒貨時，拿更大的塊切開，剩下的一塊不漏地放回去。',
  problem: '要 order 4，但 <code>free_area[4]</code> 到 <code>free_area[6]</code> 都是空的，只有 <code>free_area[7]</code> 有一塊 128 頁。直接給出去浪費 112 頁。切下 16 頁後，剩下 112 頁不是二的次方。' })
.p('先找：從需要的 order 往上找第一個非空的串列。')
.code({ file: PA, fn: 'struct page *__rmqueue_smallest(struct zone *zone, unsigned int order,', from: 'for (current_order = order; current_order < NR_PAGE_ORDERS; ++current_order) {', to: 'return page;', title: '__rmqueue_smallest()（節錄：主迴圈）',
  focus: { loop: 'for (current_order = order; current_order < NR_PAGE_ORDERS; ++current_order) {', get: 'page = get_page_from_free_area(area, migratetype);', ex: 'page_del_and_expand(zone, page, order, current_order,' } })
.p('再切：每一輪把目前的塊砍成兩半，<b>後半放回串列</b>，前半繼續砍。')
.code({ file: PA, fn: 'static inline unsigned int expand(struct zone *zone, struct page *page, int low,', focus: { while: 'while (high > low) {', half: 'size >>= 1;', put: { has: '__add_to_free_list(&page[size], zone, high, migratetype, false);', refs: ['s64', 's32', 's16'] }, mark: 'set_buddy_order(&page[size], high);' } })
.fig({ type: 'memory', id: 'split', title: '128 頁切出 16 頁', states: [
    { name: '切之前', regions: [ { id: 'all', label: 'order 7（128 頁）', w: 16, cls: 'info' } ], ptrs: [ { id: 'pg', label: 'page', at: 'all' } ] },
    { name: '切完', note: '三次迴圈，三塊回到串列', regions: [
        { id: 's16x', label: '交給呼叫者', sub: '16 頁', w: 2, cls: 'hot' }, { id: 's16', label: 'order 4', sub: '16 頁', w: 2, cls: 'data' },
        { id: 's32', label: 'order 5', sub: '32 頁', w: 4, cls: 'data' }, { id: 's64', label: 'order 6', sub: '64 頁', w: 8, cls: 'data' } ],
      ptrs: [ { id: 'pg', label: 'page', at: 's16x' } ] } ],
  caption: '迴圈先放 64，再放 32，最後放 16。呼叫者拿到最低位址的那一段。' })
.aside('<p><code>expand()</code> 的註解說切分順序是刻意的：小塊依實體位址順序交出去，區塊裝置比較容易把它們合併成一個大的 scatter-gather 項目。不要隨手改這個順序。</p>', { kind: 'deep' })
.conclude('切分就是重複「砍半、放回後半」，最多做 <code>MAX_PAGE_ORDER</code> 次，不搜尋。',
  { proof: 'module <code>mode=buddy</code>：一次 order-4 配置讓串列變化 <code>order4:+1 order5:+1 order6:+1 order7:-1</code>。', cite: [PA, 'The order of subdivision here is critical for the IO subsystem.'] })

.section('用位元運算找到可以併回去的鄰居', {
  goal: '一塊被還回來時，跟旁邊的空塊併成更大的塊，一直併到不能併。',
  problem: '只切不併，用久了就只剩小塊。合併的難處是：怎麼知道「哪一塊」可以跟我併，而且不用在串列裡找？' })
.p('規定很嚴：兩塊只有「由同一個大塊切出來」才能併。這樣的兩塊叫 <b>buddy</b>，位址只差一個 bit：')
.code({ file: PH, fn: '__find_buddy_pfn(unsigned long page_pfn, unsigned int order)', focus: { x: 'return page_pfn ^ (1 << order);' } })
.p('找到位置還不夠，那一頁必須真的是「空的、同樣大小、同一個 zone」：')
.code({ file: PH, fn: 'static inline bool page_is_buddy(struct page *page, struct page *buddy,', focus: { free: 'if (!page_is_guard(buddy) && !PageBuddy(buddy))', ord: 'if (buddy_order(buddy) != order)', zone: 'if (page_zone_id(page) != page_zone_id(buddy))' } })
.p('合併的主迴圈就是把這兩件事重複做：')
.code({ file: PA, fn: 'static inline void __free_one_page(struct page *page,', from: 'while (order < MAX_PAGE_ORDER) {', to: 'set_buddy_order(page, order);', title: '__free_one_page()（節錄：合併迴圈）', skip: [['if (unlikely(order >= pageblock_order)) {', 'goto done_merging;', undefined, 1010], ['if (page_is_guard(buddy)) {', '__del_page_from_free_list(buddy, zone, order, buddy_mt);'], ['if (unlikely(buddy_mt != migratetype)) {', 'change_pageblock_range(buddy, order, migratetype);']],
  focus: { find: 'buddy = find_buddy_page_pfn(page, pfn, order, &buddy_pfn);', done: 'goto done_merging;', comb: 'combined_pfn = buddy_pfn & pfn;', up: 'order++;', set: 'set_buddy_order(page, order);' } })
.p(`<code>buddy_pfn &amp; pfn</code> 取兩者中較小的那個，就是併起來之後的開頭。併完的 order 加一，回到迴圈再找下一層的 buddy。`)
.p('下圖是四塊連續的 16 頁。看中間的 0x10 和 0x20：它們緊鄰，卻各自要跟另一邊的那塊併。')
.fig(BUD)
.p('拿 0x10 驗算。buddy 是 <code>0x10 ^ 0x10 = 0x00</code>，併起來的開頭是 <code>0x10 &amp; 0x00 = 0x00</code>。所以每一層只有一塊能跟我併。那一塊不是空的，或已經被切小了，就停在這一層。')
.aside('<p>注意合併的前提是 <code>zone-&gt;lock</code> 已經拿著（<code>free_one_page()</code> 負責拿）。在 <code>__free_one_page()</code> 裡加任何可能睡眠的事都是 bug。合併超過 pageblock 大小時，還要確認兩邊的 migratetype 可以混在一起（<code>migratetype_is_mergeable</code>），否則隔離區和保留區的帳會亂掉。</p>', { kind: 'warn' })
.p('互動版本：', { walk: { href: '../../codeviz/11-page-alloc/buddy.html', label: '逐步看一次切分與合併' } })
.aside('<p>兩個細節。第一，<code>buddy_merge_likely()</code> 如果發現「更高一層的 buddy 也是空的」，把這塊掛到串列尾端，讓它晚一點被拿走，等鄰居也還回來就能併兩層。第二，<code>compaction_capture()</code> 讓正在做 compaction 的行程可以直接截走剛好合併出的塊，不讓別人搶走。</p>', { kind: 'deep' })
.conclude('<b>手法：讓「誰跟誰可以合併」由位址本身決定</b>，合併就不需要任何額外的查找結構。',
  { proof: 'module <code>mode=buddy</code>：把剛才那塊還回去，串列變化是 <code>order4:-1 order5:-1 order6:-1 order7:+1</code>，三層一路併回原樣；pfn <code>0x44b80</code> 是 16 的倍數。', cite: [PH, 'B2 = B1 ^ (1 << O)'] })

.section('把搬不動的記憶體關在同一區', {
  goal: '即使總空閒量很多，也盡量保住完整的大塊。',
  problem: '有些頁搬得走：使用者行程的匿名頁可以複製到別處再改 page table。有些搬不走：kernel 用 <code>kmalloc</code> 拿的記憶體，到處都有指標指著它。一個搬不走的頁落在 2 MiB 的區塊中間，那 2 MiB 就永遠併不回去。這叫外部碎片化。' })
.p('Linux 把記憶體按 <code>pageblock</code>（B1 是 order 9，2 MiB）分區，每一區標一種 <b>migratetype</b>，空閒串列也分開。下圖兩列的「固定」一樣多，看散開和集中各毀掉幾塊：')
.fig(FRAG)
.p('搬不走的頁沒有變少，只是集中了，就多保住一塊完整的 2 MiB。型別有這幾種：')
.code({ file: 'include/linux/mmzone.h', fn: 'enum migratetype {', from: 'enum migratetype {', to: 'MIGRATE_HIGHATOMIC = MIGRATE_PCPTYPES,', title: 'enum migratetype（節錄：前半）', focus: { u: 'MIGRATE_UNMOVABLE,', m: 'MIGRATE_MOVABLE,', r: 'MIGRATE_RECLAIMABLE,' } })
.p('呼叫端的旗標決定型別。轉換是兩個位元的移位：')
.code({ file: PH, fn: 'static inline int gfp_migratetype(const gfp_t gfp_flags)', from: '/* Group based on mobility */', to: 'return (__force unsigned long)', title: 'gfp_migratetype()（節錄）', focus: { ret: 'return (__force unsigned long)' } })
.p('自己的型別沒貨時，才借別人的。借的順序有一張表：')
.code({ file: PA, fn: 'static int fallbacks[MIGRATE_PCPTYPES][MIGRATE_PCPTYPES - 1] = {', focus: { u: '[MIGRATE_UNMOVABLE]   = {', m: '[MIGRATE_MOVABLE]     = {', r: '[MIGRATE_RECLAIMABLE] = {' } })
.p('借法分兩種，危害不同。<b>claim</b>：把整個 pageblock 改成自己的型別。<b>steal</b>：只拿一塊，區塊型別不變。')
.p('下圖是一個不可搬的請求：自己的串列沒貨，可回收區也沒貨，只能向可搬區借。區塊裡「空的加上相容的」頁達到一半，就用左邊的 claim；不到一半，才用右邊的 steal。')
.fig(FB)
.p('左邊下次再要，自己的串列就有貨。右邊下次又得借，而且那塊可搬區從此拼不回完整的 2 MiB，除非搬不走的頁自己被釋放。所以 kernel 先試 claim，不成才 steal。')
.p('程式也照這個順序試：自己的串列、claim、steal。<code>*mode</code> 只是記住上次試到哪一步，一次搬很多頁時不用每頁從頭試。')
.code({ file: PA, fn: '__rmqueue(struct zone *zone, unsigned int order, int migratetype,', from: 'switch (*mode) {', to: 'return NULL;', title: '__rmqueue()（節錄：依碎片化風險由低到高嘗試）', skip: [['if (alloc_flags & ALLOC_CMA) {', '*mode = RMQUEUE_CMA;']],
  focus: { n: 'page = __rmqueue_smallest(zone, order, migratetype);', c: 'page = __rmqueue_claim(zone, order, migratetype, alloc_flags);', s: 'page = __rmqueue_steal(zone, order, migratetype);' } })
.p('一半的門檻寫在 claim 裡。有一個例外：找到的空塊本身已經有一個 pageblock 那麼大時，直接改型別，不看比例。')
.code({ file: PA, fn: 'try_to_claim_block(struct zone *zone, struct page *page,', from: 'if (free_pages + alike_pages >= (1 << (pageblock_order-1)) ||', to: 'return __rmqueue_smallest(zone, order, start_type);', title: 'try_to_claim_block()（節錄）', focus: { half: 'if (free_pages + alike_pages >= (1 << (pageblock_order-1)) ||', mv: '__move_freepages_block(zone, start_pfn, block_type, start_type);' } })
.aside('<p><code>MIGRATE_HIGHATOMIC</code> 是給不能睡且帶 <code>__GFP_HIGH</code>（例如 <code>GFP_ATOMIC</code>）的高 order 配置預留的區塊。<code>MIGRATE_CMA</code> 是開機時劃給 DMA 大塊的區域，平常只借給可搬的配置，需要時把它們搬走。<code>MIGRATE_ISOLATE</code> 用在熱拔除和 <code>alloc_contig</code>。</p><p>常見的觀察方法：<code>/proc/pagetypeinfo</code> 看每種型別有多少塊；tracepoint <code>mm_page_alloc_extfrag</code> 在每次借用別型別時觸發。</p><p>從 <code>ZONE_NORMAL</code> 開始找的請求，快速路徑通常還會帶 <code>ALLOC_NOFRAGMENT</code>：先不准借小塊，整個 pageblock 都空的才借。本地 node 看過一輪還拿不到，才放寬。B1 的記憶體都在 <code>ZONE_DMA</code>，預設不會帶這個旗標。</p>', { kind: 'deep' })
.conclude('<b>手法：把生命週期和可搬性相近的物件放在一起</b>，讓碎片化只發生在本來就搬不走的區域。',
  { proof: 'GDB 讀到 <code>MIGRATE_PCPTYPES=3 MIGRATE_TYPES=6</code>（CMA 與 ISOLATE 有開）。借用的次數未量測：要看可 <code>echo 1 &gt; /sys/kernel/tracing/events/kmem/mm_page_alloc_extfrag/enable</code>。', cite: [PA, 'fragmentations if they fell back to allocating from a movable block'] })

.section('替不能睡的大塊請求預留整區', {
  goal: '中斷裡要幾頁連續記憶體時，不會因為碎片化就拿不到。',
  problem: '網路驅動在中斷裡常要 2 到 8 頁的連續緩衝區。它不能睡，所以不能自己去搬頁、回收。如果完整的大塊早就被其他配置切碎，它只能失敗。' })
.p('做法是<b>邊用邊存</b>：order 大於 0、不能睡、帶 <code>__GFP_HIGH</code> 的請求（例如 <code>GFP_ATOMIC</code>）會帶內部旗標 <code>ALLOC_HIGHATOMIC</code>。它在快速路徑（<code>low</code> 水位）拿不到、進慢路徑以 <code>WMARK_MIN</code> 配成功時，配置器把那一整個 pageblock 改成 <code>MIGRATE_HIGHATOMIC</code>，留給之後的同類請求。快要失敗的 order-0 原子請求和 OOM 受害者也可以借用。')
.code({ file: PA, fn: 'static void reserve_highatomic_pageblock(struct page *page, int order,', near: 3458, from: 'if ((zone_managed_pages(zone) / 100) < pageblock_nr_pages)', to: 'zone->nr_reserved_highatomic += pageblock_nr_pages;', title: 'reserve_highatomic_pageblock()（節錄：前半）',
  focus: { min: 'max_managed = ALIGN((zone_managed_pages(zone) / 100), pageblock_nr_pages);', cap: { has: 'if (zone->nr_reserved_highatomic >= max_managed)', near: 3478 }, mv: 'if (move_freepages_block(zone, page, mt, MIGRATE_HIGHATOMIC) == -1)' } })
.p('上限大約是 zone 的 1%。快要 OOM 之前，<code>unreserve_highatomic_pageblock()</code> 會把保留區交還給一般用途：保住原子配置不如保住整個系統。')
.fig({ type: 'flow', id: 'ha', title: '保留區的進出', nodes: [
    { id: 'a', label: '高 order 原子配置', sub: 'min 水位配成功', kind: 'code', col: 1, row: 1 },
    { id: 'b', label: 'HIGHATOMIC 區', sub: '最多約 1%', kind: 'mem', col: 2, row: 1 },
    { id: 'c', label: '下一個原子請求', sub: '先找這裡', kind: 'code', col: 3, row: 1 },
    { id: 'd', label: 'OOM 前歸還', kind: 'bad', col: 2, row: 2 } ],
  edges: [ { from: 'a', to: 'b', kind: 'data' }, { from: 'b', to: 'c', kind: 'data' }, { from: 'b', to: 'd', kind: 'back' } ] })
.aside('<p>寫 driver 時的結論：在原子路徑要 order 大於 0 的記憶體，永遠要能處理失敗。可行的話改用 order 0 加 scatter-gather，或在可睡的初始化階段先配好。</p>', { kind: 'deep' })
.conclude('<b>手法：讓需求在寬裕時自己累積保留量</b>，而不是開機時固定切一塊。',
  { proof: '未確認：B1 的負載不會觸發。觀察方法是 <code>/proc/pagetypeinfo</code> 出現 <code>HighAtomic</code> 的非零欄位。', cite: [PA, 'The number reserved as: minimum is 1 pageblock, maximum is'] })

.verify('<p>跑 module：<code>tools/vm.sh env SMP=1 MODS=apps/ch11-lab/mm11.ko TEST=apps/ch11-lab/run.sh tools/qemu.sh b1</code>。它關中斷、讀每個 order 的 <code>nr_free</code>、配置 order 4、再讀一次。</p><pre>tools/module.sh apps/ch11-lab b1\ntools/vm.sh env SMP=1 MODS=apps/ch11-lab/mm11.ko TEST=apps/ch11-lab/run.sh tools/qemu.sh b1</pre><pre>ch11 order-4 allocations before one had to split an order&gt;=7 block: 7\nch11 pfn=0x44b80 aligned_to_16=1\nch11 alloc order4: order4:+1 order5:+1 order6:+1 order7:-1\nch11 free  order4: order4:-1 order5:-1 order6:-1 order7:+1</pre><p>對照目標：切出一塊只動四條串列，還回去完全復原。要先配置 7 次，是因為前面幾次剛好有現成的小塊。order 4 大於 3，所以不經過下一回的 CPU 快取，直接打到 buddy。</p>')
.next('buddy 的串列由 <code>zone-&gt;lock</code> 保護，每次配置一頁都搶它的話，多核機器撐不住。下回看每顆 CPU 的快取。')
.emit();
