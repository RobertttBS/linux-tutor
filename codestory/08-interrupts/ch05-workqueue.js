'use strict';
const { P, series, r } = require('./common.js');
const WQ = 'kernel/workqueue.c';
const WQH = 'include/linux/workqueue.h';
const DOC = 'Documentation/core-api/workqueue.rst';
const CORE = 'kernel/sched/core.c';

P.chapter({ series, n: 5 })
.recall('前面四回的工具：hardirq、softirq、irq thread。irq thread 能睡，但它綁在一條中斷上。檔案系統、驅動、記憶體管理到處都需要「換到 process context 晚點做」，不能每處建一個 thread。')

.section('用共用的 thread 池執行任意函式', {
  goal: '任何子系統丟一個函式出去就好，thread 的數量由 kernel 管。',
  problem: '每個子系統自己建 thread，上百個 thread 大多在睡。只建一個全域 thread，又會讓一個睡很久的工作卡住全部。需要一批共用的 thread，數量隨「有沒有人卡住」增減。' })
.p('使用者只看得到兩樣東西：<code>work_struct</code>（嵌進自己的結構，跟 Ch2 的節點一樣）和 workqueue。背後執行的是 <code>worker_pool</code>：每顆 CPU 兩個（一般與 highpri），裡面是 <code>kworker</code> thread。')
.p('下面是共用的樣子：看兩個 workqueue 的工作，各自進了哪個 pool。')
.fig({ type: 'tree', id: 'arch', title: 'workqueue 沒有自己的 thread，大家共用每顆 CPU 的 pool',
  alt: '兩個 workqueue 都連到 CPU0 的 pool 和 CPU1 的 pool，每個 pool 底下有自己的兩個 kworker',
  width: 390, height: 280,
  legend: '只畫綁 CPU、一般優先權的 pool。每顆 CPU 另有一個 highpri 的，unbound 和 BH 的 pool 也省略。kworker 的數量會變。',
  items: {
    wa: { shape: 'box', x: 98, y: 34, w: 150, h: 48, label: 'workqueue 甲', sub: '檔案系統的' },
    wb: { shape: 'box', x: 292, y: 34, w: 150, h: 48, label: 'workqueue 乙', sub: '某個 driver 的' },
    p0: { shape: 'box', x: 98, y: 150, w: 150, h: 48, label: 'CPU0 的 pool', sub: '待辦清單', tone: 'accent' },
    p1: { shape: 'box', x: 292, y: 150, w: 150, h: 48, label: 'CPU1 的 pool', sub: '待辦清單', tone: 'accent' },
    k0: { shape: 'box', x: 52, y: 246, w: 84, h: 36, label: 'kworker', tone: 'ok' },
    k1: { shape: 'box', x: 144, y: 246, w: 84, h: 36, label: 'kworker', tone: 'ok' },
    k2: { shape: 'box', x: 246, y: 246, w: 84, h: 36, label: 'kworker', tone: 'ok' },
    k3: { shape: 'box', x: 338, y: 246, w: 84, h: 36, label: 'kworker', tone: 'ok' } },
  edges: {
    a0: { from: 'wa', to: 'p0' }, a1: { from: 'wa', to: 'p1' }, b0: { from: 'wb', to: 'p0' }, b1: { from: 'wb', to: 'p1' },
    e0: { from: 'p0', to: 'k0' }, e1: { from: 'p0', to: 'k1' }, e2: { from: 'p1', to: 'k2' }, e3: { from: 'p1', to: 'k3' } },
  hot: ['p0', 'p1'] })
