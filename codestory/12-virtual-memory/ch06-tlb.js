'use strict';
const C = require('./common.js');
const P = C.P; const r = C.r;
const T = 'arch/arm64/include/asm/tlbflush.h';
const CTX = 'arch/arm64/mm/context.c';
const AT = 'arch/arm64/include/asm/tlb.h';
const GT = 'include/asm-generic/tlb.h';
const R = 'mm/rmap.c';

P.chapter({ series: C.series, n: 6 })
.recall('上回說到，回收時逐一清掉 PTE。這一章多次寫過「改 PTE 之後要失效 TLB」。最後一回看失效怎麼做，以及 kernel 怎麼少做。')

.section('讓切換行程不必清空快取', {
  goal: '不同位址空間的翻譯可以同時留在 TLB 裡。',
  problem: 'TLB 快取虛擬到實體的翻譯。兩個行程用同一個虛擬位址指向不同的頁。課本的解法是 context switch 時整個清掉，之後每個行程都從冷的 TLB 開始。' })
.p('硬體讓每筆翻譯帶一個 <b>ASID</b>（address space ID）標籤，寫在 <code>TTBR</code> 裡的 ASID 和標籤相符才命中。ASID 只有 8 或 16 bit，行程數可能更多，所以要配發和回收：')
.code({ file: CTX, fn: 'void check_and_switch_context(struct mm_struct *mm)', from: 'asid = atomic64_read(&mm->context.id);', to: 'cpu_switch_mm(mm->pgd, mm);',
  skip: C.comments(CTX, 'asid = atomic64_read(&mm->context.id);', 'cpu_switch_mm(mm->pgd, mm);', 226), title: 'check_and_switch_context()（節錄）', focus: {
    fast: { has: 'atomic64_cmpxchg_relaxed(this_cpu_ptr(&active_asids),', refs: ['asid-g'] }, gen: { has: 'if (!asid_gen_match(asid)) {', refs: ['asid-g'] }, nw: { has: 'asid = new_context(mm);', refs: ['asid-g'] }, fl: { has: 'if (cpumask_test_and_clear_cpu(cpu, &tlb_flush_pending))', refs: ['asid-c0'] }, loc: 'local_flush_tlb_all();' } })
