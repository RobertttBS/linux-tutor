'use strict';
const { P, r, series } = require('./lib');
const F = 'kernel/time/hrtimer.c';

P.chapter({ series, n: 4 })
.recall('上回的 timer wheel 插入和取消幾乎免費，代價是越遠越不準。這回看另一套：到期時間精確到奈秒。')

.section('用另一套結構服務需要準時的人', {
  goal: '定時以奈秒表示，依到期順序排列。',
  problem: '<code>nanosleep()</code>、POSIX timer、排程器的時間片要的是準時，而且<b>大多會真的到期</b>。wheel 的最小單位是一個 tick（4 ms），不合用。' })
.p('<code>struct hrtimer</code> 同樣嵌在使用者的結構裡。它有<b>兩個</b>到期時間：')
.code({ file: 'include/linux/hrtimer_types.h', fn: 'struct hrtimer {', focus: {
  n: 'struct timerqueue_linked_node	node;', b: 'struct hrtimer_clock_base	*base;', soft: 'ktime_t				_softexpires;', fn: 'enum hrtimer_restart		(*__private function)(struct hrtimer *);' } })
.p('<code>_softexpires</code> 是最早可以執行的時間。<code>node.expires</code> 是最晚期限，等於前者加上 <b>slack</b>。樹依 <code>node.expires</code> 排序。')
.p('每顆 CPU 有 8 個 clock base，各一棵樹。一半在硬中斷執行，一半在 softirq：')
.code({ file: 'include/linux/hrtimer_bases.h', fn: 'enum hrtimer_base_type {', focus: { m: 'HRTIMER_BASE_MONOTONIC,', soft: 'HRTIMER_BASE_MONOTONIC_SOFT,' } })
.fig({ type: 'table', id: 'bases', cols: ['時鐘', '硬中斷', 'softirq', '什麼時候會跳動'], rows: [
  { cells: ['MONOTONIC', '0', '4', '不會'] }, { cells: ['REALTIME', '1', '5', '使用者改時間'] }, { cells: ['BOOTTIME', '2', '6', 'resume 時補上睡眠時間'] }, { cells: ['TAI', '3', '7', '改時間或 TAI 偏移'] } ],
  caption: '每個 base 有 offset，排硬體前換算回 monotonic。' })
.conclude('<b>手法：依「時鐘種類 × 執行脈絡」分成多棵樹</b>，改時間時只需要改一個 base 的偏移。',
  { proof: 'GDB：CPU 0 的 <code>clock_base</code> 有 8 個；<code>sizeof(struct hrtimer)=80</code>。', cite: ['include/linux/hrtimer_bases.h', 'clock_base[HRTIMER_MAX_CLOCK_BASES];'] })

.section('讓「下一個是誰」是一次指標讀取', {
  goal: '找最早的、找下一個、找前一個都不用在樹上走。',
  problem: '紅黑樹找最小值要一路往左走。中斷處理和重新編程硬體不斷在問「現在最早的是誰」。刪掉最早的之後又要找下一個。' })
.p('課本會說「用一棵紅黑樹」。Linux 7.4 用的是<b>帶串列的紅黑樹</b>：每個節點多兩個指標。')
.code({ file: 'include/linux/rbtree_types.h', fn: 'struct rb_node_linked {', focus: { n: 'struct rb_node		node;', p: 'struct rb_node_linked	*prev;', nx: 'struct rb_node_linked	*next;' } })
.p('插入時，新節點一定掛在某個葉子位置。它的前後鄰居可以直接從父節點推出來：掛左邊，父節點就是它的 <code>next</code>。')
.code({ file: 'include/linux/rbtree.h', fn: 'rb_link_linked_node(struct rb_node *node, struct rb_node *parent, struct rb_node **link)', from: 'if (link == &parent->rb_left) {', to: 'nnew->next->prev = nnew;', focus: {
  l: 'if (link == &parent->rb_left) {', a: 'nnew->next = npar;', b: 'nnew->next = npar->next;' }, title: 'rb_link_linked_node()（節錄）' })
