'use strict';
const { P, r, series } = require('./common');
const HEAD = 'arch/arm64/kernel/head.S';
const BOOT = 'Documentation/arch/arm64/booting.rst';
const asm = (name) => ({ file: HEAD, fn: `SYM_CODE_START(${name})`, end: `SYM_CODE_END(${name})` });
const asmL = (name) => ({ file: HEAD, fn: `SYM_CODE_START_LOCAL(${name})`, end: `SYM_CODE_END(${name})` });

P.chapter({ series, n: 1 })

.section('讓任何 bootloader 不懂 kernel 也能跳進來', {
  goal: 'bootloader 只照一份固定的約定做事，就能把控制權交給任何版本的 arm64 kernel。',
  problem: '課本寫「bootloader 把 kernel 載入記憶體，然後跳過去」。可是跳到哪個位址？CPU 要在什麼狀態？kernel 怎麼知道這台機器有多少 RAM、有哪些裝置？這些都要講好，否則換一個 bootloader 就開不了機。' })
.p('約定寫在 <code>booting.rst</code>。進入 kernel 時，主要條件是：<b>MMU 關閉</b>、所有中斷遮住（<code>PSTATE.DAIF</code>）、CPU 在 EL2 或非安全的 EL1、<code>x0</code> 放 device tree（FDT，一份描述硬體的資料）的實體位址、<code>x1</code> 到 <code>x3</code> 是 0。另外，映像那段記憶體的 data cache 要已經寫回到 PoC（所有觀察者看到同一份的那一層）。',
  { cite: [[BOOT, 'x0 = physical address of device tree blob (dtb) in system RAM.'], [BOOT, 'The MMU must be off.'], [BOOT, 'cleaned to the PoC.']] })
.p('映像本身的開頭是 64 位元組的 header。它同時是資料和程式：前兩個字是指令，後面是 bootloader 要讀的欄位。')
.code({ file: HEAD, fn: '	__HEAD', end: '.long	.Lpe_header_offset', title: 'head.S 的 Image header', focus: {
    nop: { has: 'efi_signature_nop', refs: ['h-code0'] }, br: { has: 'b	primary_entry', refs: ['h-code1'] },
    size: { has: 'le64sym	_kernel_size_le', refs: ['h-size'] }, magic: { has: '.ascii	ARM64_IMAGE_MAGIC', refs: ['h-magic'] } },
  note: '<code>.quad</code> 是組譯器指令，不是 CPU 指令：在這個位置放一個 64 位元的值。' })
.fig({ type: 'struct', id: 'hdr', name: 'Image header（64 bytes）', fields: [
    { id: 'h-code0', name: 'code0', type: 'u32', note: '一條看起來像 nop 的指令，位元組剛好是 "MZ"，讓 EFI 認得' },
    { id: 'h-code1', name: 'code1', type: 'u32', note: 'b primary_entry：真正的進入點', cls: 'hot' },
    { id: 'h-off', name: 'text_offset', type: 'u64', val: '0' },
    { id: 'h-size', name: 'image_size', type: 'u64', note: '包含 BSS 的大小，bootloader 要空出這麼多' },
    { id: 'h-flags', name: 'flags', type: 'u64', note: 'endian、page size、擺放限制' },
    { gap: 'res2–res4' },
    { id: 'h-magic', name: 'magic', type: 'u32', val: '"ARM\\x64"', note: 'bootloader 用它確認這是 arm64 Image' } ] })
.aside('<p><code>booting.rst</code> 說 kernel 沒有自解壓程式。用 <code>Image.gz</code> 時，解壓是 bootloader 的工作。QEMU 的 <code>-kernel</code> 就扮演 bootloader：它把 Image 放進 RAM、產生 device tree、設好 <code>x0</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：跨元件的交棒用一份固定格式的 header 加一份暫存器約定</b>，兩邊可以各自改版。',
  { proof: 'GDB 停在 <code>0x40200000</code>：偏移 <code>0x38</code> 是 <code>0x644d5241</code>；<code>x0=0x48200000</code>，那裡前 4 位元組是 FDT 的 magic（以 little endian 讀成 <code>0xedfe0dd0</code>）；<code>x1</code>–<code>x3</code> 是 0。' })

