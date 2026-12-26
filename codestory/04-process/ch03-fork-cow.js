'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const MEM = 'mm/memory.c', MMAP = 'mm/mmap.c';
const CODEVIZ = '../../codeviz/04-process/cow.html';

P.chapter({ series: __dirname + '/series.json', n: 3 })
.recall('上回造出子 task，<code>copy_mm()</code> 在沒有 <code>CLONE_VM</code> 時呼叫 <code>dup_mm()</code> 建一個新的 <code>mm_struct</code>。這一回看新的位址空間裡放了什麼。')

.section('複製位址空間的目錄', {
  goal: '子行程有自己的一份 VMA 清單，內容和父行程相同。',
  problem: '一個行程的位址空間是一串區間（VMA）。子行程之後可以自己 <code>mmap</code>、<code>munmap</code>，所以清單必須是獨立的。VMA 存在一棵 maple tree 裡（第 2 章）。一段一段插入新樹，每次都要找位置、可能分裂節點。' })
.p('<code>dup_mmap()</code> 直接照著父的樹形狀複製一棵，之後只要把每一格裡的指標換成新的 VMA：')
.code({ file: MMAP, fn: '__latent_entropy int dup_mmap(struct mm_struct *mm, struct mm_struct *oldmm)', from: '/* Use __mt_dup() to efficiently build an identical maple tree. */', to: 'retval = vma_start_write_killable(mpnt);', title: 'dup_mmap()（節錄）', focus: {
    dup: 'retval = __mt_dup(&oldmm->mm_mt, &mm->mm_mt, GFP_KERNEL);', loop: 'for_each_vma(vmi, mpnt) {' } })
.code({ file: MMAP, fn: '__latent_entropy int dup_mmap(struct mm_struct *mm, struct mm_struct *oldmm)', from: 'vma_iter_bulk_store(&vmi, tmp);', to: 'mm->map_count++;', title: 'dup_mmap()（節錄：放回樹裡）', focus: { st: 'vma_iter_bulk_store(&vmi, tmp);' } })
.p('節點在 <code>__mt_dup()</code> 時已經配好，迴圈裡的儲存不再配置記憶體。整個過程拿著父行程的 <code>mmap_lock</code> 寫鎖，其他 thread 不能同時改位址空間。')
.aside('<p>帶 <code>VM_DONTCOPY</code>（<code>madvise(MADV_DONTFORK)</code>）的 VMA 會從子樹清掉。帶 <code>VM_WIPEONFORK</code> 的保留 VMA，但不複製任何頁，子行程讀到 0。</p>', { kind: 'deep' })
.conclude('<b>手法：已經有一份正確的結構時，整棵複製再改內容，比重新建構便宜。</b>',
  { proof: '原始碼的註解：「Use __mt_dup() to efficiently build an identical maple tree」。', cite: [MMAP, 'Use __mt_dup() to efficiently build an identical maple tree.'] })

.section('跳過缺頁補得回來的部分', {
  goal: '整段都能靠 fault 重建的 VMA，不抄它的 page table。',
  problem: '常見的說法是「fork 複製整份 page table」。但讀自檔案、又沒被寫過的頁，子行程之後 fault 一次就能從 page cache 拿回來。哪些非複製不可？' })
.p('每個 VMA 進 <code>copy_page_range()</code> 時，第一件事是問 <code>vma_needs_copy()</code>：')
.code({ file: MEM, fn: 'vma_needs_copy(struct vm_area_struct *dst_vma, struct vm_area_struct *src_vma)', focus: {
    flag: 'if (dst_vma->vm_flags & VM_COPY_ON_FORK)', anon: 'if (vma_has_anon_rmap(src_vma))', no: 'return false;' } })
