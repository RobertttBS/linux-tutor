'use strict';
const { P, series, r, CORE, FAIR } = require('./common.js');
const SIS = 'static int select_idle_sibling(struct task_struct *p, int prev, int target)';
const SEL = 'select_task_rq_fair(struct task_struct *p, int prev_cpu, int wake_flags)';

const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, ...o }), LEFT = { anchor: 'start' }, S14 = { size: 14 };
const cpu = (n, x, y, sub, tone = 'plain') => ({ shape: 'box', x, y, w: 80, h: 48, label: 'CPU' + n, sub, tone });
const PICK = { type: 'anim', id: 'pick', title: '先選一邊，再依序試那一邊的幾顆，碰到閒的就停',
  alt: 'CPU0 要叫醒上次在 CPU5 跑的 T。選了 CPU5 這一邊後，依序試 CPU5、CPU4、CPU6，都忙，最後選中閒著的 CPU7。另一邊的 CPU2 也閒，但沒有被檢查', width: 390, height: 346,
  legend: '情境是舉例：沒有 SMT，T 可以去任何 CPU，掃描上限夠看兩顆。省略「試 prev」（這次它就是起點）和 per-CPU kthread 的特例。橘色是試過、忙。程式碼節錄自三個函式。',
  code: { cite: 'kernel/sched/fair.c', lines: ['new_cpu = wake_affine(tmp, p, cpu, prev_cpu, sync);', 'if (choose_idle_cpu(target, p) &&', 'choose_idle_cpu(recent_used_cpu, p) &&', 'for_each_cpu_wrap(cpu, cpus, target + 1) {', 'idle_cpu = __select_idle_cpu(cpu, p);'] },
  items: {
    fa: { shape: 'box', x: 195, y: 78, w: 374, h: 92 }, fb: { shape: 'box', x: 195, y: 218, w: 374, h: 116 },
    la: T(8, 16, 'LLC A：這 4 顆共用一塊 cache', LEFT), lb: T(8, 144, 'LLC B：這 4 顆共用另一塊 cache', LEFT),
    c0: cpu(0, 60, 66, '忙', 'accent'), c1: cpu(1, 150, 66, '忙'), c2: cpu(2, 240, 66, '閒', 'ok'), c3: cpu(3, 330, 66, '忙'),
    w: T(60, 106, '喚醒者', S14),
    p: T(150, 174, '上次在這', S14), u: T(60, 174, '更早在這', S14),
    c4: cpu(4, 60, 212, '忙'), c5: cpu(5, 150, 212, '忙', 'accent'), c6: cpu(6, 240, 212, '忙'), c7: cpu(7, 330, 212, '閒', 'ok'),
    n5: T(150, 254, '① 起點', S14), n4: T(60, 254, '② 用過的', S14), n6: T(240, 254, '③ 掃描', S14), n7: T(330, 254, '④ 掃描', S14),
    t: { shape: 'box', x: 195, y: 316, w: 130, h: 40, label: 'T：要去哪？', tone: 'black' },
  }, edges: {}, hidden: ['n4', 'n5', 'n6', 'n7'],
  steps: [
    { say: 'T 上次在 CPU5 跑，現在 CPU0 要叫醒它。8 顆裡只有 CPU2 和 CPU7 閒著。', hot: ['c0', 'c5'] },
    { say: '先選一邊。CPU0 和 CPU5 都忙，所以比負載；這次 CPU5 勝出，成為起點。LLC A 從這裡起不再看。', line: 0, hot: ['c5'],
      set: { c0: { tone: 'mute' }, c1: { tone: 'mute' }, c2: { tone: 'mute' }, c3: { tone: 'mute' }, fa: { tone: 'mute' } } },
    { say: '第一個試起點 CPU5 自己：忙，換下一個。', line: 1, show: ['n5'], set: { c5: { tone: 'warn' } }, hot: ['c5'] },
    { say: '再試 T 更早用過的 CPU4，它可能也留著 T 的資料：忙。', line: 2, show: ['n4'], set: { c4: { tone: 'warn' } }, hot: ['c4'] },
    { say: '便宜的候選試完了，開始掃描 LLC B。從起點的下一顆 CPU6 看起：忙。', line: 3, show: ['n6'], set: { c6: { tone: 'warn' } }, hot: ['c6'] },
    { say: '再下一顆是 CPU7：閒。立刻停止掃描，T 就去 CPU7。', line: 4, show: ['n7'], set: { t: { x: 317, label: 'T：去 CPU7', tone: 'ok' } }, hot: ['c7', 't'] },
    { say: 'CPU2 其實也閒著，但它在 LLC A。從頭到尾沒有人檢查過它。', hot: ['c2'] } ] };
