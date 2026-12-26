'use strict';
const { P, r, series } = require('./common');
const MAIN = 'init/main.c';
const INIT = 'include/linux/init.h';

P.chapter({ series, n: 5 })
.recall('上回說到：PID 1 正在執行 <code>kernel_init()</code>，它還是一個沒有使用者位址空間的 task。另一顆 CPU 已經上線。')

.section('讓子系統自己登記初始化函式', {
  goal: '新增一個子系統或 driver 時，只改自己的檔案，開機程式就會呼叫到它。',
  problem: '課本的開機程式是一串直接呼叫。Linux 有上千個可選的子系統，<code>.config</code> 決定哪些編進去。如果用一個中央函式列出全部呼叫，每加一個 driver 都要改它，還要配一堆 <code>#ifdef</code>。' })
.p('做法是讓每個檔案用巨集「登記」。巨集在特定名稱的 section 放一個指向函式的項目：')
.code({ file: INIT, fn: '#define ____define_initcall(fn, __stub, __name, __sec)		\\', from: '#define ____define_initcall(fn, __stub, __name, __sec)		\\', to: 'static_assert(__same_type(initcall_t, &fn));',
  focus: { sec: { has: 'asm(".section', refs: ['l-early'] }, off: '".long	" __stringify(__stub) " - .	\\n"	\\' }, title: '____define_initcall（PREL32 版本，節錄）' })
.p('arm64 有 <code>CONFIG_HAVE_ARCH_PREL32_RELOCATIONS</code>，所以項目不是 8 位元組指標，而是 4 位元組的「函式位址 − 這一格的位址」。表小一半，也不需要開機時重定位。')
.p('linker script 把同名 section 排在一起，前後放符號：')
.code({ file: 'include/asm-generic/vmlinux.lds.h', fn: '#define INIT_CALLS_LEVEL(level)', from: '#define INIT_CALLS_LEVEL(level)', to: '__initcall_end = .;',
  focus: { s: { has: '__initcall##level##_start = .;', refs: ['l-core'] }, k: 'KEEP(*(.initcall##level##.init))			\\', e: { has: '__initcall_start = .;', refs: ['l-early'] }, rf: 'INIT_CALLS_LEVEL(rootfs)				\\' } })
.p('<code>KEEP</code> 是 linker script 指令：即使沒有任何程式引用，也不要當死碼丟掉。這些項目只靠前後的符號被走訪，所以一定要加。')
.p('表是怎麼收集出來的，見 Ch1 第 3 回的 initcall 表。這裡看收好之後，哪個迴圈走哪一段：')
.fig({ type: 'tree', id: 'l', title: 'B1 的 initcall 表，由兩個迴圈分段走',
  alt: '第一個迴圈在其他 CPU 上線前走完 early。第二個迴圈在上線後從 pure 走到 late，共 8 輪，每輪一層，只有第 6 輪同時走 fs 和 rootfs',
  width: 390, height: 508,
  legend: '左欄就是記憶體裡的表，上面是低位址，格子高度不按項目數。右欄是走到它的那一輪。do_initcalls() 由 do_basic_setup() 呼叫。',
  items: {
    a: { shape: 'box', x: 195, y: 41, w: 378, h: 74 },
    at: { shape: 'text', x: 16, y: 20, label: '第一個迴圈：do_pre_smp_initcalls()', size: 14, anchor: 'start' },
    early: { shape: 'box', x: 112, y: 54, w: 192, h: 30, label: 'early：42 項', tone: 'accent' },
    smp: { shape: 'text', x: 195, y: 97, label: '↓ 其他 CPU 上線 ↓', size: 14 },
    b: { shape: 'box', x: 195, y: 309, w: 378, h: 382 },
    bt: { shape: 'text', x: 16, y: 136, label: '第二個迴圈：do_initcalls()，一輪走一層', size: 14, anchor: 'start' },
    pure: { shape: 'box', x: 112, y: 170, w: 192, h: 30, label: 'pure：9 項' },
    core: { shape: 'box', x: 112, y: 208, w: 192, h: 30, label: 'core：162 項' },
    postcore: { shape: 'box', x: 112, y: 246, w: 192, h: 30, label: 'postcore：58 項' },
    arch: { shape: 'box', x: 112, y: 284, w: 192, h: 30, label: 'arch：140 項' },
    subsys: { shape: 'box', x: 112, y: 322, w: 192, h: 30, label: 'subsys：212 項' },
    fs: { shape: 'box', x: 112, y: 360, w: 192, h: 30, label: 'fs：66 項' },
    rootfs: { shape: 'box', x: 112, y: 398, w: 192, h: 30, label: 'rootfs：1 項' },
    device: { shape: 'box', x: 112, y: 436, w: 192, h: 30, label: 'device：1164 項' },
    late: { shape: 'box', x: 112, y: 474, w: 192, h: 30, label: 'late：109 項' },
    r0: { shape: 'box', x: 298, y: 170, w: 150, h: 30, label: '第 1 輪' },
    r1: { shape: 'box', x: 298, y: 208, w: 150, h: 30, label: '第 2 輪' },
    r2: { shape: 'box', x: 298, y: 246, w: 150, h: 30, label: '第 3 輪' },
    r3: { shape: 'box', x: 298, y: 284, w: 150, h: 30, label: '第 4 輪' },
    r4: { shape: 'box', x: 298, y: 322, w: 150, h: 30, label: '第 5 輪' },
    r5: { shape: 'box', x: 298, y: 379, w: 150, h: 68, label: '第 6 輪' },
    r6: { shape: 'box', x: 298, y: 436, w: 150, h: 30, label: '第 7 輪' },
    r7: { shape: 'box', x: 298, y: 474, w: 150, h: 30, label: '第 8 輪' } },
  edges: {}, hot: ['rootfs', 'r5'] })
