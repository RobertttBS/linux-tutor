'use strict';
const { P, series, r } = require('./common.js');
const SOFT = 'kernel/softirq.c';
const INT = 'include/linux/interrupt.h';
const LOCK = 'Documentation/kernel-hacking/locking.rst';

P.chapter({ series, n: 3 })
.recall('上兩回讓 handler 跑起來了：在 IRQ stack 上、中斷關著、不能睡。關著中斷的時間越長，這顆 CPU 對下一個事件的反應越慢。所以 handler 只做最急的事，剩下的要找地方放。')

.section('準備一張固定的待辦表', {
  goal: '延後的工作能用幾個指令登記，而且不配置記憶體、不拿鎖。',
  problem: '課本的 bottom half 是「ISR 把工作丟進 queue」。queue 要配置節點、要鎖。網路和區塊層一秒進來幾十萬次，這個成本太高。需要的是預先定好的幾個格子，登記只是設一個 bit。' })
.p('softirq 的種類在編譯時就定死，一共 10 個：')
.code({ file: INT, fn: 'HI_SOFTIRQ=0,', from: 'HI_SOFTIRQ=0,', to: 'NR_SOFTIRQS', title: 'softirq 向量編號', focus: { hi: { has: 'HI_SOFTIRQ=0,', refs: ['v-0'] }, rx: { has: 'NET_RX_SOFTIRQ,', refs: ['v-3'] }, tl: { has: 'TASKLET_SOFTIRQ,', refs: ['v-6'] } } })
.p('每個編號對應一個函式，開機時用 <code>open_softirq()</code> 填進陣列。下面是在開機完成時把陣列印出來：')
.fig({ type: 'table', id: 'v', title: '10 個向量和登記的函式（B1 實測）', cols: ['編號', '名稱', '函式'], rows: [
    { id: 'v-0', cells: ['0', 'HI', '<code>tasklet_hi_action</code>'] },
    { cells: ['1', 'TIMER', '<code>run_timer_softirq</code>'] },
    { cells: ['2', 'NET_TX', '<code>net_tx_action</code>'] },
    { id: 'v-3', cells: ['3', 'NET_RX', '<code>net_rx_action</code>'] },
    { cells: ['4', 'BLOCK', '<code>blk_done_softirq</code>'] },
    { cells: ['5', 'IRQ_POLL', '<code>irq_poll_softirq</code>'] },
    { id: 'v-6', cells: ['6', 'TASKLET', '<code>tasklet_action</code>'] },
    { cells: ['7', 'SCHED', '<code>sched_balance_softirq</code>（Ch7 的 load balance）'] },
    { cells: ['8', 'HRTIMER', '<code>hrtimer_run_softirq</code>'] },
    { cells: ['9', 'RCU', '<code>rcu_core_si</code>'] } ],
  caption: '數字小的先執行。' })
.p('登記（raise）就是在本 CPU 的一個 bitmask 上 OR 一個 bit：')
.code({ file: SOFT, fn: 'inline void raise_softirq_irqoff(unsigned int nr)', focus: { set: '__raise_softirq_irqoff(nr);', chk: 'if (!in_interrupt() && should_wake_ksoftirqd())', wake: 'wakeup_softirqd();' } })
.code({ file: SOFT, fn: 'void __raise_softirq_irqoff(unsigned int nr)', focus: { or: 'or_softirq_pending(1UL << nr);' } })
.p('在中斷裡 raise 不用做別的事：返回路徑一定會看到。在一般 process context 裡 raise，沒有「返回路徑」可以靠，所以叫醒 <code>ksoftirqd</code>。')
.p('pending bitmask 是 per-CPU 的，而且<b>在哪顆 CPU raise，就在哪顆 CPU 執行</b>。這讓資料留在同一顆 CPU 的 cache 裡。代價是同一個 softirq 可以同時在不同 CPU 上跑，裡面的共用資料要自己保護。')
.aside('<p>原始碼在向量 enum 上方寫著：除非真的需要高頻的排程，不要新增 softirq，多數用途 tasklet 就夠。這段註解比「tasklet deprecated」舊。今天的順序是：先用 irq thread 或 workqueue；真的要 BH 脈絡用 <code>WQ_BH</code>（第 5 回）；新增向量要有量測數字說服維護者。</p>', { kind: 'note' })
.conclude('<b>手法：用固定的向量加 per-CPU bitmask</b>，登記只要一次 OR，不可能失敗。',
  { proof: '<code>verify/run.sh ch08-softirq-b1</code> 印出 10 格，例如 <code>ch08 vec 3 NET_RX: … &lt;net_rx_action&gt;</code>。', cite: [INT, "PLEASE, avoid to allocate new softirqs, if you need not _really_ high"] })

