'use strict';
const { P, r, series } = require('./common.js');
const C = 'arch/arm64/kernel/entry-common.c';
const SC = 'arch/arm64/kernel/syscall.c';

P.chapter({ series, n: 2 })
.recall('上回看到：硬體只記下 pc、狀態和原因，向量入口把 user 的暫存器存成 <code>pt_regs</code>，放在 kernel stack 頂端。現在 CPU 在 C 函式裡，<code>x0</code> 指向那份 <code>pt_regs</code>，中斷仍是遮住的。')

.section('找出這次進來的原因', {
  goal: '同一個 sync 入口收到的各種例外，分到各自的處理函式。',
  problem: 'user 來的 sync 例外不只系統呼叫：page fault、第一次用 SVE 指令、不合法指令、breakpoint 全走同一格向量。向量表只分到「sync」，細分要靠另一個資訊。' })
.p('硬體把原因寫在 <code>ESR_EL1</code>。最高的幾個 bit 叫 <b>EC</b>（Exception Class）。C 函式讀出來做 <code>switch</code>：')
.code({ file: C, fn: 'asmlinkage void noinstr el0t_64_sync_handler(struct pt_regs *regs)', skip: [['case ESR_ELx_EC_SVE:', 'el0_bti(regs);']], focus: {
  esr: 'unsigned long esr = read_sysreg(esr_el1);', svc: { has: 'case ESR_ELx_EC_SVC64:', refs: ['e-svc'] }, da: { has: 'case ESR_ELx_EC_DABT_LOW:', refs: ['e-da'] }, fp: { has: 'case ESR_ELx_EC_FP_ASIMD:', refs: ['e-fp'] }, def: 'el0_inv(regs, esr);' } })
.fig({ type: 'table', id: 'ec', cols: ['EC', '意思', '處理'], rows: [
  { id: 'e-svc', cells: ['<code>SVC64</code>（<code>0x15</code>）', 'user 執行了 <code>svc</code>', '系統呼叫'], cls: 'hot' },
  { id: 'e-da', cells: ['<code>DABT_LOW</code>', 'user 讀寫資料時 fault', 'page fault（<code>do_mem_abort</code>）'] },
  { id: 'e-ia', cells: ['<code>IABT_LOW</code>', 'user 取指令時 fault', '同上'] },
  { id: 'e-fp', cells: ['<code>FP_ASIMD</code>', '存取浮點暫存器被擋下', '正常不會發生：<code>do_fpsimd_acc()</code> 走到是 <code>BUG()</code>'] },
  { id: 'e-un', cells: ['<code>UNKNOWN</code>', '不認得的指令', '通常送 <code>SIGILL</code>'] } ],
  caption: '中斷（IRQ）不在這裡：它走向量表的另一格，沒有 EC 可看。' })
.p('<code>switch</code> 的每一支都自己呼叫「進入」和「離開」函式。好處是每種例外能在進出之間插入自己要的步驟，例如位址是 kernel 位址時先做分支預測的防護。')
.aside('<p>arm64 不靠 trap 載入一般的浮點暫存器（FP/ASIMD）。context switch 只設 <code>TIF_FOREIGN_FPSTATE</code>，任務回 user 時看到旗標就載入（第 4 回）。所以 <code>FP_ASIMD</code> 這一支在支援浮點的機器上不該被走到。「用到才開」的是 SVE 和 SME：第一次使用時觸發例外，走 <code>el0_sve_acc</code>、<code>el0_sme_acc</code>。</p>', { kind: 'deep' })
.p('依據是 <code>do_fpsimd_acc()</code> 的註解。', { cite: ['arch/arm64/kernel/fpsimd.c', 'When FPSIMD is enabled, we should never take a trap unless something'] })
.conclude('向量表分「哪一類」，<code>ESR_EL1</code> 的 EC 分「哪一種」。',
  { proof: '<code>write</code> 進來時 <code>ESR_EL1 = 0x56000000</code>，EC = <code>0x15</code>。' })

.section('讓 kernel 知道自己已經離開 user', {
  goal: '除錯與追蹤機制的狀態跟上實際情況，之後才打開中斷、呼叫一般的 C 程式。',
  problem: 'kernel 裡有幾套系統在追蹤「這顆 CPU 現在在做什麼」：lockdep 記中斷開關、RCU 要知道 CPU 是不是在 user space、tracing 記事件。硬體切到 EL1 時它們不會自動知道。在更新完之前呼叫會用到這些系統的程式，結果是錯的。' })
