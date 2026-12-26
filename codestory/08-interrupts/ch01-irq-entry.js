'use strict';
const { P, series, r } = require('./common.js');
const EC = 'arch/arm64/kernel/entry-common.c';
const IRQ = 'arch/arm64/kernel/irq.c';
const GIC = 'drivers/irqchip/irq-gic-v3.c';
const SOFT = 'kernel/softirq.c';
const PRE = 'include/linux/preempt.h';

P.chapter({ series, n: 1 })

.section('先看中斷走過哪些層', {
  goal: '在讀任何一段程式之前，先知道整條路有哪幾站，每一站解決什麼問題。',
  problem: '課本的說法是：裝置舉手，CPU 存下暫存器，跳到 ISR，做完返回。真實 kernel 在這四步之間多了好幾件事。它要能在任何地方被打斷、不能把 stack 撐爆、要讓別的程式知道「現在不能睡」、還要支援很多種中斷控制器。' })
.p('Ch5 看過 arm64 的例外向量表：系統呼叫和中斷都從那裡進來，只是落在不同的格子。中斷在 kernel 裡發生時，走的是「EL1h IRQ」那一格。下面是整條路：')
.fig({ type: 'flow', id: 'path', title: '一次中斷的六站', nodes: [
    { id: 'p-vec', label: '向量 + pt_regs', sub: '把現場存到 stack', kind: 'hw', col: 1, row: 1 },
    { id: 'p-el1', label: '__el1_irq()', sub: '記帳：進入中斷', kind: 'code', col: 1, row: 2 },
    { id: 'p-stack', label: 'call_on_irq_stack', sub: '換到 IRQ stack', kind: 'code', col: 1, row: 3 },
    { id: 'p-gic', label: 'gic_handle_irq()', sub: '問 GIC 是哪一個', kind: 'code', col: 2, row: 3 },
    { id: 'p-gen', label: 'genirq', sub: '找到 driver handler', kind: 'stack', col: 2, row: 2 },
    { id: 'p-exit', label: 'irq_exit_rcu()', sub: 'softirq、要不要換人', kind: 'code', col: 2, row: 1 } ],
  edges: [ { from: 'p-vec', to: 'p-el1', kind: 'call' }, { from: 'p-el1', to: 'p-stack', kind: 'call' },
    { from: 'p-stack', to: 'p-gic', kind: 'call' }, { from: 'p-gic', to: 'p-gen', kind: 'call' },
    { from: 'p-gen', to: 'p-exit', kind: 'pass', label: '返回後' } ],
  caption: '本回講除了 genirq 以外的五站。genirq 是下一回。' })
.p('硬體做的事很少。CPU 收到 IRQ 時，把目前的 PC 放進 <code>ELR_EL1</code>、狀態放進 <code>SPSR_EL1</code>、自動把中斷遮住，然後跳到向量。它<b>不會</b>幫你存通用暫存器，那是向量後面組合語言的工作。存好的結果是一個 <code>struct pt_regs</code>，C 函式收到它的位址。')
.p('組合語言呼叫的第一個 C 函式是這個。它只做一件事：把「誰是最上層的中斷處理函式」傳下去。')
.code({ file: EC, fn: 'asmlinkage void noinstr el1h_64_irq_handler(struct pt_regs *regs)', focus: { h: 'el1_interrupt(regs, handle_arch_irq);' } })
.p('<code>handle_arch_irq</code> 是一個函式指標。它的初始值是一個直接 <code>panic</code> 的函式。開機時中斷控制器的 driver 用 <code>set_handle_irq()</code> 把自己登記進去，而且只能登記一次。')
.code({ file: IRQ, fn: 'int __init set_handle_irq(void (*handle_irq)(struct pt_regs *))', focus: { once: 'return -EBUSY;', set: 'handle_arch_irq = handle_irq;' },
  note: '這個指標宣告成 <code>__ro_after_init</code>：開機完成後它所在的記憶體變成唯讀。' })
