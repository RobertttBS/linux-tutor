'use strict';
const { P, series, r, UPD, TREE, PLUG } = require('./common.js');

P.chapter({ series, n: 2 })
.recall('上回說到：寫者用一次 release 寫入換掉指標，讀者用一次 <code>READ_ONCE</code> 取指標。舊版本已經沒有新的讀者找得到，但換指標<b>之前</b>就拿到它的讀者可能還在用。')
.section('只等換指標之前就開始的讀者', {
  goal: '寫者知道要等哪些人，而且這個集合不會一直長大。',
  problem: '如果寫者等到「目前沒有任何讀者」，在忙碌的系統上這一刻可能永遠不來，因為新讀者一直進場。但新讀者拿到的是新指標，根本不需要等它們。' })
.p('RCU 的定義是：<b>寬限期（grace period，程式裡縮寫成 gp）是一段時間，長到所有在它開始之前就已經在臨界區裡的讀者都離開了。</b>之後才開始的讀者不算。')
.p('下圖有三個讀者。看寫者等了誰、沒等誰。')
.fig({ type: 'anim', id: 'gp',
  title: '寬限期只等「換指標之前就在讀」的人',
  alt: '時間軸：寫者換指標後呼叫 synchronize_rcu，等讀者 1 和讀者 2 離開就釋放舊物件，不等後來才開始的讀者 3',
  width: 390, height: 290,
  legend: '橫軸是時間，示意不按比例。寬限期實際結束的時間可能更晚。讀者 3 讀到的是新物件。',
  code: { cite: 'Documentation/RCU/whatisRCU.rst', lines: [
    'rcu_assign_pointer(gbl_foo, new_fp);', 'synchronize_rcu();', 'kfree(old_fp);' ] },
  items: {
    l1: { shape: 'text', x: 8, y: 50, label: '讀者 1', anchor: 'start', size: 14 },
    l2: { shape: 'text', x: 8, y: 100, label: '讀者 2', anchor: 'start', size: 14 },
    l3: { shape: 'text', x: 8, y: 150, label: '讀者 3', anchor: 'start', size: 14 },
    lw: { shape: 'text', x: 8, y: 210, label: '寫者', anchor: 'start', size: 14 },
    r1: { shape: 'bar', x: 66, y: 50, w: 64, h: 28, tone: 'warn' },
    r2: { shape: 'bar', x: 102, y: 100, w: 28, h: 28, tone: 'warn' },
    r3: { shape: 'bar', x: 195, y: 150, w: 1, h: 28, tone: 'ok' },
    gp: { shape: 'bar', x: 138, y: 210, w: 1, h: 28, tone: 'accent' },
    now: { shape: 'vline', x: 130, y: 128, h: 210 },
    nl: { shape: 'text', x: 130, y: 252, label: '現在', size: 14 },
    pub: { shape: 'text', x: 138, y: 276, label: '換指標', size: 14 },
    free: { shape: 'text', x: 312, y: 276, label: 'kfree(old_fp)', size: 14 } },
  edges: {},
  hidden: ['r3', 'gp', 'pub', 'free'],
  steps: [
    { say: '讀者 1 和讀者 2 已經在臨界區裡，手上可能拿著舊物件。' },
    { say: '寫者把指標換成新物件。舊物件還不能釋放，因為有人可能正在讀。', line: 0, show: ['pub'], hot: ['pub'],
      set: { now: { x: 138 }, nl: { x: 138 }, r1: { w: 72 }, r2: { w: 36 } } },
    { say: '寫者呼叫 synchronize_rcu() 後睡著，等寬限期過去。', line: 1, show: ['gp'], hot: ['gp'],
      set: { now: { x: 180 }, nl: { x: 180 }, gp: { w: 42 }, r1: { w: 114 }, r2: { w: 78 } } },
    { say: '讀者 1 離開。讀者 3 才剛開始，它只看得到新物件，所以寫者不必等它。', line: 1, show: ['r3'], hot: ['r3'],
      set: { now: { x: 238 }, nl: { x: 238 }, gp: { w: 100 }, r1: { w: 144, tone: 'mute' }, r2: { w: 136 }, r3: { w: 43 } } },
    { say: '讀者 2 也離開了。換指標之前就在讀的人都走了。', line: 1, hot: ['r2'],
      set: { now: { x: 296 }, nl: { x: 296 }, gp: { w: 158 }, r2: { w: 186, tone: 'mute' }, r3: { w: 101 } } },
    { say: '寬限期結束，寫者醒來釋放舊物件。讀者 3 還在讀，但它拿的是新物件。', line: 2, show: ['free'], hot: ['free'],
      set: { now: { x: 312 }, nl: { x: 312 }, gp: { w: 174 }, r3: { w: 117 } } } ],
})
.p('寬限期蓋住讀者 1 和 2。讀者 3 拿到的是新版本，它還沒離開也沒關係。')
.p('最直接的用法是 <code>synchronize_rcu()</code>：換指標、呼叫它、回來以後 <code>kfree</code>。它會<b>睡覺</b>，直到一個完整的寬限期過去。')
.code({ file: TREE, fn: 'void synchronize_rcu(void)', from: 'RCU_LOCKDEP_WARN(lock_is_held(&rcu_bh_lock_map) ||', to: 'synchronize_rcu_normal();', title: 'synchronize_rcu()（節錄）',
  focus: { bad: '"Illegal synchronize_rcu() in RCU read-side critical section");', exp: 'synchronize_rcu_expedited();', norm: 'synchronize_rcu_normal();' } })