.p('svc 這一支很短，順序就是重點：')
.code({ file: C, fn: 'static void noinstr el0_svc(struct pt_regs *regs)', focus: {
  in: { has: 'arm64_syscall_enter_from_user_mode(regs);', refs: ['o-in'] }, irq: { has: 'local_daif_restore(DAIF_PROCCTX);', refs: ['o-irq'] }, run: { has: 'do_el0_svc(regs);', refs: ['o-run'] }, out: { has: 'arm64_syscall_exit_to_user_mode(regs);', refs: ['o-out'] } } })
.p('<code>arm64_syscall_enter_from_user_mode()</code> 裡做狀態更新的是通用程式 <code>enter_from_user_mode()</code>。arm64 選了 <code>GENERIC_IRQ_ENTRY</code>，所以進出狀態管理跟其他架構共用：')
.code({ file: 'include/linux/irq-entry-common.h', fn: 'static __always_inline void enter_from_user_mode(struct pt_regs *regs)', focus: {
  ld: 'lockdep_hardirqs_off(CALLER_ADDR0);', ct: 'user_exit_irqoff();', tr: 'trace_hardirqs_off_finish();' } })
.fig({ type: 'flow', id: 'order', title: 'el0_svc 的順序', nodes: [
  { id: 'o-in', label: '更新追蹤狀態', sub: '中斷仍關', kind: 'code', col: 1, row: 1 },
  { id: 'o-irq', label: '打開中斷', sub: '之後可被搶占', kind: 'note', col: 1, row: 2 },
  { id: 'o-run', label: '執行系統呼叫', kind: 'code', col: 1, row: 3 },
  { id: 'o-out', label: '回 user 的收尾', sub: '關中斷、待辦', kind: 'code', col: 1, row: 4 } ],
  edges: [ { from: 'o-in', to: 'o-irq', kind: 'call' }, { from: 'o-irq', to: 'o-run', kind: 'call' }, { from: 'o-run', to: 'o-out', kind: 'call' } ] })
.p('<code>DAIF_PROCCTX</code> 的值是 0，四個遮罩位全部清掉。<b>系統呼叫執行期間，中斷是開著的，也可以被搶占、可以睡覺。</b>它跑在呼叫者自己的 process context，不是中斷 context。')
.p('函式上的 <code>noinstr</code> 把它放進 <code>.noinstr.text</code> 區段，並且關掉追蹤與各種檢測的插樁。原因就是上面那個問題：追蹤掛點本身需要 RCU 已經在看。')
.aside('<p><b>改 entry 路徑時的規則。</b>在 <code>noinstr</code> 函式裡呼叫一般函式，要包在 <code>instrumentation_begin()</code> / <code>instrumentation_end()</code> 之間，而且只能放在狀態已經建立之後。<code>CONFIG_NOINSTR_VALIDATION</code> 的自動檢查要架構選 <code>HAVE_NOINSTR_VALIDATION</code>；<code>arch/arm64/Kconfig</code> 沒有選，所以 arm64 上這條規則靠 review 守。</p>', { kind: 'deep' })
.conclude('<b>手法：先把觀測系統的狀態擺正，才做任何能被觀測的事。</b>',
  { proof: '原始碼註解要求呼叫端不可插樁，函式返回時狀態才全部正確。', cite: ['include/linux/irq-entry-common.h', 'The calling code has to be non-instrumentable.'] })

.section('把號碼和第一個參數另外存起來', {
  goal: '之後即使 x0 被回傳值蓋掉，仍然知道原本呼叫的是哪個號碼、第一個參數是什麼。',
  problem: 'user 把號碼放 x8、參數放 x0–x5。回傳值又要放 x0。系統呼叫若要重新執行，x0 的原值不能丟。追蹤工具也要能看、能改這些值。' })
.p('<code>do_el0_svc()</code> 傳進號碼和表，實際邏輯在 <code>el0_svc_common()</code>：')
.code({ file: SC, fn: 'static void el0_svc_common(struct pt_regs *regs, int scno, int sc_nr,', from: 'unsigned long flags = read_thread_flags();', to: 'invoke_syscall(regs, scno, sc_nr, syscall_table);', title: 'el0_svc_common()（節錄）', skip: [['/*', '* (Similarly for HVC and SMC elsewhere.)'], ['if (unlikely(flags & _TIF_MTE_ASYNC_FAULT)) {', 'return;'], ['* The de-facto standard', '* anyway.']], focus: {
  o: { has: 'regs->orig_x0 = regs->regs[0];', refs: ['p-orig'] }, n: { has: 'regs->syscallno = scno;', refs: ['p-no'] }, work: 'if (has_syscall_work(flags)) {', inv: 'invoke_syscall(regs, scno, sc_nr, syscall_table);' } })