.section('趁交棒狀態還在，先把它記下來', {
  goal: 'bootloader 交來的值和當時的 MMU 狀態，之後任何時候都查得到。',
  problem: '暫存器很快就會被蓋掉。此時沒有設定好的 stack，不能照一般方式呼叫 C 函式。bootloader 也可能沒守約定（例如 MMU 開著），kernel 要先知道，才能決定怎麼清 cache。' })
.p('進入點一開始只做兩個呼叫：記 MMU 狀態、保存參數。')
.code({ ...asm('primary_entry'), to: 'bl	__pi_create_init_idmap', focus: { m: 'bl	record_mmu_state', a: 'bl	preserve_boot_args', sp: 'adrp	x1, early_init_stack' },
  note: '<code>adrp</code> 用目前的 PC 加偏移算出位址。所以 kernel 被放在哪個實體位址，算出來的就是哪個位址。' })
.p('<code>bl</code> 是「呼叫並把返回位址放在 <code>x30</code>」，不需要 stack。這幾個小函式只用暫存器。')
.code({ ...asmL('preserve_boot_args'), focus: { x21: { has: 'mov	x21, x0', refs: ['regs-x21'] }, save: { has: 'stp	x21, x1, [x0]', refs: ['regs-ba'] }, inval: 'b	dcache_inval_poc' } })
.p(`${r('regs-x21', '<code>x21</code>')} 之後一路帶到 <code>start_kernel</code> 前面。${r('regs-ba', '<code>boot_args[]</code>')} 在記憶體裡留一份，是為了事後檢查 <code>x1</code>–<code>x3</code> 是不是 0。MMU 關著時寫入繞過 cache，所以寫完要把對應的 cache line 作廢，免得之後開了 cache 讀到舊內容。`,
  { cite: ['arch/arm64/kernel/setup.c', 'if (boot_args[1] || boot_args[2] || boot_args[3]) {'] })
.p('<code>x19</code> 記的是進來時 MMU 和 cache 是否都開著。兩者都開著時，早期程式會先繼續往下跑，只是換一種方式處理 cache。但如果不是走 EFI 開機，kernel 到開機後段會 panic。',
  { cite: ['arch/arm64/kernel/setup.c', 'panic("Non-EFI boot detected with MMU and caches enabled");'] })