.p('lockdep 會抓「在臨界區裡呼叫它」這種自我死結。<code>synchronize_rcu_normal()</code> 預設在呼叫者的 stack 上放一個 <code>rcu_synchronize</code>（裡面是 completion），登記一個寬限期需求，然後睡在 completion 上。', { cite: [TREE, 'wait_for_completion(&rs.completion);'] })
.aside('<p><code>synchronize_rcu_expedited()</code> 用主動打擾其他 CPU 的方式把寬限期催快，代價是干擾全系統。開機參數或 <code>sysfs</code> 也能讓一般呼叫全走這條。驅動程式不要因為「嫌慢」就改用它；先想能不能改成 <code>call_rcu()</code>。</p>', { kind: 'deep', title: '進階（可跳過）：expedited 版本' })
.conclude('寬限期只需要蓋住<b>已經存在的</b>讀者，所以讀者源源不絕也不會讓寫者餓死。', { proof: '<code>mode=gp</code>：讀者停 200 ms，寫者印 <code>kfree old after 200 ms</code> 上下（B1 實測 200～212 ms）。' })

.section('不追蹤讀者也知道他們走了', {
  goal: '只觀察每顆 CPU 做了什麼，就推得出舊讀者已經離開。',
  problem: '讀者沒有向任何人登記。寫者看不到他們。需要找一個「某顆 CPU 做了這件事，就代表它身上換指標前的讀者已經結束」的事件。' })
.p('這種事件叫 <b>quiescent state（QS）</b>：CPU 處在一個不可能身在讀端臨界區的狀態。規則「臨界區裡不能自願睡覺」讓一些事件可以當成 QS，例如切換、跑使用者程式、idle。')
.p('下圖標「過了」的地方，就是那顆 CPU 在寬限期開始後第一次經過 QS（安全點）。看寬限期等到哪一個「過了」才結束。')
.fig({ type: 'timeline', id: 'each',
  title: '每顆 CPU 都過一次安全點，舊讀者就都走了',
  alt: '時間軸：寬限期開始後，CPU2 本來就在 idle，CPU0 做了一次切換，CPU1 最後才離開舊讀者去跑使用者程式，三顆都過了寬限期才結束',
  width: 390, height: 300,
  legend: '不按比例，省略記錄和回報需要的時間。讀者被搶佔的情況見第 4 回。',
  items: {
    l0: { shape: 'text', x: 8, y: 72, label: 'CPU0', anchor: 'start', size: 14 },
    l1: { shape: 'text', x: 8, y: 136, label: 'CPU1', anchor: 'start', size: 14 },
    l2: { shape: 'text', x: 8, y: 200, label: 'CPU2', anchor: 'start', size: 14 },
    lg: { shape: 'text', x: 8, y: 258, label: '寬限期', anchor: 'start', size: 14 },
    o0: { shape: 'bar', x: 62, y: 72, w: 112, h: 28, label: '舊讀者', tone: 'warn' },
    sw: { shape: 'bar', x: 174, y: 72, w: 44, h: 28, label: '切換', tone: 'accent' },
    n0: { shape: 'bar', x: 218, y: 72, w: 164, h: 28, label: '新讀者', tone: 'ok' },
    o1: { shape: 'bar', x: 62, y: 136, w: 206, h: 28, label: '舊讀者', tone: 'warn' },
    us: { shape: 'bar', x: 268, y: 136, w: 114, h: 28, label: '使用者程式', tone: 'accent' },
    id: { shape: 'bar', x: 62, y: 200, w: 320, h: 28, label: 'idle', tone: 'accent' },
    gp: { shape: 'bar', x: 88, y: 258, w: 180, h: 28, label: '等三顆都過', tone: 'plain' },
    st: { shape: 'vline', x: 88, y: 150, h: 244 },
    sl: { shape: 'text', x: 88, y: 14, label: '寬限期開始', size: 14 },
    p0: { shape: 'text', x: 196, y: 43, label: '過了', size: 14 },
    p1: { shape: 'text', x: 286, y: 107, label: '過了', size: 14 },
    p2: { shape: 'text', x: 108, y: 171, label: '過了', size: 14 } },
  edges: {}, hot: ['p1'] })
