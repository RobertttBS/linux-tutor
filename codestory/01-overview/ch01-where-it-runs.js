'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const HEAD = 'arch/arm64/kernel/head.S';
const STUB = 'arch/arm64/kernel/hyp-stub.S';
const SYS = 'arch/arm64/kernel/syscall.c';

P.chapter({ series: __dirname + '/series.json', n: 1 })

.section('讓 user 程式只能從一個門進來', {
  goal: '知道 <code>read()</code> 從使用者程式走到檔案系統共同層，中間經過哪些函式。',
  problem: '課本說：系統呼叫是一個 trap，kernel 查一張表再呼叫對應的函式。這張表在哪裡？在 7.4 的原始碼裡，從 trap 到表之間又有幾層？' })
.p('arm64 把權限分成 exception level（EL）。EL0 是使用者程式，數字越大權限越高。使用者程式執行 <code>svc</code> 指令時，CPU 跳到 kernel 設定好的例外向量。C 程式接手的第一個函式先讀 <code>esr_el1</code>，看進來的原因：')
.code({ title: 'el0t_64_sync_handler()（節錄）', file: 'arch/arm64/kernel/entry-common.c', fn: 'asmlinkage void noinstr el0t_64_sync_handler(struct pt_regs *regs)', to: 'el0_da(regs, esr);',
  focus: { esr: 'unsigned long esr = read_sysreg(esr_el1);', svc: 'el0_svc(regs);' },
  note: '名字裡的 <code>el0t_64_sync</code>：來自 EL0、64 位元、同步例外。缺頁也走這個函式，只是原因碼不同。' })
.p('系統呼叫號碼放在暫存器 <code>x8</code>。幾層函式之後，它被當成陣列索引：')
.code({ file: SYS, fn: 'static void invoke_syscall(struct pt_regs *regs, unsigned int scno,', focus: {
    chk: 'if (likely(scno < sc_nr)) {', idx: 'syscall_fn = syscall_table[array_index_nospec(scno, sc_nr)];', call: 'ret = __invoke_syscall(regs, syscall_fn);' } })
.p('先檢查號碼在範圍內，再用 <code>array_index_nospec()</code> 取值。後者讓 CPU 在猜測執行時也不能讀到陣列外面。<b>來自使用者的數字要先檢查再用</b>，你自己寫 ioctl 時也一樣。')
.p('表本身是一個函式指標陣列。先全部填「沒有這個系統呼叫」，再用 include 進來的清單逐一覆蓋：')
.code({ file: 'arch/arm64/kernel/sys.c', fn: 'const syscall_fn_t sys_call_table[__NR_syscalls] = {', focus: {
    all: '[0 ... __NR_syscalls - 1] = __arm64_sys_ni_syscall,', inc: '#include <asm/syscall_table_64.h>' } })
.fig({ type: 'chain', id: 'bt', title: 'read() 進來的實際呼叫鏈（GDB backtrace）', items: [
  { id: 'b0', fn: 'el0t_64_sync', file: 'entry.S', depth: 0, note: '組語向量入口' },
  { id: 'b1', fn: 'el0t_64_sync_handler() → el0_svc()', file: 'entry-common.c', depth: 1 },
  { id: 'b2', fn: 'do_el0_svc() → invoke_syscall()', file: 'syscall.c', depth: 2, note: '查 sys_call_table' },
  { id: 'b3', fn: '__arm64_sys_read()', file: 'read_write.c', depth: 3, note: 'SYSCALL_DEFINE3(read) 產生' },
  { id: 'b4', fn: 'ksys_read()', file: 'read_write.c', depth: 4, note: '從這裡開始與架構無關' },
  { id: 'b5', fn: 'vfs_read()', file: 'read_write.c', depth: 5, cls: 'hot', note: '檔案系統的共同入口（第 4 回）' } ] })
.aside('<p>你在原始碼裡找不到 <code>__arm64_sys_read</code> 這幾個字。它由 <code>SYSCALL_DEFINE3(read, …)</code> 展開產生。找某個系統呼叫的實作時，搜 <code>SYSCALL_DEFINE</code> 加名稱。</p>', { kind: 'note' })
.conclude('系統呼叫的門只有一個：例外向量。號碼經過範圍檢查後索引 <code>sys_call_table</code>，之後才進入跨架構的程式。',
  { proof: 'GDB 停在 <code>vfs_read</code>，backtrace 由內到外是 <code>vfs_read ← ksys_read ← __arm64_sys_read ← invoke_syscall ← do_el0_svc ← el0_svc ← el0t_64_sync_handler ← el0t_64_sync</code>（<code>verify/run.sh ch01-read-b1</code>，中間的 inline 層省略）。' })

