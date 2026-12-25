'use strict';
const { P, series, r, CORE, SCHED } = require('./common.js');

P.chapter({ series, n: 4 })
.recall('上回說到：<code>select_task_rq()</code> 選好了 CPU。假設是 CPU1，而執行喚醒的是 CPU0。task 是 <code>TASK_WAKING</code>，還不在任何隊伍上。')

.section('不為了放一個 task 去搶別人的鎖', {
  goal: '依情況決定：喚醒者自己入隊，或交給目標 CPU 入隊。',
  problem: '直接的做法是 CPU0 拿 CPU1 的 rq 鎖，把 task 插進去。這會把 CPU1 的鎖、rbtree、統計欄位的 cache line 全部拉到 CPU0，CPU1 之後又要拉回去。喚醒很頻繁時，鎖的爭用和 cache line 來回就是主要成本。' })
.code({ file: CORE, fn: 'static inline bool ttwu_queue_cond(struct task_struct *p, int cpu)', from: 'if (!cpu_active(cpu))', to: 'if (!cpu_rq(cpu)->nr_running)', title: 'ttwu_queue_cond()（節錄）',
  focus: { a: 'if (!cpu_active(cpu))', m: 'if (!cpumask_test_cpu(cpu, p->cpus_ptr))', llc: { has: 'if (!cpus_share_cache(this_cpu, cpu))', refs: ['r1'] }, self: { has: 'if (cpu == this_cpu)', refs: ['r2'] }, idle: { has: 'if (!cpu_rq(cpu)->nr_running)', refs: ['r3'] } } })
.p('前面兩個是安全條件，後面三個是效能條件：')
.fig({ type: 'table', id: 'cond', cols: ['情況', '做法', '理由'], rows: [
    { id: 'r1', cells: ['目標跟我不共享 cache', '交給它', '避免跨 cache 搬資料'] },
    { id: 'r2', cells: ['目標就是我', '自己做', '資料本來就在這'] },
    { id: 'r3', cells: ['共享 cache，目標沒有 task 在隊伍上', '交給它', '它閒著（或快閒了），讓它付入隊成本'] },
    { cells: ['共享 cache，目標正忙', '自己拿鎖做', '不為此打斷它'] } ] })
.p('外層還有一個開關 <code>TTWU_QUEUE</code>。非 <code>PREEMPT_RT</code> 的 kernel 預設開。', { cite: [CORE, 'if (sched_feat(TTWU_QUEUE) && ttwu_queue_cond(p, cpu)) {'] })
.conclude('<b>手法：把工作送到資料所在的 CPU 做</b>，而不是把資料搬來自己這裡。',
  { proof: '下面驗收的 200 次喚醒，預設值下 CPU1 收到 205 次 function call IPI，0 次 reschedule IPI。' })

.section('用一條無鎖串列把 task 交過去', {
  goal: '交接不拿任何 rq 鎖；一批交接只發一次中斷。',
  problem: '交接需要一個多個 CPU 可以同時寫、只有目標 CPU 讀的容器。用有鎖的串列，又回到爭鎖。每交一個就發一次中斷，中斷本身也很貴。' })
.code({ file: CORE, fn: 'static void __ttwu_queue_wakelist(struct task_struct *p, int cpu, int wake_flags)',
  focus: { m: 'p->sched_remote_wakeup = !!(wake_flags & WF_MIGRATED);', pend: { has: 'WRITE_ONCE(rq->ttwu_pending, 1);', refs: ['inbox-pend'] }, q: { has: '__smp_call_single_queue(cpu, &p->wake_entry.llist);', refs: ['inbox-list'] } } })
