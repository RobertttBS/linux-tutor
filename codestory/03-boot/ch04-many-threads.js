'use strict';
const { P, r, series } = require('./common');
const MAIN = 'init/main.c';

P.chapter({ series, n: 4 })
.recall('上回說到：記憶體、排程器、中斷、console 都能用了。執行中的仍只有 <code>init_task</code>（PID 0），只有一顆 CPU。')

.section('讓 PID 1 和 kernel thread 的母體出生', {
  goal: '系統多出兩個 task：之後變成 user init 的 PID 1，和負責生所有 kernel thread 的 kthreadd。',
  problem: '之後的初始化需要會睡眠的流程和很多背景 thread。PID 1 按慣例必須是第一個。可是 PID 1 做初始化時又需要建 kernel thread，而建 thread 的是 kthreadd。兩邊互相依賴。' })
.p('<code>rest_init()</code> 先建 PID 1，再建 kthreadd，用一個 completion 讓 PID 1 等。')
.code({ file: MAIN, fn: 'static noinline void __ref __noreturn rest_init(void)', focus: {
    args: { has: '.fn		= kernel_init,', refs: ['c-init'] }, c1: { has: 'pid = kernel_clone(&init_args);', refs: ['c-init'] },
    pin: 'set_cpus_allowed_ptr(tsk, cpumask_of(smp_processor_id()));', c2: { has: 'pid = kernel_thread(kthreadd, NULL, NULL, CLONE_FS | CLONE_FILES);', refs: ['c-kt'] },
    done: { has: 'complete(&kthreadd_done);', refs: ['c-done'] }, idle: { has: 'cpu_startup_entry(CPUHP_ONLINE);', refs: ['c-idle'] } },
  skip: [['* We need to spawn init first', 'we schedule it before'], ['* Pin init on the boot CPU', 'CPUs for init to the non'], ['* Enable might_sleep() and smp_processor_id() checks.', 'already, but it']] })
.fig({ type: 'flow', id: 'c', title: 'rest_init 之後', nodes: [
    { id: 'c-boot', label: 'PID 0 init_task', sub: '執行 rest_init', kind: 'code', col: 2, row: 1 },
    { id: 'c-init', label: 'PID 1 kernel_init', sub: '先生出來', kind: 'code', col: 1, row: 2 },
    { id: 'c-kt', label: 'PID 2 kthreadd', sub: '後生出來', kind: 'code', col: 3, row: 2 },
    { id: 'c-done', label: 'kthreadd_done', sub: 'PID 1 在這裡等', kind: 'note', col: 1, row: 3 },
    { id: 'c-idle', label: 'PID 0 進 idle 迴圈', kind: 'ok', col: 2, row: 3 } ],
  edges: [ { from: 'c-boot', to: 'c-init', kind: 'call', route: 'hv' }, { from: 'c-boot', to: 'c-kt', kind: 'call', route: 'hv' }, { from: 'c-init', to: 'c-done', kind: 'pass' }, { from: 'c-boot', to: 'c-idle', kind: 'pass' } ] })
.p('<code>complete()</code> 之前 <code>kernel_init</code> 就可能已經開始跑。它先呼叫 <code>init_userspace_fs()</code>，接著 <code>wait_for_completion(&amp;kthreadd_done)</code>。需要 kthreadd 的工作都在這個等待之後，所以先跑到也沒關係。',
  { cite: [[MAIN, 'init_userspace_fs();'], [MAIN, 'wait_for_completion(&kthreadd_done);']] })
.p('兩個 clone 的差別在 <code>.kthread</code>。<code>kernel_init</code> 用的 <code>kernel_clone_args</code> <b>沒有</b>設它，所以 PID 1 沒有 <code>PF_KTHREAD</code>，之後才能 <code>exec</code> 成 user process。<code>kernel_thread()</code> 會設 <code>.kthread = 1</code>。',
  { cite: [['kernel/fork.c', 'p->flags &= ~PF_KTHREAD;'], ['kernel/fork.c', 'p->flags |= PF_KTHREAD;']] })