.aside('<p><code>noinstr</code> 表示「這個函式不准被插樁」：ftrace、kprobe、KASAN 都不能在裡面插程式。原因是此時 RCU、lockdep、tracing 還不知道 CPU 進了 kernel，插進來的程式可能讀到過期的資料。改進入路徑時，新增的呼叫也必須是 <code>noinstr</code> 或放在 <code>instrumentation_begin()</code> 之後。</p><p><code>ARM64_PSEUDO_NMI</code> 用中斷優先權模擬 NMI。<code>B1</code> 沒開，所以 <code>el1_interrupt()</code> 一定走 <code>__el1_irq()</code>。</p>', { kind: 'deep' })
.conclude('中斷進來後，硬體只存 PC 和狀態；其餘由向量程式存成 <code>pt_regs</code>，再經一個開機時填好的函式指標交給中斷控制器 driver。',
  { proof: 'GDB 印 <code>handle_arch_irq</code> 得到 <code>&lt;gic_handle_irq&gt;</code>（<code>verify/run.sh ch08-timer-b1</code>）。', cite: [IRQ, 'void (*handle_arch_irq)(struct pt_regs *) __ro_after_init = default_handle_irq;'] })

.section('讓中斷前後各記一筆帳', {
  goal: '進出中斷時，RCU、lockdep、時間統計和「現在是什麼脈絡」都保持正確。',
  problem: 'handler 是普通的 C 程式，它會呼叫普通的 kernel 函式。那些函式假設 RCU 有在看這顆 CPU、假設能從某個變數問出「我在不在中斷裡」。這些都要在呼叫 handler 前設好，返回前還原。' })
.p('整個骨架只有五行，順序很重要：')
.code({ file: EC, fn: 'static __always_inline void __el1_irq(struct pt_regs *regs,', focus: {
    a: { has: 'state = arm64_enter_from_kernel_mode(regs);' }, b: 'irq_enter_rcu();', c: 'do_interrupt_handler(regs, handler);', d: 'irq_exit_rcu();', e: 'arm64_exit_to_kernel_mode_preempt(regs, state);' } })
.p('第一行與最後一行是「進出 kernel 例外」的通用記帳，保護 RCU 和 lockdep。中間的 <code>irq_enter_rcu()</code> / <code>irq_exit_rcu()</code> 是中斷專屬的。<code>irq_enter_rcu()</code> 最關鍵的一步藏在一個巨集裡：')
.code({ file: 'include/linux/hardirq.h', fn: '#define __irq_enter_raw()', end: '} while (0)', focus: { add: 'preempt_count_add(HARDIRQ_OFFSET);' } })
.p('<code>preempt_count</code> 是每個 task 的一個整數（放在 <code>thread_info</code> 裡）。名字叫「搶佔計數」，其實它把好幾個計數疊在同一個字裡。中斷沒有自己的 task，所以它加在<b>被打斷的那個 task</b> 身上，返回前減掉。欄位的切法是：')
.code({ file: PRE, fn: '#define PREEMPT_SHIFT\t0', from: '#define PREEMPT_SHIFT\t0', to: '#define NMI_SHIFT', focus: {
    s: { has: '#define SOFTIRQ_SHIFT', refs: ['pc-soft'] }, d: { has: '#define HARDIRQ_DISABLE_SHIFT', refs: ['pc-hdis'] }, h: { has: '#define HARDIRQ_SHIFT', refs: ['pc-hard'] } } })