.p('下圖先比較前兩列：同一個 FDT 位址，在 <code>x0</code> 和 <code>x21</code> 裡各待多久。')
.fig({ type: 'timeline', id: 'regs',
  title: 'x0 很快改作他用，FDT 位址由 x21 帶著走',
  alt: '執行順序圖：x0 只有開頭放 FDT 位址，x21 接手同一個值，直到 __primary_switched 把它存進 __fdt_pointer；x19、x20、boot_args 各保存另一份交棒狀態',
  width: 390, height: 372,
  legend: '由左到右照 head.S 的執行順序，長度不代表時間。x19 最後一次被讀，是在呼叫 init_kernel_el 之前；檔頭註解把它保留到 start_kernel。',
  items: {
    v1: { shape: 'vline', x: 88, y: 136, h: 204 }, v2: { shape: 'vline', x: 126, y: 136, h: 204 },
    v3: { shape: 'vline', x: 178, y: 136, h: 204 }, v4: { shape: 'vline', x: 304, y: 136, h: 204 }, v5: { shape: 'vline', x: 360, y: 136, h: 204 },
    n1: { shape: 'text', x: 88, y: 20, label: '①', size: 16 }, n2: { shape: 'text', x: 126, y: 20, label: '②', size: 16 },
    n3: { shape: 'text', x: 178, y: 20, label: '③', size: 16 }, n4: { shape: 'text', x: 304, y: 20, label: '④', size: 16 }, n5: { shape: 'text', x: 360, y: 20, label: '⑤', size: 16 },
    l0: { shape: 'text', x: 4, y: 56, label: 'x0', anchor: 'start', size: 14 },
    l21: { shape: 'text', x: 4, y: 96, label: 'x21', anchor: 'start', size: 14 },
    lba: { shape: 'text', x: 4, y: 136, label: 'boot_args[]', anchor: 'start', size: 13 },
    l19: { shape: 'text', x: 4, y: 176, label: 'x19', anchor: 'start', size: 14 },
    l20: { shape: 'text', x: 4, y: 216, label: 'x20', anchor: 'start', size: 14 },
    x0: { shape: 'bar', x: 88, y: 56, w: 46, h: 28, tone: 'accent', label: 'FDT' },
    x0b: { shape: 'bar', x: 136, y: 56, w: 250, h: 28, tone: 'mute', label: '一直換用途' },
    x21: { shape: 'bar', x: 126, y: 96, w: 190, h: 28, tone: 'accent', label: 'FDT 位址' },
    ba: { shape: 'bar', x: 138, y: 136, w: 248, h: 28, label: '原始 x0–x3' },
    x19: { shape: 'bar', x: 104, y: 176, w: 256, h: 28, label: '進來時 MMU 和 cache 都開著嗎' },
    x20: { shape: 'bar', x: 190, y: 216, w: 142, h: 28, label: '進來時的 EL' },
    k1: { shape: 'text', x: 4, y: 262, label: '① primary_entry：進入點', anchor: 'start', size: 14 },
    k2: { shape: 'text', x: 4, y: 286, label: '② preserve_boot_args：保存參數', anchor: 'start', size: 14 },
    k3: { shape: 'text', x: 4, y: 310, label: '③ init_kernel_el：確保在 EL1（下一節）', anchor: 'start', size: 14 },
    k4: { shape: 'text', x: 4, y: 334, label: '④ __primary_switched：存下 FDT 位址', anchor: 'start', size: 14 },
    k5: { shape: 'text', x: 4, y: 358, label: '⑤ start_kernel：主要的初始化（第 3 回）', anchor: 'start', size: 14 } },
  edges: {},
  hot: ['x21'],
})
.p('<code>x0</code> 是傳參數和回傳值用的暫存器，保存參數時就被改掉了。<code>x21</code> 撐到 <code>__primary_switched</code> 把位址存進變數 <code>__fdt_pointer</code>，之後 C 程式從那裡讀。', { cite: [HEAD, 'str_l	x21, __fdt_pointer, x5'] })
.aside('<p>為什麼挑 <code>x19</code>–<code>x21</code>：AAPCS64 規定它們是 callee-saved。之後呼叫任何函式（包含 C）都不會弄壞它們。<code>head.S</code> 在進入點上方用註解列出分配。</p>', { kind: 'deep' })
.conclude('<b>手法：在環境最原始的地方只做「記錄」</b>，判斷和使用留到能跑 C 的時候。',
  { proof: '停在 <code>__primary_switch</code>：<code>x19=0</code>（進來時 MMU 關）、<code>x21=0x48200000</code>，跟進入點的 <code>x0</code> 相同。' })

.section('讓 CPU 停在 kernel 指定的特權層級', {
  goal: '不管 bootloader 從 EL2 或 EL1 交棒，之後的開機程式都在一個已知的 EL1 環境裡跑。',
  problem: '課本只有 user 和 kernel 兩層。arm64 還有 EL2（hypervisor 層），bootloader 可能在那裡交棒。如果直接忽略，EL2 會留著沒設定過的暫存器，之後開 KVM 或用 VHE 都沒有基礎。' })