.p('同一張表分兩次走。' + r('l-early', '<code>early</code>') + ' 在其他 CPU 上線前走完，其餘的在上線後走。' + r('l-rootfs', '<code>rootfs</code>') + ' 沒有自己的一輪，跟著 <code>fs</code> 走。為什麼要分層，下一節說明。')
.conclude('<b>手法：用 linker section 做「自動收集」的註冊表</b>：加入的一方不用知道走訪的一方。',
  { proof: 'GDB 讀 <code>__initcall_start</code> 的第一格，加上格子位址得到 <code>trace_init_flags_sys_enter</code>，跟 <code>initcall_debug</code> log 的第一個 early initcall 相同。' })

.section('讓初始化依相依順序分批執行', {
  goal: '需要別人的子系統一定在別人之後初始化。',
  problem: '一張表解決了「找得到」，沒解決順序。driver 要先有匯流排，匯流排要先有 kernel 子系統。同時，有些事必須在其他 CPU 醒來之前做完。' })
.p('順序用<b>層級</b>表示。層級越前越早跑。同一層再分兩段：一般項目先跑，名字帶 <code>_sync</code> 的最後跑。每一段裡才由連結順序決定。',
  { cite: [['include/asm-generic/vmlinux.lds.h', 'KEEP(*(.initcall##level##s.init))'], ['Documentation/kbuild/makefiles.rst', 'Link order is significant, because certain functions']] })
.code({ file: INIT, fn: '#define early_initcall(fn)		__define_initcall(fn, early)', from: '#define early_initcall(fn)		__define_initcall(fn, early)', to: '#define late_initcall_sync(fn)		__define_initcall(fn, 7s)', end: '#define late_initcall_sync(fn)', focus: { c: '#define core_initcall(fn)		__define_initcall(fn, 1)', d: '#define device_initcall(fn)		__define_initcall(fn, 6)', r: '#define rootfs_initcall(fn)		__define_initcall(fn, rootfs)' }, title: 'initcall 層級' })
.p('例如序列埠的 PL011 driver 用 <code>arch_initcall</code> 登記，依 device tree 建立裝置的函式用 <code>arch_initcall_sync</code>。所以裝置出現時，driver 已經登記好。B1 開機加 <code>initcall_debug</code>，log 裡 <code>pl011_init</code>（0.469 秒）排在 <code>of_platform_default_populate_init</code>（0.475 秒）前面。',
  { cite: [['drivers/tty/serial/amba-pl011.c', 'arch_initcall(pl011_init);'], ['drivers/of/platform.c', 'arch_initcall_sync(of_platform_default_populate_init);']] })
