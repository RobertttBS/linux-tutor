'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const VS = 'mm/vmscan.c';
// 補圖用的小工具
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, label, ...o });
const L = (y, label, o = {}) => T(6, y, label, { anchor: 'start', ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, label, tone });
const C = (x, y, label, tone) => ({ shape: 'circle', x, y, r: label ? 13 : 6, ...(label ? { label } : {}), tone });
const line = (y, tone) => ({ shape: 'bar', x: 60, y, w: 324, h: 2, tone });

P.chapter({ series: __dirname + '/series.json', n: 3 })

.recall('前兩回：檔案內容留在記憶體，髒的由 flusher 寫回。快取只進不出，記憶體遲早用完。這一回看誰負責往外丟，以及丟一頁要過哪些關。')

.section('分清三個進入回收的門', {
  goal: '看到一段回收的 log 或 stack，知道它是從哪裡進來的。',
  problem: '「記憶體不夠」有不同的意思：全機空頁太少、某次配置現在拿不到、某個 cgroup 超過自己的上限。三種情況要回收的範圍和急迫性都不同。' })
.p('看中間那一排：每個入口是誰去收，原本的行程要不要停下來。')
.fig({ type: 'tree', id: 'doors', title: '三個入口，差在誰停下來收', alt: '空頁低於 low 時由 kswapd 收，配置者繼續跑；配置拿不到頁和 cgroup 超限時，都由行程自己停下來收。三者走同一套回收程式',
  width: 390, height: 270, legend: '以只有一個 node 的機器為例。只畫這一回講的三個入口。',
  items: { d1: B(67, 36, 118, 52, '空頁低於 low', { sub: '收全機的' }), d2: B(195, 36, 118, 52, '配置拿不到頁', { sub: '收全機的' }), d3: B(323, 36, 118, 52, 'cgroup 超限', { sub: '只收這個 cgroup' }),
    w1: B(67, 134, 118, 52, 'kswapd 收', { sub: '配置者繼續跑', tone: 'ok' }), w2: B(195, 134, 118, 52, '配置者自己收', { sub: '停下來', tone: 'warn' }), w3: B(323, 134, 118, 52, '超限者自己收', { sub: '停下來', tone: 'warn' }),
    core: B(195, 236, 240, 48, '同一套回收程式', { sub: 'shrink_node()', tone: 'accent' }) },
  edges: { a1: { from: 'd1', to: 'w1' }, a2: { from: 'd2', to: 'w2' }, a3: { from: 'd3', to: 'w3' }, b1: { from: 'w1', to: 'core' }, b2: { from: 'w2', to: 'core' }, b3: { from: 'w3', to: 'core' } }, hot: [] })
.p('三個入口最後都到 <code>shrink_node()</code>，它收 LRU 上的頁，也收 slab。走進去的函式不同：kswapd 跑 <code>balance_pgdat()</code>，配置者呼叫 <code>try_to_free_pages()</code>，超過 cgroup 上限的行程呼叫 <code>try_to_free_mem_cgroup_pages()</code>。')
.p('後兩個入口是<b>同步</b>的：呼叫配置的那個行程停下來幫忙回收。差別在 <code>scan_control</code> 怎麼填。這個結構在 stack 上，把「這次回收可以做什麼、要收多少、收誰的」一路傳下去：')
.code({ file: VS, fn: 'unsigned long try_to_free_mem_cgroup_pages(struct mem_cgroup *memcg,', near: 7019, title: 'try_to_free_mem_cgroup_pages() 的 scan_control', from: 'struct scan_control sc = {', to: '};', focus: {
    n: '.nr_to_reclaim = max(nr_pages, SWAP_CLUSTER_MAX),', tgt: '.target_mem_cgroup = memcg,', pr: '.priority = DEF_PRIORITY,', swap: '.may_swap = !!(reclaim_options & MEMCG_RECLAIM_MAY_SWAP),' } })
