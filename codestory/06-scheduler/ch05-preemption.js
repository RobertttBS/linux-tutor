'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const CORE = 'kernel/sched/core.c', KC = 'kernel/Kconfig.preempt', PH = 'arch/arm64/include/asm/preempt.h';
const EC = 'kernel/entry/common.c', IE = 'include/linux/irq-entry-common.h';

P.chapter({ series: __dirname + '/series.json', n: 5 })
.recall('tick 或喚醒發現目前的 task 該讓了：更高類別用 <code>resched_curr()</code>，fair 內部用 <code>resched_curr_lazy()</code>。它們都只是「立旗標」。')

.section('把要求記在目前 task 身上', {
  goal: '要求重排可以從任何地方發出，包括中斷裡和別顆 CPU。',
  problem: '想換人的那一刻，CPU 可能在中斷處理中，或持有 spinlock。直接呼叫 <code>schedule()</code> 不安全。要把「待辦」存在哪裡、怎麼讓對方看到？' })
.p('存在目前 task 的 <code>thread_info-&gt;flags</code>。arm64 有兩個位元：<code>TIF_NEED_RESCHED</code>（1）和 <code>TIF_NEED_RESCHED_LAZY</code>（2）。')
.code({ file: CORE, fn: 'static void __resched_curr(struct rq *rq, int tif)', from: 'if (is_idle_task(curr) && tif == TIF_NEED_RESCHED_LAZY)', to: 'trace_sched_wake_idle_without_ipi(cpu);', title: '__resched_curr()（節錄）', focus: {
    idle: 'tif = TIF_NEED_RESCHED;', dup: 'if (cti->flags & ((1 << tif) | _TIF_NEED_RESCHED))', local: { has: 'set_ti_thread_flag(cti, tif);', refs: ['fl-f'] }, fold: { has: 'set_preempt_need_resched();', refs: ['fl-p'] }, ipi: { has: 'smp_send_reschedule(cpu);', refs: ['fl-i'] } } })
.p(`三件事。第一，${r('fl-f', '立旗標')}。第二，只有「立即」那種才同步到 ${r('fl-p', '<code>preempt_count</code>')}。第三，對方在別顆 CPU 時，只有「立即」那種才${r('fl-i', '送 IPI')}；lazy 不打斷人家。`)
.fig({ type: 'table', id: 'fl', cols: ['動作', 'NEED_RESCHED', 'NEED_RESCHED_LAZY'], rows: [
    { id: 'fl-f', cells: ['設旗標', '是', '是'] },
    { id: 'fl-p', cells: ['折進 preempt_count', '是', '否'] },
    { id: 'fl-i', cells: ['遠端 CPU 送 IPI', '是', '否'] } ] })
.conclude('<b>手法：非同步的要求先記旗標，由被要求的一方在安全點執行。</b>',
  { proof: '<code>resched_curr()</code> 和 <code>resched_curr_lazy()</code> 只差傳進來的 <code>tif</code>。', cite: [CORE, '__resched_curr(rq, get_lazy_tif_bit());'] })

.section('回到使用者模式前看一次', {
  goal: '在跑 user 程式的 task 最遲在下一次進出 kernel 時讓出。',
  problem: 'user 程式不會自己檢查旗標。哪個點一定會經過，而且切換一定安全？' })
.p('從系統呼叫、中斷、例外回 user 之前。這時不持有任何 kernel 鎖。迴圈把兩種旗標<b>一視同仁</b>：')
.code({ file: EC, fn: '__exit_to_user_mode_loop(struct pt_regs *regs,', from: 'while (ti_work & EXIT_TO_USER_MODE_WORK_LOOP) {', to: 'uprobe_notify_resume(regs);', title: '__exit_to_user_mode_loop()（節錄）', focus: { both: 'if (ti_work & (_TIF_NEED_RESCHED | _TIF_NEED_RESCHED_LAZY)) {', s: 'schedule();' } })
.aside('<p><code>rseq_grant_slice_extension()</code> 讓登記過的 user 程式在特定條件下多跑一小段再讓出。這是 7.x 加的機制。</p>', { kind: 'deep' })
.conclude('<b>對 user 程式，lazy 和立即沒有差別。差別只在 kernel 裡。</b>',
  { proof: '原始碼：兩種旗標寫在同一個 <code>if</code> 裡，任一個成立都呼叫 <code>schedule()</code>。', cite: [EC, 'ti_work & (_TIF_NEED_RESCHED | _TIF_NEED_RESCHED_LAZY)'] })

