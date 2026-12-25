'use strict';
const C = require('./common.js');
const P = C.P; const r = C.r;
const T = 'arch/arm64/include/asm/tlbflush.h';
const CTX = 'arch/arm64/mm/context.c';
const AT = 'arch/arm64/include/asm/tlb.h';
const GT = 'include/asm-generic/tlb.h';
const R = 'mm/rmap.c';

P.chapter({ series: C.series, n: 6 })
.recall('上回說到，回收時逐一清掉 PTE。這一章多次寫過「改 PTE 之後要失效 TLB」。最後一回看失效怎麼做，以及核心怎麼少做。')

.section('讓切換行程不必清空快取', {
  goal: '不同位址空間的翻譯可以同時留在 TLB 裡。',
  problem: 'TLB 快取虛擬到實體的翻譯。兩個行程用同一個虛擬位址指向不同的頁。課本的解法是 context switch 時整個清掉，之後每個行程都從冷的 TLB 開始。' })
.p('硬體讓每筆翻譯帶一個 <b>ASID</b>（address space ID）標籤，寫在 <code>TTBR</code> 裡的 ASID 和標籤相符才命中。ASID 只有 8 或 16 bit，行程數可能更多，所以要配發和回收：')
.code({ file: CTX, fn: 'void check_and_switch_context(struct mm_struct *mm)', from: 'asid = atomic64_read(&mm->context.id);', to: 'cpu_switch_mm(mm->pgd, mm);',
  skip: C.comments(CTX, 'asid = atomic64_read(&mm->context.id);', 'cpu_switch_mm(mm->pgd, mm);', 226), title: 'check_and_switch_context()（節錄）', focus: {
    fast: { has: 'atomic64_cmpxchg_relaxed(this_cpu_ptr(&active_asids),', refs: ['a-fast'] }, gen: { has: 'if (!asid_gen_match(asid)) {', refs: ['a-gen'] }, nw: { has: 'asid = new_context(mm);', refs: ['a-gen'] }, fl: { has: 'if (cpumask_test_and_clear_cpu(cpu, &tlb_flush_pending))', refs: ['a-flush'] }, loc: 'local_flush_tlb_all();' } })
.p(`<code>mm-&gt;context.id</code> 高位是<b>世代</b>，低位是 ASID。${r('a-fast', '世代沒變就走快路徑')}：不拿鎖。${r('a-gen', '世代過期才拿全域鎖配新號')}。號碼用完時換一個世代，舊號碼全部作廢，${r('a-flush', '每顆 CPU 在下次切換時清自己的 TLB')}。`)
.fig({ type: 'flow', id: 'asid', nodes: [
    { id: 'a-fast', label: '世代相符', sub: '直接用', col: 1, row: 1, kind: 'ok' }, { id: 'a-gen', label: '世代過期', sub: '配新 ASID', col: 2, row: 1, kind: 'code' },
    { id: 'a-roll', label: '用完了', sub: '世代 +1', col: 3, row: 1, kind: 'note' }, { id: 'a-flush', label: '各 CPU 延後清 TLB', col: 3, row: 2, kind: 'hw' } ],
  edges: [ { from: 'a-gen', to: 'a-roll', kind: 'pass' }, { from: 'a-roll', to: 'a-flush', kind: 'pass' } ] })
.p('GDB 在反查實驗裡順便讀了五個行程的 <code>context.id</code> 低 16 位元：32、42、44、46、48。父子各有自己的號碼。')
.aside('<p>B1 開了 <code>CONFIG_UNMAP_KERNEL_AT_EL0</code>（KPTI）。開著時 ASID 成對配發：一個給 user、一個給核心，可用數量減半。所以程式裡的失效指令常常有兩條（<code>__tlbi_user</code> 那一條）。</p>', { kind: 'deep' })
.conclude('<b>手法：世代號碼加延後清除</b>，讓回收代號不需要同步打斷所有人。', { proof: 'B1 量到 <code>asid_bits=16</code>（<code>ch12-fault-b1</code>），五個行程 ASID 各不相同。', cite: [CTX, 'We\'re out of ASIDs, so increment the global generation count'] })

.section('讓別的 CPU 一起丟掉舊翻譯', {
  goal: '函式返回時，任何 CPU 都不再用舊翻譯。',
  problem: '同一個行程的執行緒可能在別顆 CPU 上跑，TLB 裡有舊翻譯。常見的教科書答案是送 IPI 叫對方清（TLB shootdown）。' })
