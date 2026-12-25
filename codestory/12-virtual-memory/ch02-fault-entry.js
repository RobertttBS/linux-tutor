'use strict';
const C = require('./common.js');
const P = C.P; const r = C.r;
const F = 'arch/arm64/mm/fault.c';
const EC = 'arch/arm64/kernel/entry-common.c';
const ML = 'mm/mmap_lock.c';
const M = 'mm/memory.c';
const DOC = 'Documentation/mm/process_addrs.rst';

P.chapter({ series: C.series, n: 2 })
.recall('上回說到，<code>mmap</code> 只在 <code>mm_mt</code> 裡記一筆 VMA，page table 還是空的。改 VMA 的人要拿 mmap 寫鎖，再對那個 VMA 上寫鎖。')

.section('把硬體例外變成一次 C 呼叫', {
  goal: '存取失敗時，核心拿到「哪個位址、什麼原因」，並走到對的處理函式。',
  problem: 'CPU 只知道「這次翻譯失敗」。它不知道 VMA。核心需要兩個資訊：出事的位址，和失敗的種類（沒有翻譯、權限不對、其他）。' })
.p('arm64 把位址放在暫存器 <code>FAR_EL1</code>，原因放在 <code>ESR_EL1</code>。從 user mode 進來的資料存取失敗走 <code>el0_da()</code>（例外向量那一段在 Ch5 講過）：')
.code({ file: EC, fn: 'static void noinstr el0_da(struct pt_regs *regs, unsigned long esr)', focus: {
    far: { has: 'unsigned long far = read_sysreg(far_el1);', refs: ['e-far'] }, irq: 'local_daif_restore(DAIF_PROCCTX);', go: { has: 'do_mem_abort(far, esr, regs);', refs: ['e-tbl'] } } })
.p('先讀 <code>FAR_EL1</code>，再打開中斷。順序不能反：中斷處理裡如果又發生例外，暫存器會被蓋掉。接著依 <code>ESR</code> 裡的狀態碼查一張表：')
.code({ file: F, fn: 'void do_mem_abort(unsigned long far, unsigned long esr, struct pt_regs *regs)', focus: {
    inf: { has: 'const struct fault_info *inf = esr_to_fault_info(esr);', refs: ['e-tbl'] }, fn: { has: 'if (!inf->fn(far, esr, regs))', refs: ['e-tbl'] }, die: 'die_kernel_fault(inf->name, addr, esr, regs);' } })
.p('表裡跟缺頁有關的兩種：translation fault 呼叫 <code>do_translation_fault()</code>，access flag 和 permission fault 呼叫 <code>do_page_fault()</code>。前者只多做一件事：')
.code({ file: F, fn: 'static int __kprobes do_translation_fault(unsigned long far,', focus: { u: { has: 'if (is_ttbr0_addr(addr))', refs: ['e-pf'] }, k: 'do_bad_area(far, esr, regs);' } })
.p('使用者位址（走 <code>TTBR0</code> 的低半部）才進缺頁處理。核心位址的翻譯失敗不是缺頁，直接當錯誤處理。')
.fig({ type: 'flow', id: 'entry', nodes: [
    { id: 'e-far', label: 'FAR_EL1 / ESR_EL1', sub: '位址、原因', col: 1, row: 1, kind: 'hw' },
    { id: 'e-tbl', label: 'fault_info[]', sub: '依狀態碼分派', col: 2, row: 1, kind: 'mem' },
    { id: 'e-pf', label: 'do_page_fault', sub: '查 VMA、補頁', col: 2, row: 2, kind: 'code' },
    { id: 'e-bad', label: 'do_bad_area', sub: '訊號或 oops', col: 3, row: 1, kind: 'bad' } ],
  edges: [ { from: 'e-far', to: 'e-tbl', kind: 'call' }, { from: 'e-tbl', to: 'e-pf', kind: 'call', label: '使用者位址' }, { from: 'e-tbl', to: 'e-bad', kind: 'drop', label: '其他' } ] })
.conclude('缺頁的入口只做分派。判斷合不合法是下一步。', { proof: 'B1 上 comm 為 <code>init</code> 的第一次 fault 是 <code>EC=0x25 FSC=0x4 WnR=1</code>：核心模式的資料存取、level 0 translation fault、寫入（<code>ch12-fault-b1</code>）。' })

.section('把原因翻譯成 VMA 要具備的權限', {
  goal: '得到一個遮罩：VMA 的 flags 和它沒有交集，就是非法存取。',
  problem: '同一個 fault 可能是正常缺頁，也可能是程式寫了唯讀區。要分辨，得把「這次想做什麼」換成 VMA 看得懂的話。' })