.section('開著中斷把待辦做完', {
  goal: '登記的工作在返回被打斷的程式之前執行，而且執行時新的中斷可以進來。',
  problem: '如果仍關著中斷做，延後就沒有意義。開了中斷，做到一半可能又 raise 同一個 bit，不能漏掉，也不能在巢狀中斷裡又開一層 softirq 處理。' })
.code({ file: SOFT, fn: 'static void handle_softirqs(bool ksirqd)', from: 'restart:', to: 'local_irq_disable();', title: 'handle_softirqs() 的主迴圈', focus: {
    zero: { has: 'set_softirq_pending(0);', refs: ['take-p6'] }, en: { has: 'local_irq_enable();', refs: ['take-irq'] }, call: { has: 'h->action();', refs: ['take-run'] }, chk: 'if (unlikely(prev_count != preempt_count())) {' } })
.p('順序是關鍵：<b>先把整份 bitmask 拿走並清零，才開中斷</b>。之後新 raise 的 bit 落在乾淨的 mask 上，這一輪做完再看一次。迴圈用 <code>ffs()</code> 從低位一個個挑。每個函式返回時 <code>preempt_count</code> 必須跟進去時一樣，否則代表它漏了 unlock。')
.p('巢狀怎麼擋？非 RT kernel 在開中斷前，先讓 <code>preempt_count</code> 的 softirq 欄帶上 <code>SOFTIRQ_OFFSET</code>。從中斷返回進來時，<code>handle_softirqs()</code> 一開頭把 <code>HARDIRQ_OFFSET</code> 換成 <code>SOFTIRQ_OFFSET</code>，返回前換回來；從 <code>ksoftirqd</code> 進來時直接加上。這時又來一個中斷，<code>__irq_exit_rcu()</code> 的條件 <code>irq_count() == HARDIRQ_OFFSET</code> 不成立（多了 0x100），它只設 bit 就走。', { cite: ['kernel/softirq.c', '__preempt_count_sub(HARDIRQ_OFFSET - SOFTIRQ_OFFSET);'] })
.p('下圖用 TASKLET 這個向量走一遍。tasklet 是排進佇列、等 <code>tasklet_action()</code> 來跑的小函式。看左邊的待辦什麼時候清成 0，什麼時候又變回 1：')
.fig({ type: 'anim', id: 'take',
  title: '先清空待辦再開中斷，新登記的才不會被自己清掉',
  alt: '動畫：把待辦抄到這一輪、清成 0、開中斷、執行；執行中又有中斷登記 TASKLET，做完再看一次待辦就補得到',
  width: 390, height: 278,
  legend: '只畫 10 個向量中的兩個，1 是有登記。省略預算檢查，見下一節。情境是舉例：兩次中斷排的是不同的 tasklet。',
  code: { cite: 'kernel/softirq.c', lines: [
    'pending = local_softirq_pending();', 'restart:', 'set_softirq_pending(0);', 'local_irq_enable();',
    'h->action();', 'local_irq_disable();', 'pending = local_softirq_pending();', 'goto restart;' ] },
  items: {
    fp: { shape: 'box', x: 92, y: 104, w: 160, h: 148 },
    fr: { shape: 'box', x: 298, y: 104, w: 160, h: 148 },
    tp: { shape: 'text', x: 92, y: 16, label: '待辦 pending', size: 14 },
    tr: { shape: 'text', x: 298, y: 16, label: '這一輪要做的', size: 14 },
    p1: { shape: 'box', x: 92, y: 70, w: 120, h: 48, label: 'TIMER', sub: '0', tone: 'mute' },
    p6: { shape: 'box', x: 92, y: 138, w: 120, h: 48, label: 'TASKLET', sub: '1', tone: 'warn' },
    r1: { shape: 'box', x: 298, y: 70, w: 120, h: 48, label: 'TIMER', sub: '0', tone: 'mute' },
    r6: { shape: 'box', x: 298, y: 138, w: 120, h: 48, label: 'TASKLET', sub: '0', tone: 'mute' },
    irq: { shape: 'box', x: 92, y: 240, w: 160, h: 56, label: '硬中斷關著', tone: 'red' },
    run: { shape: 'box', x: 298, y: 240, w: 160, h: 56, label: '還沒開始', sub: 'softirq 函式', tone: 'mute' } },
  edges: { cp: { from: 'p6', to: 'r6', label: '抄' } },
  hidden: ['cp'],
  steps: [
    { say: 'handler 排了一個 tasklet，待辦的 TASKLET 變成 1。中斷快結束了，硬中斷還關著。', hot: ['p6'] },
    { say: '把整份待辦抄到「這一輪」。', line: 0, show: ['cp'], set: { r6: { sub: '1', tone: 'warn' } }, hot: ['r6'] },
    { say: '待辦馬上清成 0。要做的事已經抄走了，不會掉。', line: 2, hide: ['cp'], set: { p6: { sub: '0', tone: 'mute' } }, hot: ['p6'] },
    { say: '現在才開硬中斷。從這裡開始，新的中斷可以進來。', line: 3, set: { irq: { label: '硬中斷開著', tone: 'ok' } }, hot: ['irq'] },
    { say: '照「這一輪」跑對應的函式。它只看抄來的那份，不看待辦。', line: 4, set: { run: { label: 'tasklet_action', sub: '正在跑', tone: 'accent' } }, hot: ['run'] },
    { say: '跑到一半又來一個中斷，排了另一個 tasklet 就離開。待辦早就清過，這個 1 會留著。', set: { p6: { sub: '1', tone: 'warn' } }, hot: ['p6'] },
    { say: '這一輪做完，關掉硬中斷。', line: 5, set: { irq: { label: '硬中斷關著', tone: 'red' }, run: { label: '這一輪做完', sub: 'softirq 函式', tone: 'mute' }, r6: { sub: '0', tone: 'mute' } }, hot: ['irq'] },
    { say: '再看一次待辦：不是空的。抄過來，跳回 restart 再做一輪，剛才那次登記就補到了。', line: 6, show: ['cp'], set: { r6: { sub: '1', tone: 'warn' } }, hot: ['r6'] } ] })
