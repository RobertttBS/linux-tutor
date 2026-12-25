'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const VS = 'mm/vmscan.c';
const WS = 'mm/workingset.c';
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const slot = (x, l, tone, y = 96) => B(x, y, 40, 40, l, tone ? { tone } : {});

P.chapter({ series: __dirname + '/series.json', n: 4 })

.recall('上回：回收從 LRU 串列尾端摘候選者，過關的才釋放。這一回回答：誰會排到尾端。以下除了最後一節，講的都是傳統 LRU（build B1）。')

.section('讓只用一次的資料先走', {
  goal: '掃過一次大檔案，不會把常用資料全擠出去。',
  problem: '課本比較 FIFO、LRU、Clock 的命中率。真正的 LRU 要在<b>每次存取</b>時把頁移到串列頭：讀寫記憶體是硬體指令，kernel 根本看不到。就算看得到，幾百萬頁搶一把串列鎖也做不起。而且純 LRU 遇到一次性的大掃描會全軍覆沒。' })
.p('Linux 把頁分成兩條串列：<b>inactive</b>（試用中）和 <b>active</b>（證明過自己）。新進快取的頁放 inactive。回收只從 inactive 尾端摘。檔案頁和 anon 頁各一對，共四條，另有一條 unevictable。')
.p('看圖時先找頭和尾：頁從哪一端進來，又從哪一端被拿走。')
.fig({ type: 'tree', id: 'lists', title: '再次被用才搬到 active，回收只從 inactive 尾端拿', alt: '新頁進 inactive 頭，再次被用搬到 active 頭，inactive 太短時 active 尾端搬回 inactive 頭，回收從 inactive 尾端拿走',
  width: 390, height: 300, legend: '箭頭是頁搬動的方向。兩條串列的頭畫在相反的兩邊，箭頭才不會交叉。省略可執行檔的例外，以及剛趕走又讀回來的頁（第 4 節）。',
  items: { fa: B(212, 72, 336, 56), ta: T(48, 26, 'active：留用', { anchor: 'start' }), ah: B(332, 72, 74, 38, '頭', { tone: 'ok' }), am: B(212, 72, 74, 38, '…', { tone: 'ok' }), at: B(92, 72, 74, 38, '尾', { tone: 'ok' }),
    fi: B(212, 202, 336, 56), ti: T(152, 248, 'inactive：試用中', { anchor: 'start' }), ih: B(92, 202, 74, 38, '頭', { tone: 'accent' }), im: B(212, 202, 74, 38, '…', { tone: 'accent' }), it: B(332, 202, 74, 38, '尾', { tone: 'accent' }),
    nw: B(92, 278, 96, 34, '新讀進來'), out: B(332, 278, 96, 34, '回收', { tone: 'red' }) },
  edges: { up: { from: 'im', to: 'ah', label: '再次被用' }, dn: { from: 'at', to: 'ih', label: 'inactive 太短' }, n: { from: 'nw', to: 'ih' }, o: { from: 'it', to: 'out' } }, hot: ['up', 'o'] })
.p('沒再被用到的頁會一路滑到 inactive 尾端，被回收拿走。它在 page cache 裡的格子會留下一筆 shadow，第 4 節會用到。')
.p('<code>folio_add_lru()</code> 並不立刻碰串列。它把 folio 放進每個 CPU 的小批次（<code>folio_batch</code>），滿了才拿一次 <code>lru_lock</code> 整批掛上。剛加入的 folio 有一小段時間「還不在串列上」。寫除錯碼看 <code>PG_lru</code> 時要知道這點。')
.conclude('<b>手法：用兩個粗分類代替完整排序。</b>不維護誰比誰新，只維護「試用中」和「留用」。',
  { proof: '實驗 <code>lru</code> 第一輪：熱檔只讀 1 次（留在 inactive），串流讀 256 MiB 之後 <code>hot cache=0</code>。串流資料自己也只用一次，所以兩者一起依進入順序流出。', cite: [WS, '* Per node, two clock lists are maintained for file pages: the'] })