.p(`<code>mm-&gt;context.id</code> 高位是<b>世代</b>，低位是 ASID。平常切換行程時，${r('asid-g', '世代沒變就走快路徑')}：不拿鎖。號碼用完時換一個世代，舊號碼要重新確認，正在 CPU 上跑的保留原號。換世代後，每顆 CPU 的第一次切換一定走慢路徑：拿全域鎖，${r('asid-g', '號碼過期就重新確認或配新號')}，再${r('asid-c0', '清自己的 TLB')}。就算換上的行程已經有新號，這一次也一樣。`)
.p('看 3 號：它從睡著的 C 轉給 D，而兩顆 CPU 的 TLB 裡都還有 C 的舊翻譯。')
.fig({ type: 'anim', id: 'asid', title: '號碼用完就換世代，各 CPU 自己找時間清',
  alt: '三個號碼發完後 D 要上場；世代加一，A 和 B 保留號碼，C 的 3 號給 D；CPU0 馬上清 TLB，CPU1 等到下次換行程才清',
  width: 390, height: 292, legend: '號碼縮成 3 個，實際是 8 或 16 位元。省略 KPTI 的成對號碼和釘住的號碼。程式碼節錄自 3 個函式，第三段在切換行程時執行。',
  code: { cite: CTX,
    lines: ['if (!asid_gen_match(asid)) {', '    asid = new_context(mm);', 'if (asid != NUM_USER_ASIDS)', '    goto set_asid;', 'generation = atomic64_add_return_…', 'set_reserved_asid_bits();', 'for_each_possible_cpu(i) {', '    __set_bit(ctxid2asid(asid), …);', 'cpumask_setall(&tlb_flush_pending);', '__set_bit(asid, asid_map);', 'if (cpumask_test_and_clear_cpu(…))', '    local_flush_tlb_all();'],
    src: [null, null, null, null, 'generation = atomic64_add_return_relaxed(ASID_FIRST_VERSION,', null, null, '__set_bit(ctxid2asid(asid), asid_map);', null, null, 'if (cpumask_test_and_clear_cpu(cpu, &tlb_flush_pending))', null] },
  items: {
    g: { shape: 'box', x: 70, y: 34, w: 108, h: 44, label: '世代 1', tone: 'accent' },
    dq: { shape: 'box', x: 286, y: 34, w: 176, h: 44, label: 'D 要上 CPU0', tone: 'warn' },
    s1: { shape: 'box', x: 70, y: 116, w: 108, h: 54, label: '1 號', sub: 'A' },
    s2: { shape: 'box', x: 195, y: 116, w: 108, h: 54, label: '2 號', sub: 'B' },
    s3: { shape: 'box', x: 320, y: 116, w: 108, h: 54, label: '3 號', sub: 'C，在睡' },
    c0: { shape: 'box', x: 100, y: 210, w: 172, h: 54, label: 'CPU0 跑 A', sub: 'TLB 有 1、3 號' },
    c1: { shape: 'box', x: 290, y: 210, w: 172, h: 54, label: 'CPU1 跑 B', sub: 'TLB 有 2、3 號' },
    m0: { shape: 'text', x: 100, y: 264, label: '要清 TLB', size: 14, tone: 'warn' },
    m1: { shape: 'text', x: 290, y: 264, label: '要清 TLB', size: 14, tone: 'warn' } },
  edges: {}, hidden: ['m0', 'm1'],
  steps: [
    { say: '三個號碼都發出去了：A、B 在跑，C 在睡。CPU0 要換成 D，沒有空號可以給它。', line: 1, hot: ['dq'] },
    { say: '號碼用完，世代加一。記著世代 1 的行程，下次上場都要重新確認號碼。', line: 4, set: { g: { label: '世代 2' } }, hot: ['g'] },
    { say: '先清空號碼表，再把還在 CPU 上的 A 和 B 標回去，保留原號。C 沒在跑，3 號空出來。', line: 7, set: { s1: { sub: 'A，保留', tone: 'ok' }, s2: { sub: 'B，保留', tone: 'ok' }, s3: { sub: '空', tone: 'mute' } }, hot: ['s1', 's2', 's3'] },
    { say: '但 C 的 3 號翻譯還留在兩顆 CPU 的 TLB 裡。先替每顆 CPU 記下「要清 TLB」，不送 IPI。', line: 8, show: ['m0', 'm1'], hot: ['m0', 'm1'] },
    { say: 'D 拿到 3 號。這時 D 還沒開始跑。', line: 9, set: { s3: { sub: 'D', tone: 'ok' }, dq: { label: 'D 是 3 號', tone: 'ok' } }, hot: ['dq', 's3'] },
    { say: 'CPU0 看到「要清」的記號，先清掉自己的 TLB，才換成 D。', line: 11, set: { c0: { label: 'CPU0 跑 D', sub: '先清空了 TLB', tone: 'ok' }, m0: { label: '清過了', tone: 'ok' } }, hot: ['c0', 'm0'] },
    { say: 'CPU1 繼續跑 B，沒有被打斷。B 只用 2 號，碰不到 3 號的舊翻譯。', hot: ['c1'] },
    { say: 'CPU1 下次換行程之前才清。就算換上的是 D，3 號的舊翻譯也已經不在了。', line: 11, set: { c1: { label: 'CPU1 要換行程', sub: '先清空了 TLB', tone: 'ok' }, m1: { label: '清過了', tone: 'ok' } }, hot: ['c1', 'm1'] } ] })