.code({ file: F, fn: 'static int __kprobes do_page_fault(unsigned long far, unsigned long esr,', from: 'if (user_mode(regs))', to: 'vm_flags |= VM_EXEC;',
  skip: C.comments(F, 'if (user_mode(regs))', 'vm_flags |= VM_EXEC;', 660), title: 'do_page_fault()（節錄：判斷存取種類）', focus: {
    u: { has: 'mm_flags |= FAULT_FLAG_USER;', refs: ['a-user'] }, x: { has: 'vm_flags = VM_EXEC;', refs: ['a-x'] }, w: { has: '} else if (is_write_abort(esr)) {', refs: ['a-w'] }, rd: { has: 'vm_flags = VM_READ;', refs: ['a-r'] } } })
.p('<code>mm_flags</code> 描述「這次 fault」，往下一路傳到補頁的程式。<code>vm_flags</code> 是「VMA 至少要有其中一個」。注意讀取的遮罩包含 <code>VM_WRITE</code>：可寫的區域一定可讀。')
.fig({ type: 'table', id: 'acc', cols: ['存取', 'VMA 要有', 'mm_flags 多帶'], rows: [
    { id: 'a-user', cells: ['來自 user mode', '—', 'FAULT_FLAG_USER'] },
    { id: 'a-x', cells: ['取指令', 'VM_EXEC', 'FAULT_FLAG_INSTRUCTION'] },
    { id: 'a-w', cells: ['寫入', 'VM_WRITE', 'FAULT_FLAG_WRITE'] },
    { id: 'a-r', cells: ['讀取', 'VM_READ 或 VM_WRITE（沒有 EPAN 時再加 VM_EXEC）', '—'] } ] })
.p('使用者程式違反時收到 <code>SIGSEGV</code>，<code>si_code</code> 說明原因。沒有任何 VMA 是 <code>SEGV_MAPERR</code>（1）。有 VMA 但權限不符是 <code>SEGV_ACCERR</code>（2）。硬體支援 protection key（arm64 的 POE）而 key 不允許時是 <code>SEGV_PKUERR</code>（4），本章沒有量它。前兩種實測：')
.p('<pre>ch12 segv read PROT_READ page          si_code=0      ← 合法，沒有訊號\nch12 segv write PROT_READ page         si_code=2\nch12 segv read unmapped hole           si_code=1</pre>')
.aside('<p>核心自己的程式讀寫使用者記憶體（<code>copy_from_user</code> 那一類）也會缺頁，這是合法的。<code>do_page_fault()</code> 擋的是另一種：核心在 uaccess 函式之外碰使用者位址而觸發 permission fault，直接 <code>die</code>（訊息是 <code>access to user memory outside uaccess routines</code>）。</p>', { kind: 'deep' })
.conclude('<b>手法：把硬體的錯誤碼轉成和資料結構同一套詞彙，再比一次位元。</b>', { proof: '<code>si_code</code> 實測：寫唯讀頁 2，讀洞 1。', cite: [F, 'if (!(vma->vm_flags & vm_flags)) {', 703] })

.section('只鎖住出事的那一段', {
  goal: '多數使用者缺頁完全不碰 <code>mmap_lock</code>。',
  problem: '一個行程常有幾十到幾百個執行緒。課本的做法是缺頁時拿整個位址空間的讀鎖。讀鎖雖然可並行，但每次取放都在改同一個計數器，多核下會互相彈 cache line。而且只要有人等寫鎖，後面的讀者全部排隊。' })
.p('來自 user mode 的 fault 先走捷徑（核心模式的直接跳到後面的慢路徑）：')
.code({ file: F, fn: 'static int __kprobes do_page_fault(unsigned long far, unsigned long esr,', from: 'if (!(mm_flags & FAULT_FLAG_USER))', to: 'goto done;',
  skip: [['if (is_invalid_gcs_access(vma, esr)) {', 'goto bad_area;', 696, 701], ['if (fault_from_pkey(vma, mm_flags)) {', 'goto bad_area;', 711, 717]],
  title: 'do_page_fault()（節錄：per-VMA lock 路徑）', focus: {
    k: 'goto lock_mmap;', lk: { has: 'vma = lock_vma_under_rcu(mm, addr);', refs: ['f-try'] }, chk: 'if (!(vma->vm_flags & vm_flags)) {',
    h: { has: 'fault = handle_mm_fault(vma, addr, mm_flags | FAULT_FLAG_VMA_LOCK, regs);', refs: ['f-fill'] }, rt: { has: 'if (!(fault & VM_FAULT_RETRY)) {', refs: ['f-ok'] } } })