.section('第二次被用才升級', {
  goal: '分辨「讀過一次」和「真的常用」。',
  problem: '存取有兩種。透過 <code>read()</code> 的，kernel 看得到，因為要經過它。透過 mmap 的位址直接讀寫的，kernel 看不到，只有硬體在 PTE 上留下一個 accessed 位元。' })
.p('<code>read()</code> 這邊，每次呼叫 <code>folio_mark_accessed()</code>。它用兩個旗標數到二：')
.code({ file: 'mm/folio.c', fn: 'void folio_mark_accessed(struct folio *folio)', focus: {
    gen: 'if (lru_gen_enabled()) {',
    one: { has: 'folio_set_referenced(folio);', refs: ['ref-1'] },
    two: { has: '} else if (!folio_test_active(folio)) {', refs: ['ref-2'] },
    act: 'workingset_activation(folio);' } })
.p(`${r('ref-1', '第一次')}只記 referenced。${r('ref-2', '第二次')}才移到 active，並清掉 referenced。`)
.p('mmap 這邊，回收掃到尾端的 folio 時才去看：<code>folio_referenced()</code> 用反向映射走訪每個 PTE，讀出並清除 accessed 位元。')
.code({ file: VS, fn: 'static enum folio_references folio_check_references(struct folio *folio,', title: 'folio_check_references()（節錄：傳統 LRU 的部分）', from: 'referenced_folio = folio_test_clear_referenced(folio);', to: 'return FOLIOREF_RECLAIM;', toNear: 1043, focus: {
    two: 'if (referenced_folio || referenced_ptes > 1)', exec: 'if (is_exec_file_folio(folio, &vma_flags))', } })
.p('一次 PTE 參照只換到「再繞 inactive 一圈」。因為映射進來的那次缺頁本身就會留下參照。兩個以上的映射都用過，或是第二圈又被用到，才升級。可執行的檔案頁例外，用一次就升：程式碼被趕走的代價很高。')
.fig({ type: 'table', id: 'ref', title: '實驗 journey：一個檔案 folio 的旗標（build B1）', cols: ['步驟', 'active', 'referenced', 'workingset'], rows: [
    { id: 'ref-1', cells: ['第一次 <code>read</code>', '0', '1', '0'] },
    { cells: ['同一個 fd 再讀一次同一頁', '0', '1', '0'] },
    { id: 'ref-2', cells: ['另一次 <code>open</code> 再讀', '1', '0', '0'] },
    { cells: ['<code>mmap</code> 後 <code>MADV_COLD</code>', '0', '0', '1'] } ] })
.p('第二列沒有升級。原因在第 1 回看過：同一個開啟檔案連續讀同一個 folio，<code>filemap_read()</code> 不再呼叫 <code>folio_mark_accessed()</code>。用一次一小塊的方式讀檔，不會讓每頁都被當成熱資料。')
.aside('<p><code>MADV_COLD</code> 是使用者空間主動降級，順便清掉參照紀錄；降級時設 workingset。<code>posix_fadvise(DONTNEED)</code> 則直接嘗試丟掉乾淨的頁。知道自己存取模式的程式可以幫回收的忙。</p>', { kind: 'note' })
.conclude('<b>手法：用次數門檻過濾一次性存取。</b>軟體看得到的存取當場記；看不到的，等要淘汰時才去收硬體留下的位元。',
  { proof: '上表是 module <code>apps/ch13-lab/mm13probe.c</code> 直接讀 folio 旗標的輸出。', cite: [VS, 'folio_set_referenced(folio);', 1020] })

.section('只在有需要時降級', {
  goal: '常用資料留在 active，但 active 不能佔滿整個記憶體。',
  problem: '如果每次回收都從 active 尾端搬一些下來，熱資料遲早被沖掉。如果永遠不搬，新資料沒有空間證明自己，工作集換了也跟不上。' })
