'use strict';
const { trace } = require('./project');
const HEAD = 'arch/arm64/kernel/head.S', MAIN = 'init/main.c';
const T = trace({
  kind: 'overview', title: 'Ch3 開機總覽：從 primary_entry 到 /init',
  gist: 'kernel 先開 MMU，再依相依順序叫起子系統，最後讓一個 kernel thread 變成第一個使用者程式。',
  lanes: ['開機 CPU（PID 0）', 'PID 1', 'CPU1'],
  variant: 'Linux 7.4（87b69755cfd3），arm64，build B1，QEMU virt，2 顆 CPU',
  scale: '位址和狀態取自 B1 在 QEMU 上的 GDB 量測（verify/ch03-*）；方塊大小不代表記憶體大小',
  notes: ['不含 ACPI、EFI stub、KASLR、從 EL2 開機的 VHE 切換細節', '每一步的 MMU 欄位指開機 CPU0，除非另外寫明'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在跑、MMU 開了沒', layout: require('./layout'), legend: '' });
T.fn('pe', { file: HEAD, name: 'primary_entry', start: 85, end: 131 });
T.fn('ps', { file: HEAD, name: '__primary_switch', start: 507, end: 522 });
T.fn('pd', { file: HEAD, name: '__primary_switched', start: 219, end: 247 });
T.fn('mk', { file: 'arch/arm64/kernel/pi/map_kernel.c', name: 'map_kernel()', start: 39, end: 140 });
T.fn('sk', { file: MAIN, name: 'start_kernel()', start: 1014, end: 1220 });
T.fn('ri', { file: MAIN, name: 'rest_init()', start: 751, end: 803 });
T.fn('kf', { file: MAIN, name: 'kernel_init_freeable()', start: 1716, end: 1776 });
T.fn('ki', { file: MAIN, name: 'kernel_init()', start: 1624, end: 1700 });
T.fn('il', { file: MAIN, name: 'do_initcall_level()', start: 1482, end: 1500 });
T.fn('cu', { file: 'arch/arm64/kernel/smp.c', name: '__cpu_up()', start: 113, end: 175 });
T.anchors({
  entry: ['pe', 86, 'bl	record_mmu_state'],
  idmap: ['pe', 95, 'bl	__pi_create_init_idmap'],
  cpu: ['pe', 128, 'bl	__cpu_setup'],
  on: ['ps', 510, 'bl	__enable_mmu'],
  map: ['mk', 138, 'idmap_cpu_replace_ttbr1((phys_addr_t)swapper_pg_dir);'],
  high: ['ps', 521, 'br	x8'],
  task: ['pd', 221, 'init_cpu_task x4, x5, x6'],
  sa: ['sk', 1035, 'setup_arch(&command_line);'],
  mm: ['sk', 1090, 'mm_core_init();'],
  sch: ['sk', 1110, 'sched_init();'],
  irq: ['sk', 1188, 'local_irq_enable();'],
  clone: ['ri', 767, 'pid = kernel_clone(&init_args);'],
  kt: ['ri', 780, 'pid = kernel_thread(kthreadd, NULL, NULL, CLONE_FS | CLONE_FILES);'],
  idle: ['ri', 800, 'schedule_preempt_disabled();'],
  early: ['kf', 1735, 'do_pre_smp_initcalls();'],
  smp: ['kf', 1738, 'smp_init();'],
  cup: ['cu', 126, 'ret = boot_secondary(cpu, idle);'],
  lv: ['kf', 1746, 'do_basic_setup();'],
  free: ['ki', 1643, 'free_initmem();'],
  ex: ['ki', 1661, 'ret = run_init_process(ramdisk_execute_command);'],
});

const v = { mmu: '關', cur: '（還沒有）', pc: '實體位址', m1: '—', c1: '韌體中', vals: {} };
const step = (a, text, o) => {
  Object.assign(v, o.set || {});
  Object.assign(v.vals, o.vals || {});
  const values = Object.assign({ 'cpu0.mmu': v.mmu, 'cpu0.cur': v.cur, 'cpu0.pc': v.pc, 'cpu1.mmu': v.m1, 'cpu1.cur': v.c1 }, v.vals);
  const { set, vals, active, focus, ...rest } = o;
  T.step(a, text, Object.assign({ exec: 'narr', P: { map: { active: active || [], focus: focus || [], values } } }, rest));
};

T.phase('① MMU 關著');
step('entry', 'bootloader 把 <code>x0</code> 設成 FDT 位址後跳進 Image。<code>primary_entry</code> 先記下 MMU 狀態，把 <code>x0</code> 存到 <code>x21</code>。',
  { short: '交棒', simple: 'CPU 接手時什麼保護都沒開，kernel 先把交來的資料收好。', active: ['jump'], focus: ['cpu0', 'fdt'], lane: 0 });
step('idmap', '<code>__pi_create_init_idmap</code> 建一張虛擬位址等於實體位址的早期表。',
  { short: 'idmap', simple: '先做一張「位址不變」的對照表，當作過橋用。', active: ['mkpt'], focus: ['pgt'], vals: { pgt: 'init_idmap' }, lane: 0 });
step('cpu', '<code>__cpu_setup</code> 設好 <code>MAIR_EL1</code>、<code>TCR_EL1</code>，回傳 <code>SCTLR_EL1</code> 該有的值。MMU 仍然關著。',
  { short: 'cpu setup', simple: '把記憶體屬性和位址寬度設好，開關先不撥。', focus: ['cpu0.mmu'], lane: 0 });
T.phase('② 開 MMU、搬到高位址');
step('on', '<code>__enable_mmu</code> 把 idmap 裝進 <code>TTBR0</code> 再寫 <code>SCTLR_EL1</code>。PC 還在低位址，但 idmap 讓它抓得到。',
  { short: '開 MMU', simple: '打開位址轉換，因為對照表不變位址，程式照常往下跑。', set: { mmu: '開（idmap）' }, focus: ['cpu0.mmu', 'pgt'], lane: 0,
    ask: '打開 MMU 後的下一條指令，用哪個位址抓？', answer: '同一個低位址。idmap 的虛擬位址等於實體位址，所以 CPU0 的「PC 在」沒有變。' });
step('map', '<code>early_map_kernel</code> 在 C 裡建正式映射：先可寫、重定位、再改成唯讀可執行，最後裝上 <code>swapper_pg_dir</code>。',
  { short: '正式映射', simple: '再建一張正式的對照表，程式區最後只能讀和執行。', active: ['mkpt'], focus: ['pgt'], vals: { pgt: 'swapper + idmap' }, lane: 0, set: { mmu: '開（swapper + idmap）' } });
step('high', '<code>ldr x8, =__primary_switched</code> 加 <code>br x8</code>：PC 跳到連結時的高位址。',
  { short: '跳高位址', simple: '一個跳躍，程式就搬到正式的位址上。', set: { pc: '高位址' }, focus: ['cpu0.pc'], lane: 0 });
step('task', '<code>init_cpu_task</code> 把 <code>sp_el0</code> 指到靜態的 <code>init_task</code>，換上它的 stack。',
  { short: 'current', simple: '開機這條流程有了身分：它是第零號工作。', set: { cur: 'init_task (0)' }, vals: { t0: '初始化中' }, focus: ['cpu0.cur', 't0'], lane: 0 });
T.phase('③ start_kernel');
step('sa', '<code>setup_arch()</code> 讀 FDT，把 RAM 記進 <code>memblock</code>，建 linear map，拆掉 idmap。',
  { short: '讀 FDT', simple: '讀硬體描述，搞清楚有多少記憶體。', active: ['rdfdt'], focus: ['fdt', 'kern'], vals: { kern: 'memblock', pgt: 'swapper' }, set: { mmu: '開（swapper）' }, lane: 0 });
step('mm', '<code>mm_core_init()</code>：<code>memblock</code> 的空頁交給 buddy，接著建 SLUB。',
  { short: '配置器', simple: '把開機用的簡易配置器換成正式的。', active: ['init'], focus: ['kern'], vals: { kern: '＋buddy、slab' }, lane: 0 });
step('sch', '<code>sched_init()</code> 建 runqueue，並把 <code>init_task</code> 登記成這顆 CPU 的 idle task。',
  { short: '排程器', simple: '排程器在中斷進來之前先準備好。', active: ['init'], focus: ['kern', 't0'], vals: { kern: '＋排程器' }, lane: 0 });
step('irq', '<code>init_IRQ</code>、<code>time_init</code> 之後 <code>local_irq_enable()</code>。',
  { short: '開中斷', simple: '中斷和時鐘開始運作。', active: ['init'], focus: ['kern'], vals: { kern: '＋IRQ、timer' }, lane: 0 });
T.phase('④ 多個執行流');
step('clone', '<code>rest_init()</code> 用 <code>kernel_clone</code> 建 PID 1，入口是 <code>kernel_init</code>。它沒有 <code>PF_KTHREAD</code>。',
  { short: '建 PID 1', simple: '生出第一號工作，它以後會變成使用者程式。', active: ['mk1'], focus: ['t1'], vals: { t1: 'kernel_init', t0: '建 task' }, lane: 0 });
step('kt', '再建 <code>kthreadd</code>（PID 2），然後 <code>complete(&amp;kthreadd_done)</code>。PID 1 在這之前會等。',
  { short: '建 kthreadd', simple: '生出專門幫忙建背景工作的第二號工作。', active: ['mk2'], focus: ['t2', 't1'], vals: { t2: 'kthreadd', t1: '等 kthreadd' }, lane: 0 });
step('idle', '<code>init_task</code> 先用 <code>schedule_preempt_disabled()</code> 讓出 CPU，PID 1 得以執行。它再被排到時，進 <code>cpu_startup_entry()</code> 的 idle 迴圈。',
  { short: '變 idle', simple: '開機流程退位，沒事做時才輪到它。', set: { cur: 'PID 1' }, vals: { t0: 'idle 迴圈', t1: '執行中' }, focus: ['t0', 'cpu0.cur'], lane: 0 });
T.phase('⑤ PID 1 完成初始化');
step('early', 'PID 1 先跑 <code>early_initcall</code>（此時仍只有一顆 CPU）。',
  { short: 'early', simple: '先跑一批只能單顆 CPU 做的初始化。', active: ['walk'], focus: ['ic'], vals: { ic: 'early（42）' }, lane: 1 });
step('cup', '<code>smp_init()</code> 走到 <code>__cpu_up()</code>：把 idle task 放進 <code>secondary_data</code>，用 PSCI 叫醒 CPU1。',
  { short: '叫醒 CPU1', simple: '替第二顆 CPU 備好工作，然後叫醒它。', active: ['wake'], focus: ['cpu1'], lane: 1,
    set: { m1: '關 → 開（swapper）', c1: 'swapper/1 (idle)' } });
step('lv', '<code>do_basic_setup()</code> 依序跑 <code>pure</code> 到 <code>late</code> 各層 initcall。',
  { short: 'initcall', simple: '按層級把各子系統和驅動程式初始化完。', active: ['walk'], focus: ['ic', 't1'], vals: { ic: 'pure → late' }, lane: 1,
    cite: [[MAIN, 'for (fn = initcall_levels[level]; fn < initcall_levels[level+1]; fn++)']] });
step('free', '<code>free_initmem()</code> 釋放 <code>__init</code> 區段，<code>mark_readonly()</code> 把 rodata 改唯讀。',
  { short: '收尾', simple: '只在開機用的記憶體還回去，唯讀資料上鎖。', vals: { ic: '已釋放' }, focus: ['ic'], lane: 1 });
step('ex', '<code>run_init_process()</code> → <code>kernel_execve("/init")</code>。同一個 PID 1 返回到 EL0。',
  { short: 'exec init', simple: '第一號工作換上使用者程式，開機完成。', active: ['exec'], focus: ['user', 't1'], vals: { t1: 'exec /init' }, lane: 1,
    ask: '/init 的 PID 是多少？', answer: '1。<code>kernel_execve</code> 只換位址空間，不建新 task。量到 <code>pid=1 comm=swapper/0</code>。' });
T.emit(__dirname + '/overview.html');
