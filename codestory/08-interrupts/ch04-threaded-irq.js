'use strict';
const { P, series, r } = require('./common.js');
const MAN = 'kernel/irq/manage.c';
const HAN = 'kernel/irq/handle.c';
const CHIP = 'kernel/irq/chip.c';
const INT = 'include/linux/interrupt.h';

P.chapter({ series, n: 4 })
.recall('softirq 解決了「開著中斷做事」，但它仍是中斷脈絡：不能睡、優先權高過所有 task。上一回的問題留給 driver：要拿 mutex、要等慢速匯流排，放哪裡？')

.section('用兩個函式註冊一條中斷', {
  goal: '快的部分留在硬中斷，慢的部分進一個排程器管得到的 thread。',
  problem: '自己建 thread 的話，每個 driver 都要寫一次睡眠與喚醒、喚醒遺失的處理、拆除順序，還要決定什麼時候重新打開裝置的中斷。很容易寫錯。' })
.p('<code>request_threaded_irq()</code> 一次收兩個函式。<code>handler</code> 在 hardirq 跑，通常只確認是自己的中斷，回 <code>IRQ_WAKE_THREAD</code>；<code>thread_fn</code> 在專屬的 kernel thread 跑。<code>handler</code> 給 <code>NULL</code> 就換上預設的一行函式：')
.code({ file: MAN, fn: 'static irqreturn_t irq_default_primary_handler(int irq, void *dev_id)', focus: { w: 'return IRQ_WAKE_THREAD;' } })
.p('thread 在註冊時建好，名字是 <code>irq/&lt;virq&gt;-&lt;name&gt;</code>。它一開始就把自己設成即時排程：')
.code({ file: MAN, fn: 'static int irq_thread(void *data)', from: 'if (action->handler == irq_forced_secondary_handler)', to: 'handler_fn = irq_thread_fn;', title: 'irq_thread() 開頭（節錄）', focus: { fifo: { has: 'sched_set_fifo(current);', refs: ['pr-irq'] }, pick: 'handler_fn = irq_forced_thread_fn;' } })
.code({ file: 'kernel/sched/syscalls.c', fn: 'void sched_set_fifo(struct task_struct *p)', focus: { p: 'struct sched_param sp = { .sched_priority = MAX_RT_PRIO / 2 };' } })
.fig({ type: 'table', id: 'pr', title: '誰先拿到 CPU', cols: ['執行者', '排程類別', '能被誰搶'], rows: [
    { cells: ['hardirq、softirq（中斷返回路徑上）', '不歸排程器管', '只有 hardirq'] },
    { id: 'pr-irq', cells: ['irq thread', '<code>SCHED_FIFO</code> 50', '優先權更高的 RT、deadline task'] },
    { cells: ['ksoftirqd、kworker', '一般（EEVDF）', '任何 RT task、其他一般 task'] } ] })
.p('<code>SCHED_FIFO</code> 表示只要它可跑，一般 task 幾乎輪不到，只剩 fair server 替它們保留的約 5%（Ch6 第 6 回）。優先權這麼高是刻意的：它取代的是中斷處理。好處是系統管理者可以用 <code>chrt</code> 調整它，讓某個重要的 task 排在某條中斷前面。softirq 做不到這點。')
.conclude('threaded IRQ 把中斷處理變成一個有優先權、可被排程、可以睡的 task。',
  { proof: 'module 的 thread_fn 印出 <code>comm=irq/22-ch08 preempt_count=0x0</code>、<code>policy=1 rt_priority=50</code>（policy 1 是 SCHED_FIFO）。', cite: [MAN, 'preemptible - many of them need to sleep and wait for slow busses to'] })

.section('叫醒 thread 而且不漏掉', {
  goal: '硬中斷和 thread 可以在兩顆 CPU 上同時跑，事件不遺失，也知道何時全部做完。',
  problem: 'thread 正在處理上一次時又來一次中斷。只用「叫醒」的話，對一個正在跑的 thread 叫醒沒有效果，它做完就睡了。需要一個記得住的旗標。' })
