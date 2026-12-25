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
  focus: { fdt: { has: 'setup_machine_fdt(__fdt_pointer);', refs: ['mb-rf']}, mb: { has: 'arm64_memblock_init();', refs: ['mb-ri', 'mb-rk']}, pg: 'paging_init();', dt: 'unflatten_device_tree();' } })
.p('<code>setup_machine_fdt()</code> 掃 FDT 的 memory 節點，每一段 RAM 呼叫 <code>memblock_add()</code>。<code>memblock</code> 是開機用的配置器：只有兩個區間陣列，<code>memory</code>（有的）和 <code>reserved</code>（占用的）。配置就是找一段在 <code>memory</code> 裡、不在 <code>reserved</code> 裡的區間，記進 <code>reserved</code>。',
  { cite: [['drivers/of/fdt.c', 'memblock_add(base, size);'], ['arch/arm64/mm/init.c', 'memblock_reserve(base, size);']] })
.p('<code>paging_init()</code> 依這份清單建出 linear map（把全部 RAM 映射到一段固定虛擬位址）。<code>unflatten_device_tree()</code> 把扁平的 FDT 展開成 <code>struct device_node</code> 樹，它自己的記憶體也是從 <code>memblock</code> 拿的。')
.p('看第二列每多一段，第三列少了哪一塊。')
.fig({ type: 'anim', id: 'mb',
  title: '可以配置的地方，是兩張清單相減算出來的',
  alt: '三列橫條：memory 記著 1 GiB RAM，reserved 依序多出 FDT、initrd、kernel、page table；每多一段，可配置那一列就少一塊',
  width: 390, height: 248,
  legend: '由左到右是低位址到高位址，寬度不按比例。FDT、initrd、kernel 的先後位置取自 B1 實測。省略 CMA 和其他保留區。第三列是當場算的，kernel 沒有存這張清單。',
  code: { cite: 'mm/memblock.c', lines: [
    'return memblock_add_range(&memblock.reserved, base, size, nid, flags);',
    'return memblock_add_range(&memblock.memory, base, size, MAX_NUMNODES, 0);',
    'if (found && !__memblock_reserve(found, size, nid, MEMBLOCK_RSRV_KERN))' ] },
  items: {
    tm: { shape: 'box', x: 195, y: 72, w: 374, h: 36 },
    tr: { shape: 'box', x: 195, y: 142, w: 374, h: 36 },
    tf: { shape: 'box', x: 195, y: 212, w: 374, h: 36 },
    lo: { shape: 'text', x: 8, y: 14, label: '0x40000000', anchor: 'start', size: 13 },
    hi: { shape: 'text', x: 342, y: 14, label: '0x7fffffff', size: 13 },
    lm: { shape: 'text', x: 8, y: 40, label: 'memory（有的）', anchor: 'start', size: 14 },
    lr: { shape: 'text', x: 8, y: 110, label: '減掉 reserved（占用的）', anchor: 'start', size: 14 },
    lf: { shape: 'text', x: 8, y: 180, label: '等於可配置（算出來的）', anchor: 'start', size: 14 },
    ram: { shape: 'bar', x: 12, y: 72, w: 366, h: 28, label: '1 GiB RAM', tone: 'accent' },
    rk: { shape: 'bar', x: 36, y: 142, w: 66, h: 28, label: 'kernel', tone: 'warn' },
    ri: { shape: 'bar', x: 156, y: 142, w: 58, h: 28, label: 'initrd', tone: 'warn' },
    rf: { shape: 'bar', x: 226, y: 142, w: 46, h: 28, label: 'FDT', tone: 'warn' },
    rp: { shape: 'bar', x: 298, y: 142, w: 80, h: 28, label: 'page table', tone: 'warn' },
    fa: { shape: 'bar', x: 12, y: 212, w: 214, h: 28, tone: 'ok' },
    fb: { shape: 'bar', x: 102, y: 212, w: 54, h: 28, tone: 'ok' },
    fc: { shape: 'bar', x: 214, y: 212, w: 12, h: 28, tone: 'ok' },
    fd: { shape: 'bar', x: 272, y: 212, w: 106, h: 28, tone: 'ok' } },
  edges: {},
  hidden: ['ram', 'rk', 'ri', 'rf', 'rp', 'fa', 'fb', 'fc', 'fd'],
  steps: [
    { say: '剛進 setup_arch()：兩張清單都是空的，什麼都不能配。' },
    { say: 'kernel 只知道 FDT 在哪裡，先把它記成占用。還不知道有多少 RAM，所以仍然不能配。', line: 0, show: ['rf'], hot: ['rf'] },
    { say: '從 FDT 讀到 RAM 的範圍，記進 memory。扣掉 FDT，其餘第一次變成可配置。', line: 1, show: ['ram', 'fa', 'fd'], hot: ['ram'] },
    { say: 'arm64_memblock_init() 把 initrd 記成占用，可配置那一列就多一個缺口。', line: 0, show: ['ri', 'fc'], set: { fa: { w: 144 } }, hot: ['ri'] },
    { say: '接著把 kernel 映像自己也記成占用。', line: 0, show: ['rk', 'fb'], set: { fa: { w: 24 } }, hot: ['rk'] },
    { say: 'paging_init() 要一頁放 page table。從高位址往低找到空位，多記一段占用，就配置好了。', line: 2, show: ['rp'], set: { fd: { w: 26 } }, hot: ['rp'] } ],
})
.p('所以 <code>memblock</code> 不需要空閒清單。查「哪裡能配」是當場相減，「配置」是多記一段占用。')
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
.p('為什麼是這個順序？看第一個 timer 中斷進來時，會用到哪些東西。')
.fig({ type: 'flow', id: 'd', title: '第一個 timer 中斷需要什麼', caption: '箭頭的意思是「要先好」。程式碼裡還有別的初始化夾在中間。', nodes: [
    { id: 'd-mm', label: 'mm_core_init', sub: '能配置', kind: 'code', col: 2, row: 1 },
    { id: 'd-sched', label: 'sched_init', sub: 'runqueue、目前的 task', kind: 'code', col: 1, row: 2 },
    { id: 'd-irq', label: 'init_IRQ', sub: '處理函式、irq stack', kind: 'code', col: 2, row: 2 },
    { id: 'd-time', label: 'time_init', sub: 'timer', kind: 'code', col: 3, row: 2 },
    { id: 'd-on', label: 'local_irq_enable', sub: '第一個 timer 中斷', kind: 'ok', col: 2, row: 3 } ],
  edges: [ { from: 'd-mm', to: 'd-sched', kind: 'pass' }, { from: 'd-mm', to: 'd-irq', kind: 'pass' }, { from: 'd-mm', to: 'd-time', kind: 'pass' },
    { from: 'd-irq', to: 'd-time', kind: 'pass' },
    { from: 'd-sched', to: 'd-on', kind: 'pass' }, { from: 'd-irq', to: 'd-on', kind: 'pass' }, { from: 'd-time', to: 'd-on', kind: 'pass' } ] })
