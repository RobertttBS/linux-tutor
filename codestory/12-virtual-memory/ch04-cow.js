'use strict';
const C = require('./common.js');
const P = C.P; const r = C.r;
const M = 'mm/memory.c';
const MMAP = 'mm/mmap.c';
const RH = 'include/linux/rmap.h';
const PG = 'arch/arm64/include/asm/pgtable.h';

P.chapter({ series: C.series, n: 4 })
.recall('上回說到，缺頁依 PTE 狀態分派。<code>present</code> 但唯讀的 PTE 遇到寫入，走 <code>do_wp_page()</code>。這回看這種 PTE 最常見的來源：<code>fork</code>。')

.section('複製帳本而不複製內容', {
  goal: '子行程得到一份一樣的位址空間，成本和實體頁的內容大小無關。',
  problem: '課本的 <code>fork</code> 複製整個位址空間。多數子行程馬上 <code>exec</code>，複製的東西全丟掉。需要只複製「描述」，內容共用。' })
.p('<code>dup_mmap()</code> 在父行程的 mmap 寫鎖下做事。先一次複製整棵 VMA 樹，再逐個 VMA 處理：')
.code({ file: MMAP, fn: '__latent_entropy int dup_mmap(struct mm_struct *mm, struct mm_struct *oldmm)', from: 'retval = __mt_dup(&oldmm->mm_mt, &mm->mm_mt, GFP_KERNEL);', to: 'retval = vma_start_write_killable(mpnt);', title: 'dup_mmap()（節錄：複製樹、鎖住父 VMA）', focus: {
    mt: { has: 'retval = __mt_dup(&oldmm->mm_mt, &mm->mm_mt, GFP_KERNEL);', refs: ['k-mt'] }, w: { has: 'retval = vma_start_write_killable(mpnt);', refs: ['k-lock'] } } })
.p(`第 2 回的 per-VMA lock 在這裡有意義：${r('k-lock', '父行程的每個 VMA 都上寫鎖')}，其他執行緒的缺頁不能在複製到一半時改 page table。`)
.code({ file: MMAP, fn: '__latent_entropy int dup_mmap(struct mm_struct *mm, struct mm_struct *oldmm)', from: '} else if (anon_vma_fork(tmp, mpnt))', to: 'retval = copy_page_range(tmp, mpnt);',
  skip: [...C.comments(MMAP, '} else if (anon_vma_fork(tmp, mpnt))', 'retval = copy_page_range(tmp, mpnt);', 1774), ['if (vma_is_hugetlb(tmp))', 'hugetlb_dup_vma_private(tmp);', 1784, 1785], ['mm->map_count++;', 'i_mmap_unlock_write(mapping);', 1792, 1810]],
  title: 'dup_mmap()（節錄：每個 VMA）', focus: { av: { has: '} else if (anon_vma_fork(tmp, mpnt))', refs: ['k-av'] }, ins: { has: 'vma_iter_bulk_store(&vmi, tmp);', refs: ['k-mt'] }, pt: { has: 'retval = copy_page_range(tmp, mpnt);', refs: ['k-pt'] } } })
.fig({ type: 'flow', id: 'fk', nodes: [
    { id: 'k-mt', label: '複製 maple tree', sub: '節點換成新的 VMA', col: 1, row: 1, kind: 'code' }, { id: 'k-lock', label: '鎖住父 VMA', col: 2, row: 1, kind: 'note' },
    { id: 'k-av', label: '接上反查結構', sub: 'anon_vma_fork', col: 2, row: 2, kind: 'code' }, { id: 'k-pt', label: '複製 page table', sub: 'copy_page_range', col: 3, row: 2, kind: 'code' } ],
  edges: [ { from: 'k-mt', to: 'k-lock', kind: 'pass' }, { from: 'k-lock', to: 'k-av', kind: 'pass' }, { from: 'k-av', to: 'k-pt', kind: 'pass' } ] })