.p('<code>FAULT_FLAG_VMA_LOCK</code> 告訴後面的每一層：「你現在只握著一個 VMA 的讀鎖」。下層遇到只靠這把鎖做不到的事，就放鎖回傳 <code>VM_FAULT_RETRY</code>。查鎖本身長這樣：')
.code({ file: ML, fn: 'struct vm_area_struct *lock_vma_under_rcu(struct mm_struct *mm,', from: 'rcu_read_lock();', to: 'return vma;', toNear: 364,
  skip: C.comments(ML, 'rcu_read_lock();', 'return vma;', 330), title: 'lock_vma_under_rcu()（節錄）', focus: {
    rcu: { has: 'rcu_read_lock();', refs: ['f-try'] }, walk: { has: 'vma = mas_walk(&mas);', refs: ['f-try'] }, get: { has: 'vma = vma_start_read(mm, vma);', refs: ['f-lock'] }, again: 'goto retry;', range: { has: 'if (unlikely(address < vma->vm_start || address >= vma->vm_end)) {', refs: ['f-chk'] } } })
.p('三步：在 RCU 保護下走 maple tree；對找到的 VMA 嘗試上讀鎖；<b>上鎖後重新檢查位址範圍</b>。第三步不能省。查到和鎖到之間，這個 VMA 可能被縮小過。')
.fig({ type: 'flow', id: 'fp', nodes: [
    { id: 'f-try', label: 'RCU 下查 maple tree', col: 1, row: 1, kind: 'code' }, { id: 'f-lock', label: '鎖這一個 VMA', col: 1, row: 2, kind: 'code' },
    { id: 'f-chk', label: '範圍、權限再確認', col: 1, row: 3, kind: 'note' }, { id: 'f-fill', label: 'handle_mm_fault', col: 1, row: 4, kind: 'code' },
    { id: 'f-ok', label: '完成', col: 1, row: 5, kind: 'ok' }, { id: 'f-slow', label: '退回 mmap_lock', sub: '查不到、鎖不到、RETRY', col: 2, row: 2, kind: 'bad' } ],
  edges: [ { from: 'f-try', to: 'f-lock', kind: 'pass' }, { from: 'f-lock', to: 'f-chk', kind: 'pass' }, { from: 'f-chk', to: 'f-fill', kind: 'pass' }, { from: 'f-fill', to: 'f-ok', kind: 'pass' }, { from: 'f-lock', to: 'f-slow', kind: 'drop' }, { from: 'f-fill', to: 'f-slow', kind: 'drop', label: 'RETRY' } ] })
.p('用 function tracer 抓一次匿名頁寫入，整條路上沒有出現 <code>lock_mm_and_find_vma</code>：')
.p('<pre>ch12 path anon write : lock_vma_under_rcu vma_alloc_folio_noprof folio_add_new_anon_rmap</pre>')
.conclude('<b>手法：把一把大鎖拆成每個物件一把，查找改用 RCU，拿到鎖後重新驗證。</b>', { proof: 'B1 上 comm 為 <code>init</code> 的前 40 次 fault，超過 30 次帶著 <code>FAULT_FLAG_VMA_LOCK</code>，沒有一次帶著 <code>FAULT_FLAG_TRIED</code>（<code>ch12-fault-b1</code>）。這不代表沒有重試過：快路徑放鎖重來時，不是 major fault 就不設這個旗標。', cite: [DOC, 'This tries to'] })

.section('讓讀鎖只是一個計數器加一次比較', {
  goal: '讀者上鎖不睡覺；寫者能可靠地趕走讀者。',
  problem: 'VMA 鎖要很便宜，因為每次缺頁都拿。同時第 1 回的寫鎖只是「抄一個序號」，讀者得看得出來，寫者也得等正在讀的人做完。' })
