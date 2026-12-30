'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config'), encoding: 'utf8' });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;

// 圖的座標小工具：T 置中文字、L 靠左文字、B 方框、G 水位分隔線
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, label, ...o });
const G = y => ({ shape: 'bar', x: 92, y, w: 290, h: 2, tone: 'plain' });

P.chapter({ series: __dirname + '/series.json', n: 1 })

.section('用兩層分組描述整台機器的記憶體', {
  goal: '任何一塊實體記憶體，都能說出它離哪顆 CPU 近、裝置能不能用它。',
  problem: '課本把實體記憶體畫成一排大小相同的 frame，配置器從裡面挑一個空的。真實機器上這排 frame 不是等價的：有些接在別的 CPU socket 上，存取比較慢；有些裝置只能對低位址做 DMA。配置器要先知道這些差別，才能挑對。' })
.p('Linux 用兩層分組。第一層是 <b>node</b>：存取延遲相同的一塊記憶體，型別是 <code>pg_data_t</code>（<code>struct pglist_data</code>）。沒有 NUMA 的機器就是一個 node。第二層是 node 裡的 <b>zone</b>：按「位址範圍能拿來做什麼」切。')
.code({ file: 'include/linux/mmzone.h', fn: 'typedef struct pglist_data {', title: 'struct pglist_data（節錄）', from: 'typedef struct pglist_data {', to: 'int nr_zones; /* number of populated zones in this node */',
  focus: { z: 'struct zone node_zones[MAX_NR_ZONES];', l: 'struct zonelist node_zonelists[MAX_ZONELISTS];' } })
.p(`第一行是這個 node 自己的 zone。第二行 ${r('zl', '<code>node_zonelists</code>')} 是一張<b>備援順序表</b>：想要的 zone 沒貨時，下一個找誰。配置器不在執行時判斷 NUMA 距離，只照表走。`)
.fig({ type: 'flow', id: 'tree', title: 'node、zone、page 的關係', nodes: [
    { id: 'node', label: 'node 0（pg_data_t）', sub: 'B1 只有這一個', kind: 'mem', col: 2, row: 1 },
    { id: 'zdma', label: 'zone DMA', sub: '約 958 MiB', kind: 'mem', col: 1, row: 2 },
    { id: 'znorm', label: 'zone Normal', sub: '空的', kind: 'note', col: 2, row: 2 },
    { id: 'zmov', label: 'zone Movable', sub: '空的', kind: 'note', col: 3, row: 2 },
    { id: 'zl', label: 'zonelist', sub: '備援順序', kind: 'note', col: 3, row: 1 },
    { id: 'pg', label: 'struct page 陣列', sub: 'managed 245332 頁', kind: 'mem', col: 1, row: 3 } ],
  edges: [ { from: 'node', to: 'zdma', kind: 'data' }, { from: 'node', to: 'znorm', kind: 'data' }, { from: 'node', to: 'zmov', kind: 'data' }, { from: 'node', to: 'zl', kind: 'data' }, { from: 'zdma', to: 'pg', kind: 'data' } ],
  caption: 'B1 有 1 GiB 記憶體，全部落在 arm64 的 ZONE_DMA 範圍裡，所以其他 zone 是空的。換一台大機器，分布完全不同。' })
.aside('<p><code>ZONE_DMA</code>、<code>ZONE_DMA32</code> 給定址能力受限的裝置。<code>ZONE_NORMAL</code> 是一般記憶體。<code>ZONE_MOVABLE</code> 只放可搬移的配置，讓記憶體熱拔除和大塊配置做得到。寫 driver 時不要自己挑 zone：DMA 用途走 <code>dma_alloc_coherent()</code> 那一系列 API。</p>', { kind: 'deep' })
.conclude('實體記憶體先分 node（距離），再分 zone（用途限制）；配置時照預先排好的 zonelist 找。',
  { proof: 'B1 上 module 印出 <code>zone[0] DMA start_pfn=0x40000 managed=245332</code>，<code>DMA32</code>、<code>Normal</code>、<code>Movable</code> 的 <code>managed=0</code>。', cite: ['Documentation/core-api/memory-allocation.rst', 'And even with hardware with restrictions it is preferable to use'] })

