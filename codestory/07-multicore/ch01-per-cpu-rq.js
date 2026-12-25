'use strict';
const { P, series, r, CORE, FAIR, SCHED } = require('./common.js');

P.chapter({ series, n: 1 })

.section('讓每顆 CPU 只挑自己隊伍裡的工作', {
  goal: '每顆 CPU 有一個自己的 runqueue（下稱隊伍），挑下一個 task 時不必跟別的 CPU 搶。',
  problem: '課本的 ready queue 是一條。多核時如果仍然只有一條，每次 context switch 都要拿同一把鎖，鎖所在的 cache line 在 CPU 之間來回搬。CPU 越多，越多時間花在等鎖。' })
.p('Linux 的 runqueue 型別是 <code>struct rq</code>，<b>每顆 CPU 一份</b>。它是一個 per-CPU 變數，名字叫 <code>runqueues</code>：')
.code({ file: CORE, fn: 'DEFINE_PER_CPU_SHARED_ALIGNED(struct rq, runqueues);', end: 'DEFINE_PER_CPU_SHARED_ALIGNED(struct rq, runqueues);', title: 'per-CPU 的 runqueue' })
.p('<code>DEFINE_PER_CPU</code> 的意思是：編譯器只看到一個變數名，開機時 kernel 為每顆 CPU 各複製一份到不同的記憶體位置。<code>_SHARED_ALIGNED</code> 要求每一份從新的 cache line 開始，避免兩顆 CPU 的 rq 擠在同一條 line 上。讀的人用這幾個巨集：')
.code({ file: SCHED, fn: '#define cpu_rq(cpu)', end: '#define raw_rq()', focus: { c: '#define cpu_rq(cpu)', t: '#define this_rq()', p: '#define task_rq(p)' }, title: '取得某顆 CPU 的 rq' })
.p('三個常用入口：指定 CPU 用 <code>cpu_rq()</code>，目前這顆用 <code>this_rq()</code>，某個 task 所在的用 <code>task_rq()</code>。')
.p('<code>struct rq</code> 很大。開頭的欄位排列是刻意的：')
.code({ file: SCHED, fn: 'struct rq {', from: 'unsigned int		nr_running;', to: 'raw_spinlock_t		__lock;', skip: [['#ifdef CONFIG_NUMA_BALANCING', '#endif']],
  focus: { n: 'unsigned int		nr_running;', tp: 'unsigned int		ttwu_pending;', cap: 'unsigned long		cpu_capacity;', sw: { has: 'u64			nr_switches	____cacheline_aligned;', refs: ['m-l2'] }, lk: { has: 'raw_spinlock_t		__lock;', refs: ['m-l2'] } } })
.p('<code>nr_running</code> 是隊伍上可執行的 task 數。<code>ttwu_pending</code> 表示「有人把 task 交過來了，還沒入隊」（第 4 回）。前半段是<b>別的 CPU 常來讀</b>的欄位，不拿鎖就讀。鎖和 <code>nr_switches</code> 用 <code>____cacheline_aligned</code> 切到下一條 line。')
.fig({ type: 'memory', id: 'lines', title: 'rq 開頭：讀多的欄位和鎖分在兩條 cache line', regions: [
    { id: 'm-l1', label: '別的 CPU 常讀', sub: 'nr_running, ttwu_pending, curr, idle', w: 8, cls: 'info' },
    { id: 'm-l2', label: '寫得多', sub: 'nr_switches, __lock, …', w: 8, cls: 'hot' },
    { id: 'm-l3', label: '子佇列', sub: 'cfs, rt, dl', w: 10, cls: 'data' } ],
  ptrs: [ { id: 'p0', label: 'offset 0', at: 'm-l1' }, { id: 'p72', label: '__lock 在 72', at: 'm-l2' }, { id: 'p128', label: 'cfs 在 128', at: 'm-l3' } ],
  caption: '偏移是 B1 的實測值。寬度只是示意。' })
.p(`原始碼註解說明了原因：<code>update_sg_lb_stats()</code>（load balance 的統計函式）在很熱的迴圈裡讀每顆 CPU 的這幾個欄位。如果它們和鎖同一條 line，別人每次拿鎖，讀的人就 cache miss 一次。`, { cite: [SCHED, 'in an extremely hot loop in update_sg_lb_stats()'] })
.conclude('<b>手法：依「誰讀、誰寫、多常」分 cache line</b>，而不是依語意分。',
  { proof: '<code>B1</code> 上 <code>sizeof(struct rq)=3520</code>，<code>nr_running</code> 在 0、<code>__lock</code> 在 72、<code>cfs</code> 在 128。' })