.p('讀鎖就是把 <code>vma-&gt;vm_refcnt</code> 加一，加之前和加之後各看一次序號：')
.code({ file: ML, fn: 'static struct vm_area_struct *vma_start_read(struct mm_struct *mm,', from: 'vma_seq = READ_ONCE(vma->vm_lock_seq);', to: 'return vma;', toNear: 298,
  skip: C.comments(ML, 'vma_seq = READ_ONCE(vma->vm_lock_seq);', 'return vma;', 248), title: 'vma_start_read()（節錄）', focus: {
    early: { has: 'if (vma_seqcount_is_write_locked(vma_seq, mm_seq)) {', refs: ['q-1'] }, inc: { has: 'if (unlikely(!__refcount_inc_not_zero_limited_acquire(&vma->vm_refcnt, &oldcnt,', refs: ['q-2'] }, mm: { has: 'if (unlikely(vma->vm_mm != mm))', refs: ['q-3'] },
    seq: { has: 'vma_seq = smp_load_acquire(&vma->vm_lock_seq);', refs: ['q-4'] }, put: 'vma_refcount_put(vma);' } })
.p('第一次比較只是省事：明顯被寫鎖住就別試了。真正的保證在加完計數<b>之後</b>的第二次比較。VMA 記憶體可能被釋放又重用（它用 <code>SLAB_TYPESAFE_BY_RCU</code> 這類 cache），所以還要確認 <code>vm_mm</code> 仍是自己的。')
.fig({ type: 'table', id: 'seq', cols: ['步驟', '檢查什麼', '失敗代表'], rows: [
    { id: 'q-1', cells: ['① 加計數前', '序號是否寫鎖中', '不用試了'] },
    { id: 'q-2', cells: ['② 加 refcount', '是否為 0 或被寫者標記', 'VMA 已拆下，或寫者在等'] },
    { id: 'q-3', cells: ['③', 'vm_mm 是否還是我的', '記憶體被別的行程重用了'] },
    { id: 'q-4', cells: ['④ 加計數後', '序號是否寫鎖中', '寫者先到，退出'], cls: 'hot' } ] })
.p('寫者那一邊，<code>__vma_start_write()</code> 先在 refcount 上加一個大旗標讓新讀者加不進來，再睡到舊讀者走光：')
.code({ file: ML, fn: 'static int __vma_start_exclude_readers(struct vma_exclude_readers_state *ves)', from: 'if (!refcount_add_not_zero(VM_REFCNT_EXCLUDE_READERS_FLAG, &vma->vm_refcnt)) {', to: 'ves->state);',
  title: '__vma_start_exclude_readers()（節錄）', focus: { flag: { has: 'if (!refcount_add_not_zero(VM_REFCNT_EXCLUDE_READERS_FLAG, &vma->vm_refcnt)) {', refs: ['q-2'] }, wait: 'err = rcuwait_wait_event(&vma->vm_mm->vma_writer_wait,' } })
.aside('<p>讀者可能「假失敗」：序號剛好撞上、或 VMA 正在換主人。原始碼註解寫得很清楚：允許偶爾誤報上鎖失敗（退回 <code>mmap_lock</code>），不允許誤報沒鎖。快路徑可以這樣設計，是因為後面永遠有一條正確的慢路徑。</p>', { kind: 'deep' })
.conclude('<b>手法：快路徑允許假失敗、不允許假成功</b>，正確性交給慢路徑。', { proof: '<code>vm_refcnt</code> 在 VMA 偏移 128，自己佔一條 cache line；<code>vm_start</code> 在偏移 0（<code>ch12-tlbi-b1</code>）。', cite: [ML, 'locked result is possible if vma gets reused and attached to a'] })

.section('做不到時退回大鎖', {
  goal: '快路徑處理不了的情況，仍然正確完成。',
  problem: '有些事只鎖一個 VMA 做不到：堆疊要往下長（改 VMA 本身）、位址不在任何 VMA 裡、核心模式的存取、或某個下層函式需要 <code>mmap_lock</code>。' })
.code({ file: F, fn: 'static int __kprobes do_page_fault(unsigned long far, unsigned long esr,', from: 'vma = lock_mm_and_find_vma(mm, addr, regs);', to: 'mmap_read_unlock(mm);', toNear: 783,
  skip: [['if (!(vma->vm_flags & vm_flags)) {', 'fault = handle_mm_fault(vma, addr, mm_flags, regs);', 753, 767]],
  title: 'do_page_fault()（節錄：慢路徑）', focus: {
    lk: { has: 'vma = lock_mm_and_find_vma(mm, addr, regs);', refs: ['s-1'] }, none: 'si_code = SEGV_MAPERR;', done: { has: 'if (fault & VM_FAULT_COMPLETED)', refs: ['s-3'] }, rt: { has: 'if (fault & VM_FAULT_RETRY) {', refs: ['s-3'] } } })
