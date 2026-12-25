'use strict';
const { P, r, series } = require('./lib');
const TS = 'kernel/time/tick-sched.c';
const TK = 'kernel/time/timekeeping.c';

P.chapter({ series, n: 2 })
.recall('上回把時間硬體分成兩個介面：clocksource 讀計數，clockevent 排中斷。計數換奈秒是一次乘法加位移。這回看「讀」這一側。')

.section('維持一個便宜到可以到處讀的粗時鐘', {
  goal: '有一個變數，讀它只要一次記憶體載入，解析度是一個 tick。',
  problem: '很多逾時只需要「大約幾毫秒」。每次都讀硬體計數器再換算太貴。可是如果用「中斷一次加一」，tick 停掉時就會少算。' })
.p('這個變數是 <code>jiffies</code>。本 build 的 <code>HZ=250</code>，所以一個 jiffy 是 4 ms。它由 <code>tick_do_update_jiffies64()</code> 推進，重點是它<b>不數中斷，它問現在幾點</b>：')
.code({ file: TS, fn: 'static void tick_do_update_jiffies64(ktime_t now)', from: 'delta = ktime_sub(now, tick_next_period);', to: 'jiffies_64 += ticks;',
  focus: { d: 'delta = ktime_sub(now, tick_next_period);', slow: 'if (unlikely(delta >= TICK_NSEC)) {', div: 'ticks += ktime_divns(delta, incr);', add: 'jiffies_64 += ticks;' } })
.p('超過一個週期時（例如剛從長時間 idle 醒來），直接算出錯過幾個 tick，一次加上去。一般情況只走加一的分支，沒有除法。')
.p('多顆 CPU 同時進來怎麼辦？前面有一個不拿鎖的快速檢查：')
.code({ file: TS, fn: 'static void tick_do_update_jiffies64(ktime_t now)', from: 'if (IS_ENABLED(CONFIG_64BIT)) {', to: 'write_seqcount_begin(&jiffies_seq);',
  focus: { fast: 'if (ktime_before(now, smp_load_acquire(&tick_next_period)))', lock: 'raw_spin_lock(&jiffies_lock);', again: 'if (ktime_before(now, tick_next_period)) {' }, near: 78,
  title: 'tick_do_update_jiffies64()（節錄：64 位元路徑）' })
.fig({ type: 'flow', id: 'upd', title: '三道關卡', nodes: [
  { id: 'q', label: '還沒到下個週期？', sub: 'load-acquire，不拿鎖', kind: 'note', col: 1, row: 1 },
  { id: 'l', label: '拿 jiffies_lock', sub: '重新檢查一次', kind: 'code', col: 1, row: 2 },
  { id: 'w', label: '更新 jiffies_64', sub: 'seqcount 保護', kind: 'mem', col: 1, row: 3 } ],
  edges: [ { from: 'q', to: 'l', kind: 'call', label: '否' }, { from: 'l', to: 'w', kind: 'data' } ] })
.aside('<p>這是 double-checked locking。能正確的關鍵是配對：更新方最後用 <code>smp_store_release(&amp;tick_next_period, …)</code>，快速路徑用 <code>smp_load_acquire()</code> 讀。看到新的週期值，就保證也看得到新的 <code>jiffies_64</code>（Ch9 的 release／acquire）。</p>', { kind: 'deep' })
.conclude('<b>手法：計數從可靠的時鐘推導，不靠事件次數</b>。漏掉事件也不會漂移。',
  { proof: '第 5 回的量測中 idle CPU 5 秒只收到幾十次中斷（應收 1250 次），之後的 timer 仍照 jiffies 到期。', cite: [TS, 'ticks += ktime_divns(delta, incr);'] })

.section('比較兩個 jiffies 值時不被繞回騙到', {
  goal: '計數器繞回 0 之後，「誰比較晚」仍然判斷正確。',
  problem: '<code>jiffies</code> 是 <code>unsigned long</code>。32 位元機器上 HZ=1000 時，49.7 天就繞回。<code>if (jiffies &gt; timeout)</code> 在繞回那一刻會整個反過來。' })