.p('<code>p-&gt;wake_entry</code> 是嵌在 task 裡的 lockless list 節點。<code>WF_MIGRATED</code> 得先存進 task，因為參數帶不過去。<code>ttwu_pending</code> 讓別人知道「這顆 CPU 馬上有事做了」，挑 CPU 時不再當它是閒的。')
.p('入列函式是所有跨 CPU 函式呼叫共用的：')
.code({ file: 'kernel/smp.c', fn: 'void __smp_call_single_queue(int cpu, struct llist_node *node)', from: 'if (llist_add(node, &per_cpu(call_single_queue, cpu)))', to: 'send_call_function_single_ipi(cpu);', title: '__smp_call_single_queue()（節錄）', focus: { a: 'if (llist_add(node, &per_cpu(call_single_queue, cpu)))' } })
.p('<code>llist_add()</code> 用 <code>cmpxchg</code> 推到串列頭，回傳「原本是不是空的」。<b>只有第一個放的人發 IPI</b>；之後的人知道中斷已經在路上。')
.p('下圖把 CPU1 的 <code>call_single_queue</code> 畫成收件匣。看兩顆 CPU 先後放 task 時，誰要發 IPI。')
.fig({ type: 'anim', id: 'inbox',
  title: '收件匣原本是空的，才需要發 IPI',
  alt: 'CPU0 和 CPU2 各放一個 task 進 CPU1 的收件匣，只有先放的 CPU0 送 IPI；CPU1 一次取走兩個，放進自己的隊伍',
  width: 390, height: 316,
  legend: '情境是舉例：T0、T2 都只准在 CPU1 上跑。CPU2 也會寫 ttwu_pending，圖中省略。前兩行由放的人執行，第三行由 CPU1 執行。',
  code: { cite: 'kernel/smp.c', lines: [
    'if (llist_add(node, &per_cpu(call_single_queue, cpu)))', 'send_call_function_single_ipi(cpu);', 'entry = llist_del_all(head);' ] },
  items: {
    c0: { shape: 'box', x: 56, y: 32, w: 92, h: 46, label: 'CPU0', sub: '要叫醒 T0' },
    c2: { shape: 'box', x: 56, y: 94, w: 92, h: 46, label: 'CPU2', sub: '要叫醒 T2' },
    c1: { shape: 'box', x: 322, y: 32, w: 112, h: 46, label: 'CPU1', sub: '睡著', tone: 'mute' },
    n: { shape: 'text', x: 212, y: 63, label: 'IPI 次數：0', size: 15 },
    list: { shape: 'box', x: 195, y: 170, w: 374, h: 78 },
    ln: { shape: 'text', x: 18, y: 147, label: 'CPU1 的收件匣（call_single_queue）', anchor: 'start', size: 14 },
    empty: { shape: 'text', x: 46, y: 184, label: '空的', size: 14 },
    rq: { shape: 'box', x: 195, y: 264, w: 374, h: 84 },
    rn: { shape: 'text', x: 18, y: 239, label: 'CPU1 的隊伍（rq）', anchor: 'start', size: 14 },
    pend: { shape: 'box', x: 294, y: 278, w: 156, h: 34, label: 'ttwu_pending：0' },
    t0: { shape: 'box', x: 136, y: 32, w: 46, h: 32, label: 'T0', tone: 'accent' },
    t2: { shape: 'box', x: 136, y: 94, w: 46, h: 32, label: 'T2', tone: 'accent' } },
  edges: { ipi: { from: 'c0', to: 'c1', label: 'IPI' } },
  hidden: ['ipi'],
  steps: [
    { say: 'CPU1 閒著。CPU0 和 CPU2 各有一個 task 要交給它。收件匣是空的。' },
    { say: 'CPU0 先把 ttwu_pending 設成 1。別人挑 CPU 時，不再當 CPU1 是閒的。', set: { pend: { label: 'ttwu_pending：1', tone: 'warn' } }, hot: ['pend'] },
    { say: 'CPU0 把 T0 放進收件匣。放之前是空的，所以 llist_add() 回傳 true。', line: 0, set: { t0: { x: 46, y: 184 }, c0: { sub: '已交出 T0' } }, hide: ['empty'], hot: ['t0'] },
    { say: '第一個放的人負責通知：CPU0 送出一次 IPI。', line: 1, show: ['ipi'], set: { n: { label: 'IPI 次數：1' } }, hot: ['ipi', 'n'] },
    { say: 'CPU2 也放進 T2。收件匣原本就有東西，表示已經有人負責送 IPI，不必再送。', line: 0, set: { t2: { x: 104, y: 184 }, c2: { sub: '已交出 T2' } }, hot: ['t2'] },
    { say: 'CPU1 進中斷，一次把整串取走。收件匣又空了。', line: 2, hide: ['ipi'], show: ['empty'], set: { c1: { sub: '處理中斷', tone: 'ok' }, t0: { x: 293, y: 94 }, t2: { x: 351, y: 94 } }, hot: ['t0', 't2'] },
    { say: 'CPU1 拿一次自己的 rq 鎖，把 T0、T2 都放進自己的隊伍。', set: { t0: { x: 46, y: 278 }, t2: { x: 104, y: 278 } }, hot: ['t0', 't2'] },
    { say: '最後才把 ttwu_pending 清成 0。兩次交接，只用了一次 IPI。', set: { pend: { label: 'ttwu_pending：0', tone: 'plain' } }, hot: ['pend'] } ],
})
.p('後面的人只要放進去就能走。CPU1 取走整串之後才來的人，會看到空的收件匣，再發一次 IPI。')
.conclude('<b>手法：lockless list 加上「空變非空才通知」</b>，多個生產者的通知自動合併。',
  { proof: '驗收的 GDB 停在目標端時 <code>rq-&gt;ttwu_pending=1</code>。' })

