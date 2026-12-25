'use strict';
const { r, chapter } = require('./_common');
const CORE = 'kernel/sched/core.c', FAIR = 'kernel/sched/fair.c', SH = 'kernel/sched/sched.h', MC = 'mm/memcontrol.c', PC = 'mm/page_counter.c', OOM = 'mm/oom_kill.c', RUM = 'include/linux/resume_user_mode.h';

chapter(5)
.recall('<p>行程經 <code>css_set</code> 指到各控制器的狀態。CPU 控制器的狀態是 <code>task_group</code>，記憶體的是 <code>mem_cgroup</code>。這回看它們怎麼擋人。</p>')

.section('讓忙的時候按比例分 CPU', {
  goal: '兩個組都想跑時，分到的時間照 <code>cpu.weight</code> 的比例；一組閒著時，另一組可以全部用掉。',
  problem: '固定配額會浪費閒置的 CPU。需要的是「比例」。排程器已經有每個 task 的權重，群組要怎麼接上去？' })
.p('寫 <code>cpu.weight</code> 只是換一個刻度存進 <code>task_group</code>。cgroup 的預設值 100 對應排程器的 1024（nice 0 的權重）：')
.code({ file: SH, fn: 'static inline unsigned long sched_weight_from_cgroup(unsigned long cgrp_weight)', focus: { a: 'return DIV_ROUND_CLOSEST_ULL(cgrp_weight * 1024, CGROUP_WEIGHT_DFL);' } })
.p('權重怎麼沿著階層折算到每個 task，<a href="../06-scheduler/06-group-server.html">Ch6 第 6 回</a>講過，這裡不重複。要記住的是性質：權重只在<b>有競爭時</b>才看得出來。它不保證絕對量，也不設上限。')
.fig({ type: 'table', id: 'w', title: '實測：兩個忙迴圈綁在同一顆 CPU', cols: ['組', 'cpu.weight', '4 秒內 usage_usec'], rows: [ { cells: ['w100', '100', '約 0.98 秒'] }, { cells: ['w300', '300', '約 2.93 秒'], cls: 'hot' } ] })
.conclude('<b>權重是相對值</b>：比例分配，閒置的份自動讓出。', { proof: '<code>cpu</code> 項目：<code>usage_usec 979156 vs 2931529 (ratio 3.0)</code>。' })

.section('讓配額用完的那一刻只做記號', {
  goal: '<code>cpu.max</code> 超額時停下這一組，但不讓任何 task 抱著 kernel 的鎖睡死。',
  problem: '<code>cpu.max</code> 是硬上限：每個週期最多跑這麼久。額度是在記帳時發現用完的，這時 task 可能在 kernel 裡拿著 mutex 或 rwsem。把整組立刻拿下 runqueue，別的組要那把鎖的人就得等到下個週期。' })
.p('全組共用一個額度池 <code>cfs_b-&gt;runtime</code>。各 CPU 的 <code>cfs_rq</code> 一次領一小片（預設 5 ms）到 <code>runtime_remaining</code>，花完再領，避免每次記帳都搶全域鎖。')
.code({ file: FAIR, fn: 'static bool __account_cfs_rq_runtime(struct cfs_rq *cfs_rq, u64 delta_exec)', focus: { d: 'cfs_rq->runtime_remaining -= delta_exec;', ok: 'if (likely(cfs_rq->runtime_remaining > 0))', t: 'return throttle_cfs_rq(cfs_rq);' } })
.p('領不到時，<code>throttle_cfs_rq()</code> 把這個 <code>cfs_rq</code> 掛上等待清單、沿子樹加 <code>throttle_count</code>，然後<b>只是</b>對正在跑的 task 掛一個 task work：')
.code({ title: 'throttle_cfs_rq()（後半）', file: FAIR, fn: 'static bool throttle_cfs_rq(struct cfs_rq *cfs_rq)', near: 7151, from: 'list_add_tail_rcu(&cfs_rq->throttled_list,', to: 'task_throttle_setup_work(rq->donor);',
  focus: { l: 'list_add_tail_rcu(&cfs_rq->throttled_list,', w: 'walk_tg_tree_from(cfs_rq->tg, tg_throttle_down, tg_nop, (void *)rq);', s: 'cfs_rq->throttled = 1;', tw: 'task_throttle_setup_work(rq->donor);' } })
