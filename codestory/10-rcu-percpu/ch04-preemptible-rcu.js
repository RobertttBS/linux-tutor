'use strict';
const { P, series, r, PLUG, TREE, TREEH, UPD } = require('./common.js');
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });

P.chapter({ series, n: 4 })
.recall('上回說到：各 CPU 的 quiescent state 沿著 <code>rcu_node</code> 樹往上彙整。推論的前提是「CPU 做了 context switch，它上面就沒有舊讀者」。')
.section('讀者可以被搶佔而寬限期不會漏掉它', {
  goal: '知道為什麼原本的推論在 <code>CONFIG_PREEMPT</code> 上失效，以及讀端改記什麼。',
  problem: '如果讀端臨界區就是關搶佔，長的走訪會擋住高優先權 task。開放搶佔以後，context switch 可能發生在臨界區中間：CPU 換去跑別人，舊讀者還抱著舊指標躺在 runqueue 上。只數 CPU 會漏掉它。' })
.p('所以 PREEMPT_RCU 把「我在讀」記在 <b>task</b> 身上而不是 CPU 身上：<code>rcu_read_lock_nesting</code> 跟著 task 走。第 1 回看過它的讀端只有一次加一。兩種版本對照：')
.fig({ type: 'table', id: 'two', cols: ['', 'PREEMPT_RCU（B1、B2）', '非 PREEMPT_RCU'], rows: [
  { id: 'a', cells: ['<code>rcu_read_lock()</code>', '巢狀計數 +1', '<code>preempt_disable()</code>'] },
  { id: 'b', cells: ['臨界區裡被搶佔', '可以', '不可能'] },
  { id: 'c', cells: ['QS 的意思', '這顆 CPU 上不再有「沒登記的」舊讀者', '這顆 CPU 上沒有舊讀者'] },
  { id: 'd', cells: ['寬限期要等', '所有 CPU 的 bit <b>和</b>被登記的 task', '所有 CPU 的 bit'] } ] })
.p('非 PREEMPT_RCU 的版本在同一個檔案的另一半，整個 <code>rcu_note_context_switch()</code> 幾乎只有一句 <code>rcu_qs()</code>。寫程式時不能依賴任何一邊：<b>臨界區裡不能假設自己固定在某顆 CPU 上，也不能睡。</b>需要固定 CPU 就另外 <code>preempt_disable()</code> 或 <code>migrate_disable()</code>。', { cite: [UPD, 'static inline void __rcu_read_lock(void)'] })
.conclude('被搶佔的讀者讓「一顆 CPU 一個 bit」不夠用，<b>追蹤的單位要多一種：task</b>。', { proof: '<code>mode=preempt</code> 裡讀者被 <code>SCHED_FIFO</code> task 搶走後仍是 <code>nesting=1</code>。' })

.section('被搶走的讀者在離開 CPU 前先登記', {
  goal: '排程器換走它之前，它已經掛在葉節點的串列上。',
  problem: '寬限期要知道有哪些 task 還在臨界區裡。掃全部 task 太貴。只有「在臨界區裡被換走」的少數需要記下來，而且要在換走的那一刻記。' })
.p('<code>__schedule()</code> 每次都呼叫 <code>rcu_note_context_switch()</code>。大部分時候計數是 0，什麼都不用做。不是 0 才走這段：')
.code({ file: PLUG, fn: 'void rcu_note_context_switch(bool preempt)', near: 326, from: 'WARN_ONCE(!preempt && rcu_preempt_depth() > 0', to: 'rcu_qs();', toNear: 362, title: 'rcu_note_context_switch()（節錄）',
  skip: [['WARN_ON_ONCE(!rcu_rdp_cpu_online(rdp));', ': rcu_seq_snap(&rnp->gp_seq));']],
  focus: { w: 'WARN_ONCE(!preempt && rcu_preempt_depth() > 0, "Voluntary context switch within RCU read-side critical section!");', c: 'if (rcu_preempt_depth() > 0 &&', mark: { has: 't->rcu_read_unlock_special.b.blocked = true;', refs: ['blk-rd'] }, node: { has: 't->rcu_blocked_node = rnp;', refs: ['blk-lf'] }, q: { has: 'rcu_preempt_ctxt_queue(rnp, rdp);', refs: ['blk-lst'] }, qs: { has: 'rcu_qs();', near: 362 } } })
