'use strict';
const C = require('./common.js');
const P = C.P; const r = C.r;
const R = 'mm/rmap.c';
const RH = 'include/linux/rmap.h';
const PF = 'include/linux/page-flags.h';
// 補圖用：文字、方塊、一排頁號
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const cells = (k, y, from) => Object.fromEntries(Array.from({ length: 108 - from }, (_, i) => from + i).map(n =>
  [k + n, { shape: 'bar', x: 14 + (n - 100) * 46, y, w: 42, h: 32, label: String(n), tone: n === 102 ? 'accent' : 'plain' }]));

P.chapter({ series: C.series, n: 5 })
.recall('上回說到，<code>fork</code> 讓父子的 page table 指向同一張匿名頁，寫入時再複製。現在反過來問：手上只有那張實體頁，誰在用它？')

.section('讓頁自己記得從哪裡查', {
  goal: '從一個 folio 走到「可能映射它的 VMA 集合」，不掃任何 page table。',
  problem: '要回收或搬移一張實體頁，必須拆掉每一個指向它的 PTE。課本通常只說「更新 page table」。掃所有行程的所有 page table 太貴。每張頁各存一串 PTE 指標又太佔記憶體，<code>fork</code> 時還要逐頁更新。' })
.p('Linux 的做法是存「哪一群物件」而不是「哪些 PTE」。<code>folio-&gt;mapping</code> 一個指標兩用，最低位元分辨種類：')
.code({ file: PF, fn: '#define FOLIO_MAPPING_ANON', near: 716, end: '#define FOLIO_MAPPING_FLAGS', title: 'folio->mapping 的低位旗標', focus: { a: { has: '#define FOLIO_MAPPING_ANON	0x1', refs: ['r-anon'] } } })
.code({ file: PF, fn: 'static __always_inline bool folio_test_anon(const struct folio *folio)', focus: { t: 'return ((unsigned long)folio->mapping & FOLIO_MAPPING_ANON) != 0;' } })
.p(`位元是 1：指向 ${r('r-anon', '<code>anon_vma</code>')}。位元是 0：指向檔案的 ${r('r-file', '<code>address_space</code>')}。另一個欄位 <code>folio-&gt;index</code> 是「第幾頁」。兩個合起來就能算出虛擬位址。`)
.fig({ type: 'flow', id: 'two', nodes: [
    { id: 'r-folio', label: 'folio', sub: 'mapping、index', col: 1, row: 1, span: 2, kind: 'mem' },
    { id: 'r-anon', label: 'anon_vma', sub: '匿名頁', col: 1, row: 2, kind: 'mem' }, { id: 'r-file', label: 'address_space', sub: '檔案頁', col: 2, row: 2, kind: 'mem' },
    { id: 'r-av', label: '區間樹上的 VMA', col: 1, row: 3, kind: 'note' }, { id: 'r-fv', label: 'i_mmap 上的 VMA', col: 2, row: 3, kind: 'note' } ],
  edges: [ { from: 'r-folio', to: 'r-anon', kind: 'data', label: 'bit0=1' }, { from: 'r-folio', to: 'r-file', kind: 'data', label: 'bit0=0' }, { from: 'r-anon', to: 'r-av', kind: 'pass' }, { from: 'r-file', to: 'r-fv', kind: 'pass' } ] })
.aside('<p>還有第三種：KSM（內容相同的匿名頁合併）用兩個低位元同時設起來表示。本章不談。</p>', { kind: 'deep' })
.conclude('<b>手法：用指標的低位元做型別標籤</b>，一個欄位指向兩種結構。', { proof: '<code>folio_test_anon()</code> 只測 bit 0。GDB 印出的 <code>folio-&gt;mapping - 1</code> 就是 <code>anon_vma</code> 位址（下面第四節）。', cite: [PF, 'return ((unsigned long)folio->mapping & FOLIO_MAPPING_ANON) != 0;'] })

.section('讓子行程的頁和父行程的頁各找各的', {
  goal: 'fork 之後，從舊頁能找到父子兩邊，從子行程自己寫出的新頁只找子行程。',
  problem: '如果父子共用一個 <code>anon_vma</code>，子行程新寫的頁反查時也會走過父行程和所有兄弟。一個伺服器 fork 幾千個 worker，每次回收一頁都要走幾千個不相干的 VMA。' })
