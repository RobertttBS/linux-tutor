'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const VS = 'mm/vmscan.c';

P.chapter({ series: __dirname + '/series.json', n: 5 })

.recall('上回：LRU 決定誰排到尾端。檔案頁丟掉後可以從檔案讀回來。這一回是沒有檔案可退的 anon 頁（heap、stack、COW 出來的頁）。')

.section('決定要不要動 anon 頁', {
  goal: '在「丟檔案快取」和「把行程記憶體換出去」之間分配壓力。',
  problem: '丟一個乾淨檔案頁不用任何寫出。換出一個 anon 頁要寫一次、之後可能讀一次。可是一直只丟檔案頁，常用的程式碼和資料會被榨乾，閒置很久的 anon 記憶體卻原封不動。' })
.p('<code>get_scan_count()</code> 依序檢查幾個特例，都不符合才按比例分：')
.code({ file: VS, fn: 'static void get_scan_count(struct lruvec *lruvec, struct scan_control *sc,', title: 'get_scan_count()（節錄：掃誰）', from: 'if (!sc->may_swap || !can_reclaim_anon_pages(memcg, pgdat->node_id, sc)) {', to: 'calculate_pressure_balance(sc, swappiness, fraction, &denominator);', skip: [['* Global reclaim will swap to prevent OOM even with no', '* too expensive.']],
  focus: { no: 'if (!sc->may_swap || !can_reclaim_anon_pages(memcg, pgdat->node_id, sc)) {', tiny: 'if (sc->file_is_tiny) {', trim: 'if (sc->cache_trim_mode) {', fr: 'scan_balance = SCAN_FRACT;' } })
.fig({ type: 'table', id: 'bal', title: '依順序', cols: ['情況', '掃什麼'], rows: [
    { cells: ['沒有可用的 swap', '只掃 file'] },
    { cells: ['cgroup 回收且 swappiness = 0', '只掃 file'] },
    { cells: ['已經到 priority 0（快 OOM）且 swappiness 非 0', '兩邊一樣多'] },
    { cells: ['全機回收且 file 頁快沒了', '只掃 anon（swappiness = 0 也一樣）'] },
    { cells: ['inactive file 很充裕', '只掃 file'] },
    { cells: ['其他', '按成本比例分'] } ] })
.p('比例怎麼算：每一邊累計「回收錯了要付的代價」（refault 回 active 的量、寫出量、在串列上白轉的量）。<b>代價越高的那邊，壓力越小。</b><code>vm.swappiness</code>（預設 60，範圍 0–200）表示兩種 I/O 的相對價格：100 是一樣貴。')
.aside('<p>所以 swappiness 不是「記憶體用到百分之幾開始 swap」。設成 0 也不保證不 swap。上表第二列只針對 cgroup 回收。全機回收時，file 頁快沒了就走 <code>file_is_tiny</code> → 只掃 anon，這個判斷不看 swappiness。</p>', { kind: 'warn' })
.conclude('<b>手法：兩個資源池之間，用各自「判斷錯誤的成本」分配壓力，再留一個使用者旋鈕表示 I/O 價差。</b>',
  { proof: '<code>verify/ch13-reclaim-b1</code>：<code>vm_swappiness=60</code>。比例公式是 <code>calculate_pressure_balance()</code>；執行期的 <code>fraction</code> 值沒有量，未確認。', cite: [VS, 'fp = (MAX_SWAPPINESS - swappiness) * (total_cost + 1);'] })

.section('先給這頁一個座位', {
  goal: '寫出之前，替這個 folio 決定它在 swap 裝置上的位置，而且之後找得到它。',
  problem: '檔案頁天生有「身分」（哪個檔案第幾頁），anon 頁沒有。寫出要時間，期間行程可能又要讀它。位置分配在很多 CPU 同時回收時不能搶同一把鎖。' })