// 長度 = (數值 - 80) × 8，左端 x = 96
const BIAS = { type: 'timeline', id: 'bias', title: '重一點也能贏：108% 乘在對手那邊', alt: '喚醒者這顆負載 105，上次那顆 100，原本喚醒者較重。上次那顆乘 108% 變成 108，喚醒者的 105 反而較小，所以選喚醒者', width: 390, height: 312,
  legend: '數字是舉例，橫軸從 80 開始，不是 0。喚醒者這顆已加上這個 task 的負載，上次那顆已扣掉。假設兩顆 capacity 相同。',
  items: {
    ax: { shape: 'vline', x: 96, y: 79, h: 92 }, ax2: { shape: 'vline', x: 96, y: 226, h: 108 }, a0: T(96, 296, '80', S14),
    h1: T(8, 16, '實際負載：喚醒者這顆比較重', LEFT),
    n1: T(8, 46, '喚醒者', LEFT), s1: T(8, 65, 'this', { ...LEFT, ...S14 }), t1: { shape: 'bar', x: 96, y: 55, w: 200, h: 28 }, v1: T(304, 55, '105', LEFT),
    n2: T(8, 94, '上次那顆', LEFT), s2: T(8, 113, 'prev', { ...LEFT, ...S14 }), p1: { shape: 'bar', x: 96, y: 103, w: 160, h: 28 }, v2: T(264, 103, '100', LEFT),
    h2: T(8, 158, '乘上偏壓再比：喚醒者這顆變成比較輕', LEFT),
    n3: T(8, 188, '喚醒者', LEFT), s3: T(8, 207, 'this', { ...LEFT, ...S14 }), t2: { shape: 'bar', x: 96, y: 197, w: 200, h: 28, tone: 'ok', label: '105 × 100%，選它' }, v3: T(304, 197, '= 105', LEFT),
    n4: T(8, 236, '上次那顆', LEFT), s4: T(8, 255, 'prev', { ...LEFT, ...S14 }), p2: { shape: 'bar', x: 96, y: 245, w: 224, h: 28, tone: 'warn', label: '100 × 108%' }, v4: T(328, 245, '= 108', LEFT),
  }, edges: {}, hot: ['t2'] };

P.chapter({ series, n: 3 })
.recall('上回說到：<code>try_to_wake_up()</code> 把 task 標成 <code>TASK_WAKING</code>，它不在任何隊伍上。下一步是 <code>select_task_rq()</code> 挑 CPU。這一回只看挑選。')

.section('先排除不准去的 CPU', {
  goal: '不管排程類別怎麼挑，最後的 CPU 一定在 task 允許的範圍內。',
  problem: 'task 可能被 <code>sched_setaffinity()</code>、cpuset 或 <code>migrate_disable()</code> 限制。每個排程類別各自檢查一次，很容易漏。CPU 熱拔除時，允許的範圍還可能整個是空的。' })