.code({ file: HAN, fn: 'void __irq_wake_thread(struct irq_desc *desc, struct irqaction *action)', focus: {
    run: { has: 'if (test_and_set_bit(IRQTF_RUNTHREAD, &action->thread_flags))', refs: ['wk-flag'] }, mask: { has: 'desc->threads_oneshot |= action->thread_mask;', refs: ['wk-one'] }, cnt: { has: 'atomic_inc(&desc->threads_active);', refs: ['wk-act'] }, wake: 'wake_up_state(action->thread, TASK_INTERRUPTIBLE);' },
  skip: [['* It\'s safe to OR the mask lockless here.', '* released before we reach this point. The thread also checks'], ['* We increment the threads_active counter', '* like the finalize_oneshot() code.'], ['* This might be a premature wakeup', '* the RUN flag before it goes to sleep in wait_for_interrupt().']] })
.p('thread 那邊是標準的「先設狀態、再檢查條件、才睡」。順序反過來就會有喚醒遺失：檢查完旗標、睡下去之前中斷來了，叫醒落空。')
.code({ file: MAN, fn: 'static int irq_wait_for_interrupt(struct irq_desc *desc,', from: 'for (;;) {', to: 'schedule();', title: 'irq_wait_for_interrupt() 的迴圈（節錄）', focus: {
    st: 'set_current_state(TASK_INTERRUPTIBLE);', stop: 'if (kthread_should_stop()) {', chk: { has: 'if (test_and_clear_bit(IRQTF_RUNTHREAD,', near: 1074, refs: ['wk-flag'] }, sl: 'schedule();' } })
.fig({ type: 'struct', id: 'wk', name: '喚醒用的三個狀態', fields: [
    { id: 'wk-flag', name: 'IRQTF_RUNTHREAD', type: 'action 的 bit', note: '「還有一次要做」。重複設定只算一次' },
    { id: 'wk-one', name: 'threads_oneshot', type: 'desc 的 bitmask', note: '共用線上哪些 thread 還沒做完；歸零才能 unmask' },
    { id: 'wk-act', name: 'threads_active', type: 'atomic_t', note: 'synchronize_irq() 等它歸零' } ] })
.p('注意 <code>IRQTF_RUNTHREAD</code> 是一個 bit 不是計數器。thread 忙的時候來 3 次中斷，之後只多跑<b>一次</b>。所以 thread_fn 要把裝置裡積著的事件<b>全部</b>處理完，不能假設一次呼叫對一個事件。')
.p('下圖看第 2、3、4 次中斷來的時候，中間那格旗標怎麼變。')
.fig({ type: 'timeline', id: 'merge',
  title: '忙的時候來三次，之後只多跑一次',
  alt: '時間軸：第 1 次中斷把旗標設成 1，thread 取走旗標開始跑。thread 還在跑時來了第 2、3、4 次中斷，旗標從第 2 次起就是 1，第 3、4 次沒有改變它。thread 跑完取走旗標，只再跑一次，然後睡',
  width: 390, height: 206,
  legend: '不按比例。情境是舉例：edge 中斷、沒有 ONESHOT，省略中斷打斷 thread 的時間。加了 ONESHOT 時，2、3、4 會停在 GIC，也是合併成一次。',
  items: {
    l1: { shape: 'text', x: 12, y: 16, label: '中斷（第幾次）', anchor: 'start', size: 14 },
    n1: { shape: 'bar', x: 12, y: 42, w: 24, h: 26, label: '1', tone: 'warn' },
    n2: { shape: 'bar', x: 84, y: 42, w: 24, h: 26, label: '2', tone: 'warn' },
    n3: { shape: 'bar', x: 122, y: 42, w: 24, h: 26, label: '3', tone: 'warn' },
    n4: { shape: 'bar', x: 160, y: 42, w: 24, h: 26, label: '4', tone: 'warn' },
    l2: { shape: 'text', x: 12, y: 80, label: '旗標 RUNTHREAD（只有一格）', anchor: 'start', size: 14 },
    f1: { shape: 'bar', x: 24, y: 106, w: 20, h: 26, label: '1', tone: 'accent' },
    f2: { shape: 'bar', x: 96, y: 106, w: 114, h: 26, label: '1，不會變 3', tone: 'accent' },
    l3: { shape: 'text', x: 12, y: 144, label: 'thread', anchor: 'start', size: 14 },
    t1: { shape: 'bar', x: 44, y: 170, w: 166, h: 26, label: '第一次 thread_fn', tone: 'ok' },
    t2: { shape: 'bar', x: 210, y: 170, w: 126, h: 26, label: '第二次 thread_fn', tone: 'ok' },
    z: { shape: 'bar', x: 336, y: 170, w: 42, h: 26, label: '睡', tone: 'mute' } },
  edges: {}, hot: ['f2'] })