.p('任何 CPU 要用到重發的號碼，都得先切換行程，而換世代後第一次切換行程時一定先清 TLB。所以不必打斷正在跑的 CPU。')
.p('GDB 在反查實驗裡順便讀了五個行程的 <code>context.id</code> 低 16 位元：32、42、44、46、48。父子各有自己的號碼。')
.aside('<p>五個號碼都是偶數，和 KPTI（<code>CONFIG_UNMAP_KERNEL_AT_EL0</code>）有關。啟用 KPTI 時 ASID 成對配發：一個給 user、一個給 kernel，可用數量減半。失效指令也要多發一條（<code>__tlbi_user</code>）。</p><p>B1 只是把 KPTI 編進去，開機時才看 CPU 決定要不要啟用。Cortex-A57 在不受影響的清單上（<code>arch/arm64/kernel/cpufeature.c</code> 的 <code>kpti_safe_list</code>），照程式不會啟用。號碼仍是偶數，是因為 <code>asids_init()</code> 執行時還不知道結果，先按 KPTI 保留了成對的號碼。</p><p>B1 的開機訊息也對得上：<code>ASID allocator initialised with 65536 entries</code>。如果啟用了，數量會減半成 32768，還會多一行 <code>detected: Kernel page table isolation (KPTI)</code>，紀錄裡沒有這一行（<code>apps/ch09-sync/output-b1.txt</code>）。</p>', { kind: 'deep' })
.conclude('<b>手法：世代號碼加延後清除</b>，讓回收代號不需要同步打斷所有人。', { proof: 'B1 量到 <code>asid_bits=16</code>（<code>ch12-fault-b1</code>），五個行程 ASID 各不相同。', cite: [CTX, 'We\'re out of ASIDs, so increment the global generation count'] })

.section('讓別的 CPU 一起丟掉舊翻譯', {
  goal: '函式返回時，任何 CPU 都不再用舊翻譯。',
  problem: '同一個行程的 thread 可能在別顆 CPU 上跑，TLB 裡有舊翻譯。常見的教科書答案是送 IPI 叫對方清（TLB shootdown）。' })
.p('arm64 的 TLB 指令帶 <code>IS</code>（inner shareable）後綴時，<b>硬體自己廣播</b>給其他 CPU：')
.code({ file: T, fn: 'static inline void flush_tlb_mm(struct mm_struct *mm)', focus: {
    pre: { has: 'dsb(ishst);', refs: ['t-1'] }, err: 'if (alternative_has_cap_unlikely(ARM64_WORKAROUND_NXP_ERR050104)) {', op: { has: '__tlbi(aside1is, asid);', refs: ['t-2'] }, us: '__tlbi_user(aside1is, asid);', sync: { has: '__tlbi_sync_s1ish(mm);', refs: ['t-3'] }, nt: 'mmu_notifier_arch_invalidate_secondary_tlbs(mm, 0, -1UL);' } })
.p('三段式是固定格式：')
.fig({ type: 'table', id: 'seq', cols: ['指令', '作用'], rows: [
    { id: 't-1', cells: ['dsb ishst', '先讓 PTE 的寫入對所有 CPU 可見'] }, { id: 't-2', cells: ['tlbi …is', '廣播失效'] }, { id: 't-3', cells: ['dsb ish', '等所有 CPU 做完失效'] } ] })
.p('第一個 <code>dsb</code> 不能省：硬體 page table walker 可能在你的新 PTE 寫入生效前就把舊的又抓回 TLB。量一下「不送 IPI」：一條 thread 釘在 CPU1 一直讀某頁，另一條在 CPU0 做 10000 次「收回寫入權限再放回」：')
.p('<pre>ch12 tlb 10000 次降權（另一顆 CPU 正在讀同一頁）：IPI 增加 25</pre>')
.p('25 次是系統其他活動的背景值（每次跑不同）。如果每次降權都送一個 IPI，會看到接近 10000。')
.aside('<p>有兩個例外看得到原始碼裡。NXP erratum 050104 的機器改成清整個 TLB（<code>vmalle1is</code>）。有些 erratum 要重送一次 TLBI（<code>__repeat_tlbi_sync</code>）。「一般路徑不送 IPI」不等於「kernel 從不因記憶體管理送 IPI」。</p>', { kind: 'deep' })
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
.p('這是靜態反組譯，含沒被走到的分支。<code>vmalle1is</code> 是上面 erratum 的分支，後面幾行是 KPTI 的第二條（啟用時才執行）和 erratum 的重送。')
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
    nest: 'if (mm_tlb_flush_nested(tlb->mm)) {', fl: { has: 'tlb_flush_mmu(tlb);', refs: ['early-d2'] }, dec: 'dec_tlb_flush_pending(tlb->mm);' } })