.p('共同的外層在 <code>core.c</code>：')
.code({ file: CORE, fn: 'int select_task_rq(struct task_struct *p, int cpu, int *wake_flags)',
  focus: { lk: 'lockdep_assert_held(&p->pi_lock);', one: 'if (p->nr_cpus_allowed > 1 && !is_migration_disabled(p)) {', cls: 'cpu = p->sched_class->select_task_rq(p, cpu, *wake_flags);', any: 'cpu = cpumask_any(p->cpus_ptr);', fb: 'cpu = select_fallback_rq(task_cpu(p), p);' } })
.p('只能在一顆 CPU 上跑的 task 根本不問排程類別。挑完再檢查一次 <code>is_cpu_allowed()</code>，不合格就走 fallback。這讓類別的實作可以偷懶回傳任何候選。')
.p('fallback 一層層放寬：同一個 NUMA node、任何允許且 online 的 CPU、放寬 cpuset、最後強制改 affinity。最後兩步會改掉使用者的設定，user process 會在 dmesg 看到 <code>no longer affine to cpu</code>。', { cite: [CORE, 'process %d (%s) no longer affine to cpu%d'] })
.conclude('<b>手法：通用的限制放在呼叫 callback 的外層檢查</b>，callback 只管偏好。',
  { proof: '驗收的 GDB 對三次喚醒檢查回傳的 CPU 都在 <code>p-&gt;cpus_ptr</code> 裡（值為 1）。' })

.section('在喚醒者和原位之間選一邊', {
  goal: '決定搜尋的起點：叫人的那顆 CPU，或 task 上次跑的那顆。',
  problem: '兩邊各有道理。task 上次那顆可能還留著它的 cache 內容；喚醒者那顆有剛寫好、等它去讀的資料。如果每次都拉到喚醒者身邊，一個叫很多人的 server thread 會把所有 worker 吸到同一塊 cache。' })
.p('先擋掉「一叫多」的關係。每個 task 記自己換過幾次喚醒對象（<code>wakee_flips</code>，每秒折半）：')
.code({ file: FAIR, fn: 'static void record_wakee(struct task_struct *p)', focus: { d: 'current->wakee_flips >>= 1;', n: 'if (current->last_wakee != p) {', c: 'current->wakee_flips++;' } })
.p('只有「這次叫的人跟上次不同」才加一。固定跟一個對象乒乓的 pipe 兩端，數字停在很小；一個輪流叫幾十個 worker 的 dispatcher，數字一直長。折半讓很久以前的行為失效。注意它寫在 <code>current</code> 上，不需要鎖。')
.code({ file: FAIR, fn: 'static int wake_wide(struct task_struct *p)', focus: { f: 'int factor = __this_cpu_read(sd_llc_size);', r: 'if (slave < factor || master < slave * factor)' } })
.p('<code>factor</code> 是共享 LLC 的 CPU 數。兩邊的切換次數都超過它、而且相差那麼多倍，就判定是一對多，不做拉近。')
.p('否則比較兩顆。第一個判斷看<b>現在</b>誰閒：')
.code({ file: FAIR, fn: 'wake_affine_idle(int this_cpu, int prev_cpu, int sync)',
  focus: { a: 'if (available_idle_cpu(this_cpu) && cpus_share_cache(this_cpu, prev_cpu))', s: 'if (sync) {', p: 'if (available_idle_cpu(prev_cpu))' } })
.p('<code>this_cpu</code> 閒代表喚醒來自中斷；只在共享 cache 時，才因為它閒就直接搬，避免網卡中斷把所有 task 拖到同一個 node。不共享 cache 就跳過這條捷徑，往下用其他條件比。<code>sync</code> 是喚醒者說「我馬上要睡了」（<code>WF_SYNC</code>，pipe 寫入這類情況會帶），而且喚醒者是那條隊伍上唯一一個 task，那就讓被叫的人接手。')
.p('兩邊都沒結論時，比加權負載：')
.code({ file: FAIR, fn: 'wake_affine_weight(struct sched_domain *sd, struct task_struct *p,', from: 'this_eff_load = cpu_load(cpu_rq(this_cpu));', to: 'return this_eff_load < prev_eff_load ? this_cpu : nr_cpumask_bits;', title: 'wake_affine_weight()（節錄）',
  focus: { add: 'this_eff_load += task_load;', cap: 'this_eff_load *= capacity_of(prev_cpu);', bias: 'prev_eff_load *= 100 + (sd->imbalance_pct - 100) / 2;' } })