.aside('<p><code>copy_page_range()</code> 開頭有 <code>vma_needs_copy()</code>：有些 VMA（例如沒寫過的檔案映射）根本不複製 page table，讓子行程以後自己缺頁補。</p>', { kind: 'deep' })
.conclude('<code>fork</code> 複製的是 VMA 和 page table，不是頁的內容。', { proof: '子行程 fork 後讀到的 PFN 和父行程相同：<code>A pfn=0x42a5a mapcount=2</code>（<code>apps/ch12-lab</code> 的 <code>cow</code>；PFN 每次開機不同）。', cite: [M, 'if (!vma_needs_copy(dst_vma, src_vma))'] })

.section('讓父子兩邊都寫不下去', {
  goal: '之後任一方寫這些私有的共用頁，硬體一定先通知核心。',
  problem: '兩個 page table 指向同一張頁。只把子行程設唯讀不夠，父行程寫了子行程就看得到。' })
.code({ file: M, fn: 'static __always_inline void __copy_present_ptes(struct vm_area_struct *dst_vma,', from: 'writable = pte_write(pte);', to: 'set_ptes(dst_vma->vm_mm, addr, dst_pte, pte, nr);',
  skip: [...C.comments(M, 'writable = pte_write(pte);', 'set_ptes(dst_vma->vm_mm, addr, dst_pte, pte, nr);', 1138), ['if (!userfaultfd_protected(dst_vma)) {', '}', 1146, 1152]],
  title: '__copy_present_ptes()（節錄）', focus: { w: { has: 'writable = pte_write(pte);', refs: ['p-w'] }, cow: { has: 'if (vma_is_cow_mapping(src_vma) && writable) {', refs: ['p-w'] }, par: { has: 'wrprotect_ptes(src_mm, addr, src_pte, nr);', refs: ['p-w', 'p-ro', 'p-d'] }, ch: { has: 'pte = pte_wrprotect(pte);', refs: ['p-w', 'p-ro', 'p-d'] }, old: 'pte = pte_mkold(pte);', set: 'set_ptes(dst_vma->vm_mm, addr, dst_pte, pte, nr);' } })
.p(`<code>wrprotect_ptes</code> 改父行程的 PTE，<code>pte_wrprotect</code> 改要裝給子行程的值。兩邊做的是同一件事。只有 <b>COW mapping</b>（私有、可能可寫）才做；共享映射本來就要彼此看得到。`)
.p('arm64 的「寫保護」是兩個位元的事：')
.code({ file: PG, fn: 'static inline pte_t pte_wrprotect(pte_t pte)', focus: { d: { has: 'if (pte_hw_dirty(pte))', refs: ['p-d'] }, w: { has: 'pte = clear_pte_bit(pte, __pgprot(PTE_WRITE));', refs: ['p-w'] }, ro: { has: 'pte = set_pte_bit(pte, __pgprot(PTE_RDONLY));', refs: ['p-ro'] } } })
.p('<code>PTE_WRITE</code> 就是硬體的 DBM 位元，<code>PTE_RDONLY</code> 是 AP[2]。清掉可寫之前，先把硬體 dirty 狀態存進軟體的 <code>PTE_DIRTY</code>，否則「這頁被寫過」的資訊就丟了。')
.fig({ type: 'struct', id: 'pte', name: '寫保護動到的 PTE 位元', fields: [
    { id: 'p-w', name: 'PTE_WRITE (bit 51)', note: '清掉：不再可寫', cls: 'hot' }, { id: 'p-ro', name: 'PTE_RDONLY (bit 7)', note: '設上：硬體禁止寫', cls: 'data' }, { id: 'p-d', name: 'PTE_DIRTY（軟體）', note: '硬體 dirty 時先存這裡', cls: 'meta' } ] })
.p('父行程的 PTE 改了，它的 CPU 上可能還有可寫的舊翻譯。<code>dup_mmap()</code> 結尾對父行程整個位址空間做 TLB 失效：')
.code({ file: MMAP, fn: '__latent_entropy int dup_mmap(struct mm_struct *mm, struct mm_struct *oldmm)', from: 'flush_tlb_mm(oldmm);', to: 'flush_tlb_mm(oldmm);', title: 'dup_mmap() 結尾', focus: { t: 'flush_tlb_mm(oldmm);' } })
.aside('<p>複製期間還要擋 GUP fast（不拿鎖地走 page table 抓頁給 DMA 用的路徑）。<code>copy_page_range()</code> 用 <code>mm-&gt;write_protect_seq</code> 這個序號包住整段，讀者發現序號變了就退回慢路徑。</p>', { kind: 'deep' })
.conclude('<b>手法：收回權限的順序是「改 PTE → 失效 TLB → 才能依賴新權限」。</b>', { proof: '父行程在子行程寫過 A 頁後再寫 A，仍然 fault 一次（<code>parent write A: faults=1</code>）。', cite: [MMAP, 'flush_tlb_mm(oldmm);'] })

