'use strict';
const C = require('./common.js');
const P = C.b1(); const r = C.r;
const MT = 'include/linux/mutex_types.h';
const M = 'kernel/locking/mutex.c';
const MH = 'kernel/locking/mutex.h';
const OSQ = 'kernel/locking/osq_lock.c';
const DOC = 'Documentation/locking/mutex-design.rst';

P.chapter({ series: C.series, n: 4 })
.recall('上回說到，spinlock 的等待者排隊忙等，每人盯自己的節點。臨界區一長，忙等就是純浪費。')

.section('用一個字記住持有者和交接狀態', {
  goal: '一次原子操作就能知道「誰持有」和「解鎖時要不要多做事」。',
  problem: '課本的 mutex 或 semaphore 是一個計數器加一條等待佇列。它不知道誰持有，所以沒辦法判斷持有者在不在跑，也抓不到「別人幫你解鎖」。' })
.code({ file: MT, fn: 'context_lock_struct(mutex) {', near: 41, title: 'struct mutex（非 PREEMPT_RT）', focus: {
    o: { has: 'atomic_long_t		owner;', refs: ['m-owner'] }, wl: { has: 'raw_spinlock_t		wait_lock;', refs: ['m-wl'] }, osq: { has: 'struct optimistic_spin_queue osq;', refs: ['m-osq'] }, fw: { has: 'struct mutex_waiter	*first_waiter', refs: ['m-fw'] } } })
.p(`${r('m-owner', '<code>owner</code>')} 放持有者的 <code>task_struct</code> 指標，0 代表沒人持有。指標是對齊的，最低 3 bit 空著，kernel 拿來放旗標：`)
.code({ file: MH, fn: '#define MUTEX_FLAG_WAITERS	0x01', end: '#define MUTEX_FLAGS		0x07', title: 'owner 的旗標', focus: { w: '#define MUTEX_FLAG_WAITERS	0x01', h: '#define MUTEX_FLAG_HANDOFF	0x02', p: '#define MUTEX_FLAG_PICKUP	0x04' } })
.fig({ type: 'struct', id: 'ms', name: 'struct mutex（B1：24 位元組）', fields: [
    { id: 'm-owner', name: 'owner', type: 'atomic_long_t', note: 'task 指標 | WAITERS | HANDOFF | PICKUP', cls: 'hot' },
    { id: 'm-wl', name: 'wait_lock', type: 'raw_spinlock_t', note: '保護等待佇列', cls: 'meta' },
    { id: 'm-osq', name: 'osq', type: 'optimistic_spin_queue', note: '忙等者的排隊鎖', cls: 'info' },
    { id: 'm-fw', name: 'first_waiter', type: 'struct mutex_waiter *', note: '睡眠佇列的第一個；NULL 代表沒人睡', cls: 'data' } ] })
.p('沒競爭時只做一件事：把 <code>owner</code> 從 0 換成自己（acquire）。解鎖反過來（release）。任何旗標非 0，<code>cmpxchg</code> 就不會成功，自然掉進慢路徑。')
.code({ file: M, fn: 'static __always_inline bool __mutex_unlock_fast(struct mutex *lock)', focus: { c: { has: 'return atomic_long_try_cmpxchg_release(&lock->owner, &curr, 0UL);', refs: ['m-owner'] } } })
.p('解鎖的快路徑比對「整個字等於 current」。所以只要有人掛了旗標，持有者解鎖時就一定會走慢路徑，不會漏掉通知。')
.aside('<p>因為記了持有者，mutex 可以要求：只有持有者能解鎖、不能遞迴、不能在中斷裡用。<code>CONFIG_DEBUG_MUTEXES</code> 會逐條檢查。需要「A 拿、B 放」的場合要用 completion 或 semaphore。</p><p>開了 <code>CONFIG_DEBUG_LOCK_ALLOC</code>（B2）時，上面兩個 fast path 整段不編譯，全部走慢路徑，讓 lockdep 看得到每一次。</p>', { kind: 'deep' })
.conclude('<b>手法：把指標和幾個旗標塞進同一個字，</b>一次 <code>cmpxchg</code> 同時確認「沒人持有」和「沒有待辦」。',
  { proof: 'B1 上 <code>sizeof(struct mutex)</code> = 24，<code>owner</code> 在偏移 0（<code>ch09-size-b1</code>）。', cite: [DOC, 'low bits (3) are used to store extra state'] })