.p('<code>shrink_folio_list()</code> 對 anon folio 呼叫 <code>folio_alloc_swap()</code>：')
.code({ file: 'mm/swapfile.c', fn: 'int folio_alloc_swap(struct folio *folio)', from: 'again:', to: 'return 0;', focus: { loc: 'local_lock(&percpu_swap_cluster.lock);', fast: 'if (!swap_alloc_fast(folio))', chg: 'if (unlikely(mem_cgroup_try_charge_swap(folio))) {' } })
.p('swap 空間切成固定大小的 <b>cluster</b>。每個 CPU 記著自己正在用的那個 cluster，所以分配通常只碰本地狀態和一把 cluster 鎖。分到的位置用 <code>swp_entry_t</code> 表示（哪個裝置、第幾槽）。')
.p('每個 cluster 帶一張 <b>swap table</b>，一槽一格。一格的低位元說明它是什麼：')
.fig({ type: 'table', id: 'swt', title: 'swap table 的一格（mm/swap_table.h）', cols: ['內容', '意思'], rows: [
    { id: 'sw-null', cells: ['全 0', '空槽'] },
    { id: 'sw-pfn', cells: ['PFN + 使用次數', '在 swap cache 裡：內容還在記憶體的某個頁框'] },
    { id: 'sw-shadow', cells: ['shadow + 使用次數', '已換出，只在裝置上；順便存回收紀錄'] },
    { cells: ['bad', '裝置上不能用的槽'] } ] })
.p(`分到槽的同時，folio 就進了 <b>swap cache</b>（${r('sw-pfn', '那一格指向它')}）。swap cache 對 anon 頁扮演 page cache 的角色：從 <code>swp_entry_t</code> 找到記憶體裡的 folio。`)
.aside('<p>舊版本的 swap cache 是一組 XArray，加上另一張記使用次數的 <code>swap_map</code>。現在的 swap table 把它們合在一起（<code>Documentation/mm/swap-table.rst</code>）。查的時候用 RCU 讀一格，拿到 folio 後要上鎖再確認它的 <code>folio-&gt;swap</code> 還是原來那一槽。和第 1 回的 page cache 查找是同一個形狀。</p>', { kind: 'deep' })
.conclude('<b>手法：分配器按 CPU 分片；槽位狀態壓在一個字裡，用低位元分型。</b>',
  { proof: '<code>verify/ch13-reclaim-b1</code>：<code>swap_table=4096 swap_cluster_info=48</code>（4 KiB page：512 槽 × 8 bytes）。', cite: ['mm/swap_table.h', '* Swap table entry type and bits layouts:'] })

.section('把所有指向它的 PTE 改寫', {
  goal: '寫出之後，任何行程再碰這個位址都會缺頁，而且知道去哪裡找。',
  problem: '這頁可能被 fork 出來的多個行程映射。只要有一個 PTE 還指著舊頁框，頁框被重用後它就讀到別人的資料。' })
.p('<code>try_to_unmap()</code>（Ch12 的反向映射）走訪每個 PTE。對有 swap 座位的 anon folio：')
.code({ file: 'mm/rmap.c', fn: 'static bool ttu_anon_swapbacked_folio(struct vm_area_struct *vma,', focus: {
    dup: 'if (folio_dup_swap(folio, page) < 0)', a: 'dec_mm_counter(mm, MM_ANONPAGES);', s: 'inc_mm_counter(mm, MM_SWAPENTS);', set: 'set_pte_at(mm, address, ptep,' } })
.p('PTE 的 valid 位元是 0，其餘位元裝著 <code>swp_entry_t</code>。硬體看到 invalid 就缺頁；核心看到內容就知道是哪一槽。每多一個這樣的 PTE，槽的使用次數加 1。行程的帳從 RSS 移到 swap。')
.p('全部 unmap 完，<code>pageout()</code> 才呼叫 <code>swap_writeout()</code>：')
.code({ file: 'mm/page_io.c', fn: 'int swap_writeout(struct swap_io_ctx *ctx, struct folio *folio)', title: 'swap_writeout()（節錄：三種不寫裝置的情況和寫出）', from: 'if (folio_free_swap(folio))', to: '__swap_writeout(ctx, folio);',
  skip: [['rcu_read_lock();', 'rcu_read_unlock();', ]],
  focus: { free: 'if (folio_free_swap(folio))', zero: 'if (is_folio_zero_filled(folio)) {', z: 'if (zswap_store(folio)) {', w: '__swap_writeout(ctx, folio);' } })