.p('反過來，如果開了中斷、做完這一輪才把待辦清成 0，第 6 步登記的那一次會一起被清掉。第二個 tasklet 就停在佇列裡，直到下次有人再登記 TASKLET。')
.aside('<p>中斷返回時，arm64 此時仍在 task stack 上（<code>irq_exit_rcu()</code> 在 <code>call_on_irq_stack</code> 返回之後），所以 <code>invoke_softirq()</code> 再呼叫 <code>do_softirq_own_stack()</code>，換回 IRQ stack 執行。</p>', { kind: 'deep' })
.conclude('softirq 在中斷返回時、開著硬中斷、關著巢狀 softirq 的狀態下執行。',
  { proof: 'module 的 tasklet 第一次執行時：<code>preempt_count=0x101 softirq=1 on_task_stack=0</code>（idle 原有的 1，加上 0x100）。', cite: [SOFT, '* HARDIRQ_OFFSET is still set. Only the outermost interrupt handles'] })

.section('超過預算就交給普通的 thread', {
  goal: '工作源源不絕時，被打斷的程式仍然分得到 CPU。',
  problem: '網路流量大時，做完一輪又有新的 pending。一直 restart，被打斷的 task 永遠回不去，而且排程器看不到這些時間花在誰身上。一次只做一輪又會讓封包等到下一個中斷。' })
.code({ file: SOFT, fn: '#define MAX_SOFTIRQ_TIME', from: '#define MAX_SOFTIRQ_TIME', to: '#define MAX_SOFTIRQ_RESTART 10', title: '兩個預算', focus: { t: '#define MAX_SOFTIRQ_TIME  msecs_to_jiffies(2)', n: '#define MAX_SOFTIRQ_RESTART 10' } })
.code({ file: SOFT, fn: 'static void handle_softirqs(bool ksirqd)', from: 'local_irq_disable();', fromNear: 684, to: 'wakeup_softirqd();', title: '迴圈尾端（節錄）', focus: {
    time: { has: 'if (time_before(jiffies, end) && !need_resched() &&', refs: ['bg-tail'] }, n: '--max_restart)', again: { has: 'goto restart;', refs: ['bg-tail'] }, wake: { has: 'wakeup_softirqd();', refs: ['bg-k1'] } } })