.section('讓三種排程政策共用一條隊伍', {
  goal: '一顆 CPU 上，一般 task、real-time task、deadline task 各有自己的資料結構，但共用一把鎖。',
  problem: 'Ch6 講過排程類別有優先順序。每一類需要的資料結構不同：EEVDF 要一棵 rbtree，RT 要優先權陣列，deadline 要依期限排序。如果各自有一把鎖，挑下一個 task 時要拿好幾把。' })
.p('<code>struct rq</code> 直接把幾個子佇列<b>內嵌</b>進來：')
.code({ file: SCHED, fn: 'struct rq {', from: 'struct cfs_rq		cfs;', to: 'struct sched_dl_entity	fair_server;', skip: [['#ifdef CONFIG_SCHED_CACHE', '#endif']],
  focus: { c: { has: 'struct cfs_rq		cfs;', refs: ['f-cfs'] }, rt: { has: 'struct rt_rq		rt;', refs: ['f-rt'] }, dl: { has: 'struct dl_rq		dl;', refs: ['f-dl'] }, fs: { has: 'struct sched_dl_entity	fair_server;', refs: ['f-fs'] } } })
.fig({ type: 'struct', id: 'rqs', name: 'struct rq 的子佇列', fields: [
    { id: 'f-lock', name: '__lock', type: 'raw_spinlock_t', note: '保護下面全部', cls: 'hot' },
    { id: 'f-cfs', name: 'cfs', type: 'struct cfs_rq', note: 'fair 類：一棵依期限排的 rbtree' },
    { id: 'f-rt', name: 'rt', type: 'struct rt_rq', note: 'SCHED_FIFO / RR' },
    { id: 'f-dl', name: 'dl', type: 'struct dl_rq', note: 'SCHED_DEADLINE' },
    { id: 'f-fs', name: 'fair_server', type: 'sched_dl_entity', note: '代表整個 fair 類的 deadline 實體，避免它被 RT 餓死', cls: 'meta' } ] })
.p(`子佇列是值，不是指標。拿到 ${r('f-lock', 'rq 鎖')}以後，跨類別的判斷（例如「有 RT task 嗎，沒有才看 fair」）都在同一個臨界區完成。<code>fair_server</code> 是一個掛在 deadline 佇列上的實體，替 fair 類保留一段執行時間。`)
.aside('<p>開了 <code>CONFIG_FAIR_GROUP_SCHED</code>（<code>B1</code> 有開）時，每個 cgroup 在每顆 CPU 上有自己的 <code>cfs_rq</code>，用來記這一組的負載和權重；<code>rq-&gt;cfs</code> 是最上層。但群組的 <code>sched_entity</code> 不進 rbtree：所有 fair task 都排在 <code>rq-&gt;cfs</code> 這一棵樹上，階層只用來折算每個 task 的有效權重 <code>h_load</code>（Ch6 第 6 回）。load balance 搬的永遠是 task，不是群組。</p>', { kind: 'deep' })
.conclude('rq 是<b>鎖的單位</b>：鎖一條 rq，就凍住這顆 CPU 的所有排程類別。',
  { proof: 'GDB 讀到每顆 CPU 的 <code>rq-&gt;cpu</code> 等於自己的編號，<code>rq-&gt;idle-&gt;comm</code> 是 <code>swapper/N</code>。群組的 entity 不進樹，由 <code>__enqueue_entity()</code> 的警告檢查。', cite: [FAIR, 'WARN_ON_ONCE(!entity_is_task(se));', 1021] })

.section('讓 task 記住自己在哪顆 CPU', {
  goal: '任何人拿到一個 task，都能找到它所在的 rq；搬移時這個對應只在固定的地方改。',
  problem: '隊伍分開以後，「這個 task 在哪條隊伍」就成了一個會變的狀態。改它的地方如果散在各處，統計值（每條 rq 的負載）就對不起來。' })
.p('task 記著自己的 CPU 編號，<code>task_cpu(p)</code> 讀它，<code>task_rq(p)</code> 由它換算出 rq。已經上過隊伍的 task 改編號走 <code>set_task_cpu()</code>（例外：新 task 在 <code>wake_up_new_task()</code> 還沒初始化完，直接用 <code>__set_task_cpu()</code>，跳過類別 callback）：')
.code({ file: CORE, fn: 'void set_task_cpu(struct task_struct *p, unsigned int new_cpu)', from: 'trace_sched_migrate_task(p, new_cpu);', to: '__set_task_cpu(p, new_cpu);',
  focus: { tp: 'trace_sched_migrate_task(p, new_cpu);', cb: 'p->sched_class->migrate_task_rq(p, new_cpu);', nm: 'p->se.nr_migrations++;', set: '__set_task_cpu(p, new_cpu);' } })