.p('最慢的 CPU1 也過了，寬限期才能結束。CPU0 上的新讀者還在讀，但 CPU0 早就算過了。各種 QS 和推論的理由整理在下表：')
.fig({ type: 'table', id: 'qs', title: '哪些算 quiescent state', cols: ['事件', '為什麼可以推論', '誰記下來'], rows: [
  { id: 'q-cs', cells: ['context switch', '自願切換在臨界區裡是禁止的（被搶佔的情況見第 4 回）', '<code>rcu_note_context_switch()</code>'] },
  { id: 'q-user', cells: ['CPU 在跑使用者程式', '使用者空間沒有 kernel 的臨界區', 'tick'] },
  { id: 'q-idle', cells: ['CPU 在 idle', 'idle loop 不在臨界區裡', 'tick，或寬限期 kthread 代查（第 3 回）'] },
  { id: 'q-tick', cells: ['tick 打斷的地方沒有臨界區，也沒關搶佔或 softirq', '巢狀計數是 0，<code>preempt_count</code> 也沒有記錄', 'tick'] } ] })
.p(`每次 timer tick 都會問一次。PREEMPT_RCU 的版本看兩樣東西：${r('q-tick', '巢狀計數和 preempt_count')}。`)
.code({ file: PLUG, fn: 'static void rcu_flavor_sched_clock_irq(int user)', near: 834, from: 'if (rcu_preempt_depth() > 0 ||', to: 'rcu_qs(); /* Report immediate QS. */', title: 'rcu_flavor_sched_clock_irq()（節錄）',
  focus: { busy: { has: 'if (rcu_preempt_depth() > 0 ||', refs: ['q-tick'] }, ok: { has: 'rcu_qs(); /* Report immediate QS. */', refs: ['q-tick', 'q-user', 'q-idle'] } } })
