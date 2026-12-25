'use strict';
const { P, r, series } = require('./lib');
const TS = 'kernel/time/tick-sched.c';
const TM = 'kernel/time/timer.c';

P.chapter({ series, n: 5 })
.recall('上回看了 hrtimer。開機切到高精度模式後，硬體只為「最早的那支 hrtimer」打中斷。週期性的 tick 也變成其中一支。')

.section('把 tick 變成一支普通的定時器', {
  goal: 'tick 的週期行為由軟體決定，想停就停。',
  problem: '課本的 tick 是硬體週期中斷。要停它得重設硬體模式。但現在硬體是單次模式，週期性要由誰製造？' })
.p('每顆 CPU 有一支 <code>sched_timer</code>。它的 callback 做完 tick 的工作，把自己往後推一個週期：')
.code({ file: TS, fn: 'static enum hrtimer_restart tick_nohz_handler(struct hrtimer *timer)', focus: {
  do: 'tick_sched_do_timer(ts, now);', handle: 'tick_sched_handle(ts, regs);', stop: 'if (unlikely(tick_sched_flag_test(ts, TS_FLAG_STOPPED)))', none: 'return HRTIMER_NORESTART;', fwd: 'hrtimer_forward(timer, now, TICK_NSEC);' } })
.p('tick 的工作分兩種。<code>tick_sched_do_timer()</code> 是<b>全系統的事</b>（推進 jiffies），只有一顆 CPU 做。<code>tick_sched_handle()</code> 是<b>本 CPU 的事</b>：')
.code({ file: TM, fn: 'void update_process_times(int user_tick)', focus: { a: 'account_process_tick(p, user_tick);', t: 'run_local_timers();', rcu: 'rcu_sched_clock_irq(user_tick);', s: 'sched_tick();', posix: 'run_posix_cpu_timers();' } })
.fig({ type: 'chain', id: 'tick', items: [ { id: 't1', fn: 'hrtimer_interrupt()', depth: 0 }, { id: 't2', fn: 'tick_nohz_handler()', depth: 1, cls: 'hot' }, { id: 't3', fn: 'tick_sched_do_timer()', depth: 2, note: '只有 tick_do_timer_cpu' }, { id: 't4', fn: 'update_process_times()', depth: 2, note: '記帳、timer wheel、RCU、排程器' } ] })
.conclude('<b>手法：週期性行為用「自己重排自己的單次定時器」做</b>，停掉就是不再重排。',
  { proof: 'GDB：CPU 0 的 <code>sched_timer.function</code> 是 <code>tick_nohz_handler</code>，到期時間是 4000000 的整數倍。' })

.section('睡著之前先問下一件事何時發生', {
  goal: '決定能睡多久，答案只有一個數字。',
  problem: '停 tick 之後，原本靠 tick 做的事會不會漏掉？必須先盤點：timer wheel、hrtimer、RCU、irq_work。' })
.p('idle 迴圈呼叫 <code>tick_nohz_idle_stop_tick()</code>。它先用 <code>can_stop_idle_tick()</code> 排除不能停的情況，再由 <code>tick_nohz_next_event()</code> 算時間：')
.code({ file: TS, fn: 'static ktime_t tick_nohz_next_event(struct tick_sched *ts, int cpu)', from: 'if (rcu_needs_cpu() || irq_work_needs_cpu() ||', to: 'ts->next_timer = next_tick;', focus: {
  keep: 'if (rcu_needs_cpu() || irq_work_needs_cpu() ||', one: 'next_tick = basemono + TICK_NSEC;', wheel: 'next_tick = get_next_timer_interrupt(basejiff, basemono);' }, title: 'tick_nohz_next_event()（節錄）' })
.p('RCU 或 irq_work 還需要這顆 CPU，或 timer softirq 還沒跑，就維持一個 tick。否則問 timer wheel 下一個到期點。hrtimer 不用另外問：高精度模式下它本來就會自己編程硬體。')
.p('若下一件事在一個 tick 之內，而且 tick 還沒停，就乾脆不停。')
.p('問 wheel 要快。靠的是第 3 回的 bitmap：<code>next_expiry</code> 平常直接用；刪除過 timer 才重新掃描各層。')
.fig({ type: 'flow', id: 'why', title: '誰能讓 tick 繼續', nodes: [
  { id: 'r', label: 'RCU / irq_work', kind: 'note', col: 1, row: 1 }, { id: 'w', label: 'timer wheel', sub: '下一個到期', kind: 'mem', col: 2, row: 1 }, { id: 'n', label: 'need_resched', sub: '有工作要做', kind: 'note', col: 3, row: 1 },
  { id: 'd', label: '決定睡到何時', kind: 'code', col: 2, row: 2 } ],
  edges: [ { from: 'r', to: 'd', kind: 'data', route: 'vh' }, { from: 'w', to: 'd', kind: 'data' }, { from: 'n', to: 'd', kind: 'data', route: 'vh' } ] })
