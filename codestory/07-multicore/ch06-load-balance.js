'use strict';
const { P, series, r, CORE, FAIR } = require('./common.js');
const TOPO = 'kernel/sched/topology.c';
const SBR = 'static int sched_balance_rq(int this_cpu, struct rq *this_rq,';

P.chapter({ series, n: 6 })
.recall('上回說到：每條 <code>cfs_rq</code> 有 <code>load_avg</code>、<code>util_avg</code>、<code>runnable_avg</code>。喚醒時的放置只看附近。時間一久還是會不平衡，需要有人主動搬。')

.section('把硬體拓撲變成幾層平衡範圍', {
  goal: '每顆 CPU 有一串由小到大的範圍，越裡面搬移越便宜。',
  problem: '課本把所有 CPU 看成一樣。實際上，兩個 SMT thread 共用整顆核心；同 LLC 的核心之間搬 task 只丟 L1/L2；跨 NUMA node 搬，之後每次記憶體存取都變遠。一個門檻套用全部，不是搬太兇就是搬不動。' })
.p('架構層提供「哪些 CPU 跟我共享什麼」，排程器照這張表一層層建 <code>sched_domain</code>：')
.code({ file: TOPO, fn: 'static struct sched_domain_topology_level default_topology[] = {', focus: { s: 'SDTL_INIT(tl_smt_mask, cpu_smt_flags, SMT),', c: 'SDTL_INIT(tl_cls_mask, cpu_cluster_flags, CLS),', m: 'SDTL_INIT(tl_mc_mask, cpu_core_flags, MC),', p: 'SDTL_INIT(tl_pkg_mask, NULL, PKG),' } })
.p('四層由下往上：SMT、CLS（共享 L2 或 LLC tag 的 cluster）、MC（共享 LLC）、PKG。NUMA 層另外依節點距離加上去。每層的旗標再換算成行為：')
.code({ file: TOPO, fn: 'sd_init(struct sched_domain_topology_level *tl,', from: 'if (sd->flags & SD_SHARE_CPUCAPACITY) {', to: 'sd->flags |= SD_SERIALIZE;', title: 'sd_init()（節錄）',
  focus: { a: 'sd->imbalance_pct = 110;', b: 'sd->imbalance_pct = 117;', n: 'sd->cache_nice_tries = 2;', se: 'sd->flags |= SD_SERIALIZE;' } })
.p('SMT 層門檻低（110）、<code>cache_nice_tries=0</code>：搬了沒損失。NUMA 層不願意搬熱的 task（2 次），而且 <code>SD_SERIALIZE</code> 讓整個系統同時只有一個人在做跨 node 平衡。')
.p('沒有作用的層會被刪掉：跟下一層範圍相同、或只有一顆 CPU。所以你看到的層數跟著機器變。同一個 <code>B1</code> kernel，換 QEMU 參數量到：', { cite: [TOPO, '/* Remove the sched domains which do not contribute to scheduling. */'] })
.fig({ type: 'table', id: 'topo', cols: ['QEMU <code>-smp</code>', 'cpu0 的 domain（由下到上）'], rows: [
    { cells: ['<code>4</code>', 'MC'] },
    { cells: ['<code>4,clusters=2,cores=2,threads=1</code>', 'CLS → MC'] },
    { cells: ['<code>4,cores=2,threads=2</code> 加 <code>-cpu max</code>', 'SMT → MC'] },
    { cells: ['<code>4,sockets=2,cores=2</code> 加兩個 NUMA node', 'MC → NUMA'] } ] })
.aside('<p>每個 domain 內部再分成幾個 <code>sched_group</code>（通常就是下一層的範圍），平衡發生在 group 之間。想自己看：<code>echo Y &gt; /sys/kernel/debug/sched/verbose</code> 之後，<code>/sys/kernel/debug/sched/domains/cpu0/domain*/</code> 有 name、flags、interval。詳見 <code>Documentation/scheduler/sched-domains.rst</code>。</p>', { kind: 'note', title: '怎麼看自己機器的 domain' })
.conclude('<b>手法：把拓撲資訊翻成一組參數掛在樹上</b>，平衡演算法本身不用認識硬體。',
  { proof: '驗收量到 <code>-smp 4</code> 時 cpu0 只有一層 <code>MC</code>、<code>imbalance_pct=117</code>；NUMA 配置有 <code>MC</code> 和 <code>NUMA</code> 兩層，NUMA 層 <code>serialize=1</code>。' })