.p('arm64 的 TLB 指令帶 <code>IS</code>（inner shareable）後綴時，<b>硬體自己廣播</b>給其他 CPU：')
.code({ file: T, fn: 'static inline void flush_tlb_mm(struct mm_struct *mm)', focus: {
    pre: { has: 'dsb(ishst);', refs: ['t-1'] }, err: 'if (alternative_has_cap_unlikely(ARM64_WORKAROUND_NXP_ERR050104)) {', op: { has: '__tlbi(aside1is, asid);', refs: ['t-2'] }, us: '__tlbi_user(aside1is, asid);', sync: { has: '__tlbi_sync_s1ish(mm);', refs: ['t-3'] }, nt: 'mmu_notifier_arch_invalidate_secondary_tlbs(mm, 0, -1UL);' } })
.p('三段式是固定格式：')
.fig({ type: 'table', id: 'seq', cols: ['指令', '作用'], rows: [
    { id: 't-1', cells: ['dsb ishst', '先讓 PTE 的寫入對所有 CPU 可見'] }, { id: 't-2', cells: ['tlbi …is', '廣播失效'] }, { id: 't-3', cells: ['dsb ish', '等所有 CPU 做完失效'] } ] })
.p('第一個 <code>dsb</code> 不能省：硬體 page table walker 可能在你的新 PTE 寫入生效前就把舊的又抓回 TLB。量一下「不送 IPI」：一條執行緒釘在 CPU1 一直讀某頁，另一條在 CPU0 做 10000 次「收回寫入權限再放回」：')
.p('<pre>ch12 tlb 10000 次降權（另一顆 CPU 正在讀同一頁）：IPI 增加 25</pre>')
.p('25 次是系統其他活動的背景值（每次跑不同）。如果每次降權都送一個 IPI，會看到接近 10000。')
.aside('<p>有兩個例外看得到原始碼裡。NXP erratum 050104 的機器改成清整個 TLB（<code>vmalle1is</code>）。有些 erratum 要重送一次 TLBI（<code>__repeat_tlbi_sync</code>）。「一般路徑不送 IPI」不等於「核心從不因記憶體管理送 IPI」。</p>', { kind: 'deep' })
.conclude('<b>arm64 用硬體廣播加 barrier 取代 shootdown IPI。</b>代價是 <code>dsb ish</code> 要等全系統回應。', { proof: '10000 次降權，IPI 只增加 25。', cite: [T, 'Ensure the TLB invalidation has completed'] })

.section('只清該清的範圍', {
  goal: '失效的成本跟改動的範圍成比例，而且不會清太慢。',
  problem: '改一頁只需要清一筆。改 1 GiB 時逐頁發 26 萬個廣播指令會卡住整個系統。還有，多層 page table 的中間層也會被快取（walk cache）。' })
.code({ file: T, fn: 'static __always_inline void __do_flush_tlb_range(struct vm_area_struct *vma,', from: 'pages = (end - start) >> PAGE_SHIFT;', to: 'switch (flags & (TLBF_NOWALKCACHE | TLBF_NOBROADCAST)) {',
  skip: [['if (alternative_has_cap_unlikely(ARM64_WORKAROUND_NXP_ERR050104) &&', '} else {', 588, 595]], title: '__do_flush_tlb_range()（節錄）', focus: {
    lim: { has: 'if (__flush_tlb_range_limit_excess(pages, stride)) {', refs: ['g-big'] }, all: 'flush_tlb_mm(mm);', nb: 'if (!(flags & TLBF_NOBROADCAST))', asid: 'asid = ASID(mm);' } })
.code({ file: T, fn: 'static inline bool __flush_tlb_range_limit_excess(unsigned long pages,', focus: { l: 'return pages >= (MAX_DVM_OPS * stride) >> PAGE_SHIFT;' } })
.p('門檻看硬體。有範圍失效指令（FEAT_TLBIRANGE）時，超過 <code>MAX_TLBI_RANGE_PAGES</code>（2<sup>21</sup> 頁）才改清整個 ASID。沒有時，一次最多 <code>MAX_DVM_OPS</code>（= <code>PTRS_PER_PTE</code>，4 KiB 頁是 512）個逐頁指令：<code>pages &gt;= (512 * stride) &gt;&gt; PAGE_SHIFT</code> 就清整個 ASID。B1 的 cortex-a57 屬於後者。同一個函式還用旗標控制兩件事：')
.fig({ type: 'table', id: 'fl', cols: ['旗標', '意思', '誰用'], rows: [
    { id: 'g-walk', cells: ['TLBF_NOWALKCACHE', '只清最後一層（vale1is），保留中間層快取', '只改 PTE、沒拆表'] },
    { id: 'g-local', cells: ['TLBF_NOBROADCAST', '只清本地', '放寬權限（第 4 回）'] },
    { id: 'g-sync', cells: ['TLBF_NOSYNC', '不在這裡等 dsb', '批次（第五節）'] },
    { id: 'g-big', cells: ['超過上限', '清整個 ASID', '大範圍'] } ] })
