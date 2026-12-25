'use strict';
const { P, series, r, TREE, TREEH, PLUG } = require('./common.js');

P.chapter({ series, n: 3 })
.recall('上回說到：每顆 CPU 經過 quiescent state 時只改自己的旗標。寫者用序號 <code>gp_seq</code> 記下「要等到哪一個寬限期結束」。中間缺一段：誰開始寬限期、誰收齊所有 CPU 的旗標。')
.section('回報時不讓所有 CPU 搶同一把鎖', {
  goal: '每把鎖最多只有幾十個競爭者，不管機器有幾顆 CPU。',
  problem: '最直接的做法是一個全域 bitmap：每顆 CPU 一個 bit，回報時拿鎖清掉自己的。4096 顆 CPU 就是 4096 個競爭者，鎖和 bitmap 所在的 cache line 在整台機器上來回搬。' })
.p('Tree RCU 把 bitmap 拆成一棵樹。節點是 <code>rcu_node</code>，每個有自己的鎖。葉節點的每個 bit 代表一顆 CPU；上層節點的每個 bit 代表一個子節點。<b>只有讓節點歸零的那顆 CPU 才往上走一層。</b>')
.code({ file: TREEH, fn: 'struct rcu_node {', from: 'unsigned long qsmask;', to: 'struct list_head blkd_tasks;', title: 'struct rcu_node（節錄）',
  skip: [['unsigned long rcu_gp_init_mask;', 'unsigned long ffmask;'], ['int	grplo;', 'bool	wait_blkd_tasks;']],
  focus: { q: { has: 'unsigned long qsmask;', refs: ['f-qs'] }, g: { has: 'unsigned long grpmask;', refs: ['f-gm'] }, p: { has: 'struct rcu_node *parent;', refs: ['f-par'] } } })
.p(`三個欄位就夠描述彙整：${r('f-qs', '<code>qsmask</code>')} 是「還在等誰」，${r('f-gm', '<code>grpmask</code>')} 是「我在父節點裡是哪個 bit」，${r('f-par', '<code>parent</code>')} 往上。`)
.p('葉節點預設最多 16 顆 CPU，內部節點最多 64 個孩子（64 位元）。節點放在一個陣列 <code>rcu_state.node[]</code> 裡，像 heap 一樣一層接一層。CPU 不超過 16 顆時，整棵樹只有一個 root。', { cite: [['include/linux/rcu_node_tree.h', '#define RCU_FANOUT_LEAF 16'], ['include/linux/rcu_node_tree.h', '# define RCU_FANOUT 64']] })
.p('要在 4 顆 CPU 上看到兩層，實驗把葉節點的容量改成 2。下面是量到的樹：')
.fig({ type: 'struct', id: 'tree', structs: [
  { name: 'node[0] root', fields: [ { id: 'f-par', name: 'parent', val: 'NULL' }, { id: 'f-qs', name: 'qsmask', val: '0x3', note: '等兩個子節點' } ] },
  { name: 'node[1] 葉', fields: [ { id: 'n1c', name: 'CPU', val: '0–1' }, { id: 'f-gm', name: 'grpmask', val: '0x1' }, { id: 'n1q', name: 'qsmask', val: '0x2', note: 'CPU0 已經過了', cls: 'ok' } ] },
  { name: 'node[2] 葉', fields: [ { id: 'n2c', name: 'CPU', val: '2–3' }, { id: 'n2g', name: 'grpmask', val: '0x2' }, { id: 'n2q', name: 'qsmask', val: '0x3', note: '兩顆都還沒' , cls: 'hot' } ] } ],
  caption: '寬限期剛開始時的狀態。node[1] 只剩一個 bit，因為執行寬限期 kthread 的 CPU 在初始化結束時順手回報了自己。' })
.p('每顆 CPU 另外有一個 per-CPU 的 <code>rcu_data</code>：它看到的 <code>gp_seq</code>、有沒有過 QS（<code>cpu_no_qs</code>）、自己的 callback 清單，以及指向所屬葉節點的 <code>mynode</code>。<b>平常只碰 <code>rcu_data</code>，回報時才碰葉節點的鎖。</b>', { cite: [TREEH, 'struct rcu_node *mynode;'] })
.conclude('<b>手法：把全域彙整做成樹</b>，每個節點只有最後一個到的人往上傳。', { proof: '<code>verify/run.sh ch10-tree-b1</code>：<code>rcu_num_lvls=2 rcu_num_nodes=3</code>，root <code>qsmask=0x3</code>。' })