.p('它做三件事：發 tracepoint、讓排程類別把帳記到<b>舊</b>的 <code>cfs_rq</code> 上結清（執行的是呼叫 <code>set_task_cpu()</code> 的那顆 CPU，不一定是舊 CPU；fair 類要把負載統計帶走，第 5 回）、最後寫新編號。順序不能換，因為 callback 裡還要用舊的 <code>task_cpu(p)</code> 找舊的 <code>cfs_rq</code>。')
.p('函式開頭（畫面外）有一串 <code>WARN_ON_ONCE</code>，它們就是呼叫者要守的不變量：被 <code>block</code> 的 task 不能改 CPU；目標 CPU 要 online；被 <code>migrate_disable()</code> 釘住的 task 不能搬。', { cite: [CORE, 'We should never call set_task_cpu() on a blocked task,'] })
.p('搭配兩個欄位才能讀懂一個 task 的位置：')
.fig({ type: 'table', id: 'onrq', cols: ['欄位', '值', '意思'], rows: [
    { cells: ['<code>p-&gt;on_rq</code>', '0', '不在任何隊伍上（睡著，或正在被喚醒）'] },
    { cells: ['', '1 <code>TASK_ON_RQ_QUEUED</code>', '在 <code>task_cpu(p)</code> 的隊伍上'] },
    { cells: ['', '2 <code>TASK_ON_RQ_MIGRATING</code>', '正在搬，<code>task_cpu(p)</code> 不穩定'], cls: 'hot' },
    { cells: ['<code>p-&gt;on_cpu</code>', '1', '某顆 CPU 正在用它的 stack 和暫存器狀態'] } ] })
.p('兩個欄位不是同時變的。看一個 task 從排隊到睡著，注意「正要睡」那一段：')
.fig({ type: 'timeline', id: 'life',
  title: '先離開隊伍，CPU 才放手',
  alt: '時間軸：一個 task 依序排隊、執行、正要睡、睡著、又排隊。on_rq 在正要睡時已經變 0，on_cpu 到睡著時才變 0',
  width: 390, height: 206,
  legend: '示意，不按比例。省略搬移中（on_rq = 2），以及睡了仍留在隊伍上的延後出隊（Ch6 第 4 回）。',
  items: {
    v1: { shape: 'vline', x: 158, y: 106, h: 132 }, v2: { shape: 'vline', x: 231, y: 106, h: 132 },
    s1: { shape: 'text', x: 48, y: 20, label: '排隊', size: 14 }, s2: { shape: 'text', x: 121, y: 20, label: '執行', size: 14 },
    s3: { shape: 'text', x: 194, y: 20, label: '正要睡', size: 14 }, s4: { shape: 'text', x: 267, y: 20, label: '睡著', size: 14 },
    s5: { shape: 'text', x: 340, y: 20, label: '又排隊', size: 14 },
    l1: { shape: 'text', x: 12, y: 52, label: 'on_rq：在隊伍上嗎', anchor: 'start', size: 14 },
    q1: { shape: 'bar', x: 12, y: 78, w: 146, h: 26, label: '1', tone: 'ok' },
    q0: { shape: 'bar', x: 158, y: 78, w: 73, h: 26, label: '已是 0' },
    q3: { shape: 'bar', x: 231, y: 78, w: 73, h: 26, label: '0' },
    q2: { shape: 'bar', x: 304, y: 78, w: 73, h: 26, label: '1', tone: 'ok' },
    l2: { shape: 'text', x: 12, y: 116, label: 'on_cpu：CPU 在用嗎', anchor: 'start', size: 14 },
    c0: { shape: 'bar', x: 12, y: 142, w: 73, h: 26, label: '0' },
    c1: { shape: 'bar', x: 85, y: 142, w: 73, h: 26, label: '1', tone: 'accent' },
    c3: { shape: 'bar', x: 158, y: 142, w: 73, h: 26, label: '還是 1', tone: 'accent' },
    c2: { shape: 'bar', x: 231, y: 142, w: 146, h: 26, label: '0' },
    n: { shape: 'text', x: 194, y: 190, label: '出隊了，CPU 還在用它', size: 14 } },
  edges: {}, hot: ['q0', 'c3'] })
