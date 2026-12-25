'use strict';
const { P, r, series } = require('./lib');
const ARCH = 'drivers/clocksource/arm_arch_timer.c';

P.chapter({ series, n: 1 })

.section('把「現在幾點」和「到時叫我」分開', {
  goal: '核心裡有兩個獨立的抽象：一個只負責讀時間，一個只負責排中斷。',
  problem: '課本只有一個「timer」：它週期性中斷，核心在中斷裡把時間加一。這樣時間的解析度等於中斷週期。想要奈秒級時間，又想讓 CPU 睡著時不被中斷，兩件事就得拆開。' })
.p('硬體只需要提供兩個能力。第一個是一個<b>一直往上數、不會停</b>的計數器。第二個是一個<b>到了指定值就發中斷</b>的比較器。Linux 給它們各一個結構：<code>struct clocksource</code> 和 <code>struct clock_event_device</code>。')
.p('arm64 的 generic timer 兩個都有。讀時間那一半很短：')
.code({ file: ARCH, fn: 'static struct clocksource clocksource_counter = {', focus: {
  rating: '.rating	= 400,', read: '.read	= arch_counter_read,' } })
.p(`${r('cs', 'clocksource')} 的核心就是一個 <code>read()</code> 回傳目前計數。排中斷那一半是每顆 CPU 一份的 <code>clock_event_device</code>：`)
.code({ file: ARCH, fn: 'static void __arch_timer_setup(struct clock_event_device *clk)', from: 'clk->features = CLOCK_EVT_FEAT_ONESHOT;', to: 'clockevents_config_and_register(clk, arch_timer_rate, 0xf, max_delta);',
  focus: { one: 'clk->features = CLOCK_EVT_FEAT_ONESHOT;', name: 'clk->name = "arch_sys_timer";', cpu: 'clk->cpumask = cpumask_of(smp_processor_id());', sne: 'clk->set_next_event = sne;' },
  skip: [['switch (arch_timer_uses_ppi) {', 'BUG();']], title: '__arch_timer_setup()（節錄）' })
.p('<code>ONESHOT</code> 表示它支援「只打一次」。<code>cpumask</code> 說這個裝置只屬於本 CPU。略過的 <code>switch</code> 依開機時的 exception level 選用虛擬或實體 timer 的那組暫存器。')
.fig({ type: 'struct', id: 'two', structs: [
  { name: 'struct clocksource（全系統一個在用）', fields: [ { id: 'cs', name: 'read()', note: '回傳計數值' }, { id: 'cs-m', name: 'mult, shift', note: '計數換成奈秒' }, { id: 'cs-r', name: 'rating', note: '分數高的勝出' } ] },
  { name: 'struct clock_event_device（每顆 CPU 一個）', fields: [ { id: 'ce-s', name: 'set_next_event()', note: '多少個週期後中斷' }, { id: 'ce-h', name: 'event_handler', note: '中斷來了呼叫誰', cls: 'hot' }, { id: 'ce-b', name: 'min/max_delta_ns', note: '能排的最短與最長' } ] } ] })
.conclude('<b>手法：把一顆硬體的兩種能力拆成兩個介面</b>，上層只依賴自己需要的那一個。',
  { proof: 'GDB 開機完成時讀到 clocksource <code>arch_sys_counter</code>（rating 400）和 CPU 0 的 clockevent <code>arch_sys_timer</code>（rating 450）。' })

.section('用整數乘法把計數換成奈秒', {
  goal: '讀時間時只做一次乘法和一次位移，不做除法。',
  problem: '計數器的單位是「硬體週期」。這台 QEMU 的頻率是 62.5 MHz，一格 16 ns。換一塊板子頻率就不同。每次讀時間都做 64 位元除法太貴，kernel 裡又不能用浮點數。' })
.p('做法是註冊時先算好兩個整數 <code>mult</code> 和 <code>shift</code>，之後永遠用 <code>(cycles × mult) &gt;&gt; shift</code>：')
.code({ file: 'include/linux/clocksource.h', fn: 'static inline s64 clocksource_cyc2ns(u64 cycles, u32 mult, u32 shift)', focus: { m: 'return ((u64) cycles * mult) >> shift;' } })
.p('<code>shift</code> 越大，<code>mult</code> 越大，精度越好；但 <code>cycles × mult</code> 也越容易超出 64 位元。挑值的函式把「這個轉換至少要能撐幾秒」當參數：')
.code({ file: 'kernel/time/clocksource.c', fn: 'clocks_calc_mult_shift(u32 *mult, u32 *shift, u32 from, u32 to, u32 maxsec)', from: 'tmp = ((u64)maxsec * from) >> 32;', to: '*shift = sft;',
  focus: { range: 'tmp = ((u64)maxsec * from) >> 32;', pick: 'if ((tmp >> sftacc) == 0)' } })