.p('<code>mm_tlb_flush_nested()</code> 處理一種競爭：兩個 thread 在同一段範圍各自批次拆映射，其中一個看到 PTE 已經空了就不記錄範圍。這時保守地清整個 ASID。arm64 的 <code>tlb_flush()</code> 把累積的資訊轉成上一節的旗標：')
.code({ file: AT, fn: 'static inline void tlb_flush(struct mmu_gather *tlb)', focus: {
    f: { has: 'tlbf_t flags = (tlb->freed_tables || tlb->unshared_tables) ?', refs: ['early-d2'] }, full: 'if (tlb->fullmm) {', rng: { has: '__flush_tlb_range(&vma, tlb->start, tlb->end, stride,', refs: ['early-d2'] } } })
.p('<code>freed_tables</code> 決定要不要連 walk cache 一起清。整個位址空間在銷毀（<code>fullmm</code>，行程 exit）時，只拆 PTE 不必清：ASID 要等下一次世代輪替清完 TLB 才會重用。')
.p('比較兩種順序：看「舊翻譯還能寫」和「配給別人」這兩段有沒有重疊。')
.fig({ type: 'timeline', id: 'early', title: '先釋放再失效，會寫到別人的頁',
  alt: '先釋放再失效：CPU1 的舊翻譯還在時，頁已經給了別人。先失效再釋放：舊翻譯消失後頁才給別人',
  width: 390, height: 346, legend: '不按比例。CPU0 做 munmap，CPU1 跑同一個行程的另一個 thread。上半是假設，沒有實測。',
  items: {
    h1: { shape: 'text', x: 12, y: 16, label: '假設先釋放', size: 15, anchor: 'start' },
    l1: { shape: 'text', x: 12, y: 46, label: 'CPU0', size: 14, anchor: 'start' },
    a1: { shape: 'bar', x: 72, y: 46, w: 72, h: 28, label: '清 PTE' },
    a2: { shape: 'bar', x: 146, y: 46, w: 72, h: 28, label: '釋放', tone: 'red' },
    a3: { shape: 'bar', x: 306, y: 46, w: 72, h: 28, label: '失效', tone: 'accent' },
    l2: { shape: 'text', x: 12, y: 82, label: 'CPU1', size: 14, anchor: 'start' },
    b1: { shape: 'bar', x: 72, y: 82, w: 270, h: 28, label: '舊翻譯還能寫這頁', tone: 'warn' },
    l3: { shape: 'text', x: 12, y: 118, label: '這頁', size: 14, anchor: 'start' },
    c1: { shape: 'bar', x: 72, y: 118, w: 144, h: 28, label: '還是我的' },
    c2: { shape: 'bar', x: 218, y: 118, w: 160, h: 28, label: '配給別人了', tone: 'red' },
    w: { shape: 'text', x: 298, y: 148, label: '寫到別人的頁', size: 14, tone: 'red' },
    h2: { shape: 'text', x: 12, y: 190, label: '實際：先失效', size: 15, anchor: 'start' },
    l4: { shape: 'text', x: 12, y: 220, label: 'CPU0', size: 14, anchor: 'start' },
    d1: { shape: 'bar', x: 72, y: 220, w: 72, h: 28, label: '清 PTE' },
    d2: { shape: 'bar', x: 146, y: 220, w: 72, h: 28, label: '失效', tone: 'accent' },
    d3: { shape: 'bar', x: 220, y: 220, w: 72, h: 28, label: '釋放', tone: 'ok' },
    l5: { shape: 'text', x: 12, y: 256, label: 'CPU1', size: 14, anchor: 'start' },
    e1: { shape: 'bar', x: 72, y: 256, w: 144, h: 28, label: '舊翻譯還能寫', tone: 'warn' },
    e2: { shape: 'bar', x: 218, y: 256, w: 160, h: 28, label: '寫入會 fault', tone: 'mute' },
    l6: { shape: 'text', x: 12, y: 292, label: '這頁', size: 14, anchor: 'start' },
    f1: { shape: 'bar', x: 72, y: 292, w: 218, h: 28, label: '還是我的' },
    f2: { shape: 'bar', x: 292, y: 292, w: 86, h: 28, label: '給別人', tone: 'ok' },
    n: { shape: 'text', x: 378, y: 324, label: '舊翻譯消失後，頁才給別人', size: 14, anchor: 'end', tone: 'ok' } },
  edges: {}, hot: ['w'] })
