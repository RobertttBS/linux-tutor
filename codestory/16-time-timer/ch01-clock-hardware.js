'use strict';
const { P, r, series } = require('./lib');
const ARCH = 'drivers/clocksource/arm_arch_timer.c';

// 補圖用的小工具
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, label, tone });
const V = (x, y, h) => ({ shape: 'vline', x, y, h });
const C = (x, y, tone) => ({ shape: 'circle', x, y, r: 6, tone });

const bits = { type: 'tree', id: 'bits', title: '乘積只有 64 位元，週期數和 mult 要分著用',
  alt: '600 秒的週期數要 36 位元，mult 只剩 28 位元可用。shift 是 24 時 mult 要 29 位元，放不下；shift 是 23 時剛好 28 位元，採用',
  width: 390, height: 222, legend: '長度按位元數。kernel 只用位元數相加來估，比真正相乘保守。這台機器一格剛好 16 ns，shift 小也不會有誤差；頻率除不盡時，shift 越大誤差越小。',
  items: { h1: L(12, 18, '週期數（撐 600 秒）', { size: 13 }), h2: L(222, 18, 'mult', { size: 13 }), lim: V(370.4, 111, 162), hl: T(352, 18, '64 位元', { size: 13 }),
    t1: L(12, 48, 'shift = 24'), a1: bar(12, 213.6, 78, '36 位元'), a2: bar(213.6, 376, 78, '29 位元', 'red'), r1: L(12, 106, '合計 65，可能溢位，換小一點的 shift', { tone: 'red' }),
    t2: L(12, 144, 'shift = 23'), b1: bar(12, 213.6, 174, '36 位元'), b2: bar(213.6, 370.4, 174, '28 位元', 'ok'), r2: L(12, 204, '合計 64，放得下，採用', { tone: 'ok' }) },
  edges: {}, hot: ['a2', 'b2'] };

const clamp = { type: 'timeline', id: 'clamp', title: '太近就排最短的，太遠就先排最長的',
  alt: '要求的時間已經過了就不排；太近時硬體排最短時間；範圍內照排；太遠時先排在最長時間，醒來再排一次',
  width: 390, height: 256, legend: '不按比例；圓點是要求的時間，方塊是硬體實際排的時間。「不排」是上層沒有要求 force 的情形。圖把判斷「太近」的門檻畫成和最短時間一樣。',
  items: { x0: T(120, 18, '現在', { size: 13 }), x1: T(180, 18, '最短', { size: 13 }), x2: T(330, 18, '最長', { size: 13 }), v0: V(120, 138, 212), v1: V(180, 138, 212), v2: V(330, 138, 212),
    n1: L(6, 54, '已經過了'), d1: C(100, 54, 'red'), m1: L(190, 54, '不排，回 -ETIME', { tone: 'red' }),
    n2: L(6, 108, '太近'), d2: C(140, 108, 'warn'), p2: B(180, 108, 20, 24, '', { tone: 'ok' }), m2: L(200, 108, '排最短的'),
    n3: L(6, 162, '範圍內'), d3: C(270, 146, 'warn'), p3: B(270, 176, 20, 20, '', { tone: 'ok' }), m3: L(200, 162, '照排'),
    n4: L(6, 222, '太遠'), d4: C(374, 222, 'warn'), p4: B(330, 222, 20, 24, '', { tone: 'ok' }), m4: L(190, 222, '先醒來，再排一次') },
  edges: { e2: { from: 'd2', to: 'p2' }, e3: { from: 'd3', to: 'p3' }, e4: { from: 'd4', to: 'p4' } }, hot: ['p2', 'p4'] };