.section('讓開機時不管在哪一層都走到一致的起點', {
  goal: '不管 bootloader 把 CPU 停在 EL1 還是 EL2，kernel 都能進入一個自己設定好的狀態，並記住原本在哪一層。',
  problem: '<code>Documentation/arch/arm64/booting.rst</code> 允許兩種進入方式：EL2（建議）或 EL1。EL2 是虛擬化那一層。kernel 不能假設是哪一種。' })
.p('開機早期有一個函式專門處理。<code>mrs</code> 是讀系統暫存器的指令，<code>eret</code> 是「從例外返回」：它依 <code>spsr</code> 和 <code>elr</code> 兩個暫存器決定返回到哪一層的哪個位址。')
.code({ file: HEAD, fn: 'SYM_FUNC_START(init_kernel_el)', from: 'SYM_FUNC_START(init_kernel_el)', to: 'eret', end: 'SYM_FUNC_END(init_kernel_el)',
  focus: { cur: 'mrs	x1, CurrentEL', br: 'b.eq	init_el2', one: 'mov	w0, #BOOT_CPU_MODE_EL1' } })
.p('原本在 EL1：設定好暫存器，回傳 <code>BOOT_CPU_MODE_EL1</code>。這台機器上 kernel 碰不到 EL2。')
.p('原本在 EL2：走另一段。它在 EL2 裝一張很小的向量表（hyp stub），然後假裝「從 EL1 來的例外要返回」，用 <code>eret</code> <b>降到 EL1</b>：')
.code({ file: HEAD, fn: 'SYM_FUNC_START(init_kernel_el)', from: '/* Hypervisor stub */', to: 'isb', toNear: 307, end: 'SYM_FUNC_END(init_kernel_el)', title: 'init_el2（節錄：裝 hyp stub）',
  focus: { stub: 'adr_l	x0, __hyp_stub_vectors', vbar: 'msr	vbar_el2, x0' },
  note: '<code>vbar_el2</code> 是 EL2 的向量表位址。之後在 EL1 執行 <code>hvc</code> 指令，就會進到這張表。' })
.p('降下去之前回傳 <code>BOOT_CPU_MODE_EL2</code>。C 這邊把每顆 CPU 的模式記在 <code>__boot_cpu_mode</code>，之後用它回答「我們有沒有 EL2 可用」。')
.fig({ type: 'table', id: 'fork', title: '開機時的權限層', cols: ['bootloader 交棒時', 'kernel 早期做什麼', '之後'], rows: [
  { id: 'n-el1', cells: ['EL1', '留在 EL1', '一直在 EL1'] },
  { id: 'n-el2', cells: ['EL2', '裝 hyp stub，先降到 EL1', '能用 VHE 就由 <code>finalise_el2</code> 升回 EL2'] } ] })
.conclude('開機一律先整理出一個 EL1 環境，另外用 <code>__boot_cpu_mode</code> 記住 EL2 可不可用。',
  { proof: 'QEMU 預設機型：<code>__boot_cpu_mode = 0xe11,0xe11</code>（EL1）。加 <code>-M virt,virtualization=on</code>：<code>0xe12,0xe12</code>（EL2）。' })

.section('讓能力夠的 CPU 把整個 kernel 留在最高層', {
  goal: 'CPU 支援 VHE 時，kernel 本身跑在 EL2。',
  problem: '如果 kernel 在 EL1、KVM 的一部分在 EL2，每次進出虛擬機都要跨層切換。VHE（Virtualization Host Extensions）讓 EL2 能直接當一般作業系統的 kernel 層用。那就該搬上去。' })
.p('<code>init_kernel_el()</code> 之後，MMU 開好，<code>__primary_switched</code> 在進 <code>start_kernel()</code> 之前呼叫 <code>finalise_el2</code>：')
.code({ file: HEAD, fn: 'SYM_FUNC_START_LOCAL(__primary_switched)', from: 'mov	x0, x20', fromNear: 242, to: 'bl	start_kernel', end: 'SYM_FUNC_END(__primary_switched)',
  focus: { fin: 'bl	finalise_el2			// Prefer VHE if possible' } })