.p('中間三樣各自要配置記憶體，所以排在 <code>mm_core_init()</code> 之後。登記 timer 中斷要先有中斷控制器，所以 <code>init_IRQ()</code> 又排在 <code>time_init()</code> 之前。')
.p(`${r('d-sched', '<code>sched_init()</code>')} 的最後呼叫 <code>init_idle(current, ...)</code>，把正在執行開機流程的 <code>init_task</code> 登記成這顆 CPU 的 idle task。它現在還在做初始化，之後才真正當 idle。`,
  { cite: ['kernel/sched/core.c', 'init_idle(current, smp_processor_id());'] })
.p('中斷打開前，<code>early_boot_irqs_disabled</code> 是 <code>true</code>。幾個 <code>WARN</code> 專門抓「有人太早開中斷」。你在早期路徑上寫程式時，不要用會無條件開中斷的 API（例如 <code>spin_unlock_irq()</code>）。',
  { cite: [MAIN, 'WARN(!irqs_disabled(), "Interrupts were enabled early\\n");'] })
.conclude('<b>手法：順序相依不用文件說明，用 <code>WARN</code> 在現場檢查。</b>',
  { proof: '<code>sched_init</code>、<code>init_IRQ</code> 入口時中斷遮住（<code>IRQ_masked=1</code>）；<code>console_init</code> 入口時 <code>IRQ_masked=0</code>。' })