.section('記住哪一頁確定只有自己在用', {
  goal: '寫入時能便宜地知道這頁是不是獨占的。',
  problem: '寫 fault 時要判斷「別人還在用嗎」。數引用次數很容易錯：除了 PTE，DMA、swap cache、LRU 批次都拿引用。核心需要一個比計數更可靠的旗標。' })
.p('匿名頁有一個旗標 <code>PageAnonExclusive</code>：<b>只要它是 1，這頁確定只屬於這一個映射，寫入直接沿用</b>。新配置的匿名頁是 1。<code>fork</code> 把它清掉：')
.code({ file: RH, fn: 'static __always_inline int __folio_try_dup_anon_rmap(struct folio *folio,', from: 'maybe_pinned = likely(!folio_is_device_private(folio)) &&', to: 'atomic_inc(&folio->_mapcount);',
  skip: [...C.comments(RH, 'maybe_pinned = likely(!folio_is_device_private(folio)) &&', 'atomic_inc(&folio->_mapcount);', 0)], title: '__folio_try_dup_anon_rmap()（節錄）', focus: {
    pin: { has: 'unlikely(folio_needs_cow_for_dma(src_vma, folio));', refs: ['ex-pin'] }, busy: { has: 'return -EBUSY;', refs: ['ex-pin'] }, clr: { has: 'ClearPageAnonExclusive(page);', refs: ['ex-share'] }, inc: { has: 'atomic_inc(&folio->_mapcount);', refs: ['ex-share'] } } })
.p(`兩件事。${r('ex-share', '清掉 exclusive，mapcount 加一')}。以及${r('ex-pin', '一個例外')}：頁可能被父行程 pin 住做 DMA 時，不能分享，回 <code>-EBUSY</code>，呼叫端<b>立刻複製一份給子行程</b>。否則父行程之後寫入會換到新頁，裝置卻還在寫舊頁。`)
.fig({ type: 'flow', id: 'ex', nodes: [
    { id: 'ex-new', label: '新匿名頁', sub: 'exclusive=1', col: 1, row: 1, kind: 'mem' }, { id: 'ex-share', label: 'fork 分享', sub: 'exclusive=0，mapcount+1', col: 2, row: 1, kind: 'mem' },
    { id: 'ex-pin', label: '可能被 pin', sub: 'fork 時直接複製', col: 2, row: 2, kind: 'note' }, { id: 'ex-back', label: '重新認定獨占', sub: 'exclusive=1', col: 3, row: 1, kind: 'ok' } ],
  edges: [ { from: 'ex-new', to: 'ex-share', kind: 'pass' }, { from: 'ex-new', to: 'ex-pin', kind: 'drop' }, { from: 'ex-share', to: 'ex-back', kind: 'pass', label: '寫 fault 時' } ] })
.conclude('<b>手法：把昂貴且不可靠的推論（數引用）換成一個由寫入端維護的旗標</b>；清旗標的地方就是開始分享的地方。', { proof: '<code>fork</code> 後父行程寫 A 頁會 fault 一次才沿用：<code>parent write A: faults=1 same_pfn=1</code>。', cite: [RH, 'guarantee the pinned folio won\'t be randomly replaced in the'] })

.section('寫入時決定沿用還是複製', {
  goal: '只有真的還有別人在用時才複製。',
  problem: '寫 fault 到了 <code>do_wp_page()</code>。三種可能：共享映射（本來就該共寫）、私有且只剩自己（沿用）、私有且別人也在用（複製）。' })
