'use strict';
const C = require('./common.js');
const P = C.P; const r = C.r;
const F = 'arch/arm64/mm/fault.c';
const EC = 'arch/arm64/kernel/entry-common.c';
const ML = 'mm/mmap_lock.c';
const M = 'mm/memory.c';
const DOC = 'Documentation/mm/process_addrs.rst';
// 補圖用的小工具
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (y, label, o = {}) => T(12, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const bar = (x, y, w, label, tone, h = 28) => ({ shape: 'bar', x, y, w, h, label, tone });
const E = (from, to) => ({ from, to });

P.chapter({ series: C.series, n: 2 })
.recall('上回說到，<code>mmap</code> 只在 <code>mm_mt</code> 裡記一筆 VMA，page table 還是空的。改 VMA 的人要拿 mmap 寫鎖，再對那個 VMA 上寫鎖。')

.section('把硬體例外變成一次 C 呼叫', {
  goal: '存取失敗時，kernel 拿到「哪個位址、什麼原因」，並走到對的處理函式。',
  problem: 'CPU 只知道「這次翻譯失敗」。它不知道 VMA。kernel 需要兩個資訊：出事的位址，和失敗的種類（沒有翻譯、權限不對、其他）。' })
.p('arm64 把位址放在暫存器 <code>FAR_EL1</code>，原因放在 <code>ESR_EL1</code>。從 user mode 進來的資料存取失敗走 <code>el0_da()</code>（例外向量那一段在 Ch5 講過）：')
.code({ file: EC, fn: 'static void noinstr el0_da(struct pt_regs *regs, unsigned long esr)', focus: {
    far: { has: 'unsigned long far = read_sysreg(far_el1);', refs: ['e-far'] }, irq: 'local_daif_restore(DAIF_PROCCTX);', go: { has: 'do_mem_abort(far, esr, regs);', refs: ['e-tbl'] } } })
.p('先讀 <code>FAR_EL1</code>，再打開中斷。順序不能反：中斷處理裡如果又發生例外，暫存器會被蓋掉。接著依 <code>ESR</code> 裡的狀態碼查一張表：')
.code({ file: F, fn: 'void do_mem_abort(unsigned long far, unsigned long esr, struct pt_regs *regs)', focus: {
    inf: { has: 'const struct fault_info *inf = esr_to_fault_info(esr);', refs: ['e-tbl'] }, fn: { has: 'if (!inf->fn(far, esr, regs))', refs: ['e-tbl'] }, die: 'die_kernel_fault(inf->name, addr, esr, regs);' } })
.p('表裡跟缺頁有關的兩種：translation fault 呼叫 <code>do_translation_fault()</code>，access flag 和 permission fault 呼叫 <code>do_page_fault()</code>。前者只多做一件事：')
.code({ file: F, fn: 'static int __kprobes do_translation_fault(unsigned long far,', focus: { u: { has: 'if (is_ttbr0_addr(addr))', refs: ['e-pf'] }, k: 'do_bad_area(far, esr, regs);' } })
.p('使用者位址（走 <code>TTBR0</code> 的低半部）才進缺頁處理。kernel 位址的翻譯失敗不是缺頁，直接當錯誤處理。')
.fig({ type: 'flow', id: 'entry', nodes: [
    { id: 'e-far', label: 'FAR_EL1 / ESR_EL1', sub: '位址、原因', col: 1, row: 1, kind: 'hw' },
    { id: 'e-tbl', label: 'fault_info[]', sub: '依狀態碼分派', col: 2, row: 1, kind: 'mem' },
    { id: 'e-pf', label: 'do_page_fault', sub: '查 VMA、補頁', col: 2, row: 2, kind: 'code' },
    { id: 'e-bad', label: 'do_bad_area', sub: '訊號或 oops', col: 3, row: 1, kind: 'bad' } ],
  edges: [ { from: 'e-far', to: 'e-tbl', kind: 'call' }, { from: 'e-tbl', to: 'e-pf', kind: 'call', label: '使用者位址' }, { from: 'e-tbl', to: 'e-bad', kind: 'drop', label: '其他' } ] })
.conclude('缺頁的入口只做分派。判斷合不合法是下一步。', { proof: 'B1 上 comm 為 <code>init</code> 的第一次 fault 是 <code>EC=0x25 FSC=0x4 WnR=1</code>：kernel 模式的資料存取、level 0 translation fault、寫入（<code>ch12-fault-b1</code>）。' })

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
.aside('<p>kernel 自己的程式讀寫使用者記憶體（<code>copy_from_user</code> 那一類）也會缺頁，這是合法的。<code>do_page_fault()</code> 擋的是另一種：kernel 在 uaccess 函式之外碰使用者位址而觸發 permission fault，直接 <code>die</code>（訊息是 <code>access to user memory outside uaccess routines</code>）。</p>', { kind: 'deep' })
.conclude('<b>手法：把硬體的錯誤碼轉成和資料結構同一套詞彙，再比一次位元。</b>', { proof: '<code>si_code</code> 實測：寫唯讀頁 2，讀洞 1。', cite: [F, 'if (!(vma->vm_flags & vm_flags)) {', 703] })

.section('只鎖住出事的那一段', {
  goal: '多數使用者缺頁完全不碰 <code>mmap_lock</code>。',
  problem: '一個行程常有幾十到幾百個 thread。課本的做法是缺頁時拿整個位址空間的讀鎖。讀鎖雖然可並行，但每次取放都在改同一個計數器，多核下會互相彈 cache line。而且只要有人等寫鎖，後面的讀者全部排隊。' })
.p('先看換成每個 VMA 一把鎖以後，誰還要等。比較上下兩半的 B：')
.fig({ type: 'timeline', id: 'par', title: '只有碰到同一個 VMA 的人才要等', alt: '只有一把大鎖時，別的 thread 缺頁要等改 VMA 的人做完；每個 VMA 另有一把鎖時，碰別的 VMA 的缺頁直接完成，只有碰正在改的 VMA 才等',
  width: 390, height: 306, legend: '不按比例。A、B、C 是同一個行程的三個 thread，X、Y 是兩個 VMA。假設補頁時下層沒有要求重試。',
  items: { h1: L(16, '假設只有 mmap_lock 一把鎖', { size: 15 }), la: L(46, 'A'), a1: bar(40, 46, 210, '改 X，拿著 mmap 寫鎖', 'accent'), lb: L(84, 'B'), b1: bar(90, 84, 160, '缺頁在 Y：等', 'red'), b2: bar(252, 84, 80, '補頁', 'ok'),
    h2: L(140, '實際：每個 VMA 另有一把鎖', { size: 15 }), lc: L(170, 'A'), c1: bar(40, 170, 210, '拿 mmap 寫鎖，再鎖 X', 'accent'), ld: L(208, 'B'), d1: bar(90, 208, 80, '補頁', 'ok'), dt: T(180, 208, '缺頁在 Y：不用等', { anchor: 'start', tone: 'ok' }),
    le: L(246, 'C'), e1: bar(90, 246, 160, '缺頁在 X：等', 'red'), e2: bar(252, 246, 80, '補頁', 'ok'), n: L(286, 'C 鎖不到 X，改去排 mmap_lock。') },
  edges: {}, hot: ['b1', 'd1'] })
.p('A 改的是 X，所以碰 Y 的 B 不用等。下面看程式怎麼做到。')
.p('來自 user mode 的 fault 先走捷徑（kernel 模式的直接跳到後面的慢路徑）：')
.code({ file: F, fn: 'static int __kprobes do_page_fault(unsigned long far, unsigned long esr,', from: 'if (!(mm_flags & FAULT_FLAG_USER))', to: 'goto done;',
  skip: [['if (is_invalid_gcs_access(vma, esr)) {', 'goto bad_area;', 696, 701], ['if (fault_from_pkey(vma, mm_flags)) {', 'goto bad_area;', 711, 717]],
  title: 'do_page_fault()（節錄：per-VMA lock 路徑）', focus: {
    k: 'goto lock_mmap;', lk: { has: 'vma = lock_vma_under_rcu(mm, addr);', refs: ['fp-try'] }, chk: { has: 'if (!(vma->vm_flags & vm_flags)) {', refs: ['fp-perm'] },
    h: { has: 'fault = handle_mm_fault(vma, addr, mm_flags | FAULT_FLAG_VMA_LOCK, regs);', refs: ['fp-fill'] }, rt: { has: 'if (!(fault & VM_FAULT_RETRY)) {', refs: ['fp-s5'] } } })
.p('<code>FAULT_FLAG_VMA_LOCK</code> 告訴後面的每一層：「你現在只握著一個 VMA 的讀鎖」。下層遇到只靠這把鎖做不到的事，就放鎖回傳 <code>VM_FAULT_RETRY</code>。查鎖本身長這樣：')
.code({ file: ML, fn: 'struct vm_area_struct *lock_vma_under_rcu(struct mm_struct *mm,', from: 'rcu_read_lock();', to: 'return vma;', toNear: 364,
  skip: C.comments(ML, 'rcu_read_lock();', 'return vma;', 330), title: 'lock_vma_under_rcu()（節錄）', focus: {
    rcu: { has: 'rcu_read_lock();', refs: ['fp-try'] }, walk: { has: 'vma = mas_walk(&mas);', refs: ['fp-try'] }, get: { has: 'vma = vma_start_read(mm, vma);', refs: ['fp-lock'] }, again: 'goto retry;', range: { has: 'if (unlikely(address < vma->vm_start || address >= vma->vm_end)) {', refs: ['fp-rng'] } } })
.p('三步：在 RCU 保護下走 maple tree；對找到的 VMA 嘗試上讀鎖；<b>上鎖後重新檢查位址範圍</b>。第三步不能省。查到和鎖到之間，這個 VMA 可能被縮小過。')
.p('把整條快路徑畫在一起。看右邊：每一步不成時，去哪裡？')
.fig({ type: 'tree', id: 'fp', title: '快路徑有四個地方會退回大鎖', alt: '查 VMA、鎖 VMA、確認範圍、補頁，這四步不成就退回拿 mmap_lock；權限不符則直接送訊號，不退回',
  width: 390, height: 388, legend: '大鎖是 mmap_lock。只畫 user mode 的缺頁，另外兩種權限檢查沒有畫。鎖的時候發現 VMA 已被拆下，會先自己重查，不算退回。',
  items: { try: B(100, 34, 176, 48, '找出 VMA', { sub: 'RCU 下查 maple tree' }), lock: B(100, 114, 176, 48, '鎖這一個 VMA'), rng: B(100, 194, 176, 48, '位址還在範圍內？'), perm: B(100, 274, 176, 48, '權限夠嗎？'), fill: B(100, 354, 176, 48, '補頁', { sub: '做完就結束', tone: 'ok' }),
    s1: B(318, 34, 124, 48, '退回大鎖', { sub: '查不到', tone: 'warn' }), s2: B(318, 114, 124, 48, '退回大鎖', { sub: '鎖不到', tone: 'warn' }), s3: B(318, 194, 124, 48, '退回大鎖', { sub: '範圍變了', tone: 'warn' }), s4: B(318, 274, 124, 48, '送 SIGSEGV', { sub: '不退回', tone: 'red' }), s5: B(318, 354, 124, 48, '退回大鎖', { sub: '下層要求重試', tone: 'warn' }) },
  edges: { a: E('try', 'lock'), b: E('lock', 'rng'), c: E('rng', 'perm'), d: E('perm', 'fill'), x1: E('try', 's1'), x2: E('lock', 's2'), x3: E('rng', 's3'), x4: E('perm', 's4'), x5: E('fill', 's5') }, hot: ['s1', 's2', 's3', 's5'] })
.p('快路徑做不到時不硬撐，退回大鎖再從頭查一次 VMA。只有確定權限不符時才直接送訊號。')
.p('用 function tracer 抓一次匿名頁寫入，整條路上沒有出現 <code>lock_mm_and_find_vma</code>：')
.p('<pre>ch12 path anon write : lock_vma_under_rcu vma_alloc_folio_noprof folio_add_new_anon_rmap</pre>')
.conclude('<b>手法：把一把大鎖拆成每個物件一把，查找改用 RCU，拿到鎖後重新驗證。</b>', { proof: 'B1 上 comm 為 <code>init</code> 的前 40 次 fault，超過 30 次帶著 <code>FAULT_FLAG_VMA_LOCK</code>，沒有一次帶著 <code>FAULT_FLAG_TRIED</code>（<code>ch12-fault-b1</code>）。這不代表沒有重試過：快路徑放鎖重來時，不是 major fault 就不設這個旗標。', cite: [DOC, 'This tries to'] })

.section('讓讀鎖只是一個計數器加一次比較', {
  goal: '讀者上鎖不睡覺；寫者能可靠地趕走讀者。',
  problem: 'VMA 鎖要很便宜，因為每次缺頁都拿。同時第 1 回的寫鎖只是「抄一個序號」，讀者得看得出來，寫者也得等正在讀的人做完。' })
.p('先記住大方向：寫者先用旗標擋住新讀者，等舊讀者走光，之後改用序號擋人。所以讀者加完計數，還要再比一次序號。')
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
  title: '__vma_start_exclude_readers()（節錄）', focus: { flag: { has: 'if (!refcount_add_not_zero(VM_REFCNT_EXCLUDE_READERS_FLAG, &vma->vm_refcnt)) {', refs: ['q-2', 'door-sg'] }, wait: 'err = rcuwait_wait_event(&vma->vm_mm->vma_writer_wait,' } })
