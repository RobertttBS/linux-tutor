'use strict';
const C = require('./common.js');
const P = C.b2(); const r = C.r;
const CL = 'include/linux/cleanup.h';
const SL = 'include/linux/spinlock.h';
const ST = 'include/linux/spinlock_types.h';
const RT = 'kernel/locking/spinlock_rt.c';
const LT = 'include/linux/lockdep_types.h';
const LD = 'kernel/locking/lockdep.c';
const DOC = 'Documentation/locking/locktypes.rst';

P.chapter({ series: C.series, n: 6 })
.recall('上回說到，lockdep 以類別記順序和中斷用法，各走一次就能回報。最後來看寫新程式時的選擇。')

.section('讓每條返回路徑都自動解鎖', {
  goal: '函式有幾個 <code>return</code>，都不可能忘記解鎖。',
  problem: 'C 沒有解構子。傳統寫法是 <code>goto out_unlock</code>，加一條錯誤路徑就可能漏一次。漏解鎖在測試時通常看不出來，因為錯誤路徑很少走。' })
.p('kernel 用編譯器的 <code>cleanup</code> 屬性：變數離開作用域時自動呼叫指定函式。<code>include/linux/cleanup.h</code> 把它包成「class」：')
.code({ file: CL, fn: '#define DEFINE_GUARD(_name, _type, _lock, _unlock)', end: 'DEFINE_CLASS_IS_GUARD(_name)', title: 'DEFINE_GUARD', focus: { cls: 'DEFINE_CLASS(_name, _type, _unlock, ({ _lock; _T; }), _type _T);' } })
.code({ file: CL, fn: '#define guard(_name)', end: 'CLASS(_name, __UNIQUE_ID(guard))', title: 'guard()', focus: { g: 'CLASS(_name, __UNIQUE_ID(guard))' } })
.p('<code>guard(x)(arg)</code> 宣告一個匿名變數：建構時加鎖，離開作用域時解鎖。spinlock 的各種版本用帶旗標欄位的變形，例如 irqsave：')
.code({ file: SL, fn: 'DEFINE_LOCK_GUARD_1(spinlock_irqsave, spinlock_t,', end: 'unsigned long flags)', title: 'spinlock_irqsave guard', focus: { l: { has: 'spin_lock_irqsave(_T->lock, _T->flags),', refs: ['gd-l'] }, u: { has: 'spin_unlock_irqrestore(_T->lock, _T->flags),', refs: ['gd-u'] } } })
.p('用起來是這樣，整個函式沒有一個 unlock：')
.code({ file: 'kernel/signal.c', fn: 'void flush_itimer_signals(void)', focus: { g: 'guard(spinlock_irqsave)(&tsk->sighand->siglock);' } })
.p('只想鎖一小段時用 <code>scoped_guard()</code>，鎖的範圍就是那對大括號：')
.code({ file: 'kernel/signal.c', fn: 'scoped_guard(spinlock_irq, &tsk->sighand->siglock) {', from: 'scoped_guard(spinlock_irq, &tsk->sighand->siglock) {', to: 'sigqueue_dequeue_pending(&tsk->pending, &sigq_list);', title: 'do_exit 路徑（節錄：scoped_guard 前半）', focus: { s: 'scoped_guard(spinlock_irq, &tsk->sighand->siglock) {' } })
.fig({ type: 'flow', id: 'gd', nodes: [
    { id: 'gd-l', label: '宣告 guard：加鎖', col: 1, row: 1, kind: 'code' }, { id: 'gd-body', label: '本體：任意 return', col: 1, row: 2, kind: 'note' },
    { id: 'gd-u', label: '離開作用域：解鎖', col: 1, row: 3, kind: 'ok' } ],
  edges: [ { from: 'gd-l', to: 'gd-body', kind: 'pass' }, { from: 'gd-body', to: 'gd-u', kind: 'pass' } ] })
