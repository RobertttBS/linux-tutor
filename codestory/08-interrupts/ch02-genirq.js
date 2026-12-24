'use strict';
const { P, series, r } = require('./common.js');
const GIC = 'drivers/irqchip/irq-gic-v3.c';
const DOM = 'kernel/irq/irqdomain.c';
const DESC = 'kernel/irq/irqdesc.c';
const CHIP = 'kernel/irq/chip.c';
const HAN = 'kernel/irq/handle.c';
const MAN = 'kernel/irq/manage.c';
const SPUR = 'kernel/irq/spurious.c';

P.chapter({ series, n: 2 })
.recall('上回中斷進來後換到 IRQ stack，<code>gic_handle_irq()</code> 讀出 INTID，呼叫 <code>generic_handle_domain_irq(gic_data.domain, irqnr)</code>。這時我們手上只有一個硬體號碼。')

.section('把中斷的事拆給三個角色', {
  goal: 'driver 作者不用懂中斷控制器，控制器 driver 作者不用懂裝置。',
  problem: '課本是一張表：號碼當索引，格子裡放 ISR。現實有三個難處。控制器的操作方式各不相同。同一套處理順序（先 mask 還是先 ack）跟觸發方式有關。一條線可能接好幾個裝置。' })
.p('genirq 把一條中斷描述成一個 <code>struct irq_desc</code>，裡面掛三樣東西，各由不同的人寫：')
.code({ file: 'include/linux/irqdesc.h', fn: 'struct irq_desc {', from: 'struct irq_data\t\tirq_data;', to: 'struct irqaction\t*action;', focus: {
    data: { has: 'struct irq_data\t\tirq_data;', refs: ['f-data'] }, flow: { has: 'irq_flow_handler_t\thandle_irq;', refs: ['f-flow'] }, act: { has: 'struct irqaction\t*action;', refs: ['f-act'] } } })
.fig({ type: 'struct', id: 'desc', name: 'struct irq_desc（節錄）', fields: [
    { id: 'f-data', name: 'irq_data', type: 'struct irq_data', note: '硬體側：hwirq、domain、chip（mask/unmask/eoi 的函式表）', cls: 'data' },
    { id: 'f-flow', name: 'handle_irq', type: 'flow handler', note: '處理順序：fasteoi、level、edge、percpu_devid', cls: 'hot' },
    { id: 'f-act', name: 'action', type: 'struct irqaction *', note: 'driver 側：handler、thread_fn、dev_id；共用線時是一條串列', cls: 'meta' },
    { gap: 'lock、depth、threads_oneshot、統計…' } ] })
.p(`${r('f-data', '<code>irq_data.chip</code>')} 是中斷控制器 driver 填的函式表。${r('f-flow', 'flow handler')} 是 genirq 提供的幾套固定流程。${r('f-act', '<code>action</code>')} 是 <code>request_irq()</code> 掛上去的。改 driver 的人只碰第三個。`)
.code({ file: 'include/linux/irq.h', fn: 'struct irq_data {', focus: { irq: 'unsigned int\t\tirq;', hw: 'irq_hw_number_t\t\thwirq;', chip: 'struct irq_chip\t\t*chip;', parent: 'struct irq_data\t\t*parent_data;' } })
.p('<code>parent_data</code> 是階層式 domain 用的：例如 PCI 的 MSI 要同時操作 MSI 表、ITS、GIC 三層，一條中斷就有三個 <code>irq_data</code> 串起來，每層一個 chip。')
.conclude('<code>irq_desc</code> 把硬體操作（chip）、處理順序（flow handler）、裝置反應（action）分開，三者各自替換。',
  { proof: 'GDB 在 timer 的 desc 上看到 <code>chip=GICv3</code>、<code>flow handler=&lt;handle_percpu_devid_irq&gt;</code>、<code>action name=arch_timer</code>。', cite: ['Documentation/core-api/genericirq.rst', 'The generic interrupt handling'] })