.p('<code>finalise_el2</code> 只在兩個條件都成立時動作：開機時在 EL2，而且現在在 EL1。它用 <code>hvc</code> 回到剛才裝的 stub：')
.code({ file: STUB, fn: 'SYM_FUNC_START(finalise_el2)', end: 'SYM_FUNC_END(finalise_el2)',
  focus: { c1: 'cmp	w0, #BOOT_CPU_MODE_EL2', c2: 'cmp	x0, #CurrentEL_EL1', hvc: 'hvc	#0' } })
.p('stub 裡先確認 CPU 真的有 VHE，沒有就放棄。有的話，改掉「例外返回時要回到哪一層」，讓原本該回 EL1 的 <code>eret</code> 回到 EL2：')
.code({ file: STUB, fn: 'SYM_CODE_START_LOCAL(__finalise_el2)', end: 'SYM_CODE_END(__finalise_el2)', from: '// Needs to be VHE capable, obviously', to: 'b	enter_vhe',
  skip: [['0:	// Check whether we only want the hypervisor to run VHE, not the kernel', '// Hack the exception return to stay at EL2']],
  focus: { vh: 'check_override id_aa64mmfr1 ID_AA64MMFR1_EL1_VH_SHIFT 0f 1f x1 x2', el2h: 'mov	x1, #PSR_MODE_EL2h', spsr: 'msr	spsr_el1, x0' } })
.p('呼叫者完全不知道發生什麼事。它執行一條 <code>hvc</code>，返回後下一條指令照跑，只是已經在 EL2。')
.fig({ type: 'table', id: 'cfg', title: '同一個 B1 映像，三種 QEMU 設定', cols: ['QEMU 參數', 'CPU 進入點', 'kernel 執行在', 'KVM 開機訊息'], rows: [
  { id: 't1', cells: ['（預設，<code>-cpu cortex-a57</code>）', 'EL1', '<b>EL1</b>', '<code>HYP mode not available</code>'] },
  { id: 't2', cells: ['<code>-M virt,virtualization=on</code>', 'EL2', '<b>EL1</b>（a57 沒有 VHE）', '<code>Hyp nVHE mode initialized</code>'] },
  { id: 't3', cells: ['<code>-M virt,virtualization=on -cpu max</code>', 'EL2', '<b>EL2</b>', '<code>VHE mode initialized</code>'], cls: 'hot' } ] })
