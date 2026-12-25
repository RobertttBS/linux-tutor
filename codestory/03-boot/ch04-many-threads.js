'use strict';
const { P, r, series } = require('./common');
const MAIN = 'init/main.c';

P.chapter({ series, n: 4 })
.recall('上回說到：記憶體、排程器、中斷、console 都能用了。執行中的仍只有 <code>init_task</code>（PID 0），只有一顆 CPU。')

.section('讓 PID 1 和 kernel thread 的母體出生', {
  goal: '系統多出兩個 task：之後變成 user init 的 PID 1，和負責生所有 kernel thread 的 kthreadd。',
  problem: '之後的初始化需要會睡眠的流程和很多背景 thread。PID 1 按慣例必須是第一個。可是 PID 1 做初始化時又需要建 kernel thread，而建 thread 的是 kthreadd。兩邊互相依賴。' })
.p('<code>rest_init()</code> 先建 PID 1，再建 kthreadd，用一個 completion（可以等待的「完成」旗標）保證 PID 1 用到 kthreadd 時它已經建好。')
.code({ file: MAIN, fn: 'static noinline void __ref __noreturn rest_init(void)', focus: {
    args: { has: '.fn		= kernel_init,', refs: ['c-init'] }, c1: { has: 'pid = kernel_clone(&init_args);', refs: ['c-q1'] },
    pin: 'set_cpus_allowed_ptr(tsk, cpumask_of(smp_processor_id()));', c2: { has: 'pid = kernel_thread(kthreadd, NULL, NULL, CLONE_FS | CLONE_FILES);', refs: ['c-q2'] },
    done: { has: 'complete(&kthreadd_done);', refs: ['c-done'] }, idle: { has: 'cpu_startup_entry(CPUHP_ONLINE);', refs: ['c-idle'] } },
  skip: [['* We need to spawn init first', 'we schedule it before'], ['* Pin init on the boot CPU', 'CPUs for init to the non'], ['* Enable might_sleep() and smp_processor_id() checks.', 'already, but it']] })
.p('新 task 建好不等於開始跑。看 PID 1 和 kthreadd 什麼時候才真的執行：')
.fig({ type: 'timeline', id: 'c',
  title: 'PID 0 讓出 CPU，新 task 才開始跑',
  alt: '時間軸：PID 0 依序建 PID 1、建 kthreadd、呼叫 complete，這段時間兩個新 task 都在排隊；PID 0 讓出 CPU 之後，PID 1 和 kthreadd 才輪流執行',
  width: 390, height: 286,
  legend: '橫軸是時間，不按比例。綠色是正在執行。這時只有一顆 CPU，而且 ④ 之前 PID 0 關著搶佔，所以新 task 只能排隊。讓出之後 PID 1 和 kthreadd 誰先跑不固定，圖畫的是其中一種；kthreadd 開始跑之後的輪流省略。',
  items: {
    v1: { shape: 'vline', x: 84, y: 96, h: 124 }, v2: { shape: 'vline', x: 120, y: 96, h: 124 },
    done: { shape: 'vline', x: 160, y: 96, h: 124 }, give: { shape: 'vline', x: 200, y: 96, h: 124 },
    n1: { shape: 'text', x: 84, y: 20, label: '①' }, n2: { shape: 'text', x: 120, y: 20, label: '②' },
    n3: { shape: 'text', x: 160, y: 20, label: '③' }, n4: { shape: 'text', x: 200, y: 20, label: '④' },
    l0: { shape: 'text', x: 4, y: 56, label: 'PID 0', anchor: 'start', size: 14 },
    l1: { shape: 'text', x: 4, y: 96, label: 'PID 1', anchor: 'start', size: 14 },
    l2: { shape: 'text', x: 4, y: 136, label: 'PID 2', anchor: 'start', size: 14 },
    boot: { shape: 'bar', x: 50, y: 56, w: 150, h: 28, tone: 'ok', label: 'rest_init' },
    idle: { shape: 'bar', x: 202, y: 56, w: 184, h: 28, tone: 'mute', label: '沒事做時才輪到它' },
    q1: { shape: 'bar', x: 84, y: 96, w: 116, h: 28, label: '排隊' },
    init: { shape: 'bar', x: 202, y: 96, w: 108, h: 28, tone: 'ok', label: 'kernel_init' },
    q2: { shape: 'bar', x: 120, y: 136, w: 190, h: 28, label: '排隊' },
    kt: { shape: 'bar', x: 312, y: 136, w: 74, h: 28, tone: 'ok', label: 'kthreadd' },
    k1: { shape: 'text', x: 4, y: 186, label: '① 建 PID 1', anchor: 'start', size: 14 },
    k2: { shape: 'text', x: 4, y: 212, label: '② 建 PID 2（kthreadd）', anchor: 'start', size: 14 },
    k3: { shape: 'text', x: 4, y: 238, label: '③ complete(&kthreadd_done)', anchor: 'start', size: 14 },
    k4: { shape: 'text', x: 4, y: 264, label: '④ schedule_preempt_disabled()：讓出 CPU', anchor: 'start', size: 14 } },
  edges: {}, hot: ['give'],
})
.p('<code>complete()</code> 之前 <code>kernel_init</code> 還不會開始跑。PID 0 從開機起就關著搶佔，timer 中斷也不會把它換下來。其他 CPU 這時還沒啟動，要等 PID 1 跑起來才由它叫醒。所以新 task 只能排隊，直到 PID 0 用 <code>schedule_preempt_disabled()</code> 讓出 CPU。',
  { cite: [['kernel/sched/core.c', 'init_idle_preempt_count(idle, cpu);'], [MAIN, 'schedule_preempt_disabled();']] })