.p('<code>on_rq</code> 和 <code>on_cpu</code> 是兩回事。排隊等 CPU 的 task：<code>on_rq=1, on_cpu=0</code>。正在睡下去的 task 可能短暫是 <code>on_rq=0, on_cpu=1</code>，第 2 回靠這個組合避免出事。', { cite: [CORE, 'is set by prepare_task() and cleared by finish_task()'] })
.aside('<p><code>task_cpu()</code> 在不拿鎖時只是一個快照。印 log、做啟發式可以用；要依它改資料結構，先用下一節的 <code>task_rq_lock()</code>。睡著的 task 的 <code>task_cpu()</code> 是「上次在哪」，那顆 CPU 甚至可能已經 offline。</p>', { kind: 'deep' })
.conclude('<b>手法：讓一個會牽動統計的欄位只有一個寫入函式</b>，不變量寫成它開頭的斷言。',
  { proof: '第 4 回的 ftrace 實驗裡，同一次喚醒的 <code>sched_waking</code> 行印出 <code>target_cpu=001</code>，就是 <code>task_cpu(p)</code>。' })

.section('讓別的 CPU 能安全地改你的隊伍', {
  goal: '跨 CPU 搬 task 或改屬性時不會死結，也不會改到一個已經搬走的 task。',
  problem: '<code>task_rq(p)</code> 讀出來的 rq，在你拿到鎖之前，task 可能已經被搬到別顆 CPU。另一個問題：兩顆 CPU 同時互相拉 task，各自先鎖自己再鎖對方，就死結了。' })
.p('第一個問題的解法是<b>拿鎖後再確認</b>：')
.code({ file: CORE, fn: 'struct rq *___task_rq_lock(struct task_struct *p, struct rq_flags *rf)',
  focus: { g: 'lockdep_assert_held(&p->pi_lock);', lk: 'raw_spin_rq_lock(rq);', chk: 'if (likely(rq == task_rq(p) && !task_on_rq_migrating(p))) {', wait: 'while (unlikely(task_on_rq_migrating(p)))' } })