.p('多個 workqueue 的工作排進同一個 pool，由同一批 kworker 做。<code>queue_work()</code> 沒有指定 CPU，工作通常就進呼叫端那顆 CPU 的 pool。', { cite: [WQ, 'cpu = raw_smp_processor_id();', 2475] })
.p('workqueue 是「這批工作的規矩」，pool 是「誰來做」。這個分離就是 cmwq（Concurrency Managed Workqueue）。常用的系統 workqueue 有 <code>system_percpu_wq</code>（<code>schedule_work()</code> 用它）、<code>system_dfl_wq</code>（不綁 CPU）、<code>system_bh_wq</code>。')
.conclude('workqueue 把「工作」和「執行它的 thread」解耦：thread 按 CPU 共用，數量動態。',
  { proof: 'module 在 <code>system_percpu_wq</code> 排 4 個會睡的工作，得到 <code>workers=4</code>，而 module 沒有建任何 thread。', cite: [WQ, 'This is the generic async execution mechanism.  Work items as are'] })

.section('重複排同一個工作只算一次', {
  goal: '中斷 handler 可以無腦呼叫 queue_work()，不會重複入列，也不需要自己加鎖。',
  problem: '事件來得比處理快。同一個 work_struct 只有一個串列節點，掛兩次會弄壞串列。呼叫端可能在任何脈絡、任何 CPU 上。' })
.code({ file: WQ, fn: 'bool queue_work_on(int cpu, struct workqueue_struct *wq,', focus: {
    irq: 'local_irq_save(irq_flags);', tas: { has: 'if (!test_and_set_bit(WORK_STRUCT_PENDING_BIT, work_data_bits(work)) &&', refs: ['pd-set'] }, q: { has: '__queue_work(cpu, wq, work);', refs: ['pd-q'] } } })
.p('<code>PENDING</code> bit 是這個 work 的所有權。搶到的人才能把它掛進串列；沒搶到代表它已經在排隊，直接回 <code>false</code>。關中斷是為了不讓「搶到了但還沒掛上去」的狀態被本 CPU 的中斷看到。')
.p('入列時還要守一條保證：<b>同一個 work item 不會同時在兩顆 CPU 上執行</b>（non-reentrancy）。這個保證有三個條件，都要成立：work 的函式沒換、沒有人把它排到別的 workqueue、它沒有被重新 <code>INIT_WORK()</code>。函式裡把自己排回同一個 workqueue 是安全的。違反任一條件，同一個結構可能同時在兩個 worker 上跑。', { cite: ['Documentation/core-api/workqueue.rst', 'Workqueue guarantees that a work item cannot be re-entrant if the following'] })
.code({ file: WQ, fn: 'static void __queue_work(int cpu, struct workqueue_struct *wq,', from: 'last_pool = get_work_pool(work);', to: 'raw_spin_lock(&pool->lock);', title: '__queue_work() 選 pool（節錄）', focus: {
    last: 'last_pool = get_work_pool(work);', find: { has: 'worker = find_worker_executing_work(last_pool, work);', refs: ['pd-run'] }, use: { has: 'pool = pwq->pool;', near: 2501 } } })
.fig({ type: 'flow', id: 'pd', title: 'PENDING 的生命週期', nodes: [
    { id: 'pd-set', label: '設 PENDING', sub: '失敗就是已在排隊', kind: 'code', col: 1, row: 1 },
    { id: 'pd-q', label: '掛到 pool 清單', sub: '等 worker', kind: 'mem', col: 1, row: 2 },
    { id: 'pd-run', label: '開始執行前清掉', sub: '之後可以再排', kind: 'code', col: 1, row: 3 } ],
  edges: [ { from: 'pd-set', to: 'pd-q', kind: 'pass' }, { from: 'pd-q', to: 'pd-run', kind: 'pass' } ] })