.section('在 kernel 裡也能被搶走', {
  goal: '一段很長的 kernel 程式執行中，高優先權的 task 能插進來。',
  problem: '只在回 user 時檢查，一個很長的系統呼叫會讓即時 task 等很久。但 kernel 裡隨時切換會破壞 per-CPU 資料、讓拿著鎖的人睡著。怎麼知道「現在能不能切」？' })
.p('每個 task 有 <code>preempt_count</code>：拿 spinlock、關搶佔、進中斷都會加。0 才能切。arm64 把它和「不需要重排」旗標擺在同一個 64 位元字裡：')
.code({ file: PH, fn: 'static inline void set_preempt_need_resched(void)', focus: { z: { has: 'current_thread_info()->preempt.need_resched = 0;', refs: ['pc-n3', 'pc-n4'] } } })
.code({ file: PH, fn: 'static inline bool __preempt_count_dec_and_test(void)', focus: { dec: { has: '__preempt_count_sub(1);', refs: ['pc-dec', 'pc-c4'] }, chk: { has: 'return should_resched(0);', refs: ['pc-n4', 'pc-c4'] } } })
.p('看「要不要換」和「能不能切」的四種組合，哪一種會讓整個字變成 0：')
.fig({ type: 'tree', id: 'pc',
  title: 'preempt_enable() 時，兩半都是 0 才換人',
  alt: 'preempt_count 的四種組合。need_resched 是 1 表示沒人要立即換，count 是 1 表示不能切。只有兩半都是 0 時整個字等於 0，這時換人。preempt_enable() 把 count 從 1 減到 0',
  width: 390, height: 340,
  legend: '每一列是同一個 64 位元字的一種狀態，左邊是高位。count 大於 1 時和 1 一樣，不能切。只有立即旗標會把 need_resched 寫成 0，lazy 不會。',
  items: {
    hn: { shape: 'text', x: 62, y: 16, label: 'need_resched', size: 14 }, hn2: { shape: 'text', x: 62, y: 36, label: '高 32 位元', size: 14 },
    hc: { shape: 'text', x: 166, y: 16, label: 'count', size: 14 }, hc2: { shape: 'text', x: 166, y: 36, label: '低 32 位元', size: 14 },
    hr: { shape: 'text', x: 236, y: 26, label: '結果', size: 14, anchor: 'start' },
    n1: { shape: 'box', x: 62, y: 76, w: 100, h: 46, label: '1', sub: '不急著換' }, c1: { shape: 'box', x: 166, y: 76, w: 100, h: 46, label: '0', sub: '可以切' },
    r1: { shape: 'text', x: 236, y: 76, label: '繼續跑', anchor: 'start' },
    n2: { shape: 'box', x: 62, y: 138, w: 100, h: 46, label: '1', sub: '不急著換' }, c2: { shape: 'box', x: 166, y: 138, w: 100, h: 46, label: '1', sub: '不能切' },
    r2: { shape: 'text', x: 236, y: 138, label: '繼續跑', anchor: 'start' },
    n3: { shape: 'box', x: 62, y: 200, w: 100, h: 46, label: '0', sub: '要換', tone: 'warn' }, c3: { shape: 'box', x: 166, y: 200, w: 100, h: 46, label: '1', sub: '不能切' },
    r3: { shape: 'text', x: 236, y: 200, label: '等 count 降到 0', anchor: 'start' },
    n4: { shape: 'box', x: 62, y: 304, w: 100, h: 46, label: '0', sub: '要換', tone: 'ok' }, c4: { shape: 'box', x: 166, y: 304, w: 100, h: 46, label: '0', sub: '可以切', tone: 'ok' },
    r4: { shape: 'text', x: 236, y: 304, label: '整個字是 0：換人', anchor: 'start', tone: 'ok' } },
  edges: { dec: { from: 'c3', to: 'c4', label: 'preempt_enable()' } }, hot: ['n4', 'c4'] })
