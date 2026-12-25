'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const PROC = 'arch/arm64/kernel/process.c', FP = 'arch/arm64/kernel/fpsimd.c', ENTRY = 'arch/arm64/kernel/entry.S';
// own 圖：task A 的外框和裡面的方塊一起移到 CPU 下方
const at = x => ({ tf: { x }, tt: { x }, sv: { x: x - 43 }, lc: { x: x + 43 } });
const mv = (x, more) => { const s = at(x); for (const k in more) s[k] = { ...s[k], ...more[k] }; return s; };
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
  problem: '<code>current</code> 放在 <code>SP_EL0</code>。但 <code>SP_EL0</code> 本來是 user 的 stack pointer：回 user 時要放 user 的值。下次從 user 進來時，暫存器裡沒有現成的指標指向現在的 task。' })
.p(`切換時把 next 記在每個 CPU 一份的 ${r('cur-e2', '<code>__entry_task</code>')}：`)
.code({ file: PROC, fn: 'static void entry_task_switch(struct task_struct *next)', focus: { w: { has: '__this_cpu_write(__entry_task, next);', refs: ['cur-e2'] } } })
.p(`例外入口存好 user 的 ${r('cur-s3', '<code>sp_el0</code>')} 之後，從這個變數把 ${r('cur-s4', '<code>sp_el0</code>')} 換成 task 指標：`)
.code({ file: ENTRY, fn: '.macro	kernel_entry, el, regsize = 64', end: 'msr	sp_el0, tsk', title: 'kernel_entry（節錄：從 EL0 進來）', from: 'mrs	x21, sp_el0', focus: {
    save: 'mrs	x21, sp_el0', ld: 'ldr_this_cpu	tsk, __entry_task, x20', set: { has: 'msr	sp_el0, tsk', refs: ['cur-s4'] } } })
.p('看 <code>SP_EL0</code> 在 B 回到 user 的那一段裝的是什麼，這時誰還記得 B：')
.fig({ type: 'timeline', id: 'cur',
  title: 'user 佔用 SP_EL0 時，__entry_task 替 kernel 記住是誰',
  alt: '時間軸：從 A 切換到 B 時先改 __entry_task，再改 SP_EL0。B 回 user 後 SP_EL0 變成 user 的 stack 指標，__entry_task 仍是 B；B 再進 kernel 時從它讀回',
  width: 390, height: 234,
  legend: '橫軸是時間，示意不按比例，只看同一顆 CPU。虛線框表示 SP_EL0 這時不指向 task。A、B 都是 user task。切換時 __entry_task 比 SP_EL0 早一點改。',
  items: {
    sw: { shape: 'vline', x: 112, y: 128, h: 196, label: '切換' },
    out: { shape: 'vline', x: 196, y: 128, h: 196, label: '回 user' },
    inn: { shape: 'vline', x: 300, y: 128, h: 196, label: '進 kernel' },
    p1: { shape: 'text', x: 54, y: 48, label: 'A 在 kernel', size: 13 },
    p2: { shape: 'text', x: 154, y: 48, label: 'B 在 kernel', size: 13 },
    p3: { shape: 'text', x: 248, y: 48, label: 'B 在 user', size: 13 },
    p4: { shape: 'text', x: 342, y: 48, label: 'B 在 kernel', size: 13 },
    l1: { shape: 'text', x: 8, y: 80, label: 'SP_EL0', anchor: 'start', size: 14 },
    s1: { shape: 'bar', x: 8, y: 106, w: 104, h: 30, tone: 'accent', label: 'task A' },
    s2: { shape: 'bar', x: 112, y: 106, w: 84, h: 30, tone: 'ok', label: 'task B' },
    s3: { shape: 'bar', x: 196, y: 106, w: 104, h: 30, tone: 'mute', label: 'user 的 sp' },
    s4: { shape: 'bar', x: 300, y: 106, w: 82, h: 30, tone: 'ok', label: 'task B' },
    l2: { shape: 'text', x: 8, y: 156, label: '__entry_task', anchor: 'start', size: 14 },
    e1: { shape: 'bar', x: 8, y: 196, w: 88, h: 30, tone: 'accent', label: 'task A' },
    e2: { shape: 'bar', x: 96, y: 196, w: 286, h: 30, tone: 'ok', label: 'task B' },
    rd: { shape: 'text', x: 341, y: 166, label: '讀回', size: 14 } },
  edges: { 'rd-s4': { from: 'rd', to: 's4' } }, hot: ['e2'] })