.p('同組的其他 task 不在這裡處理。它們之後被挑上 CPU 時，<code>set_next_task_fair()</code> 那條路徑發現帳上透支，才替它掛同樣的 task work。')
.p('task work 是「這個 task 下次要回使用者空間前幫我跑一下」的 callback。回使用者空間時，它手上不會有任何 kernel 鎖。')
.conclude('<b>手法：在任意位置偵測超額，在安全點執行懲罰。</b>', { proof: '<code>verify/ch23-cpu-b3</code>：<code>throttle_cfs_rq ← __account_cfs_rq_runtime</code>，懲罰稍後由 <code>throttle_cfs_rq_work ← task_work_run ← resume_user_mode_work</code> 執行。', cite: [FAIR, 'throttled context at exit to userspace is still preserved.'] })

.section('讓被節流的 task 離開 runqueue 等下一期', {
  goal: 'task 不再被挑中，下一個週期自動回來。',
  problem: '記號掛好了。執行時情況可能已經變了：額度補回來了、task 換組了。真的要拿掉時，之後怎麼找回它？' })
.code({ title: 'throttle_cfs_rq_work()（後半）', file: FAIR, fn: 'static void throttle_cfs_rq_work(struct callback_head *work)', from: 'scoped_guard(task_rq_lock, p) {', to: 'resched_curr(rq);',
  focus: { c: 'if (p->sched_class != &fair_sched_class)', n: 'if (!cfs_rq->throttle_count)', dq: { has: 'dequeue_task_fair(rq, p, DEQUEUE_SLEEP | DEQUEUE_THROTTLE);', refs: ['q'] }, lm: { has: 'list_add(&p->throttle_node, &cfs_rq->throttled_limbo_list);', refs: ['lim'] }, t: 'p->throttled = true;' } })
.p('拿到 rq lock 後<b>重新檢查</b>，不成立就當作沒事。成立才 dequeue，並放進這個 <code>cfs_rq</code> 的 limbo 清單。週期計時器補額度後，<code>distribute_cfs_runtime()</code> 解除節流，把清單上的 task 一個個 enqueue 回去。')
.fig({ type: 'flow', id: 'th', title: '一個週期裡的一個 task', nodes: [
  { id: 'q', label: '在 runqueue 上', kind: 'mem', col: 1, row: 1 }, { id: 'lim', label: 'throttled_limbo_list', sub: '不會被挑中', kind: 'mem', col: 3, row: 1 }, { id: 'tm', label: 'period timer', sub: '補 quota', kind: 'hw', col: 2, row: 2 } ],
  edges: [ { from: 'q', to: 'lim', kind: 'drop', label: '回 user 前' }, { from: 'tm', to: 'lim', kind: 'call', label: '解除節流' } ] })
.aside('<p>取捨：throttle 之後到 task 回到使用者空間之前，它仍在用 CPU，所以實際用量可能超過配額。超出的部分記成負的 <code>runtime_remaining</code>，之後的週期要先還。一個長時間不回 user 的 task（或 kthread，它永遠不回）不會被這條路徑停下。<code>task_throttle_setup_work()</code> 對 <code>PF_KTHREAD</code> 直接略過。</p>', { kind: 'note' })
.conclude('<b>手法：延後執行的動作，執行時要重新檢查前提。</b>', { proof: '<code>verify/ch23-cpu-b3</code>：解除節流時 <code>throttled=1 on_rq=0</code>。<code>cpu</code> 項目（20 ms／100 ms）：用掉約 20% 的一顆 CPU，<code>nr_periods=40 nr_throttled=40</code>。', cite: [FAIR, 'if (!cfs_rq->throttle_count)', 6920] })