.p('第 2 次中斷把旗標設成 1，第 3、4 次看到已經是 1 就直接返回。第二次 thread_fn 要一次收完這三次的事件。')
.conclude('<b>手法：喚醒用「旗標加睡前檢查」，事件可以合併但不會遺失。</b>',
  { proof: 'module 在 thread 睡著時再觸發一次（<code>oneshot=0</code>）：<code>+36 ms primary #2</code> 立刻執行，<code>thread #2</code> 在 <code>+104 ms</code>、#1 結束後才開始。', cite: [HAN, 'lost in that case because the thread is guaranteed to observe'] })

.section('做完之前遮住這條線', {
  goal: 'level 中斷的來源要到 thread 裡才清得掉時，不會在返回後立刻再中斷。',
  problem: '硬中斷 eoi 之後，裝置的線還是拉著的，GIC 立刻再送一次。CPU 一直在中斷裡，thread 永遠排不上。硬中斷裡又清不掉來源。' })
.p('加 <code>IRQF_ONESHOT</code>。第 2 回看過 <code>handle_fasteoi_irq()</code> 在呼叫 handler 前先 <code>mask_irq()</code>。結尾有條件地解開：')
.code({ file: CHIP, fn: 'static void cond_unmask_eoi_irq(struct irq_desc *desc, struct irq_chip *chip)', focus: {
    plain: 'if (!(desc->istate & IRQS_ONESHOT)) {', cond: { has: 'irqd_irq_masked(&desc->irq_data) && !desc->threads_oneshot) {', refs: ['storm-hard'] }, eoi: { has: '} else if (!(chip->flags & IRQCHIP_EOI_THREADED)) {', refs: ['storm-hard'] } } })
.p('<code>threads_oneshot</code> 非 0（有 thread 要跑）就<b>保持 mask</b>，只做 eoi。解開的責任交給 thread，它做完後呼叫：')
.code({ file: MAN, fn: 'static void irq_finalize_oneshot(struct irq_desc *desc,', from: 'raw_spin_lock_irq(&desc->lock);', to: 'unmask_threaded_irq(desc);', focus: {
    ip: { has: 'if (unlikely(irqd_irq_inprogress(&desc->irq_data))) {', refs: ['storm-th'] }, again: 'if (test_bit(IRQTF_RUNTHREAD, &action->thread_flags))', clr: { has: 'desc->threads_oneshot &= ~action->thread_mask;', refs: ['storm-v'] }, um: { has: 'unmask_threaded_irq(desc);', refs: ['storm-v'] } } })