.p('下面把本章量到的三個值照欄位拆開。左邊是高位，和十六進位的寫法同一個方向。看每一列哪一格不是 0：')
.fig({ type: 'tree', id: 'pc', title: '看哪一段不是 0，就知道現在的狀態',
  alt: 'preempt_count 由高位到低位分成 NMI、hardirq、硬中斷關閉、softirq、preempt 五欄，下面三列是三個實測值拆進各欄的樣子',
  width: 390, height: 262,
  legend: '第二列小字是 bit 編號，左邊是高位。三個值都是本章實測，印出來時會省略開頭的 0。前兩列最右邊的 1 是被打斷的 idle 原本就有的。',
  items: {
    nmi: { shape: 'text', x: 37, y: 16, label: 'NMI', size: 14 },
    nmib: { shape: 'text', x: 37, y: 35, label: '28–31', size: 13 },
    hard: { shape: 'text', x: 91, y: 16, label: 'hardirq', size: 14 },
    hardb: { shape: 'text', x: 91, y: 35, label: '24–27', size: 13 },
    hdis: { shape: 'text', x: 165, y: 16, label: '硬中斷關閉', size: 14 },
    hdisb: { shape: 'text', x: 165, y: 35, label: '16–23', size: 13 },
    soft: { shape: 'text', x: 249, y: 16, label: 'softirq', size: 14 },
    softb: { shape: 'text', x: 249, y: 35, label: '8–15', size: 13 },
    pre: { shape: 'text', x: 333, y: 16, label: 'preempt', size: 14 },
    preb: { shape: 'text', x: 333, y: 35, label: '0–7', size: 13 },
    th: { shape: 'text', x: 15, y: 64, label: 'handler 裡：0x01000001', size: 14, anchor: 'start' },
    hnmi: { shape: 'box', x: 37, y: 96, w: 44, h: 32, label: '0', tone: 'plain' },
    hhard: { shape: 'box', x: 91, y: 96, w: 64, h: 32, label: '1', tone: 'accent' },
    hhdis: { shape: 'box', x: 165, y: 96, w: 84, h: 32, label: '00', tone: 'plain' },
    hsoft: { shape: 'box', x: 249, y: 96, w: 84, h: 32, label: '00', tone: 'plain' },
    hpre: { shape: 'box', x: 333, y: 96, w: 84, h: 32, label: '01', tone: 'accent' },
    ts: { shape: 'text', x: 15, y: 136, label: 'softirq 裡：0x00000101', size: 14, anchor: 'start' },
    snmi: { shape: 'box', x: 37, y: 168, w: 44, h: 32, label: '0', tone: 'plain' },
    shard: { shape: 'box', x: 91, y: 168, w: 64, h: 32, label: '0', tone: 'plain' },
    shdis: { shape: 'box', x: 165, y: 168, w: 84, h: 32, label: '00', tone: 'plain' },
    ssoft: { shape: 'box', x: 249, y: 168, w: 84, h: 32, label: '01', tone: 'accent' },
    spre: { shape: 'box', x: 333, y: 168, w: 84, h: 32, label: '01', tone: 'accent' },
    tb: { shape: 'text', x: 15, y: 208, label: '只是關掉 BH：0x00000200', size: 14, anchor: 'start' },
    bnmi: { shape: 'box', x: 37, y: 240, w: 44, h: 32, label: '0', tone: 'plain' },
    bhard: { shape: 'box', x: 91, y: 240, w: 64, h: 32, label: '0', tone: 'plain' },
    bhdis: { shape: 'box', x: 165, y: 240, w: 84, h: 32, label: '00', tone: 'plain' },
    bsoft: { shape: 'box', x: 249, y: 240, w: 84, h: 32, label: '02', tone: 'accent' },
    bpre: { shape: 'box', x: 333, y: 240, w: 84, h: 32, label: '00', tone: 'plain' } },
  edges: {}, hot: ['hhard'] })
.p('第三列要小心：softirq 那一欄不是 0，但沒有人在處理 softirq。正在處理時這一欄加 1，只是關掉 BH（暫時不准跑 softirq）時加 2。第 3 回會用到。')
.p(`所以 ${r('pc-hard', 'hardirq 欄')}加一就是 <code>0x01000000</code>。本章後面每一次量測都會印這個字，你可以直接從十六進位讀出脈絡。舊書和舊文章常寫 hardirq 從 bit 16 開始；7.4 在中間加了 ${r('pc-hdis', '「硬中斷關閉次數」')}欄，位置往上移了。<b>不要寫死這些位移，用下面的判斷巨集。</b>`)
.code({ file: PRE, fn: ' * Macros to retrieve the current execution context:', end: ' * The following macros are deprecated', from: '#define in_nmi()', to: '#define in_serving_softirq()', title: '脈絡判斷巨集（節錄）', near: 135 })
.aside('<p>舊的 <code>in_interrupt()</code> 和 <code>in_softirq()</code> 在原始碼裡標為 deprecated。它們在「只是關掉了 BH」的時候也回傳非 0，容易誤判成「我正在處理 softirq」。新程式用 <code>in_hardirq()</code>、<code>in_serving_softirq()</code>、<code>in_task()</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：把多個巢狀狀態塞進一個計數器的不同欄位</b>，一次讀取就能回答「能不能搶佔、能不能睡」。',
  { proof: 'module 在 handler 裡讀到 <code>preempt_count=0x1000001 hardirq=1</code>：hardirq 欄是 1；最低位的 1 是被打斷的 idle task 原本就有的。', cite: [PRE, 'The hardirq count could in theory be the same as the number of'] })

.section('換到專用的 stack 再跑 handler', {
  goal: 'handler 的呼叫鏈再深，也不會壓壞被打斷 task 的 stack。',
  problem: '每個 task 的 kernel stack 在 arm64 上只有 16 KiB 左右（Ch4）。中斷可能落在呼叫鏈最深的地方。如果 handler 直接往下長，加上 softirq 裡的網路 stack，很容易超出。' })