.p('想成：搬過來後 <code>this_cpu</code> 的負載，對比搬走後 <code>prev_cpu</code> 的負載，<code>this</code> 較小就搬。交叉乘上對方的 capacity，避免除法。注意偏壓乘在哪一邊：<code>this</code> 乘 100，<code>prev</code> 乘 108（<code>imbalance_pct</code> 117 時）。放大 <code>prev</code> 讓條件更容易成立，所以這是<b>偏向喚醒者</b>：capacity 相同時，<code>this</code> 即使比 <code>prev</code> 高出約 8% 以內，仍然把 task 拉過來。它不是「差距夠大才搬」的門檻。', { cite: [FAIR, 'prev_eff_load *= 100 + (sd->imbalance_pct - 100) / 2;'] })
.p('看下圖上下兩組：喚醒者那條的長度沒變，變長的是對手。')
.fig(BIAS)
.p('如果喚醒者這顆重到 108，就不再小於對手，搜尋的起點留在上次那顆。')
.conclude('<b>手法：在比較式裡用固定百分比偏壓表達偏好</b>：這裡偏向喚醒者那顆，換取生產者和消費者共用 cache。防止一對多把 task 全吸過來的是前面的 <code>wake_wide()</code>。',
  { proof: 'debugfs 讀到 <code>B1</code> 上 MC domain 的 <code>imbalance_pct=117</code>。' })

.section('在同一個 LLC 裡找一顆閒 CPU', {
  goal: '從起點附近挑一顆現在就閒的 CPU，先試最便宜的幾個候選。',
  problem: '起點選好了，但它可能正忙。掃整個機器太貴，而且跨 LLC 搬會丟掉 cache。所以範圍限制在共享最後一級 cache 的那群 CPU。' })
.code({ file: FAIR, fn: SIS, from: 'if (choose_idle_cpu(target, p) &&', to: 'prev_aff = prev;', title: 'select_idle_sibling()（節錄：快速候選）',
  focus: { t: { has: 'if (choose_idle_cpu(target, p) &&', refs: ['pick-c5'] }, p: { has: 'if (prev != target && cpus_share_cache(prev, target) &&', refs: ['pick-c5'] } } })
.p(`依序試：${r('pick-c5', '起點本身')}、${r('pick-c5', 'prev')}、幾個特例、${r('pick-c4', '最近用過的 CPU')}。任一個閒就結束，只讀一兩條遠端 cache line。都不行才掃描：`, { cite: [FAIR, 'if ((unsigned int)prev_aff < nr_cpumask_bits) {'] })
.code({ file: FAIR, fn: SIS, from: 'sd = rcu_dereference_all(per_cpu(sd_llc, target));', to: 'i = select_idle_cpu(p, sd, has_idle_core, target);', title: 'select_idle_sibling()（節錄：掃描）',
  focus: { llc: { has: 'sd = rcu_dereference_all(per_cpu(sd_llc, target));', refs: ['pick-lb'] }, ic: 'has_idle_core = test_idle_cores(target);', smt: 'i = select_idle_smt(p, sd, prev);' } })