.section('決定什麼時候去平衡', {
  goal: '忙的 CPU 很少花時間在平衡上，閒的 CPU 立刻找事做，停掉 tick 的 CPU 也不會被遺忘。',
  problem: '定時平衡需要 tick，但閒 CPU 想盡快拿到工作，而 <code>NO_HZ_IDLE</code> 又讓 idle CPU 停掉 tick 省電。單一個時機蓋不住。' })
.p('<b>週期性</b>：tick 呼叫 <code>sched_balance_trigger()</code>，時間到就發 <code>SCHED_SOFTIRQ</code>：', { cite: [CORE, 'sched_balance_trigger(rq);'] })
.code({ file: FAIR, fn: 'void sched_balance_trigger(struct rq *rq)', focus: { t: 'raise_softirq(SCHED_SOFTIRQ);', k: 'nohz_balancer_kick(rq);' } })
.p('softirq 裡由下往上走每層，只有到期的層才做。間隔以 CPU 數為基準，CPU 忙的時候再乘 16：')
.code({ file: FAIR, fn: 'get_sd_balance_interval(struct sched_domain *sd, int cpu_busy)', focus: { b: 'interval *= sd->busy_factor;', m: 'interval -= 1;' } })
.p('那個 <code>-1</code> 是刻意的：避免上下層的週期成整數倍而老是撞在一起。')
.p('<b>new idle</b>：<code>pick_task_fair()</code> 發現沒有 task 可挑時，切到 idle 之前先試著拉一個：')
.code({ file: FAIR, fn: 'static int sched_balance_newidle(struct rq *this_rq, struct rq_flags *rf)', near: 14870, from: 'if (!get_rd_overloaded(this_rq->rd) ||', to: 'goto out;', toNear: 14920, title: 'sched_balance_newidle()（節錄）', focus: { o: 'if (!get_rd_overloaded(this_rq->rd) ||', c: 'this_rq->avg_idle < sd->max_newidle_lb_cost) {' } })
.p('沒有任何 CPU 超載，或這顆平均閒置的時間比平衡本身的成本還短，就不做。<code>pick_task_fair()</code> 在回傳 <code>RETRY_TASK</code> 時重挑。', { cite: [FAIR, 'new_tasks = sched_balance_newidle(rq, rf);'] })
.p('<b>nohz idle</b>：停了 tick 的 CPU 不會自己平衡。忙的 CPU 在 <code>nohz_balancer_kick()</code> 發現需要時，挑一顆 idle CPU 送 IPI，由它替所有停 tick 的 CPU 做。', { cite: [FAIR, 'smp_call_function_single_async(ilb_cpu, &cpu_rq(ilb_cpu)->nohz_csd);'] })
.conclude('<b>手法：讓有空的人做事，並用自己量到的成本決定值不值得做。</b>',
  { proof: '某一次開機用 GDB 量到，第一次真正搬移時的 <code>env-&gt;idle</code> 是 2（<code>CPU_NEWLY_IDLE</code>）。' })

.section('每一層只讓一顆 CPU 出手', {
  goal: '同一個 group 裡的 CPU 不會同時做同一件平衡工作。',
  problem: '8 顆 CPU 的群組，tick 到期時 8 顆都去掃全域統計、搶同一條最忙的 rq 鎖，7 份是浪費。' })
.code({ file: FAIR, fn: 'static int should_we_balance(struct lb_env *env)', from: 'if (env->idle == CPU_NEWLY_IDLE) {', to: 'if (!idle_cpu(cpu))', title: 'should_we_balance()（節錄）',
  focus: { n: 'if (env->idle == CPU_NEWLY_IDLE) {', p: 'if (env->dst_rq->nr_running > 0 || env->dst_rq->ttwu_pending)', i: 'if (!idle_cpu(cpu))' } })
.p('new idle 一律放行（它自己要工作），但如果已經有 task 進來就放棄，不耽誤喚醒。其他情況：group 裡第一顆 idle 的 CPU 出手，都忙就由第一顆代表。不是我就回傳 0，上層也不用看了（<code>continue_balancing = 0</code>）。', { cite: [FAIR, 'return group_balance_cpu(sg) == env->dst_cpu;'] })
.conclude('<b>手法：用每顆 CPU 都能獨立算出同樣結果的規則選代表</b>，不需要鎖或訊息。',
  { proof: '未確認：可用 ftrace function filter 看各 CPU 進 <code>sched_balance_find_src_group</code> 的次數。' })

.section('找出該拉誰、能不能拉', {
  goal: '選出最值得減輕的 group 和 rq，並挑掉搬了反而虧的 task。',
  problem: '「比較忙」有很多種：真的超載、有 task 放不進小核、affinity 造成的歪、SMT 上擠在一起。用單一個數字比，會搬錯東西。' })