.section('讓目標 CPU 自己入隊', {
  goal: 'CPU1 在中斷裡把串列上的 task 全部放進自己的隊伍。',
  problem: 'IPI 到了。CPU1 要處理串列上的每一個 task，而且要在它們的舊 CPU 完全放手之後。' })
.p('「放手」在正常流程裡已經成立：喚醒者交給 wakelist 之前，不是等過 <code>on_cpu=0</code>，就是交給正在跑它的那顆 CPU 自己，而該 CPU 要切換完、開中斷後才收得到 IPI。所以迴圈裡的 <code>on_cpu</code> 等待和 CPU 編號修正都包在 <code>WARN_ON_ONCE</code> 裡，是防禦路徑，走到就代表有 bug。', { cite: [CORE, 'if (WARN_ON_ONCE(p->on_cpu))'] })
.code({ file: CORE, fn: 'void sched_ttwu_pending(void *arg)',
  focus: { lk: 'rq_lock_irqsave(rq, &rf);', loop: 'llist_for_each_entry_safe(p, t, llist, wake_entry.llist) {', oc: 'smp_cond_load_acquire(&p->on_cpu, !VAL);', act: 'ttwu_do_activate(rq, p, p->sched_remote_wakeup ? WF_MIGRATED : 0, &rf);', clr: 'WRITE_ONCE(rq->ttwu_pending, 0);' } })
.p('拿一次自己的鎖，處理一整批。迴圈用 <code>_safe</code> 版本，因為入隊後那個節點隨時可能被重用。<code>ttwu_pending</code> <b>最後</b>才清：先清的話，有一小段時間 <code>nr_running=0</code> 又沒有 pending，別的 CPU 會以為它閒著，把更多 task 堆過來。', { cite: [CORE, 'Must be after enqueueing at least once task such that'] })
.p('arm64 端的接收很短。兩種 IPI 在同一個 switch 分開：')
.code({ file: 'arch/arm64/kernel/smp.c', fn: 'static void do_handle_IPI(int ipinr)', from: 'switch (ipinr) {', to: 'generic_smp_call_function_interrupt();', title: 'do_handle_IPI()（節錄）', focus: { r: 'scheduler_ipi();', f: 'generic_smp_call_function_interrupt();' } })
.p('<code>/proc/interrupts</code> 裡的 <code>Rescheduling interrupts</code> 和 <code>Function call interrupts</code> 就是這兩個分支的次數。')
.aside('<p><code>__flush_smp_call_function_queue()</code> 把這類項目（<code>CSD_TYPE_TTWU</code>）留到第三批才處理，一次把整串交給 <code>sched_ttwu_pending()</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：批次處理，一把鎖的取得攤在多個工作上。</b>',
  { proof: 'ftrace 中 <code>sched_wakeup</code> 出現在 <code>&lt;idle&gt;-0 [001]</code> 的中斷脈絡（<code>dNh2.</code> 的 <code>h</code>），不在喚醒者的 CPU0。', cite: ['kernel/smp.c', 'csd_do_func(sched_ttwu_pending, entry, csd);'] })