.p('把兩邊放在一起看。圖裡的「總號」是第 1 回那個整個位址空間共用的序號，「記著」的是這個 VMA 的 <code>vm_lock_seq</code>。注意旗標拿掉以後，是什麼擋住讀者 C：')
.fig({ type: 'anim', id: 'door', title: '寫者先用旗標擋人，等舊讀者走，再換成號碼擋人', alt: '寫者掛上旗標讓新讀者進不來，等舊讀者離開後抄下總號，拿掉旗標；之後的讀者加了計數才發現號碼相等，退出',
  width: 390, height: 300, legend: '號碼是舉例，計數裡平常就有的 1 沒有算成讀者。第一個 return 是 VMA 已被拆下的情況。程式碼節錄自 3 個函式，有省略。',
  code: { cite: 'mm/mmap_lock.c',
    lines: ['if (!refcount_add_not_zero(…FLAG, …)) { // 寫者', '    return 0;', 'err = rcuwait_wait_event(…);', 'WRITE_ONCE(vma->vm_lock_seq, mm_lock_seq);', '__vma_end_exclude_readers(&ves);',
      'if (!…limited_acquire(…)) { // 讀者', '    goto err;', 'if (…is_write_locked(vma_seq, mm_seq)) {', '    vma_refcount_put(vma);', '    goto err;'],
    src: ['if (!refcount_add_not_zero(VM_REFCNT_EXCLUDE_READERS_FLAG, &vma->vm_refcnt)) {', null,
      ['err = rcuwait_wait_event(&vma->vm_mm->vma_writer_wait,', 'refcount_read(&vma->vm_refcnt) == tgt_refcnt,', 'ves->state);'], null, null,
      ['if (unlikely(!__refcount_inc_not_zero_limited_acquire(&vma->vm_refcnt, &oldcnt,', 'VM_REFCNT_LIMIT))) {'], null,
      'if (unlikely(vma_seqcount_is_write_locked(vma_seq, mm_seq))) {', null, null] },
  items: { w: B(76, 34, 128, 48, '寫者', { sub: '要改這個 VMA', tone: 'accent' }), mm: B(314, 34, 128, 48, '總號 7', { tone: 'warn' }),
    fr: B(195, 158, 366, 124), lt: T(24, 114, '這個 VMA', { anchor: 'start' }), sg: T(366, 114, '沒有擋人', { anchor: 'end' }),
    cnt: B(105, 172, 150, 56, '讀者 1 人'), seq: B(287, 172, 150, 56, '記著 5'),
    A: B(105, 266, 150, 48, '讀者 A', { sub: '正在用', tone: 'ok' }), N: B(287, 266, 150, 48, '讀者 B', { sub: '進不來', tone: 'red' }) },
  edges: {}, hidden: ['N'],
  steps: [
    { say: '讀者 A 正在用這個 VMA。寫者已經拿到 mmap 寫鎖，總號是 7。它還要等 A 離開才能改。' },
    { say: '寫者先在計數上加一個大旗標，再睡著等。從現在起，新讀者加不了計數。', line: 0, set: { sg: { label: '旗標：不收新讀者', tone: 'red' }, w: { sub: '睡著等' } }, hot: ['sg'] },
    { say: '讀者 B 想加計數。旗標讓計數超過上限，加不上去，只好改走 mmap_lock。讀者只會變少，寫者不會一直等下去。', line: 5, show: ['N'], hot: ['N', 'sg'] },
    { say: 'A 用完，把計數減掉。它是最後一個讀者，所以叫醒寫者。', line: 2, hide: ['N'], set: { A: { tone: 'mute', sub: '離開了' }, cnt: { label: '讀者 0 人' }, w: { sub: '醒了' } }, hot: ['A', 'cnt'] },
    { say: '寫者把總號 7 抄進 VMA。兩個號碼相等，表示鎖住。', line: 3, set: { seq: { label: '記著 7', tone: 'warn' } }, hot: ['seq', 'mm'] },
    { say: '旗標可以拿掉了。接下來靠號碼擋人，寫者開始改 VMA。', line: 4, set: { sg: { label: '號碼相等：鎖住', tone: 'warn' }, w: { sub: '正在改' } }, hot: ['sg'] },
    { say: '讀者 C 在還記著 5 時比過一次，以為沒鎖。現在加完計數再比，相等，就減回去，改走 mmap_lock。', line: 7, show: ['N'], set: { N: { label: '讀者 C', sub: '加完才發現' }, cnt: { label: '讀者 1 → 0' } }, hot: ['N', 'cnt', 'seq'] },
    { say: '寫者放掉 mmap 寫鎖，總號變成 8。VMA 記著的 7 對不上，讀者又可以進來。', hide: ['N'], set: { mm: { label: '總號 8', tone: 'plain' }, w: { sub: '改完了', tone: 'mute' }, sg: { label: '沒有鎖住', tone: 'ok' }, seq: { tone: 'plain' }, cnt: { label: '讀者 0 人' } }, hot: ['mm', 'sg'] } ] })