.p('<code>kernel_init</code> 仍然會呼叫 <code>wait_for_completion(&amp;kthreadd_done)</code>。這時 completion 已經完成，所以它不會真的睡著。這一行把「kthreadd 要先建好」寫成保證，不必依賴排程的時機。需要 kthreadd 的工作都放在它之後。',
  { cite: [MAIN, 'wait_for_completion(&kthreadd_done);'] })
.p('兩個 clone 的差別在 <code>.kthread</code>。<code>kernel_init</code> 用的 <code>kernel_clone_args</code> <b>沒有</b>設它，所以 PID 1 沒有 <code>PF_KTHREAD</code>，之後才能 <code>exec</code> 成 user process。<code>kernel_thread()</code> 會設 <code>.kthread = 1</code>。',
  { cite: [['kernel/fork.c', 'p->flags &= ~PF_KTHREAD;'], ['kernel/fork.c', 'p->flags |= PF_KTHREAD;']] })
.conclude('<b>手法：兩邊互相依賴時，固定建立順序，再用 completion 寫成保證，不依賴誰先被排到。</b>',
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
  focus: { d: { has: 'secondary_data.task = idle;', refs: ['ap-data'] }, b: { has: 'ret = boot_secondary(cpu, idle);', refs: ['ap-cpu1'] }, w: { has: 'wait_for_completion_timeout(&cpu_running,', refs: ['ap-cpu0'] } } })