.p('每顆 CPU 在開機時另外配一塊 IRQ stack，位址記在 per-CPU 變數 <code>irq_stack_ptr</code>：')
.code({ file: IRQ, fn: 'static int __init init_irq_stacks(void)', focus: { alloc: 'p = arch_alloc_vmap_stack(IRQ_STACK_SIZE, early_cpu_to_node(cpu));', save: 'per_cpu(irq_stack_ptr, cpu) = p;' } })
.p('用 <code>vmap</code> 配置的好處是兩側有沒映射的 guard page：溢位會當場 fault，不會默默踩壞別人。切換的判斷很短：')
.code({ file: EC, fn: 'static void do_interrupt_handler(struct pt_regs *regs,', focus: {
    regs: 'struct pt_regs *old_regs = set_irq_regs(regs);', chk: { has: 'if (on_thread_stack())', refs: ['stk-regs'] }, sw: { has: 'call_on_irq_stack(regs, handler);', refs: ['stk-h1'] }, direct: 'handler(regs);' } })
.p('只有「現在還在 task stack 上」才切換。如果中斷是在 IRQ stack 上發生的（例如 softirq 開著中斷時又來一個），就直接往下用。<code>set_irq_regs()</code> 把現場位址存起來，讓深處的程式（例如 perf 取樣）問得到「被打斷時的暫存器」。')
.p('下面跟著 <code>sp</code> 走一遍，看它什麼時候換 stack、什麼時候不換。第 5 步的 softirq 在第 3 回細講，這裡只看 stack。')
.fig({ type: 'anim', id: 'stk',
  title: '從 task stack 進來才換，已經在 IRQ stack 就往下疊',
  alt: '兩塊 stack 並排：第一次中斷把現場留在 task stack，sp 換到 IRQ stack 跑 handler，再換過去跑 softirq；softirq 期間又來的中斷直接疊在 IRQ stack 上',
  width: 390, height: 290,
  legend: '大小不按比例，省略 call_on_irq_stack 在 task stack 上留的一小塊連結。情境是舉例：打斷的是 kernel 裡的 task，而且它沒有關 BH（關 BH＝暫時不准跑 softirq）。',
  code: { cite: 'arch/arm64/kernel/entry-common.c', lines: [
    'if (on_thread_stack())', '\tcall_on_irq_stack(regs, handler);', 'else', '\thandler(regs);' ] },
  items: {
    lf: { shape: 'box', x: 98, y: 152, w: 176, h: 224 },
    rf: { shape: 'box', x: 292, y: 152, w: 176, h: 224 },
    ln: { shape: 'text', x: 98, y: 20, label: 'task 的 stack', size: 14 },
    rn: { shape: 'text', x: 292, y: 20, label: '這顆 CPU 的 IRQ stack', size: 14 },
    task: { shape: 'box', x: 98, y: 70, w: 160, h: 44, label: 'task 的呼叫鏈' },
    regs: { shape: 'box', x: 98, y: 120, w: 160, h: 44, label: '第 1 次的現場', sub: 'pt_regs', tone: 'warn' },
    h1: { shape: 'box', x: 292, y: 70, w: 160, h: 44, label: '第 1 次的 handler', tone: 'ok' },
    soft: { shape: 'box', x: 292, y: 70, w: 160, h: 44, label: 'softirq', tone: 'ok' },
    regs2: { shape: 'box', x: 292, y: 120, w: 160, h: 44, label: '第 2 次的現場', sub: 'pt_regs', tone: 'warn' },
    h2: { shape: 'box', x: 292, y: 170, w: 160, h: 44, label: '第 2 次的 handler', tone: 'ok' },
    sp: { shape: 'box', x: 98, y: 110, w: 44, h: 26, label: 'sp', tone: 'accent' },
    dir: { shape: 'text', x: 195, y: 278, label: '上面是高位址，stack 往下長', size: 13 } },
  edges: {},
  hidden: ['regs', 'h1', 'soft', 'regs2', 'h2'],
  steps: [
    { say: 'task 在自己的 stack 上跑。sp 指著目前用到的最底端，IRQ stack 是空的。', hot: ['sp'] },
    { say: '中斷來了。現場（被打斷時的暫存器）存在 task 自己的 stack 上，還沒有換 stack。', show: ['regs'], set: { sp: { y: 160 } }, hot: ['regs'] },
    { say: '現在還在 task stack 上，所以換過去：sp 跳到 IRQ stack 頂端，handler 在那裡跑。', line: 1, show: ['h1'], set: { sp: { x: 292, y: 110 } }, hot: ['sp', 'h1'] },
    { say: 'handler 返回，sp 回到 task stack。現場一直留在原地。', hide: ['h1'], set: { sp: { x: 98, y: 160 } }, hot: ['sp'] },
    { say: '有欠著的 softirq，再換到 IRQ stack 一次。這次是開著中斷跑的。', show: ['soft'], set: { sp: { x: 292, y: 110 } }, hot: ['sp', 'soft'] },
    { say: '又來一個中斷。已經在 IRQ stack 上，現場和 handler 直接往下疊，不換 stack。', line: 3, show: ['regs2', 'h2'], set: { sp: { y: 210 } }, hot: ['regs2', 'h2'] },
    { say: '第 2 次中斷結束，回到 softirq。它打斷的就是 softirq，所以返回前不會再開一層 softirq。', hide: ['regs2', 'h2'], set: { sp: { y: 110 } }, hot: ['soft'] },
    { say: 'softirq 做完，sp 回到 task stack。接著還原現場，task 就能繼續跑。', hide: ['soft'], set: { sp: { x: 98, y: 160 } }, hot: ['sp', 'regs'] } ],
})
.p('第 1 次的現場從頭到尾留在 task stack，只有 handler 和 softirq 的呼叫鏈在 IRQ stack。第 5 步換 stack 的函式是 <code>do_softirq_own_stack()</code>，它用的也是 <code>call_on_irq_stack</code>。', { cite: [IRQ, 'call_on_irq_stack(NULL, ____do_softirq);'] })
.p('<code>call_on_irq_stack</code> 是組合語言：存好 frame pointer、把 <code>sp</code> 設到 IRQ stack 頂端、呼叫 handler、再從 frame pointer 找回原來的 <code>sp</code>。因為 frame 鏈接得起來，oops 的 call trace 能從 IRQ stack 一路印回 task stack。下面這段是在 <code>B2</code> 上讓 handler 故意觸發警告得到的（節錄）：')
.p('<code>__might_resched → atomic_fn [lab] → __handle_irq_event_percpu → handle_irq_event → handle_fasteoi_irq → generic_handle_domain_irq → gic_handle_irq → call_on_irq_stack → do_interrupt_handler → el1_interrupt → el1h_64_irq → _raw_spin_unlock_irqrestore → … → lab_init → do_one_initcall → … → el0t_64_sync</code>')
.p('從右往左讀：一個 <code>insmod</code> 的系統呼叫，執行到開中斷的那一瞬間被打斷，<code>call_on_irq_stack</code> 以左的部分跑在 IRQ stack 上。<b>看到 oops 裡有 <code>call_on_irq_stack</code>，就知道它上下兩段屬於不同的執行脈絡</b>，下半段是無辜的路過者。')
.conclude('每顆 CPU 一塊 IRQ stack；只有從 task stack 進來時才切過去，現場留在原地。',
  { proof: 'GDB 停在 timer 中斷的 flow handler 時，<code>sp</code> 落在本 CPU 的 <code>irq_stack_ptr</code> 範圍內（<code>ch08 sp on irq stack: 1</code>）；module 的 handler 印出 <code>on_task_stack=0</code>。', cite: ['arch/arm64/kernel/entry.S', 'ldr_this_cpu x16, irq_stack_ptr, x17'] })