.p('<code>rcu_qs()</code> 只改本 CPU 的旗標：<code>rcu_data.cpu_no_qs.b.norm = false</code>。沒有鎖、沒有通知別人。往上回報是之後的事，下一回看。', { cite: [PLUG, 'this_cpu_write(rcu_data.cpu_no_qs.b.norm, false);', 303] })
.p(`context switch 那條路在排程器裡：<code>__schedule()</code> 關中斷後第一批做的事，就是通知 RCU（${r('q-cs', '上表第一列')}）。`, { cite: ['kernel/sched/core.c', 'rcu_note_context_switch(preempt);'] })
.aside('<p>關搶佔、關中斷、softirq 處理中，這些區段裡不會發生 context switch，也不會被記成 QS。原因不同：關搶佔和 softirq 讓 <code>preempt_count</code> 不是 0，tick 看到就不記；關中斷不改 <code>preempt_count</code>，而是 tick 和切換根本進不來。所以從 v5.0 起，它們自動也是 RCU 讀端臨界區。舊程式裡的 <code>rcu_read_lock_sched()</code> 和 <code>rcu_read_lock_bh()</code> 現在跟一般 RCU 共用同一套寬限期。</p>', { kind: 'deep', title: '進階（可跳過）：關搶佔的區段也是讀者' })
.p('反面就是改 kernel 時要守的規則：<b>在臨界區裡，或關著中斷、搶佔、softirq 時空轉很久，會擋住全系統的寬限期。</b>B1 這種可搶佔的 kernel，其他地方的長迴圈不會擋，因為 tick 會記成 QS。實測一個 kthread 在臨界區外空轉 5 秒，這段期間 <code>synchronize_rcu()</code> 只等了 72 ms，逾時調成 3 秒也沒有 stall 警告（<code>mode=nocs</code>）。非搶佔式 kernel 沒有這層保護，對照表在第 3 回第 5 節。擋住超過 <code>CONFIG_RCU_CPU_STALL_TIMEOUT</code> 秒（B1 是 21）會印 RCU CPU stall 警告。看到這個警告，先查哪顆 CPU 一直在臨界區裡，或一直關著中斷、搶佔、softirq。', { cite: [['Documentation/RCU/stallwarn.rst', 'A CPU looping in an RCU read-side critical section.'], ['Documentation/RCU/stallwarn.rst', 'For !CONFIG_PREEMPTION kernels, a CPU looping anywhere in the'], [PLUG, 'rcu_qs(); /* Report immediate QS. */']] })
.conclude('<b>手法：把「追蹤每個物件的使用者」換成「等每個執行者經過一個已知安全點」。</b>', { proof: '第 3 回的 ftrace 能看到每顆 CPU 的 <code>cpuqs</code> 事件出現後，才有對應的回報。' })

.section('不能睡的寫者改用 callback', {
  goal: '寫者登記「寬限期過後替我做這件事」就繼續往下走。',
  problem: '中斷處理常式、持有 spinlock 的程式不能呼叫會睡的 <code>synchronize_rcu()</code>。更新很頻繁時，每次都睡一個寬限期，吞吐量也受不了。' })
.p('<code>call_rcu(head, func)</code> 把一個 <code>rcu_head</code> 掛到<b>本 CPU</b> 的 callback 清單就返回。<code>rcu_head</code> 嵌在你的結構裡（Ch2 的 intrusive 手法），只有兩個指標，所以登記不需要配置記憶體、不會失敗。')
.code({ file: 'include/linux/types.h', fn: 'struct callback_head {', focus: { n: 'struct callback_head *next;', f: { has: 'void (*func)(struct callback_head *head);' } } })
.p('清單分成四段，依「要等哪一個寬限期」排：', { cite: ['include/linux/rcu_segcblist.h', 'Index values for segments in rcu_segcblist structure.', 30] })
.p('這份清單是 <code>rdp->cblist</code>。看第 3 個寬限期結束時，哪幾段往前移。')
.fig({ type: 'tree', id: 'seg',
  title: '寬限期結束，callback 整段往前移一格',
  alt: '上排第 3 個寬限期進行中，WAIT 段有 A、B，NEXT_READY 段有 C；下排第 3 個結束後，A、B 到了 DONE 段，C 到了 WAIT 段，D 留在 NEXT 段',
  width: 390, height: 264,
  legend: 'callback 本身沒搬，只改段的分界。A 到 D 是四個 callback，寬限期編號是舉例。下排是剛移完的那一刻，D 接著才會排定要等哪一個。',
  items: {
    h0: { shape: 'text', x: 50, y: 18, label: 'DONE', size: 14 }, h1: { shape: 'text', x: 146, y: 18, label: 'WAIT', size: 14 },
    h2: { shape: 'text', x: 244, y: 18, label: 'NEXT_READY', size: 13 }, h3: { shape: 'text', x: 340, y: 18, label: 'NEXT', size: 14 },
    t1: { shape: 'text', x: 8, y: 52, label: '第 3 個寬限期進行中', anchor: 'start', size: 14 },
    a0: { shape: 'box', x: 50, y: 98, w: 84, h: 52, label: '空', tone: 'mute' },
    a1: { shape: 'box', x: 146, y: 98, w: 84, h: 52, label: 'A、B', sub: '等第 3 個', tone: 'warn' },
    a2: { shape: 'box', x: 244, y: 98, w: 84, h: 52, label: 'C', sub: '等第 4 個', tone: 'accent' },
    a3: { shape: 'box', x: 340, y: 98, w: 84, h: 52, label: 'D', sub: '還沒定' },
    b0: { shape: 'box', x: 50, y: 224, w: 84, h: 52, label: 'A、B', sub: '可以呼叫', tone: 'ok' },
    b1: { shape: 'box', x: 146, y: 224, w: 84, h: 52, label: 'C', sub: '等第 4 個', tone: 'accent' },
    b2: { shape: 'box', x: 244, y: 224, w: 84, h: 52, label: '空', tone: 'mute' },
    b3: { shape: 'box', x: 340, y: 224, w: 84, h: 52, label: 'D', sub: '還沒定' },
    t2: { shape: 'text', x: 382, y: 180, label: '第 3 個寬限期結束後', anchor: 'end', size: 14 } },
  edges: { m1: { from: 'a1', to: 'b0' }, m2: { from: 'a2', to: 'b1' } }, hot: ['m1', 'm2'] })