.p('<code>process_one_work()</code> 在<b>呼叫函式之前</b>清 PENDING。所以函式執行中又有事件，<code>queue_work()</code> 會成功，跑完再跑一次。跟 irq thread 的 <code>RUNTHREAD</code> 一樣：呼叫次數會合併，函式要把手上累積的事全做完。這時如果新的排入點在別顆 CPU，上面那段會把它送回正在執行的那個 pool。')
.code({ file: WQ, fn: 'static void process_one_work(struct worker *worker, struct work_struct *work)', from: 'set_work_pool_and_clear_pending(work, pool->id, pool_offq_flags(pool));', to: 'worker->current_func(work);', title: 'process_one_work()：清 PENDING 到呼叫（節錄）', focus: {
    clr: 'set_work_pool_and_clear_pending(work, pool->id, pool_offq_flags(pool));', un: 'raw_spin_unlock_irq(&pool->lock);', call: 'worker->current_func(work);' },
  skip: [['* Strictly speaking we should mark the invariant state', 'these locks.'], ['lock_map_acquire(pwq->wq->lockdep_map);', 'lock_map_acquire(&lockdep_map);']] })
.p('函式呼叫之後 kernel 不再碰 <code>work</code>，所以<b>函式裡可以直接 <code>kfree</code> 包住它的結構</b>。反過來，只要它還可能在排隊或執行，你就不能釋放。')
.conclude('<code>PENDING</code> bit 讓重複排入變成無害的 no-op；執行前清掉，事件不遺失。',
  { proof: '<code>ch08 queue_work twice: first=1 second=0</code>。', cite: [WQ, 'If @work was previously on a different pool, it might still be'] })

.section('只在沒人在跑的時候多叫一個', {
  goal: '一顆 CPU 上盡量只有一個 worker 在忙，但有人睡著時工作不會停住。',
  problem: 'worker 太多，同一顆 CPU 上互相搶、cache 互踩。太少，一個 worker 去等磁碟，後面全卡住。pool 需要知道 worker「現在是在跑還是睡了」，這件事只有排程器知道。' })
.p('所以排程器直接掛鉤。任何 worker 進 <code>schedule()</code> 前會通知 workqueue：')
.code({ file: CORE, fn: 'static inline void sched_submit_work(struct task_struct *tsk)', from: 'task_flags = tsk->flags;', to: 'io_wq_worker_sleeping(tsk);', title: 'sched_submit_work()（節錄）', focus: { wq: 'wq_worker_sleeping(tsk);' } })
.code({ file: WQ, fn: 'void wq_worker_sleeping(struct task_struct *task)', from: 'pool->nr_running--;', to: 'raw_spin_unlock_irq(&pool->lock);', toNear: 1555, title: 'wq_worker_sleeping() 結尾（節錄）', focus: {
    dec: { has: 'pool->nr_running--;', refs: ['cm-cnt'] }, kick: { has: 'if (kick_pool(pool))', refs: ['cm-k2'] } } })