.section('向中斷控制器問號碼、回報完成', {
  goal: '知道是哪一個中斷，並讓中斷控制器在適當的時候放行下一個。',
  problem: 'CPU 只有一條 IRQ 線，不知道是誰。這台機器的中斷控制器是 GICv3。要向它讀出號碼（INTID），處理完要告訴它，否則同一個中斷不會再送來。' })
.p('GIC 上每個中斷有四種狀態：inactive、pending（發生了還沒收）、active（收了還沒處理完）、active 加 pending（處理中又發生一次）。CPU 讀 <code>ICC_IAR1_EL1</code> 這個系統暫存器，一次完成「取得號碼」和「pending 變 active」。')
.code({ file: GIC, fn: 'static void __gic_handle_irq_from_irqson(struct pt_regs *regs)', focus: { iar: { has: 'irqnr = gic_read_iar();', refs: ['eoi-iar'] }, un: 'gic_unmask_pnmis();', call: '__gic_handle_irq(irqnr, regs);' } })
.code({ file: GIC, fn: 'static void __gic_handle_irq(u32 irqnr, struct pt_regs *regs)', focus: {
    spec: 'if (gic_irqnr_is_special(irqnr))', ack: { has: 'gic_complete_ack(irqnr);', refs: ['eoi-w1'] }, disp: { has: 'if (generic_handle_domain_irq(gic_data.domain, irqnr)) {', refs: ['eoi-start'] }, bad: 'gic_deactivate_unhandled(irqnr);' } })
