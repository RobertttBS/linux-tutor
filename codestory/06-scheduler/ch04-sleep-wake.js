'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const F = 'kernel/sched/fair.c', FEAT = 'kernel/sched/features.h';
const PE = 'place_entity(struct cfs_rq *cfs_rq, struct sched_entity *se, int flags)';

P.chapter({ series: __dirname + '/series.json', n: 4 })
.recall('runqueue 上的 task 用 <code>vruntime</code> 記帳，挑合格者中 deadline 最早的。前三回的 task 永遠在跑。真實的 task 一直睡了又醒。')

.section('睡前記下欠多少', {
  goal: 'task 離開 runqueue 時，把它的 lag 存下來。',
  problem: 'task 睡著時不在樹上，V 繼續前進。醒來時它的舊 vruntime 可能遠遠落後，直接放回去會長時間獨占 CPU。丟掉舊值當新人，又會讓超支的 task 靠睡一下賴帳。' })
.p('存下的是<b>相對值</b>：<code>vlag = V − v</code>，跟 V 走多遠無關。為了避免極端值，正負兩邊都有上限。上限是「這個 runqueue 上最長的 slice 加一個 tick（HZ=250 時 4 ms）」，再換算成這個 task 的虛擬時間：')
.code({ file: F, fn: 'static s64 entity_lag(struct cfs_rq *cfs_rq, struct sched_entity *se, u64 avruntime)', focus: { lim: 'u64 max_slice = cfs_rq_max_slice(cfs_rq) + TICK_NSEC;', lag: 'vlag = avruntime - se->vruntime;', clamp: 'return clamp(vlag, -limit, limit);' } })
.p('<code>__dequeue_task()</code> 在移出前呼叫 <code>update_entity_lag()</code>，結果存進 <code>se-&gt;vlag</code>。正的代表被虧欠，負的代表多拿了。')
.conclude('<b>手法：存相對量，不存絕對量</b>，基準移動時仍然有意義。',
  { proof: '下一節的量測讀到睡前存下的非零 <code>vlag</code>，放回後的 lag 與它相同。', cite: [F, 'update_entity_lag(cfs_rq, se);', 8300] })

.section('放回去時讓 lag 真的等於存下的值', {
  goal: '喚醒後，這個 task 相對新平均值的 lag 正好是睡前那個數字。',
  problem: '看起來只要 v = V − vlag 就好。但把它加進去之後，V 本身是加權平均，會朝它移動。lag 因此縮水。要怎麼補？' })
.p('推一下。原有總權重 W，新來者權重 w、想要的位置 <code>V − L</code>。加入後平均變成 <code>V − w·L/(W+w)</code>，它的實際 lag 只剩 <code>L·W/(W+w)</code>。要讓結果是 vlag，得先放大成 <code>L = vlag·(W+w)/W</code>：')
.code({ file: F, fn: PE, from: 'if (sched_feat(PLACE_LAG) && nr_queued && se->vlag) {', to: 'if (WARN_ON_ONCE(!load))', title: 'place_entity()（節錄：準備 W）', focus: { gate: 'if (sched_feat(PLACE_LAG) && nr_queued && se->vlag) {', load: 'load = cfs_rq->sum_weight;', cur: 'load += avg_vruntime_weight(cfs_rq, curr->h_load.weight);' }, skip: [['* If we want to place a task and preserve lag', 'vl_i = (W + w_i)*vl\'_i / W']] })
.code({ file: F, fn: PE, from: 'weight = avg_vruntime_weight(cfs_rq, se->h_load.weight);', to: 'se->vruntime = vruntime - lag;', title: 'place_entity()（節錄：放大後擺放）', skip: [['* A heavy entity (relative to the tree)', 'is large. Avoiding the multiplication overflow.']], focus: { inf: { has: 'lag += div64_long(lag * weight, load);', refs: ['pl-c'] }, put: { has: 'se->vruntime = vruntime - lag;', refs: ['pl-c'] } } })
.fig({ type: 'table', id: 'pl', cols: ['做法（W = w 時）', '擺放偏移', '加入後的實際 lag'], rows: [
    { id: 'pl-a', cells: ['直接用 vlag', 'vlag', 'vlag / 2'], cls: 'bad' },
    { id: 'pl-c', cells: ['先放大', 'vlag × 2', 'vlag'], cls: 'ok' } ] })
