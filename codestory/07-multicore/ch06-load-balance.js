'use strict';
const { P, series, r, CORE, FAIR } = require('./common.js');
const TOPO = 'kernel/sched/topology.c';
const SBR = 'static int sched_balance_rq(int this_cpu, struct rq *this_rq,';
const T = (x, y, label, o) => ({ shape: 'text', x, y, label, size: 14, ...o }), L = { anchor: 'start' };
const cpu = (n, tone) => ({ shape: 'box', x: 38 + n * 40 + (n > 1 ? 8 : 0) + (n > 3 ? 18 : 0) + (n > 5 ? 8 : 0), y: 104, w: 34, h: 36, label: String(n), ...(tone && { tone }) });
const LAYERS = { type: 'tree', id: 'layers', title: '範圍一圈比一圈大，每圈比的是裡面的小組',
  alt: '八顆 CPU 的巢狀範圍。SMT 包 CPU0 和 1，MC 包 0 到 3，NUMA 包 0 到 7。每一層比較的是裡面的兩個小組：SMT 比 0 和 1，MC 比 0–1 和 2–3，NUMA 比 0–3 和 4–7',
  width: 390, height: 262,
  legend: '示意機器：2 個 node，每個 2 顆核心、每顆核心 2 個 thread；不是實測的 QEMU 配置。間隔是起始值，實際以 tick 為單位進位；CPU 忙的時候再乘 16。',
  items: {
    numa: { shape: 'box', x: 195, y: 83, w: 382, h: 154, tone: 'accent' },
    mc: { shape: 'box', x: 102, y: 90, w: 180, h: 124, tone: 'accent' }, mc2: { shape: 'box', x: 289, y: 90, w: 178, h: 124 },
    smt: { shape: 'box', x: 58, y: 96, w: 82, h: 92, tone: 'accent' }, smt2: { shape: 'box', x: 146, y: 96, w: 82, h: 92 },
    ln: T(12, 17, 'NUMA：全部 8 顆', L), lm: T(18, 40, 'MC：0–3', L), ls: T(24, 64, 'SMT：0–1', L),
    lm2: T(206, 40, '另一個 node', L), ls2: T(110, 64, '另一顆核心', L),
    c0: cpu(0, 'accent'), c1: cpu(1), c2: cpu(2), c3: cpu(3), c4: cpu(4), c5: cpu(5), c6: cpu(6), c7: cpu(7),
    h1: T(10, 182, '哪一層', L), h2: T(90, 182, '哪兩個小組在比', L), h3: T(270, 182, '多久比一次', L),
    a1: T(10, 204, 'SMT', L), a2: T(90, 204, '0 和 1', L), a3: T(270, 204, '2 ms', L),
    b1: T(10, 226, 'MC', L), b2: T(90, 226, '0–1 和 2–3', L), b3: T(270, 226, '4 ms', L),
    d1: T(10, 248, 'NUMA', L), d2: T(90, 248, '0–3 和 4–7', L), d3: T(270, 248, '8 ms', L) },
  edges: {} };
const bar = (x, y, w, label, tone) => ({ shape: 'bar', x, y, w, h: 26, label, ...(tone && { tone }) });
const MIG = { type: 'timeline', id: 'mig', title: '兩把鎖不重疊，中間靠「搬移中」擋人',
  alt: '時間軸：拉的人先拿來源 rq 的鎖，放掉後才拿目標 rq 的鎖。task 的 on_rq 從第一把鎖中間變成搬移中，到第二把鎖中間才變回 1。中間來的人先等標記，再等目標 rq 的鎖',
  width: 390, height: 238,
  legend: '示意，不按比例。只畫一個 task；實際上先把一批都摘下，再換鎖一起掛上。',
  items: {
    v1: { shape: 'vline', x: 152, y: 128, h: 190 }, v2: { shape: 'vline', x: 238, y: 128, h: 190 },
    g: T(195, 20, '一把鎖都沒拿'),
    l1: T(12, 52, '拉的人拿著的鎖', L), k1: bar(12, 78, 140, '來源 rq 的鎖', 'accent'), k2: bar(238, 78, 140, '目標 rq 的鎖', 'accent'),
    l2: T(12, 116, 'on_rq', L), q1: bar(12, 142, 70, '1', 'ok'), m: bar(82, 142, 226, '2（搬移中）', 'warn'), q2: bar(308, 142, 70, '1', 'ok'),
    l3: T(12, 180, '這時想改它的人', L), w1: bar(172, 206, 136, '等標記消失'), w2: bar(308, 206, 70, '再等鎖') },
  edges: {}, hot: ['m'] };
