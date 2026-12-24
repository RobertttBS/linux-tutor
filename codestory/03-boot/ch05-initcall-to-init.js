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
.fig({ type: 'memory', id: 'l', title: 'B1 的 initcall 表（數字是項目數）', regions: [
    { id: 'l-early', label: 'early', sub: '42', w: 3, cls: 'hot' }, { id: 'l-pure', label: 'pure', sub: '9', w: 1.5, cls: 'meta' },
    { id: 'l-core', label: 'core', sub: '162', w: 4, cls: 'data' }, { id: 'l-mid', label: 'postcore…fs', sub: '58+140+212+66', w: 8, cls: 'data' },
    { id: 'l-rf', label: 'rootfs', sub: '1', w: 1.5, cls: 'hot' }, { id: 'l-dev', label: 'device', sub: '1164', w: 10, cls: 'data' }, { id: 'l-late', label: 'late', sub: '109', w: 3, cls: 'data' } ] })
.conclude('<b>手法：用 linker section 做「自動收集」的註冊表</b>：加入的一方不用知道走訪的一方。',
  { proof: 'GDB 讀 <code>__initcall_start</code> 的第一格，加上格子位址得到 <code>trace_init_flags_sys_enter</code>，跟 <code>initcall_debug</code> log 的第一個 early initcall 相同。' })

.section('讓初始化依相依順序分批執行', {
  goal: '需要別人的子系統一定在別人之後初始化。',
  problem: '一張表解決了「找得到」，沒解決順序。driver 要先有匯流排，匯流排要先有核心子系統。同時，有些事必須在其他 CPU 醒來之前做完。' })
.p('順序用<b>層級</b>表示。層級越前越早跑。同一層裡只由連結順序決定。',
  { cite: ['Documentation/kbuild/makefiles.rst', 'Link order is significant, because certain functions'] })
.code({ file: INIT, fn: '#define early_initcall(fn)		__define_initcall(fn, early)', from: '#define early_initcall(fn)		__define_initcall(fn, early)', to: '#define late_initcall_sync(fn)		__define_initcall(fn, 7s)', end: '#define late_initcall_sync(fn)', focus: { c: '#define core_initcall(fn)		__define_initcall(fn, 1)', d: '#define device_initcall(fn)		__define_initcall(fn, 6)', r: '#define rootfs_initcall(fn)		__define_initcall(fn, rootfs)' }, title: 'initcall 層級' })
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
.aside('<p><b>寫 driver 時不要靠層級解決 driver 之間的相依。</b>probe 時缺依賴就回傳 <code>-EPROBE_DEFER</code>，driver core 之後會再試。initcall 層級留給子系統本身。</p>', { kind: 'warn' })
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

.section('把 kernel thread 變成第一個 user process', {
  goal: 'PID 1 不換 PID，開始在 EL0 執行 <code>/init</code>。',
  problem: '課本說 init process 是被「建立」的。這裡 PID 1 早就存在，只是在 kernel 裡跑。需要的是把它的位址空間換成使用者程式，並讓它「返回」到 user mode，雖然它從來沒有從 user mode 進來過。' })
.p('<code>kernel_init()</code> 依固定順序找一個能執行的程式：')
.code({ file: MAIN, fn: 'static int __ref kernel_init(void *unused)', from: 'if (ramdisk_execute_command) {', to: '"See Linux Documentation/admin-guide/init.rst for guidance.");', title: 'kernel_init()（節錄：找 init）',
  skip: [['* We try each of these until one succeeds.', 'trying to recover a really broken machine.']],
  focus: { rd: 'ret = run_init_process(ramdisk_execute_command);', ex: 'panic("Requested init %s failed (error %d).",', df: 'ret = run_init_process(CONFIG_DEFAULT_INIT);', s: 'if (!try_to_run_init_process("/sbin/init") ||', p: 'panic("No working init found.  Try passing init= option to kernel. "' } })