.p(`三件事：在 task 上立 ${r('blk-rd', '<code>blocked</code> 旗標')}、記下掛在${r('blk-lf', '哪個葉節點')}、掛上去。然後<b>這顆 CPU 照樣記下 QS，稍後回報</b>。責任已經從 CPU 轉給串列上的 task。`)
.p('逐步看下面這張圖，注意葉節點的兩個格子：左邊變成「過了」之前，右邊已經記下讀者。')
.fig({ type: 'anim', id: 'blk', title: '讀者被搶走時，等待的對象從 CPU 換成 task', alt: '讀者被搶佔前先掛上葉節點的串列，CPU 的格子之後可以清掉，寬限期改等讀者離開臨界區並從串列摘下',
  width: 390, height: 300, legend: '假設寬限期已經開始，而且在等這顆 CPU。只畫一顆 CPU 和一個讀者，省略鎖。程式碼節錄自 2 個函式：前三行在換走 task 時執行，後兩行在讀者離開臨界區時執行。',
  code: { cite: 'kernel/rcu/tree_plugin.h', lines: ['t->rcu_read_unlock_special.b.blocked = true;', 'rcu_preempt_ctxt_queue(rnp, rdp);', 'rcu_qs();', 'list_del_init(&t->rcu_node_entry);', 'rcu_report_unblock_qs_rnp(rnp, flags);'] },
  items: { cf: B(98, 78, 176, 84), ct: T(12, 22, 'CPU1 正在跑', { anchor: 'start' }), nq: T(12, 140, 'CPU1 自己記的：還沒過', { anchor: 'start', size: 13 }), off: T(235, 22, '沒在跑', { anchor: 'start' }), lf: B(195, 238, 366, 84), lt: T(16, 184, '葉節點在等誰', { anchor: 'start' }),
    rd: B(98, 78, 150, 56, '讀者', { sub: '臨界區裡', tone: 'accent' }), hog: B(300, 78, 130, 56, '高優先權', { sub: '等著跑' }),
    bit: B(98, 240, 130, 52, 'CPU1：要等', { tone: 'warn' }), lst: B(284, 240, 170, 52, '被搶走的讀者', { sub: '沒有', tone: 'mute' }) },
  edges: { q: { from: 'lst', to: 'rd' } }, hidden: ['q'],
  steps: [
    { say: '讀者在臨界區裡。寬限期在等 CPU1，等它就等於等這個讀者。' },
    { say: '高優先權 task 要搶 CPU。換走讀者之前，先在它身上立 blocked 記號。', line: 0, set: { rd: { sub: 'blocked=1' } }, hot: ['rd'] },
    { say: '再把它掛上葉節點的串列。現在 CPU 和讀者兩邊都有紀錄。', line: 1, set: { lst: { sub: '1 個', tone: 'warn' } }, show: ['q'], hot: ['lst', 'q'] },
    { say: 'CPU1 先在自己這裡記下「過了」，再換高優先權 task 上來跑。葉節點還不知道。', line: 2, set: { nq: { label: 'CPU1 自己記的：過了', tone: 'ok' }, rd: { x: 300, tone: 'warn' }, hog: { x: 98, sub: '正在跑', tone: 'ok' } }, hot: ['nq'] },
    { say: 'CPU1 稍後回報，葉節點清掉它的格子。串列上還有人，所以寬限期不能結束。', set: { bit: { label: 'CPU1：過了', tone: 'ok' } }, hot: ['bit', 'lst'] },
    { say: '讀者搶回 CPU，繼續讀。舊物件一直都在。', set: { rd: { x: 98, tone: 'accent' }, hog: { x: 300, sub: '跑完了', tone: 'mute' } }, hot: ['rd'] },
    { say: '讀者離開臨界區，看到自己有記號，就把自己從串列摘下。', line: 3, set: { rd: { sub: '已離開', tone: 'plain' }, lst: { sub: '沒有', tone: 'mute' } }, hide: ['q'], hot: ['lst'] },
    { say: '格子清了，串列也空了。由這個讀者替葉節點往上回報。', line: 4, hot: ['bit', 'lst'] } ] })