.p('每個行程的 VMA 有自己的 <code>anon_vma</code>，同時<b>也掛在祖先的 <code>anon_vma</code> 上</b>。中間的連接物叫 <code>anon_vma_chain</code>：')
.code({ file: RH, fn: 'struct anon_vma_chain {', focus: { v: { has: 'struct vm_area_struct *vma;', refs: ['av-pc'] }, a: { has: 'struct anon_vma *anon_vma;', refs: ['av-pc'] }, rb: { has: 'struct rb_node rb;', refs: ['av-pc'] } } })
.code({ file: R, fn: 'int anon_vma_fork(struct vm_area_struct *vma, struct vm_area_struct *pvma)', from: 'rc = anon_vma_clone(vma, pvma, VMA_OP_FORK);', to: 'anon_vma_unlock_write(anon_vma);',
  skip: [...C.comments(R, 'rc = anon_vma_clone(vma, pvma, VMA_OP_FORK);', 'anon_vma_unlock_write(anon_vma);', 409)], title: 'anon_vma_fork()（節錄）', focus: {
    cl: { has: 'rc = anon_vma_clone(vma, pvma, VMA_OP_FORK);', refs: ['av-pc'] }, root: { has: 'anon_vma->root = pvma->anon_vma->root;', refs: ['av-pa'] }, own: { has: 'vma->anon_vma = anon_vma;', refs: ['av-ca'] }, ins: { has: 'anon_rmap_tree_insert(avc, anon_vma);', refs: ['av-cc'] } } })
.p(`${r('av-pc', '第一步把子 VMA 掛到父 VMA 所有的 anon_vma 上')}，讓「沒被複製過的舊頁」反查得到子行程。${r('av-ca', '第二步給子行程一個自己的 anon_vma')}，之後它 COW 出來的新頁記在這裡。${r('av-pa', '整棵樹的鎖只有一把')}：<code>root</code> 的 <code>rwsem</code>。`)
.p('看下圖從左邊的實體頁出發，沿著箭頭會走到哪幾個 VMA：')
.fig({ type: 'anim', id: 'av', title: '舊頁找得到父子兩邊，新頁只找子',
  alt: 'fork 時子 VMA 先掛到父的 anon_vma，再有自己的 anon_vma；子寫出的新頁記在子的 anon_vma，反查時不會走到父',
  width: 390, height: 300, legend: 'anon_vma 到 VMA 的每一條線是一個 anon_vma_chain。只畫一個子行程，沒有沿用舊的 anon_vma。程式碼節錄自 4 個函式，有省略。',
  code: { cite: 'mm/rmap.c', lines: [
    'rc = anon_vma_clone(vma, pvma, VMA_OP_FORK);',
    'if (rc || vma_has_anon_rmap(vma)) {',
    '    return rc; // 出錯，或沿用了舊的',
    'anon_rmap_tree_insert(avc, anon_vma);',
    'WRITE_ONCE(folio->mapping, … anon_vma);',
    'anon_rmap_tree_foreach(avc, anon_vma, …) {',
    '    while (page_vma_mapped_walk(&pvmw)) {' ],
  src: [null, null, 'return rc;', null, 'WRITE_ONCE(folio->mapping, (struct address_space *) anon_vma);', 'anon_rmap_tree_foreach(avc, anon_vma, pgoff_start, pgoff_end) {', null] },
  items: { h1: T(56, 18, '實體頁'), h2: T(194, 18, 'anon_vma'), h3: T(332, 18, 'VMA'),
    o: B(56, 82, 88, 56, '舊頁', { tone: 'accent' }), pa: B(194, 82, 104, 56, '父的'), pv: B(332, 82, 96, 56, '父 VMA'),
    n: B(56, 226, 88, 56, '新頁', { sub: '子寫的', tone: 'ok' }), ca: B(194, 226, 104, 56, '子的'), cv: B(332, 226, 96, 56, '子 VMA') },
  edges: { op: { from: 'o', to: 'pa' }, pp: { from: 'pa', to: 'pv' }, pc: { from: 'pa', to: 'cv' }, nc: { from: 'n', to: 'ca' }, cc: { from: 'ca', to: 'cv' } },
  hidden: ['n', 'ca', 'cv', 'pc', 'nc', 'cc'],
  steps: [
    { say: 'fork 之前。舊頁記著父的 anon_vma，從它找得到父 VMA。', hot: ['op', 'pp'] },
    { say: 'fork 出子 VMA，先把它掛到父的 anon_vma 上。舊頁記的東西不用改。', line: 0, show: ['cv', 'pc'], hot: ['cv', 'pc'] },
    { say: '再給子 VMA 一個自己的 anon_vma。', line: 3, show: ['ca', 'cc'], hot: ['ca', 'cc'] },
    { say: '假如這時要回收舊頁：從父的 anon_vma 出發，父子兩個 VMA 都走得到。', line: 5, hot: ['op', 'pp', 'pc'] },
    { say: '假如沒有回收，而是子行程寫入：複製出新頁，新頁記著子的 anon_vma。', line: 4, show: ['n', 'nc'], hot: ['n', 'nc'] },
    { say: '從舊頁還是走得到子 VMA。看了它的 PTE，才知道已經改指新頁，跳過。', line: 6, set: { cv: { sub: '不是舊頁', tone: 'mute' } }, hot: ['pc', 'cv'] },
    { say: '要回收新頁：從子的 anon_vma 出發，只看子 VMA，不會走到父行程。', line: 5, set: { cv: { sub: '', tone: 'ok' } }, hot: ['nc', 'cc'] } ] })