.section('讓每一頁記在它所有祖先的帳上', {
  goal: '任何一層的記憶體上限都管得到底下全部，而且配置很頻繁也不塞車。',
  problem: '每次缺頁都要記帳。上限可以設在任何一層。所有 CPU 同時對同幾個原子計數做加法，cache line 會彈來彈去。' })
.p('計數器是 <code>struct page_counter</code>，每層一個，用指標串到父層。charge 沿鏈往上加，任何一層超過 <code>max</code> 就把已加的退回：')
.code({ file: PC, fn: 'bool page_counter_try_charge(struct page_counter *counter,', title: 'page_counter_try_charge()（節錄）', from: 'for (c = counter; c; c = c->parent) {', to: 'goto failed;',
  focus: { loop: 'for (c = counter; c; c = c->parent) {', add: 'new = atomic_long_add_return(nr_pages, &c->usage);', chk: 'if (new > c->max) {', sub: 'atomic_long_sub(nr_pages, &c->usage);' } })
.p('先加再檢查，省掉 CAS 迴圈。註解承認這樣偶爾會讓別人誤以為超限，誤差有界。為了不要每頁都走這條鏈，<code>try_charge_memcg()</code> 一次記 64 頁，多的存在本 CPU 的 <b>stock</b>，下次直接扣：')
.code({ title: 'try_charge_memcg()（開頭）', file: MC, fn: 'static int try_charge_memcg(struct mem_cgroup *memcg, gfp_t gfp_mask,', from: 'retry:', to: 'goto done_restock;',
  focus: { s: 'if (consume_stock(memcg, nr_pages))', c: 'if (page_counter_try_charge(&memcg->memory, batch, &counter))' } })
.p('所以 <code>memory.current</code> 包含各 CPU 預先記下、還沒用掉的部分。它跟「這組實際用的頁」可以差到每顆 CPU 幾十頁。撞到上限時先回收，回收完空位還不夠，才用 <code>drain_all_stock()</code> 把這些要回來。')
.conclude('<b>手法：階層記帳用父指標鏈，熱路徑用 per-CPU 預支。</b>代價是讀到的值有誤差。', { proof: '<code>mem</code> 項目：碰 24 MiB 後 <code>memory.current=24 MiB</code>（以 MiB 為單位看不出預支的誤差）。', cite: [PC, 'Charge speculatively to avoid an expensive CAS.'] })

.section('讓超過軟上限的人自己慢下來', {
  goal: '<code>memory.high</code> 超過時增長變慢、頁被收回，但不殺任何行程。',
  problem: '一超過就 OOM 太粗暴。需要一個煞車：讓正在製造壓力的行程付出代價。記帳發生在持鎖的各種地方，不能在那裡睡。' })
.p('記帳成功後往上看各層的 <code>high</code>。超過時只記下「欠了幾頁」並設 <code>TIF_NOTIFY_RESUME</code>：')
.code({ title: 'try_charge_memcg()（節錄：後段）', file: MC, fn: 'static int try_charge_memcg(struct mem_cgroup *memcg, gfp_t gfp_mask,', from: 'if (mem_high || swap_high) {', to: '__mem_cgroup_handle_over_high(gfp_mask);',
  focus: { n: 'current->memcg_nr_pages_over_high += batch;', f: 'set_notify_resume(current);', sync: 'if (current->memcg_nr_pages_over_high > MEMCG_CHARGE_BATCH &&', b: { has: 'gfpflags_allow_blocking(gfp_mask))', near: 2919 } } })