.p('全機的 direct reclaim 用同樣的欄位，但沒有 <code>target_mem_cgroup</code>，<code>nr_to_reclaim</code> 是 <code>SWAP_CLUSTER_MAX</code>（32 頁）。<b>同步回收一次只收一小批</b>：夠讓這次配置過關就回去。')
.conclude('<b>手法：把政策收進一個參數結構。</b>三個入口共用掃描和釋放的程式，行為差異全在 <code>scan_control</code>。',
  { proof: '實驗 <code>memcg</code>（上限 64 MiB，讀 256 MiB）：<code>pgscan_direct=49664 pgscan_kswapd=0</code>。這個 cgroup 的回收全部由讀檔行程自己做。' })

.section('讓背景 thread 搶在前面回收', {
  goal: '一般的配置不必自己回收。',
  problem: '等到一頁都不剩才回收，每次配置都要先等回收。要提早做，但也不能一直做：回收掉的快取之後可能又要讀回來。' })
.p('每個 zone 有三條水位（Ch11）。配置讓空頁掉到 low 以下時呼叫 <code>wakeup_kswapd()</code>，kswapd 一直回收到 <b>high</b> 才去睡。low 和 high 中間的距離就是遲滯區，避免它反覆睡醒。每個 node 一條 kswapd thread。')
.p('水位的高低見 Ch11 第 1 回，這裡看 kswapd 何時醒、何時睡。折線是空頁數，由左到右是時間。')
.fig({ type: 'timeline', id: 'wm', title: '同樣的空頁數，有時在收，有時在睡', alt: '空頁降到 low 以下才叫醒 kswapd，收到 high 以上才去睡。空頁在 low 和 high 之間時，下降途中 kswapd 在睡，回升途中 kswapd 在收',
  width: 390, height: 300, legend: '折線是示意，不是實測，也不按比例。三條線由上到下是本章機器 ZONE_DMA 的 8448、7040、5632 頁。',
  items: { hi: line(74, 'ok'), lo: line(134, 'warn'), mi: line(194, 'red'),
    lq: L(20, '空頁多'), lh: L(74, 'high'), ll: L(134, 'low'), lm: L(194, 'min'),
    q0: C(76, 40, '', 'black'), q1: C(126, 104, '睡', 'mute'), q2: C(166, 157, '', 'black'), q3: C(202, 172, '', 'black'), q4: C(246, 104, '收', 'accent'), q5: C(286, 54, '', 'black'), q6: C(350, 104, '睡', 'mute'),
    t2: T(130, 166, '叫醒'), t5: T(318, 42, '去睡'),
    lk: L(240, 'kswapd'), k1: bar(66, 164, 240, '睡', 'mute'), k2: bar(168, 284, 240, '一直收', 'accent'), k3: bar(288, 384, 240, '睡', 'mute'), la: L(278, '配置者'), a: bar(66, 384, 278, '一直在跑，沒有停', 'ok') },
  edges: { e0: { from: 'q0', to: 'q1' }, e1: { from: 'q1', to: 'q2' }, e2: { from: 'q2', to: 'q3' }, e3: { from: 'q3', to: 'q4' }, e4: { from: 'q4', to: 'q5' }, e5: { from: 'q5', to: 'q6' } }, hot: [] })
.p('三個有字的點空頁數一樣，只有中間那次 kswapd 在收，因為它是從 low 以下爬回來的。配置得更快、連 min 都過不了時，一般的配置者才要自己收。')
.code({ file: VS, fn: 'void wakeup_kswapd(struct zone *zone, gfp_t gfp_flags, int order,', title: 'wakeup_kswapd()（節錄：叫醒前的檢查）', from: 'if (!waitqueue_active(&pgdat->kswapd_wait))', to: 'wake_up_interruptible(&pgdat->kswapd_wait);', focus: {
    act: 'if (!waitqueue_active(&pgdat->kswapd_wait))', hope: 'if (kswapd_test_hopeless(pgdat) ||', wake: 'wake_up_interruptible(&pgdat->kswapd_wait);' } })