.fig({ type: 'flow', id: 'conv', title: '這台機器的兩個方向', nodes: [
  { id: 'cyc', label: '計數值', sub: '62.5 MHz', kind: 'hw', col: 1, row: 1 },
  { id: 'ns', label: '奈秒', sub: 'kernel 用的單位', kind: 'mem', col: 3, row: 1 } ],
  edges: [ { from: 'cyc', to: 'ns', kind: 'data', label: '× 134217728 >> 23（= ×16）' } ],
  caption: 'clockevent 走反方向：奈秒 × 8388608 >> 27，也就是 × 0.0625。' })
.aside('<p>換算常數之後還會被 NTP 微調。timekeeping 自己存一份 <code>mult</code>（<code>tk-&gt;tkr_mono.mult</code>），原始碼註解寫明這是為了配合 NTP 抵銷時鐘漂移而調整。clocksource 結構裡的那份不動。</p>', { kind: 'deep' })
.conclude('除法只在註冊時做一次，之後每次換算是一次乘法加一次位移。',
  { proof: 'GDB：clocksource <code>mult=134217728 shift=23</code>（16 ns／週期）；clockevent <code>mult=8388608 shift=27</code>（0.0625 週期／ns）。', cite: ['kernel/time/clocksource.c', 'The @maxsec conversion range argument controls the time frame in'] })

.section('讓硬體在指定時刻打一次中斷', {
  goal: '給一個「再過多少週期」，硬體到時發一次中斷，之後安靜。',
  problem: '上層說的是絕對時間（奈秒）。硬體要的是「比較器裡放哪個值」。中間要換算，還要處理「時間太近硬體排不出來」和「太遠超出暫存器」。' })
.p('共通層 <code>clockevents_program_event()</code> 把絕對時間變成週期數：')
.code({ file: 'kernel/time/clockevents.c', fn: 'int clockevents_program_event(struct clock_event_device *dev, ktime_t expires, bool force)', from: 'delta = ktime_to_ns(ktime_sub(expires, ktime_get()));', to: 'dev->next_event_forced = 1;',
  focus: { delta: 'delta = ktime_to_ns(ktime_sub(expires, ktime_get()));', past: 'if (delta <= 0 && !force)', clamp: 'delta = min(delta, (int64_t) dev->max_delta_ns);', conv: 'cycles = ((u64)delta * dev->mult) >> dev->shift;', minimum: 'if (dev->set_next_event(dev->min_delta_ticks, dev)) {' } })
.p('時間已經過了又沒要求 <code>force</code>，就回 <code>-ETIME</code>。太遠就夾到 <code>max_delta_ns</code>：中斷會提早來，上層發現還沒到期，再排一次。太近（不到 <code>min_delta_ns</code>）就改排硬體最小值。')
.p('驅動層只做一件事：讀現在的計數，加上週期數，寫進比較暫存器 <code>CVAL</code>。')
.code({ file: ARCH, fn: 'static __always_inline void set_next_event(const int access, unsigned long evt,', focus: {
  en: 'ctrl |= ARCH_TIMER_CTRL_ENABLE;', cnt: 'cnt = __arch_counter_get_cntvct();', cval: 'arch_timer_reg_write_cp15(access, ARCH_TIMER_REG_CVAL, evt + cnt);' } })
.fig({ type: 'memory', id: 'line', title: '計數器時間軸', regions: [
  { id: 'past', label: '已經過去', w: 5, cls: 'dim' }, { id: 'wait', label: 'evt 個週期', w: 4, cls: 'hot' }, { id: 'after', label: '中斷條件成立', w: 3, cls: 'ok' } ],
  ptrs: [ { id: 'now', label: 'CNTVCT（現在）', at: 'wait' }, { id: 'cval', label: 'CVAL', at: 'after' } ],
  caption: '計數到達 CVAL 後，CTRL 的 ISTATUS 位元成立，中斷訊號送到 GIC。' })
.conclude('排中斷就是寫一個<b>絕對的</b>比較值；上層只需要給「多久以後」。',
  { proof: 'CPU 0 的 <code>set_next_event</code> 指向 <code>arch_timer_set_next_event_virt</code>；<code>min_delta_ns=1000</code>、<code>max_delta_ns=2199023255551</code>（約 36 分鐘）。' })