.p('kernel 規定用 <code>time_after()</code> 家族：')
.code({ file: 'include/linux/jiffies.h', fn: '#define time_after(a,b)', from: '#define time_after(a,b)', to: '((long)((b) - (a)) < 0))', focus: { sub: '((long)((b) - (a)) < 0))' } })
.p('先做無號減法，再當成有號數看正負。只要兩個時間相距不到半個值域，結果就對。')
.p('核心還故意讓繞回很早發生，好讓錯誤寫法在開機幾分鐘內就爆掉：')
.code({ file: 'include/linux/jiffies.h', fn: '#define INITIAL_JIFFIES', from: '#define INITIAL_JIFFIES', to: '#define INITIAL_JIFFIES', focus: { i: '#define INITIAL_JIFFIES' }, title: 'INITIAL_JIFFIES', end: '#define INITIAL_JIFFIES' })
.p('<code>-300*HZ</code> 轉成 32 位元無號數：低 32 位元在開機 5 分鐘後繞回。會因此出錯的是 32 位元機器，或在 64 位元上把 jiffies 截成 32 位元的程式。本 build 是 arm64，完整的 <code>jiffies</code> 不會在那時繞回。')
.fig({ type: 'table', id: 'wrap', cols: ['寫法', '繞回前後', '可以嗎'], rows: [
  { cells: ['<code>jiffies &gt; t</code>', 't 在繞回另一邊時結果相反', '不可以'], cls: 'bad' },
  { cells: ['<code>time_after(jiffies, t)</code>', '看差值的正負', '可以'], cls: 'ok' },
  { cells: ['<code>time_is_before_jiffies(t)</code>', '同上，省一個參數', '可以'], cls: 'ok' } ] })
.conclude('<b>手法：讓邊界情況提早且必定發生</b>，錯誤在開發期就現形。',
  { proof: '原始碼 <code>INITIAL_JIFFIES</code> 是 <code>(unsigned long)(unsigned int)(-300*HZ)</code>；HZ=250 時等於 4294892296。', cite: ['include/linux/jiffies.h', '#define INITIAL_JIFFIES'] })

.section('讓讀者不拿鎖就讀到一組一致的值', {
  goal: '<code>ktime_get()</code> 可以被任何多顆 CPU 同時呼叫，彼此不搶鎖。',
  problem: '奈秒時間 = 基準值 + （現在計數 − 上次計數）× mult。基準值、上次計數、mult 是一組，更新時必須一起換。讀的人遠多於寫的人，拿鎖會讓所有 CPU 搶同一條 cache line。' })
.code({ file: TK, fn: 'ktime_t ktime_get(void)', focus: {
  begin: 'seq = read_seqcount_begin(&tk_core.seq);', base: 'base = tk->tkr_mono.base;', ns: 'nsecs = timekeeping_get_ns(&tk->tkr_mono);', retry: '} while (read_seqcount_retry(&tk_core.seq, seq));' } })
.p('這是 seqcount：寫者進出各把序號加一。讀者前後各看一次，序號是奇數或前後不同就重讀。讀者<b>完全不寫共享記憶體</b>。')
.fig({ type: 'struct', id: 'trb', name: 'struct tk_read_base（讀一次時間需要的欄位）', fields: [
  { id: 't-base', name: 'base', note: '上次更新時的 monotonic 時間' }, { id: 't-last', name: 'cycle_last', note: '上次更新時的計數' },
  { id: 't-mult', name: 'mult, shift', note: '換算常數' }, { id: 't-x', name: 'xtime_nsec', note: '還沒進位的小數奈秒' }, { id: 't-clk', name: 'clock', note: '讀哪個 clocksource' } ] })