const ACTIVE = { type: 'anim', id: 'active', title: '正在跑的拉不走，要請那顆 CPU 自己放下它',
  alt: 'CPU1 拉不走 CPU0 上正在跑的 T，連續失敗後請 CPU0 的 stopper 佔住 CPU0，T 變成排隊，再被摘下掛到 CPU1',
  width: 390, height: 300,
  legend: '情境是舉例：MC 層，每次來拉時剛好都是 T 在跑。閒置前那種平衡（new idle）的失敗不計次數。程式碼節錄自四個函式。',
  code: { cite: 'kernel/sched/fair.c', lines: [
    'if (task_on_cpu(env->src_rq, p) ||', '(sd->nr_balance_failed > sd->cache_nice_tries+2))', 'busiest->push_cpu = this_cpu;', 'stop_one_cpu_nowait(cpu_of(busiest),', 'p = detach_one_task(&env);', 'attach_one_task(target_rq, p);' ] },
  items: {
    f0: { shape: 'box', x: 100, y: 137, w: 176, h: 206 }, f1: { shape: 'box', x: 290, y: 137, w: 176, h: 206 },
    n0: T(100, 18, 'CPU0（忙）'), n1: T(290, 18, 'CPU1（閒）'),
    r0: T(20, 48, '正在跑', L), r1: T(210, 48, '正在跑', L), q0: T(20, 124, '排隊', L), q1: T(340, 124, '排隊', L),
    idle: { shape: 'box', x: 290, y: 86, w: 140, h: 44, label: '沒事做', tone: 'mute' },
    p: { shape: 'box', x: 100, y: 212, w: 140, h: 44, label: 'P', sub: '只准在 CPU0' },
    t: { shape: 'box', x: 100, y: 86, w: 140, h: 44, label: 'T', sub: '可以去 CPU1', tone: 'accent' },
    s: { shape: 'box', x: 100, y: 160, w: 140, h: 44, label: 'stopper', sub: '優先權最高', tone: 'warn' },
    n: T(290, 214, '失敗次數：0', { size: 15 }) },
  edges: { pull: { from: 'idle', to: 't', dashed: true }, ask: { from: 'idle', to: 's' } },
  hidden: ['s', 'pull', 'ask'],
  steps: [
    { say: 'CPU0 正在跑 T。P 在排隊，但它只准在 CPU0 跑。CPU1 閒著。', hot: ['t', 'p'] },
    { say: 'CPU1 來拉。P 不准過來，T 正在跑，兩個都拿不走。失敗次數變成 1。', line: 0, show: ['pull'], set: { n: { label: '失敗次數：1' } }, hot: ['pull', 'n'] },
    { say: '後來又失敗三次。MC 層的門檻是 1 + 2 = 3，第 4 次就超過了。', line: 1, set: { n: { label: '失敗次數：4' } }, hot: ['n'] },
    { say: 'CPU1 改請 CPU0 自己動手：記下要推給 CPU1，在 CPU0 排一個 stopper 工作。', line: 3, hide: ['pull'], show: ['s', 'ask'], hot: ['s', 'ask'] },
    { say: 'stopper 優先權最高，馬上佔住 CPU0。T 被擠下來，從「正在跑」變成「排隊」。', hide: ['ask'], set: { s: { y: 86 }, t: { y: 160 } }, hot: ['s', 't'] },
    { say: 'T 沒在跑，就搬得動了。stopper 把 T 從 CPU0 的隊伍摘下，失敗次數歸零。', line: 4, set: { t: { x: 195, y: 270, sub: '搬移中' }, n: { label: '失敗次數：0' } }, hot: ['t'] },
    { say: 'stopper 放掉 CPU0 的 rq 鎖，再拿 CPU1 的，把 T 掛進 CPU1 的隊伍。', line: 5, set: { t: { x: 290, y: 160, sub: '在 CPU1 排隊' } }, hot: ['t'] },
    { say: 'stopper 做完就讓開。CPU0 改跑 P，CPU1 跑 T，兩顆都有事做。', hide: ['s', 'idle'], set: { p: { y: 86 }, t: { y: 86, sub: '搬過來了' }, n1: { label: 'CPU1' }, n0: { label: 'CPU0' } }, hot: ['p', 't'] } ] };

P.chapter({ series, n: 6 })
.recall('上回說到：每條 <code>cfs_rq</code> 有 <code>load_avg</code>、<code>util_avg</code>、<code>runnable_avg</code>。喚醒時的放置只看附近。時間一久還是會不平衡，需要有人主動搬。')