.p('「有 anon rmap」表示這段 VMA 可能有匿名頁：heap、stack、寫過的 private 映射。匿名頁沒有檔案可以重讀，必須複製。其他的回傳 <code>false</code>，<b>整段跳過</b>，子行程的 page table 是空的。')
.p('判斷的單位是<b>整個 VMA</b>，不是單一頁。private 檔案映射只要寫過其中一頁，VMA 就有了 anon rmap。這時整段的 PTE 全部照抄，包括沒寫過、本來 fault 補得回來的頁。')
.fig({ type: 'table', id: 'need', cols: ['父行程的 VMA', 'vma_needs_copy', '子行程 fork 後'], rows: [
    { id: 'r-anon', cells: ['匿名記憶體，寫過', 'true', 'PTE 已經填好，唯讀'], cls: 'hot' },
    { id: 'r-file', cells: ['檔案的 private 映射，只讀過', 'false', 'PTE 是空的，存取時 fault'], cls: 'ok' },
    { id: 'r-mixed', cells: ['檔案的 private 映射，寫過一頁', 'true', '整段 PTE 照抄'] },
    { id: 'r-shared', cells: ['檔案的 shared 映射', 'false（沒有 anon rmap）', 'PTE 是空的，存取時 fault'] },
    { id: 'r-pfn', cells: ['<code>VM_PFNMAP</code> 等裝置映射', 'true', '照抄：fault 補不回來'] } ] })
.conclude('<code>fork()</code> 不一定複製全部 page table。取捨以 VMA 為單位：整段能由 fault 重建才跳過。',
  { proof: '實測：父行程 256 頁匿名、256 頁檔案都 present；子行程剛 fork 完，匿名 present=256、檔案 present=0。父行程先寫一頁檔案映射後，子行程的檔案 present=256。', cite: [MEM, 'false when we can speed up fork() by allowing lazy page faults later'] })

.section('讓雙方共用資料頁，但都不能直接寫', {
  goal: '匿名頁只有一份，父和子的 PTE 都指向它，而且都是唯讀。',
  problem: '複製資料頁很貴，而且子行程常常馬上 <code>exec</code>，整份丟掉。但共用同一頁之後，任何一方寫入都會被另一方看到。' })
.p('逐個 PTE 處理時，如果這段是 copy-on-write 映射（private 而且可能寫），<b>先把父行程自己的 PTE 改成唯讀</b>，再把唯讀的值寫給子行程：')
.code({ file: MEM, fn: 'static __always_inline void __copy_present_ptes(struct vm_area_struct *dst_vma,', from: 'if (vma_is_cow_mapping(src_vma) && writable) {', to: 'set_ptes(dst_vma->vm_mm, addr, dst_pte, pte, nr);', title: '__copy_present_ptes()（節錄）', focus: {
    cow: 'if (vma_is_cow_mapping(src_vma) && writable) {', parent: { has: 'wrprotect_ptes(src_mm, addr, src_pte, nr);', refs: ['tlb-pr'] }, child: 'pte = pte_wrprotect(pte);', set: 'set_ptes(dst_vma->vm_mm, addr, dst_pte, pte, nr);' } })
.p('這一步還清掉頁上的「獨占」記號 <code>PageAnonExclusive</code>。它之後決定寫入時能不能直接重用：')
.code({ file: 'include/linux/rmap.h', fn: 'static __always_inline int __folio_try_dup_anon_rmap(struct folio *folio,', from: 'if (!folio_test_large(folio)) {', to: 'break;', title: '__folio_try_dup_anon_rmap()（節錄：小頁）', focus: {
    ex: 'ClearPageAnonExclusive(page);', mc: 'atomic_inc(&folio->_mapcount);' } })