.p('加計數之前的那次比較只是省事。真正擋住 C 的，是加完之後的這一次。')
.aside('<p>讀者可能「假失敗」：序號剛好撞上、或 VMA 正在換主人。原始碼註解寫得很清楚：允許偶爾誤報上鎖失敗（退回 <code>mmap_lock</code>），不允許誤報沒鎖。快路徑可以這樣設計，是因為後面永遠有一條正確的慢路徑。</p>', { kind: 'deep' })
.conclude('<b>手法：快路徑允許假失敗、不允許假成功</b>，正確性交給慢路徑。', { proof: '<code>vm_refcnt</code> 在 VMA 偏移 128，從新的一條 cache line 開始，和偏移 0 的 <code>vm_start</code> 不在同一條（<code>ch12-tlbi-b1</code>）。', cite: [ML, 'locked result is possible if vma gets reused and attached to a'] })

.section('做不到時退回大鎖', {
  goal: '快路徑處理不了的情況，仍然正確完成。',
  problem: '有些事只鎖一個 VMA 做不到：stack 要往下長（改 VMA 本身）、位址不在任何 VMA 裡、kernel 模式的存取、或某個下層函式需要 <code>mmap_lock</code>。' })
.code({ file: F, fn: 'static int __kprobes do_page_fault(unsigned long far, unsigned long esr,', from: 'vma = lock_mm_and_find_vma(mm, addr, regs);', to: 'mmap_read_unlock(mm);', toNear: 783,
  skip: [['if (!(vma->vm_flags & vm_flags)) {', 'fault = handle_mm_fault(vma, addr, mm_flags, regs);', 753, 767]],
  title: 'do_page_fault()（節錄：慢路徑）', focus: {
    lk: { has: 'vma = lock_mm_and_find_vma(mm, addr, regs);', refs: ['s-1'] }, none: 'si_code = SEGV_MAPERR;', done: { has: 'if (fault & VM_FAULT_COMPLETED)', refs: ['s-3'] }, rt: { has: 'if (fault & VM_FAULT_RETRY) {', refs: ['s-3'] } } })