.p('醒來後跑 <code>balance_pgdat()</code>。它是一個「看水位、回收一輪、再看」的迴圈：')
.code({ file: VS, fn: 'static int balance_pgdat(pg_data_t *pgdat, int order, int highest_zoneidx)', title: 'balance_pgdat()（節錄：主迴圈的停止條件）', from: 'balanced = pgdat_balanced(pgdat, sc.order, highest_zoneidx);', to: 'kswapd_age_node(pgdat, &sc);',
  focus: { bal: 'balanced = pgdat_balanced(pgdat, sc.order, highest_zoneidx);', out: 'goto out;', age: 'kswapd_age_node(pgdat, &sc);' } })
.p('<code>pgdat_balanced()</code> 只要<b>任一個</b>可用的 zone 回到 high 就算平衡。連續很多次完全收不到東西，node 被標成 hopeless，kswapd 不再被叫醒，交給 direct reclaim 和 OOM。')
.aside('<p>kswapd 自己在回收時也可能要配置記憶體（例如寫 swap 要建 bio）。它帶著 <code>PF_MEMALLOC</code>：可以動用 min 以下的保留；配置不夠時也<b>不會再進 direct reclaim</b>。所以回收路徑本身不會因此遞迴。</p><p><code>memalloc_noio_save()</code> 和 <code>memalloc_nofs_save()</code> 是另一回事。它們給<b>不在回收裡</b>、但握著 I/O 或檔案系統鎖的程式用。範圍內的配置仍可能做 direct reclaim，只是拿掉 <code>__GFP_IO</code> 或 <code>__GFP_FS</code>，讓回收不會回頭踩到你握著的鎖。</p>', { kind: 'deep' })
.conclude('<b>手法：兩條水位做遲滯，低的叫醒、高的停止。</b>生產和消費分在兩個 thread。',
  { proof: '<code>verify/ch13-reclaim-b1</code>：<code>zone DMA managed=245296 min=5632 low=7040 high=8448</code>，<code>min_free_kbytes=22528</code>。實驗 <code>global</code>（256 MiB 開機，讀 256 MiB）：<code>pageoutrun +28 pgscan_kswapd +13505 pgscan_direct +7042</code>。', cite: [VS, 'if (!nr_boost_reclaim && balanced)'] })

.section('壓力越大掃得越多', {
  goal: '回收不確定要掃多少時，從少量開始試。',
  problem: 'LRU 上可能有幾百萬頁。一次掃完太久，也會把很多其實很熱的頁丟掉。掃太少又收不到需要的量。事前不知道哪個數字是對的。' })
.p('用一個 <code>priority</code> 變數，從 12 開始。每一輪掃描量是<b>串列長度右移 priority</b>：第一輪看 1/4096。收不夠就減 1，掃描量加倍。到 0 時整條都掃。')
.code({ file: VS, fn: 'static unsigned long do_try_to_free_pages(struct zonelist *zonelist,', title: 'do_try_to_free_pages()（節錄：priority 迴圈）', from: 'do {', to: '} while (--sc->priority >= 0);', focus: { sh: 'shrink_zones(zonelist, sc);', enough: 'if (sc->nr_reclaimed >= sc->nr_to_reclaim)', loop: '} while (--sc->priority >= 0);' } })
.p('<code>get_scan_count()</code> 決定這一輪四條串列各掃幾頁。關鍵兩行：')
.code({ file: VS, fn: 'static void get_scan_count(struct lruvec *lruvec, struct scan_control *sc,', title: 'get_scan_count()（節錄：掃描量）', from: 'lruvec_size = lruvec_lru_size(lruvec, lru, sc->reclaim_idx);', to: 'scan >>= sc->priority;', focus: { sz: 'lruvec_size = lruvec_lru_size(lruvec, lru, sc->reclaim_idx);', sh: 'scan >>= sc->priority;' } })
.p('四條串列是 anon 和 file 各一對 inactive / active（下回）。<code>lruvec</code> 是「一個 node 上一個 cgroup 的那組串列」，所以對某個 cgroup 回收時，只掃它和它底下子 cgroup 的串列。')
.p('除了 LRU，<code>shrink_node_memcgs()</code> 還呼叫 <code>shrink_slab()</code>：各子系統註冊的 shrinker（dentry、inode 快取最大宗）在同一個壓力下吐出物件。寫會快取東西的子系統時，要註冊 shrinker。')
.conclude('<b>手法：指數退讓的反向版。</b>不知道要做多少，就從 1/4096 開始，每次加倍，夠了就停。',
  { proof: '一次 trace（<code>vmscan:mm_vmscan_lru_shrink_inactive</code>）中看得到 <code>priority=12</code>、<code>11</code>、<code>10</code> 依序出現，<code>nr_scanned</code> 隨之變大。', cite: [VS, 'scan >>= sc->priority;', 2756] })