.p('回收先判斷 inactive 是否「太短」。短了才掃 active：')
.code({ file: VS, fn: 'static bool inactive_is_low(struct lruvec *lruvec, enum lru_list inactive_lru)' })
.p('這一對串列合計不到 1 GiB 時，inactive 要不小於 active。越大，容許 active 是 inactive 的越多倍（<code>sqrt(10 × GB)</code> 倍）。另一個觸發條件是偵測到工作集在換人（出現新的 refault 晉升）。')
.p('被掃到的 active folio 幾乎一律降級，<b>就算剛被用過</b>。例外是可執行檔的頁。降下來的頁設 workingset，記住它當過 active。它在 inactive 上再被用到，可以很快回去。')
.fig({ type: 'table', id: 'lr', title: '實驗 lru：64 MiB 上限，熱檔 16 MiB（4096 頁），串流 256 MiB', cols: ['做法', '串流開始前', 'pgdeactivate', '熱檔剩下'], rows: [
    { cells: ['讀 1 次', 'inactive 16 MiB', '+0', '0'] },
    { cells: ['讀 2 次', 'active 16 MiB、inactive 0', '+4097', '1024'], cls: 'bad' },
    { cells: ['讀 2 次，再讀 24 MiB 墊底', 'inactive 32 MiB、active 16 MiB', '+0', '4096'], cls: 'ok' } ] })
.p('第二列出乎意料。熱資料已經在 active，仍然丟了四分之三。判斷用的 <code>lruvec_page_state()</code> 是 memcg 的彙總統計，各 CPU 的增量要 flush 才算進去。回收前只做「有限度」的 flush：')
.code({ file: 'mm/memcontrol.c', fn: 'void mem_cgroup_flush_stats_ratelimited(struct mem_cgroup *memcg)' })
.p('定期 flush 每 2 秒一次，只有遲到超過一輪才在這裡補做。串流剛讀進來的頁還沒算進 inactive 時，回收看到的是「inactive 幾乎是 0、active 16 MiB」，於是開始降級。<b>這個解釋是從原始碼推論的</b>，墊底實驗（先讓 inactive 的統計夠大）和它一致。沒有直接讀到判斷當下的數值：未確認。查法：在 <code>inactive_is_low</code> 用 kprobe 或暫時加 <code>trace_printk</code> 印兩個值。')
.aside('<p>給寫回收相關程式的人：<code>lruvec_page_state()</code> 是近似值。要拿它做決定，先想清楚「落後幾秒、差幾千頁」時行為是否仍可接受。同一段程式裡，<code>get_scan_count()</code> 算掃描量用的是 <code>lruvec_lru_size()</code>。</p>', { kind: 'warn' })
.conclude('<b>active 的保護是有條件的</b>：只在 inactive 夠長時成立，而「夠長」是用近似的統計判斷的。',
  { proof: '上表三列，<code>tools/vm.sh apps/ch13-lab/run.sh b1 lru</code>。', cite: ['mm/memcontrol.c', '/* Only flush if the periodic flusher is one full cycle late */'] })

.section('記住趕走過誰', {
  goal: '淘汰錯了（剛丟就要用）能被發現，並且修正。',
  problem: 'inactive 太短時，一頁來不及被用第二次就流出去了。下次讀回來又是「新的」，又流出去。工作集永遠進不了 active，系統一直在讀磁碟（thrashing）。' })
.p('丟掉一頁時，XArray 的格子不清空，換成 shadow entry。裡面壓了淘汰當時的時間戳：')
.code({ file: WS, fn: 'static void *pack_shadow(int memcgid, pg_data_t *pgdat, unsigned long eviction,', focus: {
    pk: 'eviction = (eviction << MEM_CGROUP_ID_SHIFT) | memcgid;', ws: 'eviction = (eviction << WORKINGSET_SHIFT) | workingset;', xa: 'return xa_mk_value(eviction);' } })