.p('A、B、C 都沒有被逐個修改。RCU 只移動段與段之間的分界，每一段要等的寬限期序號跟著搬。', { cite: ['kernel/rcu/rcu_segcblist.c', 'WRITE_ONCE(rsclp->tails[RCU_DONE_TAIL], rsclp->tails[i]);', 518] })
.p('段落推到 DONE 以後，<code>rcu_core()</code> 在 softirq 裡呼叫 <code>rcu_do_batch()</code> 一個個執行。一批有上限，避免餓死別的工作。', { cite: [TREE, 'if (count >= bl && (need_resched() || !is_idle_task(current)))'] })
.code({ file: TREE, fn: 'static void rcu_do_batch(struct rcu_data *rdp)', from: 'for (; rhp; rhp = rcu_cblist_dequeue(&rcl)) {', to: 'f(rhp);', title: 'rcu_do_batch() 的迴圈（節錄）', focus: { fn: 'f = rhp->func;', call: 'f(rhp);' } })
.p('所以 <b>callback 預設執行在 softirq 環境</b>：不能睡、不能拿 mutex。要做會睡的清理，改用 <code>queue_rcu_work()</code> 或在 callback 裡丟給 workqueue。')
.aside('<p><code>synchronize_rcu()</code> 天生會讓呼叫者慢下來，等於自帶流量控制。<code>call_rcu()</code> 沒有：使用者空間能觸發的路徑如果不停 <code>call_rcu()</code>，待回收的記憶體會一直堆。kernel 在清單超過水位時會催寬限期、放大批次，但那是補救，不是保證。</p>', { kind: 'warn', title: 'call_rcu() 沒有回壓' })
.conclude('<b>手法：把等待換成登記</b>；節點嵌在物件裡，登記就永遠成功。', { proof: '<code>mode=async</code>：<code>call_rcu returned after 0 ms</code>，約 200 ms 後（讀者離開後）印 <code>callback: softirq=1</code>。' })

.section('讓一千個寫者共用同一個寬限期', {
  goal: '任意多的寫者只要各記一個數字，就知道自己等夠了沒。',
  problem: '寬限期要掃過全部 CPU，很貴。如果每個 <code>synchronize_rcu()</code> 都自己發起一次，更新頻繁時系統只在數人頭。多個寫者應該搭同一班車，但「這班車」開出時，晚到的人不能算搭上。' })
.p('RCU 用一個一直往上長的序號 <code>gp_seq</code> 代表寬限期。最低 2 bit 是階段：0 表示閒置，非 0 表示有一個正在進行。其餘位元是第幾個。', { cite: ['include/linux/rcupdate.h', '#define RCU_SEQ_CTR_SHIFT    2'] })
.code({ file: 'kernel/rcu/rcu.h', fn: 'static inline unsigned long rcu_seq_snap(unsigned long *sp)', focus: { s: { has: 's = (READ_ONCE(*sp) + 2 * RCU_SEQ_STATE_MASK + 1) & ~RCU_SEQ_STATE_MASK;', refs: ['s-idle', 's-run'] }, mb: 'smp_mb(); /* Above access must not bleed into critical section. */' }, title: 'rcu_seq_snap()：我要等到序號走到多少' })
.fig({ type: 'table', id: 'snap', title: 'STATE_MASK = 3 時', cols: ['呼叫時的 gp_seq', '回傳的目標', '意思'], rows: [
  { id: 's-idle', cells: ['8（第 2 個，閒置）', '12', '下一個完整寬限期結束即可'] },
  { id: 's-run', cells: ['9（第 3 個進行中）', '16', '正在跑的那個不算，要再等下一個完整的'] } ] })