.p('例外是有 cluster（LLC 內共享 L2 或 LLC tag 的一小群 CPU）的機器：prev 或最近用過的 CPU 跟起點不同 cluster 時，先記著（prev 記在 <code>prev_aff</code>），掃描找不到才用。')
.p('把兩步接起來看：先選一邊，再依序試。注意 CPU2 和 CPU7 都閒著，最後選了哪一顆。')
.fig(PICK)
.p('所以它找的不是全機最閒的 CPU，而是起點附近第一顆閒的。如果 CPU7 也忙，就回傳起點 CPU5：忙也認了，之後交給 load balance。')
.code({ file: FAIR, fn: 'static int select_idle_core(struct task_struct *p, int core, struct cpumask *cpus, int *idle_cpu)',
  focus: { it: 'for_each_cpu(cpu, cpu_smt_mask(core)) {', ret: 'return core;', rm: 'cpumask_andnot(cpus, cpus, cpu_smt_mask(core));' } })
.p('找整顆閒核心時，一次檢查它的所有 thread。全閒就回傳；不是的話把整顆核心從候選 mask 拿掉，後面不會重看。順手記下第一顆閒的 thread 當備胎（<code>idle_cpu</code>）。')
.p('SMT 機器上另有一個提示 <code>has_idle_cores</code>：有沒有整顆實體核心全閒。有的話掃描改找整顆核心，避免兩個忙 thread 擠在同一顆。這個提示由進入 idle 的 CPU 設定。', { cite: [FAIR, 'Scans the local SMT mask to see if the entire core is idle'] })
.conclude('<b>手法：由便宜到貴排好候選，命中就停</b>；附近沒有就接受忙的那顆，交給 load balance 之後補救。',
  { proof: '驗收的輸出中，兩次喚醒回到 <code>prev=cpu1</code>，一次換到別顆。' })

.section('讓掃描的成本跟收益成比例', {
  goal: 'LLC 越忙，掃描的顆數越少；滿了就不掃。',
  problem: 'LLC 有幾十顆 CPU 時，掃一遍要讀幾十條別人的 cache line。系統越忙，找到閒 CPU 的機率越低，卻剛好是喚醒最頻繁的時候。' })
.code({ file: FAIR, fn: 'static int select_idle_cpu(struct task_struct *p, struct sched_domain *sd, bool has_idle_core, int target)', from: 'if (sched_feat(SIS_UTIL) && sd->shared) {', to: 'return -1;', toNear: 8905, title: 'select_idle_cpu()（節錄）',
  focus: { nr: 'nr = READ_ONCE(sd->shared->nr_idle_scan) + 1;', z: 'if (nr == 1)' } })
.p('<code>nr_idle_scan</code> 是整個 LLC 共享的一個數字。它不在喚醒時算，而是 load balance 掃統計時順便依利用率更新；喚醒路徑只讀一次。找單顆閒 CPU 時，掃描迴圈每看一顆就 <code>--nr</code>，用完就放棄。<code>has_idle_core</code> 為真時走另一個分支，找整顆閒核心，<b>不扣 <code>nr</code></b>，可能掃完整個 mask（<code>nr_idle_scan=0</code> 的直接放棄仍然有效）。', { cite: [FAIR, 'if (--nr <= 0)', 8921] })
.conclude('<b>手法：慢路徑算好預算，快路徑只讀預算</b>。',
  { proof: '<code>/sys/kernel/debug/sched/features</code> 列出 <code>SIS_UTIL</code> 是開的。' })

.section('新的 task 才做全系統比較', {
  goal: 'fork 和 exec 時花較多時間找最閒的群組；一般喚醒走快速路徑。',
  problem: '新 fork 的 task 沒有 cache 可留，也沒有「上次的 CPU」。exec 即將丟掉整個位址空間，同樣是搬移最便宜的時候。這兩種時機值得看遠一點。' })
.p('<code>select_task_rq_fair()</code> 由下往上走 domain 樹，決定走哪條路：')
.code({ file: FAIR, fn: SEL, from: 'for_each_domain(cpu, tmp) {', to: 'return select_idle_sibling(p, prev_cpu, new_cpu);',
  focus: { wa: 'new_cpu = wake_affine(tmp, p, cpu, prev_cpu, sync);', fl: 'if (tmp->flags & sd_flag)', slow: 'new_cpu = sched_balance_find_dst_cpu(sd, p, cpu, prev_cpu, sd_flag);', fast: 'return select_idle_sibling(p, prev_cpu, new_cpu);' } })