.p('掛在哪個 <code>anon_vma</code> 上，只代表「可能有映射」，真假要看 PTE。實際拆除時，最後一個映射拆掉就停，不一定把每個 VMA 都走完。')
.aside('<p><code>anon_vma</code> 在第一次匿名缺頁時由 <code>__anon_vma_prepare()</code> 配置（第 3 回看到的那一步）。它會先試著沿用相鄰 VMA 的。<code>anon_vma_clone()</code> 裡還有重用舊 anon_vma 的邏輯，避免一直 fork 的程式讓階層無限長高。</p>', { kind: 'deep' })
.conclude('<b>手法：多對多關係用獨立的「連接物件」表示</b>（這裡是 <code>anon_vma_chain</code>），兩邊各自用樹和串列走它。', { proof: '下面實測：5 個 VMA 各有自己的 <code>vma-&gt;anon_vma</code>，舊頁的 <code>mapping</code> 指向父行程那一個。', cite: [R, 'so rmap can find non-COWed pages in child processes.'] })

.section('用區間樹把 VMA 找出來', {
  goal: '只拜訪位移蓋得到這個 folio 的 VMA，並算出每一個的虛擬位址。',
  problem: '一個檔案可能被上千個行程映射不同的片段。一個 <code>anon_vma</code> 上的 VMA 也可能被切割過，只蓋一部分。' })
.p('兩種來源都是以「頁位移」為鍵的 <b>interval tree</b>。匿名版：')
.code({ file: R, fn: 'static void rmap_walk_anon(struct folio *folio,', near: 3014, from: 'pgoff_start = folio_pgoff(folio);', to: 'if (!rwc->rmap_one(folio, vma, address, rwc->arg))',
  title: 'rmap_walk_anon()（節錄）', focus: { off: 'pgoff_start = folio_pgoff(folio);', it: { has: 'anon_rmap_tree_foreach(avc, anon_vma, pgoff_start, pgoff_end) {', refs: ['i-anon'] }, ad: { has: 'const unsigned long address = vma_anon_address(vma, pgoff_start,', refs: ['i-addr'] }, one: { has: 'if (!rwc->rmap_one(folio, vma, address, rwc->arg))', refs: ['i-cb'] } } })
.code({ file: R, fn: 'static void __rmap_walk_file(struct folio *folio, struct address_space *mapping,', near: 3080, from: 'mapping_rmap_tree_foreach(vma, mapping, pgoff_start, pgoff_end) {', to: 'if (!rwc->rmap_one(folio, vma, address, rwc->arg))', title: '__rmap_walk_file()（節錄）', focus: {
    it: { has: 'mapping_rmap_tree_foreach(vma, mapping, pgoff_start, pgoff_end) {', refs: ['i-file'] }, ad: { has: 'unsigned long address = vma_filebacked_address(vma, pgoff_start,', refs: ['i-addr'] } } })