.p('下圖把 13 ms 插進去，看上面的樹和下面的串列各做什麼。')
.fig({ type: 'tree', id: 'tq', title: '新節點的前後鄰居，問父節點就知道',
  alt: '樹上 14 是根，12 和 20 是子節點，新的 13 掛在 12 右邊。下面的串列依序是 12、13、14、20',
  width: 390, height: 316, legend: '數字是最晚期限（ms）。串列只畫 next，省略 prev。沒畫樹的重新平衡，旋轉不會改變前後順序。',
  items: {
    l1: { shape: 'text', x: 6, y: 16, label: '樹：決定插在哪裡', size: 14, anchor: 'start' }, r: { shape: 'circle', x: 220, y: 40, r: 22, tone: 'black', label: '14' }, a: { shape: 'circle', x: 120, y: 104, r: 22, tone: 'black', label: '12' },
    b: { shape: 'circle', x: 320, y: 104, r: 22, tone: 'black', label: '20' }, n: { shape: 'circle', x: 170, y: 168, r: 22, tone: 'accent', label: '13' }, l2: { shape: 'text', x: 6, y: 216, label: '串列：回答「下一個是誰」', size: 14, anchor: 'start' },
    s1: { shape: 'box', x: 56, y: 254, w: 56, h: 40, label: '12' }, s2: { shape: 'box', x: 150, y: 254, w: 56, h: 40, label: '13', tone: 'accent' }, s3: { shape: 'box', x: 244, y: 254, w: 56, h: 40, label: '14' },
    s4: { shape: 'box', x: 338, y: 254, w: 56, h: 40, label: '20' }, lm: { shape: 'text', x: 56, y: 292, label: '最早', size: 13 }, nt: { shape: 'text', x: 196, y: 292, label: '接在父節點 12 後面', size: 13, tone: 'accent' } },
  edges: { ra: { from: 'r', to: 'a' }, rb: { from: 'r', to: 'b' }, an: { from: 'a', to: 'n' }, p1: { from: 's1', to: 's2' }, p2: { from: 's2', to: 's3' }, p3: { from: 's3', to: 's4' } }, hot: ['n', 's2', 'p1', 'p2'] })
.p('13 掛在右邊，所以 <code>prev</code> 是父節點 12，<code>next</code> 是 12 原本的 <code>next</code>，也就是 14。<code>rb_leftmost</code> 指向最早的 12。')
.aside('<p>改期時的額外好處：如果新的到期時間仍在前後鄰居之間，<code>hrtimer_can_update_in_place()</code> 只改數值，樹完全不動。</p>', { kind: 'deep' })
.conclude('<b>手法：經常問鄰居的排序結構，多存兩個指標換掉樹上走訪。</b>',
  { proof: '<code>timerqueue_linked_first()</code> 直接回傳 <code>rb_leftmost</code>。', cite: ['include/linux/timerqueue.h', 'return rb_entry_safe(head->rb_root.rb_leftmost, struct timerqueue_linked_node, node);'] })

.section('一次中斷把能跑的都跑掉', {
  goal: '已經為別人醒來時，順便執行「可以早點跑」的 timer。',
  problem: '每支 timer 各打一次中斷很浪費。很多定時晚幾十微秒無所謂。怎麼合併？' })
.p('<code>hrtimer_interrupt()</code> 呼叫 <code>__hrtimer_run_queues()</code>，對每個有東西的 base 從最早的開始看：')
.code({ file: F, fn: 'static void __hrtimer_run_queues(struct hrtimer_cpu_base *cpu_base, ktime_t now,', focus: {
  first: 'while ((timer = clock_base_next_timer(base))) {', chk: 'if (basenow < hrtimer_get_softexpires(timer))', brk: 'break;', run: '__run_hrtimer(cpu_base, base, timer, basenow, flags);' } })