.section('告訴目標 CPU 該換人了', {
  goal: '目標 CPU 上正在跑的 task 被標記，下一個安全點就會進 schedule()。',
  problem: '入隊不代表會執行。CPU1 可能正在跑別的 task。需要一個跨 CPU 都能設、目標 CPU 一定會檢查的訊號。' })
.p('入隊後的 <code>wakeup_preempt()</code> 決定要不要搶：')
.code({ file: CORE, fn: 'void wakeup_preempt(struct rq *rq, struct task_struct *p, int flags)', focus: { same: 'rq->next_class->wakeup_preempt(rq, p, flags);', hi: '} else if (sched_class_above(p->sched_class, rq->next_class)) {', rc: 'resched_curr(rq);' } })
.p('新來的類別比較高就直接搶；同類別交給類別自己判斷（fair 類比 deadline，Ch6）。決定要搶時走到 <code>__resched_curr()</code>：')
.code({ file: CORE, fn: 'static void __resched_curr(struct rq *rq, int tif)', from: 'if (cpu == smp_processor_id()) {', to: 'trace_sched_wake_idle_without_ipi(cpu);',
  focus: { loc: 'set_ti_thread_flag(cti, tif);', rem: 'need_ipi = set_nr_and_not_polling(cti, tif);', ipi: 'smp_send_reschedule(cpu);' }, title: '__resched_curr()（節錄）' })
.p('做法是在<b>對方正在跑的 task</b> 的 <code>thread_info</code> flags 上設旗標。同一顆 CPU 就只設旗標。別顆 CPU 要看設的是哪一個：<code>TIF_NEED_RESCHED</code> 會送 reschedule IPI，逼它進一次中斷；<code>TIF_NEED_RESCHED_LAZY</code> 只設旗標，<b>不送 IPI</b>，等對方下一次 tick 或回 user space 時處理（idle task 例外，會升級成 <code>TIF_NEED_RESCHED</code>）。arm64 沒有定義 <code>TIF_POLLING_NRFLAG</code>，不能靠對方輪詢旗標省掉 IPI。', { cite: [CORE, 'if (is_idle_task(curr) && tif == TIF_NEED_RESCHED_LAZY)'] })
.p('這個 IPI 的處理函式幾乎什麼都不做，只把旗標併進 <code>preempt_count</code>。真正的切換發生在中斷返回時的 preemption 檢查。', { cite: ['include/linux/sched.h', 'preempt_fold_need_resched();'] })
.aside('<p>上一節的 <code>sched_ttwu_pending()</code> 本身就在 CPU1 上跑，所以它裡面的 <code>resched_curr()</code> 走本地分支，不會再發第二個 IPI。一次遠端喚醒因此只有一種 IPI：走 wakelist 時是 function call，直接入隊且需要立即搶占時是 reschedule；只設 lazy 旗標時沒有 IPI。</p>', { kind: 'note', title: '兩種 IPI 只會出現一種' })
.p('中斷返回到 kernel 模式時，檢查 <code>preempt_count</code> 為 0 且 <code>need_resched()</code>，就直接在返回途中呼叫排程器：')
.code({ file: 'kernel/entry/common.c', fn: 'void irqentry_exit_cond_resched(void)', focus: { c: 'if (!preempt_count()) {', r: 'preempt_schedule_irq();' } })
.p('所以 <code>preempt_disable()</code> 或持有 spinlock 的程式碼不會被 IPI 打斷切走；旗標留著，等 <code>preempt_count</code> 歸零時再處理。Ch6 講的 full／lazy preemption 決定的是「設哪一個旗標」。')
.aside('<p>改這一段要守的三件事。一，<code>resched_curr()</code> 必須持有那條 rq 的鎖（函式開頭有 <code>lockdep_assert_rq_held</code>），否則 <code>rq-&gt;curr</code> 可能在你設旗標時換掉。二，不要自己呼叫 <code>smp_send_reschedule()</code> 而不設旗標：IPI 處理函式什麼都不做，對方不會換人。三，不要假設 IPI 一定送出：旗標已經設過就直接返回，lazy 旗標也不送。</p>', { kind: 'warn', title: '改這段前要知道' })
.conclude('<b>手法：遠端只設旗標（急的才敲門），切換永遠由本地 CPU 在安全點自己做。</b>',
  { proof: '關掉 <code>TTWU_QUEUE</code> 後，CPU1 的 reschedule IPI 從 0 變成 199（200 次喚醒）。' })

