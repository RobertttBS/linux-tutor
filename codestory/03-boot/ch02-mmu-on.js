'use strict';
const { P, r, series } = require('./common');
const HEAD = 'arch/arm64/kernel/head.S';
const MAP = 'arch/arm64/kernel/pi/map_kernel.c';
const RNG = 'arch/arm64/kernel/pi/map_range.c';

// 4 個區段 × 4 個時刻。由下到上是低位址到高位址
const wxItems = { time: { shape: 'text', x: 8, y: 22, label: '時間 →', size: 14, anchor: 'start' } };
['先映射', '重定位', '拆掉', '再映射'].forEach((name, k) => {
  const x = 136 + k * 72;
  wxItems[`n${k + 1}`] = { shape: 'text', x, y: 22, label: name, size: 14 };
  for (const [id, y] of [['d', 68], ['i', 132], ['r', 196], ['t', 260]]) {
    const [label, sub, tone] = id === 't' && k === 2 ? ['沒有', '映射', 'mute'] : 'ti'.includes(id) && k === 3 ? ['唯讀', '可執行', 'ok'] : ['可寫', '不可執行', 'accent'];
    wxItems[id + (k + 1)] = { shape: 'box', x, y, w: 62, h: 52, label, sub, tone };
  }
});
[['dl', 59, '資料與'], ['dm', 77, 'init 資料'], ['il', 132, 'init 程式段'], ['rl', 196, 'rodata'], ['tl', 260, '程式段']].forEach(([id, y, label]) => {
  wxItems[id] = { shape: 'text', x: 8, y, label, size: 14, anchor: 'start' };
});

P.chapter({ series, n: 2 })
.recall('上回說到：CPU 在 EL1，MMU 關著。<code>x21</code> 拿著 FDT 位址。<code>MAIR_EL1</code> 和 <code>TCR_EL1</code> 設好了，早期的 page table 也建好了。')

.section('讓打開 MMU 的下一條指令仍然抓得到', {
  goal: 'MMU 從關到開的那一瞬間，CPU 不需要換位址也能繼續執行。',
  problem: '課本把分頁當成一直開著。實際上開機時 PC 是實體位址。寫下 MMU 開關的下一條指令，CPU 就把 PC 當成虛擬位址去查表。查不到就 fault。' })
.p('解法是一張<b>虛擬位址等於實體位址</b>的表，叫 identity map（idmap）。它只需要蓋住 kernel 映像：從程式段到 init 程式段（中間的 rodata 也算在內）唯讀可執行，後面的資料可讀寫。')
.code({ file: RNG, fn: 'asmlinkage phys_addr_t __init create_init_idmap(', focus: {
    off: '/* MMU is off; pointer casts to phys_addr_t are safe */', t: '(phys_addr_t)_stext, text_prot, IDMAP_ROOT_LEVEL,', d: '(phys_addr_t)__initdata_begin, data_prot, IDMAP_ROOT_LEVEL,' } })
.p('呼叫 <code>map_range()</code> 時，虛擬起點和實體起點填同一個值。這就是 identity 的全部。page table 的空間是事先在 linker script 保留的，不需要配置器。')
.p('打開的動作在 <code>__enable_mmu</code>。兩個 table 基底暫存器分工：<code>TTBR0</code> 管低位址，<code>TTBR1</code> 管高位址（kernel 的那一半）。')
.code({ file: HEAD, fn: 'SYM_FUNC_START(__enable_mmu)', end: 'SYM_FUNC_END(__enable_mmu)', focus: {
    gran: 'b.lt    __no_granule_support', t0: { has: 'msr	ttbr0_el1, x2', refs: ['s1-t0'] }, t1: { has: 'load_ttbr1 x1, x1, x3', refs: ['s1-t1'] }, on: { has: 'set_sctlr_el1	x0', refs: ['s1-pc'] } } })
.code({ file: HEAD, fn: 'SYM_FUNC_START_LOCAL(__primary_switch)', end: 'SYM_FUNC_END(__primary_switch)', to: 'bl	__enable_mmu', focus: { r: 'adrp	x1, reserved_pg_dir', i: 'adrp	x2, __pi_init_idmap_pg_dir' } })
.fig({ type: 'struct', id: 's1', name: '停在 __pi_early_map_kernel 入口時（B1 實測）', fields: [
    { id: 's1-pc', name: 'PC', val: '0x42636a98', note: '仍是低位址', cls: 'hot' },
    { id: 's1-t0', name: 'TTBR0_EL1', val: '0x42780000', note: 'init_idmap_pg_dir' },
    { id: 's1-t1', name: 'TTBR1_EL1', val: '0x4261f000', note: 'reserved_pg_dir：空表，高位址一律 fault' } ] })