.code({ file: M, fn: 'static vm_fault_t do_wp_page(struct vm_fault *vmf)', near: 4480, from: 'if (vma->vm_flags & (VM_SHARED | VM_MAYSHARE)) {', to: 'return wp_page_copy(vmf);',
  skip: [...C.comments(M, 'if (vma->vm_flags & (VM_SHARED | VM_MAYSHARE)) {', 'return wp_page_copy(vmf);', 4533), ['#ifdef CONFIG_KSM', '#endif', 4567, 4571]], title: 'do_wp_page()（節錄）', focus: {
    sh: { has: 'return wp_page_shared(vmf, folio);', refs: ['w-sh'] }, ex: { has: '(PageAnonExclusive(vmf->page) || wp_can_reuse_anon_folio(folio, vma))) {', refs: ['w-re'] }, set: 'SetPageAnonExclusive(vmf->page);', re: { has: 'wp_page_reuse(vmf, folio);', refs: ['w-re'] }, get: 'folio_get(folio);', cp: { has: 'return wp_page_copy(vmf);', refs: ['w-cp'] } } })
.p('沒有 exclusive 旗標時，<code>wp_can_reuse_anon_folio()</code> 才去數引用。判斷刻意保守：')
.code({ file: M, fn: 'static bool wp_can_reuse_anon_folio(struct folio *folio,', from: 'if (folio_test_ksm(folio) ||', to: 'return true;', toNear: 4466,
  skip: C.comments(M, 'if (folio_test_ksm(folio) ||', 'return true;', 4428), title: 'wp_can_reuse_anon_folio()（節錄）', focus: {
    r1: { has: 'folio_ref_count(folio) > 1 + maybe_in_lru_cache + in_swapcache)', refs: ['w-cp'] }, dr: 'lru_add_drain();', lk: 'if (!folio_trylock(folio))', r2: { has: 'if (folio_test_ksm(folio) || folio_ref_count(folio) != 1) {', refs: ['w-cp'] }, mv: { has: 'folio_move_anon_rmap(folio, vma);', refs: ['w-re'] } } })
.p('這段引用計數只在沒有 exclusive 旗標時才看。小頁（一般 4 KiB）最後要引用恰好是 1（就是自己的 PTE）才沿用。但多出來的引用不一定導致複製：頁還在 LRU 批次裡時，先 <code>lru_add_drain()</code> 再數一次；頁在 swap cache 裡且只多那一個引用時，<code>folio_free_swap()</code> 把它退掉再數。過了這兩步還大於 1 才複製。large folio 走另一個函式 <code>__wp_can_reuse_large_anon_folio()</code>：它要求所有引用都來自這個 <code>mm</code> 的映射。複製只是浪費，誤沿用是資料外洩。沿用時順便用 <code>folio_move_anon_rmap()</code> 把反查指標改指向自己（第 5 回會用到）。')
.fig({ type: 'table', id: 'dec', cols: ['情況', '結果'], rows: [
    { id: 'w-sh', cells: ['共享映射', '標可寫，不複製'] }, { id: 'w-re', cells: ['exclusive，或退掉 LRU、swap cache 引用後只剩自己', '原頁改可寫（wp_page_reuse）'] }, { id: 'w-cp', cells: ['仍有別的引用、KSM、鎖不到', 'wp_page_copy'] } ] })
.p('<pre>ch12 cow child write A faults=1\nch12 cow child after write A            A pfn=0x483e3 mapcount=1      ← 新頁\nch12 cow parent write A: faults=1 same_pfn=1                          ← 沿用\nch12 cow parent write B: faults=1 same_pfn=0                          ← 子行程還在用，複製\nch12 cow parent write C: faults=1 same_pfn=1                          ← 子行程已結束，沿用</pre>')
.p('有一次實測很有意思：父行程先複製走 B 之後，子行程寫 B。原頁這時只剩子行程在映射（<code>mapcount=1</code>），第一次跑卻拿到新 PFN，之後幾次跑都沿用原頁。上面的程式解釋了「可能」：頁若還掛在別顆 CPU 的 LRU 批次裡，引用就是 2，<code>lru_add_drain()</code> 只清本地的批次。')
.aside('<p>未確認：第一次那次複製的確切原因。確認法：在 <code>wp_can_reuse_anon_folio()</code> 下硬體斷點，印 <code>folio_ref_count</code> 和 <code>folio_test_lru</code>。實務結論不受影響：<b>不能用「mapcount 是 1」推斷一定不會複製。</b></p>', { kind: 'deep' })
.conclude('<b>手法：判斷「可不可以省」時寧可錯在多做一次。</b>', { proof: '父行程寫 B（子行程還映射著）換到新 PFN；寫 C（子行程已結束）PFN 不變。', cite: [M, 'KSM doesn\'t necessarily raise the folio refcount.'] })