.p('條件比的是 <b>softexpires</b>，樹的順序卻是最晚期限。所以迴圈遇到第一支「還不能跑」的就停，<b>後面就算有可以早點跑的也不管</b>。原始碼註解承認這是取捨：換 priority search tree 能找出全部，這裡選擇簡單的樹。')
.p('下圖的 A 是 [10, 15]，B 是 [12, 12]，中間夾著 14 ms 的 tick。看 A 沒搭上 B 的中斷，後來搭上誰的。')
.fig({ type: 'anim', id: 'ex', title: '沒搭上這班中斷，就搭下一班',
  alt: '12 毫秒的中斷執行 B，下一支是 14 毫秒的 tick，還沒到就停；14 毫秒的中斷執行 tick，tick 排到 18 之後，再順便執行 A',
  width: 390, height: 214, legend: '由上到下是樹的順序，依最晚期限排；只畫一個 base，省略中斷的延遲。灰色是跑完、已經拿掉的。程式碼節錄自 2 個函式，長名稱縮短過；softexpires 是最早可以執行的時間。',
  code: { cite: F, lines: ['while ((timer = 下一支)) { // 中斷迴圈', '    if (basenow < softexpires)', '        break;', '    __run_hrtimer(…);', '}', 'restart = fn(…); // __run_hrtimer 內', 'if (restart == RESTART && !is_queued)', '    enqueue_hrtimer(…);'],
    src: ['while ((timer = clock_base_next_timer(base))) {', 'if (basenow < hrtimer_get_softexpires(timer))', null, '__run_hrtimer(cpu_base, base, timer, basenow, flags);', null, 'restart = fn(timer);', 'if (restart == HRTIMER_RESTART && !timer->is_queued)', 'enqueue_hrtimer(timer, base, HRTIMER_MODE_ABS, false);'] },
  items: {
    x10: { shape: 'text', x: 55, y: 16, label: '10', size: 13 }, x12: { shape: 'text', x: 125, y: 16, label: '12', size: 13 }, x14: { shape: 'text', x: 195, y: 16, label: '14', size: 13 },
    x16: { shape: 'text', x: 265, y: 16, label: '16', size: 13 }, x18: { shape: 'text', x: 335, y: 16, label: '18', size: 13 }, u: { shape: 'text', x: 376, y: 16, label: 'ms', size: 13 },
    now: { shape: 'vline', x: 125, y: 107, h: 158 }, nl: { shape: 'text', x: 125, y: 200, label: '現在 12', size: 14, tone: 'accent' }, A: { shape: 'bar', x: 55, y: 160, w: 175, h: 28, tone: 'warn' },
    Al: { shape: 'text', x: 238, y: 160, label: 'A（10–15 都行）', size: 14, anchor: 'start' }, B: { shape: 'box', x: 125, y: 60, w: 40, h: 32, label: 'B' }, K: { shape: 'box', x: 195, y: 110, w: 50, h: 32, label: 'tick' } },
  edges: {}, hidden: ['now', 'nl'],
  steps: [
    { say: '三支在排隊。B 要在 12，tick 在 14，A 從 10 到 15 都可以。', hot: ['A', 'B', 'K'] },
    { say: '12 ms，為 B 來了中斷。第一支是 B，時間到了，執行。', line: 3, set: { B: { tone: 'ok' } }, show: ['now', 'nl'], hot: ['B', 'now'] },
    { say: '下一支是 tick，14 才能跑，迴圈就停。A 其實可以跑，但排在後面，沒有被看到。', line: 2, set: { B: { tone: 'mute' }, K: { tone: 'warn' } }, hot: ['K'] },
    { say: '14 ms，為 tick 來了中斷。這次 tick 時間到了，執行。', line: 3, set: { now: { x: 195 }, nl: { x: 195, label: '現在 14' }, K: { tone: 'ok' } }, hot: ['K', 'now'] },
    { say: 'tick 要再跑一次，所以重新排進樹裡。新期限是 18，換到 A 後面。', line: 7, set: { K: { x: 335, y: 160, tone: 'plain' }, A: { y: 110 }, Al: { y: 110 } }, hot: ['K'] },
    { say: '回到迴圈，下一支換成 A。它 10 就可以跑，現在 14，一起執行。', line: 3, set: { A: { tone: 'ok' } }, hot: ['A'] },
    { say: '再下一支是 18 的 tick，還沒到，停。總共兩次中斷，沒有為 A 多來一次。', line: 2, set: { A: { tone: 'mute' }, K: { tone: 'warn' } }, hot: ['K'] } ] })