.p('鎖到以後重讀一次 <code>task_rq(p)</code>，對不上就放掉重來。正在搬的 task 用 <code>cpu_relax()</code> 原地等。呼叫者要先拿 <code>p-&gt;pi_lock</code>（每個 task 一把），它擋住喚醒路徑。')
.p('看一次鎖錯隊伍的過程。注意 CPU0 等鎖的時候，p 去了哪裡：')
.fig({ type: 'anim', id: 'again',
  title: '拿到鎖以後再比一次，才知道鎖對隊伍',
  alt: 'CPU0 讀到 p 在 rq1，等鎖時 CPU2 把 p 搬走。CPU0 拿到 rq1 的鎖後發現 p 已不在，放掉重來，最後鎖住 rq2',
  width: 390, height: 326,
  legend: '情境是舉例。CPU0 已經拿著 p 的 pi_lock：它擋得住喚醒，擋不住只拿 rq 鎖的 load balance。',
  code: { cite: 'kernel/sched/core.c', lines: [
    'rq = task_rq(p);',
    'raw_spin_rq_lock(rq);',
    'if (likely(rq == task_rq(p) && !task_on_rq_migrating(p))) {',
    '\trq_pin_lock(rq, rf);',
    '\treturn rq;',
    '}',
    'raw_spin_rq_unlock(rq);',
    'while (unlikely(task_on_rq_migrating(p)))',
    '\tcpu_relax();' ] },
  items: {
    f1: { shape: 'box', x: 100, y: 180, w: 176, h: 156 },
    f2: { shape: 'box', x: 290, y: 180, w: 176, h: 156 },
    n1: { shape: 'text', x: 100, y: 244, label: 'rq1（CPU1 的隊伍）', size: 14 },
    n2: { shape: 'text', x: 290, y: 244, label: 'rq2（CPU2 的隊伍）', size: 14 },
    c0: { shape: 'box', x: 100, y: 32, w: 176, h: 50, label: 'CPU0：想改 p', sub: '還沒讀 p 在哪', tone: 'accent' },
    c2: { shape: 'box', x: 290, y: 32, w: 176, h: 50, label: 'CPU2：來拉 p', sub: '要把 p 搬到 rq2', tone: 'warn' },
    k1: { shape: 'box', x: 100, y: 126, w: 140, h: 32, label: '鎖：CPU2', tone: 'warn' },
    k2: { shape: 'box', x: 290, y: 126, w: 140, h: 32, label: '鎖：沒人' },
    p: { shape: 'box', x: 100, y: 194, w: 150, h: 50, label: 'p 記的 CPU：1', sub: 'on_rq = 1', tone: 'ok' } },
  edges: { r1: { from: 'c0', to: 'k1' }, r2: { from: 'c0', to: 'k2' } },
  hidden: ['r1', 'r2'],
  steps: [
    { say: 'p 在 rq1 排隊。CPU2 已經拿著 rq1 的鎖，準備把 p 拉走。CPU0 不知道這件事。' },
    { say: 'CPU0 讀 p 在哪條隊伍，得到 rq1。', line: 0, show: ['r1'], hot: ['c0', 'r1'], set: { c0: { sub: '我讀到 rq1' } } },
    { say: 'CPU0 去拿 rq1 的鎖。鎖在 CPU2 手上，只能原地等。', line: 1, hot: ['c0', 'k1'], set: { c0: { sub: '讀到 rq1，等鎖' } } },
    { say: 'CPU2 把 p 移出 rq1：on_rq 改成 2（搬移中），p 記的 CPU 改成 2。CPU0 還在等鎖，不知道這件事。', line: 1, hot: ['p'],
      set: { p: { x: 195, y: 292, label: 'p 記的 CPU：2', sub: 'on_rq = 2 搬移中', tone: 'warn' } } },
    { say: 'CPU2 放掉 rq1 的鎖，換 CPU0 拿到。可是 p 已經不在 rq1 了。', line: 1, hot: ['k1'],
      set: { k1: { label: '鎖：CPU0', tone: 'accent' }, c0: { sub: '讀到 rq1，鎖到了' } } },
    { say: 'CPU0 再比一次：手上是 rq1，現在讀到的是 rq2，不相等。放掉 rq1 的鎖，準備重來。', line: 2, hot: ['c0', 'k1'], hide: ['r1'],
      set: { k1: { label: '鎖：沒人', tone: 'plain' }, c0: { sub: '鎖錯了，放掉' } } },
    { say: 'CPU0 等 p 搬完。CPU2 拿 rq2 的鎖，把 p 放進去，on_rq 變回 1。', line: 7, hot: ['p', 'k2'],
      set: { k2: { label: '鎖：CPU2', tone: 'warn' }, p: { x: 290, y: 194, sub: 'on_rq = 1', tone: 'ok' }, c0: { sub: '等 p 搬完' } } },
    { say: 'CPU2 放掉鎖。CPU0 重來：讀到 rq2，鎖住 rq2，再比一次，相等。現在可以改 p。', line: 4, show: ['r2'], hot: ['c0', 'k2'],
      set: { k2: { label: '鎖：CPU0', tone: 'accent' }, c2: { sub: '搬完了' }, c0: { sub: '鎖對了，可以改 p' } } } ] })
.p('等鎖的時間裡答案會變，所以拿到鎖以後要再比一次。條件裡還要檢查「不在搬移中」，因為 p 記的 CPU 先改成 2，過一會兒才真的進 rq2；這時就算讀到 rq2 並鎖住它，p 也還不在裡面。')
.p('第二個問題的解法是<b>固定順序</b>。kernel 把全部的順序寫在 <code>core.c</code> 開頭的註解裡：')
.fig({ type: 'chain', id: 'order', items: [
    { id: 'l1', fn: 'p->pi_lock', depth: 0, note: '最外層' },
    { id: 'l2', fn: 'rq->lock', depth: 1, note: '同時兩把時，CPU 編號小的先' },
    { id: 'l3', fn: 'hrtimer_cpu_base->lock', depth: 2, note: '最內層' } ] })
.code({ file: CORE, fn: 'void double_rq_lock(struct rq *rq1, struct rq *rq2)',
  focus: { irq: 'lockdep_assert_irqs_disabled();', ord: 'if (rq_order_less(rq2, rq1))', a: 'raw_spin_rq_lock(rq1);', same: 'if (__rq_lockp(rq1) != __rq_lockp(rq2))' } })