.section('中斷來了交給可以換掉的 handler', {
  goal: '驅動不知道上層是誰，只呼叫一個函式指標。',
  problem: '開機初期只有週期性 tick。等 clocksource 就緒，同一顆硬體要改成單次模式，中斷要交給高精度 timer。驅動不應該跟著改。' })
.code({ file: ARCH, fn: 'static __always_inline irqreturn_t timer_handler(const int access,', focus: {
  st: 'if (ctrl & ARCH_TIMER_CTRL_IT_STAT) {', mask: 'ctrl |= ARCH_TIMER_CTRL_IT_MASK;', call: 'evt->event_handler(evt);' } })
.p('先遮住中斷，再呼叫 handler。這個 timer 是 level 型訊號：條件成立期間一直拉著，不遮住就會立刻再進來。下一次 <code>set_next_event()</code> 寫新的 <code>CVAL</code> 並解除遮罩。')
.p('切換發生在 CPU 第一次發現可以用高精度模式時：')
.code({ file: 'kernel/time/hrtimer.c', fn: 'static void hrtimer_switch_to_hres(void)', focus: {
  init: 'if (tick_init_highres()) {', on: 'base->hres_active = true;', tick: 'tick_setup_sched_timer(true);', go: 'retrigger_next_event(NULL);' } })
.p('<code>tick_init_highres()</code> 把 <code>event_handler</code> 換成 <code>hrtimer_interrupt</code>。從這一刻起硬體不再週期性中斷。週期性的 tick 改由一支 hrtimer 假裝（<code>tick_setup_sched_timer()</code>），第 5 回細看。')
.fig({ type: 'chain', id: 'irq', items: [
  { id: 'i1', fn: 'arch_timer_handler_virt()', depth: 0 }, { id: 'i2', fn: 'timer_handler()', depth: 1, note: '遮住中斷' },
  { id: 'i3', fn: 'evt->event_handler', depth: 2, note: '函式指標', cls: 'hot' }, { id: 'i4', fn: 'hrtimer_interrupt()', depth: 3, note: '高精度模式下' } ] })
.aside('<p>有些 SoC 的 CPU 進入深度睡眠時，本地 timer 也跟著停。這種裝置會帶 <code>CLOCK_EVT_FEAT_C3STOP</code>，核心要另外找一個不會停的裝置代發中斷（tick broadcast，<code>kernel/time/tick-broadcast.c</code>）。寫 cpuidle 或 timer 驅動時要注意這個旗標。</p>', { kind: 'deep' })
.conclude('<b>手法：中斷源用函式指標接上層</b>，開機中途切換模式不必改驅動。',
  { proof: 'GDB：CPU 0 的 <code>event_handler</code> 是 <code>hrtimer_interrupt</code>；在該函式停下時 <code>dev-&gt;name</code> 是 <code>arch_sys_timer</code>。' })

.section('讓長時間睡眠也不讓換算溢位', {
  goal: '知道 CPU 最多能睡多久，時間還算得對。',
  problem: '換算是 64 位元的乘法。兩次更新時間之間如果隔得太久，<code>cycles × mult</code> 會超出 64 位元。計數器本身也只有有限的位元數，會繞回。停掉 tick 之後，誰保證不會睡太久？' })
.p('每個 clocksource 註冊時就算好這個上限：')
.code({ file: 'kernel/time/clocksource.c', fn: 'u64 clocks_calc_max_nsecs(u32 mult, u32 shift, u32 maxadj, u64 mask, u64 *max_cyc)', focus: {
  mul: 'do_div(max_cycles, mult+maxadj);', mask: 'max_cycles = min(max_cycles, mask);', half: 'max_nsecs >>= 1;' } })
.p('兩個限制取小的：乘法不溢位（除以 <code>mult + maxadj</code>，<code>maxadj</code> 是 NTP 可能加上去的量），以及計數器位寬 <code>mask</code>。最後再砍一半，留空間偵測壞掉的硬體。結果存在 <code>max_idle_ns</code>。停 tick 時，負責更新時間的 CPU 不會睡超過它（第 5 回）。')
.code({ file: 'kernel/time/timekeeping.c', fn: 'static __always_inline u64 timekeeping_cycles_to_ns(const struct tk_read_base *tkr, u64 cycles)', focus: {
  d: 'u64 mask = tkr->mask, delta = (cycles - tkr->cycle_last) & mask;', big: 'if (unlikely(delta > tkr->clock->max_cycles)) {', neg: 'if (delta & ~(mask >> 1))', safe: 'return delta_to_ns_safe(tkr, delta);' } })