.section('持有者還在跑就先原地等', {
  goal: '短臨界區不要付「睡下去再被叫醒」的代價。',
  problem: '課本的 mutex 搶不到就睡。一次睡醒是兩次 context switch。如果持有者正在另一顆 CPU 上、幾百奈秒後就放鎖，睡下去很虧。反過來，持有者如果在睡，原地等就是白燒。' })
.p('判斷依據是持有者「現在是否在某顆 CPU 上」。忙等迴圈長這樣：')
.code({ file: M, fn: 'bool mutex_spin_on_owner(struct mutex *lock, struct task_struct *owner,', skip: C.comments(M, 'bool mutex_spin_on_owner(', 'return ret;', 385), focus: {
    w: { has: 'while (__mutex_owner(lock) == owner) {', refs: ['sp-loop'] }, on: { has: 'if (!owner_on_cpu(owner) || need_resched()) {', refs: ['sp-chk'] }, rel: 'cpu_relax();' } })
.fig({ type: 'flow', id: 'spin', nodes: [
    { id: 'sp-try', label: '試著拿鎖', col: 1, row: 1, kind: 'code' }, { id: 'sp-loop', label: 'owner 還是同一人', col: 1, row: 2, kind: 'note' },
    { id: 'sp-chk', label: '他在 CPU 上？我該讓出嗎？', col: 1, row: 3, kind: 'note' }, { id: 'sp-ok', label: '拿到鎖', col: 2, row: 1, kind: 'ok' }, { id: 'sp-sleep', label: '放棄忙等，去睡', col: 2, row: 3, kind: 'bad' } ],
  edges: [ { from: 'sp-try', to: 'sp-ok', kind: 'pass' }, { from: 'sp-try', to: 'sp-loop', kind: 'pass' }, { from: 'sp-loop', to: 'sp-chk', kind: 'pass' }, { from: 'sp-chk', to: 'sp-sleep', kind: 'drop', label: '否' } ] })
.p('迴圈裡讀別人的 <code>task_struct</code>，那個 task 可能隨時結束。這裡靠「忙等期間關閉搶佔」擋住：它等同一段 RCU 讀端臨界區，結構不會在中途被釋放。')
.p('實測看得出兩種行為。持有者拿著鎖<b>忙等</b>、2 ms 時取樣，等待者在 CPU 上，狀態仍是 running，佇列是空的；持有者改成 <code>msleep</code>，等待者就真的睡了：')
.p('<pre>ch09 mutex A owner running      owner=holder/0 flags=0x0 waiter: on_cpu=1 __state=0x0 queued=0\nch09 mutex B owner sleeping     owner=holder/0 flags=0x1 waiter: on_cpu=0 __state=0x2 queued=1</pre>')
.p('<code>__state=0x2</code> 是 <code>TASK_UNINTERRUPTIBLE</code>。<code>flags=0x1</code> 是 WAITERS。')
.p('A 的取樣時間很重要。改成忙等 100 ms 才取樣時，36 次裡約一半，等待者已經放棄忙等、進佇列睡了。忙等的離開條件有兩個：持有者不在 CPU 上，或自己 <code>need_resched()</code>。這裡持有者一直在跑，推測是後者（未確認：在 <code>mutex_spin_on_owner()</code> 的 <code>break</code> 下斷點）。')
.aside('<p>課本說法「mutex 搶不到就睡」在 Linux 要改成：<b>持有者在 CPU 上時先忙等</b>。<code>CONFIG_MUTEX_SPIN_ON_OWNER</code> 控制這條路徑。實務後果：mutex 的臨界區很短時，效能接近 spinlock；臨界區裡一睡，所有忙等者立刻改去睡。</p>', { kind: 'deep' })
.conclude('<b>手法：用「對方現在的狀態」決定等法</b>，而不是固定忙等幾次。',
  { proof: '同樣是等一把被持有的 mutex：持有者在跑時 <code>on_cpu=1</code>、沒進佇列；持有者睡著時 <code>on_cpu=0</code>、<code>__state=0x2</code>。' })