.p('真正的處理在回使用者空間前，和上一節的 CPU 節流是同一個出口：')
.code({ file: RUM, fn: 'static inline void resume_user_mode_work(struct pt_regs *regs)', from: 'if (unlikely(task_work_pending(current)))', to: 'mem_cgroup_handle_over_high(GFP_KERNEL);',
  skip: [['#ifdef CONFIG_KEYS_REQUEST_CACHE', '#endif']], focus: { tw: 'task_work_run();', mc: 'mem_cgroup_handle_over_high(GFP_KERNEL);' } })
.p('欠太多（超過 64 頁）而且這次配置允許睡眠時，也會當場處理一次，避免一個很長的系統呼叫超用太多。<code>__mem_cgroup_handle_over_high()</code> 先回收，回收壓不下去才睡。睡多久跟超額比例的<b>平方</b>成正比，上限 2 秒：')
.code({ file: MC, fn: 'static unsigned long calculate_high_delay(unsigned int nr_pages,', from: 'penalty_jiffies = max_overage * max_overage * HZ;', to: 'return penalty_jiffies * nr_pages / MEMCG_CHARGE_BATCH;',
  skip: [['* Factor in the task', '*/']], focus: { sq: 'penalty_jiffies = max_overage * max_overage * HZ;', sz: 'return penalty_jiffies * nr_pages / MEMCG_CHARGE_BATCH;' } })
.conclude('<b><code>memory.high</code> 是煞車，不觸發 OOM killer。</b>超出很多時行程幾乎停住，但仍在前進。', { proof: '<code>mem</code> 項目：同樣碰 24 MiB（沒有 swap，收不掉），沒設上限 32 ms，<code>high=16M</code> 時 8195 ms（QEMU 的時間只看量級），<code>high=85 oom=0</code>。', cite: ['Documentation/admin-guide/cgroup-v2.rst', 'Going over the high limit never invokes the OOM killer'] })

.section('讓超過硬上限的配置在組內解決', {
  goal: '<code>memory.max</code> 永遠不被一般配置突破：先回收，不行就在這一組裡殺。',
  problem: 'charge 失敗了。回收可能有用（page cache），可能沒用（沒有 swap 的匿名頁）。也可能只是 stock 佔著。多快放棄算太快，多久不放棄算卡死？' })
.p('<code>try_charge_memcg()</code> 的失敗路徑是一串由便宜到昂貴的嘗試。回收的範圍是撞到上限的那一層（<code>mem_over_limit</code>），不是整台機器：')
.code({ title: 'try_charge_memcg()（超限後）', file: MC, fn: 'static int try_charge_memcg(struct mem_cgroup *memcg, gfp_t gfp_mask,', from: 'nr_reclaimed = try_to_free_mem_cgroup_pages(mem_over_limit, nr_pages,', to: 'goto retry;', toNear: 2810,
  skip: [['* Even though the limit is exceeded', '*/'], ['* Only for regular pages', '*/']], focus: { rc: 'nr_reclaimed = try_to_free_mem_cgroup_pages(mem_over_limit, nr_pages,', m: 'if (mem_cgroup_margin(mem_over_limit) >= nr_pages)', d: 'drain_all_stock(mem_over_limit);', n: 'if (nr_retries--)' } })
.p('重試次數是 16。用完了才呼叫 memcg OOM；殺到人之後次數重設，再試。不能睡的配置（沒有 <code>__GFP_DIRECT_RECLAIM</code>）根本走不到這裡，直接失敗；帶 <code>__GFP_NOFAIL</code> 或 <code>__GFP_HIGH</code> 的會<b>超額記帳</b>（<code>force:</code>），所以「永遠不超過」是對一般配置說的。')
.p('回收怎麼挑頁見 <a href="../13-reclaim/03-reclaim-triggers.html">Ch13</a>。逐步走一次整條路徑在 <a href="../../codeviz/23-cgroup-namespace/charge.html">圖解頁</a>。')
.fig({ type: 'table', id: 'mx', title: '同樣 max=16M，超額的內容不同', cols: ['超額的是什麼', 'memory.events', '結果'], rows: [
  { cells: ['讀 64 MiB 的檔案（page cache）', '<code>max=49 oom=0</code>', '讀完，<code>current=14 MiB</code>'], cls: 'ok' },
  { cells: ['碰 24 MiB 匿名頁，沒有 swap', '<code>max=36 oom=1 oom_kill=1</code>', '<code>SIGKILL</code>'], cls: 'bad' } ] })