.p('<code>kick_pool()</code> 只在一個條件下叫醒 idle worker：清單非空，而且沒有任何人在跑。')
.code({ file: WQ, fn: 'static bool need_more_worker(struct worker_pool *pool)', focus: { c: 'return !list_empty(&pool->worklist) && !pool->nr_running;' } })
.p('把這幾行連起來看一次。盯著「在跑的」那個數字：它變成 0 而且清單還有東西時，才會多叫一個人。')
.fig({ type: 'anim', id: 'cm', title: '在跑的人睡著，才叫下一個；人太多，先做完的去休息',
  alt: '清單有甲乙丙。K1 跑甲，計數 1；K1 等磁碟睡著，計數 0，叫醒 K2 跑乙；K1 醒來後計數 2，K1 做完甲就回去閒著；K2 做完乙接著拿丙',
  width: 390, height: 250,
  legend: '情境是舉例，兩個 worker 在同一顆 CPU 上，省略等 CPU 的時間。K2 開工前會先補一個備用的 worker，這裡沒畫。五行程式碼分屬四個函式。',
  code: { cite: WQ, lines: [
    'return !list_empty(&pool->worklist) && !pool->nr_running;', 'pool->nr_running--;', 'if (kick_pool(pool))',
    'worker->pool->nr_running++;', 'return !list_empty(&pool->worklist) && (pool->nr_running <= 1);' ] },
  items: {
    lf: { shape: 'box', x: 104, y: 62, w: 184, h: 60 },
    ln: { shape: 'text', x: 104, y: 18, label: 'CPU1 的待辦清單', size: 14 },
    a: { shape: 'box', x: 48, y: 62, w: 48, h: 36, label: '甲', tone: 'warn' },
    b: { shape: 'box', x: 104, y: 62, w: 48, h: 36, label: '乙', tone: 'warn' },
    c: { shape: 'box', x: 160, y: 62, w: 48, h: 36, label: '丙', tone: 'warn' },
    cnt: { shape: 'box', x: 298, y: 62, w: 150, h: 60, label: '在跑的：0', sub: 'nr_running', tone: 'accent' },
    k1: { shape: 'box', x: 104, y: 150, w: 150, h: 48, label: 'K1', sub: '剛被叫醒', tone: 'plain' },
    k2: { shape: 'box', x: 298, y: 150, w: 150, h: 48, label: 'K2', sub: '閒著', tone: 'mute' } },
  edges: {},
  steps: [
    { say: '清單有甲、乙、丙三個工作。K1 剛被叫醒，還沒開始做，所以在跑的是 0。', hot: ['lf'] },
    { say: 'K1 拿走甲開始跑，計數變 1。清單還有乙和丙，但已經有人在跑，不再叫人。', line: 0, set: { a: { x: 104, y: 206 }, cnt: { label: '在跑的：1' }, k1: { sub: '跑甲', tone: 'ok' } }, hot: ['k1', 'cnt'] },
    { say: '甲要等磁碟，K1 睡著。睡之前排程器先通知 pool，計數變 0。', line: 1, set: { cnt: { label: '在跑的：0' }, k1: { sub: '睡著，等磁碟', tone: 'mute' } }, hot: ['k1', 'cnt'] },
    { say: '清單還有東西，又沒有人在跑，所以叫醒 K2。', line: 2, set: { k2: { sub: '剛被叫醒', tone: 'plain' } }, hot: ['k2'] },
    { say: 'K2 拿走乙，計數變 1。K1 還在等磁碟，但 CPU 沒有閒著。', set: { b: { x: 298, y: 206 }, cnt: { label: '在跑的：1' }, k2: { sub: '跑乙', tone: 'ok' } }, hot: ['k2', 'cnt'] },
    { say: '磁碟好了，K1 醒來接著跑甲，計數變 2。暫時多一個人，兩個輪流用這顆 CPU。', line: 3, set: { cnt: { label: '在跑的：2' }, k1: { sub: '跑甲', tone: 'ok' } }, hot: ['k1', 'cnt'] },
    { say: 'K1 做完甲。清單還有丙，但在跑的有 2 個，條件不成立，所以 K1 不拿丙。', line: 4, hide: ['a'], set: { k1: { sub: '做完了，不拿' } }, hot: ['k1', 'cnt'] },
    { say: 'K1 回去閒著，計數變 1。接著 K2 做完乙，在跑的只有自己 1 個，條件成立，所以拿丙。', line: 4, hide: ['b'], set: { cnt: { label: '在跑的：1' }, k1: { sub: '閒著', tone: 'mute' }, c: { x: 298, y: 206 }, k2: { sub: '跑丙' } }, hot: ['k2', 'c', 'cnt'] } ] })