.p('時間戳不是時鐘，是 <code>nonresident_age</code>：每淘汰或晉升一頁就加 1 的計數器。頁回來時（refault），兩個值相減：')
.code({ file: WS, fn: 'bool workingset_test_recent(void *shadow, bool file, bool *workingset,', title: 'workingset_test_recent()（節錄：比較距離）', from: 'refault_distance = ((refault - eviction) &', to: 'return refault_distance <= workingset_size;', focus: {
    d: 'refault_distance = ((refault - eviction) &', size: 'workingset_size = lruvec_page_state(eviction_lruvec, NR_ACTIVE_FILE);', cmp: 'return refault_distance <= workingset_size;' } })
.p('<b>refault distance 回答的是：記憶體再多幾頁，它就不會被趕走？</b>如果這個數字不超過 active（加上有 swap 時的 anon），表示把這些頁讓一些出來就留得住它。於是直接放進 active，讓它和原本的住戶競爭。')
.p('下圖看 A 被趕走以後，計數怎麼跟著它往外移的格數一起增加。圖上的「計數」就是 <code>nonresident_age</code>。')
.fig({ type: 'anim', id: 'rd', title: '回來時算一算：差幾格就留得住', alt: 'A 被趕走時記下計數 10，之後 B、C 也被趕走，計數到 13；A 回來時相減得 3，不超過 active 的 4 頁，直接進 active',
  width: 390, height: 270, legend: '3 格和 4 頁是舉例，一次只趕一頁。假設讀回 A 時剛好有空位；要先趕走一頁的話，計數和距離都多 1。程式碼節錄自 3 個函式，太長的行用「…」縮短。',
  code: { cite: 'mm/workingset.c', lines: ['eviction = …nonresident_age…;', 'refault = …nonresident_age…;', 'refault_distance = refault - eviction…;', 'return …distance <= workingset_size;', 'if (!workingset_test_recent(…))', '    goto out;', 'folio_set_active(folio);'],
    src: ['eviction = atomic_long_read(&lruvec->nonresident_age);', 'refault = atomic_long_read(&eviction_lruvec->nonresident_age);', ['refault_distance = ((refault - eviction) &', '(file ? EVICTION_MASK : EVICTION_MASK_ANON));'], 'return refault_distance <= workingset_size;', 'if (!workingset_test_recent(shadow, file, &workingset, true))', null, null] },
  items: { fr: B(80, 96, 144, 54), tf: T(80, 54, 'inactive（試用中）'), gh: T(256, 54, '已趕走（只剩 shadow）'), cnt: B(330, 20, 110, 32, '計數 10', { tone: 'accent' }),
    F: slot(34, 'F', 'ok'), E: slot(34, 'E', 'ok'), D: slot(34, 'D', 'ok'), C: slot(34, 'C'), B: slot(80, 'B'), A: slot(126, 'A', 'warn'),
    note: B(194, 146, 144, 32, 'A 的 shadow：10', { tone: 'warn' }), calc: T(195, 184, '13 − 10 = 3：再長 3 格就留得住 A', { tone: 'accent' }),
    fa: B(149, 236, 190, 54), ta: T(258, 236, 'active（4 頁）', { anchor: 'start' }), J: slot(80, 'J', null, 236), K: slot(126, 'K', null, 236), L: slot(172, 'L', null, 236), M: slot(218, 'M', null, 236), A2: slot(34, 'A', 'ok', 236) },
  edges: {}, hidden: ['D', 'E', 'F', 'note', 'calc', 'A2'],
  steps: [
    { say: 'inactive 只有 3 格。A 排在尾端，下一個就輪到它。', hot: ['A'] },
    { say: '讀進 D，A 被擠出去。先把計數 10 記在 A 的 shadow 裡，計數再加一，變成 11。', line: 0, set: { A: { x: 194, tone: 'mute' }, B: { x: 126 }, C: { x: 80 }, cnt: { label: '計數 11' } }, show: ['D', 'note'], hot: ['A', 'note'] },
    { say: '讀進 E，B 被擠出去。計數變成 12，A 又往外一格。', set: { A: { x: 240 }, note: { x: 240 }, B: { x: 194, tone: 'mute' }, C: { x: 126 }, D: { x: 80 }, cnt: { label: '計數 12' } }, show: ['E'], hot: ['B', 'cnt'] },
    { say: '讀進 F，C 被擠出去。計數變成 13，A 再往外一格。', set: { A: { x: 286 }, note: { x: 286 }, B: { x: 240 }, C: { x: 194, tone: 'mute' }, D: { x: 126 }, E: { x: 80 }, cnt: { label: '計數 13' } }, show: ['F'], hot: ['C', 'cnt'] },
    { say: '又要讀 A 了。讀出現在的計數 13，再拿出 shadow 裡的 10。', line: 1, hot: ['note', 'cnt'] },
    { say: '相減得 3，正好是 A 在外面的第幾格。inactive 要是多 3 格，A 就還在裡面。', line: 2, show: ['calc'], hot: ['A', 'calc'] },
    { say: '假設沒有 swap，只和 active 比：3 不超過 4。active 讓出 3 格，就留得住 A。', line: 3, hot: ['ta', 'calc'] },
    { say: '所以 A 直接進 active，和原來的頁競爭。這算一次升級，計數也加一。', line: 6, set: { cnt: { label: '計數 14' }, fa: { x: 126, w: 236 }, ta: { label: 'active（5 頁）' } }, show: ['A2'], hide: ['A', 'note', 'calc'], hot: ['A2', 'cnt'] } ] })