.p('父行程的 TLB 裡可能還留著「可寫」的舊翻譯。所以 <code>dup_mmap()</code> 在解鎖父行程之前一定做一次 flush：')
.code({ file: MMAP, fn: '__latent_entropy int dup_mmap(struct mm_struct *mm, struct mm_struct *oldmm)', from: 'mmap_write_unlock(mm);', to: 'mmap_write_unlock(oldmm);', title: 'dup_mmap()（節錄：結尾）', focus: { tlb: { has: 'flush_tlb_mm(oldmm);', refs: ['tlb-tr'] } } })
.p('看中間那一段：父 PTE 已經是唯讀，CPU 用的卻可能還是舊權限。')
.fig({ type: 'timeline', id: 'tlb',
  title: '改了 PTE，CPU 還可能照舊的權限寫',
  alt: '時間軸：父 PTE 先改成唯讀，CPU 的 TLB 可能還留著可寫的舊翻譯，直到 flush TLB；子行程在 flush 之後才開始跑',
  width: 390, height: 212,
  legend: '橫軸是時間，示意不按比例。RW＝可寫，RO＝唯讀。只看一個匿名頁。TLB 不一定留著舊翻譯，圖上畫的是留著的情況。少了 flush，父行程這時的寫入會被子行程看到。父行程的其他 thread 在別的 CPU 上時，那些 CPU 的 TLB 也一起清。',
  items: {
    v1: { shape: 'vline', x: 104, y: 118, h: 180 },
    v2: { shape: 'vline', x: 236, y: 118, h: 180 },
    t1: { shape: 'text', x: 104, y: 14, label: '改 PTE', size: 14 },
    t2: { shape: 'text', x: 236, y: 14, label: 'flush TLB', size: 14 },
    l1: { shape: 'text', x: 12, y: 42, label: '父 PTE', anchor: 'start', size: 14 },
    pw: { shape: 'bar', x: 12, y: 66, w: 92, h: 26, tone: 'ok', label: 'RW' },
    pr: { shape: 'bar', x: 104, y: 66, w: 274, h: 26, tone: 'warn', label: 'RO' },
    l2: { shape: 'text', x: 12, y: 104, label: 'CPU 的 TLB', anchor: 'start', size: 14 },
    tw: { shape: 'bar', x: 12, y: 128, w: 92, h: 26, tone: 'ok', label: 'RW' },
    old: { shape: 'bar', x: 104, y: 128, w: 132, h: 26, tone: 'ok', label: '舊翻譯，還是 RW' },
    tr: { shape: 'bar', x: 236, y: 128, w: 142, h: 26, tone: 'warn', label: '重新讀 PTE：RO' },
    l3: { shape: 'text', x: 12, y: 166, label: '子行程', anchor: 'start', size: 14 },
    cx: { shape: 'bar', x: 12, y: 190, w: 276, h: 26, tone: 'mute', label: '還沒開始跑' },
    cr: { shape: 'bar', x: 288, y: 190, w: 90, h: 26, tone: 'accent', label: '可以跑了' } },
  edges: {}, hot: ['old'] })
.p('在這段時間，父行程的其他 thread 還可能直接寫進這一頁。子行程還沒開始跑，所以看不到中間的變化。少了 flush，這段會延伸到子行程執行之後，父行程的寫入就會被子行程看到。')
.aside('<p><code>copy_page_range()</code> 另外用 <code>write_protect_seq</code> 讓不拿鎖的 GUP-fast 知道 fork 正在改權限。</p>', { kind: 'deep' })
.conclude('<b>手法：改權限的一方要負責讓舊的快取失效。</b>寫保護之後不 flush TLB，父行程還能偷偷寫進共用的頁。',
  { proof: '實測：fork 後子行程第 0 頁的 frame 編號與父相同（<code>pagemap</code>）。', cite: [MMAP, 'flush_tlb_mm(oldmm);'] })

.section('被裝置釘住的頁當場複製', {
  goal: 'kernel 或裝置正在用的那個實體頁，fork 之後仍然屬於父行程。',
  problem: 'driver 用 <code>pin_user_pages()</code> 拿到實體頁讓裝置做 DMA。如果 fork 後父子共用這頁，父行程下一次寫入會換到新頁，裝置卻還在寫舊頁。資料就「不見」了。' })
.p('<code>copy_present_ptes()</code> 嘗試共用匿名頁。可能被 pin 住時這個嘗試失敗，改成馬上複製給子行程：')
.code({ file: MEM, fn: 'copy_present_ptes(struct vm_area_struct *dst_vma, struct vm_area_struct *src_vma,', from: 'if (unlikely(folio_try_dup_anon_rmap_pte(folio, page, dst_vma, src_vma))) {', to: 'return err ? err : 1;', title: 'copy_present_ptes()（節錄：pin 住的頁）', focus: {
    t: 'if (unlikely(folio_try_dup_anon_rmap_pte(folio, page, dst_vma, src_vma))) {', c: { has: 'err = copy_present_page(dst_vma, src_vma, dst_pte, src_pte,', refs: ['pin-b2', 'pin-c2b'] } } })