.conclude('<b>手法：兩邊互相依賴時，固定建立順序，再用 completion 擋住先跑的那一方。</b>',
  { proof: '兩次 clone 的 flags 是 <code>0x800100</code>（<code>kthread=0</code>）和 <code>0x800700</code>（<code>kthread=1</code>）；之後 <code>pid=1</code> 的 <code>PF_KTHREAD</code> 是 0，<code>pid=2</code> 是 1。' })

.section('讓開機的那條執行流退位成 idle', {
  goal: '<code>start_kernel</code> 這條流程不結束，也不浪費 CPU，而是成為沒事做時執行的 task。',
  problem: '課本的 idle process 像是另外建的一個 process。Linux 沒有建它：開機流程本身就是一個 task。而且 <code>rest_init()</code> 之後不能返回，因為呼叫它的 <code>start_kernel()</code> 所在的記憶體稍後會被釋放。' })
.p('最後兩行：先讓出一次 CPU，然後永遠在 idle 迴圈裡。')
.code({ file: 'kernel/sched/idle.c', fn: 'void cpu_startup_entry(enum cpuhp_state state)', focus: { f: 'current->flags |= PF_IDLE;', l: 'do_idle();' } })
.p('<code>start_kernel</code> 是 <code>__init</code>，開機完會釋放。<code>rest_init</code> 是 <code>__ref noinline</code>，不在那一段。所以 PID 0 停在這裡是安全的。',
  { cite: [MAIN, 'be reaped by free_initmem before the root thread has proceeded to'] })
.fig({ type: 'table', id: 'i', cols: ['函式', '在 __init 區段？', '原因'], rows: [
    { cells: ['<code>start_kernel</code>', '是', '只跑一次'] },
    { cells: ['<code>rest_init</code>', '否', 'PID 0 永遠停在它裡面'] },
    { cells: ['<code>kernel_init</code>', '否', '自己要執行 <code>free_initmem()</code>'] } ] })
.aside('<p><b>寫 <code>__init</code> 程式的規則。</b><code>__init</code> 函式和 <code>__initdata</code> 在開機後消失。非 <code>__init</code> 的程式不能在之後引用它們。build 時 <code>modpost</code> 會報 <code>section mismatch</code>。確定引用只發生在開機期時，才標 <code>__ref</code>，並寫註解說明。</p>', { kind: 'warn' })
.conclude('<b>手法：最後一條執行流不需要「結束」，改派它一個永遠的工作。</b>',
  { proof: 'GDB：<code>&amp;start_kernel</code> 在 <code>[__init_begin, __init_end)</code> 內（1），<code>&amp;rest_init</code> 和 <code>&amp;kernel_init</code> 不在（0、0）。', cite: ['include/linux/init.h', '#define __ref            __section(".ref.text") noinline'] })

.section('叫醒其他 CPU', {
  goal: '第二顆 CPU 開著 MMU、有自己的 stack 和 idle task，加入排程。',
  problem: '其他 CPU 在開機時停在韌體裡。它們醒來時跟開機 CPU 一開始一樣：MMU 關閉，而且沒有 stack。開機 CPU 必須事先把「stack 在哪」放在它找得到的地方。' })
.p('PID 1 的 <code>kernel_init_freeable()</code> 呼叫 <code>smp_init()</code>。它先替開機 CPU 以外的每顆 CPU <code>fork_idle()</code> 一個 idle task（開機 CPU 的 idle 就是 <code>init_task</code>），再一顆顆帶起來。在用 PSCI（arm64 的電源管理韌體介面）的機器上，叫醒就是一次韌體呼叫，參數是進入點的<b>實體位址</b>。',
  { cite: [['kernel/smpboot.c', 'tsk = fork_idle(cpu);'], ['kernel/smpboot.c', 'if (cpu != boot_cpu)']] })
.code({ file: 'arch/arm64/kernel/smp.c', fn: 'int __cpu_up(unsigned int cpu, struct task_struct *idle)', to: 'msecs_to_jiffies(5000));', title: '__cpu_up()（前半）',
  focus: { d: { has: 'secondary_data.task = idle;', refs: ['s-data'] }, b: { has: 'ret = boot_secondary(cpu, idle);', refs: ['s-psci'] }, w: { has: 'wait_for_completion_timeout(&cpu_running,', refs: ['s-done'] } } })