.p('內建 driver 的 <code>module_init()</code> 就是 <code>device_initcall()</code>。',
  { cite: ['include/linux/module.h', '#define module_init(x)', 89] })
.p('<code>early</code> 層單獨在其他 CPU 啟動前跑。其餘層在 <code>do_basic_setup()</code>：')
.code({ file: MAIN, fn: 'static noinline void __init kernel_init_freeable(void)', near: 1716, from: 'smp_prepare_cpus(setup_max_cpus);', to: 'do_basic_setup();', focus: { e: { has: 'do_pre_smp_initcalls();', refs: ['o-early'] }, s: { has: 'smp_init();', refs: ['o-smp'] }, b: { has: 'do_basic_setup();', refs: ['o-rest'] } } })
.code({ file: MAIN, fn: 'static void __init do_initcall_level(int level, char *command_line)', focus: { loop: 'for (fn = initcall_levels[level]; fn < initcall_levels[level+1]; fn++)' } })
.fig({ type: 'flow', id: 'o', nodes: [
    { id: 'o-early', label: 'early', sub: '只有 CPU0', kind: 'code', col: 1, row: 1 },
    { id: 'o-smp', label: 'smp_init', sub: '其他 CPU 上線', kind: 'note', col: 2, row: 1 },
    { id: 'o-rest', label: 'pure → late', sub: 'do_basic_setup', kind: 'code', col: 3, row: 1 } ],
  edges: [ { from: 'o-early', to: 'o-smp', kind: 'pass' }, { from: 'o-smp', to: 'o-rest', kind: 'pass' } ] })
.aside('<p><b>層級表裡沒有 <code>rootfs</code>。</b><code>initcall_levels[]</code> 只有 <code>0</code> 到 <code>7</code> 的起點。<code>rootfs</code> 那一段夾在 <code>fs</code> 和 <code>device</code> 中間，所以它跟著 <code>fs</code> 層一起跑。<code>initcall_debug</code> 裡 <code>fs</code> 層有 67 個呼叫，就是 66 + 1。</p>', { kind: 'deep' })
.aside('<p><b>寫 driver 時不要靠層級解決 driver 之間的相依。</b>probe（driver 接手一個裝置時的初始化函式）裡缺依賴就回傳 <code>-EPROBE_DEFER</code>，driver core 之後會再試。initcall 層級留給子系統本身。</p>', { kind: 'warn' })
.conclude('<b>手法：用少數幾個有名字的階段表達順序</b>，不維護完整的相依圖。',
  { proof: '<code>initcall_debug</code> 依序印出 <code>early</code>、<code>pure</code>、<code>core</code>、<code>postcore</code>、<code>arch</code>、<code>subsys</code>、<code>fs</code>、<code>device</code>、<code>late</code>；<code>Bringing up secondary CPUs</code> 出現在 <code>early</code> 之後、<code>pure</code> 之前。', cite: ['Documentation/driver-api/driver-model/driver.rst', '-EPROBE_DEFER if the driver depends on'] })

.section('收掉只在開機用的東西，並鎖上唯讀', {
  goal: '<code>__init</code> 的記憶體還給配置器，唯讀資料真的不能寫。',
  problem: '上千個 initcall 只跑一次，留著是浪費，也給攻擊者更多可利用的指令。有些變數開機時要寫、之後不該再改。這些都要在最後一個使用者跑完後才能處理。' })
.p('<code>kernel_init()</code> 在 <code>kernel_init_freeable()</code> 返回後收尾。第一步是等非同步的初始化：')
.code({ file: MAIN, fn: 'static int __ref kernel_init(void *unused)', from: 'async_synchronize_full();', to: 'system_state = SYSTEM_RUNNING;', title: 'kernel_init()（節錄：收尾）', focus: { w: { has: 'async_synchronize_full();', refs: ['f-wait'] }, fr: { has: 'free_initmem();', refs: ['f-free'] }, ro: { has: 'mark_readonly();', refs: ['f-ro'] } } })
.fig({ type: 'flow', id: 'f', nodes: [
    { id: 'f-wait', label: '等 async 工作', sub: '一般 domain 的', kind: 'note', col: 1, row: 1 },
    { id: 'f-free', label: 'free_initmem', sub: '4416K 還回去', kind: 'mem', col: 2, row: 1 },
    { id: 'f-ro', label: 'mark_readonly', sub: 'rodata 改唯讀', kind: 'ok', col: 3, row: 1 } ],
  edges: [ { from: 'f-wait', to: 'f-free', kind: 'pass' }, { from: 'f-free', to: 'f-ro', kind: 'pass' } ] })