.p('兩個競爭都有防：硬中斷在另一顆 CPU 還沒收尾（<code>INPROGRESS</code>），先等；thread 剛做完又被叫醒（<code>RUNTHREAD</code>），就不解開。')
.p('下圖上下兩組是同一個 level 裝置。比較 thread 什麼時候輪得到。')
.fig({ type: 'timeline', id: 'storm',
  title: '線要一路遮到 thread 清掉來源',
  alt: '兩組時間軸。沒有 ONESHOT：裝置的線一直拉著，CPU 一次接一次進中斷，thread 輪不到。有 ONESHOT：硬中斷先在 GIC 遮住這條線，thread 才有機會跑並清掉來源，裝置放開線之後才解開遮罩，不再中斷',
  width: 390, height: 292,
  legend: '不按比例。假設 thread 和中斷在同一顆 CPU，來源只能在 thread 裡清掉。上組是照原始碼推論，本章沒有實際製造。',
  items: {
    a: { shape: 'text', x: 12, y: 20, label: '沒有 ONESHOT', anchor: 'start', size: 15 },
    al: { shape: 'text', x: 12, y: 48, label: '裝置的線', anchor: 'start', size: 14 },
    aline: { shape: 'bar', x: 84, y: 48, w: 294, h: 26, label: '拉著，沒人去清', tone: 'warn' },
    ac: { shape: 'text', x: 12, y: 80, label: 'CPU', anchor: 'start', size: 14 },
    ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(i => ['i' + (i + 1), { shape: 'bar', x: 90 + i * 41, y: 80, w: 38, h: 26, label: '中斷', tone: 'red' }])),
    at: { shape: 'text', x: 12, y: 112, label: 'thread', anchor: 'start', size: 14 },
    ath: { shape: 'bar', x: 131, y: 112, w: 247, h: 26, label: '被叫醒了，卻輪不到', tone: 'mute' },
    v: { shape: 'vline', x: 316, y: 222, h: 116 },
    b: { shape: 'text', x: 12, y: 152, label: '有 ONESHOT', anchor: 'start', size: 15 },
    vt: { shape: 'text', x: 316, y: 152, label: '解開', size: 14 },
    bl: { shape: 'text', x: 12, y: 180, label: '裝置的線', anchor: 'start', size: 14 },
    bline: { shape: 'bar', x: 84, y: 180, w: 190, h: 26, label: '拉著', tone: 'warn' },
    bm: { shape: 'text', x: 12, y: 212, label: 'GIC 遮住', anchor: 'start', size: 14 },
    mask: { shape: 'bar', x: 98, y: 212, w: 218, h: 26, label: '遮著，不會再送', tone: 'accent' },
    bc: { shape: 'text', x: 12, y: 244, label: 'CPU', anchor: 'start', size: 14 },
    hard: { shape: 'bar', x: 90, y: 244, w: 38, h: 26, label: '中斷', tone: 'red' },
    bt: { shape: 'text', x: 12, y: 276, label: 'thread', anchor: 'start', size: 14 },
    th: { shape: 'bar', x: 131, y: 276, w: 185, h: 26, label: '輪到它，清掉來源', tone: 'ok' },
    end: { shape: 'text', x: 322, y: 244, label: '不再中斷', anchor: 'start', size: 14 } },
  edges: {}, hot: ['mask'] })
.p('不遮，唯一能清來源的 thread 就輪不到，中斷一直重複，直到第 2 回的卡死偵測把這條線關掉。遮住這條線，才打破這個循環。', { walk: { href: '../../codeviz/08-interrupts/oneshot.html', label: '逐步看：ONESHOT 每一步的 pending、active、mask（edge 觸發）' } })
.p('實測同一個實驗的兩種設定。thread 故意睡 100 ms，30 ms 時再觸發一次：')
.fig({ type: 'table', id: 'ex', title: 'IRQF_ONESHOT 開與關（B1 實測）', cols: ['', 'oneshot=1', 'oneshot=0'], rows: [
    { cells: ['thread 跑的時候 GIC 上', '<code>masked=1</code>', '<code>masked=0</code>'] },
    { cells: ['第二次觸發', '停在 GIC：<code>pending=1</code>', 'primary 立刻執行'] },
    { cells: ['primary #2', '<code>+103 ms</code>（unmask 之後）', '<code>+36 ms</code>'] },
    { cells: ['thread #2 開始', '<code>+103 ms</code>', '<code>+104 ms</code>'] } ] })
.p('這次用的是 edge 觸發，所以關掉 ONESHOT 也不會爆。換成 level 觸發的真實裝置，<code>oneshot=0</code> 就會像前面時間軸的上組：handler 一返回就立刻再中斷，一直重複到被卡死偵測關掉。kernel 為此在註冊時擋住最危險的組合：只有 thread_fn、又沒給 <code>IRQF_ONESHOT</code>，直接回 <code>-EINVAL</code>。')
.p('<code>genirq: Threaded irq requested with handler=NULL and !ONESHOT for ch08 (irq 22)</code>')
.aside('<p>例外：chip 標了 <code>IRQCHIP_ONESHOT_SAFE</code>（例如 MSI 這類沒有一直拉著的線、返回後不會馬上再送的），<code>__setup_irq()</code> 會自己把 <code>IRQF_ONESHOT</code> 拿掉，省掉 mask/unmask 的 MMIO。</p>', { kind: 'deep' })
.conclude('<code>IRQF_ONESHOT</code> 讓線從硬中斷一路遮到 thread 做完；<code>handler=NULL</code> 時必須給。',
  { proof: '<code>request(primary=NULL, flags=0) = -22</code>；oneshot=1 時第二次中斷停在 GIC（<code>pending=1 masked=1</code>）。', cite: [MAN, 'IRQF_ONESHOT means the interrupt source in the IRQ chip will be'] })