.p('<code>sd_flag</code> 來自 <code>wake_flags</code> 的低 4 bit：<code>WF_EXEC</code>、<code>WF_FORK</code>、<code>WF_TTWU</code> 的值刻意等於對應的 <code>SD_BALANCE_*</code>。預設的 domain 開了 <code>SD_BALANCE_FORK</code>、<code>EXEC</code>，沒開 <code>WAKE</code>，所以喚醒走快速路徑，fork／exec 走 <code>sched_balance_find_dst_cpu()</code> 一層層找最閒的 group。', { cite: ['kernel/sched/topology.c', '| 0*SD_BALANCE_WAKE'] })
.aside('<p><b>非對稱 capacity 與 energy aware</b>（big.LITTLE 這類機器，<code>B1</code> 的 QEMU 沒有）。喚醒時如果系統沒有 overutilized，先呼叫 <code>find_energy_efficient_cpu()</code>，用 energy model 估每個候選的耗電增量。判斷「task 放得下這顆嗎」用 <code>fits_capacity()</code>：<code>util * 1280 &lt; capacity * 1024</code>，也就是留 20% 餘裕。<code>select_idle_sibling()</code> 在這種機器上改走 <code>select_idle_capacity()</code>。詳見 <code>Documentation/scheduler/sched-energy.rst</code>。</p>', { kind: 'deep', title: '進階（可跳過）：EAS 與 big.LITTLE' })
.aside('<p>要改放置邏輯時的觀察方法：<code>sched:sched_wakeup</code> 給出 <code>target_cpu</code>，<code>sched:sched_migrate_task</code> 給出 <code>orig_cpu</code> 和 <code>dest_cpu</code>。開 <code>CONFIG_SCHEDSTATS</code>（<code>B1</code> 沒開）以後，<code>/proc/&lt;pid&gt;/sched</code> 有 <code>nr_wakeups_affine</code>、<code>nr_migrations</code> 這類計數。改了啟發式要拿這些數字比較前後；只看跑分看不出是哪一步變了。</p>', { kind: 'note', title: '怎麼觀察放置決定' })
.conclude('<b>手法：依「現在搬移有多便宜」決定願意花多少搜尋成本。</b>',
  { proof: '未確認：EAS 路徑需要非對稱 capacity 的 device tree，這一回沒有量。' })

.verify('<p>用 QEMU 開 4 顆 CPU，跑 <code>verify/run.sh ch07-select-b1</code>：停在開機後前三次喚醒放置，檢查回傳的 CPU。某一次的完整輸出（哪個 task、哪顆 CPU 每次開機會不同）：</p><pre>wake rcu_preempt: prev=cpu1 waker=cpu2 flags=0x8 -&gt; cpu1\nwake kworker/u16:4: prev=cpu1 waker=cpu2 flags=0x18 -&gt; cpu1\nwake rcu_preempt: prev=cpu1 waker=cpu1 flags=0x8 -&gt; cpu0</pre><p><code>0x8</code> 是 <code>WF_TTWU</code>，<code>0x18</code> 多了 <code>WF_SYNC</code>。固定不變、寫進 expected 的部分是三次回傳的 CPU 都在允許範圍內。第三次喚醒者就在 <code>prev</code>（cpu1）上，所以起點只能是 cpu1；結果是 cpu0，是起點之後在同一個 LLC 裡的挑選讓它離開了 <code>prev</code>。</p>')
.next('CPU 選好了，例如 CPU1，而你現在在 CPU0。下回看 task 怎麼送過去，以及 CPU1 怎麼知道該換人。')
.emit();