.p('睡著減 1 在 <code>wq_worker_sleeping()</code>，醒來加 1 在 <code>wq_worker_running()</code>，做完一個要不要再拿由 <code>keep_working()</code> 決定。', { cite: [[WQ, 'worker->pool->nr_running++;'], [WQ, 'return !list_empty(&pool->worklist) && (pool->nr_running <= 1);']] })
.p('反面：停在第 2 步不動。worker 一直忙算、不睡，<code>nr_running</code> 一直是 1，後面的工作就排隊。為了不讓一個 hog 卡住整個 pool，scheduler tick 會檢查：')
.code({ file: WQ, fn: 'void wq_worker_tick(struct task_struct *task)', from: 'if ((worker->flags & WORKER_NOT_RUNNING) || READ_ONCE(worker->sleeping) ||', to: 'if (kick_pool(pool))', title: 'wq_worker_tick()：CPU_INTENSIVE 自動偵測（節錄）', focus: {
    th: 'wq_cpu_intensive_thresh_us * NSEC_PER_USEC)', set: 'worker_set_flags(worker, WORKER_CPU_INTENSIVE);', kick: 'if (kick_pool(pool))' } })
.p('超過門檻的 worker 被標成 <code>CPU_INTENSIVE</code>，從併發計數拿掉，下一個工作就能開始。門檻預設 10 ms，開機時可能放大，最多 1 秒。放大倍數看的是 <code>loops_per_jiffy</code>，arm64 上它等於 timer 頻率除以 <code>HZ</code>，<b>跟 CPU 快慢無關</b>。這台虛擬機的 timer 是 62.5 MHz，<code>lpj=250000</code>，整數除法 <code>250000 / 500000</code> 得 0，再取下限 1，於是放大到 1000000 µs。', { cite: [['arch/arm64/kernel/time.c', 'lpj_fine = arch_timer_rate / HZ;'], [WQ, 'bogo = max_t(unsigned long, loops_per_jiffy / 500000 * HZ, 1);']] })
.fig({ type: 'table', id: 'm', title: '4 個工作排在 CPU 1，各 100 ms（B1 實測）', cols: ['做什麼', '門檻 1 s', '門檻 10 ms'], rows: [
    { cells: ['per-CPU，睡覺', '4 個 worker，約 100 ms', '4 個 worker，約 100 ms'] },
    { cells: ['per-CPU，忙算', '<b>1 個 worker，約 400 ms</b>', '4 個 worker，約 200 ms'] },
    { cells: ['unbound，忙算', '4 個 worker，約 100 ms', '4 個 worker，約 100 ms'] } ],
  caption: '忙算用「看時鐘轉 100 ms」實作，所以分時的 worker 會同時到期。總時間不代表做完的運算量。' })
.p('讀法：睡覺的工作靠併發管理並行。忙算的工作在同一顆 CPU 上被串起來，除非超過門檻。unbound 的 pool 不做併發管理（它的 worker 不計入 <code>nr_running</code>），交給排程器分散到各 CPU。')
.p('<b>寫 work 函式的規則</b>：長時間忙算的放 unbound 的 workqueue。不要假設同一個 per-CPU workqueue 上的兩個工作「一定不會重疊」——一個睡著或跑太久，下一個就開始了。需要互斥就用鎖。')
.aside('<p>記憶體回收路徑上的 workqueue 要加 <code>WQ_MEM_RECLAIM</code>。建 worker 本身要配置記憶體；記憶體吃緊時可能建不出來，而能釋放記憶體的工作正排在後面。有這個旗標的 workqueue 多養一個 <code>rescuer</code> thread。<code>maybe_create_worker()</code> 超過時限還建不出 worker，timer 就向它求救（<code>send_mayday()</code>）。</p>', { kind: 'deep' })
.conclude('<b>手法：讓排程器回報睡與醒</b>，pool 就能用一個計數器把併發壓在剛好夠用。',
  { proof: '忙算的 4 個工作：<code>workers=1 … total~400ms</code>；門檻改 10000 後 <code>workers=4 … total~200ms</code>。', cite: [DOC, 'whenever an active worker wakes up or sleeps and keeps track of the'] })

.section('需要快又不需要睡的改用 BH', {
  goal: '舊的 tasklet 使用者有一個沿用 workqueue API 的替代品。',
  problem: 'kworker 要經過排程器，延遲比 softirq 高。但 tasklet 的 API 有生命週期的缺陷，不想再用。' })