.p('最後一種設定從 EL2 進來，最後也在 EL2，中間卻先降到 EL1。看 CPU 在哪一層，以及每一層的 MMU 和向量表何時準備好：')
.fig({ type: 'anim', id: 'el',
  title: '先在 EL1 設好環境，再整套搬上 EL2（-cpu max，預設命令列）',
  alt: '開機的 CPU 從 EL2 降到 EL1，在 EL1 打開 MMU、裝好向量表，再經由留在 EL2 的 stub 回到 EL2，並把 EL1 的設定搬上去',
  width: 390, height: 296,
  legend: '只畫開機的那顆 CPU，並假設韌體交棒時 MMU 是關的（EFI 開機時可能是開的）。省略一起搬的 page table 位址等暫存器，和程式碼行尾的註解。CPU 沒有 VHE 時沒有第 7 步：stub 回傳錯誤，CPU 回到 EL1 繼續開機。',
  code: { cite: 'arch/arm64/kernel/head.S', lines: [
    'mrs	x1, CurrentEL',
    'msr	vbar_el2, x0',
    'eret',
    'bl	__enable_mmu',
    'msr	vbar_el1, x8',
    'bl	finalise_el2',
    'bl	start_kernel' ],
    src: [ null, null, null, null, 'msr	vbar_el1, x8			// vector table address', 'bl	finalise_el2			// Prefer VHE if possible', null ] },
  items: {
    b2: { shape: 'box', x: 195, y: 66, w: 380, h: 116 },
    b1: { shape: 'box', x: 195, y: 230, w: 380, h: 116 },
    t2: { shape: 'text', x: 18, y: 24, label: 'EL2（權限較高）', size: 14, anchor: 'start' },
    t1: { shape: 'text', x: 18, y: 188, label: 'EL1', size: 14, anchor: 'start' },
    cpu: { shape: 'circle', x: 52, y: 78, r: 28, label: 'CPU', tone: 'black' },
    m2: { shape: 'box', x: 158, y: 78, w: 100, h: 56, label: 'MMU', sub: '關' },
    v2: { shape: 'box', x: 298, y: 78, w: 140, h: 56, label: '向量表', sub: '未設' },
    m1: { shape: 'box', x: 158, y: 242, w: 100, h: 56, label: 'MMU', sub: '關' },
    v1: { shape: 'box', x: 298, y: 242, w: 140, h: 56, label: '向量表', sub: '未設' },
    how: { shape: 'text', x: 52, y: 148, label: 'eret ↓', size: 16 },
    mv: { shape: 'text', x: 228, y: 148, label: '↑ 設定搬上去 ↑', size: 16 } },
  edges: {},
  hidden: ['how', 'mv'],
  steps: [
    { say: '韌體把 CPU 交給 kernel。kernel 讀 CurrentEL，發現自己在 EL2。', line: 0, hot: ['cpu'] },
    { say: '離開前先在 EL2 裝一張小向量表 hyp stub。降下去之後，要靠它才回得來。', line: 1, set: { v2: { sub: 'hyp stub', tone: 'warn' } }, hot: ['v2'] },
    { say: 'eret 讓 CPU 降到 EL1。stub 留在 EL2 等著。', line: 2, show: ['how'], set: { cpu: { y: 242 } }, hot: ['cpu'] },
    { say: '在 EL1 打開 MMU。只有 EL1 的開了，EL2 的仍是關。', line: 3, hide: ['how'], set: { m1: { sub: '開', tone: 'ok' } }, hot: ['m1'] },
    { say: '裝上 kernel 真正的向量表 vectors。EL1 的環境設好了。', line: 4, set: { v1: { sub: 'vectors', tone: 'ok' } }, hot: ['v1'] },
    { say: 'finalise_el2 執行 hvc，CPU 進入 EL2 的 stub。這一層的 MMU 還是關的。', line: 5, show: ['how'], set: { how: { label: 'hvc ↑' }, cpu: { y: 78 } }, hot: ['cpu'] },
    { say: 'stub 確認 CPU 有 VHE，把 EL1 的設定搬上來：先是向量表，最後打開 MMU。EL1 那套不再使用。', line: 5, hide: ['how'], show: ['mv'],
      set: { m2: { sub: '開', tone: 'ok' }, v2: { sub: 'vectors', tone: 'ok' }, m1: { sub: '關', tone: 'mute' }, v1: { sub: '不再使用', tone: 'mute' } }, hot: ['mv', 'm2', 'v2'] },
    { say: 'stub 結尾另有一條 eret（在 hyp-stub.S，這裡沒列）。stub 改了返回層，所以它回到 EL2，接著進入 start_kernel()。', line: 6, hide: ['mv'], hot: ['cpu'] } ],
})
.p('先降再升，所以不管有沒有 VHE，都用同一段程式在 EL1 設好環境。有 VHE 的 CPU 最後才把結果搬到 EL2。第 1 步 MMU 關著，是 <code>booting.rst</code> 的要求。', { cite: ['Documentation/arch/arm64/booting.rst', 'The MMU must be off.'] })
.aside('<p>第 7 步先設定 <code>HCR_EL2</code> 開啟 VHE。之後寫 <code>vbar_el1</code> 這個名字，實際寫到的是 EL2 的暫存器。原本 EL1 的值要用 <code>vbar_el12</code> 這類名字讀。</p>', { kind: 'deep' })
.aside('<p>寫 arch 相關程式時不要假設 kernel 在 EL1。用 <code>is_kernel_in_hyp_mode()</code>（讀 <code>CurrentEL</code>）或 <code>has_vhe()</code> 判斷。開機訊息 <code>CPU: All CPU(s) started at EL2</code> 說的是<b>進入點</b>，不是 kernel 現在的位置。上面表格的第二列就是例子。</p>', { kind: 'warn' })
.aside('<p>升級只在 kernel 支援 VHE 的路徑上做。另有 <code>hVHE</code> 覆寫：只讓 hypervisor 用 VHE 格式，kernel 留在 EL1。上面略過的那一段就在檢查它。</p>', { kind: 'deep' })
.conclude('<b>kernel 在哪一層是開機時決定的</b>。預設情況：從 EL2 開機且 CPU 有 VHE，kernel 在 EL2；否則在 EL1。命令列 <code>kvm-arm.mode=nvhe</code> 可以讓允許的 CPU 留在 EL1。課本的「kernel = EL1」只對一部分機器成立。',
  { cite: ['arch/arm64/kernel/pi/idreg-override.c', '"kvm_arm.mode=nvhe",'], proof: 'GDB 讀 <code>$cpsr</code> 的 EL 欄位，停在 <code>vfs_read</code> 時：三種設定依序是 1、1、2（<code>verify/run.sh ch01-el-b1 ch01-el-virt-b1 ch01-el-vhe-b1</code>）。' })