.section('沿用原頁時只放寬權限', {
  goal: '沿用的寫 fault 成本很低，而且不必打擾其他 CPU。',
  problem: '沿用不換頁，只要把 PTE 改成可寫。改 PTE 照上面的規則要失效 TLB。可是「放寬權限」和「收緊權限」風險不同：舊的唯讀翻譯留著，最壞只是多 fault 一次，不會寫到不該寫的地方。' })
.code({ file: M, fn: 'static inline void wp_page_reuse(struct vm_fault *vmf, struct folio *folio)', from: 'entry = pte_mkyoung(vmf->orig_pte);', to: 'pte_unmap_unlock(vmf->pte, vmf->ptl);', title: 'wp_page_reuse()（節錄）', focus: {
    mk: { has: 'entry = maybe_mkwrite(pte_mkdirty(entry), vma);', refs: ['r-1'] }, set: { has: 'if (ptep_set_access_flags(vma, vmf->address, vmf->pte, entry, 1))', refs: ['r-2'] } } })
.p('<code>maybe_mkwrite()</code> 只在 VMA 有 <code>VM_WRITE</code> 時才打開寫入。寫進 PTE 的工作交給 arm64 的 <code>ptep_set_access_flags()</code>：')
.code({ file: 'arch/arm64/mm/fault.c', fn: 'int __ptep_set_access_flags_anysz(struct vm_area_struct *vma,', from: 'pte_val(entry) ^= PTE_RDONLY;', to: 'TLBF_NOWALKCACHE | TLBF_NOBROADCAST);',
  skip: [...C.comments('arch/arm64/mm/fault.c', 'pte_val(entry) ^= PTE_RDONLY;', 'TLBF_NOWALKCACHE | TLBF_NOBROADCAST);', 240), ['switch (pgsize) {', '}', 256, 271]],
  title: '__ptep_set_access_flags_anysz()（節錄）', focus: { cx: { has: 'pteval = cmpxchg_relaxed(&pte_val(*ptep), old_pteval, pteval);', refs: ['r-2'] }, loc: { has: 'TLBF_NOWALKCACHE | TLBF_NOBROADCAST);', refs: ['r-3'] } } })
.p('兩個細節。用 <code>cmpxchg</code> 迴圈寫，是因為硬體可能同時在同一個 PTE 上設 access 和 dirty 位元。失效帶 <code>TLBF_NOBROADCAST</code>：<b>只清自己這顆 CPU</b>。別顆 CPU 若還快取著唯讀翻譯，寫入時會再 fault 一次，發現 PTE 已經可寫，清掉舊翻譯就結束。')
.fig({ type: 'table', id: 'loose', cols: ['步驟', '做什麼'], rows: [
    { id: 'r-1', cells: ['①', 'PTE 值：young、dirty、可寫'] }, { id: 'r-2', cells: ['②', 'cmpxchg 寫入，不清掉硬體同時設的位元'] }, { id: 'r-3', cells: ['③', '只失效本地 TLB；遠端靠 spurious fault 補救'], cls: 'hot' } ] })
.conclude('<b>手法：依錯誤的後果分級。</b>放寬權限可以偷懶（最壞多一次 fault），收緊權限必須確實廣播。', { proof: '沿用的寫入量到 <code>parent write C: faults=1 same_pfn=1</code>。「遠端 CPU 多 fault 一次」未確認：在 <code>fix_spurious_fault()</code> 下斷點，跑兩個執行緒輪流寫。', cite: ['arch/arm64/mm/fault.c', 'flush_tlb_fix_spurious_fault().'] })

.section('換頁時不讓任何 CPU 看到兩個版本', {
  goal: '同一行程的其他執行緒永遠看到一致的內容。',
  problem: '複製版的流程是配置、複製、換 PTE。複製沒有拿 <code>ptl</code>（會睡）。而且同一行程的另一顆 CPU 可能 TLB 裡還是舊頁。直接覆寫 PTE 會有一段時間新舊並存。' })