.section('在記帳的當下擋住超限的 cgroup', {
  goal: '一個 cgroup 用超過上限時，代價由它自己付。',
  problem: '機器有很多空頁，水位機制完全不會啟動。上限必須在「這頁算到你頭上」的那一刻檢查。' })
.p('每個 page cache folio 和 anon folio 在掛上去前要 charge（第 1 回看過 <code>mem_cgroup_charge()</code>）。超限時走到：')
.code({ file: 'mm/memcontrol.c', fn: 'static int try_charge_memcg(struct mem_cgroup *memcg, gfp_t gfp_mask,', title: 'try_charge_memcg()（節錄：超限後）', from: 'psi_memstall_enter(&pflags);', to: 'goto retry;', toNear: 2790,
  focus: { rec: 'nr_reclaimed = try_to_free_mem_cgroup_pages(mem_over_limit, nr_pages,', mar: 'if (mem_cgroup_margin(mem_over_limit) >= nr_pages)' } })
.p('回收、看有沒有空間、有就重試。重試有次數上限；一直收不到，最後呼叫 <code>mem_cgroup_oom()</code>，在<b>這個 cgroup 裡</b>挑一個行程殺（第 6 回）。')
.aside('<p><code>current-&gt;flags &amp; PF_MEMALLOC</code> 的行程不在這裡回收，直接超額記帳。理由寫在註解：避免回收遞迴。所以上限不是任何瞬間都絕對成立。</p>', { kind: 'deep' })
.conclude('<b>手法：在資源「歸屬」的那一點檢查上限，超限者自己回收。</b>',
  { proof: '實驗 <code>memcg</code>：讀 256 MiB 後 <code>file=62MB</code>，<code>pgsteal_direct=49664</code> 頁（194 MiB）。cgroup 一直壓在上限下，多出來的被同一個行程收掉。', cite: ['mm/memcontrol.c', 'if (unlikely(current->flags & PF_MEMALLOC))'] })

.section('一個 folio 要過幾關才能放掉', {
  goal: '能從 <code>shrink_folio_list()</code> 讀出一頁為什麼沒被回收。',
  problem: '從串列尾端拿下來的 folio 只是候選。它可能正被別人鎖住、正在寫回、剛被用過、還映射在某個行程裡、或是髒的。' })
