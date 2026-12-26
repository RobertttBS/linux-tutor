'use strict';
const { P, series, r, CORE, SCHED } = require('./common.js');
const TTWU = 'int try_to_wake_up(struct task_struct *p, unsigned int state, int wake_flags)';

P.chapter({ series, n: 2 })
.recall('上回說到：每顆 CPU 有自己的 <code>rq</code>，各有一把鎖；<code>p-&gt;on_rq</code> 說 task 在不在隊伍上，<code>p-&gt;on_cpu</code> 說有沒有 CPU 正在用它。這一回看叫醒一個 task 時，這三樣怎麼配合。')

.section('只叫醒真的在等那件事的人', {
  goal: '喚醒者指定「哪幾種睡眠可以被叫醒」，而且條件變數和狀態的讀寫不會亂序。',
  problem: '課本的 wakeup 是把 task 從 waiting 改成 ready。但同一個 task 在不同時間因為不同理由睡覺，有的可以被 signal 打斷，有的不行。另外，喚醒者先寫「資料好了」、再讀對方的狀態；睡覺的人先寫狀態、再讀「資料好了沒」。兩邊的 CPU 都可能把順序重排，結果雙方都沒看到對方，永遠沒人叫醒。' })
.p('睡覺的一方固定寫成這個樣子。這段是 <code>ttwu_runnable()</code> 上方註解給的範式：')
.code({ file: CORE, fn: ' * Consider @p being inside a wait loop:', end: ' *   __set_current_state(TASK_RUNNING);', title: '等待迴圈的標準寫法（原始碼註解）',
  focus: { s: ' *      set_current_state(TASK_UNINTERRUPTIBLE);', c: ' *      if (CONDITION)', sch: ' *      schedule();' } })
.p('先宣告「我要睡了」，<b>再</b>檢查條件，條件不成立才 <code>schedule()</code>。<code>set_current_state()</code> 內含 memory barrier，保證宣告在檢查之前被其他 CPU 看到。', { cite: ['include/linux/sched.h', 'set_current_state() includes a barrier so that the write of current->__state'] })
.p('下圖把兩種順序上下對照。喚醒都在同一刻到達，看它落在哪兩步之間。')
.fig({ type: 'timeline', id: 'miss',
  title: '先宣告再檢查，喚醒才不會白叫',
  alt: '時間軸：先檢查再宣告時，喚醒落在兩步之間，對方還沒宣告要睡，所以白叫，之後一直睡；先宣告再檢查時，同一刻的喚醒會把狀態改回可執行，不會睡著',
  width: 390, height: 238,
  legend: '示意，不按比例。這裡只看程式順序；CPU 自己重排讀寫的問題要靠 memory barrier，見 Ch9 第 2 回。',
  items: {
    v: { shape: 'vline', x: 190, y: 130, h: 190 },
    t: { shape: 'text', x: 190, y: 20, label: '條件成立，來叫醒', size: 14 },
    a: { shape: 'text', x: 12, y: 54, label: '錯：先檢查，再宣告', anchor: 'start', size: 14 },
    ac: { shape: 'bar', x: 84, y: 80, w: 100, h: 26, label: '檢查：還沒好' },
    ad: { shape: 'bar', x: 196, y: 80, w: 82, h: 26, label: '宣告要睡', tone: 'accent' },
    as: { shape: 'bar', x: 278, y: 80, w: 100, h: 26, label: '一直睡', tone: 'red' },
    aw: { shape: 'text', x: 98, y: 110, label: '叫的人看到：', anchor: 'start', size: 14 },
    ar: { shape: 'text', x: 200, y: 110, label: '它沒說要睡，不用叫', anchor: 'start', size: 14 },
    b: { shape: 'text', x: 12, y: 150, label: '對：先宣告，再檢查', anchor: 'start', size: 14 },
    bd: { shape: 'bar', x: 12, y: 176, w: 72, h: 26, label: '宣告要睡', tone: 'accent' },
    bc: { shape: 'bar', x: 84, y: 176, w: 100, h: 26, label: '檢查：還沒好' },
    bk: { shape: 'bar', x: 196, y: 176, w: 82, h: 26, label: '改回可執行', tone: 'ok' },
    bn: { shape: 'bar', x: 278, y: 176, w: 100, h: 26, label: '不會睡著', tone: 'ok' },
    bw: { shape: 'text', x: 98, y: 206, label: '叫的人看到：', anchor: 'start', size: 14 },
    br: { shape: 'text', x: 200, y: 206, label: '它要睡了，改狀態', anchor: 'start', size: 14 } },
  edges: {}, hot: ['as', 'bn'] })