.section('用 64 位元組記住每一個 frame 的狀態', {
  goal: '給一個 page frame 編號，立刻拿到它的描述；描述本身不能太大。',
  problem: '配置器、page cache、匿名記憶體、slab 都要在 frame 上記東西：在哪條串列、有幾個人用、屬於哪個檔案。每個子系統各自開一張表太慢也太浪費。全塞進一個結構，又會隨 frame 數量放大：1 GiB 就有 26 萬個。' })
.p('答案是每個 frame 一個 <code>struct page</code>，排成一個大陣列。arm64 開了 <code>SPARSEMEM_VMEMMAP</code>，這個陣列在虛擬位址上是連續的，所以換算只是一次加法或減法：')
.code({ file: 'include/asm-generic/memory_model.h', fn: '#define __pfn_to_page(pfn)	(vmemmap + (pfn))', from: '#define __pfn_to_page(pfn)	(vmemmap + (pfn))', to: '#define __page_to_pfn(page)	(unsigned long)((page) - vmemmap)', end: '#define __page_to_pfn(page)	(unsigned long)((page) - vmemmap)',
  focus: { a: '#define __pfn_to_page(pfn)	(vmemmap + (pfn))', b: '#define __page_to_pfn(page)	(unsigned long)((page) - vmemmap)' } })
.p('<code>pfn</code> 是 page frame number，也就是實體位址除以 4096。大小靠 <b>union</b> 壓住：同一塊位元組，frame 在做不同工作時有不同的意義。')
.code({ file: 'include/linux/mm_types.h', fn: 'struct page {', title: 'struct page（節錄）', from: 'struct page {', to: 'unsigned long private;', skip: [['/**\n', '*/'], ['* @private: Mapping-private opaque data.', '*/']].slice(1),
  focus: { flags: 'memdesc_flags_t flags;', lru: 'struct list_head lru;', buddy: { has: 'struct list_head buddy_list;', refs: ['sp-b1'] }, pcp: { has: 'struct list_head pcp_list;', refs: ['sp-b1'] }, priv: { has: 'unsigned long private;', refs: ['sp-b3'] } } })
.p(`同一個 ${r('sp-b1', '串列節點')}：frame 在 page cache 時叫 <code>lru</code>，空閒時叫 <code>buddy_list</code>，躺在 CPU 快取裡叫 <code>pcp_list</code>。${r('sp-b3', '<code>private</code>')} 在空閒時記這一塊的 order。`)
.p('直著看下圖：同一欄永遠是同一段位元組，換一列就換一個意思。')
.fig({ type: 'tree', id: 'sp', title: '同一格，換了工作就換意思', alt: '三列是檔案頁、空閒塊的開頭、尾頁。同一欄是同一段位元組，三列的意思不同',
    width: 390, height: 262, legend: 'struct page 共 64 位元組，只畫其中三段，寬度不按比例。灰色的格子和本回無關。「尾頁」是一大塊裡開頭以外的頁。',
    items: { h1: T(118, 18, '位元組 8–23'), h2: T(229, 18, '24–31'), h3: T(336, 18, '40–47'),
      r1: L(6, 66, '檔案頁'), a1: B(118, 66, 102, 56, 'lru', { sub: '在哪條串列' }), a2: B(229, 66, 92, 56, 'mapping', { sub: '屬於哪個檔' }), a3: B(336, 66, 88, 56, 'private', { sub: '檔案系統用' }),
      r2: L(6, 140, '空閒塊'), b1: B(118, 140, 102, 56, 'buddy_list', { sub: '同大小的空塊', tone: 'ok' }), b2: B(229, 140, 92, 56, '沒用到', { tone: 'mute' }), b3: B(336, 140, 88, 56, 'private', { sub: '記 order', tone: 'ok' }),
      r3: L(6, 214, '尾頁'), c1: B(118, 214, 102, 56, '開頭在哪', { sub: '只用前半格', tone: 'accent' }), c2: B(229, 214, 92, 56, '略', { tone: 'mute' }), c3: B(336, 214, 88, 56, '略', { tone: 'mute' }) },
    edges: {}, hot: ['a1', 'b1', 'c1'] })