.p('沒人還需要這一槽、整頁是 0、或 zswap 收下壓縮版時，都不必寫裝置。寫完之後 <code>__remove_mapping()</code> 把 swap table 那一格從 PFN 換成 shadow，頁框釋放。')
.fig({ type: 'flow', id: 'life', title: '一個 anon 頁換出的四步', nodes: [
    { id: 'l1', label: '分槽', sub: '格子 = PFN', kind: 'code', col: 0, row: 0 },
    { id: 'l2', label: 'unmap', sub: 'PTE = swap entry', kind: 'code', col: 1, row: 0 },
    { id: 'l3', label: '寫出', sub: 'writeback 旗標', kind: 'code', col: 2, row: 0 },
    { id: 'l4', label: '釋放頁框', sub: '格子 = shadow', kind: 'code', col: 3, row: 0 } ],
  edges: [ { from: 'l1', to: 'l2', kind: 'call' }, { from: 'l2', to: 'l3', kind: 'call' }, { from: 'l3', to: 'l4', kind: 'call' } ] })
.conclude('<b>手法：先建好「去哪裡找」，再拆掉舊的指標。</b>缺頁時找得到內容：在 swap cache，或在裝置上（全 0 頁只記一個旗標，開了 zswap 時在壓縮池）。',
  { proof: '實驗 <code>swap</code>（64 MiB 上限，寫 128 MiB）：<code>memory.swap.current=65MB</code>；讀 <code>/proc/self/pagemap</code> 看到第 0 頁是 <code>swapped</code>、<code>type=0 offset=512</code>，第 1 頁 <code>offset=513</code>。', cite: ['mm/rmap.c', 'inc_mm_counter(mm, MM_SWAPENTS);'] })

.section('用缺頁把它拿回來', {
  goal: '行程讀到換出的位址時，拿回原本的內容，而且不要一頁一次 I/O。',
  problem: '缺頁時只有 PTE 裡的槽號。這一槽可能還在 swap cache（寫出中、或別人剛讀回）。兩個 thread 可能同時缺同一頁。' })
.p('<code>do_swap_page()</code> 先查 swap cache，沒有才讀裝置：')
.code({ file: 'mm/memory.c', fn: 'vm_fault_t do_swap_page(struct vm_fault *vmf)', title: 'do_swap_page()（節錄：找 folio）', from: 'folio = swap_cache_get_folio(entry);', to: 'if (unlikely(!folio_matches_swap_entry(folio, entry)))',
  skip: [['if (IS_ERR_OR_NULL(folio)) {', 'goto unlock;']],
  focus: { c: 'folio = swap_cache_get_folio(entry);', sync: 'folio = swapin_sync(entry, GFP_HIGHUSER_MOVABLE,', ra: 'folio = swapin_readahead(entry, GFP_HIGHUSER_MOVABLE, vmf);', maj: 'ret = VM_FAULT_MAJOR;', lock: 'ret |= folio_lock_or_retry(folio, vmf);' } })
.p('之後的步驟是熟悉的形狀：鎖住 folio、確認它還屬於這一槽、拿 PTE 鎖、確認 PTE 沒變（<code>pte_same</code>），才寫回一個指向頁框的 PTE。任何一步對不上就放棄，讓缺頁重來。')
.p('預讀的單位由 <code>vm.page-cluster</code> 控制：最多 <code>2^page_cluster</code> 頁。開機時依記憶體大小設 2 或 3。同步型裝置（zram 一類）走 <code>swapin_sync</code>，不做預讀。')
.aside('<p>讀回來的頁不一定馬上釋放槽位。內容還和裝置上一致時保留著，下次回收可以不寫就丟。<code>SwapCached</code> 就是這種「兩邊都有」的量。</p>', { kind: 'deep' })
.conclude('<b>手法：睡過覺之後，每個前提都重新驗一次，不符就整個重來。</b>',
  { proof: '同一個實驗讀回 32768 頁：<code>bad=0</code>（內容全對），<code>majflt=4096 minflt=28672</code>。<code>page_cluster=3</code>，一次讀 8 頁，其餘 7 頁在 swap cache 裡等著，只算 minor fault。', cite: ['mm/memory.c', 'folio = swapin_readahead(entry, GFP_HIGHUSER_MOVABLE, vmf);'] })