.p(`位址不存，用算的：${r('calc-ar', '<code>address = vm_start + (folio 的位移 − VMA 起始位移) × PAGE_SIZE</code>')}。所以 <code>mremap</code> 搬走 VMA 時不用改任何 folio。<code>rmap_one</code> 是一個 ${r('i-cb', 'callback')}：回收、遷移、KSM、頁是否被存取過，共用同一套走訪。`)
.p('看下圖的第 102 頁，在起點不同的 VMA 裡各落在哪個位址：')
.fig({ type: 'tree', id: 'calc', title: '位址是用「差幾頁」算出來的',
  alt: '要找第 102 頁。甲和乙兩個 VMA 都從第 100 頁開始，各自的起點加兩頁就是位址；丙從第 104 頁開始，不會被走到',
  width: 390, height: 332, legend: '每一格是一頁，大小 0x1000，格子裡是頁號。數字是舉例。三個 VMA 屬於不同行程，掛在同一個 anon_vma 上。',
  items: { f: B(127, 24, 170, 36, '要找的頁：第 102 頁', { tone: 'accent' }),
    la: T(14, 66, '甲：起點 0x64000', { anchor: 'start' }), ...cells('a', 94, 100), ar: T(14, 126, '0x64000 + 2 頁 = 0x66000', { anchor: 'start' }),
    lb: T(14, 164, '乙：搬過家，起點 0x20000', { anchor: 'start' }), ...cells('b', 192, 100), br: T(14, 224, '0x20000 + 2 頁 = 0x22000', { anchor: 'start' }),
    lc: T(14, 262, '丙：起點 0x68000', { anchor: 'start' }), ...cells('c', 290, 104), cr: T(14, 318, '沒有第 102 頁，不會走到', { anchor: 'start' }) },
  edges: {}, hot: ['ar', 'br'] })
.p('乙搬家後只有起點變了，第一格仍是第 100 頁，所以頁記的號碼不用改。匿名頁和檔案頁的算法相同，用的名稱不同：')
.fig({ type: 'table', id: 'it', cols: ['', '匿名', '檔案'], rows: [
    { id: 'i-anon', cells: ['樹在哪', 'anon_vma->rb_root', '—'] }, { id: 'i-file', cells: ['樹在哪', '—', 'mapping->i_mmap'] },
    { id: 'i-addr', cells: ['位址', 'vma_anon_address', 'vma_filebacked_address'] }, { id: 'i-cb', cells: ['每個 VMA 做什麼', 'rwc->rmap_one', 'rwc->rmap_one'] } ] })
.aside('<p>匿名頁的位移用「原本的虛擬頁號」（<code>linear_anon_page_index()</code>），檔案頁用檔案內的頁號。<code>MAP_PRIVATE</code> 檔案映射 COW 出來的頁是匿名頁，走匿名那條。</p>', { kind: 'deep' })
.conclude('<b>手法：存位移，位址用算的；走訪做成一個通用的 walker 加 callback。</b>', { proof: '5 個映射算出的虛擬位址相同（<code>same_address=1</code>，下一節）。', cite: [R, 'void rmap_walk(struct folio *folio, struct rmap_walk_control *rwc)'] })

.section('實際拆掉每一個映射', {
  goal: '每個 PTE 都換成 swap entry 或清掉，計數跟著對上。',
  problem: '找到 VMA 只是「可能有映射」。子行程可能已經 COW 走了這一頁。還要處理：硬體 dirty 位元、TLB 裡的舊翻譯、頁被 DMA pin 住。' })