.p('先掛上串列，才記下「過了」，所以中間沒有兩邊都沒記到的空隙。最後兩步的程式在下一節。')
.p('串列上的 task 不一定都擋住目前這個寬限期。寬限期開始<b>之後</b>才進臨界區的讀者不用等（這個排隊不精確，kernel 寧可多等，不會少等）。<code>rcu_preempt_ctxt_queue()</code> 用插入位置區分：', { cite: [PLUG, 'case RCU_GP_TASKS |                 RCU_GP_BLKD:'] })
.code({ file: PLUG, fn: 'static void rcu_preempt_ctxt_queue(struct rcu_node *rnp, struct rcu_data *rdp)', from: 'if (!rnp->gp_tasks && (blkd_state & RCU_GP_BLKD)) {', to: 'WRITE_ONCE(rnp->exp_tasks, &t->rcu_node_entry);', title: 'rcu_preempt_ctxt_queue() 的最後幾行',
  focus: { g: { has: 'WRITE_ONCE(rnp->gp_tasks, &t->rcu_node_entry);', refs: ['cut-gp', 'cut-g'] } } })
.p(`${r('cut-gp', '<code>gp_tasks</code>')} 指向串列中第一個擋住本次寬限期的 task，從它到尾端都要等。新來而且不擋路的插在它前面。一個指標就切出兩群，不必在每個 task 上記寬限期編號。下圖看新來的讀者會插在哪裡：`)
.fig({ type: 'tree', id: 'cut', title: '一個指標把串列切成兩群', alt: '串列由上往下是讀者 X、P、Q，gp_tasks 指向 P，P 和它之後的 Q 都要等，前面的 X 不用等',
  width: 390, height: 336, legend: '省略 expedited 寬限期。要不要等，看讀者被搶走時，葉節點裡那顆 CPU 的格子清了沒。',
  items: { hd: B(190, 26, 124, 36, 'blkd_tasks'), X: B(190, 118, 124, 52, '讀者 X', { sub: '不用等', tone: 'mute' }),
    P: B(190, 206, 124, 52, '讀者 P', { sub: '要等', tone: 'warn' }), Q: B(190, 304, 124, 52, '讀者 Q', { sub: '要等', tone: 'warn' }),
    gp: B(54, 206, 92, 40, 'gp_tasks', { tone: 'accent' }),
    n0: T(204, 68, '← 新來、不用等的插這裡', { anchor: 'start' }), n1: T(204, 255, '← 新來、要等的插這裡', { anchor: 'start' }) },
  edges: { h: { from: 'hd', to: 'X' }, xp: { from: 'X', to: 'P' }, pq: { from: 'P', to: 'Q' }, g: { from: 'gp', to: 'P' } }, hot: ['g', 'P'] })
.p('要等的新讀者插在 P 後面，不用等的插在最前面。兩種情況都不必移動 <code>gp_tasks</code>。')
.aside('<p>寬限期初始化時，<code>rcu_preempt_check_blocked_tasks()</code> 把 <code>gp_tasks</code> 指到串列頭：上一輪剩下的所有被搶佔讀者，對新的寬限期都算「之前就在」。<code>exp_tasks</code> 是 expedited 寬限期的同一套指標。</p>', { kind: 'deep', title: '進階（可跳過）：換代時怎麼接手' })
.conclude('<b>手法：快路徑只改自己的計數，真的被打斷才進共享資料結構</b>；慢路徑的成本只有少數人付。', { proof: 'ftrace：<code>rcu_preempt_task</code> 由 <code>ch10-reader</code> 在被搶走的瞬間發出。' })

.section('最後一個讀者離開時讓寬限期繼續', {
  goal: '被搶過的讀者在最外層 <code>rcu_read_unlock()</code> 時自己下串列，必要時往上回報。',
  problem: '寬限期正在等它。它得知道自己被登記過，但快路徑不能為此每次都去拿鎖檢查。' })
.p('unlock 的快路徑是兩個判斷：計數歸零了嗎？<code>rcu_read_unlock_special</code> 有任何 bit 嗎？都是才走慢路。')
.code({ file: PLUG, fn: 'void __rcu_read_unlock(void)', from: 'barrier();  // critical section before exit code.', to: 'rcu_read_unlock_special(t);', title: '__rcu_read_unlock()（節錄）',
  focus: { d: 'if (rcu_preempt_read_exit() == 0) {', s: 'if (unlikely(READ_ONCE(t->rcu_read_unlock_special.s)))' } })
.p('<code>special</code> 是一個 union：<code>blocked</code>、<code>need_qs</code> 幾個旗標合成一個字，一次讀完。慢路拿葉節點的鎖、把自己從串列摘下。如果自己是最後一個擋路的，就代替那個節點往上回報：')
.code({ file: PLUG, fn: 'rcu_preempt_deferred_qs_irqrestore(struct task_struct *t, unsigned long flags)', from: 'np = rcu_next_node_entry(t, rnp);', to: 'WRITE_ONCE(rnp->gp_tasks, np);', title: 'rcu_preempt_deferred_qs_irqrestore()（節錄）',
  skip: [['trace_rcu_unlock_preempted_task', 'rnp->gp_seq, t->pid);']],
  focus: { del: 'list_del_init(&t->rcu_node_entry);', adv: 'WRITE_ONCE(rnp->gp_tasks, np);' } })