.p('下組的喚醒如果來得更早，落在宣告和檢查之間，檢查就會看到條件成立，也不會睡。')
.p('有一條更短的路：<code>p == current</code>（例如中斷處理常式叫醒剛被它打斷、已宣告要睡的 task）。此時 task 一定還在本 CPU 的隊伍上，只比 mask 就把狀態改回 <code>TASK_RUNNING</code>，不拿 <code>pi_lock</code> 也不拿 rq 鎖。', { cite: [CORE, "We're waking current, this means 'p->on_rq' and 'task_cpu(p)"] })
.p('其他情況，喚醒的一方進 <code>try_to_wake_up()</code> 後，先拿 <code>p-&gt;pi_lock</code>，補上對應的 barrier，再比狀態：')
.code({ file: CORE, fn: TTWU, from: 'scoped_guard (raw_spinlock_irqsave, &p->pi_lock) {', to: 'trace_sched_waking(p);', toNear: 4401, title: 'try_to_wake_up()（節錄）',
  focus: { mb: 'smp_mb__after_spinlock();', m: { has: 'if (!ttwu_state_match(p, state, &success))', near: 4398 } } })
.p('<code>state</code> 是一個 bit mask。呼叫者用 <code>wake_up_process()</code> 時傳的是 <code>TASK_NORMAL</code>（可中斷和不可中斷睡眠都叫）。mask 對不上就直接離開，回傳 0。所以重複叫醒、叫醒一個沒在睡的 task，都是安全的空操作。', { cite: [CORE, 'return try_to_wake_up(p, TASK_NORMAL, 0);'] })
.aside('<p>寫 driver 最常見的錯法：</p><pre>if (!done) {                                    // 先檢查\n\tset_current_state(TASK_INTERRUPTIBLE);  // 後宣告\n\tschedule();  // 喚醒若發生在檢查和宣告之間，就永遠睡著\n}</pre><p>中斷處理常式在「檢查」和「宣告」之間跑完 <code>done = 1; wake_up_process()</code>，喚醒會落空。實務上直接用 <code>wait_event_*()</code>，它把正確順序寫好了。</p>', { kind: 'warn' })
.conclude('<b>手法：雙方都「先寫自己的旗標，再讀對方的」，各插一個 full barrier</b>，至少一方看得到另一方。',
  { proof: '第 4 回的 ftrace 裡，每個 <code>sched_waking</code> 行之後都有一行對應的 <code>sched_wakeup</code>。這只證明正常路徑，barrier 的必要性無法用 QEMU TCG 量出。', cite: [CORE, 'reordered with p->state check below. This pairs with smp_store_mb()'] })

.section('還沒離開隊伍的人原地改回可執行', {
  goal: '對方還在 rq 上時，只改狀態，不搬 CPU、不重新入隊。',
  problem: '睡覺分兩步：宣告狀態，然後在 <code>__schedule()</code> 裡拿 rq 鎖、把自己移出隊伍。喚醒可能發生在兩步之間。此時 task 還在隊伍上，重新入隊會讓它出現兩次。' })
.p('<code>try_to_wake_up()</code> 讀 <code>on_rq</code>，非零就走捷徑：')
.code({ file: CORE, fn: TTWU, from: 'smp_rmb();', fromNear: 4425, to: 'if (READ_ONCE(p->on_rq) && ttwu_runnable(p, wake_flags))', title: 'try_to_wake_up()（節錄）',
  focus: { r: 'smp_rmb();', f: 'if (READ_ONCE(p->on_rq) && ttwu_runnable(p, wake_flags))' } })
