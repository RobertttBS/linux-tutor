'use strict';
const { P, r, series } = require('./lib');
const F = 'kernel/time/timer.c';
const W = { href: '../../codeviz/16-time-timer/wheel.html', label: '逐步看：幾支 timer 落到哪一格、怎麼到期' };

P.chapter({ series, n: 3 })
.recall('上回看了讀時間：<code>jiffies</code> 是粗時鐘，<code>ktime_get()</code> 用 seqcount。這回看「排事件」中數量最多的一類：逾時。')

.section('認清逾時的使用方式', {
  goal: '先知道要最佳化哪一個操作。',
  problem: '課本用一條排序串列或 heap 放所有 timer，插入是 O(n) 或 O(log n)。網路和磁碟每個請求都掛一個逾時，而且<b>正常情況下回應會先到，逾時被取消</b>。花力氣把它排得精準是浪費。' })
.p('原始碼開頭的註解說得很直接：絕大多數逾時 timer 在到期前就被取消；逾時真的發生，代表事情已經不正常，晚一點也無所謂。')
.p('timer 本身很小。使用者把它嵌在自己的結構裡：')
.code({ file: 'include/linux/timer_types.h', fn: 'struct timer_list {', focus: { e: 'struct hlist_node	entry;', x: 'unsigned long		expires;', f: 'void			(*function)(struct timer_list *);', fl: 'u32			flags;' } })
.p('<code>entry</code> 是 hlist 節點（Ch2），取消就是 O(1) 拿掉。<code>expires</code> 是 jiffies。<code>flags</code> 同時記著所在的 CPU、所在的格子號碼和幾個屬性。callback 只拿到 <code>timer_list</code> 指標，要用 <code>timer_container_of()</code> 走回自己的物件。')
.fig({ type: 'struct', id: 'fl', name: 'timer_list.flags（32 位元）', fields: [
  { id: 'f-cpu', name: 'bit 0–17', note: 'CPU 號碼（TIMER_CPUMASK）' }, { id: 'f-mig', name: 'bit 18', note: 'TIMER_MIGRATING：正在換 base' },
  { id: 'f-attr', name: 'bit 19–21', note: 'DEFERRABLE、PINNED、IRQSAFE' }, { id: 'f-idx', name: 'bit 22–31', note: '在 wheel 的第幾格（0–575）', cls: 'hot' } ] })
.conclude('<b>手法：依實際用法決定最佳化對象</b>。這裡要快的是插入和取消，不是到期的精度。',
  { proof: 'GDB：<code>sizeof(struct timer_list) = 40</code>（B1，沒有開 lockdep）。', cite: [F, 'timeout timers (networking, disk I/O ...) are canceled before expiry.'] })

.section('用距離決定粗細', {
  goal: '插入時只做幾次比較和位移，就知道要放哪一格。',
  problem: '一格對一個 tick 的話，要涵蓋幾天就需要上億格。可是越遠的逾時，晚一點越無所謂。能不能近的分細、遠的分粗？' })
.p('每顆 CPU 的一個 <code>timer_base</code> 有 9 層，每層 64 格，共 576 個串列頭和一張 bitmap：')
.code({ file: F, fn: 'struct timer_base {', from: 'raw_spinlock_t		lock;', to: '} ____cacheline_aligned;', focus: { lock: 'raw_spinlock_t		lock;', run: 'struct timer_list	*running_timer;', clk: 'unsigned long		clk;', map: 'DECLARE_BITMAP(pending_map, WHEEL_SIZE);', vec: 'struct hlist_head	vectors[WHEEL_SIZE];' },
  skip: [['#ifdef CONFIG_PREEMPT_RT', '#endif']], title: 'struct timer_base（節錄）' })
.p('第 n 層的一格代表 <code>8ⁿ</code> 個 jiffies。選層只看「距離現在多遠」：')
.code({ file: F, fn: 'static int calc_wheel_index(unsigned long expires, unsigned long clk,', from: 'unsigned long delta = expires - clk;', to: 'idx = calc_index(expires, 2, bucket_expiry);', focus: {
  d: 'unsigned long delta = expires - clk;', l0: 'if (delta < LVL_START(1)) {', l1: 'idx = calc_index(expires, 1, bucket_expiry);' }, title: 'calc_wheel_index()（前半）', walk: W })
.p('算格號時有一個 <code>+1</code>。它保證 timer <b>永遠不會提早</b>：')
.code({ file: F, fn: 'static inline unsigned calc_index(unsigned long expires, unsigned lvl,', focus: {
  up: 'expires = (expires >> LVL_SHIFT(lvl)) + 1;', be: '*bucket_expiry = expires << LVL_SHIFT(lvl);', idx: 'return LVL_OFFS(lvl) + (expires & LVL_MASK);' } })