.p('三個條件任一成立就停：時間到（原始碼寫 2 ms）、有人需要排程、已經做滿 10 輪。停下來不是丟掉工作，bit 還在，只是叫醒本 CPU 的 <code>ksoftirqd/N</code>。')
.p('這個 2 ms 不是精準的計時。它先換算成 <code>jiffies</code>（每個 tick 加 1 的計數器），不滿一格進位成一格。B1 的 <code>HZ=250</code>，一格是 4 ms，所以期限是下一個 tick，離開始 0 到 4 ms。而且每做完一輪才看一次時間，一輪本身很長就會超過。實測讓 tasklet 每輪忙算 1 ms 並一直重排自己，40 次裡有 39 次在 <code>jiffies</code> 加 1 之後的那個輪次邊界換到 <code>ksoftirqd</code>，離開始 2.1～5.2 ms；剩下一次在 1.3 ms 就換手，那時 <code>jiffies</code> 還沒變（<code>ch08=slow</code>）。', { cite: ['include/linux/jiffies.h', 'return (m + (MSEC_PER_SEC / HZ) - 1) / (MSEC_PER_SEC / HZ);'] })
.p('下圖是同一顆 CPU 的時間。看被打斷的 task A 什麼時候才能再跑：')
.fig({ type: 'timeline', id: 'bg',
  title: '預算內卡著 A，用完以後 A 和 ksoftirqd 輪流',
  alt: '時間軸：中斷打斷 task A，中斷尾端連做 10 輪 softirq，A 都不能跑；預算用完後，A 和 ksoftirqd 輪流使用 CPU',
  width: 390, height: 190,
  legend: '不按比例，同一時刻只有一列在跑。假設 softirq 每做一輪就又登記一次，而且省略後來的中斷。時間到或有人要排程時，不到 10 輪就會停。',
  items: {
    v1: { shape: 'vline', x: 122, y: 106, h: 144 }, v2: { shape: 'vline', x: 226, y: 106, h: 144 },
    t1: { shape: 'text', x: 122, y: 18, label: '中斷', size: 14 }, t2: { shape: 'text', x: 226, y: 18, label: '預算用完', size: 14 },
    la: { shape: 'text', x: 6, y: 56, label: 'task A', anchor: 'start', size: 14 },
    lt: { shape: 'text', x: 6, y: 106, label: '中斷尾端', anchor: 'start', size: 14 },
    lk: { shape: 'text', x: 6, y: 156, label: 'ksoftirqd', anchor: 'start', size: 14 },
    a1: { shape: 'bar', x: 78, y: 56, w: 44, h: 28, label: 'A', tone: 'ok' },
    tail: { shape: 'bar', x: 122, y: 106, w: 104, h: 28, label: '第 1–10 輪', tone: 'warn' },
    a2: { shape: 'bar', x: 226, y: 56, w: 26, h: 28, label: 'A', tone: 'ok' },
    k1: { shape: 'bar', x: 252, y: 156, w: 48, h: 28, label: '幾輪', tone: 'accent' },
    a3: { shape: 'bar', x: 300, y: 56, w: 26, h: 28, label: 'A', tone: 'ok' },
    k2: { shape: 'bar', x: 326, y: 156, w: 48, h: 28, label: '幾輪', tone: 'accent' } },
  edges: {}, hot: ['tail'] })
.p('預算用完之前，A 只能等。用完之後，剩下的工作歸 <code>ksoftirqd</code>，排程器就能讓 A 和它輪流。')
.p('<code>ksoftirqd</code> 是一般優先權的 per-CPU thread。它跑的是同一個 <code>handle_softirqs()</code>，脈絡一樣是 softirq（不能睡），差別是它的時間記在自己身上，別的 task 能跟它輪流。')
.code({ file: SOFT, fn: 'static void run_ksoftirqd(unsigned int cpu)', focus: { b: 'ksoftirqd_run_begin();', h: 'handle_softirqs(true);', c: 'cond_resched();' } })
.p('量一次最清楚。module 的 tasklet 每次執行完又排自己一次，總共 30 次，記下每次在誰身上跑：')
.p('<code>ch08 runs  1..10 in swapper/1</code><br><code>ch08 runs 11..30 in ksoftirqd/1</code>')
.p('這次量到前 10 次在中斷返回路徑上做，記在被打斷的 idle task 身上，第 11 次起換 <code>ksoftirqd/1</code>。通常是這個分法，因為上限是 <code>MAX_SOFTIRQ_RESTART</code>；時間到或有人需要排程時會更早換手。')
.aside('<p>第一版實驗在 tasklet 裡直接 <code>printk</code>，結果不是 10：<code>printk</code> 叫醒了印 console 的 kernel thread，<code>need_resched()</code> 成立，第一輪就提早停了。量測本身改變了被量的行為。觀察時序問題時，先記在變數裡，事後再印。</p>', { kind: 'note' })
.p('除錯時的推論：<code>top</code> 裡 <code>ksoftirqd</code> 吃很多 CPU，表示 softirq 的量超過中斷返回消化得了的量。用 <code>/proc/softirqs</code> 看是哪一個向量在增加，再往那個子系統查。')
.conclude('<b>手法：延遲工作要有預算</b>，超過就降級成可排程的 thread，延遲和公平各拿一半。',
  { proof: '30 次自我重排：<code>1..10 in swapper/1</code>，<code>11..30 in ksoftirqd/1</code>。', cite: [SOFT, 'we want to handle softirqs as soon as possible, but they'] })