.p('所以同一段空間可以輪流給不同工作用，<code>struct page</code> 不必為每種工作各留一份。空閒塊只有開頭那一頁記 order。放在 CPU 快取時，第一格改叫 <code>pcp_list</code>。<b>尾頁</b>是一大塊裡開頭以外的頁，下一節會講。<code>flags</code> 在最前面 8 位元組，不和別人共用。')
.aside('<p><code>flags</code> 的高位元放 zone 和 node 編號，所以 <code>page_zone(page)</code> 不用查表。<code>struct page</code> 的其他讀法還有 page_pool（網路收包）、compound page 的尾頁、<code>ZONE_DEVICE</code>。這種層層 union 很難維護，社群正在把各用途拆成自己的型別（slab 已經用 <code>struct slab</code>，檔案和匿名頁用 <code>struct folio</code>）。</p>', { kind: 'deep' })
.conclude('<b>手法：固定大小的描述子放在一個陣列裡，用位址算術互相換算；用 union 讓不同生命階段共用欄位。</b>',
  { proof: 'B1 上 <code>sizeof(struct page)=64</code>。光是 245332 個 managed frame 就約 15 MiB。', cite: ['include/linux/mm_types.h', 'Five words (20/40 bytes) are available in this union.'] })

.section('用 folio 表達「這是一整塊的開頭」', {
  goal: '函式拿到參數就知道它是一整塊記憶體，不是某塊中間的一頁。',
  problem: '一次配置 16 個連續 page，會有 16 個 <code>struct page</code>。函式收到其中一個 <code>struct page *</code> 時，不知道它是開頭還是中間。每個函式都先「找回開頭」很浪費，忘了找就是 bug。' })
.p('多頁的塊可以組成 <b>compound page</b>：第一個叫 head page，其餘是 tail page。tail 用第一個字的 bit 0 當記號，其他位元指回 head：')
.code({ file: 'mm/page_alloc.c', fn: 'void __prep_compound_page(struct page *page, unsigned int order)', focus: { loop: 'prep_compound_tail(page + i, page, order);', head: 'prep_compound_head(page, order);' } })
.p('<code>struct folio</code> 是一個型別上的保證：它<b>一定不是 tail page</b>。大小是二的次方、至少一頁、位址按自己的大小對齊。')
.code({ file: 'include/linux/mm_types.h', fn: 'struct folio {', title: 'struct folio（節錄）', from: 'atomic_t _mapcount;', to: 'struct page page;', near: 440,
  focus: { m: 'atomic_t _mapcount;', ref: 'atomic_t _refcount;', p: 'struct page page;' } })
.p('前面那些欄位的排法和 <code>struct page</code> 一模一樣，兩者用 union 疊在一起。所以 folio 不佔額外記憶體，它只是<b>同一塊資料換一個型別名字</b>。')
.p('下圖是 order-2 的一塊，共 4 個 <code>struct page</code>。比較兩個指標各要走幾步才到開頭：')
.fig({ type: 'tree', id: 'fol', title: '拿到中間一頁，也找得回開頭', alt: '三個尾頁都指回開頭頁。folio 指標指向開頭頁，page 指標指向中間的尾頁',
    width: 390, height: 300, legend: '四個 struct page 在陣列裡是連續的。為了畫箭頭，把開頭移到上面。',
    items: { fp: B(80, 40, 120, 44, 'folio 指標', { tone: 'ok' }), h: B(270, 40, 150, 52, 'page[0]', { sub: '開頭', tone: 'ok' }),
      t1: B(70, 160, 104, 52, 'page[1]', { sub: '尾頁' }), t2: B(195, 160, 104, 52, 'page[2]', { sub: '尾頁', tone: 'warn' }), t3: B(320, 160, 104, 52, 'page[3]', { sub: '尾頁' }),
      pp: B(195, 262, 150, 44, 'page 指標', { tone: 'warn' }) },
    edges: { f: { from: 'fp', to: 'h' }, e1: { from: 't1', to: 'h' }, e2: { from: 't2', to: 'h' }, e3: { from: 't3', to: 'h', label: '指回開頭' }, p: { from: 'pp', to: 't2' } }, hot: ['f', 'p', 'e2'] })