.section('讓一個專門的 kthread 推動每個寬限期', {
  goal: '寬限期的開始、等待、結束由一個地方串起來，其他人只提需求和回報。',
  problem: '開始寬限期要初始化整棵樹，結束時要把新序號傳到整棵樹。這些工作很長，不能在中斷或持鎖時做，也不能兩顆 CPU 同時做。' })
.p('<code>rcu_preempt</code> 這個 kthread 就是狀態機。它的主體是一個很短的迴圈：')
.code({ file: TREE, fn: 'static int __noreturn rcu_gp_kthread(void *unused)', from: 'for (;;) {', to: 'WRITE_ONCE(rcu_state.gp_state, RCU_GP_CLEANED);', title: 'rcu_gp_kthread()（節錄）',
  skip: [['cond_resched_tasks_rcu_qs();', 'TPS("reqwaitsig"));']],
  focus: { w: { has: 'swait_event_idle_exclusive(rcu_state.gp_wq,', refs: ['s-wait'] }, i: { has: 'if (rcu_gp_init())', refs: ['s-init'] }, f: { has: 'rcu_gp_fqs_loop();', refs: ['s-fqs'] }, c: { has: 'rcu_gp_cleanup();', refs: ['s-clean'] } } })
.fig({ type: 'flow', id: 'sm', title: '一個寬限期的生命週期', nodes: [
  { id: 's-wait', label: '等需求', sub: 'gp_flags INIT', kind: 'note', col: 0, row: 0 }, { id: 's-init', label: 'rcu_gp_init', sub: 'gp_seq +1，設 qsmask', kind: 'code', col: 1, row: 0 },
  { id: 's-fqs', label: 'fqs_loop', sub: '睡、偶爾催', kind: 'code', col: 2, row: 0 }, { id: 's-clean', label: 'rcu_gp_cleanup', sub: '傳新序號、喚醒', kind: 'code', col: 3, row: 0 } ],
  edges: [ { from: 's-wait', to: 's-init', kind: 'call' }, { from: 's-init', to: 's-fqs', kind: 'call' }, { from: 's-fqs', to: 's-clean', kind: 'pass' } ] })
.p('需求怎麼來：有新 callback 或有人呼叫 <code>synchronize_rcu()</code> 時，<code>rcu_start_this_gp()</code> 沿著樹往上記 <code>gp_seq_needed</code>。路上發現別人已經記過同樣的目標就提早停，最後才可能需要叫醒 kthread。又是合併請求。', { cite: [TREE, 'static bool rcu_start_this_gp(struct rcu_node *rnp_start, struct rcu_data *rdp,'] })
.p('<code>rcu_gp_init()</code> 先讓序號進入「進行中」，再<b>由上往下、一層一層</b>設定每個節點：', { cite: [TREE, 'rcu_seq_start(&rcu_state.gp_seq);'] })
.code({ file: TREE, fn: 'static noinline_for_stack bool rcu_gp_init(void)', from: 'rcu_for_each_node_breadth_first(rnp) {', to: '(void)__note_gp_changes(rnp, rdp);', title: 'rcu_gp_init()（節錄）',
  focus: { bl: 'rcu_preempt_check_blocked_tasks(rnp);', q: 'rnp->qsmask = rnp->qsmaskinit;', s: 'WRITE_ONCE(rnp->gp_seq, rcu_state.gp_seq);' } })
.p('每次只鎖一個節點。其他 CPU 只看自己的葉節點：葉節點的 <code>gp_seq</code> 還沒更新前，它們認為新寬限期還沒開始。')
.conclude('<b>手法：重的、要串行的工作交給單一 kthread</b>，熱路徑只登記需求。', { proof: 'ftrace 裡 <code>newreq</code> 出現在呼叫者（例如 <code>test-71</code>），<code>start</code>、<code>fqswait</code>、<code>end</code> 都是 <code>rcu_preempt</code> 這個 task。' })

.section('把一顆 CPU 的回報傳到樹頂', {
  goal: '最後一顆 CPU 回報時，root 歸零，kthread 被叫醒。',
  problem: 'CPU 得知有新寬限期、經過 QS、回報，是三個不同時間點。回報時寬限期可能已經換了一個；舊的 QS 不能算在新的頭上。' })