.p('實際的 <code>ptep_clear_flush()</code> 編出來長這樣（GDB 反組譯，只列 barrier 和失效指令）：')
.p('<pre>ch12 ptep_clear_flush: dsb ishst\nch12 ptep_clear_flush: tlbi vale1is, x2\nch12 ptep_clear_flush: tlbi vmalle1is\nch12 ptep_clear_flush: dsb ish\nch12 ptep_clear_flush: tlbi vale1is, x2\nch12 ptep_clear_flush: tlbi vale1is, xzr\nch12 ptep_clear_flush: dsb ish</pre>')
.p('這是靜態反組譯，含沒被走到的分支。<code>vmalle1is</code> 是上面 erratum 的分支，後面幾行是 KPTI 的第二條和 erratum 的重送。')
.aside('<p>範圍指令（<code>rvale1is</code>）需要 FEAT_TLBIRANGE（ARMv8.4）。cortex-a57 沒有，走逐頁那條。</p>', { kind: 'deep' })
.conclude('<b>手法：給批次操作一個上限（這裡依硬體能力而定），超過就用比較粗但成本固定的做法。</b>', { proof: '<code>ptep_clear_flush</code> 反組譯裡有 <code>dsb ishst</code>、<code>tlbi vale1is</code>、<code>dsb ish</code>（<code>ch12-tlbi-b1</code>）。', cite: [T, 'MAX_DVM_OPS', 416] })

.section('先失效再釋放頁', {
  goal: '一張頁在任何 CPU 還可能透過舊翻譯碰到它之前，不會被重新配置。',
  problem: '<code>munmap</code> 清掉幾千個 PTE。逐頁失效太慢，想攢在一起做。但如果清了 PTE 就立刻釋放頁，別顆 CPU 透過舊翻譯還能寫，寫到的是別人剛配到的頁。' })
.p('順序寫在通用的 <code>mmu_gather</code> 開頭：')
.code({ file: GT, fn: '#ifndef _ASM_GENERIC__TLB_H', near: 12, from: '* This correct ordering is:', to: '* translations left to it.', title: 'include/asm-generic/tlb.h 的說明', focus: { a: '*  1) unhook page', b: '*  2) TLB invalidate page', c: '*  3) free page' } })
.p('拆映射的程式不直接釋放頁，而是丟進 <code>struct mmu_gather</code> 排隊。一個批次滿了或做完時，先失效、後釋放：')
.code({ file: 'mm/mmu_gather.c', fn: 'void tlb_finish_mmu(struct mmu_gather *tlb)', from: 'if (mm_tlb_flush_nested(tlb->mm)) {', to: 'dec_tlb_flush_pending(tlb->mm);',
  skip: C.comments('mm/mmu_gather.c', 'if (mm_tlb_flush_nested(tlb->mm)) {', 'dec_tlb_flush_pending(tlb->mm);', 525), title: 'tlb_finish_mmu()（節錄）', focus: {
    nest: { has: 'if (mm_tlb_flush_nested(tlb->mm)) {', refs: ['m-nest'] }, fl: { has: 'tlb_flush_mmu(tlb);', refs: ['m-2'] }, dec: 'dec_tlb_flush_pending(tlb->mm);' } })
.p('<code>mm_tlb_flush_nested()</code> 處理一種競爭：兩個執行緒在同一段範圍各自批次拆映射，其中一個看到 PTE 已經空了就不記錄範圍。這時保守地清整個 ASID。arm64 的 <code>tlb_flush()</code> 把累積的資訊轉成上一節的旗標：')
.code({ file: AT, fn: 'static inline void tlb_flush(struct mmu_gather *tlb)', focus: {
    f: { has: 'tlbf_t flags = (tlb->freed_tables || tlb->unshared_tables) ?', refs: ['m-2'] }, full: 'if (tlb->fullmm) {', rng: { has: '__flush_tlb_range(&vma, tlb->start, tlb->end, stride,', refs: ['m-2'] } } })
.p('<code>freed_tables</code> 決定要不要連 walk cache 一起清。整個位址空間在銷毀（<code>fullmm</code>，行程 exit）時，只拆 PTE 不必清：ASID 要等下一次世代輪替清完 TLB 才會重用。')
.fig({ type: 'flow', id: 'mg', nodes: [
    { id: 'm-1', label: '清 PTE，記下頁和範圍', col: 1, row: 1, kind: 'code' }, { id: 'm-2', label: 'TLB 失效', col: 2, row: 1, kind: 'hw' }, { id: 'm-3', label: '釋放頁', col: 3, row: 1, kind: 'ok' },
    { id: 'm-nest', label: '有人並行批次？清整個 ASID', col: 2, row: 2, kind: 'note' } ],
  edges: [ { from: 'm-1', to: 'm-2', kind: 'pass' }, { from: 'm-2', to: 'm-3', kind: 'pass' } ] })