.p('如果中間沒有別人，12 ms 的中斷就會連 A 一起跑。如果 tick 在 12 ms 之後因為 CPU idle 停掉，A 就等到自己的 15 ms。')
.p('<code>apps/ch16-lab test=hr</code> 正是這個實驗。兩種結果都出現過：')
.fig({ type: 'table', id: 'obs', cols: ['情況', 'A 執行', 'B 執行'], rows: [
  { cells: ['A 單獨（tick 剛好在期限前把自己排到後面）', '12281 µs', '—'] }, { cells: ['A 單獨（CPU idle，tick 停了）', '16289 µs', '—'] },
  { cells: ['A 與 B，中間沒有別人', '12067 µs', '12066 µs'], cls: 'ok' }, { cells: ['A 與 B，A 過了 15 ms 才跑（成因未確認）', '15339 µs', '12152 µs'], cls: 'hot' } ],
  caption: '不同次開機的輸出；取決於 4 ms 的 tick 和 timer 啟動點的相對位置。最後一列沒有抓 trace。可能是 tick 停掉後 A 等到自己的期限，也可能是搭上 15 ms 附近的 tick，未確認。16289 和 15339 這兩次的原始輸出沒有存檔。' })
.conclude('<b>slack 是「允許合併」，不是「一定合併」。</b>程式不能假設 timer 會早於最晚期限執行，只能假設不早於 softexpires、通常在期限附近。',
  { proof: 'ftrace（<code>trace.sh</code>）：tick 停掉的那次，A 的 softexpires=1217728848、expires=1222728848，實際 now=1223984288 才執行（這次的原始輸出沒有存檔）。', cite: [F, 'We don\'t add extra wakeups by delaying timers that'] })

.section('只在最早的人換了才動硬體', {
  goal: '大部分的插入和取消完全不碰 timer 暫存器。',
  problem: '寫 clockevent 有成本，虛擬機裡還可能 trap 到 hypervisor。硬體只能排一個時間，每次插入都重排是浪費。' })
.code({ file: F, fn: 'static void hrtimer_reprogram(struct hrtimer *timer, bool reprogram)', from: 'if (base->cpu_base != cpu_base)', to: '__hrtimer_reprogram(cpu_base, expires);', focus: {
  remote: 'if (base->cpu_base != cpu_base)', later: 'if (expires >= cpu_base->expires_next)', prog: '__hrtimer_reprogram(cpu_base, expires);' } })
.p('不早於目前排定的時間就直接返回。別顆 CPU 的硬體本來就碰不到，所以啟動時的挑 CPU 邏輯（<code>switch_hrtimer_base()</code>）會避免「放到遠端卻比它的下一個事件早」。')
.p('在中斷裡還有一個保險：如果跑完 callback 後下一個事件已經過期，重試；三次後認定 hang，強迫硬體隔一段時間再來。')
.code({ file: F, fn: 'void hrtimer_interrupt(struct clock_event_device *dev)', from: 'now = hrtimer_update_base(cpu_base);', fromNear: 2257, to: 'cpu_base->hang_detected = true;', focus: {
  chk: 'if (expires_next < now) {', retry: 'goto retry;', hang: 'cpu_base->hang_detected = true;' }, title: 'hrtimer_interrupt()（節錄：重試與 hang 偵測）' })
.fig({ type: 'flow', id: 'rp', title: '要不要寫硬體', nodes: [
  { id: 'a', label: '啟動 timer', kind: 'code', col: 1, row: 1 }, { id: 'q', label: '比目前排定的早？', kind: 'note', col: 2, row: 1 },
  { id: 'n', label: '只插進樹', kind: 'ok', col: 3, row: 1 }, { id: 'y', label: '寫 CVAL', kind: 'hw', col: 2, row: 2 } ],
  edges: [ { from: 'a', to: 'q', kind: 'call' }, { from: 'q', to: 'n', kind: 'pass', label: '否' }, { from: 'q', to: 'y', kind: 'data', label: '是' } ] })
.conclude('<b>手法：快取「硬體目前排到何時」，只有結果會改變才寫硬體。</b>',
  { proof: '<code>/proc/timer_list</code> 有 <code>nr_events</code>、<code>nr_retries</code>、<code>nr_hangs</code>；開機完成時 CPU 0 的後兩者是 0。', cite: [F, 'routine. We give it 3 attempts to avoid overreacting on some'] })