.fig({ type: 'table', id: 'lv', title: 'HZ=250 的前五層', cols: ['層', '一格', 'delta 範圍（jiffies）', '時間範圍'], rows: [
  { cells: ['0', '4 ms', '0 – 62', '約 0.25 秒內'] }, { cells: ['1', '32 ms', '63 – 503', '約 2 秒內'] }, { cells: ['2', '256 ms', '504 – 4031', '約 16 秒內'] },
  { cells: ['3', '2 秒', '4032 – 32255', '約 2 分鐘內'] }, { cells: ['4', '16 秒', '32256 – 258047', '約 17 分鐘內'] } ],
  caption: '界線是 63 × 8ⁿ⁻¹。超過最後一層容量的 timer 會被截短到上限。' })
.p('晚多少可以直接算。格的到期點是 <code>((expires &gt;&gt; 3n) + 1) &lt;&lt; 3n</code>，比要求的時間晚 1 到 8ⁿ 個 jiffy。第 0 層固定是 +1。第 1 層以上 delta 至少是 63×8ⁿ⁻¹，所以相對誤差最多 8/63（約 13%）。')
.fig({ type: 'memory', id: 'tl', title: '三個時間點（起點對齊 4096，要求 +4100，第 3 層）', regions: [
  { id: 'w', label: '要求時間 expires', sub: '+4100', w: 3, cls: 'data' }, { id: 'b', label: '格的到期點', sub: '+4608（晚 508 ≤ 512）', w: 3, cls: 'hot' }, { id: 'x', label: '實際執行', sub: '+4609（再晚 1）', w: 2, cls: 'ok' } ],
  caption: '寬度不按比例。前兩者的差由分層決定；後兩者的差是執行延遲。' })
.aside('<p>界線為什麼是 63 而不是 64？<code>LVL_START(n)</code> 定義成 <code>(LVL_SIZE − 1) &lt;&lt; …</code>。因為還要加那個 1，上一層最遠只能用到 63 格，否則會繞回和「現在」撞格。</p>', { kind: 'deep' })
.conclude('<b>手法：用相對距離分層，精度跟著距離變粗</b>。相對誤差因此有上限。',
  { proof: '實測（<code>apps/ch16-lab</code>）：delta 62 在第 0 層、63 在第 1 層、503 在第 1 層、504 在第 2 層、4100 在第 3 層。', cite: [F, '#define LVL_START(n)'] })

.section('放進去之後永遠不再搬', {
  goal: '到期處理只看「這一刻該看的那幾格」，不搬動任何 timer。',
  problem: '傳統的 timer wheel 會在時間走到時，把上層的 timer 重新分配到下層（cascade）。cascade 的那個 tick 可能要搬幾千個，而且搬的多半是馬上就會被取消的。' })
.p('Linux 現在的做法是不 cascade。timer 在哪一層到期，就在那一層直接執行：')
.code({ file: F, fn: 'static int collect_expired_timers(struct timer_base *base,', focus: {
  clk: 'unsigned long clk = base->clk = base->next_expiry;', loop: 'for (i = 0; i < LVL_DEPTH; i++) {', take: 'if (__test_and_clear_bit(idx, base->pending_map)) {', move: 'hlist_move_list(vec, heads++);', brk: 'if (clk & LVL_CLK_MASK)', sh: 'clk >>= LVL_CLK_SHIFT;' }, walk: W })
.p('每個到期時刻，第 0 層一定看一格。只有當 <code>clk</code> 的低 3 bit 是 0（也就是 8 的倍數）時，才往上看第 1 層；再是 64 的倍數才看第 2 層。整格用 <code>hlist_move_list()</code> 一次搬到暫存串列頭，改兩個指標。')
.fig({ type: 'flow', id: 'cl', title: 'clk 決定這次看幾層', nodes: [
  { id: 'a', label: 'clk = 4097', sub: '低 3 bit 非 0', kind: 'mem', col: 1, row: 1 }, { id: 'a0', label: '只看第 0 層', kind: 'ok', col: 2, row: 1 },
  { id: 'b', label: 'clk = 4096', sub: '8、64、512 的倍數', kind: 'mem', col: 1, row: 2 }, { id: 'b0', label: '看第 0–4 層', kind: 'ok', col: 2, row: 2 } ],
  edges: [ { from: 'a', to: 'a0', kind: 'data' }, { from: 'b', to: 'b0', kind: 'data' } ], caption: '4096 = 8⁴，第 4 層看完後低位仍是 0 才會繼續；4096 >> 12 = 1，所以停在第 4 層。' })