.p('摘下後如果 <code>gp_tasks</code> 變空，就呼叫 <code>rcu_report_unblock_qs_rnp()</code>。它看到節點的 <code>qsmask</code> 也是 0，才往上回報，接上第 3 回的爬樹。整棵樹只有一個節點時沒有上一層，直接叫醒寬限期 kthread。', { cite: [PLUG, 'rcu_report_unblock_qs_rnp(rnp, flags);'] })
.p('麻煩的情況：unlock 時呼叫者正好關著中斷或搶佔，例如持有 scheduler 的鎖。在這裡做回報可能要喚醒 kthread，會自我死結。所以只留下記號，延後到安全的地方。', { cite: [PLUG, '// Need to defer quiescent state until everything is enabled.'] })
.aside('<p>這就是 <code>rcu_read_unlock()</code> 文件說它「幾乎在任何情況都不會死結」的原因。延後的方式有三種：raise softirq、設 <code>need_resched</code>、排一個 irq_work，依當下是不是在中斷裡、有沒有 expedited 寬限期在等而定。改這段很容易出錯，先讀 <code>rcu_read_unlock_special()</code> 全部。</p>', { kind: 'deep', title: '進階（可跳過）：延後回報' })
.p('另一個方向：讀者沒被搶走，只是讀很久。寬限期超過一秒（<code>HZ</code> 個 tick）還在等這顆 CPU 時，tick 幫它立 <code>need_qs</code>。於是它一離開臨界區就走慢路。沒有關中斷或搶佔時，馬上在本 CPU 記下 QS，再由之後的 <code>rcu_core()</code> 往上回報：')
.code({ file: PLUG, fn: 'static void rcu_flavor_sched_clock_irq(int user)', near: 834, from: '/* If GP is oldish, ask for help from rcu_read_unlock_special(). */', to: 't->rcu_read_unlock_special.b.need_qs = true;', title: 'rcu_flavor_sched_clock_irq() 的後半',
  focus: { old: 'time_after(jiffies, rcu_state.gp_start + HZ))', set: 't->rcu_read_unlock_special.b.need_qs = true;' } })
.p('這是同一個手法：平常讀端什麼都不檢查；真的拖久了，才由外部在它身上放一個記號。')
.conclude('<b>手法：把所有罕見情況合成一個字</b>，快路徑只需要一次讀取和一個分支。', { proof: '<code>mode=preempt</code>：unlock 前 <code>nesting=1 blocked=1</code>，unlock 後 <code>nesting=0 blocked=0</code>。' })

.section('臨界區裡仍然不能睡', {
  goal: '分清楚「被搶佔」和「自己去睡」：前者合法，後者是 bug。',
  problem: '既然被換走的讀者有地方掛，睡覺的讀者是不是也可以？睡眠的時間沒有上限。一個在臨界區裡等網路封包的讀者，會讓全系統的回收停在那裡。' })
.p('<code>rcu_note_context_switch()</code> 的第一行就在抓這件事：<code>!preempt</code>（task 自己呼叫 <code>schedule()</code>）而且計數不是 0。')
.p('實驗 module 故意在臨界區裡 <code>msleep()</code>：')
.fig({ type: 'table', id: 'warn', cols: ['看到', '代表'], rows: [
  { cells: ['<code>Voluntary context switch within RCU read-side critical section!</code>', '臨界區裡睡了。B1 這種沒開除錯選項的組態就會印'] },
  { cells: ['<code>nesting=1 blocked=1</code>', 'kernel 沒有當掉，照樣把它掛起來等'] },
  { cells: ['<code>synchronize_rcu took 211 ms</code>', '寬限期被整段睡眠時間拖住'] } ] })