.code({ file: M, fn: 'static vm_fault_t wp_page_copy(struct vm_fault *vmf)', from: 'vmf->pte = pte_offset_map_lock(mm, vmf->pmd, vmf->address, &vmf->ptl);', to: 'folio_remove_rmap_pte(old_folio, vmf->page, vma);',
  skip: [...C.comments(M, 'vmf->pte = pte_offset_map_lock(mm, vmf->pmd, vmf->address, &vmf->ptl);', 'folio_remove_rmap_pte(old_folio, vmf->page, vma);', 4134), ['if (old_folio) {', 'flush_cache_page(vma, vmf->address, pte_pfn(vmf->orig_pte));', 4136, 4147], ['if (unlikely(unshare)) {', '} else {', 4151, 4162]],
  title: 'wp_page_copy()（節錄：裝上新頁）', focus: {
    lk: { has: 'vmf->pte = pte_offset_map_lock(mm, vmf->pmd, vmf->address, &vmf->ptl);', refs: ['o-1'] }, same: 'if (likely(vmf->pte && pte_same(ptep_get(vmf->pte), vmf->orig_pte))) {', clr: { has: 'ptep_clear_flush(vma, vmf->address, vmf->pte);', refs: ['o-2'] }, rm: { has: 'folio_add_new_anon_rmap(new_folio, vma, vmf->address, RMAP_EXCLUSIVE);', refs: ['o-3'] }, set: { has: 'set_pte_at(mm, vmf->address, vmf->pte, entry);', refs: ['o-3'] }, old: { has: 'folio_remove_rmap_pte(old_folio, vmf->page, vma);', refs: ['o-4'] } } })
.fig({ type: 'table', id: 'ord', cols: ['順序', '動作', '防的是什麼'], rows: [
    { id: 'o-1', cells: ['①', '拿 ptl，確認 PTE 沒變', '複製期間別人已經處理過'] },
    { id: 'o-2', cells: ['②', '清 PTE 並失效 TLB', '有 CPU 還用舊翻譯，另一些用新的'] },
    { id: 'o-3', cells: ['③', '建 rmap，寫新 PTE', '—'] },
    { id: 'o-4', cells: ['④', '最後才減舊頁的 mapcount', '別人太早以為舊頁獨占而直接寫它'] } ] })
.p('②的做法叫 <b>break-before-make</b>：先讓舊翻譯徹底消失，再放新的。④的理由寫在原始碼的註解裡：舊頁的映射數如果太早減掉，共享它的另一個行程會以為只剩自己而直接寫入，這個行程還沒換走的執行緒就讀到別人的寫入。')
.aside('<p>中間還有 <code>mmu_notifier_range_invalidate</code> 那一對呼叫。KVM、IOMMU 這類「次級 MMU」靠它知道要丟掉自己那份翻譯（Ch24 會用到）。</p>', { kind: 'deep' })
.conclude('<b>手法：換指標時，先撤掉舊的、確認沒人看得到，再放新的，最後才回收舊的。</b>', { proof: 'function tracer 看到順序 <code>do_wp_page vma_alloc_folio_noprof ptep_clear_flush folio_add_new_anon_rmap</code>。', cite: [M, 'Clear the pte entry and flush it first, before updating the'] })

.verify('<p><code>tools/vm.sh apps/ch12-lab/run.sh cow</code>。程式用 <code>/proc/self/pagemap</code> 和 <code>/proc/kpagecount</code> 印每一步的 PFN 和映射數：</p><pre>ch12 cow parent before fork             A pfn=0x42a5a mapcount=1\nch12 cow child after fork               A pfn=0x42a5a mapcount=2\nch12 cow child after write A            A pfn=0x483e3 mapcount=1\nch12 cow parent after child wrote A     A pfn=0x42a5a mapcount=1\nch12 cow parent write A: faults=1 same_pfn=1</pre><p>fork 分享、子行程寫入複製、父行程沿用原頁，三件事各有一行。</p>')
.next('這回多次用到「反查」：<code>anon_vma</code>、<code>folio_move_anon_rmap</code>、mapcount。下回看從一張實體頁怎麼找回所有指向它的 PTE。')
.emit();