.aside('<p><code>set_sctlr_el1</code> 是巨集：寫 <code>SCTLR_EL1</code>、<code>isb</code>、再清掉本地 I-cache。註解說明清 I-cache 是因為可能有預先抓進來、之後又被改寫過的指令。</p><p>CPU 不支援設定的 page size 時跳到 <code>__no_granule_support</code>，在 <code>wfe</code>／<code>wfi</code> 迴圈停住。這時還沒有 console，所以只留一個狀態值給別的 CPU 讀。</p>', { kind: 'deep' })
.p('第 3 節的動畫會把這一步和後面的換表連起來走一遍。')
.conclude('<b>手法：換執行環境時，先建一座新舊兩邊看起來相同的橋。</b>',
  { proof: '停在 <code>__pi_early_map_kernel</code>：<code>SCTLR_EL1.M=1</code>，<code>pc=0x42636a98</code>，<code>TTBR0</code> 等於 <code>init_idmap_pg_dir</code> 的實體位址 <code>0x42780000</code>。' })

.section('用 C 建出正式的 kernel 映射，而且不留可寫又可執行的頁', {
  goal: 'kernel 映像出現在連結時指定的高位址，程式段可執行但不可寫。',
  problem: 'idmap 只是橋。kernel 是照高位址連結的，裡面有些 8 位元組的欄位存著絕對位址。這些欄位可能要改寫（重定位），改寫需要可寫；改完的程式段又不該可寫。同一塊記憶體先後需要兩種權限。' })
.p('MMU 和 D-cache 都開了。接著換 C 函式 <code>early_map_kernel()</code> 接手：先把 FDT 加進 idmap，清 BSS，解析命令列裡的 CPU 功能覆寫，最後呼叫 <code>map_kernel()</code>。')
.code({ file: MAP, fn: 'asmlinkage void __init early_map_kernel(', from: 'void *fdt_mapped = map_fdt(fdt);', to: 'init_feature_override(boot_status, fdt_mapped, chosen);', focus: { fdt: 'void *fdt_mapped = map_fdt(fdt);', bss: 'memset(__bss_start, 0, (char *)init_pg_end - (char *)__bss_start);' } })
.code({ file: MAP, fn: 'static void __init map_kernel(', from: '/* Map all code read-write on the first pass if needed */', to: 'idmap_cpu_replace_ttbr1((phys_addr_t)init_pg_dir);',
  focus: { rw: { has: 'prot = twopass ? data_prot : text_prot;', refs: ['wx-t1'] }, a: { has: 'idmap_cpu_replace_ttbr1((phys_addr_t)init_pg_dir);', refs: ['wx-t1'] } } })
.code({ file: MAP, fn: 'static void __init map_kernel(', from: 'if (twopass) {', to: 'idmap_cpu_replace_ttbr1((phys_addr_t)swapper_pg_dir);',
  skip: [['scs_patch(__eh_frame_start + va_offset,', 'dynamic_scs_is_enabled = true;']],
  focus: { rel: { has: 'relocate_kernel(kaslr_offset);', refs: ['wx-t2'] }, un: { has: 'unmap_segment(init_pg_dir, va_offset, _stext, _etext,', refs: ['wx-t3'] },
    re: { has: 'text_prot, true, root_level);', refs: ['wx-t4'] }, sw: 'idmap_cpu_replace_ttbr1((phys_addr_t)swapper_pg_dir);' } })
.p('看最下面那一列：程式段的權限怎麼隨時間改變。')
.fig({ type: 'tree', id: 'wx', title: '正式映射裡，程式段沒有同時可寫又可執行',
  alt: '四個時刻、四個區段的權限。程式段依序是：可寫不可執行、可寫不可執行、沒有映射、唯讀可執行',
  width: 390, height: 298, items: wxItems, edges: {}, hot: ['t1', 't2', 't3', 't4'],
  legend: '直的是同一份映像，下面是低位址，高度不按比例。只畫高位址的正式映射；這段時間 CPU 經 idmap 執行。條件是 CONFIG_RELOCATABLE=y（B1），而且命令列沒有 rodata=off。' })