.p('這些欄位被刻意排在一起。<code>struct timekeeper</code> 的註解把它們標在第 0 條 cache line。')
.aside('<p><code>ktime_get()</code> 是 CLOCK_MONOTONIC。其他時鐘是同一個基準加上偏移：<code>ktime_get_real()</code> 加 <code>offs_real</code>（會被 <code>settimeofday</code> 改），<code>ktime_get_boottime()</code> 加 <code>offs_boot</code>（包含睡眠時間）。量兩個事件的間隔，用 monotonic，不要用 real。</p>', { kind: 'deep' })
.conclude('<b>手法：讀多寫少、資料要成組一致時，用 seqcount</b>，讀者重試代替上鎖。',
  { proof: 'GDB：開機完成時 <code>mult=134217728 shift=23</code>，和 clocksource 的值相同（沒有 NTP 調整）。', cite: [TK, 'seq = read_seqcount_begin(&tk_core.seq);', 1005] })

.section('定期把累積的週期併進基準值', {
  goal: '<code>cycle_last</code> 保持很新，乘法永遠不會太大。',
  problem: '讀時間只看「上次更新之後的差值」。誰來更新？更新時要做 NTP 修正和秒的進位，成本比讀高很多。' })
.p('更新 <code>jiffies</code> 的那顆 CPU 順便呼叫 <code>update_wall_time()</code>。它在一份影子副本上算，算完整份換過去：')
.code({ file: TK, fn: 'static void timekeeping_update_from_shadow(struct tk_data *tkd, unsigned int action)', from: 'write_seqcount_begin(&tkd->seq);', to: 'write_seqcount_end(&tkd->seq);',
  focus: { b: 'write_seqcount_begin(&tkd->seq);', vs: 'update_vsyscall(tk);', fast: 'update_fast_timekeeper(&tk->tkr_mono, &tk_fast_mono);', cp: 'memcpy(&tkd->timekeeper, tk, sizeof(*tk));', e: 'write_seqcount_end(&tkd->seq);' },
  title: 'timekeeping_update_from_shadow()（寫者臨界區）', skip: [['if (action & TK_CLEAR_NTP) {', 'tk->tkr_mono.base_real = tk->tkr_mono.base + tk->offs_real;'], ['if (action & TK_CLOCK_WAS_SET)', 'tk->clock_was_set_seq++;']] })
.p('寫者臨界區不只有複製。裡面還會清 NTP 狀態（需要時）、重算衍生值、更新 vDSO 給使用者空間的資料（Ch5）和下一節的 NMI 版本。原始碼註解說明要先擋住讀者：否則可能在 vDSO 讀到新時間、接著在 kernel 讀到舊的。<b>只有週期累積的運算是在臨界區之前、在影子副本上做完的。</b>讀者在整段臨界區內都要重試。')
.p('tick 停掉後，一次可能要補很多個週期。<code>logarithmic_accumulation()</code> 先併最大的 2 的次方倍，再逐步減半，迴圈次數是對數。')
.fig({ type: 'flow', id: 'shadow', title: '影子副本', nodes: [
  { id: 's', label: 'shadow_timekeeper', sub: '寫者慢慢算', kind: 'mem', col: 1, row: 1 },
  { id: 't', label: 'timekeeper', sub: '讀者看這份', kind: 'mem', col: 3, row: 1 },
  { id: 'v', label: 'vDSO 資料頁', sub: '使用者空間讀', kind: 'mem', col: 3, row: 2 } ],
  edges: [ { from: 's', to: 't', kind: 'data', label: 'memcpy' }, { from: 's', to: 'v', kind: 'data', label: 'update_vsyscall', route: 'vh' } ] })
.conclude('<b>手法：累積運算先在副本上做完，寫者臨界區只留發布需要的步驟。</b>',
  { proof: 'GDB：<code>cycle_interval=250000</code>（62.5 MHz ÷ 250 Hz），正好是一個 tick 的週期數。', cite: [TK, 'memcpy(&tkd->timekeeper, tk, sizeof(*tk));'] })

