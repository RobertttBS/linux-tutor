'use strict';
const { P, r, series } = require('./common');
const MAIN = 'init/main.c';
const SETUP = 'arch/arm64/kernel/setup.c';
const sk = (o) => ({ file: MAIN, fn: 'void start_kernel(void)', title: 'start_kernel()（節錄）', ...o });

P.chapter({ series, n: 3 })
.recall('上回說到：開機 CPU 開著 MMU 在高位址執行，<code>current</code> 是靜態的 <code>init_task</code>，中斷仍遮住。<code>__fdt_pointer</code> 記著 device tree 的實體位址。')

.section('讓 kernel 知道有哪些記憶體可以用', {
  goal: '有一份「哪些實體記憶體存在、哪些已經被占用」的清單，早期程式可以從裡面切記憶體。',
  problem: '課本直接假設有 <code>kmalloc</code>。開機時沒有。kernel 甚至不知道 RAM 有多大，只有一個 FDT 位址。而且 kernel 映像、FDT、initrd 已經占用了一部分 RAM，配置器不能把它們發出去。' })
.p('<code>start_kernel()</code> 很長，但是一條直線。這一節只看第一大步：<code>setup_arch()</code>。')
.code({ file: SETUP, fn: 'void __init __no_sanitize_address setup_arch(char **cmdline_p)', from: 'setup_machine_fdt(__fdt_pointer);', to: 'bootmem_init();',
  skip: [['* Initialise the static keys early', 'cpu_uninstall_idmap();'], ['xen_early_init();', '}']],
  focus: { fdt: { has: 'setup_machine_fdt(__fdt_pointer);', refs: ['mb-fdt'] }, mb: { has: 'arm64_memblock_init();', refs: ['mb-rsv'] }, pg: 'paging_init();', dt: 'unflatten_device_tree();' } })
.p('<code>setup_machine_fdt()</code> 掃 FDT 的 memory 節點，每一段 RAM 呼叫 <code>memblock_add()</code>。<code>memblock</code> 是開機用的配置器：只有兩個區間陣列，<code>memory</code>（有的）和 <code>reserved</code>（占用的）。配置就是找一段在 <code>memory</code> 裡、不在 <code>reserved</code> 裡的區間，記進 <code>reserved</code>。',
  { cite: [['drivers/of/fdt.c', 'memblock_add(base, size);'], ['arch/arm64/mm/init.c', 'memblock_reserve(base, size);']] })
.p('<code>paging_init()</code> 依這份清單建出 linear map（把全部 RAM 映射到一段固定虛擬位址）。<code>unflatten_device_tree()</code> 把扁平的 FDT 展開成 <code>struct device_node</code> 樹，它自己的記憶體也是從 <code>memblock</code> 拿的。')
.fig({ type: 'memory', id: 'mb', title: 'B1 的 1 GiB RAM（示意）', regions: [
    { id: 'mb-img', label: 'kernel 映像', sub: '0x40200000 起', w: 4, cls: 'meta' },
    { id: 'mb-fdt', label: 'FDT', sub: '0x48200000', w: 2, cls: 'info' },
    { id: 'mb-free', label: '可配置', w: 8, cls: 'free' },
    { id: 'mb-rsv', label: '其他保留', sub: 'initrd、CMA…', w: 3, cls: 'dim' } ],
  ptrs: [ { id: 'mb-start', label: '0x40000000', at: 'mb-img' } ], caption: '寬度和順序只是示意。' })
.conclude('<b>手法：正式配置器需要的東西太多時，先做一個極簡配置器撐到它能運作。</b>',
  { proof: '<code>setup_arch</code> 進入時 <code>memblock.memory.cnt=0</code>；到 <code>mm_core_init</code> 時是 1 段（base <code>0x40000000</code>、大小 <code>0x40000000</code>），<code>reserved.cnt=25</code>。' })

.section('把記憶體從開機配置器交給正式配置器', {
  goal: '<code>kmalloc</code> 和 page 配置器可以用了。',
  problem: '<code>memblock</code> 只適合開機：找空位要掃陣列，沒有 per-CPU 快取，幾乎不回收。之後的每個子系統都要正式的配置器。兩者不能同時擁有同一頁，所以需要一個明確的交接點。' })