.p('先失效，兩段就不重疊：頁交出去時，已經沒有 CPU 能透過舊翻譯碰到它。')
.conclude('<b>手法：把「可以重用」這一步延到「確定沒人看得到」之後</b>，和 RCU 是同一個想法。', { proof: '順序由 <code>include/asm-generic/tlb.h</code> 的註解和 <code>tlb_finish_mmu()</code> 的呼叫順序決定。未確認（沒有做出錯誤順序的反例）：在 B2 上改掉順序會被 KASAN 抓到什麼。', cite: [GT, 'That is, we must never free a page before we have ensured there are no live'] })

.section('回收時把等待合併成一次', {
  goal: '一次回收幾十頁，只付一次「等所有 CPU」的成本。',
  problem: '回收逐頁呼叫 <code>try_to_unmap()</code>。每頁各做一次 <code>dsb ish</code>，等待疊加。' })
.p('<code>shrink_folio_list()</code> 傳 <code>TTU_BATCH_FLUSH</code>。arm64 的作法很直接：每頁照樣廣播 TLBI，但<b>不等</b>；最後一個 <code>dsb</code> 把前面全部等掉：')
.code({ file: T, fn: 'static inline void arch_tlbbatch_add_pending(struct arch_tlbflush_unmap_batch *batch,', focus: { n: { has: 'TLBF_NOWALKCACHE | TLBF_NOSYNC);', refs: ['bt-b1'] } } })
.code({ file: T, fn: 'static inline void arch_tlbbatch_flush(struct arch_tlbflush_unmap_batch *batch)', focus: { s: { has: '__tlbi_sync_s1ish_batch();', refs: ['bt-x'] } } })
.p('在等到之前，PTE 已經清了、舊翻譯可能還活著。kernel 怎麼保證這段窗口安全？兩條規則。第一，釋放頁之前一定先 <code>try_to_unmap_flush()</code>（<code>shrink_folio_list()</code> 裡每次 <code>free_unref_folios</code> 前都有）。第二，可能依賴「PTE 空了就沒人能存取」的路徑（<code>mprotect</code>、<code>munmap</code>）拿到 <code>ptl</code> 後先問一句：')
.code({ file: R, fn: 'void flush_tlb_batched_pending(struct mm_struct *mm)', skip: C.comments(R, 'void flush_tlb_batched_pending(struct mm_struct *mm)', 'atomic_set(&mm->tlb_flush_batch_flushed, pending);', 796), focus: {
    cmp: { has: 'if (pending == flushed)', refs: ['bt-g'] }, fl: { has: 'flush_tlb_mm(mm);', refs: ['bt-g'] } } })