.p('<code>VM_FAULT_RETRY</code> 的意思是「我放掉鎖了（多半是要等 I/O），你重來」。重來時要不要帶 <code>FAULT_FLAG_TRIED</code> 分兩種。快路徑退到慢路徑時，只有 <code>VM_FAULT_MAJOR</code>（真的做過 I/O）才帶。慢路徑自己 <code>goto retry</code> 時一定帶。下層看到它就不會無止境地再要求重試。<code>lock_mm_and_find_vma()</code> 多做一件事：stack 往下長。')
.code({ file: ML, fn: 'struct vm_area_struct *lock_mm_and_find_vma(struct mm_struct *mm,', from: 'vma = find_vma(mm, addr);', to: 'mmap_write_downgrade(mm);',
  skip: C.comments(ML, 'vma = find_vma(mm, addr);', 'mmap_write_downgrade(mm);', 646), title: 'lock_mm_and_find_vma()（節錄）', focus: {
    fv: { has: 'if (likely(vma && (vma->vm_start <= addr)))', refs: ['s-1'] }, gd: { has: 'if (!vma || !(vma->vm_flags & VM_GROWSDOWN)) {', refs: ['s-2'] }, up: 'if (!upgrade_mmap_lock_carefully(mm, regs))', ex: { has: 'if (expand_stack_locked(vma, addr))', refs: ['s-2'] }, dn: 'mmap_write_downgrade(mm);' } })
