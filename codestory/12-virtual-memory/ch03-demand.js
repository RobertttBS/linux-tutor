'use strict';
const C = require('./common.js');
const P = C.P; const r = C.r;
const M = 'mm/memory.c';
const DOC = 'Documentation/mm/process_addrs.rst';
// 圖用的小工具：文字、靠左標題、方塊、時間條、一排 PTE
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (y, label, o = {}) => T(12, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, label, ...o });
const bar = (x, y, w, label, tone) => ({ shape: 'bar', x, y, w, h: 28, label, tone });
const ptes = (k, y, over = {}) => Object.fromEntries([1, 2, 3, 4].map(i => [k + i, B(52 + (i - 1) * 95, y, 84, 48, `PTE ${i}`, { sub: '唯讀', ...(over[i] || {}) })]));

P.chapter({ series: C.series, n: 3 })
.recall('上回說到，缺頁路徑找到 VMA、鎖住它、確認權限，然後呼叫 <code>handle_mm_fault()</code>。現在問題剩下一個：這個位址缺的到底是什麼？')

.section('把路走到最後一層 page table', {
  goal: '手上有出事位址對應的 PMD 項，中間缺的表都補好。',
  problem: 'page table 是多層的樹。剛 <code>mmap</code> 的區域連中間層的表都沒有。課本畫的是一次查到 PTE，實際上得一層層走，缺了就配置。而任何一層也可能本身就是一個大頁。' })
.p('<code>__handle_mm_fault()</code> 先把這次 fault 的所有資訊包成一個 <code>struct vm_fault</code>，後面每個函式都只傳它：')
.code({ file: M, fn: 'static vm_fault_t __handle_mm_fault(struct vm_area_struct *vma,', from: 'struct vm_fault vmf = {', to: 'vmf.pmd = pmd_alloc(mm, vmf.pud, address);',
  skip: [['retry_pud:', 'barrier();', 6763, 6770], ['if (pud_trans_huge(orig_pud)) {', '}', 6775, 6792]], title: '__handle_mm_fault()（節錄）', focus: {
    v: { has: 'struct vm_fault vmf = {', refs: ['v-f'] }, off: { has: '.pgoff = linear_page_index(vma, address),', refs: ['v-f'] }, pgd: { has: 'pgd = pgd_offset(mm, address);', refs: ['l-pgd'] }, pud: { has: 'vmf.pud = pud_alloc(mm, p4d, address);', refs: ['l-pud'] }, pmd: { has: 'vmf.pmd = pmd_alloc(mm, vmf.pud, address);', refs: ['l-pmd'] } } })
.p(`${r('v-f', '<code>pgoff</code>')} 是「這個位址對應到來源的第幾頁」，檔案映射靠它知道要哪一頁。<code>*_alloc()</code> 系列的意思是「取得下一層，沒有就配置一張表」。`)
.fig({ type: 'flow', id: 'walk', nodes: [
    { id: 'l-pgd', label: 'PGD', col: 1, row: 1, kind: 'mem' }, { id: 'l-pud', label: 'PUD', sub: '可能是 1 GiB 大頁', col: 2, row: 1, kind: 'mem' },
    { id: 'l-pmd', label: 'PMD', sub: '可能是 2 MiB 大頁', col: 3, row: 1, kind: 'mem' }, { id: 'l-pte', label: 'PTE', sub: '4 KiB', col: 3, row: 2, kind: 'mem' },
    { id: 'v-f', label: 'struct vm_fault', sub: 'vma、address、flags、pgoff、pmd、pte、orig_pte', col: 1, row: 2, span: 2, kind: 'note' } ],
  edges: [ { from: 'l-pgd', to: 'l-pud', kind: 'pass' }, { from: 'l-pud', to: 'l-pmd', kind: 'pass' }, { from: 'l-pmd', to: 'l-pte', kind: 'pass' } ],
  caption: 'arm64 4 KiB 頁。B1 設定 5 層，CPU 支援的虛擬位址位元較少時，上面的層會摺掉。' })