.conclude('<b>手法：省電前把所有「靠週期中斷順便做」的事逐一列出來問。</b>漏掉一項就是難查的延遲。',
  { proof: '<code>/proc/timer_list</code> 的 <code>idle_calls</code> 和 <code>idle_sleeps</code>：某次開機 CPU 0 是 187 和 141，不是每次進 idle 都停了 tick。' })

.section('在睡下去之前不漏掉任何喚醒', {
  goal: '看清 idle 迴圈在哪裡停 tick，為什麼順序不能換。',
  problem: '決定「睡到何時」之後、真正執行 <code>wfi</code> 之前，如果來了一個中斷排了新的 timer，CPU 照舊睡到舊時間，新 timer 就晚了。' })
.p('<code>do_idle()</code> 的外層是一個 <code>while (!need_resched())</code>。每一圈先<b>關中斷</b>，再決定停不停 tick、再睡：')
.code({ file: 'kernel/sched/idle.c', fn: 'static void do_idle(void)', from: 'tick_nohz_idle_enter();', to: 'tick_nohz_idle_exit();', focus: {
  enter: 'tick_nohz_idle_enter();', off: { has: 'local_irq_disable();', near: 339 }, call: 'cpuidle_idle_call(got_tick);', got: 'got_tick = tick_nohz_idle_got_tick();', exit: 'tick_nohz_idle_exit();' },
  title: 'do_idle()（節錄：迴圈本體）', skip: [['/*', 'again to reprogram the tick.', 310]] })
.p('原始碼註解說明理由：從這裡到睡眠指令之間中斷不能打開。<code>wfi</code> 這類指令可以在中斷遮住時進入，pending 的中斷仍會把它叫醒，所以沒有空窗。')
.p('中斷處理完回到迴圈，下一圈重新盤點一次。中斷裡排的新 timer 因此一定被看到。')
.fig({ type: 'flow', id: 'idl', title: 'idle 一圈', nodes: [
  { id: 'i0', label: '關中斷', kind: 'note', col: 1, row: 1 }, { id: 'i1', label: '算下一件事，停 tick', kind: 'code', col: 2, row: 1 }, { id: 'i2', label: 'wfi', kind: 'hw', col: 3, row: 1 },
  { id: 'i3', label: '中斷處理', sub: '可能排新 timer', kind: 'code', col: 3, row: 2 } ],
  edges: [ { from: 'i0', to: 'i1', kind: 'call' }, { from: 'i1', to: 'i2', kind: 'call' }, { from: 'i2', to: 'i3', kind: 'data' }, { from: 'i3', to: 'i0', kind: 'back', label: '下一圈', route: 'hv' } ] })
.conclude('<b>手法：「檢查條件」和「進入睡眠」之間不能讓事件溜進來</b>。關中斷檢查，用遮住中斷也能喚醒的指令睡。',
  { proof: '未確認：沒有用注入中斷的方式實測這個時窗。依據是原始碼註解。', cite: ['kernel/sched/idle.c', 'Interrupts shouldn\'t be re-enabled from that point on until'] })

.section('停 tick 並交出全系統的工作', {
  goal: 'tick 停掉，而且沒有任何事因此沒人做。',
  problem: '停的如果剛好是負責推進 jiffies 的那顆 CPU，jiffies 就凍住了。別的 CPU 要怎麼接手？' })
.code({ file: TS, fn: 'static void tick_nohz_stop_tick(struct tick_sched *ts, int cpu)', from: 'tick_cpu = READ_ONCE(tick_do_timer_cpu);', to: 'tick_sched_flag_set(ts, TS_FLAG_DO_TIMER_LAST);', focus: {
  mine: 'if (tick_cpu == cpu) {', drop: 'WRITE_ONCE(tick_do_timer_cpu, TICK_DO_TIMER_NONE);', last: 'tick_sched_flag_set(ts, TS_FLAG_DO_TIMER_LAST);' }, title: 'tick_nohz_stop_tick()（節錄：交出職責）' })