const lvl = { type: 'anim', id: 'lvl', title: '先遮住，寫好下一個比較值，再解除遮罩',
  alt: '計數到達比較值後條件一直成立，中斷訊號一直拉著。驅動先遮住，呼叫 handler，寫入新的比較值讓條件不成立，最後解除遮罩',
  width: 390, height: 230, legend: '數字是舉例。程式碼節錄自 2 個函式，名稱縮短過；後三行是在 event_handler 裡面執行的。後三行的 evt 是週期數，不是上面的裝置。',
  code: { cite: 'drivers/clocksource/arm_arch_timer.c',
    lines: ['if (ctrl & IT_STAT) { // 中斷進來', '    ctrl |= IT_MASK;', '    write(CTRL, ctrl);', '    evt->event_handler(evt);', '    return IRQ_HANDLED;', '}', 'ctrl &= ~IT_MASK; // handler 裡排下次', 'write(CVAL, evt + cnt);', 'write(CTRL, ctrl);'],
    src: ['if (ctrl & ARCH_TIMER_CTRL_IT_STAT) {', 'ctrl |= ARCH_TIMER_CTRL_IT_MASK;', 'arch_timer_reg_write_cp15(access, ARCH_TIMER_REG_CTRL, ctrl);', null, null, null, 'ctrl &= ~ARCH_TIMER_CTRL_IT_MASK;', 'arch_timer_reg_write_cp15(access, ARCH_TIMER_REG_CVAL, evt + cnt);', 'arch_timer_reg_write_cp15(access, ARCH_TIMER_REG_CTRL, ctrl);'] },
  items: { cnt: B(76, 40, 132, 48, '計數 100'), cval: B(76, 116, 132, 48, '比較值 130'), cond: B(240, 78, 130, 56, '到了嗎？', { sub: '還沒' }),
    gate: B(240, 190, 130, 52, '遮罩', { sub: '沒遮，會放行', tone: 'ok' }), cpu: B(76, 190, 132, 52, 'CPU', { sub: '做別的事' }) },
  edges: { a: { from: 'cnt', to: 'cond' }, b: { from: 'cval', to: 'cond' }, s: { from: 'cond', to: 'gate' }, i: { from: 'gate', to: 'cpu' } }, hidden: ['s', 'i'],
  steps: [
    { say: '計數還沒到比較值。條件不成立，沒有中斷。', hot: ['cond'] },
    { say: '計數到了 130，條件成立，中斷訊號送到 CPU。', set: { cnt: { label: '計數 130' }, cond: { sub: '到了', tone: 'warn' }, cpu: { sub: '進中斷', tone: 'accent' } }, show: ['s', 'i'], hot: ['cond', 's', 'i'] },
    { say: '計數繼續走，條件還是成立，訊號一直拉著。如果就這樣返回，中斷馬上又會進來。', set: { cnt: { label: '計數 131' } }, hot: ['cnt', 's', 'i'] },
    { say: '所以驅動先遮住。條件還成立，但訊號到不了 CPU。', line: 2, set: { gate: { sub: '遮住，擋下', tone: 'mute' } }, hide: ['i'], hot: ['gate'] },
    { say: '呼叫上層的 handler。它做完到期的工作時，計數走到 140。它決定 60 個週期後再來。', line: 3, set: { cnt: { label: '計數 140' }, cpu: { sub: '跑 handler' } }, hot: ['cpu'] },
    { say: '先寫新的比較值：140 加 60。條件變回不成立，訊號放下。', line: 7, set: { cval: { label: '比較值 200' }, cond: { sub: '還沒', tone: 'plain' } }, hide: ['s'], hot: ['cval', 'cond'] },
    { say: '最後才解除遮罩。這時沒有訊號拉著，要等計數到 200 才會再有中斷。', line: 8, set: { gate: { sub: '沒遮，會放行', tone: 'ok' } }, hot: ['gate'] } ] };

P.chapter({ series, n: 1 })