.p('B 在 user 時，<code>SP_EL0</code> 是 user 的值，入口靠 <code>__entry_task</code> 找回 B，一進 kernel 就從它讀回來。')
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
.p('為什麼兩邊都要記？看 A 去 CPU1 改過值再回來時，CPU0 的記號還能不能信：')
.fig({ type: 'anim', id: 'own',
  title: '兩邊的記號互相對上，才能省掉載入',
  alt: 'task A 在 CPU0 載入過 FP 暫存器，搬到 CPU1 改成新值，再搬回 CPU0。CPU0 仍記著 A，但 A 記的是 CPU1，所以要重新載入',
  width: 390, height: 352,
  legend: '「記號」是 fpsimd_last_state.st，「上次載入」是 thread.fpsimd_cpu，「存檔」是 thread.uw.fpsimd_state。v1、v2 是示意值，省略 SVE。假設 A 離開後 CPU0 只跑 idle。',
  code: { cite: 'arch/arm64/kernel/fpsimd.c', lines: [
    'fpsimd_save_state(last->st);',
    'wrong_task = __this_cpu_read(fpsimd_last_state.st) !=',
    '\t&next->thread.uw.fpsimd_state;',
    'wrong_cpu = next->thread.fpsimd_cpu != smp_processor_id();',
    'update_tsk_thread_flag(next, TIF_FOREIGN_FPSTATE,',
    '\t\t       wrong_task || wrong_cpu);',
    'task_fpsimd_load();',
    'last->st = &current->thread.uw.fpsimd_state;',
    'current->thread.fpsimd_cpu = smp_processor_id();' ] },
  items: {
    f0: { shape: 'box', x: 100, y: 104, w: 180, h: 152 },
    f1: { shape: 'box', x: 290, y: 104, w: 180, h: 152 },
    t0: { shape: 'text', x: 100, y: 42, label: 'CPU0', size: 14 },
    t1: { shape: 'text', x: 290, y: 42, label: 'CPU1', size: 14 },
    r0: { shape: 'box', x: 100, y: 82, w: 160, h: 50, label: '暫存器', sub: 'A 的 v1', tone: 'accent' },
    m0: { shape: 'box', x: 100, y: 144, w: 160, h: 50, label: '記號', sub: '裝的是 A', tone: 'ok' },
    r1: { shape: 'box', x: 290, y: 82, w: 160, h: 50, label: '暫存器', sub: 'B 的值' },
    m1: { shape: 'box', x: 290, y: 144, w: 160, h: 50, label: '記號', sub: '裝的是 B' },
    tf: { shape: 'box', x: 100, y: 288, w: 180, h: 92 },
    tt: { shape: 'text', x: 100, y: 258, label: 'task A（記憶體裡）', size: 14 },
    sv: { shape: 'box', x: 57, y: 300, w: 78, h: 52, label: '存檔', sub: '過時的值' },
    lc: { shape: 'box', x: 143, y: 300, w: 78, h: 52, label: '上次載入', sub: 'CPU0', tone: 'ok' } },
  edges: { 'tf-f0': { from: 'tf', to: 'f0', label: '在這裡跑' }, 'tf-f1': { from: 'tf', to: 'f1', label: '在這裡跑' } },
  hidden: ['tf-f1'],
  steps: [
    { say: 'A 在 CPU0 上跑。CPU0 記著「裝的是 A」，A 記著「上次在 CPU0 載入」。兩邊對得上。', hot: ['m0', 'lc'] },
    { say: '換到 idle。A 的值存回記憶體。暫存器沒有人動，兩邊的記號也都還在。', line: 0, hide: ['tf-f0'],
      set: { sv: { sub: 'v1', tone: 'accent' } }, hot: ['sv'] },
    { say: '換回 A。CPU0 說裝的是 A，A 說上次在 CPU0。兩個比對都通過，不用載入。', line: 4, show: ['tf-f0'], hot: ['m0', 'lc'] },
    { say: 'A 被搬到 CPU1。那裡記的是 B，A 記的是 CPU0，都不符。kernel 先設旗標，還沒載入。', line: 4,
      hide: ['tf-f0'], show: ['tf-f1'], set: mv(290, { m1: { tone: 'red' }, lc: { tone: 'red' }, m0: { tone: 'plain' } }), hot: ['m1', 'lc'] },
    { say: 'A 要回 user 了，這時才從存檔把 v1 載入 CPU1 的暫存器。', line: 6, set: { r1: { sub: 'A 的 v1', tone: 'accent' } }, hot: ['r1'] },
    { say: '載入後兩邊都更新：CPU1 記下 A，A 記下 CPU1。沒有人去改 CPU0 的記號。', line: 7,
      set: { m1: { sub: '裝的是 A', tone: 'ok' }, lc: { sub: 'CPU1', tone: 'ok' } }, hot: ['m1', 'lc'] },
    { say: 'A 在 CPU1 算出 v2，換出時存檔。CPU0 還記著 A，但它裝的 v1 已經過時。', line: 0, hide: ['tf-f1'],
      set: { r1: { sub: 'A 的 v2' }, sv: { sub: 'v2' }, r0: { sub: 'A 的 v1（過時）', tone: 'warn' } }, hot: ['sv', 'r0'] },
    { say: 'A 搬回 CPU0。CPU0 說是 A，這一半通過。A 記的卻是 CPU1，所以不符，回 user 前要載入 v2。', line: 3, show: ['tf-f0'],
      set: mv(100, { m0: { tone: 'ok' }, lc: { tone: 'red' }, m1: { tone: 'plain' } }), hot: ['lc'] } ],
})
.p('只看 CPU0 的記號，會把過時的 v1 當成最新的。反過來，只看 A 記的也不夠：如果 B 在 CPU0 用過暫存器，A 記的仍然是 CPU0。所以兩邊都要對上。')
.p('圖中 B 先前在 CPU1 跑過，已經換出。kernel 自己借用 SIMD 時也會清掉 CPU 的記號，圖上沒有畫。')
.fig({ type: 'table', id: 'fpt', cols: ['情況', 'CPU 暫存器裡是誰的', '回 user 時'], rows: [
    { id: 'f1', cells: ['A → idle → A，同一顆 CPU', '還是 A', '不用載。例外：CPU 進過深度 idle（<code>CPU_PM_ENTER</code>），記號被清掉，要載 A'], cls: 'ok' },
    { id: 'f2', cells: ['A → B → A', 'B', '載 A'] },
    { id: 'f3', cells: ['A 搬到另一顆 CPU', '別人的，或 A 的舊值', '載 A'] } ] })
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
.p('（1）成對呼叫，或用 <code>scoped_ksimd()</code> 讓離開範圍時自動結束。（2）只有在不可搶佔的 task context 可以傳 <code>NULL</code>；可搶佔時或在 softirq 裡要給緩衝區。（3）硬中斷裡不能用，先問 <code>may_use_simd()</code>。（4）不要在一般 kernel 程式裡寫浮點運算：kernel 用 <code>-mgeneral-regs-only</code> 編譯。', { cite: [[FP, 'WARN_ON((preemptible() || in_serving_softirq()) && !state);'], ['arch/arm64/Makefile', '-mgeneral-regs-only', 41]] })
.conclude('<b>手法：借用別人快取著的資源前先寫回，並讓擁有權記號失效。</b>',
  { proof: '實測：module 裡呼叫前 <code>TIF_FOREIGN_FPSTATE=0</code>，一對 <code>kernel_neon_begin/end</code> 之後是 <code>1</code>。' })

.verify('<p><code>apps/ch04-lab/fp.c</code> 用 function tracer 數 <code>fpsimd_restore_current_state</code> 被呼叫幾次，同時記錄 <code>sched_switch</code>：</p>' +
  '<pre>ch04 1000 getppid                 context switches=0    fp restores=0\nch04 100 usleep                   context switches=200  fp restores=0\nch04 1000 pipe round trips        context switches=2000 fp restores=2000</pre>' +
  '<p>對照總目標：系統呼叫不切換就不重載；切到 idle 再回來不重載；被另一個 user task 用過暫存器才重載。次數每次執行可能差幾次，比例不變。</p>')
.emit();
