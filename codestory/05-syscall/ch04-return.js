'use strict';
const { P, r, series } = require('./common.js');
const SC = 'arch/arm64/kernel/syscall.c';
const C = 'arch/arm64/kernel/entry-common.c';
const E = 'arch/arm64/kernel/entry.S';
const G = 'kernel/entry/common.c';
const SIG = 'arch/arm64/kernel/signal.c';

P.chapter({ series, n: 4 })
.recall('上回看到：<code>ksys_write</code> 用 <code>ldtr</code> 讀 user 緩衝區，壞指標經例外表變成 <code>-EFAULT</code>。函式返回後，結果寫進 <code>regs[0]</code>。這一回從那裡走回 user。')

.section('讓追蹤和過濾工具插得進來', {
  goal: 'strace、seccomp、tracepoint 在系統呼叫前後看得到、改得了參數，沒人用時幾乎零成本。',
  problem: '除錯器要停住每次系統呼叫；沙箱要擋掉不允許的號碼；追蹤工具要記事件。每個系統呼叫各自處理是不可能的。掛點要放在共用路徑上，但多數 process 三者都沒有。' })
.p('第 2 回的 <code>has_syscall_work()</code> 就是那道門。它只測 <code>thread_info.flags</code> 裡的幾個 bit：')
.code({ file: 'arch/arm64/include/asm/thread_info.h', fn: '#define _TIF_SYSCALL_WORK', end: '_TIF_SYSCALL_EMU)', title: '_TIF_SYSCALL_WORK', focus: { s: '_TIF_SYSCALL_TRACEPOINT | _TIF_SECCOMP | \\' } })
.p('有任何一個 bit，就進 <code>syscall_trace_enter()</code>：')
.code({ file: 'arch/arm64/kernel/ptrace.c', fn: 'int syscall_trace_enter(struct pt_regs *regs)', focus: {
  pt: { has: 'ret = report_syscall_entry(regs);', refs: ['h-pt'] }, sec: { has: 'if (!seccomp_permit_syscall())', refs: ['h-sec'] }, tp: { has: 'trace_sys_enter(regs, regs->syscallno);', refs: ['h-tp'] }, au: { has: 'audit_syscall_entry(regs->syscallno, regs->orig_x0, regs->regs[1],', refs: ['h-au'] }, ret: 'return regs->syscallno;' } })
.fig({ type: 'chain', id: 'hk', items: [
  { id: 'h-pt', fn: 'ptrace', depth: 0, note: '最先：除錯器可以改暫存器或取消呼叫' },
  { id: 'h-sec', fn: 'seccomp', depth: 0, note: '看到的是 ptrace 改過之後的值', cls: 'hot' },
  { id: 'h-tp', fn: 'tracepoint', depth: 0, note: 'raw_syscalls:sys_enter' },
  { id: 'h-au', fn: 'audit', depth: 0, note: '安全稽核記錄' } ] })
.p('順序有意義。seccomp 排在 ptrace 後面，檢查的是最終要執行的內容，除錯器不能用「檢查完再改號碼」繞過沙箱。')
.p('回傳值是 <code>regs-&gt;syscallno</code> 而不是原本的 <code>scno</code>：前面任何一步改了號碼，以改過的為準。回傳 <code>NO_SYSCALL</code> 就跳過執行，但仍走出口的追蹤。')
.p('seccomp 選擇回 errno 時，做的事很直接：寫 <code>regs[0]</code>，然後跳過。')
.code({ file: 'kernel/seccomp.c', fn: 'static bool __seccomp_filter(int this_syscall, const bool recheck_after_trace)', near: 1268, from: 'case SECCOMP_RET_ERRNO:', to: 'goto skip;', toNear: 1294, title: '__seccomp_filter()（節錄）', focus: { set: '-data, 0);' } })
.aside('<p>filter 是一支 classic BPF 程式，輸入只有號碼、架構、指令位址和六個暫存器值。它<b>看不到指標指向的內容</b>。原因在上一回：內容在 user 記憶體，檢查完到使用前還能被改。</p>', { kind: 'deep' })
.conclude('<b>手法：把少用的功能收在一次旗標測試後面</b>，快路徑只付一個分支。',
  { proof: 'lab 實測：seccomp filter 讓 <code>syscall(SYS_clock_gettime)</code> 回 <code>Operation not permitted</code>。' })