.p('放棄職責後設成 <code>NONE</code>。下一個跑到 tick 的 CPU 認領（<code>tick_sched_do_timer()</code>）。並記下「我是最後一個持有者」：這顆 CPU 睡覺時不能超過 <code>timekeeping_max_deferment()</code>，它回傳的就是第 1 回的 <code>max_idle_ns</code>，其他 CPU 可以睡任意久。')
.p('接著把 <code>sched_timer</code> 改排到算出來的時間。沒有任何事時直接取消：')
.code({ file: TS, fn: 'static void tick_nohz_stop_tick(struct tick_sched *ts, int cpu)', from: 'ts->next_tick = expires;', to: 'HRTIMER_MODE_ABS_PINNED_HARD);', focus: {
  max: 'if (unlikely(expires == KTIME_MAX)) {', cancel: 'hrtimer_cancel(&ts->sched_timer);', start: 'hrtimer_start(&ts->sched_timer, expires,' }, title: 'tick_nohz_stop_tick()（節錄：改排）' })
.fig({ type: 'memory', id: 'gap', title: 'CPU 的時間軸', regions: [ { id: 'r1', label: '每 4 ms 一次 tick', w: 4, cls: 'data' }, { id: 'r2', label: 'idle，tick 停掉', sub: '睡到下一個 timer', w: 8, cls: 'dim' }, { id: 'r3', label: '醒來，補帳', w: 3, cls: 'hot' } ] })
.conclude('<b>手法：單一負責人可以「放棄」，下一個路過的人認領</b>，不需要選舉。',
  { proof: 'ftrace 看到 idle 時 <code>tick_nohz_handler</code> 的 hrtimer 從每 4 ms 改排到遠處（例如 <code>expires=1696000000</code>）。' })

.section('醒來時把錯過的帳補上', {
  goal: '任何中斷把 CPU 叫醒，第一段程式讀到的 jiffies 就是對的。',
  problem: '睡了很久，jiffies 可能沒人更新。中斷處理可能馬上用 jiffies 算逾時。' })
.p('硬中斷入口發現本 CPU 正在 idle，先更新 jiffies（<code>tick_nohz_irq_enter()</code> 路徑）。離開 idle 迴圈時重開 tick：')
.code({ file: TS, fn: 'static void tick_nohz_restart_sched_tick(struct tick_sched *ts, ktime_t now)', focus: { j: 'tick_do_update_jiffies64(now);', idle: 'timer_clear_idle();', flag: 'tick_sched_flag_clear(ts, TS_FLAG_STOPPED);', go: 'tick_nohz_restart(ts, now);' } })
.p('<code>tick_nohz_restart()</code> 把到期點往前推到下一個<b>原本的格線</b>上，不是「現在加 4 ms」。所以所有 CPU 的 tick 相位不漂移。')
.p('<code>timer_clear_idle()</code> 清掉 <code>timer_base</code> 的 idle 旗標。idle 期間，別的 CPU 排一支 pinned timer 進來時要送 IPI 叫醒它（<code>trigger_dyntick_cpu()</code>）：')
.code({ file: TM, fn: 'trigger_dyntick_cpu(struct timer_base *base, struct timer_list *timer)', focus: { def: 'if (!is_timers_nohz_active() || timer->flags & TIMER_DEFERRABLE)', idle: 'if (base->is_idle) {', ipi: 'wake_up_nohz_cpu(base->cpu);' } })
.conclude('<b>手法：停掉週期性工作後，所有「依賴它更新」的值要在喚醒路徑補齊</b>，而且別人加新工作時要能叫醒你。',
  { proof: '下面的 lab：<code>nohz=off</code> 時 idle CPU 5 秒收 1261 次；預設只有幾十次。' })

.section('讓忙著的 CPU 也能停 tick', {
  goal: '知道 NO_HZ_FULL 想解決什麼、有什麼代價。本 build 沒有開。',
  problem: 'HPC 和即時應用只跑一個執行緒，每 4 ms 被打斷一次仍是干擾。可是忙碌的 CPU 需要 tick 做排程、POSIX CPU timer、perf。' })