.p('接著算 deadline。新 fork 的 task 只給半個 slice（<code>PLACE_DEADLINE_INITIAL</code>），因為別人平均也只剩半個。')
.conclude('<b>手法：改變加權平均的操作，要先算出它對平均本身的影響。</b>',
  { proof: '<code>verify/run.sh ch06-place-b1</code>：放回後的 lag 與存下的 <code>vlag</code> 相差在 0.1% 內；那次 <code>W = w</code> 左右，不放大只剩一半。' })

.section('超支的 task 先留在樹上', {
  goal: '欠 CPU 時間的 task 去睡覺，欠帳在睡眠期間慢慢還清。',
  problem: '上一節保存欠帳：睡很久的 task 醒來還是負的，可能因為很久以前多跑一點而被罰。要讓欠帳隨「別人跑了多久」而消失，又不需要定時掃描睡著的 task。' })
.p('<code>DELAY_DEQUEUE</code>：task 要睡覺但不合格時，<b>不移出 runqueue</b>，只標記 <code>sched_delayed</code>。它仍參與 V 的計算，卻不會被真的執行：')
.code({ file: F, fn: 'static bool __dequeue_task(struct rq *rq, struct task_struct *p, int flags)', near: 8291, from: 'bool delay = task_sleep;', to: 'return false;', title: '__dequeue_task()（節錄）', focus: { spec: 'delay = false;', cond: '!entity_eligible(cfs_rq, se)) {', mark: { has: 'set_delayed(se);', refs: ['dq-d'] } } })
.p('等它在樹上被挑中，代表它已經合格，欠帳還清了，這時才真的移出：')
.code({ file: F, fn: 'pick_next_entity(struct rq *rq, bool protect)', from: 'se = pick_eevdf(cfs_rq, protect);', to: 'return se;', title: 'pick_next_entity()（節錄）', focus: { d: 'if (se->sched_delayed) {', out: { has: '__dequeue_task(rq, task_of(se), DEQUEUE_SLEEP | DEQUEUE_DELAYED);', refs: ['dq-o'] } } })
.p('如果在那之前就被喚醒，<code>requeue_delayed_task()</code> 用 <code>DELAY_ZERO</code> 把正的 lag 夾到 0，避免靠睡覺賺到。')
.fig({ type: 'table', id: 'dq', cols: ['階段', '做什麼'], rows: [
    { id: 'dq-s', cells: ['要睡覺，但不合格', '往下走延後路徑'] },
    { id: 'dq-d', cells: ['留在樹上', 'sched_delayed=1'] },
    { id: 'dq-o', cells: ['之後被挑中（V 追上了）', '移出'] },
    { id: 'dq-w', cells: ['之前就被喚醒', '重新入隊，lag 最多為 0'] } ] })
.aside('<p>這代表 <code>__state != 0</code> 的 task 可能仍然 <code>p-&gt;on_rq == 1</code>。寫排程相關程式不能用 <code>on_rq</code> 判斷「它是不是可跑」。<code>rq-&gt;cfs</code> 因此分開記 <code>h_nr_queued</code>（在隊上）和 <code>h_nr_runnable</code>（不含 delayed）。帶 <code>DEQUEUE_SPECIAL</code> 的睡眠狀態不延後，因為它們不能忍受虛假喚醒。</p>', { kind: 'warn' })
.conclude('<b>手法：讓清帳搭挑選的便車</b>，不用另開計時器。',
  { proof: '<code>verify/run.sh ch06-delay-b1</code>：開機中第一次延後時 <code>__state != 0</code>、<code>on_rq=1</code>、<code>vlag &lt; 0</code>。' })

.section('醒來的 task 是否馬上搶', {
  goal: '醒來的 task 只有在 EEVDF 認為它該跑時，才打斷目前的 task。',
  problem: '喚醒很頻繁。一醒就搶，目前的 task 跑不完一個份；完全不搶，互動程式要等目前的 task 讓出；隊上還有別的 task 時，可能再排好幾輪。' })