.section('把硬體號碼翻成 kernel 號碼', {
  goal: '從 GIC 回報的 INTID 幾個指令內找到 irq_desc。',
  problem: 'GIC 的號碼可以大到幾萬（LPI 從 8192 起），而且稀疏。GIC 後面還可能接 GPIO 控制器，它自己的 0 號跟 GIC 的 0 號不同。需要「（哪一顆控制器、硬體號碼）→ 唯一號碼」的翻譯。' })
.p('翻譯表屬於一個 <code>irq_domain</code>，每顆控制器一個。查表的函式很短：')
.code({ file: DOM, fn: 'struct irq_desc *__irq_resolve_mapping(struct irq_domain *domain,', from: 'rcu_read_lock();', to: 'rcu_read_unlock();', focus: {
    lin: { has: 'if (hwirq < domain->revmap_size)', refs: ['d-lin'] }, rd: { has: 'data = radix_tree_lookup(&domain->revmap_tree, hwirq);', refs: ['d-tree'] }, desc: { has: 'desc = irq_data_to_desc(data);', refs: ['d-desc'], near: 1089 } } })
.p('號碼小的走陣列（<code>revmap</code>），大的走 radix tree。讀的一方只拿 RCU，不拿鎖（Ch2 的手法）。<code>irq_data</code> 嵌在 <code>irq_desc</code> 裡，所以 <code>irq_data_to_desc()</code> 就是 <code>container_of</code>。')
.fig({ type: 'flow', id: 'dom', title: '兩套號碼', nodes: [
    { id: 'd-hw', label: 'INTID 232', sub: 'GIC 的 hwirq', kind: 'hw', col: 1, row: 2 },
    { id: 'd-lin', label: 'revmap[]', sub: 'hwirq < revmap_size', kind: 'mem', col: 2, row: 1 },
    { id: 'd-tree', label: 'revmap_tree', sub: '其餘的號碼', kind: 'mem', col: 2, row: 3 },
    { id: 'd-desc', label: 'irq_desc', sub: 'virq 22', kind: 'ok', col: 3, row: 2 } ],
  edges: [ { from: 'd-hw', to: 'd-lin', kind: 'data' }, { from: 'd-hw', to: 'd-tree', kind: 'data', dashed: true }, { from: 'd-lin', to: 'd-desc', kind: 'data' }, { from: 'd-tree', to: 'd-desc', kind: 'data', dashed: true } ],
  caption: 'virq 也叫 Linux IRQ 號碼。/proc/interrupts 左欄印的是它。' })
.p('virq 這邊的索引是一棵 maple tree（<code>sparse_irqs</code>），<code>irq_to_desc(virq)</code> 一次 <code>mtree_load</code>。')
.code({ file: DESC, fn: 'struct irq_desc *irq_to_desc(unsigned int irq)', near: 420, focus: { load: 'return mtree_load(&sparse_irqs, irq);' } })
.aside('<p>映射什麼時候建立？device tree 平台在探測裝置時解析 <code>interrupts</code> 屬性，呼叫 <code>irq_create_fwspec_mapping()</code>，它分配一個 virq、呼叫 domain 的 <code>alloc</code>／<code>map</code> 把 chip 和 flow handler 填好。本章的 module 直接呼叫同一個函式，參數照 GIC 的 device tree 格式：（0 表示 SPI，號碼 200，觸發方式），INTID 就是 200 + 32。</p>', { kind: 'deep' })
.conclude('hwirq 只在一個 domain 內有意義；virq 全機唯一。driver 拿到的永遠是 virq，不要寫死它。',
  { proof: 'module 印出 <code>ch08 map: hwirq=232 -&gt; virq=22 chip=GICv3 … domain=:intc@8000000-1</code>。', cite: [DOM, '__irq_resolve_mapping() - Find a linux irq from a hw irq number.'] })

.section('依中斷種類挑一套處理順序', {
  goal: '不同電氣特性的中斷，用對的順序 mask、ack、呼叫 handler、eoi。',
  problem: 'edge 中斷只在訊號跳變時記一次，處理中又來一次不能漏。level 中斷線沒放掉就一直算有事。每顆 CPU 私有的中斷（timer）則根本不需要鎖。一套流程做不到全部。' })