.p('每個 group 先被分類，順序就是嚴重程度：')
.code({ file: FAIR, fn: 'group_type group_classify(unsigned int imbalance_pct,', focus: { o: 'return group_overloaded;', i: 'return group_imbalanced;', m: 'return group_misfit_task;', s: 'return group_has_spare;' } })
.p('超載的定義不是「task 比 CPU 多」而已：還要 <code>util</code> 或 <code>runnable</code> 超過 capacity 的門檻。找到最忙的 group 和其中最忙的 rq 後，逐個檢查 task：')
.code({ file: FAIR, fn: 'int can_migrate_task(struct task_struct *p, struct lb_env *env)', from: 'if (kthread_is_per_cpu(p))', to: 'return 0;', toNear: 11196, title: 'can_migrate_task()（節錄：硬性限制）',
  focus: { k: 'if (kthread_is_per_cpu(p))', a: 'if (!cpumask_test_cpu(env->dst_cpu, p->cpus_ptr)) {' } })
.code({ file: FAIR, fn: 'int can_migrate_task(struct task_struct *p, struct lb_env *env)', from: 'if (task_on_cpu(env->src_rq, p) ||', to: 'return 0;', toNear: 11270, skip: [['degrades = migrate_degrades_locality(p, env);', 'hot = degrades > 0;']], title: 'can_migrate_task()（節錄：軟性限制）',
  focus: { run: 'if (task_on_cpu(env->src_rq, p) ||', hot: 'if (!hot || env->sd->nr_balance_failed > env->sd->cache_nice_tries) {' } })
.p('正在跑的不能搬。「cache 熱」的定義很簡單：距離上次執行不到 <code>migration_cost</code>（預設 0.5 ms）就算熱，熱的不搬。例外：SMT 層（<code>SD_SHARE_CPUCAPACITY</code>）的兄弟 thread 共享 cache，一律不算熱；開著 NUMA balancing 且搬移會改變記憶體局部性時，用局部性的判斷取代時間判斷（變差算熱，變好不算）。<b>但連續失敗超過 <code>cache_nice_tries</code> 次就不再客氣</b>。略過的部分處理 NUMA 和 LLC 偏好。', { cite: [FAIR, 'return delta < (s64)sysctl_sched_migration_cost;'] })
.conclude('<b>手法：硬限制永遠擋，軟偏好在失敗多次後讓步</b>，系統不會卡在不平衡。',
  { proof: '驗收中第一個被搬的 task：<code>p-&gt;on_cpu=0</code>，目標在 <code>cpus_ptr</code> 裡。' })

.section('拉過來，拉不動就請對方推', {
  goal: '把算好的份量搬到本地 rq；唯一的 task 正在跑時，也搬得走。',
  problem: '兩條 rq 要改。同時持兩把鎖時間長。而且如果忙的那顆只有「正在跑」和另一個不能搬的，pull 這一方什麼都拿不到，因為正在跑的 task 只有那顆 CPU 自己能放下。' })
.p('搬移分兩段，<b>不同時持兩把鎖</b>：')
.code({ file: FAIR, fn: SBR, from: 'rq_lock_irqsave(busiest, &rf);', to: 'ld_moved += cur_ld_moved;', title: 'sched_balance_rq()（節錄）',
  focus: { lk: 'rq_lock_irqsave(busiest, &rf);', d: 'cur_ld_moved = detach_tasks(&env);', ul: 'rq_unlock(busiest, &rf);', at: 'attach_tasks(&env);' } })
.fig({ type: 'flow', id: 'mig', title: 'detach 和 attach 之間', nodes: [
    { id: 'a', label: '鎖來源 rq', sub: 'on_rq=MIGRATING', kind: 'code', col: 0, row: 0 },
    { id: 'b', label: '私有串列', sub: 'env->tasks', kind: 'mem', col: 0, row: 1 },
    { id: 'c', label: '鎖目標 rq', sub: '入隊', kind: 'ok', col: 0, row: 2 } ],
  edges: [ { from: 'a', to: 'b', kind: 'data' }, { from: 'b', to: 'c', kind: 'data' } ] })