.p('<code>WQ_BH</code> 的 workqueue 不用 thread，work 函式在排入那顆 CPU 的 softirq 脈絡執行：')
.code({ file: WQH, fn: 'enum wq_flags {', from: 'WQ_BH\t\t\t= 1 << 0,', to: 'WQ_UNBOUND\t\t= 1 << 1,', title: 'wq_flags（節錄）', focus: { bh: 'WQ_BH\t\t\t= 1 << 0,' } })
.p('它掛在既有的 TASKLET 和 HI 向量上：第 3 回向量表裡的 <code>tasklet_action()</code>，第一行就是 <code>workqueue_softirq_action(false)</code>。預算和 <code>handle_softirqs()</code> 同款：最多 10 次，時間上限同樣是 2 ms 換算成的 <code>jiffies</code>（第 3 回）。')
.code({ file: 'kernel/softirq.c', fn: 'static __latent_entropy void tasklet_action(void)', focus: { bh: 'workqueue_softirq_action(false);' } })
.p('實測從硬中斷排一個 <code>system_bh_wq</code> 的工作：')
.p('<code>ch08 bh work: comm=swapper/0 preempt_count=0x101 hardirq=0 softirq=1 irqs_off=0 on_task_stack=0</code>')
.p('跟 tasklet 一樣的脈絡。<b>看到 work 函式不代表可以睡</b>：要查它排在哪個 workqueue。')
.conclude('<code>WQ_BH</code> 給你 workqueue 的 API 和 softirq 的脈絡，不能睡。',
  { proof: '<code>softirq=1 comm=swapper/0</code>。', cite: [DOC, 'BH work items cannot sleep. All other features such as delayed queueing,'] })

.section('收尾時保證沒有人還在用', {
  goal: 'driver 移除時，所有延後的工作都不會再碰到已經釋放的記憶體。',
  problem: '延遲執行的另一面是：你返回了，事情還沒發生。中斷、thread、softirq、work 都可能在 <code>kfree</code> 之後才跑，結果是偶發的 use-after-free。' })
.p('每種機制有自己的「取消並等完」。<code>cancel_work_sync()</code> 取消排隊中的、等執行中的結束：')
.code({ file: WQ, fn: 'bool cancel_work_sync(struct work_struct *work)', focus: { c: { has: 'return __cancel_work_sync(work, 0);', refs: ['td-work'] } } })
.p('順序要從<b>事件來源往下游</b>拆。先停源頭，下游才不會在你等完之後又被排入：')
.fig({ type: 'table', id: 'td', title: '拆除順序', cols: ['順序', '呼叫', '保證'], rows: [
    { cells: ['1', '在裝置暫存器關掉中斷', '不再產生新事件'] },
    { id: 'td-irq', cells: ['2', '<code>free_irq()</code>（用 devm 註冊的要 <code>devm_free_irq()</code>）', 'handler 和 irq thread 都跑完'] },
    { cells: ['3', '<code>timer_shutdown_sync()</code>', 'timer 不會再啟動'] },
    { id: 'td-work', cells: ['4', '<code>cancel_work_sync()</code> 或 <code>disable_work_sync()</code>', 'work 不在排隊也不在執行；disable 版本連之後的排入也擋掉'] },
    { cells: ['4', 'delayed_work 用 <code>cancel_delayed_work_sync()</code> 或 <code>disable_delayed_work_sync()</code>', 'timer 和 work 都停；對它用 <code>cancel_work_sync()</code> 是錯的'] },
    { cells: ['5', '<code>destroy_workqueue()</code>、<code>kfree()</code>', '可以安全釋放'] } ] })