.section('把所有待辦集中在唯一的出口', {
  goal: '不管從系統呼叫、page fault 還是中斷回 user，待辦事項都在同一處做完。',
  problem: '有些事只能在「即將回 user」時做：送訊號要改 user 的堆疊、換 CPU 要在不持任何 lock 時。事件可能在任何時刻發生。送的一方不能直接動別人的現場。' })
.p('做法是兩段式。送的一方設旗標。例如送訊號：<code>signal_wake_up_state()</code> 設 <code>TIF_SIGPENDING</code>，對方若在睡就叫醒，若正在別的 CPU 跑就送 IPI，逼它進一次 kernel：')
.code({ file: 'kernel/signal.c', fn: 'void signal_wake_up_state(struct task_struct *t, unsigned int state)', focus: { f: 'set_tsk_thread_flag(t, TIF_SIGPENDING);', w: 'if (!wake_up_state(t, state | TASK_INTERRUPTIBLE))', k: 'kick_process(t);' } })
.p('收的一方在出口檢查旗標：')
.code({ file: C, fn: 'static __always_inline void arm64_syscall_exit_to_user_mode(struct pt_regs *regs)', focus: {
  off: 'local_irq_disable();', prep: 'syscall_exit_to_user_mode_prepare(regs);', mask: 'local_daif_mask();', out: 'exit_to_user_mode();' } })
.p('中斷和 page fault 用的 <code>arm64_exit_to_user_mode()</code> 長得幾乎一樣。兩者都會走到通用的迴圈 <code>exit_to_user_mode_loop()</code>。')
.p('先<b>關中斷再讀旗標</b>是關鍵。若讀完「沒事」之後、返回之前中斷還開著，一個訊號可能剛好插進來，process 就帶著未處理的訊號回 user，直到下次進 kernel 才發現。關著中斷讀，IPI 會掛著，等 <code>eret</code> 後立刻觸發。', { walk: { href: '../../codeviz/05-syscall/write.html', label: '逐步看：一次 write() 從 svc 到 eret' } })
.p('這也說明了一個常見現象：process 睡在不可中斷狀態（<code>D</code>）時，<code>SIGKILL</code> 看起來「沒用」。旗標已經設好，但它還沒走到出口。要讓等待能被訊號打斷，driver 得用 <code>wait_event_interruptible()</code> 或 <code>wait_event_killable()</code>。')
.p('改這條路徑的程式時，守住一個不變量：<b>任何回 user 的路徑都必須經過旗標檢查</b>。新加的旗標要放進 <code>EXIT_TO_USER_MODE_WORK</code>，否則設了也沒人看。')
.conclude('<b>手法：非同步事件只設旗標，由接收者在安全的固定點處理。</b>',
  { proof: '第一次停在 <code>exit_to_user_mode_loop</code>：<code>ti_work=0x18</code>，comm 是 <code>init</code>。' , cite: ['include/linux/irq-entry-common.h', 'ti_work = read_thread_flags();'] })

.section('一輪一輪清掉旗標', {
  goal: '回 user 的那一刻，沒有任何待辦旗標是舊的。',
  problem: '處理待辦需要開中斷、可能睡覺（送訊號要寫 user 堆疊）。處理期間又可能有新事件。只檢查一次一定漏。' })
.code({ file: G, fn: 'static __always_inline unsigned long __exit_to_user_mode_loop(struct pt_regs *regs,', skip: [['/*', '*/', 45, 48], ['if (ti_work & _TIF_UPROBE)', 'klp_update_patch_state(current);'], ['/*', '*/', 75, 79]], focus: {
  w: 'while (ti_work & EXIT_TO_USER_MODE_WORK_LOOP) {', on: 'local_irq_enable();', rs: { has: 'schedule();', refs: ['b-rs'] }, sg: { has: 'arch_do_signal_or_restart(regs);', refs: ['b-sg'] }, nr: { has: 'resume_user_mode_work(regs);', refs: ['b-nr'] }, again: 'ti_work = read_thread_flags();' } })