.section('挑對 callback 的脈絡和重啟方式', {
  goal: '寫週期性定時不漂移，callback 不在不該睡的地方睡。',
  problem: '週期工作如果寫成「執行完再從現在起算 10 ms」，每次的延遲會累積。callback 在硬中斷裡，能做的事很少。' })
.p('callback 回傳 <code>HRTIMER_RESTART</code> 表示要再排一次。到期時間用 <code>hrtimer_forward()</code> 往前推<b>整數個週期</b>，回傳值是跨過了幾個週期：')
.code({ file: F, fn: 'u64 hrtimer_forward(struct hrtimer *timer, ktime_t now, ktime_t interval)', from: 'delta = ktime_sub(now, hrtimer_get_expires(timer));', to: 'hrtimer_add_expires(timer, interval);', focus: {
  d: 'delta = ktime_sub(now, hrtimer_get_expires(timer));', over: 'orun = ktime_divns(delta, incr);', add: 'hrtimer_add_expires(timer, interval);' }, title: 'hrtimer_forward()（節錄）' })
.p('基準是<b>舊的到期時間</b>，不是現在，所以誤差不累積。下圖比較兩種算法的期限。')
.fig({ type: 'timeline', id: 'fwd', title: '從舊期限往後推，晚一次不會越差越多',
  alt: '每次執行都晚 1 毫秒。從現在起算，期限變成 4、9、14；從舊期限起算，期限是 4、8、12',
  width: 390, height: 244, legend: '週期 4 ms，假設每次都晚 1 ms 才執行。圓點是期限，長條是執行。直線是原本的格線。',
  items: {
    v4: { shape: 'vline', x: 136, y: 78, h: 40 }, u4: { shape: 'vline', x: 136, y: 182, h: 40 }, v8: { shape: 'vline', x: 228, y: 78, h: 40 },
    u8: { shape: 'vline', x: 228, y: 182, h: 40 }, v12: { shape: 'vline', x: 320, y: 78, h: 40 }, u12: { shape: 'vline', x: 320, y: 182, h: 40 },
    x0: { shape: 'text', x: 44, y: 16, label: '0', size: 13 }, x4: { shape: 'text', x: 136, y: 16, label: '4', size: 13 }, x8: { shape: 'text', x: 228, y: 16, label: '8', size: 13 },
    x12: { shape: 'text', x: 320, y: 16, label: '12', size: 13 }, t1: { shape: 'text', x: 6, y: 46, label: '假設：從現在起算', size: 14, anchor: 'start' }, p0: { shape: 'circle', x: 136, y: 78, r: 6, tone: 'red' },
    e0: { shape: 'bar', x: 159, y: 78, w: 23, h: 28, tone: 'plain' }, p1: { shape: 'circle', x: 251, y: 78, r: 6, tone: 'red' }, e1: { shape: 'bar', x: 274, y: 78, w: 23, h: 28, tone: 'plain' },
    p2: { shape: 'circle', x: 366, y: 78, r: 6, tone: 'red' }, r1: { shape: 'text', x: 6, y: 110, label: '期限 4、9、14，每次多晚 1', size: 14, anchor: 'start', tone: 'red' }, t2: { shape: 'text', x: 6, y: 150, label: 'hrtimer_forward()：從舊期限起算', size: 14, anchor: 'start' },
    q0: { shape: 'circle', x: 136, y: 182, r: 6, tone: 'ok' }, g0: { shape: 'bar', x: 159, y: 182, w: 23, h: 28, tone: 'plain' }, q1: { shape: 'circle', x: 228, y: 182, r: 6, tone: 'ok' },
    g1: { shape: 'bar', x: 251, y: 182, w: 23, h: 28, tone: 'plain' }, q2: { shape: 'circle', x: 320, y: 182, r: 6, tone: 'ok' }, g2: { shape: 'bar', x: 343, y: 182, w: 23, h: 28, tone: 'plain' },
    r2: { shape: 'text', x: 6, y: 222, label: '期限 4、8、12，一直在格線上', size: 14, anchor: 'start', tone: 'ok' } },
  edges: {}, hot: ['p1', 'p2', 'q1', 'q2'] })