.p('<b><code>devm_request_irq()</code> 的陷阱</b>：它在 <code>remove()</code> <b>返回之後</b>才 <code>free_irq()</code>。如果 <code>remove()</code> 裡先 <code>cancel_work_sync()</code> 再釋放資料，中間這段時間中斷仍可能進來、再排一次 work，或直接讀到已釋放的記憶體。先在裝置上關掉中斷來源；做不到或線是共用的，就在 <code>remove()</code> 開頭 <code>devm_free_irq()</code>。', { cite: [['drivers/base/dd.c', 'device_unbind_cleanup(dev);', 1362], ['kernel/irq/devres.c', 'Interrupts requested with this function will be automatically freed on', 88]] })
.p('下圖比較兩種寫法，「拆除」那一列是 driver 移除時依序做的事。看「handler 還可能跑」的時間，有沒有超過「釋放資料」：')
.fig({ type: 'timeline', id: 'devm', title: '中斷要在釋放資料之前停，不是之後',
  alt: '上組交給 devm 自動收：先取消 work、釋放資料，remove 返回後才 free_irq，中間 handler 可能讀到已釋放的資料。下組先 devm_free_irq，之後 handler 不會再跑',
  width: 390, height: 316,
  legend: '不按比例。假設資料是 remove() 自己 kfree 的，裝置端也沒有先關中斷。本章沒有重現這個錯誤。',
  items: {
    g1: { shape: 'text', x: 8, y: 16, label: '交給 devm 自動收', size: 15, anchor: 'start' },
    r1: { shape: 'text', x: 236, y: 40, label: 'remove() 返回', size: 13 },
    v1: { shape: 'vline', x: 236, y: 72, h: 44 },
    d1: { shape: 'text', x: 8, y: 70, label: '拆除', size: 13, anchor: 'start' },
    h1: { shape: 'text', x: 8, y: 112, label: 'handler', size: 13, anchor: 'start' },
    c1: { shape: 'bar', x: 62, y: 70, w: 80, h: 28, label: '取消 work', tone: 'plain' },
    f1: { shape: 'bar', x: 146, y: 70, w: 80, h: 28, label: '釋放資料', tone: 'plain' },
    q1: { shape: 'bar', x: 246, y: 70, w: 76, h: 28, label: 'free_irq', tone: 'accent' },
    m1: { shape: 'bar', x: 62, y: 112, w: 164, h: 28, label: '還可能跑', tone: 'warn' },
    bad: { shape: 'bar', x: 226, y: 112, w: 96, h: 28, label: '危險', tone: 'red' },
    n1: { shape: 'bar', x: 322, y: 112, w: 62, h: 28, label: '不會了', tone: 'ok' },
    badt: { shape: 'text', x: 274, y: 156, label: '可能讀到已釋放的資料', size: 13 },
    g2: { shape: 'text', x: 8, y: 192, label: 'remove() 開頭先停中斷', size: 15, anchor: 'start' },
    r2: { shape: 'text', x: 340, y: 216, label: 'remove() 返回', size: 13 },
    v2: { shape: 'vline', x: 340, y: 248, h: 44 },
    d2: { shape: 'text', x: 8, y: 246, label: '拆除', size: 13, anchor: 'start' },
    h2: { shape: 'text', x: 8, y: 288, label: 'handler', size: 13, anchor: 'start' },
    q2: { shape: 'bar', x: 62, y: 246, w: 104, h: 28, label: 'devm_free_irq', tone: 'accent' },
    c2: { shape: 'bar', x: 170, y: 246, w: 78, h: 28, label: '取消 work', tone: 'plain' },
    f2: { shape: 'bar', x: 252, y: 246, w: 78, h: 28, label: '釋放資料', tone: 'plain' },
    m2: { shape: 'bar', x: 62, y: 288, w: 104, h: 28, label: '還可能跑', tone: 'warn' },
    n2: { shape: 'bar', x: 166, y: 288, w: 218, h: 28, label: '不會了', tone: 'ok' } },
  edges: {}, hot: ['bad'] })