.section('讓使用者給的值先被檢查才能用', {
  goal: '知道 <code>read(fd, buf, n)</code> 的三個參數怎麼進到 kernel，以及為什麼不能直接用。',
  problem: '參數是使用者程式放在暫存器裡的值。<code>buf</code> 是一個使用者位址。壞的或惡意的程式可以放任何數字，包括指向 kernel 資料的位址。' })
.p('進入例外時，組語把所有暫存器存成一個 <code>struct pt_regs</code>，放在目前 task 的 kernel stack 上。<code>x8</code> 是號碼，<code>x0</code>、<code>x1</code>、<code>x2</code> 是參數。<code>SYSCALL_DEFINE3</code> 產生的包裝函式從這裡取出，轉成宣告的型別：')
.code({ title: '__SYSCALL_DEFINEx（前半）', file: 'arch/arm64/include/asm/syscall_wrapper.h', fn: '#define __SYSCALL_DEFINEx(x, name, ...)', end: 'return __se_sys##name(SC_ARM64_REGS_TO_ARGS',
  focus: { regs: 'return __se_sys##name(SC_ARM64_REGS_TO_ARGS(x,__VA_ARGS__));	\\' },
  note: '<code>##</code> 是巨集的字串接合。<code>name</code> 是 <code>_read</code> 時，產生的函式就是 <code>__arm64_sys_read</code>。' })
.p('到 <code>vfs_read()</code> 時，第一件事是檢查。檢查不過就回傳負的錯誤碼：')
.code({ title: 'vfs_read()（前半：檢查）', file: 'fs/read_write.c', fn: 'ssize_t vfs_read(struct file *file, char __user *buf, size_t count, loff_t *pos)', to: 'count =  MAX_RW_COUNT;', focus: {
    mode: 'if (!(file->f_mode & FMODE_READ))', acc: 'if (unlikely(!access_ok(buf, count)))', cap: 'if (count > MAX_RW_COUNT)' } })
.p('型別上的 <code>__user</code> 是給靜態分析工具 sparse 看的記號：這個指標不能直接解參考。<code>access_ok()</code> 只檢查整段範圍在不在使用者位址空間：')
.code({ file: 'include/asm-generic/access_ok.h', fn: 'static inline int __access_ok(const void __user *ptr, unsigned long size)', focus: { lim: 'unsigned long limit = TASK_SIZE_MAX;' } })
.p('它<b>不</b>保證那些頁存在。真正的複製要用 <code>copy_to_user()</code> 或 <code>copy_from_user()</code>。複製途中可能缺頁，handler 可能要從磁碟讀頁。')
.p('所以它有一條硬規則。這幾個函式開頭都呼叫 <code>might_fault()</code>，意思是「這裡可能睡眠」：')
.code({ file: 'include/linux/uaccess.h', fn: '_inline_copy_to_user(void __user *to, const void *from, unsigned long n)', focus: { mf: 'might_fault();', ok: 'if (access_ok(to, n)) {' } })
.p('回傳值是<b>沒有複製成功的位元組數</b>，不是錯誤碼。慣用寫法是 <code>if (copy_to_user(...)) return -EFAULT;</code>。持有 spinlock 或在中斷處理裡不能呼叫它。')
.aside('<p>arm64 可以用硬體擋住 kernel 意外讀寫使用者記憶體（PAN）。一般的 <code>copy_to_user()</code>、<code>get_user()</code> 不關掉它。它們用 <code>sttr</code>、<code>ldtr</code> 指令，以使用者權限存取（<code>arch/arm64/lib/copy_to_user.S</code>、<code>asm/uaccess.h</code>）。只有少數走 <code>uaccess_enable_privileged()</code> 的存取（例如 CPU 沒有 LSUI 指令時的 futex）暫時關掉 PAN。LSUI 是以使用者權限做 atomic 存取的指令，有它就不必關。<code>uaccess_ttbr0_enable()</code> 只服務軟體模擬的 PAN，B1 沒開。本教材的 <code>cortex-a57</code> VM 沒有 PAN。</p>', { kind: 'deep' })
.conclude('<b>手法：邊界上只檢查一次，並用型別標出「還沒被信任」的指標。</b>任何來自使用者的長度、索引、指標都要先過檢查。',
  { proof: 'GDB 停在 <code>__arm64_sys_read</code>：<code>x8=63</code>（<code>__NR_read</code>）、<code>x0=10</code>、<code>x2=1023</code>，EL=1（<code>verify/run.sh ch01-syscall-b1</code>）。' })