.p('NO_HZ_FULL 用<b>相依遮罩</b>回答「現在能不能停」。四個層級各一個：全系統、CPU、task、process：')
.code({ file: TS, fn: 'static bool can_stop_full_tick(int cpu, struct tick_sched *ts)', from: 'static bool can_stop_full_tick(int cpu, struct tick_sched *ts)', to: 'if (check_tick_dependency(&current->signal->tick_dep_mask))', title: 'can_stop_full_tick()（節錄；本 build 沒有編進去，整段反灰）' })
.p('需要 tick 的子系統用 <code>tick_nohz_dep_set*()</code> 掛上相依。在 <code>nohz_full=</code> 清單上的 CPU，RCU callback 移到別處處理。排程器的 tick 改由 workqueue 以約 1 Hz 遠端代跑（<code>sched_tick_remote()</code>）。', { cite: [['kernel/sched/core.c', 'Run the remote tick once per second (1Hz). This arbitrary'], ['Documentation/admin-guide/kernel-parameters.txt', 'will have their RCU callbacks offloaded,']] })
.aside('<p>「full」不代表完全沒有中斷。裝置中斷、IPI、必要的 kernel 工作仍然會打斷。要量干擾來源，用 <code>osnoise</code> 或 <code>timerlat</code> tracer（本 build 沒開）。</p>', { kind: 'warn' })
.fig({ type: 'table', id: 'nohz', cols: ['設定', 'idle CPU', '忙碌 CPU'], rows: [
  { cells: ['HZ_PERIODIC', '照常 tick', '照常 tick'] }, { cells: ['NO_HZ_IDLE（本 build）', '停', '照常 tick'], cls: 'ok' }, { cells: ['NO_HZ_FULL + nohz_full=', '停', '沒有相依時停'] } ] })
.conclude('<b>手法：用位元遮罩收集「反對停止」的理由</b>，任何一個非零就保留。',
  { proof: '未確認：本 build 沒開 <code>CONFIG_NO_HZ_FULL</code>。確認方法是另建 build、開機加 <code>nohz_full=1</code>，再數 CPU 1 的 arch_timer 中斷。', cite: [TS, 'static bool can_stop_full_tick(int cpu, struct tick_sched *ts)'] })

.section('從外面看出 tick 有沒有停', {
  goal: '遇到「idle 耗電高」或「隔離的 CPU 有雜訊」時，知道看哪裡。',
  problem: 'tick 停不停是一連串條件的結果，光看程式不知道現在卡在哪一個。' })
.fig({ type: 'table', id: 'see', cols: ['看什麼', '回答什麼'], rows: [
  { cells: ['<code>/proc/interrupts</code> 的 arch_timer', '每顆 CPU 實際收到幾次'] }, { cells: ['<code>/proc/timer_list</code>', '<code>.nohz</code>、<code>.idle_calls</code>、<code>.idle_sleeps</code>、下一個到期的 timer 是誰'] },
  { cells: ['<code>timer:tick_stop</code> tracepoint', '成功與否，以及擋住的相依'] }, { cells: ['dmesg 的 <code>NOHZ tick-stop error</code>', 'softirq 還 pending 時想停 tick'], cls: 'bad' } ] })
.p('最後那一行由 <code>report_idle_softirq()</code> 印出。寫 driver 或網路程式時，在不對的脈絡 raise softirq 卻沒有人處理，就會看到它：')
.code({ file: TS, fn: 'static bool report_idle_softirq(void)', from: 'if (ratelimit < 10) {', to: 'ratelimit++;', focus: { w: 'pr_warn("NOHZ tick-stop error: local softirq work is pending, handler #%02x!!!\\n",' }, title: 'report_idle_softirq()（節錄）' })
.p('兩個開機參數可以當對照組。<code>nohz=off</code> 讓 tick 永遠不停。<code>highres=off</code> 讓 hrtimer 退回 tick 精度，但停 tick 照常。')
.conclude('<b>手法：效能和省電問題先量「中斷次數」，再往下查誰讓 tick 留著。</b>',
  { proof: '<code>highres=off</code>：<code>.hres_active</code> 是 0，idle 視窗仍只有 46 和 47 次。' })

.verify('<p><code>apps/ch16-lab test=ticks</code> 數 5 秒內的 timer 中斷：</p><pre>ch16 ticks in 5s, idle: cpu0=38 cpu1=46\nch16 ticks in 5s, busy-cpu1: cpu0=39 cpu1=1254</pre><p>忙碌的 CPU 1 收到約 5 × 250 = 1250 次；閒著的只有幾十次。實際數字每次不同。</p>')
.next('idle CPU 睡到它的下一支 timer。如果那支 timer 其實可以給別人跑，CPU 就能睡得更久。下一回看 timer migration。')
.emit();