.p('<code>need_resched</code> 反過來存（0 才是要換），所以兩個條件同時成立時整個字剛好等於 0，一次比較就知道。中斷關著時，<code>preempt_schedule()</code> 會直接返回，不換人。')
.p('<code>preempt_enable()</code> 把深度減 1，結果整個字是 0 就呼叫 <code>preempt_schedule()</code>。另一個點是中斷返回 kernel 時：')
.code({ file: 'kernel/entry/common.c', fn: 'void irqentry_exit_cond_resched(void)', from: 'if (!preempt_count()) {', to: 'preempt_schedule_irq();', title: 'irqentry_exit_cond_resched()（節錄）', focus: { c: 'if (!preempt_count()) {', n: 'if (need_resched() && arch_irqentry_exit_need_resched())', go: 'preempt_schedule_irq();' } })
.p('<code>need_resched()</code> <b>只看 <code>TIF_NEED_RESCHED</code></b>。lazy 旗標在這兩個點都不觸發。')
.conclude('<b>手法：用一個計數同時表達「能不能打斷」的所有理由</b>，再把「要不要打斷」併進同一個字。',
  { proof: '<code>thread_info</code> 的註解寫明 <code>preempt_count</code>「0 =&gt; preemptible, &lt;0 =&gt; bug」。', cite: [['arch/arm64/include/asm/thread_info.h', '0 => preemptible, <0 => bug'], ['include/linux/thread_info.h', 'return tif_test_bit(TIF_NEED_RESCHED);']] })

.section('讓一般 task 之間少打斷一點', {
  goal: 'RT 仍能立刻搶；一般 task 互搶等到回 user 或下一個 tick。',
  problem: '完全可搶佔讓延遲低，但一個拿著 mutex 的 task 常被同類打斷，別人搶同一把鎖時就要陪著等。要怎麼只對一般 task 客氣？' })
.p('答案就是那個第二個旗標。模型由 <code>get_lazy_tif_bit()</code> 決定：full 模式下 lazy 要求其實設「立即」旗標；lazy 模式才設 lazy 旗標。')
.code({ file: CORE, fn: 'static __always_inline int get_lazy_tif_bit(void)', focus: { l: 'return TIF_NEED_RESCHED_LAZY;', f: 'return TIF_NEED_RESCHED;' } })
.p('lazy 不會無限拖延。下一個 tick 看到 lazy 旗標還在，就升級成立即：')
.code({ file: CORE, fn: 'void sched_tick(void)', from: 'if (dynamic_preempt_lazy() && tif_test_bit(TIF_NEED_RESCHED_LAZY))', to: 'donor->sched_class->task_tick(rq, donor, 0);', title: 'sched_tick()（節錄）', focus: { up: { has: 'resched_curr(rq);', refs: ['when-v2', 'when-y3'] } } })
.p('一般 task A 在 kernel 裡跑，中斷喚醒一般 task B，而且判定 B 該搶。看旗標立起之後，A 還會續跑多久：')
.fig({ type: 'timeline', id: 'when',
  title: '旗標立起之後，A 還會跑多久',
  alt: '三列時間軸：full 在喚醒 B 的中斷結束時就換成 B；lazy 時，A 若先回 user，回去前換；A 若一直在 kernel，下一個 tick 才換',
  width: 390, height: 250,
  legend: '橫軸是時間，示意不按比例。假設 A 沒拿 spinlock、沒關搶佔，也沒有自己去睡。RT task 醒來搶 A 時，兩種模式都走第一列。',
  items: {
    v1: { shape: 'vline', x: 140, y: 133, h: 206 }, v2: { shape: 'vline', x: 300, y: 133, h: 206 },
    flag: { shape: 'text', x: 140, y: 18, label: 'B 醒來，立旗標', size: 14 }, tick: { shape: 'text', x: 300, y: 18, label: '下一個 tick', size: 14 },
    l1: { shape: 'text', x: 12, y: 50, label: 'full', anchor: 'start', size: 14 },
    y1: { shape: 'text', x: 148, y: 50, label: '中斷結束就換', anchor: 'start', size: 14 },
    a1: { shape: 'bar', x: 12, y: 81, w: 128, h: 26, label: 'A 在 kernel', tone: 'accent' },
    b1: { shape: 'bar', x: 140, y: 81, w: 238, h: 26, label: 'B', tone: 'ok' },
    l2: { shape: 'text', x: 12, y: 118, label: 'lazy，A 快回 user', anchor: 'start', size: 14 },
    y2: { shape: 'text', x: 148, y: 118, label: '回 user 前換', anchor: 'start', size: 14 },
    a2: { shape: 'bar', x: 12, y: 149, w: 128, h: 26, label: 'A 在 kernel', tone: 'accent' },
    d2: { shape: 'bar', x: 140, y: 149, w: 84, h: 26, label: 'A 續跑', tone: 'warn' },
    b2: { shape: 'bar', x: 224, y: 149, w: 154, h: 26, label: 'B', tone: 'ok' },
    l3: { shape: 'text', x: 12, y: 186, label: 'lazy，A 沒回 user', anchor: 'start', size: 14 },
    y3: { shape: 'text', x: 148, y: 186, label: 'tick 升級旗標才換', anchor: 'start', size: 14 },
    a3: { shape: 'bar', x: 12, y: 217, w: 128, h: 26, label: 'A 在 kernel', tone: 'accent' },
    d3: { shape: 'bar', x: 140, y: 217, w: 160, h: 26, label: 'A 續跑', tone: 'warn' },
    b3: { shape: 'bar', x: 300, y: 217, w: 78, h: 26, label: 'B', tone: 'ok' } },
  edges: {}, hot: ['d2', 'd3'] })