.aside('<p>PMD 是空的、而且 VMA 允許時，<code>create_huge_pmd()</code> 會直接嘗試用一個 2 MiB 的大頁，成功就結束。失敗回 <code>VM_FAULT_FALLBACK</code>，繼續走 4 KiB。第四節量它。</p>', { kind: 'deep' })
.conclude('<b>手法：把一長串參數包成一個「這次操作」的結構</b>，沿路填寫。', { proof: '<code>sizeof(struct vm_fault)</code> = 112 位元組，放在 stack 上（<code>ch12-tlbi-b1</code>）。', cite: ['include/linux/mm.h', 'struct vm_fault {'] })

.section('看 PTE 的狀態決定走哪一支', {
  goal: '四類情況各走各的函式：沒有 PTE、PTE 不在記憶體、PTE 不能寫、只差一個位元。',
  problem: '同樣是「缺頁」，原因差很多：從沒映射過、被換出去了、唯讀但想寫、或只是硬體要 kernel 幫忙設存取位元。處理成本差幾個數量級。' })
.code({ file: M, fn: 'static vm_fault_t handle_pte_fault(struct vm_fault *vmf)', from: 'if (!vmf->pte)', to: 'entry = pte_mkyoung(entry);',
  skip: [['if (pte_protnone(vmf->orig_pte) && vma_is_accessible(vmf->vma)) {', 'return do_numa_page(vmf);', 6697, 6712], ['}', '}', 6710, 6712]], title: 'handle_pte_fault()（節錄：分派）', focus: {
    miss: { has: 'return do_pte_missing(vmf);', refs: ['d-miss'] }, swap: { has: 'return do_swap_page(vmf);', refs: ['d-swap'] }, lock: { has: 'spin_lock(vmf->ptl);', refs: ['d-lock'] }, same: { has: 'if (unlikely(!pte_same(ptep_get(vmf->pte), entry))) {', refs: ['d-lock'] }, wp: { has: 'return do_wp_page(vmf);', refs: ['d-wp'] } } })
.p('沒有 PTE 時再看一件事：VMA 有沒有 <code>vm_ops</code>。')
.code({ file: M, fn: 'static vm_fault_t do_pte_missing(struct vm_fault *vmf)', focus: { a: { has: 'return do_anonymous_page(vmf);', refs: ['d-anon'] }, f: { has: 'return do_fault(vmf);', refs: ['d-file'] } } })
.p('注意順序：走到分派之前，PTE 是<b>沒上鎖</b>讀進 <code>orig_pte</code> 的。同一個行程的兩個 thread 可能同時為同一頁缺頁。所以每一支在動手前都要拿 page table lock（<code>ptl</code>），再比一次 PTE 有沒有變。變了就放棄，當作別人做完了。')
.p('看下圖兩個 thread 各自什麼時候看 PTE。第一次看都是空的，第二次看才分出先後：')
.fig({ type: 'timeline', id: 'race', title: '拿到鎖再看一次，才知道別人已經補好了', alt: '兩個 thread 同時看到空的 PTE，各自備好一頁；先拿到鎖的裝上，後拿到的發現 PTE 變了，丟掉自己那頁',
  width: 390, height: 246, legend: '不按比例。兩個 thread 同時寫同一個匿名頁，假設各備一張 4 KiB 的頁。鎖是 page table lock。',
  items: { l1: L(16, '那一格 PTE'), p0: bar(12, 42, 212, '空', 'mute'), p1: bar(224, 42, 154, '指向頁 1', 'ok'),
    l2: L(84, 'thread 1'), a1: bar(12, 110, 62, '看到空', 'plain'), a2: bar(76, 110, 88, '備好頁 1', 'plain'), a3: bar(166, 110, 82, '拿鎖，裝上', 'ok'),
    l3: L(152, 'thread 2'), b1: bar(24, 178, 62, '看到空', 'plain'), b2: bar(88, 178, 92, '備好頁 2', 'plain'), b3: bar(182, 178, 66, '等鎖', 'mute'), b4: bar(250, 178, 128, '再看：變了', 'warn'),
    n: T(378, 220, '丟掉頁 2，回去重跑指令', { anchor: 'end', tone: 'warn' }) },
  edges: {}, hot: ['p1', 'b4'] })