.p('代價就是精度。實測把起點對齊到 4096 的倍數，一次排八支：')
.fig({ type: 'table', id: 'me', title: 'apps/ch16-lab test=wheel 的一次輸出', cols: ['要求', '層', '實際', '晚了'], rows: [
  { cells: ['10', '0', '12', '2'] }, { cells: ['63', '1', '64', '1'] }, { cells: ['100', '1', '105', '5'] }, { cells: ['504', '2', '513', '9'] }, { cells: ['1000', '2', '1024', '24'] }, { cells: ['4100', '3', '4609', '509'], cls: 'hot' } ],
  caption: '單位是 jiffies。格子的到期點分別是 11、64、104、512、1024、4608；實際值再多 0–1 個 jiffy，每次跑會不同。' })
.conclude('<b>手法：拿精度換掉搬移成本</b>。timer 不因時間前進而搬動。',
  { proof: '4100 jiffies 的 timer 在第 4609 個 jiffy 執行，晚 509（約 2 秒，12%）。原因是第 3 層一格 512。', cite: [F, 'We don\'t have cascading anymore.'] })

.section('讓改期幾乎免費', {
  goal: '一直往後延的逾時（例如每收到一個封包就延），多數時候不用重排。',
  problem: 'TCP 連線每次有動靜就把逾時往後推。如果每次都拿掉再插入，鎖和 cache line 的成本很高。' })
.code({ file: F, fn: '__mod_timer(struct timer_list *timer, unsigned long expires, unsigned int options)', from: 'if (!(options & MOD_TIMER_NOTPENDING) && timer_pending(timer)) {', to: 'if (idx == timer_get_idx(timer)) {', focus: {
  same: 'if (!diff)', lock: 'base = lock_timer_base(timer, &flags);', calc: 'idx = calc_wheel_index(expires, clk, &bucket_expiry);', idx: 'if (idx == timer_get_idx(timer)) {' }, title: '__mod_timer()（節錄：捷徑部分）' })
.p('兩層捷徑。到期時間完全一樣：不拿鎖直接回傳。算出來落在<b>同一格</b>：只改 <code>expires</code>，串列不動。分層越粗，落在同一格的機會越高。')
.aside('<p>原始碼註解指出這個捷徑的副作用：保留原本的格子，可能比重新插入得到更粗的精度。</p>', { kind: 'deep' })
.p('開發時用到的介面：')
.fig({ type: 'table', id: 'api', cols: ['函式', '已 pending 時', '沒 pending 時'], rows: [
  { cells: ['<code>mod_timer()</code>', '改期', '啟動'] }, { cells: ['<code>add_timer()</code>', '<code>WARN_ON_ONCE</code>，什麼都不做', '啟動'], cls: 'bad' },
  { cells: ['<code>mod_timer_pending()</code>', '改期', '什麼都不做'] }, { cells: ['<code>timer_reduce()</code>', '只在更早時改期', '啟動'] }, { cells: ['<code>timer_delete()</code>', '拿掉', '什麼都不做'] } ] })
.conclude('<b>手法：先檢查「結果會不會不同」，不同才動共享結構。</b>',
  { proof: '原始碼：<code>diff == 0</code> 時在拿鎖前就 <code>return 1</code>。', cite: [F, 'This is a common optimization triggered by the networking code'] })

.section('把到期工作挪出硬中斷', {
  goal: 'tick 中斷裡只做一次比較；callback 在 softirq 執行，執行時不持有 base 的鎖。',
  problem: '一次可能有很多支到期，callback 的長短核心管不了。在硬中斷裡跑會拖住所有中斷。callback 又常常要重新排自己，拿著鎖呼叫就死結。' })
.p('每個 tick，<code>run_local_timers()</code> 只比較 <code>jiffies</code> 和 <code>next_expiry</code>，有到期才舉起 <code>TIMER_SOFTIRQ</code>。實際執行在這裡：')
.code({ file: F, fn: 'static void expire_timers(struct timer_base *base, struct hlist_head *head)', focus: {
  run: 'base->running_timer = timer;', det: 'detach_timer(timer, true);', irqsafe: 'if (timer->flags & TIMER_IRQSAFE) {', un: 'raw_spin_unlock_irq(&base->lock);', call: { has: 'call_timer_fn(timer, fn, baseclk);', near: 1800 }, re: { has: 'raw_spin_lock_irq(&base->lock);', near: 1801 } } })