.section('算清楚槽位什麼時候能歸還', {
  goal: 'swap 空間不會因為沒人要的舊內容而漏掉，也不會在還有人要時被收回。',
  problem: '一個槽可能同時被好幾個 PTE 指著（fork 之後父子共用），又可能同時在 swap cache 裡。任何一邊自己決定「我用完了」都會讓另一邊讀到別的資料。' })
.p('swap table 那一格裡的使用次數，數的是<b>指向這一槽的 PTE 等持有者</b>。swap cache 不算在次數裡，它用格子的型別表示。兩者都沒有了，槽才空出來。')
.code({ file: 'mm/swap_state.c', fn: 'static void __swap_cache_do_del_folio(struct swap_cluster_info *ci,', title: '__swap_cache_do_del_folio()（節錄：移出 swap cache）', from: 'do {', to: '__swap_cluster_free_entries(si, ci, ci_start, nr_pages);', focus: {
    cnt: 'if (__swp_tb_get_count(old_tb))', sh: '__swap_table_set(ci, ci_off, shadow_to_swp_tb(shadow,', free: '__swap_cluster_free_entries(si, ci, ci_start, nr_pages);' } })
.p('移出 swap cache 時逐格看次數。還有人持有就留下 shadow；次數是 0 就整槽釋放。反方向也一樣：最後一個 PTE 放掉時，若 folio 還在 cache 裡，槽不會立刻消失。')
.p('換入之後要不要順手放掉 swap cache，也是一個取捨：')
.code({ file: 'mm/memory.c', fn: 'static inline bool should_try_to_free_swap(struct swap_info_struct *si,', focus: {
    fast: 'if (data_race(si->flags & SWP_SYNCHRONOUS_IO))', full: 'if (mem_cgroup_swap_full(folio) || (vma->vm_flags & VM_LOCKED) ||', wr: 'return (fault_flags & FAULT_FLAG_WRITE) && exclusive;' } })
.p('留著：下次回收不必重寫（內容沒變時）。放掉：省 swap 空間。快的裝置、swap 快滿、頁被 mlock、或馬上要寫（裝置上那份會過期）時放掉。')
.aside('<p>寫會碰 swap entry 的程式（自己走 page table 的那種）要記得：非 present 的 PTE 可能是 swap、migration、poison 等不同種類。先用 <code>softleaf_from_pte()</code> 分型，不要直接當成 swap。複製一個 swap PTE 要加次數，清掉要減次數。</p>', { kind: 'warn' })
.conclude('<b>手法：兩種持有者分開記（次數與型別），兩邊都歸零才釋放。</b>',
  { proof: '原始碼。fork 後父子共用槽的次數變化沒有量，未確認：查法是在 <code>swap</code> 測試裡換出後 <code>fork()</code>，比較 <code>SwapFree</code> 在父子各自讀回前後的值。', cite: ['mm/swap_state.c', 'if (!folio_swapped) {'] })

.verify('<pre>ch13 wrote 128 MB anon: anon=62 MB swapcached=0 MB pswpout=16643 pages\nch13 memory.swap.current=65 MB SwapFree=62 MB\nch13 page 0           swapped: type=0 offset=512\nch13 page 1           swapped: type=0 offset=513\nch13 read back: bad=0 majflt=4096 minflt=28672 pswpin +32767 workingset_refault_anon=32775</pre><p>對照總目標：64 MiB 上限裝下了 128 MiB 的資料，一個位元組都沒錯。代價是讀回時整批重新換入（<code>pswpin</code> 約 32768 頁，裝置讀了整整一遍）。（<code>run.sh b1 swap</code> 的輸出；數字每次略有不同。）</p>')
.next('有 swap 時，anon 頁多一條退路。swap 也滿了，或根本沒有 swap，回收掃來掃去一頁都收不到。這時只剩最後一招。')
.emit();