.section('把硬體拓撲變成幾層平衡範圍', {
  goal: '每顆 CPU 有一串由小到大的範圍，越裡面搬移越便宜。',
  problem: '課本把所有 CPU 看成一樣。實際上，兩個 SMT thread 共用整顆核心；同 LLC 的 CPU 之間搬 task 只丟 L1/L2；跨 NUMA node 搬，之後每次記憶體存取都變遠。一個門檻套用全部，不是搬太兇就是搬不動。' })
.p('架構層提供「哪些 CPU 跟我共享什麼」，排程器照這張表一層層建 <code>sched_domain</code>：')
.code({ file: TOPO, fn: 'static struct sched_domain_topology_level default_topology[] = {', focus: { s: 'SDTL_INIT(tl_smt_mask, cpu_smt_flags, SMT),', c: 'SDTL_INIT(tl_cls_mask, cpu_cluster_flags, CLS),', m: 'SDTL_INIT(tl_mc_mask, cpu_core_flags, MC),', p: 'SDTL_INIT(tl_pkg_mask, NULL, PKG),' } })
.p('四層由下往上：SMT、CLS（共享 L2 或 LLC tag 的 cluster）、MC（共享 LLC）、PKG。NUMA 層另外依節點距離加上去。每層的旗標再換算成行為：')
.code({ file: TOPO, fn: 'sd_init(struct sched_domain_topology_level *tl,', from: 'if (sd->flags & SD_SHARE_CPUCAPACITY) {', to: 'sd->flags |= SD_SERIALIZE;', title: 'sd_init()（節錄）',
  focus: { a: 'sd->imbalance_pct = 110;', b: 'sd->imbalance_pct = 117;', n: 'sd->cache_nice_tries = 2;', se: 'sd->flags |= SD_SERIALIZE;' } })
.p('SMT 層門檻低（110）、<code>cache_nice_tries=0</code>：搬了沒損失。NUMA 層不願意搬熱的 task（2 次），而且 <code>SD_SERIALIZE</code> 讓整個系統同時只有一個人在做跨 node 平衡。')
.p('下圖從 CPU0 往外看。先找藍框，再看每一層拿哪兩個小組來比。')
.fig(LAYERS)
.p('小組（<code>sched_group</code>）通常就是下一層的範圍，不是單顆 CPU。越外圈看得越少，也越不願意搬：失敗次數要超過 <code>cache_nice_tries</code>（MC 是 1，NUMA 是 2），才搬 cache 還熱的 task（第 4 節）。')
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
.p('沒有任何 CPU 超載，或這顆平均閒置的時間比平衡本身的成本還短，就不做。過了這兩關，每一層還會隨機略過：以前拉成功的比例越低、呼叫越頻繁，越常略過（<code>NI_RANDOM</code>，預設開）。拉到 fair task 時，<code>pick_task_fair()</code> 自己再挑一次。如果放鎖期間來了其他類別的 task，它回傳 <code>RETRY_TASK</code>，由 <code>__pick_next_task()</code> 從最高類別重新挑。', { cite: [[FAIR, 'if (sched_feat(NI_RANDOM) && sd->newidle_ratio < 1024) {'], [FAIR, 'new_tasks = sched_balance_newidle(rq, rf);'], [CORE, 'if (unlikely(p == RETRY_TASK))', 6252]] })
.p('<b>nohz idle</b>：停了 tick 的 CPU 不會自己平衡。忙的 CPU 在 <code>nohz_balancer_kick()</code> 發現需要時，挑一顆 idle CPU 送 IPI，由它替所有停 tick 的 CPU 做。', { cite: [FAIR, 'smp_call_function_single_async(ilb_cpu, &cpu_rq(ilb_cpu)->nohz_csd);'] })
.conclude('<b>手法：讓有空的人做事，並用自己量到的成本決定值不值得做。</b>',
  { proof: '某一次開機用 GDB 量到，第一次真正搬移時的 <code>env-&gt;idle</code> 是 2（<code>CPU_NEWLY_IDLE</code>）。' })

.section('每一層只讓一顆 CPU 出手', {
  goal: '同一個 group 裡的 CPU 不會同時做同一件平衡工作。',
  problem: '8 顆 CPU 的群組，tick 到期時 8 顆都去掃全域統計、搶同一條最忙的 rq 鎖，7 份是浪費。' })