.fig({ type: 'table', id: 'ord', cols: ['順序', '來源', '失敗時'], rows: [
    { cells: ['1', '<code>rdinit=</code>，預設 <code>/init</code>（initramfs）', '印錯誤，往下試'] },
    { cells: ['2', '<code>init=</code> 參數', '<b>直接 panic</b>，不往下試'] },
    { cells: ['3', '<code>CONFIG_DEFAULT_INIT</code>（<code>B1</code> 是空字串）', '印錯誤，往下試'] },
    { cells: ['4', '<code>/sbin/init</code>、<code>/etc/init</code>、<code>/bin/init</code>、<code>/bin/sh</code>', '全部失敗就 panic'] } ],
  caption: '任何一個成功就停。' })
.p('<code>run_init_process()</code> 呼叫 <code>kernel_execve()</code>。execve 成功時，它把新的 PC 和 PSTATE（EL0）寫進這個 task kernel stack 頂端的 <code>pt_regs</code>，然後<b>照常返回</b>。',
  { cite: [['arch/arm64/include/asm/processor.h', 'start_thread_common(regs, pc, PSR_MODE_EL0t);'], ['fs/exec.c', 'if (WARN_ON_ONCE(current->flags & PF_KTHREAD))']] })
.p('返回的地方是第一次被排到時走的 <code>ret_from_fork</code>。它呼叫完函式後接著走一般的「回到 user」路徑：')
.code({ file: 'arch/arm64/kernel/entry.S', fn: 'SYM_CODE_START(ret_from_fork)', end: 'SYM_CODE_END(ret_from_fork)', focus: {
    fn: { has: 'blr	x19', refs: ['x-ki'] }, u: { has: 'b	ret_to_user', refs: ['x-user'] } } })
.fig({ type: 'flow', id: 'x', nodes: [
    { id: 'x-rf', label: 'ret_from_fork', kind: 'code', col: 1, row: 1 },
    { id: 'x-ki', label: 'kernel_init', sub: 'x19 指向它', kind: 'code', col: 2, row: 1 },
    { id: 'x-ex', label: 'kernel_execve', sub: '改寫 pt_regs', kind: 'code', col: 3, row: 1 },
    { id: 'x-user', label: 'ret_to_user', sub: 'eret 到 EL0 的 /init', kind: 'ok', col: 2, row: 2 } ],
  edges: [ { from: 'x-rf', to: 'x-ki', kind: 'call' }, { from: 'x-ki', to: 'x-ex', kind: 'call' }, { from: 'x-ex', to: 'x-user', kind: 'pass', label: 'return 0', route: 'vh' } ] })
.aside('<p>PID 1 沒有 <code>PF_KTHREAD</code>（上回），所以能通過 <code>kernel_execve</code> 開頭的檢查。kernel thread 走同一個 <code>ret_from_fork</code>，但它們的函式通常是無窮迴圈，不會走到後面。</p>', { kind: 'deep' })
.conclude('<b>手法：讓第一次進 user 和平常返回 user 走同一條路</b>，不寫特例。',
  { proof: '<code>free_initmem</code> 之後，PID 1 停在 <code>kernel_execve</code>（usermode helper 的呼叫不算）：<code>/init</code>、<code>pid=1</code>、<code>comm=swapper/0</code>、<code>system_state=3</code>（<code>SYSTEM_RUNNING</code>）。開機後 <code>/proc/1/comm</code> 是 <code>init</code>，<code>PPid: 0</code>。' })

.verify('<p><code>verify/run.sh ch03-initcall-b1</code>：</p><pre>ch03 early=42 pure=9 core=162 postcore=58 arch=140 subsys=212 fs=66 rootfs=1 device=1164 late=109\nch03 first early initcall addr=0xffff800082433f20\nch03 free_initmem: pid=1 system_state=2 init_size=4416K\nch03 __init addresses: start_kernel=1 kernel_init=0 rest_init=0\nch03 kernel_execve(/init) pid=1 comm=swapper/0 system_state=3</pre><p>同一個 PID 1 做完收尾（<code>system_state=2</code>，<code>SYSTEM_FREEING_INITMEM</code>），再執行 <code>/init</code>。開機到此結束。</p>')
.emit();