.p('讀時間的路徑仍然防一手。差值太大時分兩種：最高位是 1，多半是「倒退」（不同 CPU 的計數器有微小落差），就當作沒前進；否則改走不會溢位的慢路徑。<b>快路徑只有一個 <code>unlikely</code> 分支。</b>')
.fig({ type: 'table', id: 'ov', cols: ['delta = 現在 − cycle_last', '走哪條'], rows: [
  { cells: ['≤ max_cycles', '<code>delta × mult + xtime_nsec</code>，一般情況'] },
  { cells: ['&gt; max_cycles 且最高位為 1', '視為倒退，回傳上次的值'], cls: 'bad' },
  { cells: ['&gt; max_cycles 且最高位為 0', '<code>delta_to_ns_safe()</code>，128 位元乘法'], cls: 'hot' } ] })
.conclude('<b>手法：快路徑靠一個事先算好的上限保證安全</b>，超出上限才走慢路徑。',
  { proof: 'dmesg：<code>arch_sys_counter: mask: 0x1ffffffffffffff max_cycles: 0x1cd42e208c, max_idle_ns: 881590405314 ns</code>（約 14.7 分鐘）。', cite: ['kernel/time/clocksource.c', 'max_nsecs >>= 1;'] })

.section('讓不同板子挑到最好的硬體', {
  goal: '多個時間硬體同時存在時，核心自動選一個，使用者也能改。',
  problem: 'x86 上同時有 TSC、HPET、ACPI PM timer，品質差很多。arm SoC 上也可能有不只一個。核心不能寫死。' })
.p('每個 clocksource 帶一個 <code>rating</code>。清單依 rating 由高到低排，選第一個合格的：')
.code({ file: 'kernel/time/clocksource.c', fn: 'static struct clocksource *clocksource_find_best(bool oneshot, bool skipcur)', focus: {
  loop: 'list_for_each_entry(cs, &clocksource_list, list) {', hres: 'if (oneshot && !(cs->flags & CLOCK_SOURCE_VALID_FOR_HRES))', win: 'return cs;' } })
.p('已經進入單次模式時，沒有 <code>VALID_FOR_HRES</code> 的裝置會被跳過：它不夠準，不能拿來排高精度事件。使用者可以寫 <code>current_clocksource</code> 覆蓋選擇，但同一條規則仍然擋著。')
.aside('<p>clocksource watchdog 用另一個時鐘定期比對，發現偏差就把它標成不穩定並降級。原始碼在 <code>clocksource_watchdog()</code>。x86 的 dmesg 看到 <code>Marking clocksource ... unstable</code> 就是它。</p>', { kind: 'deep' })
.fig({ type: 'table', id: 'sys', cols: ['想看什麼', '讀哪裡'], rows: [
  { cells: ['目前的 clocksource', '<code>/sys/devices/system/clocksource/clocksource0/current_clocksource</code>'] },
  { cells: ['每顆 CPU 的 clockevent', '<code>/sys/devices/system/clockevents/clockevent0/current_device</code>'] },
  { cells: ['裝置的常數和下一個事件', '<code>/proc/timer_list</code>（需要 root）'] } ] })
.conclude('<b>手法：每個實作自己打分數</b>，共通層只做「挑最高分且合格的」。',
  { proof: '<code>apps/ch16-lab/observe.sh</code>：<code>current_clocksource: arch_sys_counter</code>，<code>available_clocksource</code> 也只有它；<code>clockevent0: arch_sys_timer</code>；dmesg 有 <code>Switched to clocksource arch_sys_counter</code>。' })

.verify('<p><code>verify/run.sh ch16-clock-b1</code> 在開機完成時讀出兩個裝置：</p><pre>ch16 clocksource name=arch_sys_counter rating=400 mult=134217728 shift=23\nch16 clockevent name=arch_sys_timer rating=450 mult=8388608 shift=27 min_delta_ns=1000\nch16 clockevent event_handler: &lt;hrtimer_interrupt&gt;\nch16 clockevent set_next_event: &lt;arch_timer_set_next_event_virt&gt;</pre><p>（節錄。）兩個抽象、換算常數、目前的接收者都對得上。</p>')
.next('硬體能讀、能排。下一回先看「讀」：jiffies 和 <code>ktime_get()</code> 怎麼讓任何脈絡都讀到一致的時間。')
.emit();