.section('讓所有 CPU 對權限層有一致的答案', {
  goal: '知道 kernel 怎麼判斷「整台機器能不能用 EL2」，以及不一致時會怎樣。',
  problem: '上一步記下了一顆 CPU 的進入層。機器有很多顆 CPU。hypervisor 必須裝在每一顆上。如果韌體讓某些 CPU 從 EL2 進、某些從 EL1 進，就不能用。' })
.p('<code>__boot_cpu_mode</code> 有<b>兩格</b>。進 EL1 的 CPU 寫第 0 格，進 EL2 的寫第 1 格：')
.code({ file: HEAD, fn: 'SYM_FUNC_START_LOCAL(set_cpu_boot_mode_flag)', end: 'SYM_FUNC_END(set_cpu_boot_mode_flag)', focus: { el2: 'add	x1, x1, #4', st: 'str	w0, [x1]			// Save CPU boot mode' } })
.p('兩格的初值分別是 EL2 和 EL1 的代碼。所有 CPU 都寫過之後，兩格相等才代表大家一樣：', { cite: ['arch/arm64/mm/mmu.c', 'u32 __boot_cpu_mode[] = { BOOT_CPU_MODE_EL2, BOOT_CPU_MODE_EL1 };'] })
.p('初值故意填成相反的兩個值。由上往下看四種情況，藍色是被 CPU 寫過的格：')
.fig({ type: 'tree', id: 'mode',
  title: '兩格相等，才代表所有 CPU 從同一層進來',
  alt: '__boot_cpu_mode 兩格在四種情況下的值：初值是 EL2 和 EL1；全部從 EL1 進變成兩格 EL1；全部從 EL2 進變成兩格 EL2；兩種都有時是 EL1 和 EL2，不相等',
  width: 390, height: 312,
  legend: '每一列是同一個陣列 __boot_cpu_mode 的一種可能結果，不是先後順序。記憶體裡的數值：EL1 是 0xe11，EL2 是 0xe12。兩種都有時，EL2 也當成不可用。CPU 有 VHE 時可能更早就出錯，見下文。',
  items: {
    h0: { shape: 'text', x: 162, y: 16, label: '[0]', size: 16 }, h1: { shape: 'text', x: 246, y: 16, label: '[1]', size: 16 },
    s0: { shape: 'text', x: 162, y: 40, label: 'EL1 來的寫', size: 13 }, s1: { shape: 'text', x: 246, y: 40, label: 'EL2 來的寫', size: 13 },
    hr: { shape: 'text', x: 341, y: 16, label: '比較兩格', size: 14 },
    it: { shape: 'text', x: 6, y: 88, label: '初值', size: 14, anchor: 'start' },
    i0: { shape: 'box', x: 162, y: 88, w: 76, h: 48, label: 'EL2', sub: '初值', tone: 'plain' },
    i1: { shape: 'box', x: 246, y: 88, w: 76, h: 48, label: 'EL1', sub: '初值', tone: 'plain' },
    ir: { shape: 'box', x: 341, y: 88, w: 90, h: 48, label: '不相等', sub: '還沒有人寫', tone: 'plain' },
    at: { shape: 'text', x: 6, y: 152, label: '全部從 EL1 進', size: 14, anchor: 'start' },
    a0: { shape: 'box', x: 162, y: 152, w: 76, h: 48, label: 'EL1', sub: 'CPU 寫入', tone: 'accent' },
    a1: { shape: 'box', x: 246, y: 152, w: 76, h: 48, label: 'EL1', sub: '初值', tone: 'plain' },
    ar: { shape: 'box', x: 341, y: 152, w: 90, h: 48, label: '相等', sub: 'EL2 不可用', tone: 'plain' },
    bt: { shape: 'text', x: 6, y: 216, label: '全部從 EL2 進', size: 14, anchor: 'start' },
    b0: { shape: 'box', x: 162, y: 216, w: 76, h: 48, label: 'EL2', sub: '初值', tone: 'plain' },
    b1: { shape: 'box', x: 246, y: 216, w: 76, h: 48, label: 'EL2', sub: 'CPU 寫入', tone: 'accent' },
    br: { shape: 'box', x: 341, y: 216, w: 90, h: 48, label: '相等', sub: 'EL2 可用', tone: 'ok' },
    mt: { shape: 'text', x: 6, y: 280, label: '兩種都有', size: 14, anchor: 'start' },
    m0: { shape: 'box', x: 162, y: 280, w: 76, h: 48, label: 'EL1', sub: 'CPU 寫入', tone: 'accent' },
    m1: { shape: 'box', x: 246, y: 280, w: 76, h: 48, label: 'EL2', sub: 'CPU 寫入', tone: 'accent' },
    mr: { shape: 'box', x: 341, y: 280, w: 90, h: 48, label: '不相等', sub: '開機時警告', tone: 'warn' } },
  edges: {} })