.p('一般的喚醒，<code>wakeup_preempt_fair()</code> 問一次 <code>pick_next_entity()</code>：<b>現在挑的話，會不會挑到剛醒的這個</b>？')
.code({ file: F, fn: 'static void wakeup_preempt_fair(struct rq *rq, struct task_struct *p, int wake_flags)', from: 'pick:', to: 'resched_curr_lazy(rq);', title: 'wakeup_preempt_fair()（節錄：判定）', focus: { pick: 'nse = pick_next_entity(rq, preempt_action != PREEMPT_WAKEUP_SHORT);', won: 'if (nse == pse)', upd: 'update_protect_slice(cfs_rq, se);', go: 'cancel_protect_slice(se);', flag: 'resched_curr_lazy(rq);' } })
.p('一般喚醒者帶 <code>protect=true</code>，只有 <code>nse == pse</code> 才搶，第 3 回的保護期擋得住它。短 slice 的喚醒者走另一條路（下一節）。<code>SCHED_BATCH</code> 和 <code>SCHED_IDLE</code> 的喚醒者在更前面就返回，不搶任何人。')
.conclude('<b>手法：一般喚醒不另寫搶佔規則，直接問挑選函式。</b>例外只有下一節的短 slice。',
  { proof: '原始碼：<code>/* If @p has become the most eligible task, force preemption */</code> 後接 <code>if (nse == pse) goto preempt;</code>。', cite: [F, 'If @p has become the most eligible task, force preemption'] })

.section('讓怕延遲的 task 說出它要多短', {
  goal: '一個每次只需要一點 CPU 的 task，醒來能更快上場，長期拿到的比例不變。',
  problem: 'nice 能調比例，不能表達「我要得少但要得急」。給它更高權重會多拿 CPU，這不是它要的。' })
.p('<code>sched_setattr()</code> 的 <code>sched_runtime</code> 對 fair task 的意思是<b>自訂 slice</b>，夾在 0.1 ms 到 100 ms：')
.code({ file: F, fn: 'void __setparam_fair(struct task_struct *p, const struct sched_attr *attr)', focus: { c: 'se->custom_slice = 1;', cl: 'se->slice = clamp_t(u64, attr->sched_runtime,' } })
.p('slice 短，<code>dᵢ = vᵢ + slice/wᵢ</code> 就早，比較容易被挑中。權重沒變，長期比例也沒變。<code>PREEMPT_SHORT</code> 再讓「slice 比目前 task 短」的喚醒者走另一條路：')
.code({ file: F, fn: 'static void wakeup_preempt_fair(struct rq *rq, struct task_struct *p, int wake_flags)', from: 'if (sched_feat(PREEMPT_SHORT) && (pse->slice < se->slice)) {', to: 'goto pick;', title: 'wakeup_preempt_fair()（節錄：短 slice）', focus: { s: 'preempt_action = PREEMPT_WAKEUP_SHORT;' } })
.p('走這條路時，上一節的判定有兩處不同。第一，<code>pick_next_entity()</code> 帶 <code>protect=false</code>。第二，就算挑出來的不是它，只要它合格，仍然搶。搶的時候取消目前 task 的保護期，並用 <code>set_short_buddy()</code> 把它記在 <code>cfs_rq-&gt;next</code>。')
.code({ file: F, fn: 'static inline bool set_short_buddy(struct cfs_rq *cfs_rq, struct sched_entity *pse)', focus: { sh: 'if (cfs_rq->next->slice < pse->slice)', set: 'set_next_buddy(cfs_rq, pse);' } })
.p('下一次挑選帶 <code>protect=true</code>。<code>pick_eevdf()</code> 的 <code>PICK_BUDDY</code> 分支看到合格的 <code>next</code> 就直接回傳，不比 deadline，也不看保護期（程式在第 3 回）。')
.fig({ type: 'table', id: 'wp', cols: ['喚醒者', '是否搶佔'], rows: [
    { cells: ['SCHED_BATCH、SCHED_IDLE，或還在 sched_delayed', '不搶'] },
    { cells: ['slice 不比 curr 短，fork 出的新 task', '不搶'] },
    { cells: ['slice 不比 curr 短，一般喚醒', 'protect=true 挑到它才搶'] },
    { cells: ['slice 較短，合格', '搶；取消保護期；記 buddy'], cls: 'hot' },
    { cells: ['slice 較短，不合格', '挑到它才搶；不合格通常挑不到'] } ],
  caption: '依 wakeup_preempt_fair() 的判斷順序。cgroup idle 的情況省略。' })