.p('<code>shrink_inactive_list()</code> 先在 <code>lru_lock</code> 下把一批 folio 摘到私有串列（isolate），放掉鎖，再一個個檢查。前幾關：')
.code({ file: VS, fn: 'static unsigned int shrink_folio_list(struct list_head *folio_list,', title: 'shrink_folio_list()（節錄：開頭與參照檢查）', from: 'folio = lru_to_folio(folio_list);', to: 'goto keep;', focus: { lock: 'if (!folio_trylock(folio))' } })
.code({ file: VS, fn: 'static unsigned int shrink_folio_list(struct list_head *folio_list,', title: 'shrink_folio_list()（節錄：參照檢查的結果）', from: 'if (!ignore_references)', to: '; /* try to reclaim the folio below */', focus: { chk: 'references = folio_check_references(folio, sc);', act: { has: 'case FOLIOREF_ACTIVATE:' }, keep: { has: 'case FOLIOREF_KEEP:' } } })
.p('注意用的是 <code>folio_trylock()</code>。回收從不為一個候選者等鎖：拿不到就換下一個。')
.fig({ type: 'table', id: 'gate', title: '關卡與結果（依程式順序）', cols: ['檢查', '沒過的話'], rows: [
    { cells: ['拿得到 folio 鎖', '放回串列'] },
    { cells: ['不在 writeback 中', '通常標記 <code>PG_reclaim</code>、升回 active，寫完後會被移到尾端'] },
    { cells: ['最近沒被參照', '升回 active 或再留一輪'] },
    { cells: ['anon：拿得到 swap 槽', '升回 active（第 5 回）'] },
    { cells: ['有映射：<code>try_to_unmap()</code> 成功', '升回 active'] },
    { cells: ['沒有被裝置 pin 住（DMA）', '升回 active'] },
    { cells: ['髒的 file 頁', '標記 <code>PG_reclaim</code>、升回 active，<b>回收不自己寫</b>'] },
    { cells: ['私有資料（buffer_head）放得掉', '升回 active'] },
    { cells: ['引用計數只剩快取和自己', '放回串列'] } ] })
.p('髒檔案頁那一列和很多教材不同。原始碼註解直接說：回收不再寫一般檔案系統的 folio。')
.code({ file: VS, fn: 'static pageout_t pageout(struct swap_io_ctx *ctx, struct address_space *mapping,', title: 'pageout()（節錄：只寫 swap 和 shmem）', from: 'if (folio_ref_count(folio) != 1 + folio_nr_pages(folio) || !mapping)', to: 'return PAGE_ACTIVATE;', focus: { only: 'if (!shmem_mapping(mapping) && !folio_test_swapcache(folio))' } })
.p('在串列尾端撞到很多還沒寫出的髒頁，代表 flusher 落後了。回收端的反應是叫醒 flusher，必要時自己睡一下（<code>reclaim_throttle()</code>），而不是亂序地一頁一頁寫。')
.conclude('<b>手法：候選清單先摘下來，鎖外逐一試；任何一關不確定就放棄這個候選者。</b>',
  { proof: 'trace 的 <code>mm_vmscan_lru_shrink_inactive</code> 把各關的結果分開計數：<code>nr_dirty</code>、<code>nr_writeback</code>、<code>nr_ref_keep</code>、<code>nr_unmap_fail</code>、<code>nr_activate_file</code>。查「為什麼收不掉」先看它。', cite: [VS, 'We no longer attempt to writeback filesystem folios here, other'] })

.section('放掉之前確認沒有別人正要用', {
  goal: '把 folio 移出快取時，不會和同時進來的查找、寫入打架。',
  problem: '第 1 回的查找不拿鎖，隨時可能有人正要對這個 folio 加引用。檢查「沒人用」和「拿掉」之間不能有縫。' })
.code({ file: VS, fn: 'static int __remove_mapping(struct address_space *mapping, struct folio *folio,', title: '__remove_mapping()（節錄）', from: 'refcount = 1 + folio_nr_pages(folio);', to: 'if (folio_test_swapcache(folio)) {', toNear: 804, focus: {
    frz: { has: 'if (!folio_ref_freeze(folio, refcount))', refs: ['fz-c1'] }, dirty: { has: 'if (unlikely(folio_test_dirty(folio))) {', refs: ['fz-r2'] } } })