.p('<code>init_kernel_el</code> 讀 <code>CurrentEL</code> 分兩路。兩路的結尾一樣：把目標狀態寫進 <code>spsr</code>、返回位址寫進 <code>elr</code>，然後 <code>eret</code>（從例外返回）。這是 arm64 上「降到 EL1」的方法。')
.code({ file: HEAD, fn: 'SYM_FUNC_START(init_kernel_el)', end: 'SYM_FUNC_END(init_kernel_el)',
  skip: [['// clean all HYP code to the PoC', '0:'], ['mrs	x0, hcr_el2', 'mov	x2, xzr']],
  focus: { cur: { has: 'mrs	x1, CurrentEL', refs: ['e-ask'] }, stub: { has: 'adr_l	x0, __hyp_stub_vectors', refs: ['e-el2'] },
    ret1: { has: 'mov	w0, #BOOT_CPU_MODE_EL1', refs: ['e-el1'] }, ret2: { has: 'mov	w0, #BOOT_CPU_MODE_EL2', refs: ['e-el2'] } } })
.fig({ type: 'flow', id: 'el', nodes: [
    { id: 'e-ask', label: 'CurrentEL', sub: '交棒時在哪層', kind: 'note', col: 2, row: 1 },
    { id: 'e-el1', label: '本來就在 EL1', sub: '回傳 0xe11', kind: 'code', col: 1, row: 2 },
    { id: 'e-el2', label: '在 EL2', sub: '留 hyp stub，0xe12', kind: 'code', col: 3, row: 2 },
    { id: 'e-out', label: 'eret 到 EL1', sub: 'x20 = boot mode', kind: 'ok', col: 2, row: 3 } ],
  edges: [ { from: 'e-ask', to: 'e-el1', kind: 'call', route: 'hv' }, { from: 'e-ask', to: 'e-el2', kind: 'call', route: 'hv' }, { from: 'e-el1', to: 'e-out', kind: 'call', route: 'vh' }, { from: 'e-el2', to: 'e-out', kind: 'call', route: 'vh' } ] })
.p('注意 EL2 那一路<b>沒有放棄 EL2</b>。它在 <code>vbar_el2</code> 裝一個很小的 hyp stub。第 2 回會看到，kernel 用這個 stub 回到 EL2，在支援 VHE 的 CPU 上讓整個 kernel 跑在那裡。')
.aside('<p>回傳值定義在 <code>virt.h</code>：<code>BOOT_CPU_MODE_EL1</code> 是 <code>0xe11</code>、<code>BOOT_CPU_MODE_EL2</code> 是 <code>0xe12</code>。每顆 CPU 開機時都寫進 <code>__boot_cpu_mode[]</code>，之後用兩格是否一致來發現「有些 CPU 在 EL2、有些在 EL1」的壞韌體。</p>', { kind: 'deep', })
.conclude('<b>手法：先把硬體收斂到一個狀態，並記下原始狀態</b>，後面的程式只需要處理一種情況。',
  { proof: 'QEMU 預設機器：進入點 <code>CurrentEL</code> 是 1，<code>x20=0xe11</code>，log 是 <code>CPU: All CPU(s) started at EL1</code>。加 <code>-M virt,virtualization=on -cpu max</code> 後 log 是 <code>started at EL2</code>。', cite: ['arch/arm64/include/asm/virt.h', '#define BOOT_CPU_MODE_EL1'] })

.section('在開 MMU 之前把需要的東西備齊', {
  goal: 'page table、記憶體屬性和位址轉換設定都準備好，只剩裝上 table 基底、打開 MMU。',
  problem: 'MMU 一打開，每一次抓指令都要查 page table。表不存在、屬性沒定義、或位址寬度設錯，CPU 會立刻 fault，而且這時還沒有能印錯誤的東西。所以必須先全部做好。' })
.p('進入點的後半段依序做：建一張早期 page table（idmap，下回細看）、處理 cache、呼叫 <code>init_kernel_el</code>、呼叫 <code>__cpu_setup</code>。')
.p('為什麼要處理 cache？MMU 關著時，寫入直接進 RAM，不經過 cache。cache 裡可能有 CPU 先前預抓的舊內容，開 MMU 後會讀到它，所以要把剛寫好的 page table 那一段作廢。如果進來時 MMU 和 cache 都開著，情況相反：等一下要在 MMU 關閉時執行的程式碼可能還在 cache 裡，要先寫回 RAM。',
  { cite: [[HEAD, '* remove any speculatively loaded cache lines.'], [HEAD, '* If we entered with the MMU and caches on, clean the ID mapped part']] })