.section('用關掉 BH 保護共用資料', {
  goal: 'process context 和 softirq 共用一份資料時不會死結。',
  problem: 'process 拿著 spinlock 時被中斷，返回路徑上跑 softirq，softirq 去拿同一把鎖。持鎖的人是被它打斷的程式，永遠等不到。' })
.p('下圖上下兩組只差 A 用哪一種鎖，softirq 端都用 <code>spin_lock()</code>。<code>spin_lock_bh()</code> 會在持鎖期間關掉 BH，也就是不准本 CPU 跑 softirq。看中斷之後，A 還有沒有機會放鎖：')
.fig({ type: 'timeline', id: 'dead',
  title: '等鎖的人打斷了拿鎖的人，就永遠等不到',
  alt: '兩組時間軸。用 spin_lock()：A 拿著鎖被中斷打斷，softirq 接著跑並等同一把鎖，A 沒有機會放鎖。用 spin_lock_bh()：softirq 先欠著，A 放鎖並打開 BH 之後才跑',
  width: 390, height: 300,
  legend: '不按比例，兩組都是同一顆 CPU，省略 handler 本身的時間。softirq 在別顆 CPU 上跑時只是等一下，不會死結。灰色是沒有在跑。',
  items: {
    v: { shape: 'vline', x: 146, y: 155, h: 250 },
    vu: { shape: 'vline', x: 230, y: 228, h: 84 },
    tv: { shape: 'text', x: 146, y: 16, label: '中斷，登記 softirq', size: 14 },
    h1: { shape: 'text', x: 156, y: 44, label: 'A 用 spin_lock()', anchor: 'start', size: 14 },
    la1: { shape: 'text', x: 6, y: 74, label: 'task A', anchor: 'start', size: 14 },
    ls1: { shape: 'text', x: 6, y: 112, label: 'softirq', anchor: 'start', size: 14 },
    a1: { shape: 'bar', x: 66, y: 74, w: 80, h: 28, label: '拿著鎖', tone: 'accent' },
    a2: { shape: 'bar', x: 146, y: 74, w: 236, h: 28, label: '被打斷，沒機會放鎖', tone: 'mute' },
    s1: { shape: 'bar', x: 146, y: 112, w: 236, h: 28, label: '等這把鎖，永遠等不到', tone: 'red' },
    h2: { shape: 'text', x: 156, y: 172, label: 'A 用 spin_lock_bh()', anchor: 'start', size: 14 },
    la2: { shape: 'text', x: 6, y: 202, label: 'task A', anchor: 'start', size: 14 },
    ls2: { shape: 'text', x: 6, y: 240, label: 'softirq', anchor: 'start', size: 14 },
    b1: { shape: 'bar', x: 66, y: 202, w: 80, h: 28, label: '拿著鎖', tone: 'accent' },
    b2: { shape: 'bar', x: 146, y: 202, w: 84, h: 28, label: '還拿著鎖', tone: 'accent' },
    w2: { shape: 'bar', x: 146, y: 240, w: 84, h: 28, label: '先欠著', tone: 'mute' },
    s2: { shape: 'bar', x: 230, y: 240, w: 90, h: 28, label: '拿到鎖', tone: 'ok' },
    b3: { shape: 'bar', x: 320, y: 202, w: 62, h: 28, label: '繼續' },
    u: { shape: 'text', x: 230, y: 282, label: '放鎖、打開 BH', size: 14 } },
  edges: {}, hot: ['s1'] })