.p('先備頁再拿鎖，是因為配置可能要睡，而拿著這把鎖不能睡。代價是偶爾白備一頁。')
.p('PTE 的樣子決定走哪個函式：')
.fig({ type: 'table', id: 'disp', cols: ['PTE 的樣子', '走哪裡', '典型原因'], rows: [
    { id: 'd-miss', cells: ['空', 'do_pte_missing', '第一次碰'] },
    { id: 'd-anon', cells: ['空，匿名 VMA', 'do_anonymous_page', 'heap、stack、匿名 mmap'] },
    { id: 'd-file', cells: ['空，有 vm_ops', 'do_fault', '檔案、執行檔、driver'] },
    { id: 'd-swap', cells: ['非 present', 'do_swap_page', '換出、遷移中'] },
    { id: 'd-wp', cells: ['present 但唯讀，要寫', 'do_wp_page', 'fork 後、零頁、檔案寫通知'] },
    { id: 'd-lock', cells: ['present 且權限夠', '設 young/dirty 位元', '硬體不自己設；或別的 CPU 剛補好'] } ] })
.aside('<p>本章的 QEMU 是 cortex-a57（ARMv8.0），硬體不會自己設 dirty 位元（沒有 DBM）。第一次寫一個可寫但 clean 的頁會再 fault 一次，落在最下面那一列。</p>', { kind: 'deep' })
.conclude('<b>手法：先不上鎖地讀狀態來分派，動手前上鎖再比對一次（樂觀並行）。</b>', { proof: '下面各節的 function tracer 輸出分別走到不同的分支。', cite: [M, '* Leave __pte_alloc() until later: because vm_ops->fault may'] })

.section('讀零頁，寫才配置', {
  goal: '匿名記憶體的讀取不配置行程自己的頁（映到全系統共用的零頁）；第一次寫入拿到一張清過零的頁。',
  problem: '匿名記憶體的語意是「讀到全零」。很多程式配置大陣列、只讀或只寫一部分。每個 fault 都配置加清零很浪費。' })
.code({ file: M, fn: 'static vm_fault_t do_anonymous_page(struct vm_fault *vmf)', near: 5550, from: '/* Use the zero-page for reads */', to: 'set_pte_at(vma->vm_mm, addr, vmf->pte, entry);',
  skip: [['ret = check_stable_address_space(vma->vm_mm);', 'entry = pte_mkuffd(entry);', 5573, 5590]], title: 'do_anonymous_page()（節錄：讀）', focus: {
    r: { has: 'if (!(vmf->flags & FAULT_FLAG_WRITE) &&', refs: ['zero-z1'] }, z: { has: 'entry = pte_mkspecial(pfn_pte(zero_pfn(vmf->address),', refs: ['zero-z1'] }, lk: 'vmf->pte = pte_offset_map_lock(vma->vm_mm, vmf->pmd,', chk: 'if (vmf_pte_changed(vmf)) {' } })
.code({ file: M, fn: 'static vm_fault_t do_anonymous_page(struct vm_fault *vmf)', near: 5550, from: 'ret = vmf_anon_prepare(vmf);', to: 'vmf_orig_pte_uffd_wp(vmf));',
  skip: C.comments(M, 'ret = vmf_anon_prepare(vmf);', 'vmf_orig_pte_uffd_wp(vmf));', 5601).concat([['ret = check_stable_address_space(vma->vm_mm);', 'return handle_userfault(vmf, VM_UFFD_MISSING);', 5631, 5640]]), title: 'do_anonymous_page()（節錄：寫）', focus: {
    pre: 'ret = vmf_anon_prepare(vmf);', al: { has: 'folio = alloc_anon_folio(vmf);', refs: ['zero-own'] }, up: { has: '__folio_mark_uptodate(folio);', refs: ['zero-own'] }, re: 'if (nr_pages == 1 && vmf_pte_changed(vmf)) {', map: { has: 'map_anon_folio_pte_pf(folio, vmf->pte, vma, addr,', refs: ['zero-w1'] } } })