.p('回來時的計數減掉趕走時的計數，就是距離。距離不超過 active 的大小，就直接升。')
.p('實驗 <code>refault</code> 讓一個檔案迴圈重讀。80 MiB 在 64 MiB 的限制裡：第 2、3 圈 <code>refault +20480 activate +0</code>，每圈全部重讀。距離比 active 大得多，晉升也沒用。56 MiB 的迴圈加上 16 MiB 的 active 熱檔：')
.fig({ type: 'table', id: 'rf', title: '56 MiB 迴圈（每圈 14336 頁）', cols: ['圈', '重讀量', 'refault', 'activate', '迴圈後 active'], rows: [
    { cells: ['1', '56 MiB（首次）', '0', '0', '14 MiB'] },
    { cells: ['2', '56 MiB', '14336', '6016', '37 MiB'] },
    { cells: ['3', '32 MiB', '8320', '8320', '53 MiB'] } ] })
.p('一圈一圈，迴圈資料擠進 active。最後迴圈檔 14336 頁全在快取。代價是原來的熱檔只剩 1792 頁：系統認定「現在常用的是迴圈」。')
.p('逐步頁面跟著一個檔案頁走完讀入、升級、降級、回收、讀回來。', { walk: { href: '../../codeviz/13-reclaim/folio.html', label: '逐步看一個 folio 的一生' } })
.conclude('<b>手法：淘汰後留一點點紀錄，用事後的證據修正策略。</b>幾個位元組換來對自己錯誤的量測。',
  { proof: '上表是 <code>memory.stat</code> 的 <code>workingset_refault_file</code>、<code>workingset_activate_file</code> 差值。<code>journey</code> 中被 <code>MADV_PAGEOUT</code> 趕走後，格子裡是一個 shadow 值，讀回來的 folio <code>workingset=1 active=1</code>。', cite: [WS, 'return refault_distance <= workingset_size;'] })

.section('換一種分代的做法', {
  goal: '知道遇到 CONFIG_LRU_GEN 的機器時，哪些前面的結論不能套用。',
  problem: '傳統做法要靠反向映射一頁一頁查 PTE，映射多時很貴；兩條串列也只能表達兩種新舊。' })