.fig({ type: 'struct', id: 'p2', name: 'pt_regs 的變化', fields: [
  { id: 'p-x0', name: 'regs[0]', val: 'fd → 之後換成回傳值' },
  { id: 'p-x8', name: 'regs[8]', val: '64（號碼）' },
  { id: 'p-orig', name: 'orig_x0', val: 'fd 的副本', note: '重新執行時用它還原 x0', cls: 'hot' },
  { id: 'p-no', name: 'syscallno', val: '-1 → 64', note: '不是 -1 代表「目前在系統呼叫裡」', cls: 'hot' } ] })
.p('<code>syscallno</code> 身兼兩職：它是號碼，也是「這次進 kernel 是系統呼叫」的旗標。第 4 回處理訊號時就靠它判斷要不要重做。')
.p('<code>has_syscall_work()</code> 是慢路徑的門：這個 task 有 ptrace、seccomp、tracepoint 或 audit 時才進去。沒有任何一項時只花一次 bit 測試。第 4 回展開。')
.aside('<p><code>svc</code> 指令本身帶一個立即值（<code>svc #0</code> 的 0），Linux 不用它傳號碼；號碼放在 x8。上一回量到的 <code>ESR_EL1</code> 低位是 0，就是這個立即值。</p>', { kind: 'deep' })
.conclude('號碼和原始 x0 在呼叫任何系統呼叫之前就固定在 <code>pt_regs</code>。',
  { proof: '停在 <code>__arm64_sys_write</code>：<code>orig_x0=1</code>、<code>syscallno=64</code>。' })

.section('用不可信的號碼查表', {
  goal: '越界的號碼拿到 -ENOSYS；就算 CPU 猜錯分支，也不會拿表外的資料當函式指標。',
  problem: '號碼完全由 user 控制。課本做法是「比大小，然後查表」。現代 CPU 會在比較完成前就推測執行下去：用一個超大的索引讀表，讀到什麼就影響了 cache，攻擊者能從 cache 量出內容。' })
.code({ file: SC, fn: 'static void invoke_syscall(struct pt_regs *regs, unsigned int scno,', focus: {
  kst: 'add_random_kstack_offset();', chk: { has: 'if (likely(scno < sc_nr)) {', refs: ['n-cmp'] }, idx: { has: 'syscall_fn = syscall_table[array_index_nospec(scno, sc_nr)];', refs: ['n-mask'] }, ni: 'ret = do_ni_syscall(regs, scno);', ret: 'syscall_set_return_value(current, regs, 0, ret);' } })
.p('<code>array_index_nospec()</code> 不靠分支，用算術算出遮罩：索引合法時全 1，不合法時全 0。遮罩跟索引做 AND。<b>資料相依沒辦法被猜</b>，所以猜錯的路徑也只能讀到第 0 格。')
.fig({ type: 'chain', id: 'nos', items: [
  { id: 'n-cmp', fn: 'cmp w1, #0x1d8', depth: 0, note: '編譯結果：分支版的檢查，超過就走 ni_syscall' },
  { id: 'n-mask', fn: 'cmp x0, #0x1d9 ; ngc x0, xzr ; csdb', depth: 0, note: '不分支算遮罩；csdb 擋住往後的推測', cls: 'hot' },
  { id: 'n-and', fn: 'and w1, w1, w0', depth: 0, note: '索引被遮罩', cls: 'hot' },
  { id: 'n-ld', fn: 'ldr x1, [x2, x1, lsl #3] ; blr x1', depth: 0, note: '取函式指標並呼叫' } ] })
.p('上面的指令是 <code>B1</code> 的 <code>invoke_syscall</code> 實際反組譯出來的。<code>0x1d9</code> 是 473，表的項數。')
.p('<code>add_random_kstack_offset()</code> 讓每次系統呼叫的堆疊深度隨機偏移。<code>B1</code> 編進了這個功能但預設關閉（開機參數 <code>randomize_kstack_offset=on</code> 才開）。')
.aside('<p>表本身是編譯期產生的。先把每一格填成 <code>__arm64_sys_ni_syscall</code>，再用產生的標頭檔覆蓋有實作的號碼。沒實作的號碼因此不需要任何判斷。</p>', { kind: 'deep' })
.code({ file: 'arch/arm64/kernel/sys.c', fn: 'const syscall_fn_t sys_call_table[__NR_syscalls] = {', end: '};', title: 'sys_call_table' })
.conclude('<b>手法：凡是拿不可信的值當陣列索引，檢查之後再用 <code>array_index_nospec()</code> 夾一次。</b>寫 driver 的 ioctl 也一樣。',
  { proof: '<code>sys_call_table[64]</code> → <code>__arm64_sys_write</code>；表共 473 項。', cite: ['include/linux/nospec.h', 'if the CPU speculates past the bounds check then'] })