.p('CPU 在 tick 裡發現葉節點的 <code>gp_seq</code> 變了（<code>cpustart</code>），把 <code>cpu_no_qs</code> 設成「還沒過」。之後經過 QS 清旗標（<code>cpuqs</code>），下一次 <code>rcu_core()</code> 才真的回報。', { cite: [TREE, 'rdp->cpu_no_qs.b.norm = need_qs;'] })
.code({ file: TREE, fn: '__releases(rnp->lock)', near: 2374, end: 'rcu_report_qs_rsp(flags); /* releases rnp->lock. */', from: 'for (;;) {', to: 'oldmask = READ_ONCE(rnp_c->qsmask);', title: 'rcu_report_qs_rnp() 的爬樹迴圈（節錄）',
  skip: [['trace_rcu_quiescent_state_report', '!!rnp->gp_tasks);']],
  focus: { st: { has: 'if ((!(rnp->qsmask & mask) && mask) || rnp->gp_seq != gps) {', refs: ['w-stale'] }, clr: { has: 'WRITE_ONCE(rnp->qsmask, rnp->qsmask & ~mask);', refs: ['w-leaf'] }, rest: { has: 'if (rnp->qsmask != 0 || rcu_preempt_blocked_readers_cgp(rnp)) {', refs: ['w-leaf'] }, up: { has: 'mask = rnp->grpmask;', refs: ['w-root'] } } })
.fig({ type: 'chain', id: 'up', items: [ { id: 'w-stale', fn: '序號不對或 bit 已清', depth: 0, note: '過期的回報，直接丟掉' }, { id: 'w-leaf', fn: '清葉節點的 bit', depth: 0, note: '還有別的 bit 或擋路的 task：停' }, { id: 'w-root', fn: '換成父節點，mask = grpmask', depth: 1, note: '先放子節點的鎖再拿父節點的', cls: 'hot' }, { id: 'w-done', fn: 'root 歸零：rcu_report_qs_rsp()', depth: 2, note: '設 FQS 旗標、叫醒 kthread' } ] })
.p('每一步只持有一把節點鎖。父節點歸零後，<code>rcu_gp_fqs_loop()</code> 醒來，看到 root 的 <code>qsmask</code> 是 0 而且沒有被搶走的讀者，就離開迴圈去收尾。', { cite: [TREE, 'if (!READ_ONCE(rnp->qsmask) &&', 2142] })
.p('收尾的 <code>rcu_gp_cleanup()</code> 把結束後的序號寫進每個節點，<b>最後</b>才更新 <code>rcu_state.gp_seq</code>。各 CPU 看到葉節點序號變了，就把 callback 清單往 DONE 推。', { cite: [TREE, 'rcu_seq_end(&rcu_state.gp_seq);'] })
.aside('<p>改 RCU 本身的人要知道：<code>rcu_node</code> 的鎖用 <code>raw_spin_lock_rcu_node()</code> 拿，它在上鎖後多加一個 full memory barrier。寬限期對記憶體順序的保證，就是靠回報一路往上的「解鎖再上鎖」串起來的。不要直接對 <code>-&gt;lock</code> 用一般的 spinlock API；欄位標了 <code>__private</code> 就是為此。</p>', { kind: 'deep', title: '進階（可跳過）：鎖上附帶的 barrier' })
.conclude('<b>每個回報都帶序號快照</b>，過期就丟棄，所以慢到的回報不會污染下一個寬限期。', { proof: 'GDB 在 <code>rcu_report_qs_rnp</code> 印出三次回報（順序每次開機不同），之後三個節點的 <code>qsmask</code> 都是 <code>0x0</code>。' })

.section('不叫醒正在睡的 CPU', {
  goal: 'idle 的 CPU 不必醒來就算通過。',
  problem: '省電的系統會關掉 idle CPU 的 tick。那顆 CPU 永遠不會自己回報。為了收一個 bit 把它叫醒又浪費電。' })