.fig({ type: 'table', id: 'bits', title: 'arm64 的旗標（本回會用到的）', cols: ['bit', '旗標', '出口做什麼'], rows: [
  { id: 'b-sg', cells: ['0', '<code>SIGPENDING</code>', '送訊號'] },
  { id: 'b-rs', cells: ['1、2', '<code>NEED_RESCHED</code>（<code>_LAZY</code>）', '<code>schedule()</code>'] },
  { id: 'b-nr', cells: ['3', '<code>NOTIFY_RESUME</code>', 'task_work、rseq 等回呼'] },
  { id: 'b-fp', cells: ['4', '<code>FOREIGN_FPSTATE</code>', '重新載入浮點暫存器'] } ] })
.p('<code>0x18</code> 就是 bit 3 加 bit 4。bit 4 表示這顆 CPU 上的浮點暫存器內容不是目前任務的。context switch 不載入，也不靠 trap：回 user 前在出口呼叫 <code>fpsimd_restore_current_state()</code> 裝回去。')
.p('迴圈尾端「關中斷、再讀旗標」，跟上一節的理由相同。讀到 0 才離開，離開時中斷是關的。')
.aside('<p><code>NEED_RESCHED</code> 在出口處理只是其中一個搶占點。<code>B1</code> 是 <code>CONFIG_PREEMPT=y</code>，kernel 裡被中斷打斷時也可能換掉（第 6 章）。</p>', { kind: 'deep' })
.p('迴圈裡各項的順序不需要很講究，因為任何一項又產生新工作，下一輪都會接住。例如送訊號的過程中寫 user 堆疊而 page fault、睡了一覺，期間 <code>NEED_RESCHED</code> 被設起，下一輪就會 <code>schedule()</code>。')
.p('想在執行中的系統上觀察出口做了什麼：tracefs 的 <code>sched:sched_switch</code> 能看到切換，<code>signal:signal_deliver</code> 能看到訊號在哪個時間點交給 process（未在本教材的環境跑過）。')
.conclude('<b>手法：「處理、再檢查」的迴圈配上關中斷的最後一次檢查</b>，沒有漏掉事件的空窗。',
  { proof: '第二次停下：<code>ti_work=0x8</code>，只剩 <code>NOTIFY_RESUME</code>。' })

.section('改寫返回點來呼叫訊號處理函式', {
  goal: '被訊號打斷的系統呼叫，不是回 -EINTR，就是自動重做。',
  problem: '<code>read()</code> 睡在空的 pipe 上，訊號來了。它必須醒來讓 handler 執行。handler 跑完後，這個 <code>read()</code> 要怎麼辦？回錯誤給 user，還是當作沒發生？' })
.p('睡眠的程式被訊號叫醒時回 <code>-ERESTARTSYS</code>。這個值大於一般 errno（512），只在 kernel 內部用。出口的訊號處理看到它：')
.code({ file: SIG, fn: 'void arch_do_signal_or_restart(struct pt_regs *regs)', from: 'continue_addr = regs->pc;', to: 'handle_signal(&ksig, regs);', title: 'arch_do_signal_or_restart()（節錄）', skip: [['/*', '*/', 1632, 1635], ['/*', '*/', 1647, 1650]], focus: {
  rv: 'retval = regs->regs[0];', f: 'forget_syscall(regs);', x0: { has: 'regs->regs[0] = regs->orig_x0;', refs: ['rs-x0'] }, pc: { has: 'regs->pc = restart_addr;', refs: ['rs-pc'] }, intr: 'syscall_set_return_value(current, regs, -EINTR, 0);' } })
.p('它<b>先假設要重做</b>：<code>x0</code> 還原成 <code>orig_x0</code>，<code>pc</code> 往回 4，指向 <code>svc</code> 本身。取出訊號後發現 handler 沒設 <code>SA_RESTART</code>，再改回 <code>-EINTR</code> 和原本的 pc。')
.fig({ type: 'struct', id: 'rs', structs: [
  { name: '準備重做', fields: [ { id: 'rs-pc', name: 'pc', val: 'svc + 4 → svc', cls: 'hot' }, { id: 'rs-x0', name: 'regs[0]', val: '-512 → 原本的 fd', cls: 'hot' } ] },
  { name: 'handler 沒有 SA_RESTART', fields: [ { id: 'rs-pc2', name: 'pc', val: 'svc + 4' }, { id: 'rs-x02', name: 'regs[0]', val: '-EINTR', cls: 'bad' } ] } ] })