.code({ file: 'arch/arm64/kernel/psci.c', fn: 'static int cpu_psci_cpu_boot(unsigned int cpu)', focus: { pa: { has: 'phys_addr_t pa_secondary_entry = __pa_symbol(secondary_entry);', refs: ['s-psci'] } } })
.p('新 CPU 從 <code>secondary_entry</code> 開始。它走的是開機 CPU 的縮短版：<code>init_kernel_el</code>、<code>__cpu_setup</code>、<code>__enable_mmu</code>（直接用 <code>swapper_pg_dir</code>），然後讀 <code>secondary_data.task</code> 當 <code>current</code>。')
.code({ file: 'arch/arm64/kernel/head.S', fn: 'SYM_FUNC_START_LOCAL(secondary_startup)', end: 'SYM_FUNC_END(secondary_startup)', skip: [['#ifdef CONFIG_ARM64_VA_BITS_52', '#endif']], focus: { m: 'bl	__enable_mmu', sw: 'adrp	x1, swapper_pg_dir' } })
.fig({ type: 'flow', id: 's', title: '兩顆 CPU 的交接', nodes: [
    { id: 's-data', label: 'secondary_data.task', sub: '交接用的全域變數', kind: 'mem', col: 2, row: 1 },
    { id: 's-psci', label: 'PSCI CPU_ON', sub: 'CPU0 發出', kind: 'hw', col: 1, row: 2 },
    { id: 's-sec', label: 'secondary_entry', sub: 'CPU1，MMU 關', kind: 'code', col: 3, row: 2 },
    { id: 's-done', label: 'complete(&cpu_running)', sub: 'CPU1 上線後通知', kind: 'ok', col: 2, row: 3 } ],
  edges: [ { from: 's-psci', to: 's-sec', kind: 'call', label: '叫醒' }, { from: 's-data', to: 's-sec', kind: 'data', route: 'hv' }, { from: 's-sec', to: 's-done', kind: 'call', route: 'vh' } ] })
.aside('<p>開機 CPU 用 <code>wait_for_completion_timeout</code> 等 5 秒。失敗時先讀 <code>secondary_data.status</code>，這是新 CPU 開了 MMU 之後寫的。它仍是初始值時，才讀 <code>__early_cpu_boot_status</code>。後者是 MMU 關閉時寫的，只有兩種原因：不支援這個 page size，或不支援 52-bit VA。</p><p>新 CPU 上線後在 <code>secondary_start_kernel()</code> 註冊自己，最後也進 <code>cpu_startup_entry()</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：先在開機 CPU 上把資源備好，再叫醒對方</b>；新 CPU 不需要配置任何東西。',
  { proof: 'CPU1 停在 <code>secondary_entry</code>：<code>pc=0x4261c5b0</code>、<code>SCTLR.M=0</code>；到 <code>secondary_start_kernel</code> 時 <code>comm=swapper/1</code>，<code>current</code> 等於開機 CPU 放在 <code>secondary_data.task</code> 的指標。' })

.verify('<p><code>verify/run.sh ch03-threads-b1</code>：</p><pre>ch03 rest_init: comm=swapper/0 pid=0 PF_KTHREAD=1\nch03 clone#1 flags=0x800100 fn_is_kernel_init=1 kthread=0\nch03 clone#2 flags=0x800700 fn_is_kthreadd=1 kthread=1\nch03 kernel_init runs as pid=1 PF_KTHREAD=0\nch03 kthreadd runs as pid=2 PF_KTHREAD=1\nch03 secondary_entry: pc=0x4261c5b0 SCTLR.M=0 EL=1 x0(context)=0x0\nch03 secondary_start_kernel: comm=swapper/1 pid=0 PF_KTHREAD=1\nch03 current == secondary_data.task from boot CPU: 1\nch03 secondary pc=0xffff80008004b1e0 SCTLR.M=1 TTBR1=0x42620000 online_cpus=1</pre><p>一條執行流變成：PID 1、PID 2、每顆 CPU 一個 idle。兩顆 CPU 的 idle 都是 <code>pid=0</code>，但各是不同的 <code>task_struct</code>。</p>')
.next('PID 1 現在還是一個 kernel thread，名字還叫 <code>swapper/0</code>。下回看它跑完所有 initcall，然後變成 <code>/init</code>。')
.emit();