.section('把「現在幾點」和「到時叫我」分開', {
  goal: 'kernel 裡有兩個獨立的抽象：一個只負責讀時間，一個只負責排中斷。',
  problem: '課本只有一個「timer」：它週期性中斷，kernel 在中斷裡把時間加一。這樣時間的解析度等於中斷週期。想要奈秒級時間，又想讓 CPU 睡著時不被中斷，兩件事就得拆開。' })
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
.p('迴圈從 <code>shift</code> 32 往下試，第一個放得下的就用。看最後兩次嘗試：')
.fig(bits)
.p('圖上的 600 秒是 kernel 定的上限：一次換算最多要撐這麼久。所以這台機器的換算是 × 134217728 &gt;&gt; 23，也就是 ×16。clockevent 走反方向，奈秒 × 8388608 &gt;&gt; 27，也就是 ×0.0625。')
.aside('<p>換算常數之後還會被 NTP 微調。timekeeping 自己存一份 <code>mult</code>（<code>tk-&gt;tkr_mono.mult</code>），原始碼註解寫明這是為了配合 NTP 抵銷時鐘漂移而調整。clocksource 結構裡的那份不動。</p>', { kind: 'deep' })
.conclude('除法只在註冊時做一次，之後每次換算是一次乘法加一次位移。',
  { proof: 'GDB：clocksource <code>mult=134217728 shift=23</code>（16 ns／週期）；clockevent <code>mult=8388608 shift=27</code>（0.0625 週期／ns）。', cite: ['kernel/time/clocksource.c', 'The @maxsec conversion range argument controls the time frame in'] })

.section('讓硬體在指定時刻打一次中斷', {
  goal: '給一個「再過多少週期」，硬體到時發一次中斷，之後安靜。',
  problem: '上層說的是絕對時間（奈秒）。硬體要的是「比較器裡放哪個值」。中間要換算，還要處理「時間太近硬體排不出來」和「太遠超出暫存器」。' })
.p('共通層 <code>clockevents_program_event()</code> 把絕對時間變成週期數：')
.code({ file: 'kernel/time/clockevents.c', fn: 'int clockevents_program_event(struct clock_event_device *dev, ktime_t expires, bool force)', from: 'delta = ktime_to_ns(ktime_sub(expires, ktime_get()));', to: 'dev->next_event_forced = 1;',
  focus: { delta: 'delta = ktime_to_ns(ktime_sub(expires, ktime_get()));', past: 'if (delta <= 0 && !force)', clamp: 'delta = min(delta, (int64_t) dev->max_delta_ns);', conv: 'cycles = ((u64)delta * dev->mult) >> dev->shift;', minimum: 'if (dev->set_next_event(dev->min_delta_ticks, dev)) {' } })
.p('時間已經過了又沒要求 <code>force</code>，就回 <code>-ETIME</code>。太遠就夾到 <code>max_delta_ns</code>：中斷會提早來，上層發現還沒到期，再排一次。太近（不到 <code>min_delta_ns</code>）就改排硬體最小值。hrtimer 會要求 <code>force</code>，過期時也改排最短時間，不會收到 <code>-ETIME</code>。')
.p('把四種情形放在同一條時間軸上，看硬體實際排在哪裡：')
.fig(clamp)
.p('不管太近或太遠，硬體都會排到一次中斷；來得太早，上層就再排一次。這台機器的門檻是 1000 ns，最短是 15 個週期（240 ns），所以要求落在兩者之間時也會早到。')
.p('驅動層只做一件事：讀現在的計數，加上週期數，寫進比較暫存器 <code>CVAL</code>。')
.code({ file: ARCH, fn: 'static __always_inline void set_next_event(const int access, unsigned long evt,', focus: {
  en: 'ctrl |= ARCH_TIMER_CTRL_ENABLE;', cnt: 'cnt = __arch_counter_get_cntvct();', cval: 'arch_timer_reg_write_cp15(access, ARCH_TIMER_REG_CVAL, evt + cnt);' } })
.p('計數到達 <code>CVAL</code> 後，<code>CTRL</code> 的 ISTATUS 位元成立，中斷訊號送到 GIC。')
.conclude('排中斷就是寫一個<b>絕對的</b>比較值；上層只需要給「多久以後」。',
  { proof: 'CPU 0 的 <code>set_next_event</code> 指向 <code>arch_timer_set_next_event_virt</code>；<code>min_delta_ns=1000</code>、<code>max_delta_ns=2199023255551</code>（約 36 分鐘）。' })

.section('中斷來了交給可以換掉的 handler', {
  goal: '驅動不知道上層是誰，只呼叫一個函式指標。',
  problem: '開機初期只有週期性 tick。等 clocksource 就緒，中斷要改交給高精度 timer。驅動不應該跟著改。' })