.p('每顆 CPU 有一個「RCU 有沒有在看我」的計數，在進出 idle 時遞增。開了 <code>CONFIG_CONTEXT_TRACKING_USER</code>（<code>NO_HZ_FULL</code> 會選它）時，進出使用者空間也遞增。B1 只有 <code>CONTEXT_TRACKING_IDLE</code>，跑使用者程式的 CPU 由 tick 記下 QS（<code>rcu_flavor_sched_clock_irq(user)</code>）。kthread 等了一陣子還沒收齊，就做兩輪掃描（<code>force_qs_rnp</code>）：第一次存快照，之後再比一次。', { cite: [TREE, 'force_qs_rnp(rcu_watching_snap_save);'] })
.code({ file: TREE, fn: 'static int rcu_watching_snap_save(struct rcu_data *rdp)', focus: { snap: { has: 'rdp->watching_snap = ct_rcu_watching_cpu_acquire(rdp->cpu);', refs: ['e1'] }, eqs: { has: 'if (rcu_watching_snap_in_eqs(rdp->watching_snap)) {', refs: ['e2'] } } })
.fig({ type: 'table', id: 'eqs', cols: ['kthread 看到', '推論'], rows: [
  { id: 'e1', cells: ['記下計數', '留給下一輪比較'] },
  { id: 'e2', cells: ['此刻就不在「被看」狀態', '這顆 CPU 沒有讀者，代它回報'] },
  { id: 'e3', cells: ['下一輪計數跟快照不同', '中間曾經進過 idle（有開 user context tracking 時也包括使用者空間），一樣代它回報'] } ] })
.p(`第二輪的比較就是一行：<code>snap != ct_rcu_watching_cpu_acquire(rdp-&gt;cpu)</code>。${r('e3', '只要變過就夠了')}，現在是什麼值不重要。`, { cite: [TREE, 'return snap != ct_rcu_watching_cpu_acquire(rdp->cpu);'] })
.p('反過來，在 kernel 裡跑很久又沒讓出的 CPU，kthread 會設 <code>rcu_urgent_qs</code>，讓它的下一個 tick 設 <code>need_resched</code>，逼出一次 context switch。', { cite: [TREE, 'set_need_resched_current();', 2744] })
.p('對開發者的含義：idle loop 和進出 kernel 的最早期程式，RCU「沒在看」。在那裡呼叫 <code>rcu_read_lock()</code> 沒有保護效果，lockdep 會印 <code>used illegally while idle</code>。', { cite: ['include/linux/rcupdate.h', '"rcu_read_lock() used illegally while idle");'] })
.fig({ type: 'table', id: 'who', title: '誰發現 QS、誰清 qsmask 的 bit（B1）', cols: ['情境', '誰發現 QS', '誰清 bit'], rows: [
  { cells: ['context switch', '本 CPU：<code>rcu_note_context_switch()</code>', '本 CPU 稍後的 <code>rcu_core()</code>，經 <code>rcu_report_qs_rdp()</code>'] },
  { cells: ['跑使用者程式，或 kernel 裡沒有臨界區', '本 CPU 的 tick', '同上'] },
  { cells: ['idle（tick 可能已停）', 'GP kthread 比對計數（<code>force_qs_rnp</code>）', 'GP kthread 代清'] },
  { cells: ['CPU 下線', '下線中的 CPU：<code>rcutree_report_cpu_dead()</code>', '它自己'] },
  { cells: ['讀者在臨界區裡被搶走（第 4 回）', 'CPU 在 context switch 時照常記 QS', 'CPU 的 bit 照清；寬限期另外等 <code>blkd_tasks</code>，讀者離開時自己移除'] } ] })
.conclude('<b>手法：用只增不減的狀態計數讓別人替你作證</b>，睡著的人不必醒來。', { proof: '未確認（執行期）：本回沒有單獨抓到代報的事件。查法是開 <code>rcu:rcu_fqs</code> tracepoint，找 <code>dti</code>。' })

.section('寬限期卡住時指出是誰', {
  goal: '寬限期太久時，核心自己印出還沒回報的 CPU 和 task。',
  problem: '一個讀者空轉、或一顆 CPU 關中斷打轉，所有等寬限期的人都停住，記憶體也收不回。症狀通常出現在別處：某個寫者 hang、OOM。要能從樹裡直接找出是哪個 bit 沒清。' })