.p('<code>VM_FAULT_RETRY</code> 的意思是「我放掉鎖了（多半是要等 I/O），你重來」。重來時要不要帶 <code>FAULT_FLAG_TRIED</code> 分兩種。快路徑退到慢路徑時，只有 <code>VM_FAULT_MAJOR</code>（真的做過 I/O）才帶。慢路徑自己 <code>goto retry</code> 時一定帶。下層看到它就不會無止境地再要求重試。<code>lock_mm_and_find_vma()</code> 多做一件事：堆疊往下長。')
.code({ file: ML, fn: 'struct vm_area_struct *lock_mm_and_find_vma(struct mm_struct *mm,', from: 'vma = find_vma(mm, addr);', to: 'mmap_write_downgrade(mm);',
  skip: C.comments(ML, 'vma = find_vma(mm, addr);', 'mmap_write_downgrade(mm);', 646), title: 'lock_mm_and_find_vma()（節錄）', focus: {
    fv: { has: 'if (likely(vma && (vma->vm_start <= addr)))', refs: ['s-1'] }, gd: { has: 'if (!vma || !(vma->vm_flags & VM_GROWSDOWN)) {', refs: ['s-2'] }, up: 'if (!upgrade_mmap_lock_carefully(mm, regs))', ex: { has: 'if (expand_stack_locked(vma, addr))', refs: ['s-2'] }, dn: 'mmap_write_downgrade(mm);' } })
.p('<code>find_vma()</code> 回傳的是「<code>vm_end</code> 大於 addr 的第一個 VMA」，<b>不保證 addr 在裡面</b>。所以後面一定要比 <code>vm_start &lt;= addr</code>。這是寫 kernel code 的常見錯法。')
.fig({ type: 'table', id: 'slow', cols: ['情況', '為什麼快路徑不行', '實測路徑'], rows: [
    { id: 's-1', cells: ['核心寫使用者緩衝區', '快路徑只收 FAULT_FLAG_USER', 'lock_mm_and_find_vma …'] },
    { id: 's-2', cells: ['堆疊往下長', '位址在 vm_start 之下，RCU 查不到', 'lock_vma_under_rcu → lock_mm_and_find_vma …'] },
    { id: 's-3', cells: ['要等 I/O', '放鎖重試', 'VM_FAULT_RETRY'] } ] })
.p('<pre>ch12 path read() into new page  : lock_mm_and_find_vma vma_alloc_folio_noprof folio_add_new_anon_rmap\nch12 path stack growth          : lock_vma_under_rcu lock_mm_and_find_vma vma_alloc_folio_noprof folio_add_new_anon_rmap</pre>')
.p('下層要求重試的另一個例子：檔案系統的 <code>-&gt;fault</code> 沒有提供 <code>map_pages</code> 時，只握 VMA 鎖不准呼叫它。')
.code({ file: M, fn: 'static inline vm_fault_t vmf_can_call_fault(const struct vm_fault *vmf)', focus: { c: 'if (vma->vm_ops->map_pages || !(vmf->flags & FAULT_FLAG_VMA_LOCK))', r: 'return VM_FAULT_RETRY;' } })
.aside('<p>寫 driver 的 <code>-&gt;fault</code> 時的意思：你的函式可能在只有 VMA 讀鎖時被呼叫（有 <code>map_pages</code> 的情況）。不要假設握著 <code>mmap_lock</code>；需要確認時用 <code>assert_fault_locked(vmf)</code>：它依 <code>FAULT_FLAG_VMA_LOCK</code> 選擇檢查 VMA 鎖或 <code>mmap_lock</code>。不要自己固定寫其中一個，另一條路徑進來時會跳 WARN。</p>', { kind: 'deep' })
.conclude('<b>兩層協定：先試便宜的，任何一層都能放鎖回 <code>RETRY</code>，由最上層決定換哪把鎖重來。</b>', { proof: '堆疊往下長那次先呼叫 <code>lock_vma_under_rcu</code> 再呼叫 <code>lock_mm_and_find_vma</code>。', cite: ['include/linux/mm_types.h', 'FAULT_FLAG_TRIED', 1853] })

.verify('<p><code>tools/vm.sh apps/ch12-lab/run.sh path segv</code> 和 <code>verify/run.sh ch12-fault-b1</code>。三條路徑（快、慢、快轉慢）和 <code>SEGV_MAPERR</code>、<code>SEGV_ACCERR</code> 都有實測。function tracer 只看得到沒有被 inline 的函式，列出的不是完整呼叫鏈。</p>')
.next('VMA 找到了、鎖拿好了、權限也對。<code>handle_mm_fault()</code> 接手。下回看它怎麼判斷缺的是哪一種頁。')
.emit();