.p('<code>try_to_unmap_one()</code> 用 <code>page_vma_mapped_walk()</code> 走到這個 VMA 的 PTE，拿 <code>ptl</code>，確認它真的指向這個 folio，然後：')
.code({ file: R, fn: 'static bool try_to_unmap_one(struct folio *folio, struct vm_area_struct *vma,', near: 2210, from: 'pteval = get_and_clear_ptes(mm, address, pvmw.pte, nr_pages);', to: 'folio_mark_dirty(folio);',
  skip: C.comments(R, 'pteval = get_and_clear_ptes(mm, address, pvmw.pte, nr_pages);', 'folio_mark_dirty(folio);', 2324), title: 'try_to_unmap_one()（節錄：先拆 PTE）', focus: {
    g: { has: 'pteval = get_and_clear_ptes(mm, address, pvmw.pte, nr_pages);', refs: ['u-1'] }, fl: { has: 'if (should_defer_flush(mm, flags))', refs: ['u-2'] }, d: { has: 'if (pte_dirty(pteval))', refs: ['u-3'] } } })
.code({ file: R, fn: 'static bool ttu_anon_swapbacked_folio(struct vm_area_struct *vma,', near: 2150, from: 'if (anon_exclusive && folio_try_share_anon_rmap_pte(folio, page)) {', to: 'swp_pte_prepare(entry, pteval, anon_exclusive));',
  title: 'ttu_anon_swapbacked_folio()（節錄：換成 swap entry）', focus: { pin: { has: 'if (anon_exclusive && folio_try_share_anon_rmap_pte(folio, page)) {', refs: ['u-4'] }, cnt: 'inc_mm_counter(mm, MM_SWAPENTS);', set: { has: 'set_pte_at(mm, address, ptep,', refs: ['u-5'] } } })
.p(`注意 ${r('u-1', '取出舊值和清 PTE 是一個原子動作')}。硬體在清掉之前設的 dirty 位元，一定在 ${r('u-3', '取回的值裡')}，不會漏掉寫回。${r('u-4', '被 pin 住的頁放棄')}，整個拆除回復原狀。最後 ${r('u-5', 'PTE 寫成 swap entry')}，下次存取走第 3 回的 <code>do_swap_page()</code>。`)
.fig({ type: 'table', id: 'u', cols: ['步驟', '動作'], rows: [
    { id: 'u-1', cells: ['①', '原子地取出並清掉 PTE'] }, { id: 'u-2', cells: ['②', 'TLB 失效，或記下來批次做（第 6 回）'] }, { id: 'u-3', cells: ['③', 'dirty 轉記到 folio'] }, { id: 'u-4', cells: ['④', '有 DMA pin 就中止'] }, { id: 'u-5', cells: ['⑤', '寫 swap entry、減 mapcount'] } ] })
.conclude('<b>手法：拆除做成可中止的：任何一步不成立就把 PTE 放回去。</b>', { proof: '回收後 <code>pagemap</code> 顯示 <code>present=0 swapped=1</code>，舊頁框的 <code>mapcount=0</code>。', cite: [R, 'but do not flush so potentially', 2326] })

.section('看一次完整的反查', {
  goal: '親眼看到同一個 folio 被 5 個位址空間映射，逐一拆掉。',
  problem: '前面都是原始碼推論。需要觀察：走了幾個 <code>mm</code>、順序、<code>anon_vma</code> 的關係。' })
.p('程式寫 4 頁匿名記憶體，fork 4 個子行程（它們只睡著），再對自己的 memory cgroup 寫 <code>memory.reclaim</code> 逼回收。同時用 GDB 停在 <code>try_to_unmap_one()</code>，只看第一個 mapcount 是 5 的 folio：')
.p('<pre>ch12 rmap pid=73 asid=32 same_address=1 folio_mapcount=5 vma-&gt;anon_vma=0xffff000004b5fea0 folio anon_vma=0xffff000004b5fea0\nch12 rmap pid=77 asid=42 same_address=1 folio_mapcount=4 vma-&gt;anon_vma=0xffff000004b600c0 folio anon_vma=0xffff000004b5fea0\nch12 rmap pid=78 asid=44 same_address=1 folio_mapcount=3 vma-&gt;anon_vma=0xffff000004b5fb40 folio anon_vma=0xffff000004b5fea0\nch12 rmap pid=79 asid=46 same_address=1 folio_mapcount=2 vma-&gt;anon_vma=0xffff000004b5f780 folio anon_vma=0xffff000004b5fea0\nch12 rmap pid=80 asid=48 same_address=1 folio_mapcount=1 vma-&gt;anon_vma=0xffff000004b5f540 folio anon_vma=0xffff000004b5fea0</pre>')
.p('五行是同一個 folio。第一行是父行程，它的 <code>anon_vma</code> 就是 folio 記的那一個。子行程各有自己的 <code>anon_vma</code>，仍然被走到，因為它們也掛在父行程的樹上。<code>mapcount</code> 一路遞減到最後一個。')
.p('指標和 PID 每次開機不同。要重跑：<code>tools/vm.sh apps/ch12-lab/gdb.sh</code>。')
.conclude('5 個映射、5 次 <code>try_to_unmap_one</code>，一張頁都沒有靠掃描 page table 找。', { proof: '見上面 5 行輸出（<code>apps/ch12-lab/output-rmap-b1.txt</code>）。' })