.section('讓早期程式知道能不能睡眠', {
  goal: '看到一段開機期的程式，能說出它可不可以睡眠、<code>GFP_KERNEL</code> 實際拿到什麼。',
  problem: '課本的規則是「中斷處理裡不能睡，其他地方可以」。開機時不成立：<code>start_kernel()</code> 跑在 idle task 上，沒有別的 task 可以換。可是它和它呼叫的通用程式碼會用到 <code>GFP_KERNEL</code> 這種「可以睡」的配置。' })
.p('kernel 用兩個全域狀態處理。第一個是配置遮罩 <code>gfp_allowed_mask</code>。開機時它拿掉回收、I/O、檔案系統三類旗標，所有配置請求都先跟它做 AND。')
.code({ file: 'mm/internal.h', fn: '#define GFP_BOOT_MASK', end: '#define GFP_BOOT_MASK', focus: { m: '#define GFP_BOOT_MASK' } })
.p('所以此時寫 <code>GFP_KERNEL</code> 不會睡，也不會回收記憶體。記憶體不夠就直接失敗。限制到 PID 1 的 <code>kernel_init_freeable()</code> 第一步才解除：')
.code({ file: MAIN, fn: 'static noinline void __init kernel_init_freeable(void)', near: 1716, from: '/* Now the scheduler is fully set up', to: 'gfp_allowed_mask = __GFP_BITS_MASK;', focus: { g: 'gfp_allowed_mask = __GFP_BITS_MASK;' } })
.p('第二個是 <code>system_state</code>。<code>might_sleep()</code> 的檢查在 <code>SYSTEM_BOOTING</code> 期間直接返回。<b>也就是說，這段期間睡錯了不會有警告。</b><code>rest_init()</code> 把狀態推到 <code>SYSTEM_SCHEDULING</code> 之後，檢查才生效。',
  { cite: [['kernel/sched/core.c', 'system_state == SYSTEM_BOOTING || system_state > SYSTEM_RUNNING ||'], [MAIN, 'system_state = SYSTEM_SCHEDULING;']] })
.fig({ type: 'table', id: 'sl', cols: ['你的程式在哪裡跑', '能睡嗎', '<code>GFP_KERNEL</code> 能回收嗎'], rows: [
    { cells: ['<code>start_kernel()</code> 直到 <code>rest_init()</code>', '不能（而且不會警告）', '不能'] },
    { cells: ['<code>early_initcall</code> 到 <code>late_initcall</code>（PID 1）', '能', '能'] },
    { cells: ['driver 的 <code>module_init</code>、多數 probe', '能（持 spinlock 或關中斷時除外）', '能'] } ] })
.aside('<p><b>寫程式時的結論。</b>寫 initcall 或 driver 初始化時，照一般 process context 的規則即可。要在 <code>start_kernel()</code> 裡加程式時，不要呼叫任何可能睡眠的函式（<code>mutex_lock()</code> 碰到競爭、<code>msleep()</code>、<code>wait_for_completion()</code>）。</p>', { kind: 'warn' })
.conclude('<b>手法：用一個全域遮罩暫時收窄能力</b>，通用程式不用為開機期另寫一份。',
  { proof: '停在 <code>rest_init</code>：<code>gfp_allowed_mask=0xfff33f</code>，<code>__GFP_DIRECT_RECLAIM</code> 被拿掉。停在 <code>do_pre_smp_initcalls</code>：<code>pid=1</code>、<code>system_state=1</code>、<code>gfp_allowed_mask=0xffffff</code>。' })