.p('full 立的是立即旗標，中斷返回 kernel 時就換。lazy 旗標在那裡不算數，要等 A 回 user，或等下一個 tick 升級旗標，看哪個先到。')
.fig({ type: 'table', id: 'pm', cols: ['', 'full', 'lazy', 'PREEMPT_RT'], rows: [
    { cells: ['RT/DL 喚醒搶 fair', '立刻', '立刻', '立刻'] },
    { cells: ['fair 搶 fair（在 kernel 中）', '立刻', '回 user 或下一個 tick', '依所選模型'] },
    { cells: ['spinlock_t', '關搶佔', '關搶佔', '變成可睡的鎖'] } ] })
.p('arm64 的 Kconfig 只能在 <code>PREEMPT</code>（full）和 <code>PREEMPT_LAZY</code> 之間選，<code>NONE</code> 與 <code>VOLUNTARY</code> 因相依條件選不到。Kconfig 這個選單的預設是 lazy。<code>B1</code> 卻是 full：它以 arm64 的 <code>defconfig</code> 為底，而 <code>defconfig</code> 明寫 <code>CONFIG_PREEMPT=y</code>，蓋過選單預設。開機訊息印 <code>Dynamic Preempt: full</code>。因為有 <code>PREEMPT_DYNAMIC</code>，開機參數加 <code>preempt=lazy</code> 就能換，不必重編。看到「arm64 預設 lazy」這種說法時，要分清是 Kconfig 的預設還是手上那份 <code>.config</code>。<code>PREEMPT_RT</code> 是另一個獨立開關。')
.code({ file: KC, fn: 'config PREEMPT_VOLUNTARY', near: 38, end: 'select PREEMPT_VOLUNTARY_BUILD if !PREEMPT_DYNAMIC', title: 'Kconfig.preempt：VOLUNTARY 為何選不到', focus: { dep: 'depends on !ARCH_HAS_PREEMPT_LAZY' } })
.aside('<p><code>PREEMPT_RT</code> 把 <code>spinlock_t</code> 換成以 rtmutex 實作、不關搶佔的鎖，並把中斷處理搬進 thread。寫驅動時若某段真的不能被打斷，要用 <code>raw_spinlock_t</code>，並確保它很短。</p>', { kind: 'warn' })
.conclude('<b>手法：同一個要求分兩個急度</b>，讓時限（下一個 tick）保證不會餓死。',
  { proof: 'GDB：預設開機時 fair 的重排要求設 bit 1（<code>NEED_RESCHED</code>），加 <code>preempt=lazy</code> 後設 bit 2。', cite: [['arch/arm64/Kconfig', 'select ARCH_HAS_PREEMPT_LAZY'], [KC, 'default PREEMPT_LAZY if ARCH_HAS_PREEMPT_LAZY'], ['arch/arm64/configs/defconfig', 'CONFIG_PREEMPT=y'], [CORE, 'pr_info("Dynamic Preempt: full\\n");', 8085], [KC, 'depends on !ARCH_HAS_PREEMPT_LAZY', 40]] })

.section('寫 kernel 迴圈時別靠舊招', {
  goal: '知道自己的程式會不會擋住別人，以及 per-CPU 資料怎麼保護。',
  problem: '很多舊 driver 和教學說「長迴圈裡呼叫 cond_resched()」。在這個版本的 arm64 上它還有作用嗎？' })