.p(`順序很重要。${r('zero-own', '先配置、清零')}，<b>之後</b>才拿 <code>ptl</code>，因為配置可能睡很久，spinlock 裡不能睡。拿到鎖再比一次。<code>__folio_mark_uptodate()</code> 裡的記憶體屏障保證：別顆 CPU 透過新 PTE 看到這一頁時，內容已經是零。`)
.p('看下圖的箭頭：寫入前後，哪幾個 PTE 換了對象。')
.fig({ type: 'tree', id: 'zero', title: '讀都指到同一張零頁，寫了才有自己的頁', alt: '上半：讀過四頁，四個 PTE 都唯讀，指向同一張零頁。下半：寫了第 1 頁之後，它的 PTE 改指新的頁而且可寫，其他三個不變',
  width: 390, height: 392, legend: 'PTE 1 對應第 1 頁，依此類推，只畫 4 頁。假設沒有用 huge page。',
  items: { h1: L(16, '四頁都讀過，還沒寫', { size: 15 }), ...ptes('r', 58), z1: B(195, 148, 370, 44, '零頁', { sub: '全系統共用一張', tone: 'accent' }),
    h2: L(214, '再寫第 1 頁', { size: 15 }), ...ptes('w', 256, { 1: { sub: '可寫', tone: 'ok' } }),
    own: B(58, 352, 96, 48, '新的頁', { sub: '先清零再裝上', tone: 'ok' }), z2: B(249, 352, 258, 48, '零頁', { sub: '內容沒有變', tone: 'accent' }) },
  edges: { a1: { from: 'r1', to: 'z1' }, a2: { from: 'r2', to: 'z1' }, a3: { from: 'r3', to: 'z1' }, a4: { from: 'r4', to: 'z1' }, b1: { from: 'w1', to: 'own' }, b2: { from: 'w2', to: 'z2' }, b3: { from: 'w3', to: 'z2' }, b4: { from: 'w4', to: 'z2' } }, hot: ['b1', 'own'] })
.p('只有寫到的那一頁換成自己的頁。圖下半的寫入走 <code>do_wp_page()</code>，因為 PTE 已經存在。沒讀過就直接寫，才走上面「節錄：寫」那段。')
.p('實測 4 MiB 匿名區（關掉 huge page），先逐頁讀，再逐頁寫：')
.p('<pre>ch12 fault anon read 1024 pages       faults=1024 rss=0 kB anon=0 kB\nch12 fault page0 zero=1 page1 zero=1 same_pfn=1\nch12 fault anon write 1024 pages      faults=1024 rss=4096 kB anon=4096 kB</pre>')
.p('讀了 1024 頁，RSS 是 0，頭兩頁是同一個實體頁框，而且 <code>kpageflags</code> 標著零頁。寫入時 PTE 已存在而且唯讀，所以走的是 <code>do_wp_page</code>，不是上面這段的寫入路徑：')
.p('<pre>ch12 path anon write (new VMA)  : lock_vma_under_rcu __anon_vma_prepare vma_alloc_folio_noprof folio_add_new_anon_rmap\nch12 path anon write            : lock_vma_under_rcu vma_alloc_folio_noprof folio_add_new_anon_rmap\nch12 path anon read             : lock_vma_under_rcu\nch12 path write after read      : lock_vma_under_rcu do_wp_page vma_alloc_folio_noprof ptep_clear_flush folio_add_new_anon_rmap</pre>')
.p('第一行比第二行多 <code>__anon_vma_prepare</code>：VMA 第一次裝匿名頁時，要先配置反查用的物件。這一步需要 <code>mmap_lock</code>。程式只用 trylock 拿它，拿不到才回 <code>VM_FAULT_RETRY</code>。')
.aside('<p><code>vmf_anon_prepare()</code> 的理由寫在註解裡：配 anon_vma 要看相鄰的 VMA 能不能共用，只握一個 VMA 的鎖看鄰居不安全。</p>', { kind: 'deep' })
.conclude('<b>手法：讀和寫分開兌現。</b>讀給共用的零頁，寫才付配置的錢。', { proof: '關掉大頁，讀 1024 頁：fault 1024 次、RSS 0 kB。寫完：RSS 4096 kB。', cite: [M, 'preceding stores to the page contents become visible before'] })