.section('在 NMI 裡也能讀時間', {
  goal: '打斷了寫者的 NMI，讀時間不會卡死。',
  problem: 'seqcount 讀者看到奇數就重試。如果 NMI 剛好打斷持有寫端的那顆 CPU，寫者要等 NMI 結束才能繼續，NMI 卻在等序號變偶數。兩邊互等，永遠卡住。tracing 和 perf 就需要在這種地方取時間戳。' })
.p('解法是存<b>兩份</b>資料，序號的最低位告訴讀者「現在哪一份是完整的」。寫者一次只改一份：')
.code({ file: TK, fn: 'static void update_fast_timekeeper(const struct tk_read_base *tkr,', focus: {
  b: 'write_seqcount_latch_begin(&tkf->seq);', c0: 'memcpy(base, tkr, sizeof(*base));', m: 'write_seqcount_latch(&tkf->seq);', c1: 'memcpy(base + 1, base, sizeof(*base));', e: 'write_seqcount_latch_end(&tkf->seq);' } })
.fig({ type: 'memory', id: 'latch', title: '兩份輪流改', states: [
  { name: '改第 0 份', note: '序號為奇數：讀者去讀 base[1]（舊值，但完整）', regions: [ { id: 'b0', label: 'base[0]', sub: '正在寫', w: 1, cls: 'bad' }, { id: 'b1', label: 'base[1]', sub: '完整', w: 1, cls: 'ok' } ], ptrs: [ { id: 'rd', label: '讀者', at: 'b1' } ] },
  { name: '改第 1 份', note: '序號為偶數：讀者讀 base[0]（新值）', regions: [ { id: 'b0', label: 'base[0]', sub: '完整', w: 1, cls: 'ok' }, { id: 'b1', label: 'base[1]', sub: '正在寫', w: 1, cls: 'bad' } ], ptrs: [ { id: 'rd', label: '讀者', at: 'b0' } ] } ] })
.p('代價寫在 <code>ktime_get_mono_fast_ns()</code> 的註解裡：跨越一次更新時，時間<b>可能稍微倒退</b>。需要嚴格單調的一般程式用 <code>ktime_get()</code>。')
.conclude('<b>手法：讀者可能打斷寫者時，用兩份副本（latch）</b>，永遠有一份可讀。',
  { proof: '未確認：倒退的幅度沒有實測。確認方法是在 NMI 中連續取值並跟 <code>ktime_get()</code> 比較。', cite: [TK, 'This timestamp is not guaranteed to be monotonic across an update.'] })

.section('替每種需求挑對讀法', {
  goal: '寫 driver 時知道該呼叫哪一個。',
  problem: '讀時間的函式很多。選錯的後果不是編譯錯誤，是偶爾的時間倒退、多餘的硬體讀取，或在 suspend 後算錯。' })
.p('還有一組「coarse」版本：不讀硬體，直接回傳上次更新時的值。')
.code({ file: TK, fn: 'void ktime_get_coarse_real_ts64(struct timespec64 *ts)', focus: { c: '*ts = tk_xtime_coarse(tk);' } })
.fig({ type: 'table', id: 'pick', cols: ['需求', '用什麼', '注意'], rows: [
  { cells: ['量一段經過時間', '<code>ktime_get()</code>', '不含 suspend'] },
  { cells: ['含 suspend 的經過時間', '<code>ktime_get_boottime()</code>', ''] },
  { cells: ['寫進檔案或封包的日曆時間', '<code>ktime_get_real_ts64()</code>', '會被使用者改時間'] },
  { cells: ['只要毫秒級、呼叫很頻繁', '<code>ktime_get_coarse*()</code> 或 <code>jiffies</code>', '最多落後一個 tick 左右'] },
  { cells: ['NMI、tracing', '<code>ktime_get_mono_fast_ns()</code>', '可能小幅倒退'], cls: 'hot' } ] })