.p('紅色那段除了 handler 自己讀資料，還可能再排一次 work，那個 work 也會碰到已釋放的資料。<code>devm_free_irq()</code> 做的是同一個 <code>free_irq()</code>，只是提早做，並把它從 devm 的清單拿掉，之後不會再釋放第二次。', { cite: ['kernel/irq/devres.c', 'WARN_ON(devres_release(dev, devm_irq_release, devm_irq_match,'] })
.p('<code>free_irq()</code> 和一般 workqueue 的 <code>cancel_work_sync()</code> 會睡著等，不能在 atomic 脈絡呼叫。work 最後排在 BH workqueue 時例外：可以在硬中斷以外的 atomic 脈絡取消它。<code>timer_shutdown_sync()</code> 在非 RT 的 kernel 是忙等，一般的 timer 不能在硬中斷裡呼叫它。', { cite: [[WQ, 'Must be called from a sleepable context if @work was last queued on a non-BH', 4802], ['kernel/time/timer.c', 'WARN_ON(in_hardirq() && !(timer->flags & TIMER_IRQSAFE));']] })
.p('這些函式還有一條共同的規則：不要拿著「對方的 callback 也會拿的鎖」去呼叫，否則兩邊互等。一般的 timer 還多一條：<code>timer_delete_sync()</code> 的呼叫者也不能拿著中斷裡會拿的鎖，即使那把鎖和這個 timer 無關（用 <code>TIMER_IRQSAFE</code> 建立的除外）。', { cite: ['kernel/time/timer.c', 'For !irqsafe timers, the caller must not hold locks that are held in'] })
.p('最後是選擇表。從上往下問，第一個合適的就用：')
.fig({ type: 'table', id: 'sel', title: '工作該放哪裡', cols: ['需求', '用什麼'], rows: [
    { cells: ['幾微秒、只清硬體狀態', 'hard handler 直接做'] },
    { cells: ['裝置中斷的主要處理，可能要睡', '<code>request_threaded_irq()</code>'] },
    { cells: ['偶爾需要 process context', '<code>schedule_work()</code> 或自己的 workqueue'] },
    { cells: ['不能睡但要很快、量不大', '<code>WQ_BH</code> workqueue'] },
    { cells: ['網路收包、區塊完成', '用子系統給的機制（NAPI、blk-mq），它們底下是 softirq'] },
    { cells: ['要自己控制排程政策、長期執行', '<code>kthread_worker</code> 或自己的 kthread'] } ] })
.conclude('延後執行的每一條路都有對應的同步取消；拆除時由源頭往下游停。',
  { proof: '未確認：本章沒有重現拆除順序錯誤。用 <code>B2</code>（KASAN）寫一個先 <code>kfree</code> 後取消的 module 可以看到報告。', cite: [WQ, 'Cancel @work and wait for its execution to finish. This function can be used'] })

.verify('<p>參數 <code>ch08=wq,bhwq</code>（節錄）：</p><pre>== cpu_intensive_thresh_us=1000000\nch08 wq percpu, sleeping:      workers=4 overlapped=3 total~100ms\nch08 wq percpu, busy:          workers=1 overlapped=0 total~400ms\nch08 wq unbound, busy:         workers=4 overlapped=3 total~100ms\nch08 queue_work twice: first=1 second=0\nch08 bh work: comm=swapper/0 preempt_count=0x101 hardirq=0 softirq=1 irqs_off=0 on_task_stack=0</pre><p>對照本回目標：worker 數隨「工作睡不睡」改變；重複排入回 0；BH workqueue 的函式在 softirq 脈絡。</p><p>線上觀察用 <code>cat /proc/&lt;kworker pid&gt;/stack</code> 看卡在哪個函式，<code>tools/workqueue/wq_monitor.py</code> 看各 workqueue 的統計，tracepoint <code>workqueue:workqueue_queue_work</code> 看是誰排的。</p>')
.emit();