.section('讓開機訊息即使印得早也不會遺失', {
  goal: '最早的 <code>pr_notice</code> 也能出現在序列埠上。',
  problem: '<code>start_kernel()</code> 第一批訊息（版本字串）印出時，console driver 還沒初始化。訊息不能丟。而且當機常發生在 console 好之前，這時需要另一條路。' })
.p('<code>printk</code> 寫進記憶體裡的 ring buffer，和「送到哪個裝置」分開。<code>console_init()</code> 只跑早期註冊的 console：')
.code({ file: 'kernel/printk/printk.c', fn: 'void __init console_init(void)', focus: { n: 'n_tty_init();', loop: 'call = initcall_from_entry(ce);' } })
.p('命令列選項 <code>earlycon</code> 讓 kernel 在正式的序列埠 driver 就緒前，先用一個簡單的方式印字。')
.p('真正的 PL011 driver 是 <code>arch_initcall</code>，要到第 5 回的 initcall 階段才 probe。它註冊 console 時，會把 buffer 裡舊的訊息重播一次。例外：已經有 boot console（<code>earlycon</code>）時不重播，避免同一個序列埠印兩遍。',
  { cite: [['drivers/tty/serial/amba-pl011.c', 'arch_initcall(pl011_init);'], ['kernel/printk/printk.c', 'if (newcon->flags & (CON_PRINTBUFFER | CON_BOOT)) {'], ['kernel/printk/printk.c', 'newcon->flags &= ~CON_PRINTBUFFER;']] })
.p('下圖把前四節也收在一起。先找你的程式落在哪兩個時刻之間，再往下看哪些能力已經打開。')
.fig({ type: 'timeline', id: 'cap',
  title: '配置、中斷、睡眠、看得到 printk，在不同時刻打開',
  alt: '執行順序圖：setup_arch 期間起可用 memblock，mm_core_init 之後改用 kmalloc，local_irq_enable 之後收中斷，PID 1 開始執行之後能睡眠；log buffer 全程可用，序列埠要看有沒有 earlycon',
  width: 390, height: 416,
  legend: '橫軸是執行順序，長度不代表時間。kmalloc 從 ② 執行到一半起可用。能睡眠指 PID 1 執行的程式，持 spinlock 或關中斷時除外。',
  items: {
    v1: { shape: 'vline', x: 108, y: 158, h: 248 }, v2: { shape: 'vline', x: 188, y: 158, h: 248 },
    v3: { shape: 'vline', x: 238, y: 158, h: 248 }, v4: { shape: 'vline', x: 284, y: 158, h: 248 }, v5: { shape: 'vline', x: 328, y: 158, h: 248 },
    n1: { shape: 'text', x: 108, y: 20, label: '①', size: 16 }, n2: { shape: 'text', x: 188, y: 20, label: '②', size: 16 },
    n3: { shape: 'text', x: 238, y: 20, label: '③', size: 16 }, n4: { shape: 'text', x: 284, y: 20, label: '④', size: 16 }, n5: { shape: 'text', x: 328, y: 20, label: '⑤', size: 16 },
    l1: { shape: 'text', x: 4, y: 56, label: '配置記憶體', anchor: 'start', size: 13 },
    l2: { shape: 'text', x: 4, y: 96, label: '收中斷', anchor: 'start', size: 13 },
    l3: { shape: 'text', x: 4, y: 136, label: '能睡眠', anchor: 'start', size: 13 },
    l4: { shape: 'text', x: 4, y: 176, label: 'printk 存進', anchor: 'start', size: 13 },
    l5: { shape: 'text', x: 4, y: 216, label: '有 earlycon', anchor: 'start', size: 13 },
    l6: { shape: 'text', x: 4, y: 256, label: '沒有 earlycon', anchor: 'start', size: 13 },
    mem: { shape: 'bar', x: 116, y: 56, w: 80, h: 28, label: 'memblock', tone: 'warn' },
    km: { shape: 'bar', x: 196, y: 56, w: 190, h: 28, label: 'kmalloc', tone: 'ok' },
    irq: { shape: 'bar', x: 238, y: 96, w: 148, h: 28, label: '可以', tone: 'ok' },
    slp: { shape: 'bar', x: 284, y: 136, w: 102, h: 28, label: '可以', tone: 'ok' },
    log: { shape: 'bar', x: 94, y: 176, w: 292, h: 28, label: 'log buffer', tone: 'accent' },
    ec: { shape: 'bar', x: 130, y: 216, w: 256, h: 28, label: '序列埠看得到', tone: 'ok' },
    nec: { shape: 'bar', x: 328, y: 256, w: 58, h: 28, label: '看得到', tone: 'ok' },
    k1: { shape: 'text', x: 4, y: 304, label: '① setup_arch()：讀 device tree', anchor: 'start', size: 14 },
    k2: { shape: 'text', x: 4, y: 328, label: '② mm_core_init()：換成正式配置器', anchor: 'start', size: 14 },
    k3: { shape: 'text', x: 4, y: 352, label: '③ local_irq_enable()：打開中斷', anchor: 'start', size: 14 },
    k4: { shape: 'text', x: 4, y: 376, label: '④ kernel_init()：PID 1 開始執行', anchor: 'start', size: 14 },
    k5: { shape: 'text', x: 4, y: 400, label: '⑤ PL011 driver probe（第 5 回的 initcall）', anchor: 'start', size: 14 } },
  edges: {} })