.section('讓一群忙等者排隊，不要一起搶鎖', {
  goal: '一群忙等者不要同時去搶 <code>owner</code> 那條 cache line。',
  problem: '上一節讓大家忙等，又回到第 3 回的老問題：放鎖瞬間一群 CPU 一起 <code>cmpxchg</code>。而且這裡的等待者跟 spinlock 不同：他們必須能<b>中途退出</b>，因為排程器可能要他讓出 CPU。' })
.p('忙等前先過一道 MCS 鎖，叫 <b>OSQ</b>（optimistic spin queue）。新來的忙等者裡，只有它的隊首能盯 <code>owner</code>。例外是睡醒的第一個等待者：它不拿 OSQ，直接盯。所以同時盯著的最多兩個：')
.code({ file: M, fn: 'mutex_optimistic_spin(struct mutex *lock, struct ww_acquire_ctx *ww_ctx,', near: 474, from: 'if (!mutex_can_spin_on_owner(lock))', to: 'if (!mutex_spin_on_owner(lock, owner, ww_ctx, waiter))',
  skip: C.comments(M, 'if (!mutex_can_spin_on_owner(lock))', 'if (!mutex_spin_on_owner(lock, owner, ww_ctx, waiter))', 490), title: 'mutex_optimistic_spin()（節錄）', focus: { osq: { has: 'if (!osq_lock(&lock->osq))', refs: ['o-q'] }, try: { has: 'owner = __mutex_trylock_or_owner(lock);', refs: ['o-head'] } } })
.code({ file: OSQ, fn: 'bool osq_lock(struct optimistic_spin_queue *lock)', from: 'old = atomic_xchg(&lock->tail, curr);', to: 'return true;', toNear: 178, skip: C.comments(OSQ, 'old = atomic_xchg(&lock->tail, curr);', 'if (smp_cond_load_relaxed(&node->locked', 153), title: 'osq_lock()（節錄：入隊與等待）', focus: {
    x: { has: 'old = atomic_xchg(&lock->tail, curr);', refs: ['o-q'] }, wait: { has: 'if (smp_cond_load_relaxed(&node->locked, VAL || need_resched() ||', refs: ['o-n'] } } })
.p('入隊跟 qspinlock 很像：<code>xchg</code> 換掉隊尾，接到前一位後面，在自己的 <code>node-&gt;locked</code> 上等。差別在等待條件：除了「輪到我」，還有 <code>need_resched()</code>。該讓出 CPU 時，就執行一段「把自己從佇列中間拆掉」的程式。')
.fig({ type: 'flow', id: 'osq', nodes: [
    { id: 'o-head', label: 'OSQ 隊首', sub: '盯 owner', col: 1, row: 1, kind: 'code' }, { id: 'o-n', label: '第二位', sub: '盯自己的 locked', col: 2, row: 1, kind: 'mem' },
    { id: 'o-q', label: 'osq.tail', sub: '存 CPU 編號 + 1', col: 3, row: 1, kind: 'mem' }, { id: 'o-out', label: 'need_resched', sub: '拆掉自己，去睡', col: 2, row: 2, kind: 'bad' } ],
  edges: [ { from: 'o-head', to: 'o-n', kind: 'data' }, { from: 'o-q', to: 'o-n', kind: 'pass' }, { from: 'o-n', to: 'o-out', kind: 'drop' } ] })
.aside('<p>每顆 CPU 只要一個 OSQ 節點：會睡的鎖不能在中斷裡用，而且忙等時搶佔是關的，同一顆 CPU 不會同時排兩次。</p><p>拆自己要分三步（穩住前一位、穩住後一位、接起來），因為前後的人可能同時也在離開。原始碼裡的 Step A/B/C 註解逐步說明。</p>', { kind: 'deep' })
.conclude('<b>手法：忙等者先排一次隊，一起搶鎖的人數被壓到很少；排隊要允許中途退出。</b>',
  { proof: '<code>osq_lock()</code> 的等待條件是 <code>VAL || need_resched() || vcpu_is_preempted(...)</code>，任一成立就離開迴圈。', cite: [OSQ, 'vcpu_is_preempted(node_cpu(node->prev))))'] })