.code({ file: 'arch/arm64/kernel/psci.c', fn: 'static int cpu_psci_cpu_boot(unsigned int cpu)', focus: { pa: { has: 'phys_addr_t pa_secondary_entry = __pa_symbol(secondary_entry);', refs: ['ap-cpu1'] } } })
.p('新 CPU 從 <code>secondary_entry</code> 開始。它走的是開機 CPU 的縮短版：<code>init_kernel_el</code>、<code>__cpu_setup</code>、<code>__enable_mmu</code>（直接用 <code>swapper_pg_dir</code>），然後讀 <code>secondary_data.task</code> 當 <code>current</code>。')
.code({ file: 'arch/arm64/kernel/head.S', fn: 'SYM_FUNC_START_LOCAL(secondary_startup)', end: 'SYM_FUNC_END(secondary_startup)', skip: [['#ifdef CONFIG_ARM64_VA_BITS_52', '#endif']], focus: { m: 'bl	__enable_mmu', sw: 'adrp	x1, swapper_pg_dir' } })
.p('把兩邊合起來看。注意 CPU1 什麼時候才有 stack：')
.fig({ type: 'anim', id: 'ap',
  title: 'CPU1 醒來後，自己去拿 stack',
  alt: 'CPU0 先把 CPU1 的 idle task 指標放進 secondary_data.task，再叫醒 CPU1；CPU1 開了 MMU 之後讀這個指標，得到自己的 stack，最後通知 CPU0',
  width: 390, height: 276,
  legend: '第 1 步在 smp_init()，第 5 到 7 步在 head.S，都不在列出的程式碼裡。CPU0 等待和 CPU1 開機其實同時進行。畫的是用 PSCI、第一顆被叫醒的 CPU。省略 CPU1 開 MMU 時暫用的 idmap。',
  code: { cite: 'arch/arm64/kernel/smp.c', lines: [
    'secondary_data.task = idle;',
    'ret = boot_secondary(cpu, idle);',
    'wait_for_completion_timeout(&cpu_running,',
    'complete(&cpu_running);' ] },
  items: {
    ram: { shape: 'box', x: 195, y: 212, w: 382, h: 112 },
    rt: { shape: 'text', x: 14, y: 256, label: 'RAM', anchor: 'start', size: 14 },
    cpu0: { shape: 'box', x: 101, y: 44, w: 140, h: 54, label: 'CPU0', sub: '執行 PID 1', tone: 'accent' },
    cpu1: { shape: 'box', x: 306, y: 44, w: 156, h: 54, label: 'CPU1', sub: '停在韌體裡', tone: 'mute' },
    data: { shape: 'box', x: 101, y: 206, w: 186, h: 54, label: 'secondary_data.task', sub: '空' },
    idle: { shape: 'box', x: 317, y: 206, w: 130, h: 54, label: 'idle task', sub: '含 CPU1 的 stack', tone: 'ok' } },
  edges: {
    'cpu0-data': { from: 'cpu0', to: 'data', label: '寫入' }, 'data-idle': { from: 'data', to: 'idle' },
    'cpu0-cpu1': { from: 'cpu0', to: 'cpu1', label: '叫醒' }, 'cpu1-data': { from: 'cpu1', to: 'data', label: '讀' },
    'cpu1-idle': { from: 'cpu1', to: 'idle', label: 'sp' }, 'cpu1-cpu0': { from: 'cpu1', to: 'cpu0', label: '通知' } },
  hidden: ['cpu0-data', 'data-idle', 'cpu0-cpu1', 'cpu1-data', 'cpu1-idle', 'cpu1-cpu0'],
  steps: [
    { say: 'CPU0 已經在 RAM 裡建好 CPU1 的 idle task，連 stack 都配好了。CPU1 還停在韌體裡。', hot: ['idle'] },
    { say: 'CPU0 把 idle task 的指標放進全域變數。這是雙方約定好的地方。', line: 0, show: ['cpu0-data', 'data-idle'], set: { data: { sub: '指向 idle task', tone: 'accent' } }, hot: ['data'] },
    { say: 'CPU0 請韌體叫醒 CPU1。只給進入點的實體位址，沒有把 stack 傳過去。', line: 1, hide: ['cpu0-data'], show: ['cpu0-cpu1'], hot: ['cpu0-cpu1'] },
    { say: 'CPU0 開始等 CPU1 的通知，最多 5 秒。', line: 2, hide: ['cpu0-cpu1'], set: { cpu0: { sub: '等通知', tone: 'warn' } }, hot: ['cpu0'] },
    { say: '另一邊，CPU1 從 secondary_entry 開始跑。MMU 關著，也沒有 stack。', set: { cpu1: { sub: 'MMU 關，沒有 stack', tone: 'red' } }, hot: ['cpu1'] },
    { say: 'CPU1 自己設好暫存器，直接用現成的 swapper_pg_dir 打開 MMU。還是沒有 stack。', set: { cpu1: { sub: 'MMU 開，沒有 stack', tone: 'warn' } }, hot: ['cpu1'] },
    { say: 'CPU1 讀約定好的變數，拿到 idle task，把它設成 current，sp 指到它的 stack。', show: ['cpu1-data', 'cpu1-idle'], set: { cpu1: { sub: 'MMU 開，有 stack', tone: 'ok' } }, hot: ['cpu1-data', 'cpu1-idle'] },
    { say: 'CPU1 標記自己上線，然後通知 CPU0。CPU0 繼續往下走，CPU1 之後進 idle 迴圈。', line: 3, hide: ['cpu1-data'], show: ['cpu1-cpu0'], set: { cpu0: { sub: '執行 PID 1', tone: 'accent' } }, hot: ['cpu1-cpu0'] } ],
})
.p('叫醒時只給了進入點。stack 是 CPU1 開了 MMU 之後，自己從 <code>secondary_data.task</code> 找到的。')
.aside('<p>開機 CPU 用 <code>wait_for_completion_timeout</code> 等 5 秒。失敗時先讀 <code>secondary_data.status</code>，這是新 CPU 開了 MMU 之後寫的。它仍是初始值時，才讀 <code>__early_cpu_boot_status</code>。後者是 MMU 關閉時寫的，只有兩種原因：不支援這個 page size，或不支援 52-bit VA。</p><p>新 CPU 上線後在 <code>secondary_start_kernel()</code> 註冊自己，最後也進 <code>cpu_startup_entry()</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：先在開機 CPU 上把資源備好，再叫醒對方</b>；新 CPU 不需要配置任何東西。',
  { proof: 'CPU1 停在 <code>secondary_entry</code>：<code>pc=0x4261c5b0</code>、<code>SCTLR.M=0</code>；到 <code>secondary_start_kernel</code> 時 <code>comm=swapper/1</code>，<code>current</code> 等於開機 CPU 放在 <code>secondary_data.task</code> 的指標。' })

.verify('<p><code>verify/run.sh ch03-threads-b1</code>：</p><pre>ch03 rest_init: comm=swapper/0 pid=0 PF_KTHREAD=1\nch03 clone#1 flags=0x800100 fn_is_kernel_init=1 kthread=0\nch03 clone#2 flags=0x800700 fn_is_kthreadd=1 kthread=1\nch03 kernel_init runs as pid=1 PF_KTHREAD=0\nch03 kthreadd runs as pid=2 PF_KTHREAD=1\nch03 secondary_entry: pc=0x4261c5b0 SCTLR.M=0 EL=1 x0(context)=0x0\nch03 secondary_start_kernel: comm=swapper/1 pid=0 PF_KTHREAD=1\nch03 current == secondary_data.task from boot CPU: 1\nch03 secondary pc=0xffff80008004b1e0 SCTLR.M=1 TTBR1=0x42620000 online_cpus=1</pre><p>一條執行流變成：PID 1、PID 2、每顆 CPU 一個 idle。兩顆 CPU 的 idle 都是 <code>pid=0</code>，但各是不同的 <code>task_struct</code>。</p>')
.next('PID 1 現在還只在 kernel 裡跑，名字還叫 <code>swapper/0</code>。下回看它跑完所有 initcall，然後變成 <code>/init</code>。')
.emit();