.p('交接點是 <code>mm_core_init()</code> 裡的兩行：')
.code({ file: 'mm/mm_init.c', fn: 'void __init mm_core_init(void)', from: 'memblock_free_all();', to: 'kmem_cache_init();', focus: { give: { has: 'memblock_free_all();', refs: ['h-mb', 'h-bud'] }, slab: { has: 'kmem_cache_init();', refs: ['h-slab'] } } })
.p(`${r('h-mb', '<code>memblock_free_all()</code>')} 把所有「在 memory、不在 reserved」的頁放進 ${r('h-bud', 'buddy 系統')}。接著 ${r('h-slab', 'SLUB')} 才能建起來。順序不能反，因為 slab 向 buddy 要頁。`)
.fig({ type: 'flow', id: 'h', nodes: [
    { id: 'h-mb', label: 'memblock', sub: '只用兩個陣列', kind: 'mem', col: 1, row: 1 },
    { id: 'h-bud', label: 'buddy（page）', sub: '接手空頁', kind: 'mem', col: 2, row: 1 },
    { id: 'h-slab', label: 'SLUB（kmalloc）', sub: '向 buddy 要頁', kind: 'mem', col: 3, row: 1 } ],
  edges: [ { from: 'h-mb', to: 'h-bud', kind: 'data', label: '交出空頁' }, { from: 'h-bud', to: 'h-slab', kind: 'data' } ] })
.aside('<p><b>寫開機期程式時怎麼選。</b><code>mm_core_init()</code> 之前用 <code>memblock_alloc()</code>。之後用 <code>kmalloc()</code>／<code>alloc_pages()</code>。不確定時用 <code>slab_is_available()</code> 判斷，它回傳 <code>slab_state &gt;= UP</code>。</p>', { kind: 'warn' })
.conclude('<b>手法：配置器分兩代，交接時把剩下的資源一次移轉。</b>',
  { proof: '停在 <code>mm_core_init</code> 入口時 <code>slab_state=0</code>（DOWN）；停在下一步 <code>sched_init</code> 時是 <code>2</code>（UP）。', cite: ['mm/slab_common.c', 'return slab_state >= UP;'] })

.section('在打開中斷之前讓排程器就位', {
  goal: '第一個 timer interrupt 進來時，已經有 runqueue、有「目前正在跑的 task」、有中斷處理用的 stack。',
  problem: '中斷處理會喚醒 task、更新時間、要求重新排程。如果 runqueue 還沒建好就開中斷，第一個 interrupt 會用到沒初始化的資料。所以順序是硬性的。' })
.p('<code>start_kernel()</code> 用註解和 <code>WARN</code> 把這個順序寫死：')
.code(sk({ from: 'sched_init();', to: 'radix_tree_init();', focus: { s: { has: 'sched_init();', refs: ['d-sched'] }, w: 'if (WARN(!irqs_disabled(),' } }))
.code(sk({ from: 'early_irq_init();', to: 'local_irq_enable();', focus: {
    irq: { has: 'init_IRQ();', refs: ['d-irq'] }, t: { has: 'time_init();', refs: ['d-time'] }, on: { has: 'local_irq_enable();', refs: ['d-on'] } },
  title: 'start_kernel()（節錄：中斷與時間）' }))
.fig({ type: 'flow', id: 'd', title: '相依順序', nodes: [
    { id: 'd-mm', label: 'mm_core_init', sub: '能配置', kind: 'code', col: 1, row: 1 },
    { id: 'd-sched', label: 'sched_init', sub: 'runqueue、idle', kind: 'code', col: 2, row: 1 },
    { id: 'd-irq', label: 'init_IRQ', sub: 'irqchip、irq stack', kind: 'code', col: 3, row: 1 },
    { id: 'd-time', label: 'time_init', sub: 'timer', kind: 'code', col: 3, row: 2 },
    { id: 'd-on', label: 'local_irq_enable', sub: '中斷開始進來', kind: 'ok', col: 2, row: 2 } ],
  edges: [ { from: 'd-mm', to: 'd-sched', kind: 'pass' }, { from: 'd-sched', to: 'd-irq', kind: 'pass' }, { from: 'd-irq', to: 'd-time', kind: 'pass' }, { from: 'd-time', to: 'd-on', kind: 'pass' } ] })
.p(`${r('d-sched', '<code>sched_init()</code>')} 的最後呼叫 <code>init_idle(current, ...)</code>，把正在執行開機流程的 <code>init_task</code> 登記成這顆 CPU 的 idle task。它現在還在做初始化，之後才真正當 idle。`,
  { cite: ['kernel/sched/core.c', 'init_idle(current, smp_processor_id());'] })