.fig({ type: 'table', id: 'bd', cols: ['已經有 buddy 時', '誰留下'], rows: [
    { cells: ['舊 buddy 的 slice 較短', '舊的'] },
    { cells: ['新喚醒者的 slice 較短', '新的'] },
    { cells: ['slice 相同', 'deadline 早的；一樣時換新的'] } ],
  caption: 'set_short_buddy() 的覆蓋規則。' })
.aside('<p>想知道某個規則造成什麼影響，不必改 kernel：<code>echo NO_RUN_TO_PARITY &gt; /sys/kernel/debug/sched/features</code> 就能關掉，名字對照 <code>kernel/sched/features.h</code>。這些是除錯開關，不是穩定介面。</p>', { kind: 'note' })
.conclude('<b>手法：把「多少」和「多急」拆成兩個參數。</b>',
  { proof: '未確認：自訂 slice 對喚醒延遲的實際效果。QEMU 的時間不能代表實機，要在實機用 <code>cyclictest</code> 或 <code>perf sched latency</code> 量。', cite: [[F, 'if (attr->sched_runtime) {'], [FEAT, 'Allow wakeup of tasks with a shorter slice to cancel RUN_TO_PARITY']] })

.section('分清喚醒時走哪一條路', {
  goal: '看到一次喚醒，知道它經過哪個函式、有沒有重新擺放。',
  problem: '喚醒的 task 可能完全離開了 runqueue，也可能因為延後而還在樹上。同一段程式怎麼處理兩種？' })
.p('<code>try_to_wake_up()</code> 先看 task 是否還在某個 runqueue 上。還在而且被延後，就帶 <code>ENQUEUE_DELAYED</code> 入隊：')
.code({ file: 'kernel/sched/core.c', fn: 'static int ttwu_runnable(struct task_struct *p, int wake_flags)', from: 'if (!task_on_rq_queued(p))', to: 'ttwu_do_wakeup(p);', title: 'ttwu_runnable()（節錄）', focus: { on: 'if (!task_on_rq_queued(p))', d: { has: 'enqueue_task(rq, p, ENQUEUE_NOCLOCK | ENQUEUE_DELAYED);', refs: ['w-d'] }, pre: 'wakeup_preempt(rq, p, wake_flags | WF_TTWU_RQ);' } })
.code({ file: F, fn: 'enqueue_task_fair(struct rq *rq, struct task_struct *p, int flags)', near: 8157, from: 'if (flags & ENQUEUE_DELAYED) {', to: 'return;', toNear: 8182, title: 'enqueue_task_fair()（節錄）', focus: { r: { has: 'requeue_delayed_task(cfs_rq, se);', refs: ['w-d'] } } })
.fig({ type: 'table', id: 'w', cols: ['醒來時的狀態', '路徑', 'lag 怎麼來'], rows: [
    { id: 'w-d', cells: ['sched_delayed（還在樹上）', 'requeue_delayed_task()', '現算，正值夾到 0'] },
    { cells: ['不在 runqueue 上', 'place_entity() + __enqueue_entity()', '睡前存的 vlag'] } ] })
.p('不在任何 runqueue 上的 task 走完整路徑：選 CPU（第 7 章）、拿目標 rq 的鎖、<code>enqueue_task_fair()</code>、<code>place_entity()</code>、插樹。')
.conclude('<b>手法：延後的代價是喚醒路徑要分兩種情況</b>；改這裡的人兩種都要測。',
  { proof: '<code>enqueue_task_fair()</code> 裡有 <code>WARN_ON_ONCE(!task_new && se->sched_delayed);</code>：delayed 的喚醒必須先被上面處理掉。', cite: [F, 'WARN_ON_ONCE(!task_new && se->sched_delayed);'] })

.verify('<p>兩個量測各看一半：</p><pre>ch06 place: lag after enqueue == saved vlag (within 0.1%): 1\nch06 delayed: __state!=0: 1, on_rq=1, p->on_rq=1, vlag&lt;0: 1</pre>' +
  '<p>對照總目標：醒來的 task 帶著睡前的 lag（<code>PLACE_LAG</code>）；超支的 task 先留著還帳（<code>DELAY_DEQUEUE</code>）；保護期由 <code>RUN_TO_PARITY</code> 提供；怕延遲的用短 slice。</p>')
.next('喚醒路徑只是「立旗標」。旗標立了，什麼時候真的換人？下回看 preemption。')
.emit();