.p('中間那段 task 不在任何隊伍上，靠 <code>TASK_ON_RQ_MIGRATING</code> 讓 <code>task_rq_lock()</code> 的人等它。<code>new idle</code> 時在可搶占的 kernel 上拉到一個就停，縮短關中斷的時間。', { cite: [FAIR, 'NEWIDLE balancing is a source of latency'] })
.p('多次都搬不動時（<code>need_active_balance()</code>），改用 stopper thread：在忙的 CPU 上排一個最高優先權的工作，它一跑起來，原本在跑的 task 就自然變成「沒在跑」，再推給閒的那顆。')
.code({ file: FAIR, fn: SBR, from: 'busiest->active_balance = 1;', to: '&busiest->active_balance_work);', title: 'sched_balance_rq()（節錄：active balance）',
  focus: { f: 'busiest->active_balance = 1;', s: 'stop_one_cpu_nowait(cpu_of(busiest),' } })
.aside('<p>新手改 balance 邏輯常踩的坑：<code>LBF_ALL_PINNED</code>。所有候選都因 affinity 不能搬時，要把那條 rq 從候選拿掉重找，否則每次都選到同一條、每次都失敗。搬移失敗計數 <code>nr_balance_failed</code> 也要分清楚：new idle 很頻繁，它的失敗不計入，不然熱 task 很快就被強制搬走。</p>', { kind: 'warn', title: '改這段前要知道' })
.conclude('<b>手法：兩段式搬移：摘下、解鎖、掛上</b>，中間用一個狀態值表示「搬移中」。',
  { proof: '實驗中 4 個忙迴圈放開 affinity 的瞬間仍全在 cpu0，500 ms 後分散到 cpu0 到 cpu3。' })

.section('讓同一個行程的 task 聚在同一個 LLC', {
  goal: '在有多個 LLC 的機器上，共享資料的 thread 盡量待在同一塊 cache。',
  problem: '前面所有的機制都在「攤平」。但同一個行程的 thread 讀寫同一批資料，攤到兩塊 LLC 以後，cache line 要在兩邊來回，攤平反而變慢。' })
.p('<code>CONFIG_SCHED_CACHE</code>（預設開）記錄每個行程在各 LLC 的執行佔比，選一個偏好的 LLC。換偏好的條件很嚴：', { cite: ['init/Kconfig', 'When enabled, the scheduler will attempt to aggregate tasks from'] })
.code({ file: FAIR, fn: 'static void task_cache_work(struct callback_head *work)', from: 'if (m_a_occ > (2 * curr_m_a_occ)) {', to: 'WRITE_ONCE(grp->cpu, m_a_cpu);', title: 'task_cache_work()（節錄）', focus: { t: 'if (m_a_occ > (2 * curr_m_a_occ)) {' } })
.p('新的 LLC 佔比要超過目前的兩倍才換，註解說是為了穩定偏好、減少搬移。之後 load balance 用它多一種 group（<code>group_llc_balance</code>），並在 <code>can_migrate_task()</code> 擋掉讓 task 離開偏好 LLC 的搬移。目標 LLC 太滿時，偏好讓位給一般平衡。', { cite: [FAIR, 'Avoid switching sched_cache_grp->cpu too fast.'] })
.p('只有硬體有多個 LLC 時，這套才打開。用 static key 控制，單一 LLC 的機器上幾乎沒有額外成本。', { cite: [TOPO, 'static void sched_cache_set(bool has_multi_llcs)'] })
.conclude('<b>手法：最佳化只在硬體條件成立時啟用</b>（static key），而且一定留退路回到一般行為。',
  { proof: 'GDB：<code>-smp 4</code> 時 <code>sched_cache_active=0</code>；兩 socket 兩 NUMA node 時是 1。' })

.verify('<p>三個量測。<code>verify/run.sh ch07-lb-b1</code> 停在開機後第一次平衡和第一次搬移：</p><pre>ch07 sched_balance_rq: domain=MC span_weight=4, this_cpu == current cpu: 1\nch07 detach_task: p-&gt;on_cpu=0, dst != src: 1, dst allowed: 1</pre><p><code>verify/run.sh ch07-numa-b1</code>：</p><pre>ch07 cpu0 domain name=MC span_weight=2 serialize=0\nch07 cpu0 domain name=NUMA span_weight=4 serialize=1\nch07 sched_cache_present=1 sched_cache_active=1</pre><p>lab 的 <code>spread</code>（某一次開機，每顆落在哪每次不同）：</p><pre>pinned to cpu0:        task0:cpu0 task1:cpu0 task2:cpu0 task3:cpu0\naffinity widened:      task0:cpu0 task1:cpu0 task2:cpu0 task3:cpu0\n500 ms later:          task0:cpu3 task1:cpu0 task2:cpu2 task3:cpu1</pre><p>對照總目標：放寬 affinity 本身不搬任何人（第二行），之後閒著的 CPU 透過平衡把它們拉走（第三行）。某一次開機量到，第一次搬移是由一顆即將 idle 的 CPU 做的。</p>')
.emit();