.p('<code>smp_rmb()</code> 保證先讀 <code>__state</code>、後讀 <code>on_rq</code>。順序反過來，可能拿到睡前的舊 <code>on_rq=0</code> 配上新的睡眠狀態，誤以為 task 已經出隊，接著在等 <code>on_cpu</code> 那一步卡住。它和 <code>__schedule()</code> 裡「拿 rq 鎖後的 <code>smp_mb__after_spinlock()</code>」配對。', { cite: [CORE, 'Ensure we load p->on_rq _after_ p->state'] })
.p('<code>ttwu_runnable()</code> 拿 task 所在那條 rq 的鎖，跟 <code>__schedule()</code> 互斥，然後再確認一次：')
.code({ file: CORE, fn: 'static int ttwu_runnable(struct task_struct *p, int wake_flags)',
  focus: { lk: 'ACQUIRE(__task_rq_lock, guard)(p);', q: 'if (!task_on_rq_queued(p))', d: 'if (p->se.sched_delayed)', oc: 'if (!task_on_cpu(rq, p)) {', w: 'ttwu_do_wakeup(p);' } })
.p('拿到鎖後仍在隊伍上，就只做 <code>ttwu_do_wakeup()</code>（把 <code>__state</code> 改回 <code>TASK_RUNNING</code>）。它如果正排隊中沒在跑，順便檢查該不該 preempt 現在的 task。回傳 0 代表晚了一步，走完整路徑。<code>is_blocked</code> 代表它已經睡下去，在這裡就是「睡了卻還留在隊伍上」。裡面的第二個 <code>return 0</code> 是另一回事：<code>proxy_needs_return()</code> 只在開了 proxy exec 時有作用，<code>B1</code> 沒開，固定是 false。')
.p('<code>sched_delayed</code> 是 Ch6 講的 delayed dequeue：task 睡了，但為了還清 lag 暫時留在樹上。它的 <code>on_rq</code> 也是 1，走這條路時用 <code>ENQUEUE_DELAYED</code> 把延後出隊取消掉。所以實際系統上，這條捷徑不只處理競爭的情況。', { cite: [CORE, 'Additionally it is possible to be ->on_rq but still be considered not'] })
.fig({ type: 'flow', id: 'two', title: '喚醒撞上睡覺時的兩種結果', nodes: [
    { id: 'n0', label: '讀到 on_rq=1', sub: '拿 rq 鎖', kind: 'code', col: 1, row: 0 },
    { id: 'n1', label: '仍在隊伍', sub: '改回 TASK_RUNNING', kind: 'ok', col: 0, row: 1 },
    { id: 'n2', label: '已經出隊', sub: '走完整喚醒', kind: 'note', col: 2, row: 1 } ],
  edges: [ { from: 'n0', to: 'n1', kind: 'call', label: 'schedule() 還沒拿到鎖', route: 'hv' }, { from: 'n0', to: 'n2', kind: 'call', label: 'schedule() 先做完', route: 'hv' } ],
  caption: 'rq 鎖決定誰先誰後，之後只有兩種世界。' })
.conclude('<b>手法：先不拿鎖猜一次，拿鎖後確認</b>；猜對的話，整個喚醒只碰一條 rq。',
  { proof: '未確認：用 <code>trace-cmd</code> 或 bpftrace 在 <code>ttwu_runnable</code> 的返回值上計數。它在 <code>B1</code> 被 inline，沒有符號可掛。' })

.section('不讓 task 同時在兩顆 CPU 上執行', {
  goal: '舊 CPU 還在用這個 task 的 stack 時，新 CPU 不會開始跑它。',
  problem: '<code>on_rq=0</code> 只代表它出了隊伍。舊 CPU 可能還在 <code>context_switch()</code> 中途，暫存器還沒存完。這時如果把它放到另一顆閒的 CPU，新 CPU 會載入舊的暫存器值。' })
.p('換走一個 task 的 CPU，在切換完成後清 <code>on_cpu</code>：')
.code({ file: CORE, fn: 'static inline void finish_task(struct task_struct *prev)', focus: { rel: 'smp_store_release(&prev->on_cpu, 0);' } })
.p('<code>smp_store_release</code> 保證：之前對 <code>prev</code> 的所有存取（含 <code>switch_to</code> 寫的暫存器），在別人看到 <code>on_cpu=0</code> 之前都已經生效。喚醒端用 acquire 配對：')
.code({ file: CORE, fn: TTWU, from: 'WRITE_ONCE(p->__state, TASK_WAKING);', to: 'smp_cond_load_acquire(&p->on_cpu, !VAL);',
  focus: { wk: 'WRITE_ONCE(p->__state, TASK_WAKING);', q: { has: 'ttwu_queue_wakelist(p, task_cpu(p), wake_flags))', refs: ['when-w2'] }, w: { has: 'smp_cond_load_acquire(&p->on_cpu, !VAL);', refs: ['when-w2'] } } })