.p('<code>folio_ref_freeze()</code> 是一個 cmpxchg：<b>只有當引用計數正好等於預期值時，才把它換成 0</b>。之後 <code>folio_try_get()</code> 一律失敗，這就是查找端看到 0 要重試的原因。')
.p('先凍引用、再看 dirty，順序不能反。註解列出反過來時的競爭：有人透過 GUP 拿著引用寫了資料、設 dirty、放引用；先看 dirty 再看引用會兩個都通過，資料就丟了。')
.p('下圖上下兩組，「別人」做的事完全一樣，只有回收的檢查順序不同。')
.fig({ type: 'timeline', id: 'fz', title: '先看引用，再看髒不髒，才不會丟掉剛寫的資料', alt: '先看髒不髒再看引用時，別人在兩次檢查中間寫入並放手，兩項都通過，資料丟失；先看引用時會發現有人還拿著，這次不收',
  width: 390, height: 306, legend: '由左到右是時間，不按比例。「別人」是拿著引用、直接寫這塊記憶體的 kernel 程式，例如用 get_user_pages() 拿到這頁的人。',
  items: { t1: L(16, '錯：先看髒不髒'), l1: L(50, '回收'), l2: L(90, '別人'), a1: bar(50, 124, 50, '沒有髒'), a2: bar(292, 380, 50, '沒人拿著'),
    b1: bar(50, 128, 90, '拿著引用'), b2: bar(132, 228, 90, '寫入，標髒', 'warn'), b3: bar(232, 286, 90, '放手'), r1: L(124, '兩項都通過，丟掉。剛寫的資料不見了。', { tone: 'red' }),
    t2: L(172, '對：先看引用'), l3: L(206, '回收'), l4: L(246, '別人'), c1: bar(50, 128, 206, '有人拿著', 'ok'), c2: T(140, 206, '這次不收', { anchor: 'start', tone: 'ok' }),
    d1: bar(50, 128, 246, '拿著引用'), d2: bar(132, 228, 246, '寫入，標髒', 'warn'), d3: bar(232, 286, 246, '放手'), r2: L(284, '有人拿著就不收，資料還在。', { tone: 'ok' }) },
  edges: {}, hot: ['b2'] })
.p('如果等「別人」放手之後才看引用，引用會過關，但接著就會看到髒，一樣不丟。引用凍到 0，又確認沒有髒，才把格子換成 shadow，留給下次 refault 用。同一段註解也說：如果標髒一律經過 <code>folio_mark_dirty()</code>，靠 <code>i_pages</code> 的鎖就夠了，不必依賴這個順序。')
.conclude('<b>手法：把引用計數凍到 0 當作「獨佔權」。</b>無鎖的讀者不用知道回收存在，只要遵守「0 就不能拿」。',
  { proof: '實驗 <code>memcg</code>：收掉 49664 頁後 <code>cachestat</code> 回 <code>evicted=49664</code>，一頁一個 shadow。', cite: [VS, 'if (!folio_ref_freeze(folio, refcount))'] })

.verify('<pre>ch13 start      pgscan_direct=0 pgsteal_direct=0 pgscan_kswapd=0 file=0MB\nch13 read 256M  pgscan_direct=49664 pgsteal_direct=49664 pgscan_kswapd=0 file=62MB\nch13 after      /mnt/big   cache=15872 dirty=0 writeback=0 evicted=49664\nch13 MemTotal=205 MB MemFree=172 MB\nch13 read 256M: pageoutrun +28 pgscan_kswapd +13505 pgsteal_kswapd 13476 pgscan_direct +7042 allocstall_movable 15</pre><p>前三行是 cgroup 入口：只有 direct。後兩行是全機壓力：kswapd 做了約三分之二，仍有約三分之一落到配置者頭上（<code>allocstall</code>）。cgroup 那組數字掃多少收多少，因為全是乾淨、只讀過一次的檔案頁。</p>')
.next('知道了什麼時候回收、放掉一頁要過哪些關。剩下最難的問題：串列尾端那些頁是怎麼排到尾端的？')
.emit();