.p('重定位落在可寫的階段，從高位址執行要等到再映射之後。最後把根表複製到 <code>swapper_pg_dir</code> 並換上。rodata 這時還可寫，第 5 回的 <code>mark_readonly()</code> 才把它改成唯讀。',
  { cite: [MAP, '* Unmap the text region before remapping it, to avoid'] })
.aside('<p>中間那次 <code>unmap</code> 加 TLB 清除不是多餘的。新映射用 contiguous bit（把多個相鄰項目合併成一個 TLB 項目），直接覆蓋舊項目可能讓 TLB 裡同時有兩種版本。init 程式段的兩次映射都不用 contiguous bit，所以可以直接改權限，不必先拆。</p>', { kind: 'deep' })
.aside('<p><b>nokaslr 的 B1 還需要重定位嗎？</b><code>relocate_kernel(0)</code> 仍會寫入 RELA 型的項目（值等於 addend）。壓縮格式 RELR 的項目在位移是 0 時直接略過，因為連結時已經填好。</p><p>QEMU 的 cortex-a57 沒有 LPA2。<code>.config</code> 是 52-bit VA，執行時退回 48-bit：GDB 讀到 <code>TCR_EL1.T1SZ=16</code>。同一個映像能在兩種硬體上開機。</p>', { kind: 'deep' })
.aside('<p><b>改 <code>arch/arm64/kernel/pi/</code> 的規則。</b>這裡的程式在重定位之前執行，用 <code>-fpie</code> 編譯，關掉 ftrace 和 stack protector，符號加上 <code>__pi_</code> 前綴，再由 <code>relacheck</code> 檢查。結果是：不能任意呼叫 kernel 的其他函式，也不能靠全域指標表。需要的函式（例如 libfdt）要另外編一份。</p>', { kind: 'warn' })
.conclude('<b>手法：W^X。需要改寫的階段用可寫映射，改完拆掉，換成可執行映射。</b>',
  { proof: '到 <code>__primary_switched</code> 時 <code>TTBR1_EL1=0x42620000</code>，等於 <code>swapper_pg_dir</code>。', cite: ['arch/arm64/kernel/pi/Makefile', 'this code may run with the MMU off so disable unaligned accesses'] })

.section('跳到高位址，換上第一個 task 的 stack', {
  goal: 'PC、stack、例外向量表都在高位址，並且有一個可以代表「目前的 task」的物件。',
  problem: '正式映射好了，但 PC 還在 idmap 上。C 程式還需要 <code>current</code>、stack 和例外向量。否則第一個 fault 沒有地方去。' })
.p('<code>ldr x8, =__primary_switched</code> 取的是<b>連結時的虛擬位址</b>。<code>br x8</code> 一跳，PC 就到了高位址。這一次 <code>ldr =</code> 是故意的。')
.code({ file: HEAD, fn: 'SYM_FUNC_START_LOCAL(__primary_switch)', end: 'SYM_FUNC_END(__primary_switch)', from: 'bl	__pi_early_map_kernel', focus: { ldr: 'ldr	x8, =__primary_switched', br: 'br	x8' } })
.code({ file: HEAD, fn: 'SYM_FUNC_START_LOCAL(__primary_switched)', end: 'SYM_FUNC_END(__primary_switched)', focus: {
    task: { has: 'adr_l	x4, init_task', refs: ['t-task'] }, vbar: { has: 'msr	vbar_el1, x8', refs: ['t-vbar'] }, fdt: { has: 'str_l	x21, __fdt_pointer, x5', refs: ['t-fdt'] },
    off: { has: 'str_l	x4, kimage_voffset, x5', refs: ['t-off'] }, vhe: 'bl	finalise_el2', sk: 'bl	start_kernel' } })
.p('<code>init_cpu_task</code> 這個巨集把 <code>init_task</code> 的位址放進 <code>sp_el0</code>（arm64 kernel 用它存 <code>current</code>），並把 <code>sp</code> 指到它的 kernel stack。<code>init_task</code> 是編譯時就做好的 <code>task_struct</code>，不用配置。')
.fig({ type: 'struct', id: 't', name: '進 start_kernel 時的狀態（B1 實測）', fields: [
    { id: 't-task', name: 'sp_el0 (current)', val: '&init_task', note: 'PID 0' },
    { id: 't-vbar', name: 'VBAR_EL1', val: '0xffff800080011000', note: 'vectors' },
    { id: 't-fdt', name: '__fdt_pointer', val: '0x48200000', note: 'x21 落地' },
    { id: 't-off', name: 'kimage_voffset', val: '0xffff80003fe00000', note: '虛擬 − 實體' } ] })