.p('1020 到 1023 是保留號碼，代表「沒有東西要收」，直接返回。<code>generic_handle_domain_irq()</code> 找不到對應的號碼時，也要把它收尾掉再警告，否則這條中斷永遠停在 active。')
.p('「回報完成」在 GICv3 上有兩種模式，kernel 開機時選一次：')
.code({ file: GIC, fn: 'static inline void gic_complete_ack(u32 irqnr)', focus: { k: 'if (static_branch_likely(&supports_deactivate_key))', eoi: { has: 'write_gicreg(irqnr, ICC_EOIR1_EL1);', refs: ['eoi-w1'] }, isb: 'isb();' } })
.p('<code>static_branch_likely</code> 是 static key：開機時把分支改寫成無條件跳躍或 NOP，之後不用讀變數。<code>isb()</code> 是指令同步屏障，保證讀 IAR 的效果在後面的 handler 開始前生效。')
.p('讀 IAR 時，GIC 做了兩件事：把這顆 CPU 的優先權升高，並把這條中斷設成 active。處理完，這兩件都要撤掉。先只看模式 0，本章的虛擬機用的就是它：handler 結束後寫一次 EOIR 暫存器，兩件一起撤，也就是下圖的上半。')
.p('下半是模式 1，開機時有 EL2（hypervisor 用的權限等級）才會用。它拆成兩步：先寫 EOIR，再寫另一個暫存器 DIR。看兩者各在什麼時候撤掉：')
.fig({ type: 'timeline', id: 'eoi', title: '提早降的只有優先權，同一條中斷一直被擋到最後',
  alt: '時間軸：兩種模式都在讀 IAR 時升高優先權並變成 active。EOImode 0 在 handler 結束後一次解除；EOImode 1 在 handler 開始前先降優先權，結束後才解除 active。CPU 全程關著中斷',
  width: 390, height: 300,
  legend: '不按比例。優先權升高時，GIC 不送同級或更低的中斷；active 時，GIC 不送同一條。畫的是一般裝置的中斷（SPI），沒有開 pseudo-NMI。',
  items: {
    tiar: { shape: 'text', x: 50, y: 14, label: '讀 IAR', size: 14 },
    tst: { shape: 'text', x: 146, y: 14, label: 'handler 開始', size: 14 },
    tend: { shape: 'text', x: 290, y: 14, label: 'handler 結束', size: 14 },
    iar: { shape: 'vline', x: 50, y: 160, h: 268 },
    start: { shape: 'vline', x: 146, y: 160, h: 268 },
    end: { shape: 'vline', x: 290, y: 160, h: 268 },
    off: { shape: 'bar', x: 14, y: 46, w: 362, h: 28, label: 'CPU 自己關著中斷', tone: 'plain' },
    g0: { shape: 'text', x: 56, y: 84, label: 'EOImode 0', size: 14, anchor: 'start' },
    g0n: { shape: 'text', x: 152, y: 84, label: '一次寫完（沒有 EL2）', size: 13, anchor: 'start' },
    p0: { shape: 'bar', x: 50, y: 114, w: 240, h: 28, label: '優先權升高', tone: 'warn' },
    a0: { shape: 'bar', x: 50, y: 148, w: 240, h: 28, label: 'active', tone: 'accent' },
    w0: { shape: 'text', x: 298, y: 131, label: '寫 EOIR', size: 14, anchor: 'start' },
    g1: { shape: 'text', x: 56, y: 196, label: 'EOImode 1', size: 14, anchor: 'start' },
    g1n: { shape: 'text', x: 152, y: 196, label: '分兩次寫（有 EL2）', size: 13, anchor: 'start' },
    p1: { shape: 'bar', x: 50, y: 226, w: 96, h: 28, label: '優先權升高', tone: 'warn' },
    w1: { shape: 'text', x: 154, y: 226, label: '先寫 EOIR', size: 14, anchor: 'start' },
    a1: { shape: 'bar', x: 50, y: 260, w: 240, h: 28, label: 'active', tone: 'accent' },
    dir: { shape: 'text', x: 298, y: 260, label: '再寫 DIR', size: 14, anchor: 'start' } },
  edges: {}, hot: ['p1', 'a1'] })