.p('<code>async_synchronize_full()</code> 不可省：<code>__init</code> 函式可以用 <code>async_schedule()</code> 把工作丟到背景。如果先釋放記憶體，背景工作會執行到已經釋放的頁。',
  { cite: [MAIN, '/* need to finish all async __init code before freeing the memory */'] })
.p('它<b>只等有登記的 domain</b>。解 initramfs 用的是 <code>ASYNC_DOMAIN_EXCLUSIVE</code>，不在其中。等它的是前面 <code>kernel_init_freeable()</code> 裡的 <code>wait_for_initramfs()</code>。自己開 exclusive domain 時，也要自己同步。',
  { cite: [['init/initramfs.c', 'static ASYNC_DOMAIN_EXCLUSIVE(initramfs_domain);'], ['include/linux/async.h', 'this domain does not participate in async_synchronize_full'], [MAIN, 'wait_for_initramfs();'], ['kernel/async.c', 'if (domain->registered)']] })
.p('<code>__ro_after_init</code> 的變數就在 rodata 這一段。開機時可寫，<code>mark_readonly()</code> 之後寫入會 fault。開機後不再改的函式指標和設定值都應該標它。',
  { cite: ['include/linux/cache.h', '#define __ro_after_init __section(".data..ro_after_init")'] })
.aside('<p>arm64 的 <code>free_initmem()</code> 還會 <code>vunmap_range()</code> 掉 <code>__init</code> 的虛擬範圍，但保留位址區域不讓 module 用。所以誤呼叫 <code>__init</code> 函式會當場 fault，不會默默執行到別人的內容。</p>', { kind: 'deep' })
.conclude('<b>手法：開機期可寫、可執行的東西，用完就收回權限。</b>',
  { proof: 'GDB：<code>__init_end − __init_begin</code> = 4416K，跟 log 的 <code>Freeing unused kernel memory: 4416K</code> 相同；之後 log 是 <code>Checked W+X mappings: passed</code>。', cite: ['arch/arm64/mm/init.c', 'vunmap_range((u64)__init_begin, (u64)__init_end);'] })

.section('讓 PID 1 從 kernel 走進 user，成為第一個 user process', {
  goal: 'PID 1 不換 PID，開始在 EL0 執行 <code>/init</code>。',
  problem: '課本說 init process 是被「建立」的。這裡 PID 1 早就存在，只是在 kernel 裡跑。需要的是把它的位址空間換成使用者程式，並讓它「返回」到 user mode，雖然它從來沒有從 user mode 進來過。' })
.p('<code>kernel_init()</code> 依固定順序找一個能執行的程式：')
.code({ file: MAIN, fn: 'static int __ref kernel_init(void *unused)', from: 'if (ramdisk_execute_command) {', to: '"See Linux Documentation/admin-guide/init.rst for guidance.");', title: 'kernel_init()（節錄：找 init）',
  skip: [['* We try each of these until one succeeds.', 'trying to recover a really broken machine.']],
  focus: { rd: 'ret = run_init_process(ramdisk_execute_command);', ex: 'panic("Requested init %s failed (error %d).",', df: 'ret = run_init_process(CONFIG_DEFAULT_INIT);', s: 'if (!try_to_run_init_process("/sbin/init") ||', p: 'panic("No working init found.  Try passing init= option to kernel. "' } })
.fig({ type: 'table', id: 'ord', cols: ['順序', '來源', '失敗時'], rows: [
    { cells: ['1', '<code>rdinit=</code>，預設 <code>/init</code>（initramfs）', '分兩種，見下段'] },
    { cells: ['2', '<code>init=</code> 參數', '<b>直接 panic</b>，不往下試'] },
    { cells: ['3', '<code>CONFIG_DEFAULT_INIT</code>（<code>B1</code> 是空字串）', '印錯誤，往下試'] },
    { cells: ['4', '<code>/sbin/init</code>、<code>/etc/init</code>、<br><code>/bin/init</code>、<code>/bin/sh</code>', '全部失敗就 panic'] } ],
  caption: '任何一個成功就停。' })