.aside('<p>兩個坑。第一，解鎖順序是宣告的反序；<code>__free()</code> 的指標和 <code>guard()</code> 混用時，宣告順序寫錯會在沒鎖的情況下釋放。<code>cleanup.h</code> 開頭有完整例子。第二，同一個函式不要混用 <code>goto</code> 清理和 cleanup 屬性。</p><p>各子系統口味不同：networking 明確不鼓勵在超過 20 行的函式用 <code>guard()</code>。送 patch 前看該子系統的 <code>maintainer-*.rst</code>。</p>', { kind: 'warn' })
.conclude('新程式優先考慮 <code>guard()</code> / <code>scoped_guard()</code>，但<b>跟著所在檔案和子系統的既有寫法</b>。',
  { proof: '<code>flush_itimer_signals()</code> 只有一行加鎖，沒有任何解鎖呼叫。', cite: ['Documentation/process/maintainer-netdev.rst', 'Use of ``guard()`` is discouraged within any function longer than 20 lines'] })

.section('依執行情境挑鎖', {
  goal: '看到「誰會存取這份資料」就能決定用什麼鎖。',
  problem: '課本只有一種互斥。kernel 有會睡的、忙等的、只關本地 CPU 的，選錯了不是死結就是違規。' })
.fig({ type: 'table', id: 'pick', cols: ['誰會碰這份資料', '用什麼', '理由'], rows: [
    { id: 'pk-m', cells: ['只有 process context，臨界區可能睡（配置記憶體、I/O）', '<code>mutex</code>', '可以睡；有 owner、可忙等'] },
    { id: 'pk-s', cells: ['process context，短、不睡', '<code>spinlock_t</code>', '忙等；持有時不可排程'] },
    { id: 'pk-i', cells: ['中斷 handler 也會碰', '<code>spin_lock_irqsave()</code>', '否則本地中斷打斷持鎖者'] },
    { id: 'pk-b', cells: ['softirq 也會碰', '<code>spin_lock_bh()</code>', '擋 softirq 就夠'] },
    { id: 'pk-r', cells: ['排程器、中斷控制器等不能被搶佔的底層', '<code>raw_spinlock_t</code>', 'RT 上仍然真的忙等'] },
    { id: 'pk-p', cells: ['per-CPU 資料，只防本地重入', '<code>local_lock_t</code>', '有名字、lockdep 看得到'] },
    { id: 'pk-n', cells: ['只改一個整數', '<code>atomic_t</code> / <code>refcount_t</code>', '不需要鎖'] } ],
  caption: '讀多寫少另有 RCU（下一章）。' })
.p('硬規則是巢狀方向：<b>睡眠鎖裡可以拿忙等鎖，反過來不行</b>。持 spinlock 時呼叫可能睡的函式，B2 會立刻抱怨。實驗的 <code>sleep</code> 情境（持 spinlock 拿 mutex）：')
.p('<pre>BUG: sleeping function called from invalid context at kernel/locking/mutex.c:623\nin_atomic(): 1, irqs_disabled(): 0, non_block: 0, pid: 78, name: insmod\npreempt_count: 1, expected: 0\n...\n[ BUG: Invalid wait context ]\ninsmod/78 is trying to lock:\n... (lock_a){....}-{4:4}, at: ld_init+0x11c/0xf68 [ld]\ncontext-{5:5}\n #0: ... (normal){+.+.}-{3:3}, at: ld_init+0x110/0xf68 [ld]</pre>')
.p('這是 <code>CONFIG_DEBUG_ATOMIC_SLEEP</code> 的 <code>might_sleep()</code> 檢查：<code>preempt_count</code> 是 1 而不是 0。這次沒有真的睡（mutex 沒人搶），但只要有競爭就會在 spinlock 裡排程。<code>PROVE_RAW_LOCK_NESTING</code> 也同時回報 <code>Invalid wait context</code>。這一個不是「只有 RT 才壞」，在非 RT 核心上一樣是 bug。')
.aside('<p><code>semaphore</code> 沒有 owner，RT 無法做優先權繼承，一般新程式不需要它。等「某事完成」用 <code>completion</code>。</p>', { kind: 'deep' })
.conclude('先問<b>誰會碰</b>、<b>臨界區會不會睡</b>，再選鎖。',
  { proof: '持 spinlock 拿 mutex 回報 <code>sleeping function called from invalid context</code>，<code>preempt_count: 1</code>。', cite: [DOC, 'Sleeping lock types cannot nest inside CPU local and spinning lock types.'] })