.code({ file: ARCH, fn: 'static __always_inline irqreturn_t timer_handler(const int access,', focus: {
  st: 'if (ctrl & ARCH_TIMER_CTRL_IT_STAT) {', mask: 'ctrl |= ARCH_TIMER_CTRL_IT_MASK;', call: 'evt->event_handler(evt);' } })
.p('先遮住中斷，再呼叫 handler。這個 timer 是 level 型訊號：條件成立期間一直拉著，不遮住就會立刻再進來。下一次 <code>set_next_event()</code> 寫新的 <code>CVAL</code> 並解除遮罩。')
.p('一步一步看訊號什麼時候拉著、什麼時候被擋住：')
.fig(lvl)
.p('順序是先遮住、再換比較值、最後解除，所以同一次到期只進來一次中斷。圖中的「遮罩」是 <code>CTRL</code> 的 IMASK 位元（程式碼的 <code>IT_MASK</code>），「到了嗎？」是 ISTATUS 位元（<code>IT_STAT</code>）。')
.p('切換發生在 CPU 第一次發現可以用高精度模式時：')
.code({ file: 'kernel/time/hrtimer.c', fn: 'static void hrtimer_switch_to_hres(void)', focus: {
  init: 'if (tick_init_highres()) {', on: 'base->hres_active = true;', tick: 'tick_setup_sched_timer(true);', go: 'retrigger_next_event(NULL);' } })
.p('<code>tick_init_highres()</code> 把 <code>event_handler</code> 換成 <code>hrtimer_interrupt</code>。arch timer 前後都是單次模式，換的只有 handler。換之前，<code>tick_handle_periodic()</code> 每次收到中斷都固定排下一個 tick，做出週期的樣子。換之後，下一次中斷由最早到期的 hrtimer 決定。週期性的 tick 也變成其中一支 hrtimer（<code>tick_setup_sched_timer()</code>），第 5 回細看。', { cite: ['kernel/time/tick-common.c', 'Setup the next period for devices, which do not have'] })
.fig({ type: 'chain', id: 'irq', items: [
  { id: 'i1', fn: 'arch_timer_handler_virt()', depth: 0 }, { id: 'i2', fn: 'timer_handler()', depth: 1, note: '遮住中斷' },
  { id: 'i3', fn: 'evt->event_handler', depth: 2, note: '函式指標', cls: 'hot' }, { id: 'i4', fn: 'hrtimer_interrupt()', depth: 3, note: '高精度模式下' } ] })
.aside('<p>有些 SoC 的 CPU 進入深度睡眠時，本地 timer 也跟著停。這種裝置會帶 <code>CLOCK_EVT_FEAT_C3STOP</code>，kernel 要另外找一個不會停的裝置代發中斷（tick broadcast，<code>kernel/time/tick-broadcast.c</code>）。寫 cpuidle 或 timer 驅動時要注意這個旗標。</p>', { kind: 'deep' })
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
  goal: '多個時間硬體同時存在時，kernel 自動選一個，使用者也能改。',
  problem: 'x86 上同時有 TSC、HPET、ACPI PM timer，品質差很多。arm SoC 上也可能有不只一個。kernel 不能寫死。' })
.p('每個 clocksource 帶一個 <code>rating</code>。清單依 rating 由高到低排，選第一個合格的：')
.code({ file: 'kernel/time/clocksource.c', fn: 'static struct clocksource *clocksource_find_best(bool oneshot, bool skipcur)', focus: {
  loop: 'list_for_each_entry(cs, &clocksource_list, list) {', hres: 'if (oneshot && !(cs->flags & CLOCK_SOURCE_VALID_FOR_HRES))', win: 'return cs;' } })
.p('kernel 已經切到高精度或 tickless 模式時（程式裡的 <code>oneshot</code>），沒有 <code>VALID_FOR_HRES</code> 的裝置會被跳過：它不夠準，不能拿來排高精度事件。使用者可以寫 <code>current_clocksource</code> 覆蓋選擇，但同一條規則仍然擋著。')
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