.p('建立映射時，GIC driver 依 INTID 範圍決定 flow handler：')
.code({ file: GIC, fn: 'static int gic_irq_domain_map(struct irq_domain *d, unsigned int irq,', from: 'switch (__get_intid_range(hw)) {', to: 'irqd_set_single_target(irqd);', title: 'gic_irq_domain_map() 的 switch（節錄前三個分支）', focus: {
    pp: { has: 'handle_percpu_devid_irq, NULL, NULL);', refs: ['t-ppi'] }, spi: { has: 'handle_fasteoi_irq, NULL, NULL);', refs: ['t-spi'] } } })
.fig({ type: 'table', id: 't', title: 'GIC 的中斷種類', cols: ['INTID', '名稱', '誰收', 'flow handler'], rows: [
    { id: 't-sgi', cells: ['0–15', 'SGI（核間中斷）', '指定的 CPU', '<code>handle_percpu_devid_irq</code>'] },
    { id: 't-ppi', cells: ['16–31', 'PPI（timer、PMU）', '固定那顆 CPU', '<code>handle_percpu_devid_irq</code>'] },
    { id: 't-spi', cells: ['32–1019', 'SPI（一般裝置）', '設定 affinity 決定', '<code>handle_fasteoi_irq</code>'] },
    { id: 't-lpi', cells: ['8192 起', 'LPI（MSI，經 ITS）', 'ITS 決定', '依上層 domain 設定'] } ] })
.p('GICv3 自己就處理了 pending 狀態，軟體只需要在結尾說一聲 eoi，所以叫 <b>fasteoi</b>。主要流程：')
.code({ file: CHIP, fn: 'void handle_fasteoi_irq(struct irq_desc *desc)', focus: {
    lock: 'guard(raw_spinlock)(&desc->lock);', pm: 'if (!irq_can_handle_pm(desc)) {', acts: { has: 'if (!irq_can_handle_actions(desc)) {', refs: ['ff-off'] },
    one: { has: 'if (desc->istate & IRQS_ONESHOT)', refs: ['ff-mask'] }, run: { has: 'handle_irq_event(desc);', refs: ['ff-run'] }, eoi: { has: 'cond_unmask_eoi_irq(desc, chip);', refs: ['ff-eoi'] }, re: 'check_irq_resend(desc, false);' },
  skip: [['* When an affinity change races with IRQ handling', 'the previous one - it may need to be resent.']] })
.p('<code>guard(raw_spinlock)</code> 拿 <code>desc-&gt;lock</code>，函式任何出口自動放開。用 <code>raw_</code> 版本是因為這裡在 <code>PREEMPT_RT</code> 下也絕不能睡。')
.fig({ type: 'flow', id: 'ff', title: 'handle_fasteoi_irq 的路', nodes: [
    { id: 'ff-off', label: '沒人接或被 disable？', sub: 'mask + eoi 後返回', kind: 'note', col: 1, row: 1 },
    { id: 'ff-mask', label: 'ONESHOT 先 mask', sub: '給 irq thread 用', kind: 'code', col: 1, row: 2 },
    { id: 'ff-run', label: 'handle_irq_event()', sub: '走訪 action', kind: 'code', col: 1, row: 3 },
    { id: 'ff-eoi', label: 'eoi（有條件地）', sub: 'ONESHOT 時可能保持 mask', kind: 'hw', col: 1, row: 4 } ],
  edges: [ { from: 'ff-off', to: 'ff-mask', kind: 'pass' }, { from: 'ff-mask', to: 'ff-run', kind: 'call' }, { from: 'ff-run', to: 'ff-eoi', kind: 'pass' } ] })
.p('「被 disable」的情況值得注意。<code>disable_irq()</code> 不是立刻碰硬體，它先記在 desc 上（lazy disable）。中斷真的來了，這裡才 mask，並記下 <code>IRQS_PENDING</code>，等 <code>enable_irq()</code> 時補送。')
.conclude('flow handler 是固定的幾套順序；GICv3 的 SPI 走 fasteoi：需要時先 mask，跑 action，最後 eoi。',
  { proof: 'module 印出 <code>flow=handle_fasteoi_irq</code>；handler 裡讀 GIC 狀態是 <code>active=1 pending=0</code>，返回後 <code>active=0</code>。', cite: [MAN, 'void __disable_irq(struct irq_desc *desc)'] })