.p('最下面兩列的差距，就是沒有 <code>earlycon</code> 時看不到訊息的那段時間。訊息都在 log buffer 裡，只是還沒有裝置可以送。')
.aside('<p>開機卡住、畫面什麼都沒有時，先在命令列加 <code>earlycon</code>。QEMU virt 的 device tree 指出了預設序列埠，所以不用填位址。加 <code>ignore_loglevel</code> 可以看到 <code>pr_debug</code> 以外的所有訊息。</p>', { kind: 'note' })
.conclude('<b>手法：把「產生訊息」和「輸出裝置」解耦</b>，早期的訊息先存起來。',
  { proof: '加 <code>earlycon</code> 開機：log 出現 <code>printk: legacy bootconsole [pl11] enabled</code>，之後出現 <code>console [ttyAMA0] enabled</code>，接著 <code>bootconsole [pl11] disabled</code>。' })

.verify('<p><code>verify/run.sh ch03-init-b1</code>：</p><pre>ch03 setup_arch   IRQ_masked=1 slab_state=0 system_state=0\nch03 memblock.memory.cnt=0 reserved.cnt=0\nch03 mm_core_init IRQ_masked=1 slab_state=0 system_state=0\nch03 memblock.memory.cnt=1 base=0x40000000 size=0x40000000 reserved.cnt=25\nch03 sched_init   IRQ_masked=1 slab_state=2 system_state=0\nch03 init_IRQ     IRQ_masked=1 slab_state=2 system_state=0\nch03 console_init IRQ_masked=0 slab_state=2 system_state=0\nch03 rest_init    IRQ_masked=0 slab_state=2 system_state=0\nch03 current=swapper/0 pid=0\nch03 rest_init gfp_allowed_mask=0xfff33f __GFP_DIRECT_RECLAIM=0\nch03 early initcalls: pid=1 system_state=1 gfp_allowed_mask=0xffffff</pre><p>三件事依序可用：記憶體（<code>slab_state</code> 0 變 2）、中斷（<code>IRQ_masked</code> 1 變 0）、console。但到 <code>rest_init</code> 為止 <code>system_state</code> 一直是 0（<code>SYSTEM_BOOTING</code>），也仍然只有 PID 0。</p>')
.next('子系統的骨架好了，系統卻還只有一條執行流。下回看它怎麼分出 PID 1、kthreadd，並叫醒第二顆 CPU。')
.emit();