.p('接著 <code>handle_signal()</code> 在 user 堆疊上寫一個訊號框（保存目前的 <code>pt_regs</code>），再把 <code>pc</code> 改成 handler 位址。<code>eret</code> 就「回」到 handler。handler 返回時走 <code>rt_sigreturn</code> 系統呼叫，把存的現場裝回來。')
.aside('<p><b>寫會睡覺的 driver 時的規則。</b><code>wait_event_interruptible()</code> 回非 0 時，把 <code>-ERESTARTSYS</code> 往上傳，不要自己改成 <code>-EINTR</code>，否則 <code>SA_RESTART</code> 失效。已經做了一部分（例如讀到幾個位元組）就回那個數字，不要回錯誤：重做會讓資料重複或遺失。</p>', { kind: 'warn' })
.conclude('<b>手法：重做系統呼叫不需要任何特殊機制，把存好的 pc 往回一條指令就行。</b>',
  { proof: 'lab 實測：沒有 <code>SA_RESTART</code> → <code>read -&gt; -1 Interrupted system call</code>；有 → <code>read -&gt; 1</code>。' , cite: ['Documentation/kernel-hacking/hacking.rst', '``-ERESTARTSYS`` error. The system call entry code will switch back to'] })

.section('原樣還原並回到 EL0', {
  goal: 'user 看到的暫存器，除了 x0 之外跟進來前一樣，而且看不到任何 kernel 殘留。',
  problem: '現在要做第 1 回的反向操作。順序有限制：還原通用暫存器之後就沒有空暫存器可用了，所以要用暫存器才能做的事必須先做。' })
.code({ file: E, fn: 'SYM_CODE_START_LOCAL(ret_to_user)', end: 'SYM_CODE_END(ret_to_user)', title: 'ret_to_user', focus: { k: 'kernel_exit 0' } })
.code({ file: E, fn: '.macro	kernel_exit, el', end: 'SYM_CODE_START_LOCAL(__swpan_entry_el1)', from: 'ldr	x23, [sp, #S_SP]', to: 'msr	sp_el0, x23', title: 'kernel_exit（節錄：還原 user sp）', focus: { a: { has: 'msr	sp_el0, x23', refs: ['q-sp'] } } })
.p('<code>SP_EL0</code> 換回 user 的堆疊指標，<code>current</code> 從這裡開始不能用了。')
.p('往下幾行有一句註解「No kernel C function calls after this」。它在 <code>CONFIG_ARM64_PTR_AUTH</code> 區塊，理由是另一件事：這裡把指標驗證的 IA 金鑰換成 user 的。<code>B1</code> 的 kernel C 函式用 kernel 金鑰簽章和驗證返回位址，換掉金鑰後就不能再呼叫。這段只在有 address authentication 的 CPU 上生效。', { cite: ['arch/arm64/kernel/entry.S', 'No kernel C function calls after this.'] })
.p('最後：')
.code({ file: E, fn: '.macro	kernel_exit, el', end: 'SYM_CODE_START_LOCAL(__swpan_entry_el1)', from: 'msr	elr_el1, x21			// set up the return data', to: 'ldp	x28, x29, [sp, #16 * 14]', skip: [['ldp	x4, x5, [sp, #16 * 2]', 'ldp	x26, x27, [sp, #16 * 13]']], title: 'kernel_exit（節錄：裝回現場）', focus: { pc: { has: 'msr	elr_el1, x21', refs: ['q-pc'] }, ps: { has: 'msr	spsr_el1, x22', refs: ['q-ps'] }, x: { has: 'ldp	x0, x1, [sp, #16 * 0]', refs: ['q-x'] } } })
.fig({ type: 'struct', id: 'ex', name: 'eret 之前', fields: [
  { id: 'q-pc', name: 'ELR_EL1', val: '0x4155a4', note: '← pt_regs.pc' },
  { id: 'q-ps', name: 'SPSR_EL1', val: '0x20000000（EL0）', note: '← pt_regs.pstate' },
  { id: 'q-sp', name: 'SP_EL0', val: 'user sp', note: '← pt_regs.sp' },
  { id: 'q-x', name: 'x0–x29', val: 'x0 = 回傳值', note: '← pt_regs.regs' } ] })