.section('讓同一份原始碼在即時核心上也成立', {
  goal: '知道 <code>spinlock_t</code> 在 <code>PREEMPT_RT</code> 上變成什麼，哪些假設會失效。',
  problem: '即時系統要求高優先權 task 能很快上 CPU。忙等而且關搶佔的臨界區越多，延遲越不可控。但改寫全部驅動不可能。' })
.p('做法是<b>換掉型別的實作，不換原始碼</b>。同一個名字在兩種組態是兩個結構：')
.code({ file: ST, fn: '#ifndef CONFIG_PREEMPT_RT', end: '#endif /* CONFIG_PREEMPT_RT */', from: '#ifndef CONFIG_PREEMPT_RT', to: 'typedef struct spinlock spinlock_t;', toNear: 56, skip: [['#define ___SPIN_LOCK_INITIALIZER(lockname)', '#else /* !CONFIG_PREEMPT_RT */']], title: 'spinlock_t 的兩種定義（節錄）',
  note: '反灰的部分是本 build 沒編譯的 RT 版本。', focus: { nrt: { has: 'struct raw_spinlock rlock;', refs: ['rt-n'] } } })
.p('RT 版的加鎖是一把有優先權繼承的 rt_mutex：')
.code({ file: RT, fn: 'static __always_inline void __rt_spin_lock(spinlock_t *lock)', focus: { l: { has: 'rtlock_lock(&lock->lock);', refs: ['rt-r'] }, rcu: 'rcu_read_lock();', m: { has: 'migrate_disable();', refs: ['rt-r'] } } })
.p('沒有 <code>preempt_disable()</code>。它仍做 <code>migrate_disable()</code>，所以持鎖期間留在同一顆 CPU，per-CPU 指標照樣有效。拿不到鎖時會睡。')
.fig({ type: 'table', id: 'rt', cols: ['<code>spin_lock()</code> 的性質', '非 RT', 'RT'], rows: [
    { id: 'rt-n', cells: ['實作', '<code>raw_spinlock</code>（qspinlock）', '<code>rt_mutex</code>'] },
    { id: 'rt-r', cells: ['持鎖時', '不可搶佔', '可搶佔、不可遷移、可能睡'] },
    { cells: ['<code>_irqsave</code> 後綴', '關本地中斷', '<b>不</b>關中斷'] },
    { cells: ['<code>raw_spinlock_t</code>', '忙等', '一樣忙等'] } ] })
.p('所以課本和常見說法「spinlock 一定忙等、不睡眠」在 RT 上不成立。只有 <code>raw_spinlock_t</code> 保證忙等。')
.aside('<p>RT 上的常見錯法，文件都有例子：<code>local_irq_disable()</code> 之後 <code>spin_lock()</code>（改用 <code>spin_lock_irq()</code>）；持 <code>raw_spinlock_t</code> 時 <code>kmalloc(GFP_ATOMIC)</code>；<code>get_cpu_ptr()</code> 關了搶佔後再拿 <code>spinlock_t</code>。</p><p>本章沒有建 PREEMPT_RT 的核心，RT 上的執行期行為未實測。</p>', { kind: 'deep' })
.conclude('<b>不要依賴「拿了 spinlock 就關了搶佔或中斷」</b>。需要那個性質時，明確說出來或用 <code>raw_spinlock_t</code>。',
  { proof: 'RT 版 <code>__rt_spin_lock()</code> 除了開頭的除錯檢查，依序呼叫 <code>rtlock_lock</code>、<code>rcu_read_lock</code>、<code>migrate_disable</code>。未實機量測 RT 核心。', cite: [DOC, 'On a PREEMPT_RT kernel spinlock_t is mapped to a separate implementation'] })