.p(`三件事。第一，狀態改成 <code>TASK_WAKING</code>：之後其他喚醒者的 mask 對不上，只有我繼續。第二，如果舊 CPU 還沒放手，先試 ${r('when-w2', '把 task 交給舊 CPU 自己排')}（第 4 回），喚醒者不用等。第三，交不出去才 ${r('when-w2', '原地空轉')}，等 <code>on_cpu</code> 變 0。`)
.p('第二步讀 <code>on_cpu</code> 用 <code>smp_load_acquire()</code>，保證之後讀到的 <code>task_cpu(p)</code> 不會比它舊：如果看到 <code>on_cpu=1</code>，拿到的 CPU 編號就是正在跑它的那顆，交接才不會送錯地方。', { cite: [CORE, 'Ensure we load task_cpu(p) after p->on_cpu:'] })
.p('把睡下去的過程切成三段來看。喚醒落在哪一段，就決定走哪條路。圖中 1 代表是，0 代表否。中間那一段為什麼不能直接接手，見 Ch4 第 5 回。')
.fig({ type: 'timeline', id: 'when',
  title: '喚醒落在哪一段，就走哪條路',
  alt: '時間軸分三段。出隊前 on_rq 和 on_cpu 都是 1，喚醒只改狀態；出隊後 CPU 放手前 on_rq 是 0、on_cpu 還是 1，喚醒交給舊 CPU 或原地等；CPU 放手後兩者都是 0，喚醒挑 CPU 再入隊',
  width: 390, height: 238,
  legend: '不按比例。中段先試著把 task 交給舊 CPU，條件不合才原地等。延後出隊的 task 睡了 on_rq 仍是 1，也走第一段的路，只是先取消延後出隊。',
  items: {
    v1: { shape: 'vline', x: 116, y: 130, h: 190 }, v2: { shape: 'vline', x: 268, y: 130, h: 190 },
    t0: { shape: 'text', x: 12, y: 20, label: '宣告要睡', anchor: 'start', size: 14 },
    t1: { shape: 'text', x: 116, y: 20, label: '出隊', size: 14 }, t2: { shape: 'text', x: 268, y: 20, label: 'CPU 放手', size: 14 },
    l1: { shape: 'text', x: 12, y: 52, label: 'on_rq 在隊伍', anchor: 'start', size: 14 },
    q1: { shape: 'bar', x: 12, y: 78, w: 104, h: 26, label: '1', tone: 'ok' },
    q0: { shape: 'bar', x: 116, y: 78, w: 262, h: 26, label: '0' },
    l2: { shape: 'text', x: 12, y: 116, label: 'on_cpu 在用', anchor: 'start', size: 14 },
    c1: { shape: 'bar', x: 12, y: 142, w: 256, h: 26, label: '1', tone: 'accent' },
    c0: { shape: 'bar', x: 268, y: 142, w: 110, h: 26, label: '0' },
    l3: { shape: 'text', x: 12, y: 180, label: '被叫醒時', anchor: 'start', size: 14 },
    w1: { shape: 'bar', x: 12, y: 206, w: 104, h: 26, label: '只改狀態', tone: 'ok' },
    w2: { shape: 'bar', x: 116, y: 206, w: 152, h: 26, label: '交給舊 CPU，或等', tone: 'warn' },
    w3: { shape: 'bar', x: 268, y: 206, w: 110, h: 26, label: '挑 CPU 再入隊', tone: 'accent' } },
  edges: {}, hot: ['w2'] })