.p('比較兩種做法，看父行程和裝置是不是用同一頁。上格是假設，kernel 不會這樣做；下格才是實際的行為。')
.fig({ type: 'tree', id: 'pin',
  title: '父行程要和裝置留在同一頁',
  alt: '上格是假設：照樣共用，父行程寫入後改用頁 B，裝置還在寫頁 A。下格是實際：fork 時就把頁 B 給子行程，父行程和裝置都用頁 A',
  width: 390, height: 432,
  legend: 'RW＝可寫，RO＝唯讀。只畫一個小頁的匿名頁，父行程本來可以寫它。kernel 判斷的是「可能被釘住」，所以沒被釘住的頁偶爾也會當場複製。',
  items: {
    f1: { shape: 'box', x: 195, y: 106, w: 378, h: 200 },
    h1: { shape: 'text', x: 18, y: 24, label: '假設照樣共用：父行程寫入之後', anchor: 'start', size: 15 },
    c1: { shape: 'box', x: 62, y: 142, w: 88, h: 50, label: '子 PTE', sub: 'RO', tone: 'warn' },
    a1: { shape: 'box', x: 202, y: 142, w: 104, h: 50, label: '頁 A', sub: '裝置寫在這裡', tone: 'accent' },
    d1: { shape: 'box', x: 332, y: 142, w: 84, h: 50, label: '裝置', sub: '釘住頁 A' },
    p1: { shape: 'box', x: 62, y: 70, w: 88, h: 50, label: '父 PTE', sub: 'RW', tone: 'ok' },
    b1: { shape: 'box', x: 202, y: 70, w: 104, h: 50, label: '頁 B', sub: 'A 的副本', tone: 'accent' },
    r1: { shape: 'text', x: 18, y: 188, label: '裝置之後寫的資料，父行程讀不到', anchor: 'start', size: 15 },
    f2: { shape: 'box', x: 195, y: 324, w: 378, h: 200 },
    h2: { shape: 'text', x: 18, y: 242, label: '實際：fork 時就複製給子行程', anchor: 'start', size: 15 },
    p2: { shape: 'box', x: 62, y: 288, w: 88, h: 50, label: '父 PTE', sub: 'RW', tone: 'ok' },
    a2: { shape: 'box', x: 202, y: 288, w: 104, h: 50, label: '頁 A', sub: '裝置寫在這裡', tone: 'accent' },
    d2: { shape: 'box', x: 332, y: 288, w: 84, h: 50, label: '裝置', sub: '釘住頁 A' },
    c2: { shape: 'box', x: 62, y: 360, w: 88, h: 50, label: '子 PTE', sub: 'RW', tone: 'ok' },
    b2: { shape: 'box', x: 202, y: 360, w: 104, h: 50, label: '頁 B', sub: 'A 的副本', tone: 'accent' },
    r2: { shape: 'text', x: 18, y: 406, label: '裝置之後寫的資料，父行程讀得到', anchor: 'start', size: 15 } },
  edges: {
    c1a: { from: 'c1', to: 'a1' }, d1a: { from: 'd1', to: 'a1' }, p1b: { from: 'p1', to: 'b1' },
    p2a: { from: 'p2', to: 'a2' }, d2a: { from: 'd2', to: 'a2' }, c2b: { from: 'c2', to: 'b2' } },
  hot: ['p2a', 'd2a'] })
.p('fork 把新頁給子行程，父行程的 PTE 完全不動。之後父行程寫入時，不會因為這次 fork 而換頁。')
.p('寫 driver 時的規則：要長期讓硬體存取的 user 頁，用 <code>pin_user_pages()</code>（搭配 <code>FOLL_LONGTERM</code>），放的時候用 <code>unpin_user_pages()</code>。<code>get_user_pages()</code> 只加普通參考，fork 的這個判斷認不出來。')
.conclude('<b>手法：分清楚「有人指著它」和「有人要靠它的位址不變」</b>，兩者用不同的計數方式。',
  { proof: '實測：一頁註冊成 io_uring 固定緩衝區後 fork，子行程拿到<b>不同</b>的 frame，父行程的 frame 不變。', cite: [['Documentation/core-api/pin_user_pages.rst', 'FOLL_PIN and FOLL_LONGTERM are flags that can be passed to the get_user_pages'], [MEM, 'Page may be pinned, we have to copy.']] })

.section('寫入時才決定複製還是直接用', {
  goal: '寫的一方拿到自己的可寫頁，另一方的內容不變。',
  problem: '唯讀 PTE 被寫會 fault。但唯讀有兩種原因：真的不准寫，或是 COW。即使是 COW，另一方可能早就退出了，再複製就白做。' })