.section('在一般機器上抓出只有即時核心才會壞的寫法', {
  goal: '不建 RT 核心，也讓違反 RT 規則的巢狀被回報。',
  problem: '大多數開發者的測試核心沒開 RT。違規要等到 RT 使用者那邊才爆。' })
.p('lockdep 給每個鎖類別一個 <b>wait type</b>，代表「在 RT 上它屬於哪一級」：')
.code({ file: LT, fn: 'enum lockdep_wait_type {', focus: { s: { has: 'LD_WAIT_SPIN,', refs: ['wt-2'] }, c: { has: 'LD_WAIT_CONFIG,', refs: ['wt-3'] }, sl: { has: 'LD_WAIT_SLEEP,', refs: ['wt-4'] } } })
.p('拿新鎖時比較兩個數字：新鎖的等級不能高於目前情境允許的最大值。')
.code({ file: LD, fn: 'static int check_wait_context(struct task_struct *curr, struct held_lock *next)', from: 'curr_inner = task_wait_context(curr);', to: 'return print_lock_invalid_wait_context(curr, next);', title: 'check_wait_context()（節錄）', focus: {
    min: 'curr_inner = min(curr_inner, prev_inner);', cmp: 'if (next_outer > curr_inner)' } })
.fig({ type: 'table', id: 'wt', cols: ['等級', '代表', '報告裡的數字'], rows: [
    { id: 'wt-2', cells: ['<code>LD_WAIT_SPIN</code>', '<code>raw_spinlock_t</code>、hard IRQ', '2'] },
    { id: 'wt-3', cells: ['<code>LD_WAIT_CONFIG</code>', '<code>spinlock_t</code>、<code>rwlock_t</code>、<code>local_lock</code>', '3'] },
    { id: 'wt-4', cells: ['<code>LD_WAIT_SLEEP</code>', '<code>mutex</code> 等睡眠鎖', '4'] } ],
  caption: '<code>LD_WAIT_CONFIG</code> 只有開 <code>CONFIG_PROVE_RAW_LOCK_NESTING</code> 時才和 SPIN 分開。' })
.p('實驗的 <code>wait</code> 情境：持 <code>raw_spinlock</code> 拿 <code>spinlock_t</code>。<code>hardirq</code> 情境：在 hard irq_work 裡拿 <code>spinlock_t</code>。這台核心沒開 RT，兩個都不會卡住，但都被回報：')
.p('<pre>[ BUG: Invalid wait context ]\ninsmod/77 is trying to lock:\n... (normal){....}-{3:3}, at: ld_init+0xe0/0xf68 [ld]\ncontext-{5:5}\n #0: ... (raw){+.+.}-{2:2}, at: ld_init+0xd8/0xf68 [ld]\n\n[ BUG: Invalid wait context ]\n... (stat_lock){....}-{3:3}, at: stat_irq+0x20/0x40 [ld]\ncontext-{2:2}</pre>')
.p('<code>{3:3}</code> 是想拿的鎖的等級。第一份裡手上的 <code>{2:2}</code> 把允許值壓到 2；第二份裡 hardirq 情境本身就是 2。3 大於 2，所以回報。')
.aside('<p>第一次寫「hardirq 和 process 都拿同一把 <code>spinlock_t</code>」的實驗時，B2 回報的是這個 wait context 錯誤，不是 inconsistent lock state：hard IRQ 裡本來就不該拿 <code>spinlock_t</code>。非中斷執行緒化的 handler 要用 <code>raw_spinlock_t</code>；一般 driver 的 handler 在 RT 上會被移到執行緒裡跑，所以用 <code>spinlock_t</code> 沒問題。</p>', { kind: 'deep' })
.conclude('<b>看到 <code>Invalid wait context</code> 就代表這個巢狀至少在 RT 上是錯的</b>，即使你的核心沒開 RT。像 <code>sleep</code> 情境那樣拿 <code>mutex</code> 的，非 RT 上也是錯的。',
  { proof: '兩個情境都回報 <code>{3:3}</code> 的鎖不能在 <code>{2:2}</code> 的限制下取得。', cite: [DOC, 'Lockdep will complain if these constraints are violated, both in'] })