.p('第 1 列有兩種失敗。檔案不存在或不能執行時，更早的 <code>kernel_init_freeable()</code> 就跳過它，改去掛載 root 檔案系統。所以忘了放 <code>/init</code> 時，log 裡不會有 <code>Failed to execute /init</code>。檔案在但執行失敗，才會印這一行，再往下試。',
  { cite: [[MAIN, 'ramdisk_command_access = init_eaccess(ramdisk_execute_command);'], [MAIN, 'pr_err("Failed to execute %s (error %d)\\n",']] })
.p('<code>run_init_process()</code> 呼叫 <code>kernel_execve()</code>。execve 成功時，它把新的 PC 和 PSTATE（EL0）寫進這個 task kernel stack 頂端的 <code>pt_regs</code>，然後<b>照常返回</b>。',
  { cite: [['arch/arm64/include/asm/processor.h', 'start_thread_common(regs, pc, PSR_MODE_EL0t);'], ['fs/exec.c', 'if (WARN_ON_ONCE(current->flags & PF_KTHREAD))']] })
.p('返回的地方是第一次被排到時走的 <code>ret_from_fork</code>。它呼叫完函式後接著走一般的「回到 user」路徑：')
.code({ file: 'arch/arm64/kernel/entry.S', fn: 'SYM_CODE_START(ret_from_fork)', end: 'SYM_CODE_END(ret_from_fork)', focus: {
    fn: { has: 'blr	x19', refs: ['exec-ki'] }, u: { has: 'b	ret_to_user', refs: ['exec-cpu'] } } })
.p('看 ' + r('exec-regs', '<code>pt_regs</code>') + ' 什麼時候從空的變成填好的：')
.fig({ type: 'anim', id: 'exec',
  title: '先把 user 現場填好，再照常「返回」user',
  alt: 'PID 1 的 kernel stack 頂端有一格空的 pt_regs。kernel_execve 換上 /init 的位址空間，把進入點、EL0 和 user stack 填進 pt_regs，函式照常返回，最後 CPU 從 pt_regs 載回現場，到 EL0 執行 /init',
  width: 390, height: 316,
  legend: 'stack 只畫頂端，往下長；pt_regs 只畫三格。畫的是 kernel 在 EL1 的情況（B1）。「不合法」是建立 PID 1 時故意填的，誤用這份現場會當場出錯。',
  code: { cite: 'arch/arm64/kernel/entry.S', lines: [
    'bl	schedule_tail',
    'cbz	x19, 1f',
    'mov	x0, x20',
    'blr	x19',
    'bl	asm_exit_to_user_mode',
    'b	ret_to_user' ],
  src: [null, 'cbz	x19, 1f				// not a kernel thread', null, null, null, null] },
  items: {
    stack: { shape: 'box', x: 106, y: 164, w: 196, h: 288 },
    st: { shape: 'text', x: 106, y: 38, label: 'PID 1 的 kernel stack', size: 14 },
    regs: { shape: 'box', x: 106, y: 126, w: 184, h: 136 },
    rt: { shape: 'text', x: 106, y: 73, label: 'pt_regs（user 現場）', size: 14 },
    pc: { shape: 'box', x: 106, y: 101, w: 172, h: 30, label: 'pc：0' },
    mode: { shape: 'box', x: 106, y: 135, w: 172, h: 30, label: '模式：不合法' },
    usp: { shape: 'box', x: 106, y: 169, w: 172, h: 30, label: 'sp：0' },
    ki: { shape: 'box', x: 106, y: 222, w: 172, h: 34, label: 'kernel_init()' },
    ex: { shape: 'box', x: 106, y: 268, w: 172, h: 34, label: 'kernel_execve()' },
    mm: { shape: 'box', x: 309, y: 101, w: 146, h: 56, label: '位址空間', sub: '沒有自己的', tone: 'mute' },
    cpu: { shape: 'box', x: 309, y: 245, w: 146, h: 60, label: 'CPU：EL1', sub: 'ret_from_fork' } },
  edges: {
    'pc-mm': { from: 'pc', to: 'mm' },
    load: { from: 'regs', to: 'cpu', label: '載回' } },
  hidden: ['ki', 'ex', 'pc-mm', 'load'],
  steps: [
    { say: 'PID 1 第一次被排到，從 ret_from_fork 開始。stack 頂端早就留了 pt_regs 給 user 現場，但裡面是空的。', line: 0, hot: ['regs'] },
    { say: '呼叫 x19 指的函式，也就是 kernel_init()。這個位址是建立 PID 1 時放的。', line: 3, show: ['ki'], set: { cpu: { sub: 'kernel_init' } }, hot: ['ki'] },
    { say: 'kernel_init() 做完初始化，呼叫 kernel_execve() 執行 /init。', line: 3, show: ['ex'], set: { cpu: { sub: 'kernel_execve' } }, hot: ['ex'] },
    { say: 'execve 換上 /init 的位址空間。task 還是同一個，PID 還是 1。', line: 3, set: { mm: { sub: '/init 的', tone: 'accent' } }, hot: ['mm'] },
    { say: 'execve 把 user 現場填進 pt_regs：從 /init 的進入點開始、EL0、用 user stack。CPU 這時還在 kernel。', line: 3,
      set: { pc: { label: 'pc：/init 進入點', tone: 'accent' }, mode: { label: '模式：EL0', tone: 'accent' }, usp: { label: 'sp：user stack', tone: 'accent' } }, show: ['pc-mm'], hot: ['regs'] },
    { say: 'execve 成功，回傳 0。kernel_init() 也跟著返回，回到 ret_from_fork，往下走。', line: 4, hide: ['ki', 'ex'], set: { cpu: { sub: 'ret_from_fork' } }, hot: ['cpu'] },
    { say: 'ret_to_user 把 pt_regs 載回暫存器，最後 eret。CPU 到 EL0，從 /init 的進入點開始執行。', line: 5, show: ['load'],
      set: { cpu: { label: 'CPU：EL0', sub: '/init', tone: 'ok' } }, hot: ['load', 'cpu'] } ] })