.section('讓每個系統呼叫拿到有型別的參數', {
  goal: '<code>write</code> 的作者只寫 <code>(unsigned int fd, const char __user *buf, size_t count)</code>，不必碰暫存器。',
  problem: '表裡每個函式的型別必須一樣，所以只能收 <code>pt_regs</code>。但實作者要的是有型別的參數。而且 user 給的 64 位元暫存器，高位元可能是垃圾。' })
.p('系統呼叫用 <code>SYSCALL_DEFINE3</code> 這類巨集宣告：')
.code({ file: 'fs/read_write.c', fn: 'SYSCALL_DEFINE3(write, unsigned int, fd, const char __user *, buf,', focus: { d: 'return ksys_write(fd, buf, count);' } })
.p('arm64 的版本把它展開成三層函式：')
.code({ file: 'arch/arm64/include/asm/syscall_wrapper.h', fn: '#define __SYSCALL_DEFINEx(x, name, ...)', end: '#define SYSCALL_DEFINE0(sname)', to: 'static inline long __do_sys##name(__MAP(x,__SC_DECL,__VA_ARGS__))', toNear: 71, title: '__SYSCALL_DEFINEx', focus: {
  a: { has: 'return __se_sys##name(SC_ARM64_REGS_TO_ARGS(x,__VA_ARGS__));', refs: ['w-a'] }, se: { has: 'long ret = __do_sys##name(__MAP(x,__SC_CAST,__VA_ARGS__));', refs: ['w-se'] } } })
.fig({ type: 'chain', id: 'wr', items: [
  { id: 'w-a', fn: '__arm64_sys_write(regs)', depth: 0, note: '從 pt_regs 取出暫存器值（第一個用 orig_x0）' },
  { id: 'w-se', fn: '__se_sys_write(long, long, long)', depth: 1, note: '把每個 long 轉成宣告的型別，丟掉高位垃圾' },
  { id: 'w-do', fn: '__do_sys_write(fd, buf, count)', depth: 2, note: '你寫的函式本體', cls: 'hot' } ] })
.p('三層在編譯後通常併成一個。<code>B1</code> 的 <code>__arm64_sys_write</code> 只有：<code>ldp x1, x2, [x0, #8]</code> 取 <code>buf</code>、<code>count</code>，<code>ldr w0, [x0, #272]</code> 取 <code>orig_x0</code> 的低 32 位元當 <code>fd</code>，然後呼叫 <code>ksys_write</code>。')
.aside('<p><b>新增系統呼叫時的規則。</b>user 指標標 <code>__user</code>，sparse 才能檢查有沒有直接解參考。參數不可超過 6 個。<code>__SC_TEST</code> 讓大於 <code>long</code> 的非 64 位元整數型別編譯失敗。流程、相容性和文件要求見 <code>Documentation/process/adding-syscalls.rst</code>。</p>', { kind: 'warn' })
.conclude('<b>手法：用巨集產生轉接層</b>，讓型別清理集中在一處，每個系統呼叫自動得到。',
  { proof: '反組譯 <code>__arm64_sys_write</code>：<code>ldr w0, [x0, #272]</code>（272 是 <code>orig_x0</code> 的偏移），<code>w0</code> 只取 32 位元。', cite: ['include/linux/syscalls.h', 'sign-extends 32-bit ints to longs whenever needed'] })

.verify('<p><code>verify/run.sh ch05-dispatch-b1</code>，停在第一個 <code>__arm64_sys_write</code>：</p><pre>ch05 __arm64_sys_write: orig_x0=1 regs[2]=6 syscallno=64\nch05 sys_call_table[64] =(const syscall_fn_t) 0xffff8000804c82c8 &lt;__arm64_sys_write&gt;\nch05 sys_call_table[0x1d8] =(const syscall_fn_t) 0xffff8000804c2b18 &lt;__arm64_sys_fchroot&gt;</pre><p>對照總目標：號碼 64 查到的就是現在停下的函式，參數從 <code>pt_regs</code> 來。最後一格是 472 號，所以合法範圍是 0–472。</p>')
.next('<code>ksys_write</code> 手上的 <code>buf</code> 是 user 給的位址。它可能沒映射、可能指向 kernel。下一回看 kernel 怎麼讀它。')
.emit();