.code({ ...asm('primary_entry'), from: '1:	mov	x0, x19', focus: { el: 'bl	init_kernel_el', m: 'mov	x20, x0', cpu: 'bl	__cpu_setup', go: 'b	__primary_switch' } })
.p('<code>__cpu_setup</code> 設兩個重要的暫存器：<code>MAIR_EL1</code> 定義幾種記憶體屬性（一般記憶體、裝置記憶體），<code>TCR_EL1</code> 定義位址寬度和 page 大小。<b>它不打開 MMU。</b>它把「打開時 <code>SCTLR_EL1</code> 該有的值」放在 <code>x0</code> 交回來。')
.code({ file: 'arch/arm64/mm/proc.S', fn: 'SYM_FUNC_START(__cpu_setup)', end: 'SYM_FUNC_END(__cpu_setup)', from: 'msr	mair_el1, mair', to: 'msr	tcr_el1, tcr', focus: { mair: 'msr	mair_el1, mair', tcr: 'msr	tcr_el1, tcr' } })
.code({ file: 'arch/arm64/mm/proc.S', fn: 'SYM_FUNC_START(__cpu_setup)', end: 'SYM_FUNC_END(__cpu_setup)', from: '* Prepare SCTLR', to: 'ret					// return to head.S', focus: { s: 'mov_q	x0, INIT_SCTLR_EL1_MMU_ON' } })
.aside('<p><b>改這段程式要守的規則。</b>跑在 MMU 開啟瞬間的程式放在 <code>.idmap.text</code> section，linker script 用 <code>ASSERT</code> 限制它不超過 4 KiB。在高位址還不能用時，位址只能用 <code>adrp</code>／<code>adr_l</code> 這種相對 PC 的方式取得。<code>ldr x8, =symbol</code> 拿到的是連結時的虛擬位址，開 MMU 之前不能拿來存取記憶體。</p>', { kind: 'warn' })
.conclude('<b>手法：把「準備」和「切換」分成兩步</b>，切換時只剩裝上 table 基底，再撥開關。',
  { proof: '停在 <code>__primary_switch</code>：<code>TCR_EL1</code>、<code>MAIR_EL1=0x40044ffff</code> 已寫入，<code>SCTLR_EL1</code> 的 M bit 仍是 0。', cite: ['arch/arm64/kernel/vmlinux.lds.S', 'ASSERT(__idmap_text_end - (__idmap_text_start & ~(SZ_4K - 1)) <= SZ_4K,'] })

.verify('<p><code>tools/vm.sh</code> 掛好後跑 <code>verify/run.sh ch03-mmu-b1</code>。前三行對應本回：</p><pre>ch03 image@0x40200000 magic=0x644d5241 x0=0x48200000 x1=0 x2=0 x3=0\nch03 *(x0)=0xedfe0dd0 EL=1 DAIF=0xf SCTLR_EL1=0xc50838\nch03 __primary_switch: x19=0 x20=0xe11 x21=0x48200000 SCTLR.M=0 ...</pre><p>第 1、2 行是 bootloader 守約定的證據：<code>DAIF=0xf</code>（四種中斷都遮住）、<code>SCTLR_EL1</code> 最低位是 0（MMU 關）。第 3 行：FDT 位址還在 <code>x21</code>，MMU 尚未打開。GDB 在 MMU 關閉時看到的位址就是實體位址，所以斷點要用「符號 − <code>_text</code> + 0x40200000」。</p>')
.next('table 和暫存器都好了。下一回打開 MMU，然後面對一個問題：kernel 是照高位址連結的，現在卻在低位址執行。')
.emit();