.section('把「哪把鎖保護什麼」寫成可以檢查的宣告', {
  goal: '讀程式的人和工具都知道每個欄位由哪把鎖保護。',
  problem: '最常見的同步 bug 不是鎖的實作，是<b>某條路徑忘了拿鎖</b>。傳統上只靠註解說明。lockdep 只看得到「拿鎖的順序」，不知道哪份資料該在哪把鎖下。' })
.p('7.4 有兩層工具。第一層是上一回的 <code>lockdep_assert_held()</code>：執行時檢查。第二層是<b>編譯期</b>的 context analysis：欄位宣告 <code>__guarded_by(&amp;lock)</code>，函式宣告 <code>__must_hold(&amp;lock)</code>，編譯器在每條路徑上檢查。<code>struct mutex</code> 自己就這樣寫：')
.code({ file: 'include/linux/mutex_types.h', fn: 'context_lock_struct(mutex) {', near: 41, title: 'struct mutex', focus: { g: { has: '__guarded_by(&wait_lock);', refs: ['ca-d'] } } })
.p('<code>mutex.c</code> 裡操作等待佇列的函式在簽名上寫 <code>__must_hold(&amp;lock-&gt;wait_lock)</code>：')
.code({ file: 'kernel/locking/mutex.c', fn: '__mutex_remove_waiter(struct mutex *lock, struct mutex_waiter *waiter)', focus: { m: { has: '__must_hold(&lock->wait_lock)', refs: ['ca-f'] } } })
.fig({ type: 'table', id: 'ca', cols: ['你寫的', '誰檢查', '什麼時候'], rows: [
    { id: 'ca-d', cells: ['<code>__guarded_by(&amp;lock)</code> 在欄位', 'Clang（23 以上）', '編譯時，每次讀寫該欄位'] },
    { id: 'ca-f', cells: ['<code>__must_hold(&amp;lock)</code> 在函式', 'Clang（23 以上）', '編譯時，每個呼叫點'] },
    { cells: ['<code>lockdep_assert_held(&amp;lock)</code>', 'lockdep', '執行到那一行時'] } ] })
.p('這個檢查是<b>逐目錄、逐檔案自願開啟</b>：Makefile 寫 <code>CONTEXT_ANALYSIS_foo.o := y</code>，kernel 開 <code>CONFIG_WARN_CONTEXT_ANALYSIS=y</code>。全樹開啟會有大量誤報，文件不建議。')
.aside('<p>本課程的 build 用的工具鏈沒有開這個檢查，編譯器告警長什麼樣子未確認：用 Clang 23 以上，加上述兩個設定編一個故意漏鎖的 module。</p><p>GCC 下這些標註展開成空的，不影響產生的程式。</p>', { kind: 'deep' })
.conclude('<b>手法：把鎖和資料的關係寫在宣告上。</b>新增受鎖保護的欄位時加 <code>__guarded_by</code>，假設呼叫者持鎖的函式加 <code>lockdep_assert_held()</code>。',
  { proof: '<code>struct mutex</code> 的 <code>first_waiter</code> 宣告了 <code>__guarded_by(&amp;wait_lock)</code>。Clang 的告警輸出未實測。', cite: ['Documentation/dev-tools/context-analysis.rst', 'The feature requires Clang 23 or later.'] })

.verify('<p>lab 的 <code>sleep</code>、<code>wait</code>、<code>hardirq</code> 三個情境（B2）各得到預期的報告。開發時的清單：</p><ol><li>測試核心開 <code>PROVE_LOCKING</code>、<code>PROVE_RAW_LOCK_NESTING</code>、<code>DEBUG_ATOMIC_SLEEP</code>。</li><li>跑過改動的每條路徑，包含錯誤路徑。</li><li><code>/proc/lockdep_stats</code> 的 <code>debug_locks</code> 仍是 1。</li><li>無鎖的部分：每個屏障有配對註解，必要時附 litmus test。</li></ol>')
.emit();