.p(`${r('eoi-w1', '先寫 EOIR')}只降優先權：GIC 端不再擋別的中斷，但 CPU 仍關著中斷，所以在 host 上，一般中斷還是插不進 handler。同一條中斷仍是 active，要等 flow handler 結尾${r('eoi-dir', '寫 DIR')}（<code>gic_eoimode1_eoi_irq</code>）才解除。分成兩步的主要用處，是讓 hypervisor 能把「解除 active」交給 guest 做。`, { cite: [EC, 'write_sysreg(DAIF_PROCCTX_NOIRQ, daif);', 577] })
.aside('<p><code>gic_init_bases()</code> 用 <code>is_hyp_mode_available()</code> 決定：沒有 EL2 就 <code>static_branch_disable(&amp;supports_deactivate_key)</code>。QEMU <code>virt</code> 預設沒有 EL2，加 <code>virtualization=on</code> 才有。</p><p>QEMU <code>virt</code> 預設的中斷控制器還是 GICv2（driver 是 <code>irq-gic.c</code>），所以本章都加 <code>-M virt,gic-version=3</code>。原始碼裡另有 <code>irq-gic-v5.c</code>，新一代架構，這台虛擬機用不到。</p>', { kind: 'deep' })
.conclude('讀 IAR 拿號碼並讓它變 active；寫 EOIR（或 EOIR 加 DIR）讓它回到 inactive，這之前同一條不會再送進來。',
  { proof: '量到兩種模式：預設開機 <code>deactivate key: 0</code>、eoi 是 <code>gic_eoi_irq</code>；加 <code>virtualization=on</code> 得到 <code>1</code>、<code>gic_eoimode1_eoi_irq</code>（<code>ch08-eoimode-b1</code>）。', cite: [GIC, 'static_branch_disable(&supports_deactivate_key);'] })

.section('離開前處理欠下的事', {
  goal: '返回被打斷的程式之前，先做完 softirq，需要的話換另一個 task 上來。',
  problem: 'handler 在中斷關閉下執行，只能做最急的事。剩下的工作它只是「登記」起來。另外它可能叫醒了一個優先權更高的 task。這兩件事都要在返回路徑上兌現。' })
.code({ file: SOFT, fn: 'static inline void __irq_exit_rcu(void)', focus: {
    c: { has: 'if (irq_count() == HARDIRQ_OFFSET && local_softirq_pending()) {', refs: ['x-soft'] }, i: 'invoke_softirq();', sub: 'preempt_count_sub(HARDIRQ_OFFSET);' },
  skip: [['if (IS_ENABLED(CONFIG_IRQ_FORCED_THREADING) && force_irqthreads() &&', 'wake_timersd();']] })
.p('條件 <code>irq_count() == HARDIRQ_OFFSET</code> 讀作「我是最外層的中斷，而且打斷的地方不在 softirq 裡、也沒有關掉 BH」。只有這時才處理 softirq（Ch8 第 3 回）。')
.p('接著是搶佔判斷：')
.code({ file: 'include/linux/irq-entry-common.h', fn: 'static inline void irqentry_exit_to_kernel_mode_preempt(struct pt_regs *regs,', focus: { off: { has: 'if (regs_irqs_disabled(regs) || state.exit_rcu)', refs: ['x-pre'] }, resched: { has: 'irqentry_exit_cond_resched();', refs: ['x-pre'] } } })
.p('被打斷的程式原本就關著中斷、或 RCU 原本沒在看這顆 CPU，就不換人。否則在 <code>CONFIG_PREEMPTION</code> 下檢查 <code>need_resched</code> 和 <code>preempt_count</code>，可以就直接排程。回到使用者空間的路徑（<code>el0_interrupt()</code>）則走 Ch5 看過的 <code>exit_to_user_mode</code> 迴圈。')
.fig({ type: 'flow', id: 'x', title: '返回前的兩個關卡', nodes: [
    { id: 'x-h', label: 'handler 返回', kind: 'note', col: 1, row: 1 },
    { id: 'x-soft', label: '有 pending 的 softirq？', sub: '而且是最外層', kind: 'note', col: 1, row: 2 },
    { id: 'x-pre', label: '需要換人？', sub: '而且可以搶佔', kind: 'note', col: 1, row: 3 },
    { id: 'x-ret', label: 'eret 回原處', kind: 'ok', col: 1, row: 4 } ],
  edges: [ { from: 'x-h', to: 'x-soft', kind: 'pass' }, { from: 'x-soft', to: 'x-pre', kind: 'pass' }, { from: 'x-pre', to: 'x-ret', kind: 'pass' } ] })