.p('先看一個頁從 fork 到兩邊都寫過的完整過程。注意兩次寫入的結果不同：一次複製，一次沒有。')
.fig({ type: 'anim', id: 'cow',
  title: 'fork 之後，寫入時還有人共用才複製',
  alt: '父子行程的 PTE 先唯讀指向同一個實體頁；子行程寫入時複製出新頁；父行程再寫入時直接重用舊頁',
  width: 390, height: 270,
  legend: '只畫一個私有匿名頁，沒有被釘住，也沒有其他使用者。RO＝唯讀，RW＝可寫。',
  code: { cite: 'mm/memory.c', lines: [
    'wrprotect_ptes(src_mm, addr, src_pte, nr);',
    'pte = pte_wrprotect(pte);',
    'err = __wp_page_copy_user(&new_folio->page, vmf->page, vmf);',
    'set_pte_at(mm, vmf->address, vmf->pte, entry);',
    'wp_page_reuse(vmf, folio);' ] },
  items: {
    pt: { shape: 'text', x: 82, y: 22, label: 'page table 項（PTE）', size: 14 },
    ft: { shape: 'text', x: 300, y: 22, label: '實體頁', size: 14 },
    pp: { shape: 'box', x: 72, y: 80, w: 120, h: 54, label: '父 PTE', sub: 'RW', tone: 'ok' },
    cp: { shape: 'box', x: 72, y: 200, w: 120, h: 54, label: '子 PTE', sub: 'RO', tone: 'warn' },
    A: { shape: 'box', x: 300, y: 80, w: 150, h: 54, label: '頁 A', sub: '內容：舊資料', tone: 'accent' },
    B: { shape: 'box', x: 300, y: 200, w: 150, h: 54, label: '頁 B', sub: '內容：舊資料', tone: 'accent' } },
  edges: { 'pp-A': { from: 'pp', to: 'A' }, 'cp-A': { from: 'cp', to: 'A' }, 'cp-B': { from: 'cp', to: 'B' } },
  hidden: ['cp', 'B', 'cp-A', 'cp-B'],
  steps: [
    { say: 'fork 之前，只有父行程指向頁 A，可以直接寫。' },
    { say: 'fork 不複製頁 A。它先把父 PTE 改成唯讀。', line: 0, set: { pp: { sub: 'RO', tone: 'warn' } }, hot: ['pp'] },
    { say: '子行程拿到一份同樣唯讀的 PTE，兩邊共用頁 A。讀取不會觸發 fault。', line: 1, show: ['cp', 'cp-A'], hot: ['cp-A'] },
    { say: '子行程寫入，權限不符，觸發缺頁。kernel 配置頁 B，並把 A 的內容複製過去。', line: 2, show: ['B'], hot: ['B'] },
    { say: '子 PTE 改指頁 B，並且可寫。回到使用者空間重做剛才的寫入。', line: 3, show: ['cp-B'], hide: ['cp-A'],
      set: { cp: { sub: 'RW', tone: 'ok' }, B: { sub: '內容：子寫的' } }, hot: ['cp-B'] },
    { say: '父行程後來也寫入。頁 A 已經沒有別人在用，所以不複製，直接改回可寫，再寫進頁 A。', line: 4,
      set: { pp: { sub: 'RW', tone: 'ok' }, A: { sub: '內容：父寫的' } }, hot: ['pp'] } ],
})
.p('差別在寫入那一刻還有沒有別人用頁 A。下面看 kernel 怎麼判斷。')
.p('VMA 不准寫的情況在更早的 fault 處理就被擋掉。走到 <code>handle_pte_fault()</code> 時，寫入一個不可寫的 PTE 會進 <code>do_wp_page()</code>。private 映射走的就是 COW：')
.code({ file: MEM, fn: 'static vm_fault_t handle_pte_fault(struct vm_fault *vmf)', from: 'if (vmf->flags & (FAULT_FLAG_WRITE|FAULT_FLAG_UNSHARE)) {', to: 'return do_wp_page(vmf);', title: 'handle_pte_fault()（節錄）', focus: { wp: 'return do_wp_page(vmf);' } })
.code({ file: MEM, fn: 'static vm_fault_t do_wp_page(struct vm_fault *vmf)', from: 'if (folio && folio_test_anon(folio) &&', to: 'return wp_page_copy(vmf);', title: 'do_wp_page()（節錄：private 映射）', focus: {
    reuse: '(PageAnonExclusive(vmf->page) || wp_can_reuse_anon_folio(folio, vma))) {', r: 'wp_page_reuse(vmf, folio);', copy: 'return wp_page_copy(vmf);' }, skip: [['if (unlikely(unshare)) {', 'return 0;']] })