.p('看「等」出現幾次，以及等完之前哪一段還不安全：')
.fig({ type: 'timeline', id: 'bt', title: '三頁各自廣播，最後只等一次',
  alt: '逐頁做：廣播、等，重複三次。批次做：連續廣播三次，等一次，之後才釋放頁。等完之前插進來的 munmap 要自己先清一次',
  width: 390, height: 300, legend: '不按比例，沒有量時間，只畫乾淨的頁。廣播是 tlbi，等是 dsb ish。省略每次廣播前的清 PTE。',
  items: {
    h1: { shape: 'text', x: 12, y: 16, label: '假設每頁都等', size: 15, anchor: 'start' },
    a1: { shape: 'bar', x: 12, y: 46, w: 50, h: 28, label: '廣播', tone: 'accent' },
    w1: { shape: 'bar', x: 64, y: 46, w: 50, h: 28, label: '等', tone: 'warn' },
    a2: { shape: 'bar', x: 116, y: 46, w: 50, h: 28, label: '廣播', tone: 'accent' },
    w2: { shape: 'bar', x: 168, y: 46, w: 50, h: 28, label: '等', tone: 'warn' },
    a3: { shape: 'bar', x: 220, y: 46, w: 50, h: 28, label: '廣播', tone: 'accent' },
    w3: { shape: 'bar', x: 272, y: 46, w: 50, h: 28, label: '等', tone: 'warn' },
    f1: { shape: 'bar', x: 324, y: 46, w: 54, h: 28, label: '釋放', tone: 'ok' },
    h2: { shape: 'text', x: 12, y: 100, label: '實際：最後等一次', size: 15, anchor: 'start' },
    b1: { shape: 'bar', x: 12, y: 130, w: 50, h: 28, label: '廣播', tone: 'accent' },
    b2: { shape: 'bar', x: 64, y: 130, w: 50, h: 28, label: '廣播', tone: 'accent' },
    b3: { shape: 'bar', x: 116, y: 130, w: 50, h: 28, label: '廣播', tone: 'accent' },
    x: { shape: 'bar', x: 168, y: 130, w: 50, h: 28, label: '等', tone: 'warn' },
    f2: { shape: 'bar', x: 220, y: 130, w: 54, h: 28, label: '釋放', tone: 'ok' },
    l: { shape: 'text', x: 12, y: 176, label: '這段時間，舊翻譯可能還在', size: 14, anchor: 'start' },
    win: { shape: 'bar', x: 12, y: 205, w: 206, h: 28, label: '還不能當作安全', tone: 'red' },
    l2: { shape: 'text', x: 12, y: 244, label: '這時另一個 thread 做 munmap：不等批次', size: 14, anchor: 'start' },
    g: { shape: 'bar', x: 64, y: 273, w: 116, h: 28, label: '自己先清 TLB', tone: 'accent' } },
  edges: {}, hot: ['x', 'win', 'g'] })
.p('三頁共用一次等待。代價是中間那段窗口：這時插進來的 <code>munmap</code> 不能相信空的 PTE，要自己先清一次。')
.p('<code>mm-&gt;tlb_flush_batch_pending</code> 和 <code>_flushed</code> 兩個計數器，只在兩者不等時才多做一次 <code>flush_tlb_mm</code>。')
.aside('<p>髒頁多一步：寫回開始前要先 <code>try_to_unmap_flush_dirty()</code>，否則舊的可寫翻譯可能在 I/O 進行時改內容。所以髒頁多半每頁就等一次，省不到批次的好處。</p>', { kind: 'deep' })
.conclude('<b>手法：把「發出」和「等完成」拆開，多個操作共用一次等待</b>；同時明確列出誰必須在窗口內強制同步。', { proof: '依據是原始碼：<code>arch_tlbbatch_add_pending()</code> 帶 <code>TLBF_NOSYNC</code>，<code>dsb</code> 在 <code>arch_tlbbatch_flush()</code>。實際合併了幾次未確認：在實機用 PMU，或在 QEMU 對這兩個位置計數 TLBI 和 DSB。', cite: [R, 'Reclaim unmaps pages under the PTL but do not flush the TLB prior to'] })

.verify('<p><code>tools/vm.sh apps/ch12-lab/run.sh tlb rmap</code>、<code>verify/run.sh ch12-tlbi-b1 ch12-fault-b1</code>。QEMU 是軟體模擬，這裡不量任何時間。改 page table 的程式守一條規則：<b>頁被重用之前，所有能看到舊 PTE 的 TLB 都要失效完成。</b></p>')
.emit();