.p('開發時常見的兩個錯：拿 <code>ktime_get_real()</code> 算逾時（使用者改時間就錯）；用 <code>jiffies</code> 做微秒級量測（解析度 4 ms）。')
.conclude('先問兩件事再選：<b>需要多準</b>、<b>在什麼脈絡讀</b>。',
  { proof: 'coarse 版只讀記憶體：函式內沒有呼叫 <code>clock-&gt;read</code>。', cite: [TK, 'void ktime_get_coarse_real_ts64(struct timespec64 *ts)'] })

.section('把人的時間單位換成 tick 而不少睡', {
  goal: '寫逾時時用毫秒，換算後不會比要求的短。',
  problem: '一個 tick 是 4 ms，而且 HZ 是編譯選項。寫死「100 個 jiffies」在另一個設定上就是另一段時間。整數除法往下取，1 ms 會變成 0。' })
.p('用 <code>msecs_to_jiffies()</code>。HZ 能整除 1000 時（本 build 是 250），它<b>往上取整</b>：')
.code({ file: 'include/linux/jiffies.h', fn: 'static inline unsigned long _msecs_to_jiffies(const unsigned int m)', near: 493, focus: { up: 'return (m + (MSEC_PER_SEC / HZ) - 1) / (MSEC_PER_SEC / HZ);' } })
.p('逾時寫成「現在加換算值」，再和 <code>jiffies</code> 比。<b>比較方式決定最短等多久</b>。現在通常位於兩個 tick 中間，所以第一格不完整。設換算值是 n：')
.fig({ type: 'table', id: 'ms', title: 'HZ=250，一格 4 ms', cols: ['要求', 'n', 'time_after(jiffies, t) 成立時已過', 'time_after_eq(jiffies, t) 成立時已過'], rows: [
  { cells: ['1 ms', '1', '4–8 ms', '0–4 ms'], cls: 'hot' }, { cells: ['10 ms', '3', '12–16 ms', '8–12 ms'] }, { cells: ['100 ms', '25', '100–104 ms', '96–100 ms'] } ],
  caption: 't = 呼叫時的 jiffies + n。不含排程延遲。用 timer wheel 排 mod_timer(t) 時，第 0 層和 time_after 那一欄相同，再加上執行延遲；更遠的層更晚（第 3 回）。' })
.aside('<p><code>time_after()</code> 要 jiffies <b>超過</b> t，所以一定睡滿要求的時間。<code>time_after_eq()</code> 到 t 就成立，n=1 時可能幾乎沒等到。</p><p>輪詢硬體不要自己數 jiffies，用以 <code>ktime_get()</code> 計時的 <code>read_poll_timeout()</code>。注意它的 <code>sleep_us</code> 不是 0 時<b>會睡</b>；atomic context 要用 <code>read_poll_timeout_atomic()</code>。</p>', { kind: 'warn' })
.conclude('<b>手法：單位換算集中在一個函式，捨入方向固定往安全的一側。</b>',
  { proof: 'HZ=250：<code>msecs_to_jiffies(10)</code> = (10+4−1)/4 = 3。', cite: ['include/linux/jiffies.h', 'return (m + (MSEC_PER_SEC / HZ) - 1) / (MSEC_PER_SEC / HZ);'] })

.verify('<p><code>verify/run.sh ch16-clock-b1</code> 中 timekeeper 那一行：</p><pre>ch16 timekeeper mult=134217728 shift=23 cycle_interval=250000 xtime_interval=33554432000000</pre><p>驗算：<code>250000 × 134217728 = 33554432000000</code>；右移 23 位得 4000000 ns，正是一個 tick。讀法的三個性質（不拿鎖、可重試、NMI 版有兩份）由上面的原始碼確立。</p>')
.next('時間讀得到了。下一回看「排事件」：上萬個逾時，大多數在到期前就被取消，timer wheel 怎麼讓插入和取消幾乎免費。')
.emit();