.p('這段開頭的條件要求 <code>folio_test_anon()</code>，所以<b>重用只適用匿名頁</b>：獨占就直接改回可寫；不獨占但引用計數顯示只剩自己，也能重用。private 檔案映射的頁（page cache）和 zero page 即使沒有別的行程在用，也一定要複製，否則會改到檔案快取或全系統共用的零頁。要複製就進 <code>wp_page_copy()</code>。它先在<b>不拿 PTE lock</b> 的情況下配頁、複製，拿回鎖後確認 PTE 沒被別人改過：')
.code({ file: MEM, fn: 'static vm_fault_t wp_page_copy(struct vm_fault *vmf)', from: 'vmf->pte = pte_offset_map_lock(mm, vmf->pmd, vmf->address, &vmf->ptl);', to: 'ptep_clear_flush(vma, vmf->address, vmf->pte);', title: 'wp_page_copy()（節錄：換 PTE）', skip: [['if (old_folio) {', 'inc_mm_counter(mm, MM_ANONPAGES);'], ['flush_cache_page(vma, vmf->address, pte_pfn(vmf->orig_pte));', 'entry = maybe_mkwrite(pte_mkdirty(entry), vma);']], focus: {
    lock: 'vmf->pte = pte_offset_map_lock(mm, vmf->pmd, vmf->address, &vmf->ptl);', same: 'if (likely(vmf->pte && pte_same(ptep_get(vmf->pte), vmf->orig_pte))) {', clr: 'ptep_clear_flush(vma, vmf->address, vmf->pte);' } })
.p('舊 PTE 先清掉並 flush TLB，才寫新的。否則同一行程的其他 thread 可能一邊讀舊頁、一邊讀新頁。', { walk: { href: CODEVIZ, label: '逐步看：fork 到第一次寫入' } })
.aside('<p><code>B1</code> 開了 <code>TRANSPARENT_HUGEPAGE_ALWAYS</code>。2 MiB 對齊的匿名區間可能是一個 PMD 大頁，那時走 <code>copy_huge_pmd()</code> 和 <code>do_huge_pmd_wp_page()</code>，流程類似但單位不同。實驗程式用 <code>MADV_NOHUGEPAGE</code> 固定用 4 KiB。</p>', { kind: 'deep' })
.conclude('<b>手法：樂觀地在鎖外做慢動作，拿鎖後用 <code>pte_same()</code> 驗證，變了就放棄。</b>',
  { proof: '實測：子行程寫 10 頁，minor fault 10 次；子退出後父寫一頁，fault 1 次而 frame 不變（重用）。', cite: [MEM, 'Re-check the pte - we dropped the lock'] })

.verify('<p><code>apps/ch04-lab/cow.c</code> 配 256 頁匿名記憶體（寫過）和 256 頁 private 檔案映射（只讀過），fork 後用 <code>/proc/self/pagemap</code> 比對：</p>' +
  '<pre>ch04 parent before fork: anon present=256 file present=256\nch04 child  after fork:  anon present=256 file present=0\nch04 child  page0 same frame as parent: 1\nch04 child  wrote 10 pages: minor faults=10\nch04 child  page0 same frame as parent: 0, reads \'B\'\nch04 parent page0 frame unchanged: 1, reads \'A\'\nch04 parent writes after child exit: minor faults=1, same frame=1\nch04 pinned page: child same frame as parent: 0, child reads \'P\'\nch04 pinned page: parent frame unchanged: 1</pre>' +
  '<p>對照總目標：fork 後同一個 frame（共用）；寫入後子換到新 frame，父的內容不變；沒有第二個使用者時，寫入只改權限。</p>')
.next('位址空間有了。每個 task 還有一塊自己的記憶體是 user 看不到的：kernel stack。下回看它多大、放在哪、爆掉會怎樣。')
.emit();