.p('<code>find_vma()</code> 回傳的是「<code>vm_end</code> 大於 addr 的第一個 VMA」，<b>不保證 addr 在裡面</b>。所以後面一定要比 <code>vm_start &lt;= addr</code>。這是寫 kernel code 的常見錯法。')
.p('看乙和丙：位址都在洞裡，<code>find_vma()</code> 還是會回傳一個 VMA。')
.fig({ type: 'tree', id: 'fv', title: 'find_vma 找的是「這裡或後面的第一個」', alt: '三個位址：甲在 VMA A 裡；乙在空洞裡，卻拿到後面的 VMA B；丙在 stack 下方的空洞，拿到 stack，可以往下長',
  width: 390, height: 268, legend: '位址由左往右變大，寬度不按比例。擴大 stack 另有大小上限和間隔檢查，沒有畫。',
  items: { l: L(16, '上排是位址空間，箭頭指向 find_vma 回傳的 VMA'), A: bar(12, 48, 90, 'VMA A', 'accent', 34), h1: bar(106, 48, 74, '洞', 'mute', 34), Bv: bar(184, 48, 66, 'VMA B', 'accent', 34), h2: bar(254, 48, 56, '洞', 'mute', 34), S: bar(314, 48, 64, 'stack', 'accent', 34),
    p: B(57, 134, 90, 48, '位址甲', { sub: '落在 A 裡' }), q: B(156, 134, 90, 48, '位址乙', { sub: '落在洞裡', tone: 'warn' }), s: B(282, 134, 90, 48, '位址丙', { sub: '落在洞裡', tone: 'warn' }),
    r1: B(57, 228, 96, 56, '在 A 裡', { sub: '可以用', tone: 'ok' }), r2: B(178, 228, 122, 56, '不在 B 裡', { sub: '普通 VMA：非法', tone: 'red' }), r3: B(316, 228, 128, 56, '不在 stack 裡', { sub: '可往下長：擴大', tone: 'ok' }) },
  edges: { a: E('p', 'A'), b: E('q', 'Bv'), c: E('s', 'S'), d: E('p', 'r1'), e: E('q', 'r2'), f: E('s', 'r3') }, hot: ['b', 'c'] })