.p('所以只要讀這兩格，就知道全機是否一致，不必記錄每一顆 CPU。能不能用 EL2，就看兩格是不是都是 EL2：')
.code({ file: 'arch/arm64/include/asm/virt.h', fn: 'static inline bool is_hyp_mode_available(void)', focus: { both: 'return (__boot_cpu_mode[0] == BOOT_CPU_MODE_EL2 &&' } })
.p('次要 CPU 全部上線後，<code>smp_cpus_done()</code> 印出結論。所有 CPU 最後都在 EL1 跑 kernel 時（例如 CPU 沒有 VHE），不一致不當機，只是警告並把 kernel 標成不合規格（taint）：')
.code({ file: 'arch/arm64/kernel/smp.c', fn: 'static void __init hyp_mode_check(void)', focus: { ok: 'pr_info("CPU: All CPU(s) started at EL2\\n");', bad: '"CPU: CPUs started in inconsistent modes");' } })
.p('CPU 有 VHE 時，後果更嚴重。照預設，從 EL2 進的 CPU 會升回 EL2，從 EL1 進的留在 EL1。開機 CPU 在 EL1、次要 CPU 在 EL2 時，kernel 檢查到不同就 panic。反過來時，次要 CPU 還沒走到檢查就出錯，上不了線（讀原始碼得知，未實測）。', { cite: [['arch/arm64/include/asm/cpufeature.h', 'case of a conflict, a kernel panic is triggered.'], ['arch/arm64/kernel/smp.c', 'panic("CPU%u detected unsupported configuration\\n", cpu);']] })
.p('這是一個常見的 kernel 寫法：<b>韌體或硬體違反約定時，能安全降級就降級服務並留下紀錄</b>，而不是默默假設對的。移植到新板子時，先在開機訊息找這一行。CPU 有 VHE 時，另外找 <code>detected unsupported configuration</code> 和 <code>failed to come online</code>。')
.conclude('「能不能用 EL2」是全機一起的屬性。任一顆 CPU 不同，就當成不能用。',
  { proof: '開機訊息：預設機型印 <code>CPU: All CPU(s) started at EL1</code>；<code>virtualization=on</code> 印 <code>started at EL2</code>。不一致的情況在 QEMU 未重現（未確認：需要一個讓部分 CPU 從 EL1 進入的韌體）。' })

.verify('<p>三個量測都停在 <code>start_kernel</code> 和第一次 <code>vfs_read</code>：</p>' +
  '<pre>ch01 el start_kernel EL=1\nch01 el vfs_read EL=1 boot_cpu_mode=0xe11,0xe11\nch01 el-virt start_kernel EL=1\nch01 el-virt vfs_read EL=1 boot_cpu_mode=0xe12,0xe12\nch01 el-vhe start_kernel EL=2\nch01 el-vhe vfs_read EL=2 boot_cpu_mode=0xe12,0xe12</pre>' +
  '<p>對照目標：<code>read()</code> 的呼叫鏈在第 1 節列出。kernel 所在層要看 <code>CurrentEL</code>，不能只看開機進入點（第 3、4 行）。</p>')
.next('你知道了程式從哪裡進來。下一個問題：原始碼樹這麼大，哪些部分真的在你跑的這個映像裡？')
.emit();