.p('每顆 CPU 的 tick 會順便檢查時間（<code>check_cpu_stall()</code>，在 <code>rcu_pending()</code> 裡）。超時而且自己的 bit 還在，就印自己的 stack；是別人的 bit，等一下再幫它印。', { cite: [TREE, 'check_cpu_stall(rdp);', 3920] })
.code({ file: 'kernel/rcu/tree_stall.h', fn: 'static void check_cpu_stall(struct rcu_data *rdp)', from: 'self_detected = READ_ONCE(rnp->qsmask) & rdp->grpmask;', to: 'cmpxchg(&rcu_state.jiffies_stall, js, jn) == js) {', title: 'check_cpu_stall()（節錄）',
  focus: { me: 'self_detected = READ_ONCE(rnp->qsmask) & rdp->grpmask;', one: { has: 'cmpxchg(&rcu_state.jiffies_stall, js, jn) == js) {' } } })
.p('<code>cmpxchg</code> 讓很多顆 CPU 同時發現時只有一顆印。用實驗 module 讓讀者在臨界區空轉 5 秒，並把逾時從 21 秒調成 3 秒：')
.fig({ type: 'table', id: 'stall', title: '讀一則 stall 警告', cols: ['輸出', '意思'], rows: [
  { id: 'l1', cells: ['<code>rcu_preempt detected stalls on CPUs/tasks:</code>', '別顆 CPU 代為舉報'] },
  { id: 'l2', cells: ['<code>Tasks blocked on level-0 rcu_node (CPUs 0-1): P139</code>', 'pid 139 是被搶走過的讀者（第 4 回）'] },
  { id: 'l3', cells: ['<code>(detected by 1, t=752 jiffies, g=-367, q=7 ncpus=2)</code>', 't：寬限期已經多久（752 jiffies = 3 秒，HZ=250）；g：序號；q：排隊的 callback 數'] } ], caption: 'pid、耗時、序號和 callback 數每次開機不同。' })
.p('排查順序：先看點名的是 CPU 還是 task。是 CPU：看它的 stack，找沒有出口的迴圈、關中斷、關搶佔。是 task：它在臨界區裡被擋住或一直搶不到 CPU。<b>把警告的逾時調大不是修法。</b>', { cite: ['Documentation/RCU/stallwarn.rst', 'A CPU looping with interrupts disabled.', 22] })
.aside('<p>逾時在 <code>/sys/module/rcupdate/parameters/rcu_cpu_stall_timeout</code>，開發時調小可以早點抓到。長迴圈本身的修法是在迴圈裡 <code>cond_resched()</code>，或把臨界區切成多段、每段重新查找。</p>', { kind: 'deep', title: '進階（可跳過）：調整與修法' })
.conclude('<b>樹同時是除錯索引</b>：沒清的 bit 和 <code>blkd_tasks</code> 直接點名元兇。', { proof: '<code>mode=stall</code> 實際印出上表三行，<code>synchronize_rcu</code> 在讀者放手後才返回（<code>after 5106 ms</code>）。' })

.verify('<p>跑 <code>apps/ch10-lab/lab.sh b1</code>。<code>mode=gp hold_ms=40</code> 之後列出 <code>rcu_grace_period</code> 和 <code>rcu_quiescent_state_report</code> 事件。一個寬限期（<code>-779</code>）長這樣（節錄）：</p><pre>rcu_preempt-16  rcu_grace_period: rcu_preempt -779 start\nrcu_preempt-16  rcu_grace_period: rcu_preempt -779 cpuqs\nrcu_preempt-16  rcu_quiescent_state_report: rcu_preempt -779 2&gt;1 0 0 1 0\nrcu_preempt-16  rcu_grace_period: rcu_preempt -779 fqswait\ndmesg-87        rcu_grace_period: rcu_preempt -779 cpustart\ndmesg-87        rcu_grace_period: rcu_preempt -779 cpuqs\ndmesg-87        rcu_quiescent_state_report: rcu_preempt -779 1&gt;0 0 0 1 0\nrcu_preempt-16  rcu_grace_period: rcu_preempt -779 end</pre><p>回報那行的格式是「清掉的 mask &gt; 剩下的 qsmask、層、CPU 範圍、有沒有擋路的 task」。2 顆 CPU 只有一個節點：CPU1 上的 kthread 清掉 <code>0x2</code>，剩 <code>0x1</code>；CPU0 清掉後剩 0，接著 <code>end</code>。序號、行程名和交錯順序每次不同。</p>')
.next('這套彙整假設「context switch 代表沒有讀者」。可是 <code>CONFIG_PREEMPT</code> 的 kernel 允許讀者在臨界區裡被搶走。下一回看它怎麼不漏掉。')
.emit();