.p('進行中的寬限期開始得比你早，它蓋不住「你換指標前一刻才進場」的讀者。所以公式把目標往上進位到下一個<b>完整</b>寬限期的結束。之後只要比大小：序號過了目標，就安全。同一個目標的寫者自然共用。')
.p('下圖就是這種讀者。看第 3 個寬限期結束時，它離開了沒有。')
.fig({ type: 'timeline', id: 'late',
  title: '正在跑的寬限期不算數，要等下一個完整的',
  alt: '時間軸：讀者在第 3 個寬限期開始後才進場，寫者接著換指標。第 3 個結束時讀者還在，第 4 個結束時讀者已經離開',
  width: 390, height: 246,
  legend: '不按比例，序號沿用上表第二列的例子。',
  items: {
    lq: { shape: 'text', x: 8, y: 16, label: 'gp_seq', anchor: 'start', size: 14 },
    l1: { shape: 'text', x: 8, y: 46, label: '寬限期', anchor: 'start', size: 14 },
    l2: { shape: 'text', x: 8, y: 106, label: '讀者', anchor: 'start', size: 14 },
    l3: { shape: 'text', x: 8, y: 166, label: '寫者', anchor: 'start', size: 14 },
    s1: { shape: 'text', x: 78, y: 16, label: '9', size: 14 }, s2: { shape: 'text', x: 186, y: 16, label: '12', size: 14 },
    s3: { shape: 'text', x: 214, y: 16, label: '13', size: 14 }, s4: { shape: 'text', x: 362, y: 16, label: '16', size: 14 },
    g3: { shape: 'bar', x: 78, y: 46, w: 108, h: 28, label: '第 3 個', tone: 'mute' },
    g4: { shape: 'bar', x: 214, y: 46, w: 148, h: 28, label: '第 4 個', tone: 'accent' },
    rd: { shape: 'bar', x: 92, y: 106, w: 200, h: 28, label: '拿著舊物件', tone: 'warn' },
    v: { shape: 'vline', x: 130, y: 146, h: 136 },
    w: { shape: 'bar', x: 130, y: 166, w: 232, h: 28, label: '等到 16', tone: 'accent' },
    pv: { shape: 'text', x: 130, y: 230, label: '換指標', size: 14 } },
  edges: {}, hot: ['rd'] })
.p('第 3 個寬限期結束，只表示<b>它開始之前</b>就在讀的人都走了，不包括這個讀者。等到第 4 個結束才安全。')
.p('這個「記下目標、之後再比」的介面直接開放給使用者。<code>get_state_synchronize_rcu()</code> 回傳一個 cookie，<code>poll_state_synchronize_rcu(cookie)</code> 問「過了沒」，<code>cond_synchronize_rcu(cookie)</code> 只在還沒過時才睡。物件池在重用一塊記憶體前先問一下，多數時候時間早就過了，一步都不用等。', { cite: [['kernel/rcu/tree.c', 'unsigned long get_state_synchronize_rcu(void)'], ['kernel/rcu/tree.c', 'void cond_synchronize_rcu(unsigned long oldstate)']] })
.aside('<p>序號會溢位。kernel 不用 <code>&lt;</code> 比，用 <code>ULONG_CMP_GE()</code> 這類「看差值」的比較。開機時 <code>gp_seq</code> 故意從接近溢位的地方開始（量測裡印出來是負數），讓溢位的 bug 早點現形。</p>', { kind: 'deep', title: '進階（可跳過）：序號溢位' })
.conclude('<b>手法：用單調遞增的序號代表「世代」</b>，等待者只存一個目標值。', { proof: '第 3 回 GDB 量到寬限期開始時 <code>gp_seq &amp; 3 == 1</code>。', cite: ['kernel/rcu/rcu.h', 'This function returns the earliest value of the grace-period sequence number'] })