.p('<code>struct page *</code> 可能指到中間，要先跟著尾頁走回開頭。<code>struct folio *</code> 一定指在開頭。大塊需要的額外欄位（例如 <code>_large_mapcount</code>）借用後面尾頁的位置，所以 <code>struct folio</code> 鋪在 4 個 <code>struct page</code> 上。')
.p('但 folio 有幾頁，就只能用前幾段。只有一頁的 folio 只能用第一段，後面三段是別的頁的 <code>struct page</code>，不能碰。所以讀大塊專用的欄位前，要先用 <code>folio_test_large()</code> 確認。', { cite: ['include/linux/mm.h', 'if (!folio_test_large(folio))', 3108] })
.aside('<p>寫新程式碼時：處理 page cache 或匿名記憶體，用 folio API（<code>folio_alloc()</code>、<code>folio_put()</code>、<code>page_folio()</code>）。只需要一塊裸記憶體的 driver 用 <code>alloc_pages()</code> 就好。</p>', { kind: 'deep' })
.conclude('<b>手法：把「呼叫端保證過的事」寫進型別</b>，讓編譯器代替註解和執行期檢查。',
  { proof: 'B1 上 <code>sizeof(struct folio)=256</code>，剛好 4 個 <code>struct page</code>；它不另外配置。', cite: ['include/linux/mm_types.h', 'A folio is a physically, virtually and logically contiguous set'] })

.section('讓呼叫端用旗標決定能去哪些 zone', {
  goal: '一個配置請求在進配置器時，就算好能找哪些 zone、屬於哪一類。',
  problem: '裝置只能定址 32 位元時，拿到高位址的記憶體就是錯的。但呼叫端不該知道 zone 的邊界在哪。它只能說「我的限制是什麼」。' })
.p('限制寫在 <code>gfp_t</code> 旗標裡。每個請求進來時，配置器先把它翻譯成一組參數：')
.code({ file: 'mm/page_alloc.c', fn: 'static inline bool prepare_alloc_pages(gfp_t gfp_mask, unsigned int order,', from: 'ac->highest_zoneidx = gfp_zone(gfp_mask);', to: 'ac->migratetype = gfp_migratetype(gfp_mask);', title: 'prepare_alloc_pages()（節錄：前半）',
  focus: { z: 'ac->highest_zoneidx = gfp_zone(gfp_mask);', l: { has: 'ac->zonelist = node_zonelist(preferred_nid, gfp_mask);', refs: ['ac-zl'] }, n: 'ac->nodemask = nodemask;', m: 'ac->migratetype = gfp_migratetype(gfp_mask);' } })
.p('第一行算出「最高能用到哪個 zone」。注意是<b>上限</b>：要 <code>ZONE_NORMAL</code> 的請求也可以退到更低的 zone，反過來不行。第二行選備援表。最後一行從旗標推出 migratetype，第 2 回會用到。')
.code({ file: 'include/linux/gfp.h', fn: 'static inline enum zone_type gfp_zone(gfp_t flags)', focus: { t: 'z = (GFP_ZONE_TABLE >> (bit * GFP_ZONES_SHIFT)) &' } })
.p('這是一張壓在整數裡的查找表：低 4 個旗標位元當索引，右移後取出 zone 編號。沒有任何分支。')
.fig({ type: 'tree', id: 'ac', title: '旗標翻譯成配置參數', alt: 'gfp_t 是呼叫端的限制，翻譯成三個參數：highest_zoneidx 是最高可用 zone，zonelist 是找的順序，migratetype 是可不可搬', width: 390, height: 206,
    items: { g: B(66, 103, 116, 50, 'gfp_t', { sub: '呼叫端的限制' }), hz: B(292, 31, 176, 50, 'highest_zoneidx', { sub: '最高可用 zone', tone: 'ok' }), zl: B(292, 103, 176, 50, 'zonelist', { sub: '找的順序', tone: 'ok' }), mt: B(292, 175, 176, 50, 'migratetype', { sub: '可不可搬', tone: 'ok' }) },
    edges: { gh: { from: 'g', to: 'hz' }, gz: { from: 'g', to: 'zl' }, gm: { from: 'g', to: 'mt' } } })
.aside('<p>翻譯完的結果存在 <code>struct alloc_context</code>，後面的快速路徑和慢路徑都讀它。<code>prepare_alloc_pages()</code> 裡還呼叫 <code>might_alloc()</code>（第 6 回的除錯檢查就掛在這裡）和錯誤注入的 <code>should_fail_alloc_page()</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：呼叫端只宣告限制，配置器把它一次翻譯成內部參數</b>，之後的路徑不再回頭解讀旗標。',
  { proof: 'B1 的四個 zone 只有 <code>DMA</code> 有頁，所以任何 zone 修飾旗標在這台機器上最後都落到同一個 zone（第 1 回開頭的量測）。', cite: ['include/linux/gfp.h', 'VM_BUG_ON((GFP_ZONE_BAD >> bit) & 1);'] })