.section('一次 fault 補一大塊', {
  goal: '連續使用的匿名記憶體，不用每 4 KiB 付一次例外的成本。',
  problem: '上一節關掉了大頁，每一頁一次 fault。每次都要進出例外、查 VMA、拿鎖。1 GiB 要 26 萬次。TLB 也得放 26 萬筆小翻譯。' })
.p('Linux 有兩層做法。第一層：PMD 整個是空的就直接給 2 MiB（THP）。第二層：給不了 2 MiB 時，<code>alloc_anon_folio()</code> 挑較小的大 folio：')
.code({ file: M, fn: 'static struct folio *alloc_anon_folio(struct vm_fault *vmf)', from: 'orders = thp_vma_allowable_orders(vma, vma->vm_flags, TVA_PAGEFAULT,', to: 'folio = vma_alloc_folio(gfp, order, vma, addr);',
  skip: C.comments(M, 'orders = thp_vma_allowable_orders(vma, vma->vm_flags, TVA_PAGEFAULT,', 'folio = vma_alloc_folio(gfp, order, vma, addr);', 5446).concat([['if (!orders)', 'return ERR_PTR(-EAGAIN);', 5450, 5455]]), title: 'alloc_anon_folio()（節錄）', focus: {
    al: { has: 'orders = thp_vma_allowable_orders(vma, vma->vm_flags, TVA_PAGEFAULT,', refs: ['o-en'] }, su: { has: 'orders = thp_vma_suitable_orders(vma, vmf->address, orders);', refs: ['o-fit'] }, none: { has: 'if (pte_range_none(pte + pte_index(addr), 1 << order))', refs: ['o-free'] }, try: { has: 'folio = vma_alloc_folio(gfp, order, vma, addr);', refs: ['o-alloc'] } } })
.p('<b>folio</b> 是「一段大小為 2 的次方、連續、當成一個單位管理的頁」。<b>order</b> 是那個次方。候選 order 依序過三關：設定有開、放得進 VMA 且對齊、對應的 PTE 全空。配置失敗就退小一號，最後退到 4 KiB。')
.fig({ type: 'flow', id: 'ord', nodes: [
    { id: 'o-en', label: '有啟用的 order', col: 1, row: 1, kind: 'note' }, { id: 'o-fit', label: '放得進 VMA', col: 2, row: 1, kind: 'note' },
    { id: 'o-free', label: '那段 PTE 全空', col: 3, row: 1, kind: 'note' }, { id: 'o-alloc', label: '配置；失敗退小', col: 3, row: 2, kind: 'code' } ],
  edges: [ { from: 'o-en', to: 'o-fit', kind: 'pass' }, { from: 'o-fit', to: 'o-free', kind: 'pass' }, { from: 'o-free', to: 'o-alloc', kind: 'pass' } ] })
.p('<pre>ch12 fault anon write, MADV_HUGEPAGE  faults=2    rss=4096 kB anon=4096 kB</pre>')
.p('同樣寫 4 MiB，fault 從 1024 次變 2 次。代價是只寫 1 個 byte 也會拿到一整個大頁。')
.aside('<p>B1 的 THP 是 <code>always</code>，小一號的 mTHP 大小預設沒啟用（可在 <code>/sys/kernel/mm/transparent_hugepage/hugepages-*kB/enabled</code> 打開）。寫 kernel 程式時不要假設「一個使用者位址對到一個 4 KiB 的頁」，要用 folio API。</p><p>未確認：啟用 64 KiB mTHP 後本程式的 fault 次數。確認法：<code>echo always &gt; .../hugepages-64kB/enabled</code> 後重跑 <code>fault</code> 測試。</p>', { kind: 'deep' })
.conclude('<b>手法：批次化。</b>把固定成本（進出例外、拿鎖）攤到多個頁上，用記憶體浪費換。', { proof: '4 MiB 寫入：4 KiB 頁 1024 次 fault，<code>MADV_HUGEPAGE</code> 2 次。' })

.section('檔案的頁分三種情況給', {
  goal: '檔案映射在讀、私有寫、共享寫三種情況各得到正確的語意。',
  problem: '檔案內容在 page cache 裡，一頁可能被很多行程映射。私有映射的寫入不能改到檔案。共享映射的寫入要讓檔案系統知道這頁髒了。' })