.p('<b>MGLRU</b> 是另一套實作，由 <code>CONFIG_LRU_GEN</code> 編入。是否預設啟用看 <code>CONFIG_LRU_GEN_ENABLED</code>。兩個都沒有 <code>default y</code>，arm64 defconfig 也沒開。所以「新 kernel 一律用 MGLRU」是錯的；發行版常自己打開。執行期看 <code>/sys/kernel/mm/lru_gen/enabled</code>。')
.p('表裡的 <b>tier</b> 是同一個世代裡再分的層：經 fd 讀過 N 次的 folio 在第 <code>order_base_2(N)</code> 層。哪一層丟掉後明顯更常被讀回來，淘汰時就保護那一層以上。', { cite: ['Documentation/mm/multigen_lru.rst', 'times through file descriptors is in tier ``order_base_2(N)``.'] })
.fig({ type: 'table', id: 'mg', title: '差在哪裡', cols: ['', '傳統', 'MGLRU'], rows: [
    { cells: ['分類', 'active / inactive', '最多 4 個世代（generation）'] },
    { cells: ['找 PTE 的 accessed 位元', '淘汰時查反向映射', '世代快用完時走訪行程的 page table（CPU 要會自己設 accessed 位元），加上淘汰時看鄰居'] },
    { cells: ['fd 存取', '第二次升 active', '當下只加參照次數，不換世代；淘汰掃到時才決定要不要往較新的世代移'] },
    { cells: ['refault 之後的調整', 'refault distance 決定升不升', '依各 tier 的 refault 比例回授，決定保護哪些'] } ] })
.p('page table 走訪由回收帶動，沒有固定週期。本章的 QEMU 是 cortex-a57，不會自己設 accessed 位元，所以 B3 沒有做這種走訪：<code>enabled</code> 讀到 <code>0x0001</code>，只有核心功能，代表走訪的 <code>0x0002</code> 沒有設。B3 的實測不包含這個機制。', { cite: [VS, 'return arch_has_hw_pte_young() && get_cap(LRU_GEN_MM_WALK);'] })
.p('fd 那一列是重點。文件說明的假設是：透過 file descriptor 的存取沒有時間局部性，除非 refault 顯示不是這樣。所以傳統 LRU 上「讀兩次就保住」的經驗不適用。')
.code({ file: 'include/linux/mm_inline.h', title: 'lru_tier_from_refs()（節錄）', fn: 'static inline int lru_tier_from_refs(int refs, bool workingset)', from: 'static inline int lru_tier_from_refs(int refs, bool workingset)', to: 'return workingset ? MAX_NR_TIERS - 1 : order_base_2(refs);', toNear: 153 })
.p('淘汰掃到最老世代時，<code>sort_folio()</code> 有兩個「保護」條件，成立一個就往較新的世代移：tier 高過回授迴路定的門檻；或參照次數已記滿且帶 workingset（這一條不看 tier）。另外，已經因為 accessed 位元升到別代的、所在 zone 這次不收的，也不淘汰。回收的其他部分（<code>shrink_folio_list()</code>、shadow entry、writeback）兩套共用。')
.conclude('<b>手法：把「升級」延後到淘汰的時候做</b>：平常只用原子操作改旗標，不搬串列、不搶鎖。',
  { proof: 'build B3（<code>lru_gen enabled=0x0001</code>，沒有 page table 走訪）跑 <code>lru</code>：三輪熱檔都剩 0、<code>pgdeactivate +0</code>。<code>journey</code> 裡另一次 open 再讀，<code>refs</code> 從 1 變 2，<code>gen</code> 仍是 1、<code>active</code> 仍是 0。', cite: ['Documentation/mm/multigen_lru.rst', 'pattern unless outlying refaults have been observed.'] })

.verify('<pre>[hot read once]  streaming 256M: pgdeactivate +0     hot cache=0 evicted=4096\n[hot read twice] streaming 256M: pgdeactivate +4097  hot cache=1024 evicted=3072\n[twice+filler]   streaming 256M: pgdeactivate +0     hot cache=4096 evicted=0</pre><p>對照總目標：只用一次的串流資料自己流出（第 1 行，熱檔也只用一次時同樣流出）。用兩次的資料有機會留下，但不保證（第 2、3 行）。開發時的觀察點：<code>memory.stat</code> 的 <code>inactive_file</code>、<code>active_file</code>、<code>workingset_*</code>、<code>pgdeactivate</code>。</p>')
.next('檔案頁丟掉就好，內容在磁碟上。anon 頁沒有這種退路。下回看它怎麼被收走。')
.emit();