.section('不改 driver 就把所有 handler 搬進 thread', {
  goal: '需要可預期延遲的系統，能讓幾乎所有中斷處理都受排程器控制。',
  problem: '大多數 driver 只註冊 hard handler。要即時性的系統不能接受某個裝置的 handler 佔住 CPU 幾毫秒，但也不可能改每一個 driver。' })
.p('開機參數 <code>threadirqs</code>（或 <code>PREEMPT_RT</code> 的 kernel，一律成立）讓 <code>__setup_irq()</code> 改寫註冊內容：原本的 handler 搬到 <code>thread_fn</code>。')
.code({ file: MAN, fn: 'static int irq_setup_forced_threading(struct irqaction *new)', from: 'if (!force_irqthreads())', to: 'new->flags |= IRQF_ONESHOT;', focus: {
    off: 'if (!force_irqthreads())', no: { has: 'if (new->flags & (IRQF_NO_THREAD | IRQF_PERCPU | IRQF_ONESHOT))', refs: ['fc-no'] }, one: 'new->flags |= IRQF_ONESHOT;' } })
.p('不搬的三種：明說 <code>IRQF_NO_THREAD</code>（timer、中斷控制器本身的串接）、per-CPU 中斷、已經是 <code>IRQF_ONESHOT</code> 的。原本的 handler 是在「中斷關閉、不會被 softirq 打斷」的假設下寫的，thread 版要幫它重建這個環境：')
.code({ file: MAN, fn: 'static irqreturn_t irq_forced_thread_fn(struct irq_desc *desc, struct irqaction *action)', focus: {
    bh: 'local_bh_disable();', irq: { has: 'local_irq_disable();', near: 1166 }, run: 'ret = irq_thread_fn(desc, action);' } })
.p('非 RT 時關 BH 和中斷，handler 裡照樣不能睡。<code>PREEMPT_RT</code> 不關中斷，而且 <code>spinlock_t</code> 在 RT 下本身可睡（Ch9），handler 就真的可以被搶佔。')
.fig({ type: 'table', id: 'fc', title: '同一個 request_irq()，三種開機方式', cols: ['', '一般', '<code>threadirqs</code>', '<code>PREEMPT_RT</code>'], rows: [
    { cells: ['handler 在哪跑', 'hardirq', 'irq thread（中斷仍關）', 'irq thread（中斷開）'] },
    { id: 'fc-no', cells: ['<code>IRQF_NO_THREAD</code>', 'hardirq', 'hardirq', 'hardirq'] },
    { cells: ['softirq 在哪跑', '中斷返回，不夠再 ksoftirqd', 'irq thread 的 <code>local_bh_enable()</code> 或 ksoftirqd；中斷裡登記的 timer 類在 <code>ktimers/N</code>', '觸發它的 thread 或 ksoftirqd；中斷裡登記的 timer 類在 <code>ktimers/N</code>'] } ],
  caption: 'threadirqs 下中斷返回路徑的 invoke_softirq() 只叫醒 ksoftirqd。ktimers/N 依原始碼，沒有實測。PREEMPT_RT 欄來自原始碼，本章沒有 RT build。' })