.conclude('<b>手法：把「可以重用」這一步延到「確定沒人看得到」之後</b>，和 RCU 是同一個想法。', { proof: '順序由 <code>include/asm-generic/tlb.h</code> 的註解和 <code>tlb_finish_mmu()</code> 的呼叫順序決定。未確認（沒有做出錯誤順序的反例）：在 B2 上改掉順序會被 KASAN 抓到什麼。', cite: [GT, 'That is, we must never free a page before we have ensured there are no live'] })

.section('回收時把等待合併成一次', {
  goal: '一次回收幾十頁，只付一次「等所有 CPU」的成本。',
  problem: '回收逐頁呼叫 <code>try_to_unmap()</code>。每頁各做一次 <code>dsb ish</code>，等待疊加。' })
.p('<code>shrink_folio_list()</code> 傳 <code>TTU_BATCH_FLUSH</code>。arm64 的作法很直接：每頁照樣廣播 TLBI，但<b>不等</b>；最後一個 <code>dsb</code> 把前面全部等掉：')
.code({ file: T, fn: 'static inline void arch_tlbbatch_add_pending(struct arch_tlbflush_unmap_batch *batch,', focus: { n: { has: 'TLBF_NOWALKCACHE | TLBF_NOSYNC);', refs: ['b-add'] } } })
.code({ file: T, fn: 'static inline void arch_tlbbatch_flush(struct arch_tlbflush_unmap_batch *batch)', focus: { s: { has: '__tlbi_sync_s1ish_batch();', refs: ['b-sync'] } } })
.p('在等到之前，PTE 已經清了、舊翻譯可能還活著。核心怎麼保證這段窗口安全？兩條規則。第一，釋放頁之前一定先 <code>try_to_unmap_flush()</code>（<code>shrink_folio_list()</code> 裡每次 <code>free_unref_folios</code> 前都有）。第二，可能依賴「PTE 空了就沒人能存取」的路徑（<code>mprotect</code>、<code>munmap</code>）拿到 <code>ptl</code> 後先問一句：')
.code({ file: R, fn: 'void flush_tlb_batched_pending(struct mm_struct *mm)', skip: C.comments(R, 'void flush_tlb_batched_pending(struct mm_struct *mm)', 'atomic_set(&mm->tlb_flush_batch_flushed, pending);', 796), focus: {
    cmp: { has: 'if (pending == flushed)', refs: ['b-chk'] }, fl: { has: 'flush_tlb_mm(mm);', refs: ['b-chk'] } } })
.fig({ type: 'table', id: 'bt', cols: ['時刻', '回收端', '危險', '守門'], rows: [
    { id: 'b-add', cells: ['清 PTE', '廣播 TLBI，不等', '舊翻譯可能還在', '—'] },
    { id: 'b-chk', cells: ['窗口中', '—', 'munmap 看到空 PTE 以為安全', 'flush_tlb_batched_pending'] },
    { id: 'b-sync', cells: ['批次末', 'dsb ish', '—', '之後才釋放頁'] } ] })
.p('<code>mm-&gt;tlb_flush_batch_pending</code> 和 <code>_flushed</code> 兩個計數器，只在兩者不等時才多做一次 <code>flush_tlb_mm</code>。')
.aside('<p>髒頁多一步：寫回開始前要先 <code>try_to_unmap_flush_dirty()</code>，否則舊的可寫翻譯可能在 I/O 進行時改內容。</p>', { kind: 'deep' })
.conclude('<b>手法：把「發出」和「等完成」拆開，多個操作共用一次等待</b>；同時明確列出誰必須在窗口內強制同步。', { proof: '依據是原始碼：<code>arch_tlbbatch_add_pending()</code> 帶 <code>TLBF_NOSYNC</code>，<code>dsb</code> 在 <code>arch_tlbbatch_flush()</code>。實際合併了幾次未確認：在實機用 PMU，或在 QEMU 對這兩個位置計數 TLBI 和 DSB。', cite: [R, 'Reclaim unmaps pages under the PTL but do not flush the TLB prior to'] })

.verify('<p><code>tools/vm.sh apps/ch12-lab/run.sh tlb rmap</code>、<code>verify/run.sh ch12-tlbi-b1 ch12-fault-b1</code>。QEMU 是軟體模擬，這裡不量任何時間。改 page table 的程式守一條規則：<b>頁被重用之前，所有能看到舊 PTE 的 TLB 都要失效完成。</b></p>')
.emit();