.p('順序有講究。先設 <code>running_timer</code>，再從串列拿掉，才放鎖呼叫。所以 callback 裡 <code>mod_timer()</code> 自己是合法的：它已經不在串列上。')
.p('一般的 timer callback 在 softirq 脈絡：<b>不能睡眠</b>。要睡就改用 <code>delayed_work</code>（Ch8）。')
.aside('<p><code>__run_timers()</code> 在收集完到期的格子後，先把 <code>base->clk</code> 加一再執行。原始碼註解說這是為了避免 callback 把 timer 又排到目前這個 jiffy 而無限循環。</p>', { kind: 'deep' })
.conclude('<b>手法：鎖只保護資料結構；呼叫別人的程式前先放鎖</b>，用一個欄位記住「正在跑誰」。',
  { proof: '實測八支 callback 全部印出 <code>softirq=1 hardirq=0</code>。' })

.section('安全拆掉一支 timer', {
  goal: '釋放物件之前，保證 callback 沒有在跑，也不會再被排進去。',
  problem: '<code>timer_delete()</code> 只從串列拿掉。callback 可能正在另一顆 CPU 上執行，手上還握著你要釋放的物件。這是驅動卸載時常見的 use-after-free。' })
.code({ file: F, fn: 'static int __try_to_del_timer_sync(struct timer_list *timer, bool shutdown)', focus: {
  lock: 'base = lock_timer_base(timer, &flags);', busy: 'if (base->running_timer != timer) {', sh: 'timer->function = NULL;' } })
.p('<code>timer_delete_sync()</code> 重複呼叫它，直到 <code>running_timer</code> 不是這一支。<code>timer_shutdown_sync()</code> 另外把 <code>function</code> 設成 <code>NULL</code>，之後任何 <code>mod_timer()</code> 都默默失效。')
.fig({ type: 'table', id: 'del', cols: ['函式', '等 callback 跑完', '擋住重新排入'], rows: [
  { cells: ['<code>timer_delete()</code>', '否', '否'] }, { cells: ['<code>timer_delete_sync()</code>', '是', '否'] }, { cells: ['<code>timer_shutdown_sync()</code>', '是', '是'], cls: 'ok' } ] })
.p('使用 <code>_sync</code> 版本有兩條規則。第一，不能持有 callback 也要拿的鎖，否則互等。第二，不能在硬中斷裡呼叫，除非 timer 帶 <code>TIMER_IRQSAFE</code>。開 <code>CONFIG_LOCKDEP</code> 時，核心用一個假的鎖把「持鎖呼叫 sync」和「callback 裡拿那把鎖」連起來，讓 lockdep 能報錯。')
.aside('<p>為什麼連「跟這支 timer 無關」的鎖也可能出事：你持有一把鎖 L 等 callback 結束；callback 那顆 CPU 被中斷打斷，中斷處理要拿 L；中斷不返回，callback 就不會結束。原始碼在 <code>timer_delete_sync()</code> 的註解畫了這張時序。</p>', { kind: 'deep' })
.conclude('<b>手法：拆除分三步想：拿掉、等執行中的、擋住新的。</b>物件要釋放就用 <code>timer_shutdown_sync()</code>。',
  { proof: '<code>apps/ch16-lab</code> 每支 timer 用完都呼叫 <code>timer_shutdown_sync()</code> 再卸載。', cite: [F, 'otherwise this function is meaningless. It must not be called from'] })

.verify('<p>整章目標：固定成本插入、改期、取消。<code>calc_wheel_index()</code> 是一串比較加位移，取消是 <code>__hlist_del()</code> 加清 bit。分層的行為用 <code>apps/ch16-lab</code> 量到了：</p><pre>ch16 wheel delta=  62 level=0 fired_at=+  64 late=  2 softirq=1 hardirq=0\nch16 wheel delta=  63 level=1 fired_at=+  64 late=  1 softirq=1 hardirq=0\nch16 wheel delta= 504 level=2 fired_at=+ 513 late=  9 softirq=1 hardirq=0\nch16 wheel delta=4100 level=3 fired_at=+4609 late=509 softirq=1 hardirq=0</pre><p>（節錄。比格子到期點多出的 0–1 個 jiffy 是什麼造成的，未確認；可用 <code>timer:timer_expire_entry</code> tracepoint 對照 <code>bucket_expiry</code> 查。）</p>')
.next('wheel 用精度換成本。需要精度的定時怎麼辦？下一回看 hrtimer。')
.emit();
