'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const PROC = 'arch/arm64/kernel/process.c', FP = 'arch/arm64/kernel/fpsimd.c', ENTRY = 'arch/arm64/kernel/entry.S';
const ST = 'struct task_struct *__switch_to(struct task_struct *prev,';

P.chapter({ series: __dirname + '/series.json', n: 6 })
.recall('上回的 <code>cpu_switch_to()</code> 只換 callee-saved 暫存器和 stack。呼叫它的 <code>__switch_to()</code> 要先換掉其他屬於 task 的 CPU 狀態。')

.section('換掉屬於 task 的系統暫存器', {
  goal: 'user thread 的 thread pointer、debug 設定等，跟著 task 走。',
  problem: 'CPU 裡有一些暫存器不在 <code>pt_regs</code> 裡，卻是每個 thread 各有一份，例如 thread local storage 的基底位址。user 程式可以自己改它，kernel 不會知道。' })
.p('<code>__switch_to()</code> 是一串小函式，每個管一類狀態，最後才換 stack：')
.code({ file: PROC, fn: ST, to: 'entry_task_switch(next);', title: '__switch_to()（節錄：前半）', focus: {
    fp: 'fpsimd_thread_switch(next);', tls: 'tls_thread_switch(next);', et: 'entry_task_switch(next);' } })
.p('TLS 的例子：<code>tpidr_el0</code> 是 user 可寫的，所以換出前要<b>讀回</b> prev 的值，再寫入 next 的：')
.code({ file: PROC, fn: 'static void tls_thread_switch(struct task_struct *next)', focus: { save: 'tls_preserve_current_state();', wr: 'write_sysreg(*task_user_tls(next), tpidr_el0);' } })
.p('尾端有一個 <code>dsb(ish)</code> 和幾個條件式寫入。<code>SCTLR_EL1</code> 只在兩邊值不同時才寫，因為寫系統暫存器很貴：')
.code({ file: PROC, fn: ST, from: 'dsb(ish);', to: 'last = cpu_switch_to(prev, next);', title: '__switch_to()（節錄：後半）', focus: {
    dsb: 'dsb(ish);', sc: 'if (prev->thread.sctlr_user != next->thread.sctlr_user)', go: 'last = cpu_switch_to(prev, next);' } })
.p('<code>dsb(ish)</code> 讓這顆 CPU 尚未完成的 TLB 和 cache 維護在 task 可能搬到別顆 CPU 之前做完。')
.conclude('<b>手法：昂貴的暫存器寫入先比較，相同就跳過。</b>',
  { proof: '原始碼的註解：「avoid expensive SCTLR_EL1 accesses if no change」。', cite: [PROC, 'avoid expensive SCTLR_EL1 accesses if no change'] })

.section('下次從 user 進來時找得到自己', {
  goal: 'user 程式一進 kernel，<code>current</code> 就指向正確的 task。',
  problem: '<code>current</code> 放在 <code>SP_EL0</code>。但 <code>SP_EL0</code> 本來是 user 的 stack pointer：回 user 時要放 user 的值。下次從 user 進來時，CPU 手上沒有任何東西指向現在的 task。' })
.p(`切換時把 next 記在每個 CPU 一份的 ${r('e-var', '<code>__entry_task</code>')}：`)
.code({ file: PROC, fn: 'static void entry_task_switch(struct task_struct *next)', focus: { w: { has: '__this_cpu_write(__entry_task, next);', refs: ['e-var'] } } })
.p(`例外入口存好 user 的 ${r('e-sp', '<code>sp_el0</code>')} 之後，從這個變數把 ${r('e-sp', '<code>sp_el0</code>')} 換成 task 指標：`)
.code({ file: ENTRY, fn: '.macro	kernel_entry, el, regsize = 64', end: 'msr	sp_el0, tsk', title: 'kernel_entry（節錄：從 EL0 進來）', from: 'mrs	x21, sp_el0', focus: {
    save: 'mrs	x21, sp_el0', ld: 'ldr_this_cpu	tsk, __entry_task, x20', set: { has: 'msr	sp_el0, tsk', refs: ['e-sp'] } } })