.p('如果晚了超過一個週期，<code>hrtimer_forward()</code> 會跳過整數個週期，期限仍在格線上。第 5 回重開 tick 時也是這樣算。')
.p('<code>__run_hrtimer()</code> 呼叫 callback 前放掉鎖，回來後才依回傳值重新排入。')
.code({ file: F, fn: 'static void __run_hrtimer(struct hrtimer_cpu_base *cpu_base, struct hrtimer_clock_base *base,', from: 'raw_spin_unlock_irqrestore(&cpu_base->lock, flags);', to: 'enqueue_hrtimer(timer, base, HRTIMER_MODE_ABS, false);', focus: {
  un: 'raw_spin_unlock_irqrestore(&cpu_base->lock, flags);', fn: 'restart = fn(timer);', re: 'if (restart == HRTIMER_RESTART && !timer->is_queued)' }, title: '__run_hrtimer()（節錄）' })
.fig({ type: 'table', id: 'mode', cols: ['模式', 'callback 在哪', '能做什麼'], rows: [
  { cells: ['預設（非 RT）', '硬中斷', '短、不能睡、只能拿 irq-safe 的鎖'] }, { cells: ['<code>…_SOFT</code>', 'HRTIMER_SOFTIRQ', '可以較長，仍不能睡'] },
  { cells: ['PREEMPT_RT 上未標 <code>HARD</code>', 'softirq thread', '原始碼自動改成 SOFT'] } ] })
.conclude('<b>手法：週期定時以上一次的期限為基準往後推。</b>需要睡眠的工作交給 kthread 或 workqueue。',
  { proof: '實測 <code>test=hr</code>：一般模式 <code>hardirq=1</code>，<code>REL_PINNED_SOFT</code> 印 <code>softirq=1 hardirq=0</code>。', cite: [F, 'if (IS_ENABLED(CONFIG_PREEMPT_RT) && !(mode & HRTIMER_MODE_HARD))'] })

.section('取消一支正在跑的 timer', {
  goal: '<code>hrtimer_cancel()</code> 回來時，callback 一定沒有在執行。',
  problem: 'callback 執行時鎖是放掉的，timer 已經不在樹上。只看「在不在樹上」會以為它已經停了。' })
.p('<code>base->running</code> 記著正在執行的那一支。取消方看到它就回 <code>-1</code>，外層迴圈等完再試：')
.code({ file: F, fn: 'int hrtimer_try_to_cancel(struct hrtimer *timer)', from: 'if (!hrtimer_active(timer))', to: 'unlock_hrtimer_base(timer, &flags);', focus: {
  act: 'if (!hrtimer_active(timer))', run: 'if (!hrtimer_callback_running(timer)) {', rm: 'ret = remove_hrtimer(timer, base, HRTIMER_STATE_INACTIVE);' }, title: 'hrtimer_try_to_cancel()（節錄）' })
.code({ file: F, fn: 'int hrtimer_cancel(struct hrtimer *timer)', focus: { loop: '} while (ret < 0);', wait: 'hrtimer_cancel_wait_running(timer);' } })
.p('先有一個不拿鎖的 <code>hrtimer_active()</code>。它必須永遠不回假的「沒在跑」，所以用 seqcount 同時看 <code>is_queued</code> 和 <code>running</code>。')
.fig({ type: 'table', id: 'cxl', title: '取消時的三種狀態', cols: ['狀態', 'try_to_cancel 回傳', '要做什麼'], rows: [
  { cells: ['沒排也沒在跑', '0', '沒事'] }, { cells: ['排在樹上', '1', '已拿掉'] }, { cells: ['callback 執行中', '−1', '等它跑完再試'], cls: 'hot' } ] })
.p('開發規則跟 wheel 一樣：呼叫 <code>hrtimer_cancel()</code> 時不能持有 callback 會拿的鎖。從自己的 callback 裡取消自己會永遠等不到，要改用回傳 <code>HRTIMER_NORESTART</code>。「等 callback 跑完才能釋放」的時間軸見第 3 回。')
.conclude('<b>手法：「移出佇列」和「執行結束」是兩件事，要分開記。</b>',
  { proof: '原始碼：<code>hrtimer_cancel()</code> 只在 <code>ret &gt;= 0</code> 時離開迴圈。', cite: [F, 'ret = hrtimer_try_to_cancel(timer);'] })