.p('上面那組，A 要等 softirq 結束才能繼續，softirq 又在等 A 放鎖。下面那組，softirq 延到 A 放鎖之後才跑，等的就不會是被它自己打斷的人。')
.p('答案是持鎖期間禁止本 CPU 跑 softirq。<code>local_bh_disable()</code> 只是在 softirq 欄加 <code>SOFTIRQ_DISABLE_OFFSET</code>（兩倍的 <code>SOFTIRQ_OFFSET</code>），用不同的增量區分「正在處理」和「只是關掉」：')
.code({ file: 'include/linux/preempt.h', fn: '#define SOFTIRQ_DISABLE_OFFSET', end: '#define SOFTIRQ_DISABLE_OFFSET', focus: { o: '#define SOFTIRQ_DISABLE_OFFSET\t(2 * SOFTIRQ_OFFSET)' } })
.p('重新打開時，如果期間累積了工作，<code>local_bh_enable()</code> 會當場做掉：')
.code({ file: SOFT, fn: 'void __local_bh_enable_ip(unsigned long ip, unsigned int cnt)', near: 455, from: '* Keep preemption disabled until we are done with', to: 'preempt_check_resched();', title: '__local_bh_enable_ip() 後半（非 RT 版）', focus: { run: 'do_softirq();', re: 'preempt_check_resched();' } })
.fig({ type: 'table', id: 'lk', title: '鎖的選法（非 RT kernel）', cols: ['資料被誰共用', 'process 端用', '另一端用'], rows: [
    { cells: ['process ↔ softirq', '<code>spin_lock_bh()</code>', '<code>spin_lock()</code>'] },
    { cells: ['process ↔ hardirq', '<code>spin_lock_irqsave()</code>', '<code>spin_lock()</code>'] },
    { cells: ['softirq ↔ hardirq', 'softirq 端 <code>spin_lock_irqsave()</code>', '<code>spin_lock()</code>'] },
    { cells: ['同一種 softirq、多顆 CPU', '<code>spin_lock()</code>，或 per-CPU 資料', '同左'] } ],
  caption: '規則：能打斷你的那一方，要在你持鎖期間被擋住。' })
.p('實測關掉 BH 的效果：module 先 <code>local_bh_disable()</code>，再觸發中斷讓 handler 排一個 tasklet：')
.p('<code>ch08 bh disabled: preempt_count=0x200 tasklet ran=0</code><br><code>ch08 bh enabled: tasklet ran=1 in insmod, softirq=1 on_task_stack=0</code>')
.p('中斷本身照常進來（BH 只擋 softirq）。tasklet 一直等到 <code>local_bh_enable()</code>，就在 <code>insmod</code> 身上、IRQ stack 上跑。所以 <code>local_bh_enable()</code> 可能花很久，不要在持有其他 spinlock 或關中斷時呼叫它。')
.aside('<p>tasklet 是蓋在 HI 和 TASKLET 兩個向量上的介面，多一個保證：同一個 tasklet 不會同時在兩顆 CPU 上跑（<code>TASKLET_STATE_RUN</code> bit）。<code>include/linux/interrupt.h</code> 把它標為 deprecated，建議改用 threaded IRQ。樹裡還有大量使用者，看得懂即可，新程式不要寫。</p>', { kind: 'deep' })
.conclude('跟 softirq 共用資料時用 <code>_bh</code> 版的鎖；打開 BH 的那一刻會順手執行累積的工作。',
  { proof: '<code>preempt_count=0x200</code> 時 <code>ran=0</code>；enable 之後 <code>ran=1</code>。', cite: [LOCK, 'spin_lock_bh() (``include/linux/spinlock.h``) is'] })

.verify('<p>參數 <code>ch08=softirq,bh</code> 的輸出：</p><pre>ch08 run  1: preempt_count=0x101 softirq=1 on_task_stack=0\nch08 run 30: preempt_count=0x100 softirq=1 on_task_stack=1\nch08 runs  1..10 in swapper/1\nch08 runs 11..30 in ksoftirqd/1\nch08 bh disabled: preempt_count=0x200 tasklet ran=0\nch08 bh enabled: tasklet ran=1 in insmod, softirq=1 on_task_stack=0</pre><p>對照本回目標：第 1 次在中斷尾端（借 idle 的身分、IRQ stack），第 30 次在 ksoftirqd 自己的 stack 上（<code>on_task_stack=1</code>），兩者都是 softirq 脈絡。SPI 綁在 CPU 1；那顆 CPU 當時在忙別的話，名字會是那個 task。</p>')
.next('softirq 快，但不能睡。透過 I2C 讀一個感測器、配置一大塊記憶體、拿 mutex，都做不到。下一回讓 handler 本身變成一個可以睡的 thread。')
.emit();