.section('讓睡著的 CPU 醒來後真的換人', {
  goal: 'idle 的 CPU 收到中斷後離開 idle 迴圈，跑被叫醒的 task。',
  problem: '最常見的目標是 idle CPU，它停在 <code>wfi</code> 裡。中斷讓它從指令返回，但返回後還在 idle task 的迴圈中。' })
.p('<code>do_idle()</code> 的迴圈條件是 <code>while (!need_resched())</code>。旗標設了就跳出來：')
.code({ file: 'kernel/sched/idle.c', fn: 'static void do_idle(void)', from: 'preempt_set_need_resched();', to: 'schedule_idle();', title: 'do_idle()（節錄：離開迴圈之後）',
  focus: { c: '__current_clr_polling();', mb: 'smp_mb__after_atomic();', f: 'flush_smp_call_function_queue();', s: 'schedule_idle();' } })
.p('呼叫 <code>schedule_idle()</code> 之前，先把串列上還沒處理的項目清一次，這樣剛交來的 task 能進這一次的挑選。')
.p('把整次喚醒排在時間軸上，比較兩種做法。看藍色的「入隊」落在哪一顆 CPU。')
.fig({ type: 'timeline', id: 'who',
  title: '入隊由誰做，決定送哪一種 IPI',
  alt: '兩組時間軸。自己放：CPU0 拿 CPU1 的鎖入隊、設旗標，送 reschedule IPI。交給對方：CPU0 只掛收件匣，送 function call IPI，CPU1 在中斷裡入隊、設旗標',
  width: 390, height: 292,
  legend: '示意，不按比例，也不表示哪一種比較快。假設 CPU1 閒著，正在跑 idle task。設旗標時鎖還在手上，之後才放（沒有畫）。',
  items: {
    ta: { shape: 'text', x: 8, y: 16, label: '自己放（NO_TTWU_QUEUE）', anchor: 'start', size: 15 },
    a0: { shape: 'text', x: 8, y: 66, label: 'CPU0', anchor: 'start', size: 14 },
    a1: { shape: 'text', x: 8, y: 104, label: 'CPU1', anchor: 'start', size: 14 },
    aenq: { shape: 'bar', x: 52, y: 66, w: 150, h: 28, label: '拿 CPU1 的鎖，入隊', tone: 'accent' },
    aflag: { shape: 'bar', x: 202, y: 66, w: 56, h: 28, label: '設旗標', tone: 'warn' },
    afree: { shape: 'bar', x: 258, y: 66, w: 124, h: 28, label: '去做別的事', tone: 'mute' },
    asleep: { shape: 'bar', x: 52, y: 104, w: 206, h: 28, label: '睡著', tone: 'mute' },
    airq: { shape: 'bar', x: 258, y: 104, w: 46, h: 28, label: '中斷' },
    arun: { shape: 'bar', x: 304, y: 104, w: 78, h: 28, label: '換人', tone: 'ok' },
    aipi: { shape: 'vline', x: 258, y: 85, h: 74 },
    ail: { shape: 'text', x: 258, y: 38, label: 'IPI：reschedule', size: 14 },
    tb: { shape: 'text', x: 8, y: 156, label: '交給對方（預設）', anchor: 'start', size: 15 },
    b0: { shape: 'text', x: 8, y: 206, label: 'CPU0', anchor: 'start', size: 14 },
    b1: { shape: 'text', x: 8, y: 244, label: 'CPU1', anchor: 'start', size: 14 },
    bput: { shape: 'bar', x: 52, y: 206, w: 72, h: 28, label: '放收件匣' },
    bfree: { shape: 'bar', x: 124, y: 206, w: 258, h: 28, label: '去做別的事', tone: 'mute' },
    bsleep: { shape: 'bar', x: 52, y: 244, w: 72, h: 28, label: '睡著', tone: 'mute' },
    benq: { shape: 'bar', x: 124, y: 244, w: 150, h: 28, label: '拿 CPU1 的鎖，入隊', tone: 'accent' },
    bflag: { shape: 'bar', x: 274, y: 244, w: 56, h: 28, label: '設旗標', tone: 'warn' },
    brun: { shape: 'bar', x: 330, y: 244, w: 52, h: 28, label: '換人', tone: 'ok' },
    bipi: { shape: 'vline', x: 124, y: 225, h: 74 },
    bil: { shape: 'text', x: 124, y: 178, label: 'IPI：function call', size: 14 },
    birq: { shape: 'text', x: 227, y: 274, label: '這兩件都在中斷裡做', size: 14 } },
  edges: {},
  hot: ['aenq', 'benq'],
})
.p('兩種做法都要入隊和設旗標。CPU0 自己做，就只需要叫 CPU1 換人；交給 CPU1 做，就要叫它來收。<code>sched_wakeup</code> 由做入隊的那顆 CPU 印出，所以下面驗收裡，自己放的印在 <code>[000]</code>，交給對方的印在 <code>[001]</code>。', { cite: [CORE, 'trace_sched_wakeup(p);'] })
.aside('<p>有些架構（例如 x86 的 <code>mwait</code>）讓 idle CPU 輪詢 <code>thread_info</code> flags。這種 CPU 設了 <code>TIF_POLLING_NRFLAG</code>，喚醒者只要寫旗標就能叫醒它，不用送 IPI；<code>call_function_single_prep_ipi()</code> 就是做這個判斷，ftrace 事件是 <code>sched_wake_idle_without_ipi</code>。arm64 走不到這條路，所以叫醒 idle CPU 不能省掉 IPI。</p>', { kind: 'deep', title: '進階（可跳過）：有 polling 的架構' })
.conclude('喚醒延遲包含 IPI、離開 idle、入隊、挑選四段；量延遲時要知道自己量到哪幾段。',
  { proof: 'ftrace 中一次喚醒的 <code>sched_waking</code>（CPU0）到 <code>sched_wakeup</code>（CPU1）相差約 0.1 ms。這是 TCG 的數字，只用來看順序，不代表實機。' })