.p('中斷打開前，<code>early_boot_irqs_disabled</code> 是 <code>true</code>。幾個 <code>WARN</code> 專門抓「有人太早開中斷」。你在早期路徑上寫程式時，不要用會無條件開中斷的 API（例如 <code>spin_unlock_irq()</code>）。',
  { cite: [MAIN, 'WARN(!irqs_disabled(), "Interrupts were enabled early\\n");'] })
.conclude('<b>手法：順序相依不用文件說明，用 <code>WARN</code> 在現場檢查。</b>',
  { proof: '<code>sched_init</code>、<code>init_IRQ</code> 入口時中斷遮住（<code>IRQ_masked=1</code>）；<code>console_init</code> 入口時 <code>IRQ_masked=0</code>。' })

.section('讓開機訊息即使印得早也不會遺失', {
  goal: '最早的 <code>pr_notice</code> 也能出現在序列埠上。',
  problem: '<code>start_kernel()</code> 第一批訊息（版本字串）印出時，console driver 還沒初始化。訊息不能丟。而且當機常發生在 console 好之前，這時需要另一條路。' })
.p('<code>printk</code> 寫進記憶體裡的 ring buffer，和「送到哪個裝置」分開。<code>console_init()</code> 只跑早期註冊的 console：')
.code({ file: 'kernel/printk/printk.c', fn: 'void __init console_init(void)', focus: { n: 'n_tty_init();', loop: 'call = initcall_from_entry(ce);' } })
.p('真正的 PL011 driver 是 <code>arch_initcall</code>，要到第 5 回的 initcall 階段才 probe。它註冊 console 時，會把 buffer 裡舊的訊息重播一次。例外：已經有 boot console（<code>earlycon</code>）時不重播，避免同一個序列埠印兩遍。',
  { cite: [['drivers/tty/serial/amba-pl011.c', 'arch_initcall(pl011_init);'], ['kernel/printk/printk.c', 'if (newcon->flags & (CON_PRINTBUFFER | CON_BOOT)) {'], ['kernel/printk/printk.c', 'newcon->flags &= ~CON_PRINTBUFFER;']] })
.fig({ type: 'table', id: 'pk', cols: ['階段', '訊息去哪'], rows: [
    { cells: ['任何時候', '寫進 log buffer'] },
    { cells: ['有 <code>earlycon</code>（<code>setup_arch</code> 期間起）', '另外直接寫 UART 暫存器'] },
    { cells: ['PL011 probe 之後', '沒有 <code>earlycon</code>：先重播 buffer。之後即時送出'] } ] })
.aside('<p>開機卡住、畫面什麼都沒有時，先在命令列加 <code>earlycon</code>。QEMU virt 的 device tree 指出了預設序列埠，所以不用填位址。加 <code>ignore_loglevel</code> 可以看到 <code>pr_debug</code> 以外的所有訊息。</p>', { kind: 'note' })
.conclude('<b>手法：把「產生訊息」和「輸出裝置」解耦</b>，早期的訊息先存起來。',
  { proof: '加 <code>earlycon</code> 開機：log 出現 <code>printk: legacy bootconsole [pl11] enabled</code>，0.53 秒出現 <code>console [ttyAMA0] enabled</code>，接著 <code>bootconsole [pl11] disabled</code>。' })

.verify('<p><code>verify/run.sh ch03-init-b1</code>：</p><pre>ch03 setup_arch   IRQ_masked=1 slab_state=0 system_state=0\nch03 memblock.memory.cnt=0 reserved.cnt=0\nch03 mm_core_init IRQ_masked=1 slab_state=0 system_state=0\nch03 memblock.memory.cnt=1 base=0x40000000 size=0x40000000 reserved.cnt=25\nch03 sched_init   IRQ_masked=1 slab_state=2 system_state=0\nch03 init_IRQ     IRQ_masked=1 slab_state=2 system_state=0\nch03 console_init IRQ_masked=0 slab_state=2 system_state=0\nch03 rest_init    IRQ_masked=0 slab_state=2 system_state=0\nch03 current=swapper/0 pid=0</pre><p>三件事依序可用：記憶體（<code>slab_state</code> 0 變 2）、中斷（<code>IRQ_masked</code> 1 變 0）、console。但 <code>system_state</code> 一直是 0（<code>SYSTEM_BOOTING</code>），也仍然只有 PID 0。</p>')
.next('子系統的骨架好了，系統卻還只有一條執行流。下回看它怎麼分出 PID 1、kthreadd，並叫醒第二顆 CPU。')
.emit();