.p('後兩段都會先把狀態改成 <code>TASK_WAKING</code>，所以別的喚醒者不會插手。中段如果原地等，等到 CPU 放手後，接著做第三段的事。')
.p('最後是整個交握的對照表，每列是一對要配合的讀寫。第一次讀可以跳過，要改這段程式時再回來查。CPU A 是 task 原本在跑的那顆，CPU B 是喚醒者：')
.fig({ type: 'table', id: 'ord', cols: ['順序', 'CPU A（task 這邊）寫', 'CPU B（喚醒者）讀寫', '靠什麼配對'], rows: [
    { id: 'o0', cells: ['0 切進來', '拿 rq 鎖 + <code>smp_mb__after_spinlock()</code>，之後 <code>on_cpu=1</code>', '<code>smp_load_acquire(&amp;p-&gt;on_cpu)</code> 後才讀 <code>task_cpu</code>', '讓 B 看到 <code>on_cpu=1</code> 時也看到正確的 CPU'] },
    { id: 'o1', cells: ['1 宣告要睡', '<code>__state</code>=睡眠（<code>set_current_state</code>，full barrier），再讀條件', '寫條件；拿 <code>pi_lock</code> + <code>smp_mb__after_spinlock()</code>，讀 <code>__state</code>', '兩邊都「先寫自己的，再讀對方的」'] },
    { id: 'o2', cells: ['2 出隊', '拿 rq 鎖 + <code>smp_mb__after_spinlock()</code>；<code>smp_store_release(&amp;p-&gt;on_rq, 0)</code>', '<code>smp_rmb()</code> 後讀 <code>on_rq</code>；讀到 0 再 <code>smp_acquire__after_ctrl_dep()</code>', '<code>__state</code> 先於 <code>on_rq</code> 被讀；看到出隊就看到出隊前的寫入'] },
    { id: 'o3', cells: ['3 接手', '（不再看自己的 <code>__state</code>）', '<code>__state=TASK_WAKING</code>', '<code>pi_lock</code> 擋住其他喚醒者'] },
    { id: 'o4', cells: ['4 放手', '<code>finish_task()</code>：<code>smp_store_release(&amp;prev-&gt;on_cpu, 0)</code>', '<code>smp_cond_load_acquire(&amp;p-&gt;on_cpu, !VAL)</code>', 'release / acquire：暫存器存完才看得到 0'] } ],
  caption: '步驟 2 到 4 在真實系統上會和喚醒端交錯，表格列的是每一對讀寫的依賴，不是固定的全域順序。' })
.aside('<p>為什麼讀 <code>on_cpu</code> 之前要有 <code>smp_acquire__after_ctrl_dep()</code>？必須先讀到 <code>on_rq=0</code>，再讀 <code>on_cpu</code>。反過來讀，可能看到「舊的 on_cpu=0」加「新的 on_rq=0」，於是沒等就搬走。原始碼在那裡畫了兩邊 CPU 的時間表，改這段前要先讀懂。</p>', { kind: 'deep', title: '進階（可跳過）：讀的順序' })
.conclude('<b>手法：用一個 release／acquire 配對的旗標交接整個物件的擁有權。</b>',
  { proof: '下面驗收的斷點停在目標 CPU 時，<code>__state=0x200</code>（<code>TASK_WAKING</code>）。', cite: [CORE, '1) smp_store_release(X->on_cpu, 0)   -- finish_task()'] })

.section('選好 CPU 才搬過去入隊', {
  goal: 'task 進到目標 CPU 的隊伍，狀態變成可執行；對 fair task，整條路同時最多只拿一把 rq 鎖。',
  problem: '到這裡，task 不在任何隊伍上，也沒有 CPU 在用它，而且它的狀態是 <code>TASK_WAKING</code>。沒有人能同時動它。剩下：選 CPU、必要時改歸屬、入隊。' })
.code({ file: CORE, fn: TTWU, from: 'cpu = select_task_rq(p, p->wake_cpu, &wake_flags);', to: 'ttwu_queue(p, cpu, wake_flags);',
  focus: { sel: 'cpu = select_task_rq(p, p->wake_cpu, &wake_flags);', mig: 'wake_flags |= WF_MIGRATED;', set: { has: 'set_task_cpu(p, cpu);', near: 4500 }, q: 'ttwu_queue(p, cpu, wake_flags);' } })