.code({ file: M, fn: 'static vm_fault_t do_fault(struct vm_fault *vmf)', near: 6243, from: '} else if (!(vmf->flags & FAULT_FLAG_WRITE))', to: 'ret = do_shared_fault(vmf);', title: 'do_fault()（節錄）', focus: {
    r: { has: 'ret = do_read_fault(vmf);', refs: ['x-r'] }, c: { has: 'ret = do_cow_fault(vmf);', refs: ['x-c'] }, s: { has: 'ret = do_shared_fault(vmf);', refs: ['x-s'] } } })
.p('讀取那支有一個批次化：<b>fault-around</b>。既然檔案的鄰近頁多半已經在 page cache 裡，順手一起映射：')
.code({ file: M, fn: 'static vm_fault_t do_read_fault(struct vm_fault *vmf)', focus: { fa: { has: 'ret = do_fault_around(vmf);', refs: ['x-r'] }, one: 'ret = __do_fault(vmf);', fin: 'ret |= finish_fault(vmf);' } })
.p('預設範圍是 64 KiB，也就是 16 頁：')
.code({ file: M, fn: 'static unsigned long fault_around_pages __read_mostly =', end: '65536 >> PAGE_SHIFT;', focus: { v: '65536 >> PAGE_SHIFT;' } })
.fig({ type: 'table', id: 'x', cols: ['情況', '函式', '映射到什麼', '實測 fault（1024 頁）'], rows: [
    { id: 'x-r', cells: ['讀', 'do_read_fault', 'page cache 的頁，唯讀', '64'] },
    { id: 'x-c', cells: ['私有寫', 'do_cow_fault', '新的匿名頁，內容是複本', '1024'] },
    { id: 'x-s', cells: ['共享寫', 'do_shared_fault', 'page cache 的頁，可寫', '1024'] } ] })
.p('<pre>ch12 fault file shared read           faults=64   rss=4096 kB anon=0 kB\nch12 fault file private write         faults=1024 rss=4096 kB anon=4096 kB\nch12 fault file shared write          faults=1024 rss=4096 kB anon=0 kB\nch12 path file shared read      : lock_vma_under_rcu filemap_map_pages set_pte_range ...（set_pte_range 共 16 次）\nch12 path file private write    : lock_vma_under_rcu __anon_vma_prepare vma_alloc_folio_noprof __do_fault finish_fault set_pte_range folio_add_new_anon_rmap</pre>')
.p('<code>anon</code> 欄分得很清楚：只有私有寫把頁算成匿名記憶體。改動只存在於這個行程，回收時要寫到 swap，不能寫回檔案。')
.aside('<p>共享寫那支在裝可寫 PTE 之前會呼叫 <code>-&gt;page_mkwrite</code>。需要在寫入前配置磁碟區塊的檔案系統掛在這裡。page cache 本身在 Ch13。</p>', { kind: 'deep' })
.conclude('私有和共享的差別不在 <code>mmap</code> 當下，<b>在第一次寫入的那次 fault</b>。', { proof: '讀 1024 頁只 fault 64 次（= 1024 / 16）；兩種寫各 1024 次。' })

.section('把換出去的頁接回來', {
  goal: '被換出的頁在下一次存取時回到原位，內容不變。',
  problem: 'PTE 不在記憶體但也不是空的。需要記得內容在哪裡。而且同一張換出的頁可能被多個行程引用，不能各讀一份。' })
.p('換出時，kernel 把 PTE 改寫成一個 <b>swap entry</b>：硬體看是無效的，軟體看得出它在哪個 swap 裝置的第幾格。<code>do_swap_page()</code> 做的事依序是：')
.code({ file: M, fn: 'vm_fault_t do_swap_page(struct vm_fault *vmf)', from: 'if (!pte_unmap_same(vmf))', to: 'if (softleaf_is_migration(entry)) {', title: 'do_swap_page()（節錄：先分辨是哪一種非 present）', focus: {
    s: { has: 'if (!pte_unmap_same(vmf))', refs: ['sw-1'] }, d: { has: 'entry = softleaf_from_pte(vmf->orig_pte);', refs: ['sw-1'] }, m: 'if (unlikely(!softleaf_is_swap(entry))) {' } })