.section('跑完這條線上的所有 handler', {
  goal: '呼叫 driver 的函式時不拿鎖，同時保證同一條線不會在兩顆 CPU 上重入。',
  problem: '拿著 <code>desc-&gt;lock</code> 呼叫 handler 的話，handler 裡的 <code>disable_irq_nosync()</code> 會自我死鎖，其他 CPU 查狀態也要乾等。放掉鎖的話，要有別的方法擋住同時進來的第二次。' })
.code({ file: HAN, fn: 'irqreturn_t handle_irq_event(struct irq_desc *desc)', focus: {
    set: { has: 'irqd_set(&desc->irq_data, IRQD_IRQ_INPROGRESS);', refs: ['ip-on'] }, un: { has: 'raw_spin_unlock(&desc->lock);', refs: ['ip-on'] }, call: { has: 'ret = handle_irq_event_percpu(desc);', refs: ['ip-run'] }, lk: { has: 'raw_spin_lock(&desc->lock);', refs: ['ip-off'] } } })
.fig({ type: 'flow', id: 'ip', title: '用旗標代替持鎖', nodes: [
    { id: 'ip-on', label: '持鎖：設 INPROGRESS', sub: '然後放鎖', kind: 'code', col: 1, row: 1 },
    { id: 'ip-run', label: '無鎖：呼叫 action', sub: '別的 CPU 看到旗標就退出', kind: 'code', col: 1, row: 2 },
    { id: 'ip-off', label: '持鎖：清 INPROGRESS', sub: 'synchronize_irq 可以放行', kind: 'code', col: 1, row: 3 } ],
  edges: [ { from: 'ip-on', to: 'ip-run', kind: 'pass' }, { from: 'ip-run', to: 'ip-off', kind: 'pass' } ] })
.p('<b>手法：鎖只用來改狀態，長時間的工作由「狀態旗標」保護。</b>真正呼叫 driver 的迴圈在下一層：')
.code({ file: HAN, fn: 'irqreturn_t __handle_irq_event_percpu(struct irq_desc *desc)', from: 'for_each_action_of_desc(desc, action) {', to: 'retval |= res;', focus: {
    loop: 'for_each_action_of_desc(desc, action) {', call: { has: 'res = action->handler(irq, action->dev_id);', near: 219 }, warn: 'local_irq_disable();', wake: '__irq_wake_thread(desc, action);', acc: 'retval |= res;' },
  skip: [['if (irq_settings_can_thread(desc) &&', 'lockdep_hardirq_threaded();'], ['if (static_branch_unlikely(&irqhandler_duration_check_enabled)) {', '} else {']] })
.p('共用一條線時（<code>IRQF_SHARED</code>），串列上<b>每一個</b> handler 都會被呼叫，不管誰才是正主。所以 handler 的第一件事是讀自己裝置的狀態暫存器：不是我的就回 <code>IRQ_NONE</code>。<code>dev_id</code> 是分辨彼此的 cookie，共用時必填，<code>free_irq()</code> 也靠它找到要拆哪一個。')
.p('返回值三種：<code>IRQ_NONE</code>（不是我的）、<code>IRQ_HANDLED</code>（處理完了）、<code>IRQ_WAKE_THREAD</code>（叫 irq thread 接手，第 4 回）。還有一條硬規則寫在迴圈裡：handler 返回時中斷必須仍是關的，否則印警告再幫你關掉。')
.conclude('呼叫 handler 時不持鎖，靠 <code>INPROGRESS</code> 擋重入；共用線上的每個 handler 都要自己判斷「是不是我」。',
  { proof: 'B2 的 call trace 順序是 <code>handle_fasteoi_irq → handle_irq_event → __handle_irq_event_percpu → atomic_fn [lab]</code>。', cite: [MAN, '((irqflags & IRQF_SHARED) && !dev_id)'] })

.section('發現沒人認領的中斷就關掉它', {
  goal: '一個壞掉的裝置或寫錯的 handler，不會讓整台機器卡死在中斷裡。',
  problem: 'level 中斷如果沒人清掉來源，eoi 完立刻再來，CPU 什麼事都做不了。genirq 分辨不出裝置的狀態，但它看得到每次的返回值。' })