.p('實測加上 <code>threadirqs</code> 開機，同一個 hard handler：')
.p('<code>ch08 handler: comm=irq/22-ch08 preempt_count=0x200 hardirq=0 softirq=0 irqs_off=1 on_task_stack=1</code><br><code>ch08 handler: in GIC: active=0 pending=0</code>')
.p('<code>hardirq=0</code>，名字是 irq thread，<code>0x200</code> 是 <code>local_bh_disable()</code>，<code>irqs_off=1</code> 是上面補的 <code>local_irq_disable()</code>。GIC 上已經不是 active：eoi 在硬中斷裡就做完了。')
.p('<b>帶 <code>IRQF_ONESHOT</code> 的 primary 是例外</b>。上面的 <code>irq_setup_forced_threading()</code> 看到這個旗標就直接返回，<code>threadirqs</code> 和 <code>PREEMPT_RT</code> 都不搬它，它仍在 hardirq。RT 上 <code>spinlock_t</code> 會睡，所以這種 primary 只能拿 <code>raw_spinlock_t</code>，而且只做最少的事：不忙等硬體暫存器。', { cite: ['Documentation/core-api/real-time/differences.rst', 'handler does not acquire any sleeping locks, as it will not be threaded.'] })
.p('上一張表是看執行環境怎麼變。寫 driver 時只需要查下面這一張：先找到自己的註冊方式，再看最後一欄該用哪種鎖。')
.fig({ type: 'table', id: 'rg', title: 'primary handler：註冊方式 × 開機模式', cols: ['註冊方式', '一般', '<code>threadirqs</code>', '<code>PREEMPT_RT</code>', '跟別人共用資料用的鎖'], rows: [
    { cells: ['<code>request_irq()</code>，或有 primary 但沒給 <code>IRQF_ONESHOT</code>', 'hardirq，不能睡', 'irq thread，關中斷、關 BH，不能睡', 'irq thread，可被搶佔，<code>spinlock_t</code> 會睡', '<code>spinlock_t</code>；另一端 <code>spin_lock_irqsave()</code>'] },
    { cells: ['primary 加 <code>thread_fn</code>，帶 <code>IRQF_ONESHOT</code>', 'hardirq，不能睡', 'hardirq，不能睡', '<b>hardirq，不能睡</b>', '<code>raw_spinlock_t</code>；另一端 <code>raw_spin_lock_irqsave()</code>'] },
    { cells: ['<code>IRQF_NO_THREAD</code> 或 per-CPU 中斷', 'hardirq，不能睡', 'hardirq，不能睡', 'hardirq，不能睡', '<code>raw_spinlock_t</code>；另一端 <code>raw_spin_lock_irqsave()</code>'] },
    { cells: ['只有 <code>thread_fn</code>（<code>handler=NULL</code>）', '—', '—', '—', '沒有自己的 primary；<code>thread_fn</code> 三種模式都在 irq thread、能睡，用 mutex 或 <code>spinlock_t</code>'] } ],
  caption: 'PREEMPT_RT 欄來自原始碼和 Documentation/core-api/real-time/differences.rst，本章沒有 RT build。' })
.p('寫 driver 的結論：<b>先看自己的註冊方式，再決定鎖</b>。第一列的 handler 不要假設自己在 hardirq，另一端用 <code>spin_lock_irqsave()</code> 三種模式都對。第二、三列永遠在 hardirq，共用的鎖必須是 <code>raw_spinlock_t</code>。')
.conclude('forced threading 在註冊時調換函式，driver 不用改；執行環境盡量模擬原本的 hardirq。',
  { proof: '<code>threadirqs</code> 開機後 <code>comm=irq/22-ch08 hardirq=0 preempt_count=0x200</code>。', cite: ['Documentation/admin-guide/kernel-parameters.txt', 'Force threading of all interrupt handlers except those'] })

.verify('<p>參數 <code>ch08=thread</code>（節錄）：</p><pre>genirq: Threaded irq requested with handler=NULL and !ONESHOT for ch08 (irq 22)\nch08 request(primary=NULL, flags=0) = -22\nch08 oneshot=1\nch08 +  0 ms primary #1\nch08 thread_fn: comm=irq/22-ch08 preempt_count=0x0 hardirq=0 softirq=0 irqs_off=0 on_task_stack=1\nch08 +  0 ms thread #1 begin, masked=1\nch08 + 34 ms trigger again\nch08 + 45 ms in GIC: pending=1 masked=1\nch08 +102 ms thread #1 end\nch08 +103 ms primary #2\nch08 +103 ms thread #2 begin, masked=1</pre><p>對照本回目標：thread 在一般 process context（<code>preempt_count=0x0</code>，中斷開著），能睡 100 ms；這段時間裝置的第二次中斷被擋在 GIC，做完才進來。毫秒數每次會差幾毫秒。</p>')
.next('irq thread 一條中斷一個。一般子系統只是偶爾需要「晚點在 process context 做一下」，每處都建 thread 太浪費。下一回看大家共用的 workqueue。')
.emit();