.verify('<p>跑 <code>apps/ch07-lab/lab.sh</code>（本章 lab）。前兩段比較 IPI 次數，後兩段是 ftrace：</p><pre>== TTWU_QUEUE (default)\nwakeups=200  CPU1 Rescheduling IPI +0  Function call IPI +205\n== NO_TTWU_QUEUE\nwakeups=200  CPU1 Rescheduling IPI +199  Function call IPI +13\n== trace, NO_TTWU_QUEUE\n wake-90  [000] d..3.  8.014670: sched_waking: comm=wake pid=91 prio=120 target_cpu=001\n wake-90  [000] d..4.  8.014720: sched_wakeup: comm=wake pid=91 prio=120 target_cpu=001\n== trace, TTWU_QUEUE\n wake-94  [000] d..3.  9.783137: sched_waking: comm=wake pid=95 prio=120 target_cpu=001\n &lt;idle&gt;-0 [001] dNh2.  9.783322: sched_wakeup: comm=wake pid=95 prio=120 target_cpu=001</pre><p>對照總目標：預設走 wakelist，<code>sched_wakeup</code> 在 CPU1 發生；關掉後由 CPU0 直接入隊，兩行都在 <code>[000]</code>，IPI 換成 reschedule。兩種情況喚醒者都沒有等目標 CPU 回應。</p><p>整條路徑的逐步畫面：<a href="../../codeviz/07-multicore/intro.html">圖解頁</a>。</p>')
.next('放置和通知講完了。但「哪顆比較忙」一直用 <code>cpu_load()</code> 這個數字，它是怎麼來的？下回看 PELT。')
.emit();