.section('睡下去而不漏掉喚醒', {
  goal: '忙等放棄後排進佇列睡覺，而且不會剛好錯過解鎖。',
  problem: '「檢查鎖還被拿著」和「去睡」之間，持有者可能已經解鎖並叫過人了。那次喚醒就丟了。課本用「檢查和睡眠要原子」帶過。' })
.p('kernel 的固定寫法是：<b>先把自己標成睡眠狀態，再檢查一次條件</b>。')
.code({ file: M, fn: '__mutex_lock_common(struct mutex *lock, unsigned int state, unsigned int subclass,', from: 'raw_spin_lock(&current->blocked_lock);', to: 'schedule_preempt_disabled();', toNear: 726,
  skip: [['if (signal_pending_state(state, current)) {', 'goto err;', 710], ['if (ww_ctx) {', 'goto err;', 715], ...C.comments(M, 'raw_spin_lock(&current->blocked_lock);', 'schedule_preempt_disabled();', 691)], title: '__mutex_lock_common()（節錄：睡眠迴圈）', focus: {
    st: { has: 'set_current_state(state);', refs: ['sl-st'], near: 693 }, tr: { has: 'if (__mutex_trylock(lock))', refs: ['sl-try'], near: 704 }, un: 'raw_spin_unlock_irqrestore_wake(&lock->wait_lock, flags, &wake_q);', sc: { has: 'schedule_preempt_disabled();', refs: ['sl-sch'] } } })
.fig({ type: 'flow', id: 'sleep', title: '為什麼順序不能反', nodes: [
    { id: 'sl-st', label: '等待者：標記睡眠', sub: 'set_current_state', col: 1, row: 1, kind: 'code' }, { id: 'sl-try', label: '等待者：再試一次', col: 1, row: 2, kind: 'code' }, { id: 'sl-sch', label: '等待者：schedule()', col: 1, row: 3, kind: 'code' },
    { id: 'sl-wk', label: '持有者：放鎖後喚醒', sub: '把狀態改回 RUNNING', col: 2, row: 2, kind: 'note' } ],
  edges: [ { from: 'sl-st', to: 'sl-try', kind: 'pass' }, { from: 'sl-try', to: 'sl-sch', kind: 'pass' }, { from: 'sl-wk', to: 'sl-sch', kind: 'data', label: '讓它不會睡死' } ] })
.p('喚醒如果發生在標記之後，它會把狀態改回 running，<code>schedule()</code> 就不會真的把我們移出 runqueue。喚醒如果發生在標記之前，那時鎖已經放掉，「再試一次」就看得到；萬一又被別人搶走，就繼續等下一次喚醒。兩種交錯都不漏。這裡的 <code>set_current_state()</code> 帶 <code>smp_mb()</code>，就是第 2 回 SB 形狀需要的屏障。')
.aside('<p>進迴圈前已經拿了 <code>wait_lock</code>（一把 raw spinlock），並把自己掛進 <code>first_waiter</code> 那條串列。<code>mutex_lock_interruptible()</code> / <code>_killable()</code> 在這裡多檢查訊號。</p>', { kind: 'deep' })
.conclude('<b>手法：先宣告「我要睡了」，再檢查條件，最後才 <code>schedule()</code>。</b>自己寫等待迴圈時用 <code>wait_event()</code>，它把這個順序包好了。',
  { proof: '睡眠中的等待者量到 <code>__state=0x2</code>、<code>queued=1</code>，<code>owner</code> 帶 WAITERS 旗標。', cite: ['include/linux/sched.h', 'smp_store_mb(current->__state, (state_value));'] })

.section('讓排第一的人不會被插隊餓死', {
  goal: '允許插隊換取效能，但保證睡醒的隊首最多輸一次。',
  problem: '持有者放鎖後立刻又來拿，它正在 CPU 上、cache 是熱的，幾乎一定贏過剛被叫醒的人。這樣隊首可以永遠拿不到。完全禁止插隊又會拖慢：鎖要等睡著的人醒來才能用。' })