.code({ file: 'include/linux/sched.h', fn: 'extern int __cond_resched(void);', end: 'return 0;', title: 'sched.h：_cond_resched() 的兩個版本（節錄）', focus: { z: 'return 0;' } })
.p('arm64 的兩個模型都有 <code>CONFIG_PREEMPTION</code>，所以 <code>_cond_resched()</code> 回傳 0，什麼都不做。<code>cond_resched()</code> 只剩 <code>__might_resched()</code> 的除錯檢查。迴圈能否讓出，靠的是上面的旗標機制：')
.fig({ type: 'table', id: 'rule', cols: ['你的迴圈', 'full', 'lazy'], rows: [
    { cells: ['不持鎖、不關中斷', '隨時可被搶', '立即要求或下一個 tick 之後'] },
    { cells: ['持 spinlock 或 preempt_disable()', '放開前不能搶', '放開前不能搶'], cls: 'bad' },
    { cells: ['關中斷', '連 tick 都進不來', '連 tick 都進不來'], cls: 'bad' } ] })
.p('常見錯法：讀 <code>smp_processor_id()</code> 之後假設還在同一顆 CPU。可搶佔的 kernel 裡下一行就可能換了。用 <code>get_cpu()</code>/<code>put_cpu()</code>、<code>local_lock</code>，或在 spinlock 保護下操作。開 <code>CONFIG_DEBUG_PREEMPT</code> 會在不安全使用時警告。')
.conclude('<b>臨界區要短；per-CPU 存取要明確保護。</b>這兩條在所有模型都成立。',
  { proof: '未確認：<code>B1</code> 沒有開 <code>CONFIG_DEBUG_PREEMPT</code>，警告沒有實際觸發過；用開了它的 build 在可搶佔處呼叫 <code>smp_processor_id()</code> 即可驗證。', cite: [['include/linux/smp.h', 'extern unsigned int debug_smp_processor_id(void);'], ['lib/Kconfig.debug', 'config DEBUG_PREEMPT']] })

.section('用追蹤事件看一次喚醒到切換', {
  goal: '能在自己的系統上分辨「回 user 時換」和「在 kernel 中被搶」。',
  problem: '前面講的旗標看不到。要有一個不用 GDB 的方法。' })
.p('ftrace 的 <code>sched_waking</code> 和 <code>sched_switch</code> 事件夠用。CPU 1 上放一個 shell 空轉迴圈，再讓 <code>sleep 1</code> 在同一顆 CPU 上醒來。腳本是 <code>apps/ch06-lab/trace-wake.sh</code>，用 <code>tools/vm.sh env TEST=apps/ch06-lab/trace-wake.sh tools/qemu.sh b1</code> 執行（這行指令未驗證）。輸出節錄（時間省略）：')
.p('<code>sh  [001] d.h2.  sched_waking: comm=sleep target_cpu=001</code><br><code>sh  [001] d..2.  sched_switch: prev_comm=sh prev_state=R ==&gt; next_comm=sleep</code><br><code>sleep [001] d..2.  sched_switch: prev_comm=sleep prev_state=R+ ==&gt; next_comm=sh</code>')
.p('第一行的 <code>h</code> 表示在硬中斷裡喚醒（睡眠計時器）。第二行 <code>sh</code> 狀態是 <code>R</code>：它在回 user 前經由 <code>schedule()</code> 讓出。第三行 <code>R+</code> 的加號表示經由搶佔（<code>SM_PREEMPT</code>）被換下：<code>sleep</code> 當時在 kernel 裡。')
.code({ file: 'include/trace/events/sched.h', fn: 'static inline long __trace_sched_switch_state(bool preempt,', focus: { p: 'if (preempt)' } })
.conclude('<b>追排程延遲先看這兩個事件</b>：<code>waking</code> 到 <code>switch</code> 的間隔就是等待時間。',
  { proof: '本次量到上面三行；時間數值在 QEMU 上沒有意義。', cite: ['include/trace/events/sched.h', 'return TASK_REPORT_MAX;'] })

.verify('<p>同一支 GDB 腳本跑兩次，第二次在開機參數加 <code>preempt=lazy</code>：</p>' +
  '<pre># verify/run.sh ch06-preempt-full-b1\nch06 preempt_dynamic_mode=0\nch06 resched_curr_lazy -&gt; tif bit 1\n# verify/run.sh ch06-preempt-lazy-b1\nch06 preempt_dynamic_mode=1\nch06 resched_curr_lazy -&gt; tif bit 2</pre>' +
  '<p>對照總目標：同一個 fair class 的要求，在 full 是立即旗標，在 lazy 是延後旗標。執行中的系統用 <code>cat /sys/kernel/debug/sched/preempt</code> 看目前模型，括號內的是現行的。</p>')
.next('前五回只講單一 task。最後一回把它們放回群組，並看誰保障 fair 不被 RT 餓死。')
.emit();