.p(`<code>rq_order_less()</code> 在沒開 <code>CONFIG_SCHED_CORE</code> 時就是比 <code>cpu</code> 編號（<code>B1</code> 屬於這種）。開了以後兩條 rq 可能是同一把鎖，所以中間有那個指標比較。`, { cite: [SCHED, 'return rq1->cpu < rq2->cpu;'] })
.aside('<p>寫排程相關 patch 時的常見錯法：拿著 <code>this_rq()-&gt;lock</code> 直接去鎖另一條。正確做法是 <code>double_lock_balance()</code>：它可能先放掉你手上的鎖再依順序重拿，所以回來後要<b>重新檢查</b>之前看過的條件。開 <code>CONFIG_PROVE_LOCKING</code>（build <code>B2</code>）可以讓 lockdep 抓到順序錯誤。</p>', { kind: 'deep' })
.conclude('<b>手法：讀指標、上鎖、再比一次</b>；多把同類鎖用一個全域一致的鍵排序。',
  { proof: '未確認：用 <code>B2</code> 開機跑 <code>apps/ch07-lab</code>，看 dmesg 沒有 lockdep 報告。這一回沒有跑。', cite: [CORE, 'rq2->lock  where: rq1 < rq2'] })

.section('分清楚誰在執行、誰的帳被記', {
  goal: '看到 rq->curr 和 rq->donor 時，知道它們在什麼設定下是兩個不同的 task。',
  problem: '課本假設「排程器挑中的 task」就是「CPU 上跑的 task」。priority inversion 時這個假設礙事：高優先權的 task 卡在 mutex，你希望 CPU 用它的排程身分去跑鎖的持有者。' })
.code({ file: SCHED, fn: 'struct rq {', from: '#ifdef CONFIG_SCHED_PROXY_EXEC', to: '#endif', toNear: 1208, title: 'struct rq 裡的 donor / curr',
  focus: { d: 'struct task_struct __rcu *donor; /* Scheduler context */', c: 'struct task_struct __rcu *curr;  /* Execution context */' } })
.p('<code>donor</code> 是<b>排程脈絡</b>：用誰的 vruntime、誰的類別、時間記在誰頭上。<code>curr</code> 是<b>執行脈絡</b>：暫存器、stack、位址空間是誰的。開了 <code>CONFIG_SCHED_PROXY_EXEC</code>（反灰的那一支），兩者可以不同。')
.p('<code>B1</code> 沒開，走 <code>union</code> 那一支：兩個名字指同一個指標。所以 <code>sched_tick()</code> 寫 <code>donor-&gt;sched_class-&gt;task_tick(rq, donor, 0)</code> 在你的機器上就等於對 <code>curr</code> 呼叫。', { cite: [CORE, 'donor->sched_class->task_tick(rq, donor, 0);'] })
.aside('<p>寫新程式碼時的規則：跟「排程決定」有關的用 <code>rq-&gt;donor</code>；跟「誰在 CPU 上、要對誰送 IPI、看誰的 <code>mm</code>」有關的用 <code>rq-&gt;curr</code>。在 <code>B1</code> 上寫錯也會過測試，換成 proxy exec 的 config 才壞。</p>', { kind: 'deep' })
.conclude('<code>donor</code> 管帳，<code>curr</code> 執行；<code>B1</code> 上兩者是同一格記憶體。',
  { proof: 'GDB 量到 <code>offsetof(struct rq, curr)=24</code>、<code>offsetof(struct rq, donor)=24</code>。' })

.verify('<p>用 QEMU 開 4 顆 CPU，停在第一次 <code>kernel_execve</code>，跑 <code>verify/run.sh ch07-rq-b1</code>：</p><pre>ch07 sizeof(struct rq)=3520\nch07 offsetof nr_running=0 curr=24 donor=24 __lock=72 cfs=128\nch07 cpu0: rq-&gt;cpu=0 rq-&gt;idle-&gt;comm=swapper/0\nch07 cpu1: rq-&gt;cpu=1 rq-&gt;idle-&gt;comm=swapper/1\nch07 cpu2: rq-&gt;cpu=2 rq-&gt;idle-&gt;comm=swapper/2\nch07 cpu3: rq-&gt;cpu=3 rq-&gt;idle-&gt;comm=swapper/3</pre><p>對照總目標：四條 rq 是四份獨立的資料，各有自己的 idle task；讀多的欄位在前 64 位元組，鎖在下一條 line；<code>donor</code> 和 <code>curr</code> 重疊。</p>')
.next('隊伍分開了。下一個問題：一個睡著的 task 要被叫醒時，可能同時有別的 CPU 正在讓它睡下去。下回看 <code>try_to_wake_up()</code> 怎麼在不拿兩把 rq 鎖的情況下解決。')
.emit();