.section('用引用計數保證一塊只還一次', {
  goal: '一塊記憶體只在沒有任何人使用時回到配置器，而且帶著乾淨的狀態。',
  problem: '同一個 page 可能同時被 page table、I/O、驅動程式使用。任何一方提早還回去，配置器就會把它發給下一個人，兩邊互相踩資料。這種 bug 爆炸的地方離出錯的地方很遠。' })
.p('每個 page 有一個 <code>_refcount</code>。<code>put_page()</code> 之類的函式減到 0 才真的釋放。kernel 還準備了一道<b>狀態檢查</b>，有開啟時，在還回配置器前執行：')
.code({ file: 'mm/page_alloc.c', fn: 'static inline bool page_expected_state(struct page *page,', focus: { m: 'if (unlikely(atomic_read(&page->_mapcount) != -1))', a: 'page_ref_count(page) |', c: '(page->flags.f & check_flags)))' } })
.p('仍被映射、<code>mapping</code> 不是 NULL、引用計數不是 0、殘留旗標，任何一項不符就視為壞頁：印出 <code>BUG: Bad page state</code>，並且<b>故意不放回空閒串列</b>。寧可漏掉一頁，也不把有問題的頁再發出去。')
.p('這道檢查<b>預設不做</b>。以下任何一項開了才做：<code>CONFIG_DEBUG_VM</code>、開機參數 <code>check_pages=1</code>、<code>init_on_alloc</code>、<code>init_on_free</code>，或啟用 page poisoning、debug_pagealloc（只編進 kernel 不算）。本教材用的 B1、B2、B3 都沒開，所以引用計數減到 0 就直接回配置器。')
.fig({ type: 'tree', id: 'ref', title: '一塊記憶體的生命週期', alt: '配置、多人使用、引用歸 0。檢查沒開就直接回配置器；檢查有開才核對狀態，相符回配置器，不符就扣住',
    width: 390, height: 410, legend: '「檢查」是頁狀態檢查，預設沒開。',
    items: { a: B(105, 34, 180, 50, 'alloc_pages()', { sub: '引用 1' }), u: B(105, 118, 180, 50, 'get / put_page', { sub: '多個使用者' }), z: B(105, 202, 180, 50, '引用歸 0', { sub: '最後一個放手' }),
      ck: B(105, 290, 180, 50, '核對狀態', { tone: 'accent' }), ok: B(326, 202, 116, 50, '回配置器', { tone: 'ok' }), bad: B(105, 376, 180, 50, 'Bad page state', { sub: '扣住不放', tone: 'red' }) },
    edges: { au: { from: 'a', to: 'u' }, uz: { from: 'u', to: 'z' }, zo: { from: 'z', to: 'ok', label: '沒開' }, zc: { from: 'z', to: 'ck', label: '檢查有開' }, co: { from: 'ck', to: 'ok', label: '相符' }, cb: { from: 'ck', to: 'bad', label: '不符' } } })
.aside('<p>看到 <code>Bad page state</code> 時，訊息裡的原因字串（<code>page_bad_reason()</code> 產生的）就是線索：<code>nonzero _refcount</code> 代表有人多拿沒還或重複釋放，<code>nonzero mapcount</code> 代表還掛在某個 page table 上。開 <code>CONFIG_PAGE_OWNER</code> 可以看到這頁是誰配置的。</p>', { kind: 'deep' })
.conclude('<b>改碰 page 的程式時要守的不變量：<code>alloc_pages()</code> 和釋放成對，多一個使用者就多拿一個引用。</b>',
  { proof: '未確認：B1 上沒有故意觸發壞頁。可以試的做法（未驗證）：用 <code>check_pages=1</code> 開機，寫 module 配一頁、把 <code>mapping</code> 填成非 NULL、最低位是 0 的值（例如 <code>(void *)0x1000</code>）再釋放，看有沒有 <code>Bad page state</code>。', cite: ['mm/page_alloc.c', 'bad_reason = "non-NULL mapping";'] })

.section('替每個 zone 畫三條水位線', {
  goal: '在記憶體真的用光之前就開始動作，並留一份給不能等的人。',
  problem: '課本的配置器在空閒清單空了的時候回失敗。kernel 不能這樣：回收記憶體本身要配置記憶體（例如把資料寫到磁碟），中斷裡也要配置。等用光才處理就來不及了。' })