.p('同類錯誤不一定寫著 sleep。在臨界區裡呼叫 <code>kthread_create()</code> 也一樣：它內部要等新 thread 建好，是自願睡眠，同一個警告會跳出來。<b>會睡的不只 <code>msleep</code></b>：<code>mutex_lock</code>、<code>kmalloc(GFP_KERNEL)</code>、<code>copy_from_user</code>、任何等待 completion 的函式都是。開 <code>CONFIG_DEBUG_ATOMIC_SLEEP</code> 和 lockdep 能在「可能睡」的地方就抓到，不必等它真的睡。')
.aside('<p>低優先權讀者被搶走後一直搶不到 CPU，寬限期也會卡住。<code>CONFIG_RCU_BOOST</code> 讓 RCU 幫它提升優先權。B1 沒開（它需要 <code>RCU_EXPERT</code>），real-time 系統才常用。</p>', { kind: 'deep', title: '進階（可跳過）：priority boosting' })
.conclude('<b>被搶佔的時間受排程器控制，睡眠的時間不受控制</b>；RCU 只接受前者。', { proof: '<code>mode=sleep</code> 在 B1 印出上表三行。' })

.section('讓工具抓出忘了進臨界區的讀者', {
  goal: '沒拿 <code>rcu_read_lock()</code> 就讀 RCU 指標時，開發期就看到警告。',
  problem: '忘了上鎖的程式平常跑得完全正常，因為寬限期很少剛好落在那個空隙。讀端不寫任何共享資料，執行時也沒有東西能發現。' })
.p('答案在第 1 回看過的 <code>RCU_LOCKDEP_WARN</code>。開 <code>CONFIG_PROVE_RCU</code>（B2）時，每次 <code>rcu_dereference()</code> 都檢查條件成不成立。寫端用鎖保護、或一段程式兩邊都會呼叫時，把鎖寫進條件：')
.code({ file: UPD, fn: '#define rcu_dereference_check(p, c)', end: '(c) || rcu_read_lock_held(), __rcu)', focus: { c: '(c) || rcu_read_lock_held(), __rcu)' } })
.p('例如 <code>rcu_dereference_check(gp, lockdep_is_held(&amp;my_lock))</code> 的意思是「我在臨界區裡，<b>或者</b>拿著寫端的鎖」。這行同時是給下一個讀程式的人看的文件。B1 沒開 lockdep，條件整段被編掉。')
.fig({ type: 'table', id: 'bug', title: 'RCU 常見錯法與怎麼抓', cols: ['錯法', '抓法'], rows: [
  { cells: ['沒在臨界區就 <code>rcu_dereference()</code>', 'B2：<code>suspicious rcu_dereference_check() usage!</code>'] },
  { cells: ['臨界區裡睡覺', '<code>Voluntary context switch…</code>'] },
  { cells: ['沒等寬限期就釋放', 'B2 的 KASAN：<code>slab-use-after-free</code>（本章 lab）'] },
  { cells: ['臨界區裡呼叫 <code>synchronize_rcu()</code>', 'lockdep：<code>Illegal synchronize_rcu()…</code>'] },
  { cells: ['指標帶出臨界區又沒拿 reference', 'KASAN，但只在剛好撞上時；靠 code review'] } ] })
.conclude('<b>手法：把「呼叫前提」寫成可執行的斷言</b>，開除錯組態時檢查，正式組態不花成本。', { proof: '在 B2 跑 <code>mode=nolock</code> 印出 <code>rcu10.c:&lt;行號&gt; suspicious rcu_dereference_check() usage!</code>；B1 同一支程式沒有任何訊息。' })

.verify('<p><code>apps/ch10-lab/lab.sh b1</code> 的 <code>mode=preempt</code>：讀者在 CPU1，寫者在 CPU0 呼叫 <code>synchronize_rcu()</code>，同時一個 <code>SCHED_FIFO</code> task 搶走讀者 50 ms。</p><pre>ch10 hog: SCHED_FIFO task takes cpu1\nch10 reader: nesting=1 blocked=1 on cpu1\nch10 reader: after unlock nesting=0 blocked=0\nch10 writer: synchronize_rcu took 261 ms\nch10-reader-105 [001] dN.2. 4.545718: rcu_preempt_task: rcu_preempt -639 105\nch10-reader-105 [001] d..1. 4.801238: rcu_unlock_preempted_task: rcu_preempt -639 105</pre><p>對照總目標：讀者被搶走時登記（第一個事件），寬限期在 CPU1 已經可以回報的情況下仍然等它，直到 unlock 時下串列（第二個事件）。時間、pid 和序號每次不同。</p>')
.next('一般的 RCU 是全系統共用的，所以不准睡。可是有些讀者非睡不可，例如走訪時要配置記憶體的通知鏈。下一回看 SRCU 怎麼讓它們睡。')
.emit();