.fig({ type: 'flow', id: 'cur', title: 'current 的來源', nodes: [
    { id: 'e-sw', label: '__switch_to', sub: '寫入 next', kind: 'code', col: 1, row: 1 },
    { id: 'e-var', label: '__entry_task', sub: '每個 CPU 一份', kind: 'mem', col: 2, row: 1 },
    { id: 'e-ent', label: '從 user 進 kernel', kind: 'code', col: 1, row: 2 },
    { id: 'e-sp', label: 'SP_EL0', sub: 'kernel 裡 = current', kind: 'hw', col: 2, row: 2 } ],
  edges: [ { from: 'e-sw', to: 'e-var', kind: 'data' }, { from: 'e-var', to: 'e-sp', kind: 'data', label: '讀' }, { from: 'e-ent', to: 'e-sp', kind: 'call' } ] })
.p('切換當下 <code>current</code> 的更新是上回 <code>cpu_switch_to</code> 的 <code>msr sp_el0, x1</code>。兩條路各負責一個時機。')
.conclude('<code>current</code> 不是全域變數，是一個暫存器；user 進出時靠 per-CPU 變數補回來。',
  { proof: 'GDB：kernel 執行中 <code>$SP_EL0</code> 等於目前 task 的位址，也等於 <code>&amp;thread_info</code>。' })

.section('FP/SIMD 等到要回 user 才載回', {
  goal: '換出時把 user 的值存好；換入時先不載，真的要回 user 才載。',
  problem: 'FP/SIMD 暫存器有 512 位元組。存不能省，但載回可以省：很多切換是「task A → kernel thread 或 idle → task A」。kernel 本身的 C 程式不用這些暫存器，所以暫存器裡還是 A 的內容，每次都重載就浪費。' })
.p('先看換出端。它只看一件事：<code>TIF_FOREIGN_FPSTATE</code>。旗標沒立起來，代表暫存器裡是 prev 的值，<b>每次換出都存</b>，不管上次存過之後有沒有改。旗標立起來代表暫存器裡不是它的值，直接返回：')
.code({ file: FP, fn: 'static void fpsimd_save_user_state(void)', from: 'if (test_thread_flag(TIF_FOREIGN_FPSTATE))', to: 'return;', title: 'fpsimd_save_user_state()（節錄）', focus: { skip: 'if (test_thread_flag(TIF_FOREIGN_FPSTATE))' } })
.p('換入時<b>只做記號</b>：比對「這顆 CPU 暫存器裡是誰的」和「next 上次在哪顆 CPU 載過」，有一個不符就設 <code>TIF_FOREIGN_FPSTATE</code>：')
.code({ file: FP, fn: 'void fpsimd_thread_switch(struct task_struct *next)', from: '} else {', fromNear: 1580, to: 'wrong_task || wrong_cpu);', title: 'fpsimd_thread_switch()（節錄：換入端）', focus: {
    wt: 'wrong_task = __this_cpu_read(fpsimd_last_state.st) !=', wc: 'wrong_cpu = next->thread.fpsimd_cpu != smp_processor_id();', flag: 'update_tsk_thread_flag(next, TIF_FOREIGN_FPSTATE,' } })
.p('返回 user 前的待辦檢查看到這個旗標，才載入：')
.code({ file: 'arch/arm64/include/asm/entry-common.h', fn: 'void arch_exit_to_user_mode_work(struct pt_regs *regs,', from: 'if (ti_work & _TIF_FOREIGN_FPSTATE)', to: 'fpsimd_restore_current_state();', title: 'arch_exit_to_user_mode_work()（節錄）', focus: { l: 'fpsimd_restore_current_state();' } })
.p('<code>fpsimd_restore_current_state()</code> 載入後，同時記下「這顆 CPU 現在裝的是我」和「我在這顆 CPU 上」，下一次比對才會成立：')
.code({ file: FP, fn: 'void fpsimd_restore_current_state(void)', from: 'get_cpu_fpsimd_context();', to: 'put_cpu_fpsimd_context();', title: 'fpsimd_restore_current_state()（節錄）', focus: { t: 'if (test_and_clear_thread_flag(TIF_FOREIGN_FPSTATE)) {', load: 'task_fpsimd_load();', bind: 'fpsimd_bind_task_to_cpu();' } })
.fig({ type: 'table', id: 'fpt', cols: ['情況', 'CPU 暫存器裡是誰的', '回 user 時'], rows: [
    { id: 'f1', cells: ['A → idle → A，同一顆 CPU', '還是 A', '不用載'], cls: 'ok' },
    { id: 'f2', cells: ['A → B → A', 'B', '載 A'] },
    { id: 'f3', cells: ['A 搬到另一顆 CPU', '別人', '載 A'] } ] })