.p('折衷是<b>handoff</b>。隊首醒來又沒搶到，就在 <code>owner</code> 上掛 <code>HANDOFF</code>：')
.code({ file: M, fn: 'static inline struct task_struct *__mutex_trylock_common(struct mutex *lock, bool handoff)', focus: {
    pk: 'if (flags & MUTEX_FLAG_PICKUP) {', ho: { has: 'flags |= MUTEX_FLAG_HANDOFF;', refs: ['h-c'] }, free: 'task = curr;', cas: 'if (atomic_long_try_cmpxchg_acquire(&lock->owner, &owner, task | flags)) {' } })
.p('持有者解鎖時看到 <code>HANDOFF</code>，就<b>不清成 0</b>，而是把 <code>owner</code> 直接寫成隊首的指標加 <code>PICKUP</code>：')
.code({ file: M, fn: 'static void __mutex_handoff(struct mutex *lock, struct task_struct *task)', focus: {
    keep: 'new = (owner & MUTEX_FLAG_WAITERS);', pick: { has: 'new |= MUTEX_FLAG_PICKUP;', refs: ['h-d'] }, cas: 'if (atomic_long_try_cmpxchg_release(&lock->owner, &owner, new))' } })
.p('鎖始終有主人，插隊者的 <code>trylock</code> 失敗。module 讓持有者「放掉馬上搶回」，逼出這條路：')
.fig({ type: 'table', id: 'ho', cols: ['時刻', 'owner', '旗標', '等待者'], rows: [
    { id: 'h-a', cells: ['B：持有者睡著', 'holder', '0x1（WAITERS）', '睡著'] },
    { id: 'h-c', cells: ['C：放掉又搶回', 'holder', '0x3（+HANDOFF）', '醒過一次，掛了 HANDOFF'], cls: 'hot' },
    { id: 'h-d', cells: ['D：持有者解鎖後', 'waiter', '0x5（+PICKUP）', '指名給它'], cls: 'ok' },
    { id: 'h-e', cells: ['D：持有者立刻 trylock', 'waiter', '', '回傳 0，插不了隊'], cls: 'bad' } ] })
.p('<pre>ch09 mutex C after stealing back    owner=holder/0 flags=0x3 waiter: on_cpu=0 __state=0x2 queued=1\nch09 mutex D right after unlock     owner=waiter/1 flags=0x5 waiter: on_cpu=0 __state=0x200 queued=1\nch09 mutex D trylock right after unlock -> 0</pre>')
.aside('<p>第一個等待者醒來後也可以忙等，而且不用排 OSQ（<code>mutex_optimistic_spin()</code> 的 <code>waiter</code> 參數非 NULL）。忙不下去時它又睡回去，所以 C 那一行的 <code>on_cpu</code> 兩種值都看過。開了 proxy execution（<code>sched_proxy_exec()</code>）時，解鎖端另有一條把鎖交給 donor 的路徑，本章不談。</p>', { kind: 'deep' })
.conclude('<b>手法：平常允許插隊，有人被插過一次就切到點名交接。</b>吞吐和公平各拿一半。',
  { proof: '解鎖後立刻讀到 <code>owner=waiter/1 flags=0x5</code>，原持有者 <code>mutex_trylock()</code> 回傳 0。' })

.verify('<p>跑 <code>apps/ch09-sync</code> 的 <code>test=mutex</code>（B1、<code>-smp 4</code>）：</p><pre>ch09 mutex A owner running          owner=holder/0 flags=0x0 waiter: on_cpu=1 __state=0x0 queued=0\nch09 mutex B owner sleeping         owner=holder/0 flags=0x1 waiter: on_cpu=0 __state=0x2 queued=1\nch09 mutex C after stealing back    owner=holder/0 flags=0x3 waiter: on_cpu=0 __state=0x2 queued=1\nch09 mutex D right after unlock     owner=waiter/1 flags=0x5 waiter: on_cpu=0 __state=0x200 queued=1\nch09 mutex D trylock right after unlock -&gt; 0</pre><p>A 是忙等、B 是睡眠、C 和 D 是防餓死，三條路徑和三個旗標都看到了。<code>owner</code> 和旗標每次相同；C、D 的 <code>on_cpu</code>、<code>__state</code> 每次可能不同。</p>')
.next('鎖做得再好，拿的順序錯了一樣死結。下回看 kernel 怎麼在死結發生之前就抓出順序錯誤。')
.emit();