.p(`之後要把 kernel 符號換成實體位址，就是減 ${r('t-off', '<code>kimage_voffset</code>')}。<code>__pa_symbol()</code> 做的就是這件事。`, { cite: ['arch/arm64/include/asm/memory.h', '#define __kimg_to_phys(addr)'] })
.aside('<p><code>finalise_el2</code> 只在「從 EL2 開機」時做事。它用 <code>hvc</code> 回到上回留下的 hyp stub。CPU 支援 VHE 時，kernel 就改在 EL2 執行。所以「kernel 跑在 EL1」不一定成立：QEMU 加 <code>virtualization=on -cpu max</code> 時，log 出現 <code>VHE mode initialized successfully</code>。</p>', { kind: 'deep' })
.p('兩個基底暫存器在開機期間換了好幾次表。看 PC 在哪一半、那一半掛哪張表：')
.fig({ type: 'anim', id: 'ttbr',
  title: 'PC 搬到高位址之前，兩邊都先通',
  alt: 'MMU 打開前先裝好低位址的 idmap；打開後 PC 經 idmap 抓指令；高位址的正式映射也通了，PC 才跳過去；最後拆掉 idmap',
  width: 390, height: 330,
  legend: 'TTBR 到 RAM 的箭頭表示這張表通得到映像。前三行在 __enable_mmu，後兩行在 __primary_switch，最後一步在 setup_arch()，沒有列出。省略行尾註解，也省略中途用過的 init_pg_dir，以及每次換 TTBR1 之間短暫掛上的空表。',
  code: { cite: 'arch/arm64/kernel/head.S', lines: [
    'msr ttbr0_el1, x2', 'load_ttbr1 x1, x1, x3', 'set_sctlr_el1 x0', 'bl __pi_early_map_kernel', 'br x8' ],
    src: ['msr	ttbr0_el1, x2			// load TTBR0', null, null, 'bl	__pi_early_map_kernel		// Map and relocate the kernel', null] },
  items: {
    hb: { shape: 'box', x: 121, y: 78, w: 230, h: 116 },
    lb: { shape: 'box', x: 121, y: 247, w: 230, h: 130 },
    ht: { shape: 'text', x: 16, y: 36, label: '高位址', size: 14, anchor: 'start' },
    lt: { shape: 'text', x: 16, y: 200, label: '低位址', size: 14, anchor: 'start' },
    mmu: { shape: 'box', x: 322, y: 38, w: 112, h: 36, label: 'MMU：關', tone: 'warn' },
    t1: { shape: 'box', x: 162, y: 88, w: 124, h: 54, label: 'TTBR1', sub: '空表', tone: 'mute' },
    t0: { shape: 'box', x: 162, y: 220, w: 124, h: 54, label: 'TTBR0', sub: 'idmap', tone: 'accent' },
    pc: { shape: 'circle', x: 42, y: 282, r: 22, label: 'PC', tone: 'black' },
    ram: { shape: 'box', x: 322, y: 282, w: 112, h: 60, label: 'RAM', sub: 'kernel 映像' } },
  edges: { 'pc-ram': { from: 'pc', to: 'ram' }, 't0-ram': { from: 't0', to: 'ram' }, 'pc-t0': { from: 'pc', to: 't0' },
    't1-ram': { from: 't1', to: 'ram' }, 'pc-t1': { from: 'pc', to: 't1' } },
  hidden: ['t0', 't1', 't0-ram', 'pc-t0', 't1-ram', 'pc-t1'],
  steps: [
    { say: 'MMU 關著。PC 的數字就是實體位址，CPU 直接到 RAM 抓指令，不查表。', hot: ['pc-ram'] },
    { say: '先準備低位址：TTBR0 掛上 idmap。這張表把 kernel 映像的每個位址對到相同數字的實體位址。MMU 還關著，還用不到它。', line: 0, show: ['t0', 't0-ram'], hot: ['t0'] },
    { say: 'TTBR1 先掛一張空表（reserved_pg_dir）。它通不到 RAM，MMU 打開後走高位址會 fault。', line: 1, show: ['t1'], hot: ['t1'] },
    { say: '打開 MMU。PC 的數字照樣往下走，只是改成先查 idmap。查出來的還是同一塊 RAM，所以下一條指令抓得到。', line: 2,
      set: { mmu: { label: 'MMU：開', tone: 'ok' } }, show: ['pc-t0'], hide: ['pc-ram'], hot: ['pc-t0', 't0-ram'] },
    { say: 'C 程式建好正式映射（swapper_pg_dir），掛上 TTBR1。現在兩邊都通到同一份映像。PC 還在低位址。', line: 3,
      set: { t1: { sub: '正式映射', tone: 'accent' } }, show: ['t1-ram'], hot: ['t1', 't1-ram'] },
    { say: 'x8 是連結時的高位址。一跳，PC 就到高位址，改查 TTBR1 的表。', line: 4,
      set: { pc: { y: 88 } }, show: ['pc-t1'], hide: ['pc-t0'], hot: ['pc', 'pc-t1'] },
    { say: 'PC 已經不靠 idmap。setup_arch() 把 TTBR0 換成空表。之後拿實體位址當指標會 fault。',
      set: { t0: { sub: '空表', tone: 'mute' } }, hide: ['t0-ram'], hot: ['t0'] } ],
})
.p('PC 每一刻都有路通到 RAM。換 <code>TTBR1</code> 時，CPU 要先跑在 idmap 上的一段小程式裡（<code>idmap_cpu_replace_ttbr1</code>），不能邊用邊換。')
.p('<code>setup_arch()</code> 呼叫 <code>cpu_uninstall_idmap()</code>，讓低位址指向空表。之後這半邊留給使用者位址空間。早期程式如果還拿實體位址當指標用，從這裡起會 fault。',
  { cite: [['arch/arm64/include/asm/mmu_context.h', 'static inline void cpu_uninstall_idmap(void)'], ['arch/arm64/kernel/setup.c', 'cpu_uninstall_idmap();'], ['arch/arm64/kernel/pi/map_kernel.c', 'idmap_cpu_replace_ttbr1((phys_addr_t)init_pg_dir);']] })