.p('接著 <code>add sp, sp, #PT_REGS_SIZE</code> 讓 kernel stack 回到全空，<code>eret</code> 一次完成跳轉和降權：pc 取自 <code>ELR_EL1</code>，PSTATE 取自 <code>SPSR_EL1</code>。')
.p('<code>eret</code> 後面緊跟一條 <code>sb</code>（speculation barrier），擋住 CPU 越過 <code>eret</code> 往下推測執行。')
.aside('<p><code>kernel_exit</code> 中間還有 MTE、指標驗證金鑰、SSBD 的切換，以及 KPTI 的跳板返回。KPTI 開啟時最後幾步改到跳板頁做，因為切掉 kernel 映射後，原本這段程式就取不到了。</p>', { kind: 'deep' })
.p('把整趟進出排成一張表。每一列只寫這一刻改變了什麼能用。順序取自原始碼，PAC 那幾格在本機的 cortex-a57 上沒有量測。')
.fig({ type: 'table', id: 'tl', title: '從 svc 到 eret：什麼在哪一刻有效', cols: ['時刻', 'SP_EL0', 'current', 'DAIF', 'PAC IA 金鑰', 'FP/ASIMD 暫存器'], rows: [
  { cells: ['向量入口', 'user sp', '不能用', '全遮', 'user', 'user 的值'] },
  { cells: ['<code>msr sp_el0, tsk</code> 之後', '<code>current</code>', '可用', '全遮', 'user', 'user 的值'] },
  { cells: ['<code>kernel_entry</code> 結束', '<code>current</code>', '可用', '全遮', 'kernel', 'user 的值'] },
  { cells: ['執行系統呼叫', '<code>current</code>（換任務時跟著換）', '可用', '開', 'kernel', '換走過就是別人的，旗標 <code>FOREIGN_FPSTATE</code>'] },
  { cells: ['出口迴圈之後', '<code>current</code>', '可用', '關中斷', 'kernel', '有旗標就在這裡載入'] },
  { cells: ['<code>msr sp_el0, x23</code> 之後', 'user sp', '不能用', '全遮', 'kernel', 'user 的值'] },
  { cells: ['裝回 user 金鑰之後', 'user sp', '不能用', '全遮', 'user', 'user 的值'] },
  { cells: ['<code>eret</code> 之後', 'user sp', '（EL0）', '取自 <code>SPSR_EL1</code>', 'user', 'user 的值'] } ] })
.conclude('回程是進門的鏡像：一切都從 <code>pt_regs</code> 裝回，kernel 裡任何對它的修改在這一刻生效。',
  { proof: '停在 <code>eret</code>：<code>x0=-14</code>、<code>ELR_EL1=0x4155a4</code>、<code>SPSR_EL1=0x20000000</code>（遮掉 SSBS 位元後）；單步之後 <code>pc=0x4155a4</code>、PSTATE <code>0x20000000</code>（EL0）。' })

.verify('<p><code>verify/run.sh ch05-exit-b1 ch05-uaccess-b1</code>：</p><pre>ch05 exit work: ti_work=0x18 comm=init\nch05 exit work: ti_work=0x8 comm=init\nch05 at eret: x0=-14 ELR_EL1=0x4155a4 SPSR_EL1=0x20000000\nch05 insn there:=&gt; 0xffff800080012b10 &lt;ret_to_user+280&gt;:\teret\nch05 after eret: pc=0x4155a4 PSTATE=0x20000000</pre><p><code>SPSR_EL1</code> 印出前遮掉了 bit 12（<code>SSBS</code>），它有時是 1。原始碼的解釋：cortex-a57 沒有硬體 SSBS，任務被換回來時 <code>ssbs_thread_switch()</code> 依緩解策略改寫存著的 <code>pstate</code>（這次是否發生過切換未量測）。</p><p>對照總目標：<code>ELR_EL1</code> 就是第 1 回進門時的值（<code>svc</code> 的下一條），回傳值在 <code>x0</code>。</p>')
.next('整趟進出要存 31 個暫存器、查表、檢查旗標。有些查詢一秒要做幾百萬次，例如讀時間。下一回看怎麼完全不進 kernel。')
.emit();