.p('這裡也回答了「中斷裡能不能睡」。睡眠就是呼叫 <code>schedule()</code> 換別人跑。但中斷借用的是被打斷 task 的身分：如果在 handler 裡換走，那個無辜的 task 就帶著一半的中斷處理一起睡了，GIC 上的中斷也沒收尾。<code>CONFIG_DEBUG_ATOMIC_SLEEP</code> 會抓這種錯：')
.code({ file: 'kernel/sched/core.c', fn: 'void __might_resched(const char *file, int line, unsigned int offsets)', from: 'pr_err("BUG: sleeping function called from invalid context', to: 'offsets & MIGHT_RESCHED_PREEMPT_MASK);', title: '__might_resched() 印訊息的部分' })
.p('<code>B2</code> 上讓 handler 呼叫 <code>might_sleep()</code>，得到（重做：照本章實驗的指令，把兩處 <code>b1</code> 換成 <code>b2</code>，參數用 <code>ch08=atomic</code>）：')
.p('<code>BUG: sleeping function called from invalid context at lab.c:…</code><br><code>in_atomic(): 1, irqs_disabled(): 1, non_block: 0, pid: 78, name: insmod</code><br><code>preempt_count: 1000001, expected: 0</code>')
.p('<code>name: insmod</code> 是被打斷的 task，不是兇手。<code>preempt_count: 1000001</code> 的最高欄才是線索：這是 hardirq。<b>讀這種訊息時先看 preempt_count，再看 call trace，最後才看 task 名稱。</b>')
.fig({ type: 'table', id: 'ctx', title: '脈絡規則（本章的總表）', cols: ['脈絡', '能睡嗎', '拿什麼鎖', '配置記憶體', '誰排它'], rows: [
    { cells: ['hardirq', '不能', '<code>raw_spinlock_t</code>、<code>spinlock_t</code>（非 RT）', '<code>GFP_ATOMIC</code>', '硬體'] },
    { cells: ['softirq / BH work', '不能', 'spinlock；跟 hardirq 共用要 <code>_irqsave</code>', '<code>GFP_ATOMIC</code>', '中斷返回或 ksoftirqd'] },
    { cells: ['irq thread', '能（例外見表下）', 'mutex 也可以', '<code>GFP_KERNEL</code>', '排程器（SCHED_FIFO）'] },
    { cells: ['workqueue worker', '能', 'mutex 也可以', '<code>GFP_KERNEL</code>（回收路徑另有限制）', '排程器（一般優先權）'] } ],
  caption: '「能睡」等於可以呼叫任何可能呼叫 schedule() 的函式。例外：非 RT 開 <code>threadirqs</code> 時，被強制搬進 thread 的 handler 仍關著中斷和 BH，不能睡。PREEMPT_RT 會改寫前兩列，但帶 <code>IRQF_ONESHOT</code>、<code>IRQF_NO_THREAD</code>、<code>IRQF_PERCPU</code> 的 primary 仍是 hardirq，只能拿 <code>raw_spinlock_t</code>。見第 4 回。' })
.conclude('返回路徑依序兌現 softirq 和搶佔；handler 本身不能睡，因為它沒有自己可以換出去的身分。',
  { proof: '<code>B2</code> 上的 splat 報 <code>preempt_count: 1000001</code>（hardirq 欄為 1）。', cite: [SOFT, 'Only the outermost interrupt handles'] })

.verify('<p>跑 <code>verify/run.sh ch08-timer-b1</code>：GDB 停在第一次 timer 中斷（GIC INTID 27）的 flow handler。</p><pre>ch08 desc: hwirq=27 virq=11 chip=GICv3\nch08 action: name=arch_timer\nch08 root handler:0xffff800080010268 &lt;gic_handle_irq&gt;\nch08 EL2 deactivate key (EOImode 1): 0\nch08 sp on irq stack: 1\nch08 preempt_count hardirq nesting=1</pre><p>同一個停點的 <code>bt</code> 依序是 <code>handle_percpu_devid_irq ← handle_irq_desc ← generic_handle_domain_irq(hwirq=27) ← __gic_handle_irq ← gic_handle_irq ← call_on_irq_stack</code>。對照本回目標：路徑、stack、脈絡計數三件事都看到了。</p>')
.next('GIC 給了號碼 27 或 232。下一回看 <code>generic_handle_domain_irq()</code> 之後：kernel 怎麼從這個號碼走到 driver 註冊的函式。')
.emit();