.p('每次 <code>handle_irq_event_percpu()</code> 之後呼叫 <code>note_interrupt()</code>。它數「沒人認領」的次數：')
.code({ file: SPUR, fn: 'void note_interrupt(struct irq_desc *desc, irqreturn_t action_ret)', from: 'desc->irq_count++;', to: 'desc->irqs_unhandled = 0;', focus: {
    n: { has: 'if (likely(desc->irq_count < 100000))', refs: ['sp-count'] }, bad: { has: 'if (unlikely(desc->irqs_unhandled > 99900)) {', refs: ['sp-ratio'] }, kill: { has: 'irq_disable(desc);', refs: ['sp-off'] }, poll: 'mod_timer(&poll_spurious_irq_timer, jiffies + POLL_SPURIOUS_IRQ_INTERVAL);' } })
.fig({ type: 'flow', id: 'sp', title: '判定卡死的門檻', nodes: [
    { id: 'sp-count', label: '累積 100000 次', sub: '一輪', kind: 'note', col: 1, row: 1 },
    { id: 'sp-ratio', label: '超過 99900 次 IRQ_NONE？', kind: 'note', col: 1, row: 2 },
    { id: 'sp-off', label: 'disable 這條線', sub: '改用 timer 輪詢', kind: 'bad', col: 1, row: 3 } ],
  edges: [ { from: 'sp-count', to: 'sp-ratio', kind: 'pass' }, { from: 'sp-ratio', to: 'sp-off', kind: 'drop' } ] })
.p('dmesg 會看到 <code>irq N: nobody cared</code> 接著 <code>Disabling IRQ #N</code>。在新板子上看到它，常見原因是 handler 沒清掉裝置的中斷狀態、清了但寫入還沒送到裝置就返回，或 device tree 把觸發方式寫反。觀察工具是 <code>/proc/interrupts</code> 的計數在暴增，以及 <code>/proc/irq/N/spurious</code>。')
.p('driver 端的正常寫法很短：')
.code({ file: 'include/linux/interrupt.h', fn: 'request_irq(unsigned int irq, irq_handler_t handler, unsigned long flags,', focus: { r: 'return request_threaded_irq(irq, handler, NULL, flags | IRQF_COND_ONESHOT, name, dev);' } })
.p('<code>request_irq()</code> 只是「沒有 thread 函式」的 <code>request_threaded_irq()</code>。註冊成功那一刻中斷就可能進來，所以 handler 會用到的資料必須在呼叫前全部備好。拆除時先在裝置上關掉中斷來源，再 <code>free_irq()</code>；後者會等別的 CPU 上正在跑的 handler 結束。')
.conclude('genirq 用返回值統計抓失控的中斷：10 萬次裡超過 99900 次沒人認領就關線。',
  { proof: '未確認：本章沒有實際製造中斷風暴。要看的話，在 module 用 level SPI 並讓 handler 回 <code>IRQ_NONE</code>。', cite: [SPUR, 'irq %d: nobody cared (try booting with the'] })

.verify('<p>module 走一遍完整路徑（指令見本章實驗，參數 <code>ch08=hard</code>）：</p><pre>ch08 map: hwirq=232 -&gt; virq=22 chip=GICv3 flow=handle_fasteoi_irq domain=:intc@8000000-1\nch08 handler: comm=swapper/0 preempt_count=0x1000001 hardirq=1 softirq=0 irqs_off=1 on_task_stack=0\nch08 handler: in GIC: active=1 pending=0\nch08 after: active=0 pending=0</pre><p><code>/proc/interrupts</code> 裡同一台機器的兩種中斷長這樣：timer 是 <code>11: … GICv3 27 Level arch_timer</code>，左邊 11 是 virq、27 是 hwirq。同一個欄位在 MSI 中斷上顯示 <code>ITS-PCI-MSIX-…</code>，那是另一個 domain 的號碼。</p>')
.next('現在 handler 跑起來了，但它在中斷關閉下執行。收一個網路封包要走完整個協定堆疊，不能這樣做。下一回看 softirq。')
.emit();