.conclude('<b>手法：第一個 task 不靠配置，直接靜態宣告。</b>所有「目前是誰」的程式碼，從 <code>start_kernel()</code> 的第一行就能用。',
  { proof: '停在 <code>start_kernel</code>：<code>sp_el0 == &amp;init_task</code> 為 1、<code>comm=swapper</code>、<code>pid=0</code>、<code>DAIF=0xf</code>（中斷仍遮住）。' })

.verify('<p><code>verify/run.sh ch03-mmu-b1</code> 的後半段：</p><pre>ch03 early_map_kernel: pc=0x42636a98 sp=0x43226000 SCTLR.M=1 TTBR0=0x42780000 TTBR1=0x4261f000\nch03 init_idmap=0x42780000 reserved=0x4261f000 swapper=0x42620000\nch03 __primary_switched: pc=0xffff8000824398b8 x0=0x40200000 TTBR1=0x42620000 TCR.T1SZ=16\nch03 start_kernel: sp=0xffff800082883eb0 SCTLR_EL1=0x200000034f4d91d TTBR0=0x42780000 VBAR=0xffff800080011000</pre><p>總目標達成：MMU 開著（<code>SCTLR_EL1</code> 最低位是 1），PC 和 sp 都是 <code>0xffff8000...</code> 的虛擬位址，高位址由 <code>swapper_pg_dir</code> 轉換。<code>TTBR0</code> 還掛著 idmap。同一支量測的另外兩行，是動畫省略的中間狀態（重定位時掛 <code>init_pg_dir</code>）和動畫的最後一步：</p><pre>ch03 relocate_kernel: TTBR1=0x43217000 init_pg_dir=0x43217000\nch03 after setup_arch: TTBR0=0x4261f000 TTBR1=0x42620000</pre><p><code>0x4261f000</code> 是 <code>reserved_pg_dir</code>。</p>')
.next('現在能正常跑 C 了，但沒有任何配置器、排程器或中斷。下回看 <code>start_kernel()</code> 用什麼順序把它們叫起來。')
.emit();