.section('走反查時樹不能被抽走', {
  goal: '走訪期間 <code>anon_vma</code> 和 VMA 不會消失。',
  problem: '回收端只拿著 folio，不屬於任何行程。它走的時候，那些行程可能正在 <code>exit</code> 或 <code>munmap</code>。' })
.p('檔案頁的穩定靠 folio lock（擋 truncate）加 <code>i_mmap_rwsem</code>。匿名頁麻煩一點：<code>folio-&gt;mapping</code> 讀到時 <code>anon_vma</code> 可能正要釋放。做法是 RCU 下讀指標，先拿引用，再睡著拿鎖：')
.code({ file: R, fn: 'struct anon_vma *folio_lock_anon_vma_read(const struct folio *folio,', near: 635, from: 'rcu_read_lock();', to: 'anon_vma_lock_read(anon_vma);',
  skip: C.comments(R, 'rcu_read_lock();', 'anon_vma_lock_read(anon_vma);', 646), title: 'folio_lock_anon_vma_read()（節錄）', focus: {
    g: { has: 'if (!atomic_inc_not_zero(&anon_vma->refcount)) {', refs: ['lk-1'] }, t: 'if (down_read_trylock(&root_anon_vma->rwsem)) {', l: { has: 'anon_vma_lock_read(anon_vma);', refs: ['lk-3'] } } })
.p('<code>trylock</code> 成功就不必拿引用：握著讀鎖、而且 folio 仍有映射，<code>anon_vma</code> 就不會消失。要睡才走下面那段。')
.fig({ type: 'table', id: 'lk', cols: ['步驟', '保證什麼'], rows: [
    { id: 'lk-1', cells: ['refcount 不是 0 才加', '物件還活著'] }, { id: 'lk-2', cells: ['folio 仍有映射', '這個 anon_vma 仍是它的'] }, { id: 'lk-3', cells: ['拿 root 的讀鎖', '樹不會變'] } ] })
.p('鎖的順序寫在 <code>mm/rmap.c</code> 開頭。跟本回有關的一段：<code>mmap_lock → folio lock → i_mmap_rwsem → anon_vma-&gt;rwsem → pte lock</code>。回收端從 folio 出發，所以走反方向到 <code>mmap_lock</code> 是不允許的。改這裡的程式前先讀那段註解，lockdep（B2）會抓大部分違規。')
.conclude('<b>手法：先拿引用保住物件，再驗證關係仍成立，最後才睡著拿鎖。</b>', { proof: '這是原始碼的保證，沒有執行期量測。未確認：在 B2 上一邊回收一邊大量 exit，看 lockdep 和 KASAN 是否安靜。', cite: [R, '*             mapping->i_mmap_rwsem'] })

.verify('<p><code>tools/vm.sh apps/ch12-lab/run.sh rmap</code> 看到回收後頁被換出、<code>mapcount</code> 從 5 變 0。<code>gdb.sh</code> 看到每一個映射。</p><pre>ch12 rmap after 4 forks: present=1 mapcount=5\nch12 rmap after reclaim: present=0 swapped=1\nch12 rmap old pfn mapcount=0</pre>')
.next('拆了 PTE，CPU 的 TLB 裡可能還有舊翻譯。上面程式碼裡的 <code>should_defer_flush()</code> 是什麼？最後一回看 TLB。')
.emit();