.section('只要 kfree 的話不用寫 callback', {
  goal: '最常見的回收寫成一行，而且 module 卸載時不留下懸空的 callback。',
  problem: '多數 callback 只做 <code>container_of</code> 加 <code>kfree</code>。每個使用者都寫一遍很囉唆。而且 callback 是函式指標：module 卸載後，還沒執行的 callback 會跳進已經消失的程式碼。' })
.p('<code>kfree_rcu(ptr, rcu_member)</code> 只要告訴它 <code>rcu_head</code> 欄位叫什麼。它不帶函式指標，記下的是物件位址，所以可以成批釋放。', { cite: [UPD, 'define kfree_rcu(ptr, rhf) kvfree_rcu_arg_2(ptr, rhf)'] })
.code({ file: UPD, fn: '#define kvfree_rcu_arg_2(ptr, kvrhf)', end: 'kvfree_call_rcu(___head, (void *) (___p));', focus: { chk: 'BUILD_BUG_ON(offsetof(typeof(*(ptr)), kvrhf) >= 4096);', call: 'kvfree_call_rcu(___head, (void *) (___p));' }, title: 'kfree_rcu() 展開（節錄）' })
.p('用 <code>call_rcu()</code> 的 module，卸載時要<b>先擋掉新的 <code>call_rcu()</code></b>（停掉會登記的 thread、timer、中斷來源），再呼叫 <code>rcu_barrier()</code>，等<b>已經排隊的 callback 全部跑完</b>。<code>synchronize_rcu()</code> 不夠：寬限期結束不代表 callback 執行過了。', { cite: ['Documentation/RCU/rcubarrier.rst', 'does **not** imply synchronize_rcu()'] })
.fig({ type: 'table', id: 'pick', title: '怎麼選', cols: ['情境', '用', '注意'], rows: [
  { cells: ['可以睡、更新很少', '<code>synchronize_rcu()</code> 後自己清理', '最好讀，自帶流量控制'] },
  { cells: ['只是要釋放記憶體', '<code>kfree_rcu()</code>', '記憶體可能晚很久才真的還回去'] },
  { cells: ['不能睡、清理不只 kfree', '<code>call_rcu()</code>', 'callback 在 softirq；卸載要 <code>rcu_barrier()</code>'] },
  { cells: ['清理本身會睡', '<code>queue_rcu_work()</code>', '寬限期後在 workqueue 執行'] } ] })
.aside('<p>B1 開了 <code>CONFIG_KVFREE_RCU_BATCHED</code>。<code>kvfree_call_rcu()</code> 先試著把物件放進 SLUB 的 per-CPU sheaf；不行就記到一個指標陣列，最久過 <code>5 * HZ</code> 才處理一批。所以看到 <code>kfree_rcu()</code> 過的記憶體還占著，不一定是洩漏。</p>', { kind: 'deep', title: '進階（可跳過）：kfree_rcu 的批次' })
.conclude('<b>手法：把最常見的 callback 變成資料（一個位址）</b>，就能批次處理。', { proof: '<code>mode=async</code>：<code>kfree_rcu returned after 0 ms</code>；<code>rmmod</code> 時 module 的 exit 先呼叫 <code>rcu_barrier()</code>，沒有任何警告。' })

.verify('<p><code>apps/ch10-lab/lab.sh b1</code> 的兩段輸出：</p><pre>ch10 reader: got val=1\nch10 writer: published val=2\nch10 reader: still val=1, unlock\nch10 writer: kfree old after 200 ms\n\nch10 writer: call_rcu returned after 0 ms\nch10 writer: kfree_rcu returned after 0 ms\nch10 reader: still val=1, unlock\nch10 callback: softirq=1 cpu=0, 208 ms after call_rcu</pre><p>對照總目標：寫者沒有任何讀者名單，兩種寫法都等到讀者離開才回收。callback 跑在哪顆 CPU、晚幾毫秒，每次不同。</p>')
.next('這裡一直說「寬限期過了」。是誰在數？幾千顆 CPU 各自記的旗標怎麼彙整成一個答案，又不讓大家搶同一把鎖？下一回看 Tree RCU。')
.emit();