.code({ file: FAIR, fn: 'static int should_we_balance(struct lb_env *env)', from: 'if (env->idle == CPU_NEWLY_IDLE) {', to: 'if (!idle_cpu(cpu))', title: 'should_we_balance()（節錄）',
  focus: { n: 'if (env->idle == CPU_NEWLY_IDLE) {', p: 'if (env->dst_rq->nr_running > 0 || env->dst_rq->ttwu_pending)', i: 'if (!idle_cpu(cpu))' } })
.p('new idle 一律放行（它自己要工作），但如果已經有 task 進來就放棄，不耽誤喚醒。其他情況：group 裡第一顆 idle 的 CPU 出手，都忙就由第一顆代表。有 SMT 時，比 SMT 高的層優先選整顆核心都閒的那顆。不是我就回傳 0，上層也不用看了（<code>continue_balancing = 0</code>）。', { cite: [FAIR, 'return group_balance_cpu(sg) == env->dst_cpu;'] })
.conclude('<b>手法：用每顆 CPU 都能獨立算出同樣結果的規則選代表</b>，不需要鎖或訊息。',
  { proof: '未確認：可用 ftrace function filter 看各 CPU 進 <code>sched_balance_find_src_group</code> 的次數。' })

.section('找出該拉誰、能不能拉', {
  goal: '選出最值得減輕的 group 和 rq，並挑掉搬了反而虧的 task。',
  problem: '「比較忙」有很多種：真的超載、有 task 放不進小核、affinity 造成的歪、SMT 上擠在一起。用單一個數字比，會搬錯東西。' })
.p('每個 group 先被分類，順序就是嚴重程度：')
.code({ file: FAIR, fn: 'group_type group_classify(unsigned int imbalance_pct,', focus: { o: 'return group_overloaded;', i: 'return group_imbalanced;', m: 'return group_misfit_task;', s: 'return group_has_spare;' } })
.p('超載的定義不是「task 比 CPU 多」而已：還要 <code>util</code> 或 <code>runnable</code> 超過 capacity 的門檻。分類再決定這次搬什麼單位（<code>migration_type</code>）：load、util、task 個數、放不進小核的 task，或想去某個 LLC 的 task。<code>imbalance</code> 是用這個單位算的份量，搬一個就扣一次，扣完就停。', { cite: [FAIR, 'enum migration_type {'] })
.p('找到最忙的 group 和其中最忙的 rq 後，逐個檢查 task。節錄之前有兩個和 Ch6 有關的檢查：延後出隊的 task 只有在搬 load 時才搬；到了目標 CPU 會不合格的 task，在這一層還沒有失敗紀錄時先不搬。', { cite: [[FAIR, 'if ((p->se.sched_delayed) && (env->migration_type != migrate_load))'], [FAIR, 'task_is_ineligible_on_dst_cpu(p, env->dst_cpu))']] })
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
.p('看兩條虛線之間：兩把鎖都沒人拿時，是什麼在擋別人。')
.fig(MIG)
.p('中間那段 task 不在任何隊伍上，靠 <code>TASK_ON_RQ_MIGRATING</code> 讓 <code>task_rq_lock()</code> 的人等它。<code>new idle</code> 時在可搶佔的 kernel 上拉到一個就停，縮短關中斷的時間。', { cite: [FAIR, 'NEWIDLE balancing is a source of latency'] })
.p('等的人拿到鎖以後，會再比一次 task 在哪條隊伍（第 1 回）。')
.p('搬不動時，<code>need_active_balance()</code> 決定要不要改用 stopper thread。一種是要搬的是 task 個數，而且失敗次數超過 <code>cache_nice_tries + 2</code>；另外幾種不必等失敗累積：要換到優先的 CPU（asym packing）、來源 CPU 能力下降、task 放不進小核（misfit）、要搬到偏好的 LLC。有開 cache 感知排程時，如果搬走會破壞 LLC 偏好，會先被否決（asym packing 除外）。做法是：在忙的 CPU 上排一個最高優先權的工作，它一跑起來，原本在跑的 task 就自然變成「沒在跑」，再推給閒的那顆。')
.code({ file: FAIR, fn: SBR, from: 'busiest->active_balance = 1;', to: '&busiest->active_balance_work);', title: 'sched_balance_rq()（節錄：active balance）',
  focus: { f: 'busiest->active_balance = 1;', s: 'stop_one_cpu_nowait(cpu_of(busiest),' } })
.p('看 T 的位置：它從「正在跑」變成「排隊」以後，才搬得走。')
.fig(ACTIVE)
.p('CPU1 從頭到尾沒有碰正在跑的 T。讓 T 停下來的是 CPU0 自己的 stopper。')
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