.p('每個 zone 記三條線，用「還剩幾頁空閒」比較：')
.code({ file: 'include/linux/mmzone.h', fn: 'struct zone {', title: 'struct zone（節錄：前半）', from: 'struct zone {', to: 'long lowmem_reserve[MAX_NR_ZONES];',
  focus: { wm: 'unsigned long _watermark[NR_WMARK];', boost: 'unsigned long watermark_boost;', high: 'unsigned long nr_reserved_highatomic;', low: 'long lowmem_reserve[MAX_NR_ZONES];' } })
.p('<code>_watermark[]</code> 有四格：<code>min</code>、<code>low</code>、<code>high</code> 和 <code>promo</code>。<code>promo</code> 給分層記憶體的頁面升級用，本章只看前三條。實際比較時還會加上 <code>watermark_boost</code>，在碎片化惡化時暫時抬高。')
.p('由上往下看下圖：空閒頁越少，反應越重。')
.fig({ type: 'tree', id: 'wm', title: '還沒用光，就先分段反應', alt: '由上到下四段：高於 high、low 到 high、min 到 low、低於 min，各有不同反應',
    width: 390, height: 300, legend: '越往下，空閒頁越少。高度不按比例，數字是 B1 的頁數。省略 watermark_boost。',
    items: { a: B(152, 40, 100, 56, '充足', { tone: 'ok' }), b: B(152, 112, 100, 56, '偏低'), c: B(152, 184, 100, 56, '不足', { tone: 'warn' }), d: B(152, 256, 100, 56, '保留量', { tone: 'red' }),
      lh: L(8, 76, 'high 8448'), gh: G(76), gl: G(148), gm: G(220), ll: L(8, 148, 'low 7040'), lm: L(8, 220, 'min 5632'),
      a1: L(216, 40, 'kswapd 睡覺'), b1: L(216, 102, '醒著的 kswapd 繼續收'), b2: L(216, 124, '睡著的不會被叫醒'),
      c1: L(216, 174, '叫醒 kswapd'), c2: L(216, 196, '一般配置還拿得到'), d1: L(216, 246, '一般配置要自己回收'), d2: L(216, 268, '特定呼叫者能再往下拿') },
    edges: {}, hot: ['c', 'd'] })
.p('在「不足」那一段，快速路徑會失敗。慢路徑叫醒 kswapd，再把水位放寬到 <code>min</code>，所以一般配置還拿得到（第 4 回）。<code>low</code> 到 <code>high</code> 之間，kswapd 做什麼要看它原本是醒的還是睡的，原因在 Ch13 第 3 回。')
.p('<code>min</code> 以下那一段就是保留量。誰能拿、拿多深，第 3 回會用實測回答。')
.aside('<p><code>lowmem_reserve[]</code> 解決另一個問題：可以用高位 zone 的請求，不要把低位 zone 吃光，低位 zone 留給只能用它的人。<code>nr_reserved_highatomic</code> 是留給不能睡且帶 <code>__GFP_HIGH</code>（例如 <code>GFP_ATOMIC</code>）的高 order 配置的整塊保留區。</p>', { kind: 'deep' })
.conclude('<b>手法：用水位把「用光」這個懸崖，改成三段漸進的反應。</b>',
  { proof: 'GDB 讀到 <code>_watermark min=5632 low=7040 high=8448</code>（<code>verify/run.sh ch11-zone-b1</code>）。', cite: ['include/linux/mmzone.h', 'return z->_watermark[w] + z->watermark_boost;'] })

.verify('<p>跑 <code>verify/run.sh ch11-zone-b1</code>（GDB）和 module 的 <code>mode=zones</code>（指令和第 2 回的驗收相同，<code>run.sh</code> 會依序跑所有 mode）：</p><pre>ch11 sizeof page=64 folio=256 free_area=104 NR_PAGE_ORDERS=11\nch11 MIGRATE_PCPTYPES=3 MIGRATE_TYPES=6 NR_PCP_LISTS=14\nch11 zone DMA start_pfn=0x40000 _watermark min=5632 low=7040 high=8448</pre><p>對照目標：frame 的描述（64 位元組）、所屬 zone（<code>DMA</code>，起始 pfn <code>0x40000</code>）、狀態（水位）都查得到。任何時候也可以在 VM 裡看 <code>/proc/zoneinfo</code>，不用 GDB。</p>')
.next('戶口建好了。下一個問題：26 萬個 frame 裡，怎麼快速找出「連續 16 個空的」？下回看 buddy。')
.emit();