.p('<code>select_task_rq()</code> 是下一回。如果選到的跟原本不同，先 <code>set_task_cpu()</code>，並記下 <code>WF_MIGRATED</code>。這時改 CPU 只靠 <code>pi_lock</code>，不用舊 rq 的鎖，因為 task 不在舊隊伍上。', { cite: [CORE, 'This allows try_to_wake_up() to only take one rq->lock'] })
.p('直接入隊的版本最後呼叫 <code>ttwu_do_activate()</code>：')
.code({ file: CORE, fn: 'ttwu_do_activate(struct rq *rq, struct task_struct *p, int wake_flags,', from: 'lockdep_assert_rq_held(rq);', to: 'ttwu_do_wakeup(p);',
  focus: { lk: 'lockdep_assert_rq_held(rq);', unint: 'rq->nr_uninterruptible--;', act: 'activate_task(rq, p, en_flags);', pre: 'wakeup_preempt(rq, p, wake_flags);', wk: 'ttwu_do_wakeup(p);' } })
.p('順序是：入隊、問「要不要 preempt 現在的 task」、最後才把狀態改成 <code>TASK_RUNNING</code>。<code>nr_uninterruptible</code> 是 load average 用的計數，只看全部 CPU 的總和才有意義。', { cite: [SCHED, 'This is part of a global counter where only the total sum'] })
.p('RT 和 deadline 的 task 是例外：入隊後如果本 CPU 輪不到它，會立刻試著推去別顆 CPU，那一步會同時拿兩把 rq 鎖。', { cite: ['kernel/sched/rt.c', 'if (double_lock_balance(rq, lowest_rq)) {'] })
.conclude('喚醒 fair task 時，最多同時持有 <code>pi_lock</code> 和<b>一把</b> rq 鎖，不需要 <code>double_rq_lock()</code>。',
  { proof: '驗收中 <code>ttwu_do_activate()</code> 返回後 <code>__state=0x0</code>、<code>on_rq=1</code>。', cite: [CORE, 'Tries really hard to only take one task_rq(p)->lock for performance.'] })

.section('一次要叫很多人時先記下來', {
  goal: '在自己的鎖裡決定叫醒誰，出了鎖才真的叫。',
  problem: '鎖的 waiter、futex 的等待者常常要在持有某把鎖時被挑出來。在鎖裡直接喚醒，臨界區就包住了整個喚醒路徑：拿 <code>pi_lock</code>、挑 CPU、拿 rq 鎖。被叫醒的人還可能立刻跑起來搶同一把鎖。' })
.p('kernel 的工具是 <code>wake_q</code>：一條放在呼叫者 stack 上的串列。')
.code({ file: CORE, fn: 'static bool __wake_q_add(struct wake_q_head *head, struct task_struct *task)',
  focus: { c: 'if (unlikely(cmpxchg_relaxed(&node->next, NULL, WAKE_Q_TAIL)))', l: '*head->lastp = node;' } })
.p('節點嵌在 <code>task_struct</code> 裡（Ch2 的 intrusive 手法），不用配置記憶體。<code>cmpxchg</code> 佔住節點；已經被別人排了就放棄，因為反正會有人叫它。出了鎖再一次叫完：')
.code({ file: CORE, fn: 'void wake_up_q(struct wake_q_head *head)', focus: { w: 'wake_up_process(task);', p: 'put_task_struct(task);' } })
.p('<code>wake_q_add()</code> 多拿了一個 reference，避免 task 在被叫之前就結束並釋放；這裡用完才 <code>put_task_struct()</code>。', { cite: [CORE, 'get_task_struct(task);'] })
.conclude('<b>手法：鎖內只收集，鎖外才執行昂貴的動作</b>，物件用 reference 保活。',
  { proof: '未確認：讀 <code>kernel/futex/</code> 的喚醒路徑可看到這個用法，本回沒有量測。' })

.verify('<p>用 QEMU 開 <code>B1</code>，跑 <code>verify/run.sh ch07-ttwu-b1</code>。它停在開機中第一次 <code>sched_ttwu_pending()</code>，也就是目標 CPU 正要處理別人交來的 task：</p><pre>ch07 runs on the wakee\'s cpu: 1\nch07 before: __state=0x200 on_rq=0 rq-&gt;ttwu_pending=1\nch07 after ttwu_do_activate: __state=0x0 on_rq=1</pre><p>對照總目標：交接途中的 task 是 <code>TASK_WAKING</code> 且不在任何隊伍上，所以不會被第二次喚醒或第二次入隊；<code>task_cpu</code> 已經指向目標 CPU；入隊後才變成可執行。</p>')
.next('協定確定了，中間留了一個空格：<code>select_task_rq()</code>。下回看它怎麼在很少的讀取內挑出一顆 CPU。')
.emit();