.p('乙和丙都要比了起點，才知道位址不在回傳的 VMA 裡。接著看那個 VMA 能不能往下長，決定是非法還是擴大 stack。')
.p('整理三種會走到慢路徑的情況：')
.fig({ type: 'table', id: 'slow', cols: ['情況', '為什麼快路徑不行', '實測路徑'], rows: [
    { id: 's-1', cells: ['kernel 寫使用者緩衝區', '快路徑只收 FAULT_FLAG_USER', 'lock_mm_and_find_vma …'] },
    { id: 's-2', cells: ['stack 往下長', '位址在 vm_start 之下，RCU 查不到', 'lock_vma_under_rcu → lock_mm_and_find_vma …'] },
    { id: 's-3', cells: ['要等 I/O', '放鎖重試', 'VM_FAULT_RETRY'] } ] })
.p('<pre>ch12 path read() into new page  : lock_mm_and_find_vma vma_alloc_folio_noprof folio_add_new_anon_rmap\nch12 path stack growth          : lock_vma_under_rcu lock_mm_and_find_vma vma_alloc_folio_noprof folio_add_new_anon_rmap</pre>')
.p('下層要求重試的另一個例子：檔案系統的 <code>-&gt;fault</code> 沒有提供 <code>map_pages</code> 時，只握 VMA 鎖不准呼叫它。')
.code({ file: M, fn: 'static inline vm_fault_t vmf_can_call_fault(const struct vm_fault *vmf)', focus: { c: 'if (vma->vm_ops->map_pages || !(vmf->flags & FAULT_FLAG_VMA_LOCK))', r: 'return VM_FAULT_RETRY;' } })
.aside('<p>寫 driver 的 <code>-&gt;fault</code> 時的意思：你的函式可能在只有 VMA 讀鎖時被呼叫（有 <code>map_pages</code> 的情況）。不要假設握著 <code>mmap_lock</code>；需要確認時用 <code>assert_fault_locked(vmf)</code>：它依 <code>FAULT_FLAG_VMA_LOCK</code> 選擇檢查 VMA 鎖或 <code>mmap_lock</code>。不要自己固定寫其中一個，另一條路徑進來時會跳 WARN。</p>', { kind: 'deep' })
.conclude('<b>兩層協定：先試便宜的，任何一層都能放鎖回 <code>RETRY</code>，由最上層決定換哪把鎖重來。</b>', { proof: 'stack 往下長那次先呼叫 <code>lock_vma_under_rcu</code> 再呼叫 <code>lock_mm_and_find_vma</code>。', cite: ['include/linux/mm_types.h', 'FAULT_FLAG_TRIED', 1853] })

.verify('<p><code>tools/vm.sh apps/ch12-lab/run.sh path segv</code> 和 <code>verify/run.sh ch12-fault-b1</code>。三條路徑（快、慢、快轉慢）和 <code>SEGV_MAPERR</code>、<code>SEGV_ACCERR</code> 都有實測。function tracer 只看得到沒有被 inline 的函式，列出的不是完整呼叫鏈。</p>')
.next('VMA 找到了、鎖拿好了、權限也對。<code>handle_mm_fault()</code> 接手。下回看它怎麼判斷缺的是哪一種頁。')
.emit();