.p('PID 1 不必「從 user 進來過」：現場由 execve 填好，返回時照著載入就到了 user。fork 出來的 user 行程第一次執行也走 <code>ret_from_fork</code>，差別是它的 <code>pt_regs</code> 抄自父行程（Ch4 第 2 回）。')
.p('execve 填的進入點不一定是 <code>/init</code> 自己的。本教材的 <code>/init</code> 是腳本，進入點是直譯器 <code>/bin/sh</code> 的；動態連結的程式則先進動態連結器。')
.aside('<p>PID 1 沒有 <code>PF_KTHREAD</code>（上回），所以能通過 <code>kernel_execve</code> 開頭的檢查。kernel thread 走同一個 <code>ret_from_fork</code>，但它們的函式通常是無窮迴圈，不會走到後面。</p>', { kind: 'deep' })
.conclude('<b>手法：讓第一次進 user 和平常返回 user 走同一條路</b>，不寫特例。',
  { proof: '<code>free_initmem</code> 之後，PID 1 停在 <code>kernel_execve</code>（不算 usermode helper，也就是 kernel 自己啟動的使用者程式）：<code>/init</code>、<code>pid=1</code>、<code>comm=swapper/0</code>、<code>system_state=3</code>（<code>SYSTEM_RUNNING</code>）。開機後 <code>/proc/1/comm</code> 是 <code>init</code>，<code>PPid: 0</code>。' })

.verify('<p><code>verify/run.sh ch03-initcall-b1</code>：</p><pre>ch03 early=42 pure=9 core=162 postcore=58 arch=140 subsys=212 fs=66 rootfs=1 device=1164 late=109\nch03 first early initcall addr=0xffff800082433f20\nch03 free_initmem: pid=1 system_state=2 init_size=4416K\nch03 __init addresses: start_kernel=1 kernel_init=0 rest_init=0\nch03 kernel_execve(/init) pid=1 comm=swapper/0 system_state=3</pre><p>同一個 PID 1 做完收尾（<code>system_state=2</code>，<code>SYSTEM_FREEING_INITMEM</code>），再執行 <code>/init</code>。開機到此結束。</p>')
.emit();