.section('知道使用者空間的睡眠多了什麼', {
  goal: '解釋為什麼 <code>nanosleep()</code> 常常晚幾十微秒。',
  problem: '使用者空間的睡眠用的就是 hrtimer。即使硬體很準，量起來仍有固定的延遲。' })
.code({ file: F, fn: 'long hrtimer_nanosleep(ktime_t rqtp, const enum hrtimer_mode mode, const clockid_t clockid)', from: 'hrtimer_setup_sleeper_on_stack(&t, clockid, mode);', to: 'ret = do_nanosleep(&t, mode);', focus: {
  s: 'hrtimer_setup_sleeper_on_stack(&t, clockid, mode);', slack: 'hrtimer_set_expires_range_ns(&t.timer, rqtp, current->timer_slack_ns);' }, title: 'hrtimer_nanosleep()（節錄）' })
.p('每個 task 有 <code>timer_slack_ns</code>，初始 50 µs。callback 只做 <code>wake_up_process()</code>，之後還要等排程器讓它上 CPU。RT 和 deadline 排程類的 task，slack 設為 0。')
.fig({ type: 'chain', id: 'ns', items: [ { id: 'n1', fn: 'nanosleep()', depth: 0 }, { id: 'n2', fn: 'hrtimer_nanosleep()', depth: 1, note: '加 slack', cls: 'hot' }, { id: 'n3', fn: 'do_nanosleep()', depth: 2, note: '睡' }, { id: 'n4', fn: 'hrtimer_wakeup()', depth: 1, note: '中斷裡喚醒' } ] })
.aside('<p>driver 裡的 <code>usleep_range(min, max)</code> 走同一套：<code>min</code> 是 softexpires，<code>max − min</code> 是 slack。<code>msleep()</code> 走 timer wheel。</p>', { kind: 'note' })
.p('寫 driver 時先問：<b>這裡能不能睡</b>。持有 spinlock、中斷處理、softirq 都不能。')
.fig({ type: 'table', id: 'dly', title: '等待 API', cols: ['脈絡', '等固定時間', '輪詢到條件成立'], rows: [
  { cells: ['atomic（不能睡）', '<code>udelay()</code>、<code>ndelay()</code>：忙等，只用於很短的時間', '<code>read_poll_timeout_atomic()</code>'], cls: 'hot' },
  { cells: ['可睡眠', '<code>fsleep()</code>、<code>usleep_range()</code>、<code>msleep()</code>', '<code>read_poll_timeout()</code>（<code>sleep_us</code> 不為 0 時會睡）'] } ] })
.p('在可以睡的地方拿不定主意時用 <code>fsleep()</code>。它只能在 non-atomic context 呼叫。', { cite: [['Documentation/timers/delay_sleep_functions.rst', 'A generic advice for non atomic contexts could be:'], ['include/linux/iopoll.h', 'might_sleep_if((__sleep_us) != 0);']] })
.conclude('<b>手法：把「可以晚多久」交給呼叫者的屬性決定</b>，一般 task 換取合併中斷，RT task 不換。',
  { proof: '原始碼：<code>init_task.timer_slack_ns = 50000</code>。', cite: ['init/init_task.c', '.timer_slack_ns = 50000, /* 50 usec default slack */'] })

.verify('<p><code>verify/run.sh ch16-hrtimer-b1</code> 看一支真實的 hrtimer，也就是 tick：</p><pre>ch16 tick sched_timer function: &lt;tick_nohz_handler&gt;\nch16 tick timer base index=0 is_hard=1 is_soft=0\nch16 tick expires - softexpires = 0\nch16 tick expires % 4000000 = 0\nch16 in hrtimer_interrupt, dev=arch_sys_timer</pre><p>（節錄。）tick 掛在 MONOTONIC 硬中斷 base、沒有 slack、對齊 4 ms。上面 slack 和 softirq 的行為用 <code>test=hr</code> 量過。</p>')
.next('tick 只是一支 hrtimer。那麼要停掉它，就是不要再排下一次。下一回看 tickless。')
.emit();