.conclude('<b>「超過 max」本身不是錯誤</b>：收得掉就只是慢一點，收不掉才 OOM。', { proof: '<code>verify/ch23-mem-b3</code>：第一次回收時 <code>usage=4096 max=4096</code>（頁），進 OOM 前回收超過 16 次。', cite: [MC, 'keep retrying as long as the memcg oom killer is able to make'] })

.section('讓 OOM 只在出事的那一組裡挑人', {
  goal: '一個容器吃爆自己的上限，不會害到別的容器。',
  problem: 'Ch13 的 OOM killer 掃整台機器。cgroup 超限時別的組是無辜的。另外，一個服務常常由好幾個行程組成，只殺一個會留下半死的狀態。' })
.p('<code>struct oom_control</code> 帶著 <code>memcg</code> 時，掃描只走這棵子樹：')
.code({ file: OOM, fn: 'static void select_bad_process(struct oom_control *oc)', focus: { m: 'mem_cgroup_scan_tasks(oc->memcg, oom_evaluate_task, oc);', all: 'for_each_process(p)' } })
.p('分數是 RSS 加 swap 加 page table 的頁數，再用 <code>oom_score_adj</code> 調整（基準是這次的 <code>totalpages</code>，memcg OOM 時取自上限）。選定之後看 <code>memory.oom.group</code>：')
.code({ title: 'oom_kill_process()（後半）', file: OOM, fn: 'static void oom_kill_process(struct oom_control *oc, const char *message)', from: 'oom_group = mem_cgroup_get_oom_group(victim, oc->memcg);', to: 'mem_cgroup_put(oom_group);',
  focus: { g: 'oom_group = mem_cgroup_get_oom_group(victim, oc->memcg);', v: '__oom_kill_process(victim, message);', all: 'mem_cgroup_scan_tasks(oom_group, oom_kill_memcg_member,' } })
.p('整組一起殺時，<code>oom_score_adj</code> 是 -1000 的行程仍然放過。')
.aside('<p>讀 <code>memory.events</code> 時注意 <code>oom_kill</code> 數的是「呼叫了幾次 kill」。開了 <code>oom.group</code> 之後，第一個受害者在整組掃描時又被算一次：下面實測兩個行程，計數是 3。</p>', { kind: 'warn' })
.conclude('<b>手法：讓故障範圍跟資源範圍一致</b>，並讓使用者宣告「這幾個要一起死」。', { proof: '<code>mem</code> 項目的 <code>grp</code>：旁邊只在 <code>pause()</code> 的行程 <code>exit=137</code>，<code>oom_kill=3 oom_group_kill=1</code>。<code>verify/ch23-mem-b3</code>：<code>memcg=max totalpages=4096</code>。', cite: [OOM, 'static int oom_kill_memcg_member(struct task_struct *task, void *message)'] })

.verify('<p><code>apps/ch23-lab/run.sh cpu mem</code>：</p><pre>cpu.weight 100 vs 300 on one CPU: usage_usec 979156 vs 2931529 (ratio 3.0)\ncpu.max 20000/100000: used 20% of one CPU\ncpu.stat nr_periods=40 nr_throttled=40 throttled_usec=3082942\nfree: exit=0, 32 ms\nhigh: exit=0, 8195 ms\nmax: exit=137 (SIGKILL), 51 ms\nfile: read 64 MiB, memory.current=14 MiB</pre><p>時間和用量是 QEMU 的數字，只看相對關係。</p>')
.next('看得到什麼、能用多少都有了。最後一回把它們和 rootfs、seccomp 組成一個容器。')
.emit();