.p('注意：判斷依據是「誰的值在暫存器裡」，<b>跟 task 有沒有用浮點無關</b>。')
.aside('<p>進 system call 時還有一步：<code>fpsimd_syscall_enter()</code>。syscall ABI 規定 SVE 的延伸部分不保留，所以 kernel 可以丟掉，切換時只存 FP/SIMD 那部分。本章用的 cortex-a57 沒有 SVE，這條路沒跑到。</p>', { kind: 'deep' })
.conclude('<b>手法：快取加上「所有權」記號。</b>兩邊都記下對方，兩者一致才算命中。',
  { proof: '實測：100 次 <code>usleep</code>（200 次切換）重載 0 次；兩個行程在同一顆 CPU 用 pipe 互傳 1000 次（2000 次切換）重載 2000 次。', cite: [FP, 'we no longer have to restore the next FPSIMD state right'] })

.section('kernel 借用 SIMD 暫存器時不弄壞 user 的值', {
  goal: 'kernel 裡的加解密或 RAID 程式能用 SIMD，user 回去時看到的值不變。',
  problem: 'kernel 平常不碰這些暫存器，裡面可能是某個 task 還沒存的值。直接用就把它蓋掉了。' })
.p('使用前呼叫 <code>kernel_neon_begin()</code>。它先把 user 的值存回記憶體：')
.code({ file: FP, fn: 'void kernel_neon_begin(struct user_fpsimd_state *state)', from: 'BUG_ON(!may_use_simd());', to: 'fpsimd_save_user_state();', title: 'kernel_neon_begin()（節錄）', focus: { m: 'BUG_ON(!may_use_simd());', s: 'fpsimd_save_user_state();' } })
.p('結束時呼叫 <code>kernel_neon_end()</code>，傳同一個 <code>state</code>。暫存器已經不是任何 task 的 user 值，所以回 user 前會重新載入。規則：')
.p('（1）成對呼叫，或用 <code>scoped_ksimd()</code> 讓離開範圍時自動結束。（2）在可搶佔的 task context 可以傳 <code>NULL</code>；其他情況要給緩衝區。（3）硬中斷裡不能用，先問 <code>may_use_simd()</code>。（4）不要在一般 kernel 程式裡寫浮點運算：kernel 用 <code>-mgeneral-regs-only</code> 編譯。', { cite: [[FP, 'WARN_ON((preemptible() || in_serving_softirq()) && !state);'], ['arch/arm64/Makefile', '-mgeneral-regs-only', 41]] })
.conclude('<b>手法：借用別人快取著的資源前先寫回，並讓擁有權記號失效。</b>',
  { proof: '實測：module 裡呼叫前 <code>TIF_FOREIGN_FPSTATE=0</code>，一對 <code>kernel_neon_begin/end</code> 之後是 <code>1</code>。' })

.verify('<p><code>apps/ch04-lab/fp.c</code> 用 function tracer 數 <code>fpsimd_restore_current_state</code> 被呼叫幾次，同時記錄 <code>sched_switch</code>：</p>' +
  '<pre>ch04 1000 getppid                 context switches=0    fp restores=0\nch04 100 usleep                   context switches=200  fp restores=0\nch04 1000 pipe round trips        context switches=2000 fp restores=2000</pre>' +
  '<p>對照總目標：系統呼叫不切換就不重載；切到 idle 再回來不重載；被另一個 user task 用過暫存器才重載。次數每次執行可能差幾次，比例不變。</p>')
.emit();