.p('非 present 的 PTE 不一定是 swap。頁正在搬移（migration）時也用同一招，fault 的人就在那裡等。真的是 swap 時，先找 <b>swap cache</b>（已讀回或還沒寫完的頁），找不到才發 I/O，順便預讀附近的頁。最後：')
.code({ file: M, fn: 'vm_fault_t do_swap_page(struct vm_fault *vmf)', from: 'add_mm_counter(vma->vm_mm, MM_ANONPAGES, nr_pages);', to: 'pte = mk_pte(page, vma->vm_page_prot);', title: '裝回 PTE 之前', focus: { c: { has: 'add_mm_counter(vma->vm_mm, MM_SWAPENTS, -nr_pages);', refs: ['sw-3'] }, p: { has: 'pte = mk_pte(page, vma->vm_page_prot);', refs: ['sw-3'] } } })
.fig({ type: 'flow', id: 'swp', nodes: [
    { id: 'sw-1', label: 'PTE：swap entry', sub: '裝置、格號', col: 1, row: 1, kind: 'mem' }, { id: 'sw-2', label: 'swap cache 有嗎', col: 2, row: 1, kind: 'note' },
    { id: 'sw-io', label: '讀磁碟 + 預讀', sub: 'major fault', col: 2, row: 2, kind: 'hw' }, { id: 'sw-3', label: '裝回 PTE', col: 3, row: 1, kind: 'ok' } ],
  edges: [ { from: 'sw-1', to: 'sw-2', kind: 'pass' }, { from: 'sw-2', to: 'sw-3', kind: 'pass', label: '有' }, { from: 'sw-2', to: 'sw-io', kind: 'drop', label: '無' }, { from: 'sw-io', to: 'sw-3', kind: 'pass' } ] })
.p('完整過程見 Ch13 第 5 回。')
.p('實測：寫 64 頁，用 <code>MADV_PAGEOUT</code> 換到一顆 virtio 磁碟，再讀回；然後重做一次。')
.p('<pre>ch12 swap after pageout:  present=0 swapped=1 swap_type=0 rss=0 kB swap=256 kB\nch12 swap SwapCached:          204 kB\nch12 swap read back: ok=1 minflt=64 majflt=0 rss=256 kB swap=0 kB\nch12 swap SwapCached:           52 kB\nch12 swap round2 read back: ok=1 minflt=56 majflt=8</pre>')
.p('第一次讀回全是 minor：頁雖然從 page table 拆掉了，寫回期間仍在 swap cache，拿回來不用 I/O。第二輪有 8 次 major、56 次 minor。這符合一次 I/O 預讀 8 頁（<code>page_cluster</code> 是 3）、其餘在 swap cache 命中。', { cite: ['mm/swap_state.c', 'page_cluster = 3;'] })
.aside('<p>第一次讀回時 <code>SwapCached</code> 是 204 kB，不是整整 256 kB，但 major 仍是 0。未確認原因。確認法：在 <code>swap_cluster_readahead()</code> 和 <code>swapin_readahead()</code> 下斷點，看第一輪有沒有發 I/O。</p>', { kind: 'deep' })
.conclude('<b>手法：非 present 的 PTE 是 kernel 的免費儲存格</b>，可以放「這頁去哪了」。', { proof: '<code>MADV_PAGEOUT</code> 後 <code>pagemap</code> 顯示 <code>present=0 swapped=1</code>；第二輪讀回 <code>majflt=8</code>。' })

.verify('<p><code>tools/vm.sh apps/ch12-lab/run.sh fault path swap</code>。匿名（讀、寫）、檔案（讀、私有寫、共享寫）、swap 三大類都有實測輸出。改這些路徑時要守的不變量：<b>改 PTE 前拿 <code>ptl</code>、拿到後比對 <code>orig_pte</code>；持有 <code>ptl</code> 時不能睡。</b></p>')
.next('零頁、fork、檔案私有映射都留下同一種東西：present 但唯讀的 PTE。下回看有人寫它時，kernel 怎麼決定複製還是沿用。')
.emit();
