'use strict';
const C = require('./common.js');
const P = C.b1(); const r = C.r;
const t = (x, y, label, o) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = { anchor: 'start' };
const T = 'include/asm-generic/qspinlock_types.h';
const G = 'include/asm-generic/qspinlock.h';
const Q = 'kernel/locking/qspinlock.c';
const QH = 'kernel/locking/qspinlock.h';
const WALK = 'codeviz 的逐步頁面';
P.chapter({ series: C.series, n: 3 })
.recall('上回說到，release 寫入配 acquire 讀取，就能把資料安全地交給另一顆 CPU。現在用它做一把很多 CPU 搶的鎖。')

.section('讓等待者不要一起敲同一條 cache line', {
  goal: '把鎖的狀態壓進 4 個位元組，同時記得下「誰持有」「有沒有人緊接著等」「隊尾是誰」。',
  problem: '課本的 test-and-set 鎖，所有等待者都不停對同一個變數做原子寫入。每次寫入都要把那條 cache line 搶過來，等的人越多，持有者放鎖越慢。而且誰搶到全憑運氣。排隊可以解決，但佇列通常要指標，而 <code>spinlock_t</code> 嵌在無數結構裡，不能變大。' })
.p('kernel 的 spinlock 在 arm64 上是 <b>qspinlock</b>（queued spinlock）。整把鎖是一個 32 位元的值，用 union 切成幾塊：')
.code({ file: T, fn: 'typedef struct qspinlock {', from: 'typedef struct qspinlock {', to: '} arch_spinlock_t;', skip: [['#else', '#endif', 30]], title: 'arch_spinlock_t（節錄：little-endian）', focus: {
    val: { has: 'atomic_t val;', refs: ['enc-tail', 'enc-pend', 'enc-lock'] }, lk: { has: 'u8	locked;', refs: ['enc-lock'] }, pd: { has: 'u8	pending;', refs: ['enc-pend'] }, tl: { has: 'u16	tail;', refs: ['enc-tail'], near: 30 } } })
.p('下圖拿一個實測到的值來拆。看 <code>tail</code> 怎麼變成一個節點的位置：')
.fig({ type: 'tree', id: 'enc', title: '兩個小數字就能找到隊尾', alt: '鎖字 0x0c0101 拆成 tail、pending、locked。tail 再拆成 3 和 0，指出隊尾是 CPU2 的第 0 個節點',
  width: 390, height: 330, legend: '值取自本回實測的「開始排隊」，也就是表裡的 0x0c0101。方塊寬度不按 bit 數。0xc 的二進位是 11 00：前面是 3，最後 2 bit 是 0。',
  items: {
    v: t(195, 18, '整個字 0x000c0101（高位在左）'),
    tail: { shape: 'box', x: 105, y: 62, w: 170, h: 48, label: '0x000c', sub: 'tail', tone: 'accent' },
    pend: { shape: 'box', x: 240, y: 62, w: 100, h: 48, label: '0x01', sub: 'pending' },
    lock: { shape: 'box', x: 340, y: 62, w: 100, h: 48, label: '0x01', sub: 'locked' },
    np: t(240, 104, '有下一位在等', { size: 13 }), nl: t(340, 104, '有人持有', { size: 13 }),
    cpu: { shape: 'box', x: 85, y: 170, w: 130, h: 48, label: '3', sub: 'CPU 編號 + 1' },
    idx: { shape: 'box', x: 235, y: 170, w: 130, h: 48, label: '0', sub: '第幾個節點' },
    node: { shape: 'box', x: 160, y: 284, w: 210, h: 48, label: 'CPU2 的第 0 個節點', sub: '隊尾', tone: 'accent' } },
  edges: { 'tail-cpu': { from: 'tail', to: 'cpu' }, 'tail-idx': { from: 'tail', to: 'idx' },
    'cpu-node': { from: 'cpu', to: 'node', label: '減 1' }, 'idx-node': { from: 'idx', to: 'node' } },
  hot: ['node'] })
.p('節點放在每顆 CPU 固定的位置（第 4 節會看到），所以知道「哪顆 CPU、第幾個」就找得到，不必存指標。鎖字常見的四種值：')
.fig({ type: 'table', id: 'wv', cols: ['狀況', 'tail', 'pending', 'locked', '整個字'], rows: [
    { cells: ['空', '0', '0', '0', '<code>0x000000</code>'] },
    { cells: ['持有', '0', '0', '1', '<code>0x000001</code>'] },
    { cells: ['持有 + 下一位', '0', '1', '1', '<code>0x000101</code>'] },
    { cells: ['開始排隊', 'CPU2', '1', '1', '<code>0x0c0101</code>'] } ] })
.p(`${r('enc-lock', 'locked')} 佔 bit 0–7。${r('enc-pend', 'pending')} 佔 bit 8–15。${r('enc-tail', 'tail')} 佔 bit 16–31：低 2 bit 是「第幾個節點」，其餘 14 bit 是 <b>CPU 編號加 1</b>（0 要留給「沒有佇列」）。這是 <code>CONFIG_NR_CPUS</code> 小於 16K 的版面。`)
.aside('<p>只需要 1 bit 的 pending 給整個位元組，是為了能用普通的 byte 寫入清掉它。<code>CONFIG_NR_CPUS</code> 到 16K 以上時，pending 縮成 1 bit，tail 讓出空間。</p>', { kind: 'deep' })
.conclude('<b>鎖本身不存指標。</b>隊尾用「CPU 編號 + 巢狀層數」編成 16 bit，整把鎖仍是 4 位元組。',
  { proof: '<code>sizeof(raw_spinlock_t)</code> 在 B1 是 4（<code>verify/run.sh ch09-size-b1</code>）；B2 因為多了除錯欄位是 64。' })

.section('讓沒人搶時只花一次原子操作', {
  goal: '無競爭的加鎖和解鎖盡量便宜。',
  problem: '絕大多數時候鎖是空的。排隊機制再好，都不能讓這個情況付出代價。' })
.code({ file: G, fn: 'static __always_inline void queued_spin_lock(struct qspinlock *lock)', focus: {
    cas: { has: 'if (likely(atomic_try_cmpxchg_acquire(&lock->val, &val, _Q_LOCKED_VAL)))', refs: ['p3'] }, slow: 'queued_spin_lock_slowpath(lock, val);' } })
.p('一個 <code>cmpxchg</code>：整個字是 0 就改成 1。帶 <b>acquire</b>，所以臨界區裡的存取不會跑到拿鎖之前。失敗時把讀到的舊值交給 slowpath。')
.code({ file: G, fn: 'static __always_inline void queued_spin_release(struct qspinlock *lock)', focus: { rel: { has: 'smp_store_release(&lock->locked, 0);', refs: ['p2'] } } })
.p('解鎖只寫 <code>locked</code> 那<b>一個位元組</b>，不需要 RMW。<code>pending</code> 和 <code>tail</code> 可能正被別人改，按位元組寫就不會互相覆蓋。帶 release，和下一位的 acquire 配對。')
.fig({ type: 'flow', id: 'pair', title: '鎖就是一對 release / acquire', nodes: [
    { id: 'p1', label: 'CPU0 臨界區', col: 1, row: 1, kind: 'mem' }, { id: 'p2', label: 'release：locked = 0', col: 1, row: 2, kind: 'code' },
    { id: 'p3', label: 'acquire：拿到鎖', col: 2, row: 2, kind: 'code' }, { id: 'p4', label: 'CPU1 臨界區', col: 2, row: 3, kind: 'mem' } ],
  edges: [ { from: 'p1', to: 'p2', kind: 'pass' }, { from: 'p2', to: 'p3', kind: 'data' }, { from: 'p3', to: 'p4', kind: 'pass' } ] })
.aside('<p>常見錯法：以為「unlock 加 lock」等於完整屏障。LKMM 保證前一個臨界區排在後一個之前，寫→寫的順序連沒拿鎖的 CPU 也看得到（同一顆 CPU 上換一把鎖也成立，見 <code>tools/memory-model/litmus-tests/MP+unlocklockonceonce+fencermbonceonce.litmus</code>）。它<b>不保證寫→讀</b>。需要完整屏障時，kernel 有 <code>smp_mb__after_unlock_lock()</code>。</p>', { kind: 'deep' })
.conclude('快路徑是一次 <code>cmpxchg_acquire</code>，解鎖是一次 byte 的 release 寫入。',
  { proof: '量測中只有一個持有者時鎖字是 <code>0x000001</code>，全部放掉後是 <code>0x000000</code>。' })

.section('讓第二位不必進佇列', {
  goal: '只有一個持有者、一個等待者時，不要動用佇列節點。',
  problem: '這是最常見的競爭型態。進佇列要碰另一條 cache line（自己的節點），划不來。第二位只需要在鎖字上留個記號：「下一個是我」。' })
.code({ file: Q, fn: 'void __lockfunc queued_spin_lock_slowpath(struct qspinlock *lock, u32 val)', from: 'if (val & ~_Q_LOCKED_MASK)', to: 'return;', toNear: 228, title: 'slowpath（節錄 1：pending 路徑）',
  skip: [['/*', '*/', 184, 188], ['/*', '*/', 191, 197], ['/*', '*/', 207, 217]],
  focus: { q: 'goto queue;', set: { has: 'val = queued_fetch_set_pending_acquire(lock);', refs: ['k-set'] }, wait: { has: 'smp_cond_load_acquire(&lock->locked, !VAL);', refs: ['k-rel'] }, take: { has: 'clear_pending_set_locked(lock);', refs: ['k-take'] } } })
.p('第一行：已經有 pending 或 tail，代表人多了，直接排隊。否則用 <code>fetch_or</code> 原子地設 pending，同時拿回舊值。舊值若顯示有別人搶先，就改去排隊。只有舊值裡沒有 pending，也就是這個 bit 是自己設的，才先把它清掉。')
.p('接著用上一回的 <code>smp_cond_load_acquire()</code> 等 <code>locked</code> 變 0。最後 <code>clear_pending_set_locked()</code> 用一次 16 位元寫入把 <code>(pending=1, locked=0)</code> 換成 <code>(0, 1)</code>。這時只有自己能做這件事，所以不需要 cmpxchg。')
.code({ file: QH, fn: 'static __always_inline void clear_pending_set_locked(struct qspinlock *lock)', near: 85, focus: { w: 'WRITE_ONCE(lock->locked_pending, _Q_LOCKED_VAL);' } })
.fig({ type: 'table', id: 'pend', cols: ['步驟', '鎖字 (tail, pending, locked)'], rows: [
    { cells: ['CPU0 持有', '(0, 0, 1)'] }, { id: 'k-set', cells: ['CPU1 設 pending，開始等', '(0, 1, 1)'], cls: 'hot' },
    { id: 'k-rel', cells: ['CPU0 放鎖', '(0, 1, 0)'] }, { id: 'k-take', cells: ['CPU1 接手', '(0, 0, 1)'], cls: 'ok' } ] })
.aside('<p>slowpath 開頭還有兩件事：虛擬機的 <code>virt_spin_lock()</code> 特例，以及看到 <code>(0,1,0)</code>（交接進行中）時先有限次數地等一下。後者限次數是為了保證前進。</p>', { kind: 'deep' })
.conclude('第二位只在鎖字上設一個 bit，<b>整段不碰任何佇列節點</b>。',
  { proof: 'CPU1 加入後量到 <code>val=0x000101</code>：<code>pending=1</code>、<code>tail_cpu=-1</code>。' })

.section('讓第三位以後各等各的', {
  goal: '更多等待者排成隊，每顆 CPU 只盯著<b>自己的</b>變數。',
  problem: '第三位如果也盯鎖字，又回到大家敲同一條 cache line。MCS 鎖的想法：每個等待者準備一個節點，前一位交棒時寫你的節點。節點要放哪裡？不能在拿鎖時配置記憶體。' })
.p('答案是每顆 CPU 預先放好 4 個。task、softirq、hardirq、NMI 最多巢狀四層，每層最多同時在等一把 spinlock：')
.code({ file: Q, fn: 'static DEFINE_PER_CPU_ALIGNED(struct qnode, qnodes[_Q_MAX_NODES]);', end: 'qnodes[_Q_MAX_NODES]);', title: 'per-CPU 節點' })
.code({ file: Q, fn: 'void __lockfunc queued_spin_lock_slowpath(struct qspinlock *lock, u32 val)', from: 'node = this_cpu_ptr(&qnodes[0].mcs);', to: 'arch_mcs_spin_lock_contended(&node->locked);',
  skip: [['if (unlikely(idx >= _Q_MAX_NODES)) {', 'lockevent_cond_inc'], ['if (queued_spin_trylock(lock))', 'goto release;', 278], ...C.comments(Q, 'lockevent_cond_inc(lock_use_node2', 'arch_mcs_spin_lock_contended(&node->locked);', 264)], title: 'slowpath（節錄 2：入隊）',
  focus: { idx: 'idx = node->count++;', tail: { has: 'tail = encode_tail(smp_processor_id(), idx);', refs: ['watch-tail'] }, wmb: 'smp_wmb();', x: { has: 'old = xchg_tail(lock, tail);', refs: ['watch-tail'] }, link: { has: 'WRITE_ONCE(prev->next, node);', refs: ['watch-g'] }, spin: { has: 'arch_mcs_spin_lock_contended(&node->locked);', refs: ['watch-n3'] } } })
.p('順序很重要。先把節點初始化（<code>locked=0, next=NULL</code>），下 <code>smp_wmb()</code>，才用 <code>xchg_tail()</code> 把自己公開成新隊尾。別人一看到 tail 就可能寫你的 <code>next</code>，晚初始化會把它蓋掉。')
.p('<code>xchg_tail()</code> 一次完成「我是新隊尾」和「告訴我舊隊尾是誰」。有前一位時，把自己接到他的 <code>next</code>，然後<b>在自己的 <code>node-&gt;locked</code> 上等</b>。')
.p('四顆 CPU 都到齊時，看每一顆的箭頭指向哪裡：')
.fig({ type: 'tree', id: 'watch', title: '四顆 CPU 各在看哪裡', alt: 'CPU0 持有鎖。CPU1 看鎖字的 locked，CPU2 看鎖字的 pending 和 locked，CPU3 只看自己的節點',
  width: 390, height: 354, legend: '箭頭是「正在看」。省略兩個關係：tail 記著 CPU3 節點的編號，CPU2 節點的 next 也指向 CPU3 的節點。拿鎖的順序是 CPU0、CPU1、CPU2、CPU3。',
  items: {
    f: { shape: 'box', x: 195, y: 60, w: 366, h: 84 }, fn: t(20, 34, '鎖字（大家共用）', L),
    tail: { shape: 'box', x: 82, y: 68, w: 110, h: 44, label: 'tail', sub: 'CPU3' },
    pend: { shape: 'box', x: 195, y: 68, w: 104, h: 44, label: 'pending', sub: '1' },
    lock: { shape: 'box', x: 310, y: 68, w: 110, h: 44, label: 'locked', sub: '1' },
    c0: { shape: 'box', x: 332, y: 184, w: 96, h: 44, label: 'CPU0', sub: '持有', tone: 'ok' },
    c1: { shape: 'box', x: 224, y: 184, w: 100, h: 44, label: 'CPU1', sub: '下一位', tone: 'accent' },
    c2: { shape: 'box', x: 90, y: 184, w: 96, h: 44, label: 'CPU2', sub: '佇列隊首', tone: 'accent' },
    c3: { shape: 'box', x: 60, y: 304, w: 92, h: 48, label: 'CPU3', sub: '佇列第二', tone: 'accent' },
    g: { shape: 'box', x: 280, y: 292, w: 190, h: 100 }, gn: t(196, 259, 'CPU3 自己的節點', L),
    n3: { shape: 'box', x: 280, y: 304, w: 150, h: 48, label: 'locked：0', sub: '變 1 就升隊首', tone: 'warn' } },
  edges: { 'c1-lock': { from: 'c1', to: 'lock' }, 'c2-pend': { from: 'c2', to: 'pend' }, 'c2-lock': { from: 'c2', to: 'lock' }, 'c3-n3': { from: 'c3', to: 'n3' } },
  hot: ['c3', 'n3', 'c3-n3'] })
.p('再來 CPU4、CPU5 也一樣，各看各的節點。隊伍再長，一直盯著鎖字的也只有「下一位」和隊首。')
.aside('<p><code>idx</code> 超過 3 時（例如巢狀 NMI），退回直接對鎖字 <code>trylock</code> 迴圈。<code>barrier()</code> 是為了讓 <code>count++</code> 一定先於節點初始化，避免中斷搶到同一個節點。初始化完還會再 <code>trylock</code> 一次：碰了一條可能很冷的 cache line，鎖也許已經空了。</p>', { kind: 'deep' })
.conclude('<b>手法：讓每個等待者在自己的 per-CPU 變數上等。</b>交棒時只打擾下一位的 cache line。',
  { proof: 'CPU2、CPU3 依序加入後量到 <code>0x0c0101</code>（<code>tail_cpu=2</code>）再變 <code>0x100101</code>（<code>tail_cpu=3</code>）。' })

.section('讓隊首接手並叫醒下一位', {
  goal: '隊首拿到鎖，同時讓第二個節點升為隊首。',
  problem: '隊首在等兩件事都結束：持有者和 pending。拿到鎖後要分兩種情況：後面沒人（要清掉 tail），或後面有人（不能清）。' })
.code({ file: Q, fn: 'void __lockfunc queued_spin_lock_slowpath(struct qspinlock *lock, u32 val)', from: 'val = atomic_cond_read_acquire(&lock->val, !(VAL & _Q_LOCKED_PENDING_MASK));', to: 'arch_mcs_spin_unlock_contended(&next->locked);',
  skip: [...C.comments(Q, 'val = atomic_cond_read_acquire(&lock->val,', 'arch_mcs_spin_unlock_contended(&next->locked);', 350)], title: 'slowpath（節錄 3：隊首）', focus: {
    w: { has: 'val = atomic_cond_read_acquire(&lock->val, !(VAL & _Q_LOCKED_PENDING_MASK));', refs: ['n-h'] }, alone: { has: 'if (atomic_try_cmpxchg_relaxed(&lock->val, &val, _Q_LOCKED_VAL))', refs: ['n-only'] }, set: { has: 'set_locked(lock);', refs: ['n-more'], near: 385 }, hand: { has: 'arch_mcs_spin_unlock_contended(&next->locked);', refs: ['n-b2'] } } })
.p('如果 tail 還是自己，代表沒有下一位：一次 <code>cmpxchg</code> 把整個字換成「只有 locked」。否則只寫 <code>locked</code> 位元組，再等 <code>next</code> 指標出現，寫 <code>next-&gt;locked</code> 交棒。')
.fig({ type: 'flow', id: 'hand', nodes: [
    { id: 'n-h', label: '隊首等到了', sub: 'locked、pending 為 0', col: 1, row: 1, kind: 'note' },
    { id: 'n-only', label: 'tail 是我', sub: 'cmpxchg 清 tail', col: 1, row: 2, kind: 'ok' },
    { id: 'n-more', label: '後面有人', sub: 'set_locked', col: 2, row: 2, kind: 'code' },
    { id: 'n-b2', label: '寫 next->locked', sub: '下一位升隊首', col: 2, row: 3, kind: 'code' } ],
  edges: [ { from: 'n-h', to: 'n-only', kind: 'pass' }, { from: 'n-h', to: 'n-more', kind: 'pass', route: 'hv' }, { from: 'n-more', to: 'n-b2', kind: 'pass' } ] })
.p('注意<b>交棒發生在拿到鎖的當下</b>，不是放鎖的時候。所以 <code>unlock</code> 只要寫一個位元組，不需要知道佇列存在；持有者在臨界區裡時，節點已經還回去了。')
.p('把兩次交接放在同一條時間軸上。看 CPU3 什麼時候變成隊首、什麼時候拿到鎖：')
.fig({ type: 'timeline', id: 'relay', title: '隊首先交出去，鎖後來才放', alt: 'CPU2 一拿到鎖，CPU3 就升為隊首並開始看鎖字。CPU2 放鎖後，CPU3 才拿到鎖',
  width: 390, height: 210, legend: '由左到右是時間，不按比例。假設 CPU3 已經接在 CPU2 後面，期間沒有別人設 pending。',
  items: {
    a: { shape: 'vline', x: 170, y: 112, h: 164 }, b: { shape: 'vline', x: 290, y: 112, h: 164 },
    an: t(170, 16, 'CPU2 拿到鎖'), bn: t(290, 16, 'CPU2 放鎖'),
    l2: t(6, 60, 'CPU2', L), ln: t(6, 112, 'CPU2 節點', { ...L, size: 13 }), l3: t(6, 164, 'CPU3', L),
    w2: { shape: 'bar', x: 78, y: 60, w: 92, h: 30, label: '隊首，看鎖字', tone: 'accent' },
    h2: { shape: 'bar', x: 170, y: 60, w: 120, h: 30, label: '持有鎖', tone: 'ok' },
    use: { shape: 'bar', x: 78, y: 112, w: 116, h: 30, label: '使用中', tone: 'accent' },
    ret: { shape: 'bar', x: 194, y: 112, w: 190, h: 30, label: '已還回去', tone: 'mute' },
    w3: { shape: 'bar', x: 78, y: 164, w: 106, h: 30, label: '看自己的節點' },
    s3: { shape: 'bar', x: 184, y: 164, w: 114, h: 30, label: '隊首，看鎖字', tone: 'accent' },
    h3: { shape: 'bar', x: 298, y: 164, w: 86, h: 30, label: '持有鎖', tone: 'ok' } },
  edges: {}, hot: ['h2', 's3'] })
.p('兩次交接隔了一整段臨界區。CPU2 放鎖時，CPU3 早就在看鎖字了，所以不用另外通知它。')
.p('整段程式的不變量：pending 那一位排在佇列所有人之前；佇列裡只有隊首看鎖字。')
.p('最後把整回收成一張狀態圖。三元組是 <code>(tail, pending, locked)</code>，<code>n</code> 代表佇列非空。圖上的編號對到下表。先沿著本回的實測走一遍：①、②、⑥、③④、⑤、⑧、⑤、⑦、⑤，再看它們怎麼繞。')
.fig({ type: 'svg', id: 'states', title: '鎖字的狀態與轉移', svg: '<svg viewBox="0 0 390 376" style="width:100%;min-width:0;max-width:460px;margin:0 auto" role="img" aria-label="鎖字的七個狀態。左欄沒人排隊：空、有持有者、多一位 pending、交接中。右欄有人排隊：隊首持有、輪到隊首、開始排隊。箭頭上的編號對到下表。① (0,0,0) 到 (0,0,1)；② (0,0,1) 到 (0,1,1)；③ (0,1,1) 到 (0,1,0)；④ (0,1,0) 到 (0,0,1)；⑤ (0,0,1) 到 (0,0,0)，以及 (n,0,1) 到 (n,0,0)；⑥ (0,1,1) 到 (n,1,1)；③④ (n,1,1) 到 (n,0,1)；⑦ (n,0,0) 到 (0,0,1)；⑧ (n,0,0) 到 (n,0,1)"><defs><marker id="st-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--ptr)"/></marker></defs><text x="96" y="18" font-size="14" text-anchor="middle" fill="var(--ink)">沒人排隊</text><text x="294" y="18" font-size="14" text-anchor="middle" fill="var(--ink)">有人排隊</text><rect x="36" y="34" width="120" height="46" rx="8" fill="var(--mem-f)" stroke="var(--mem-s)" stroke-width="1.5"/><text x="96" y="54" font-size="16" font-weight="600" text-anchor="middle" fill="var(--ink)">(0,0,0)</text><text x="96" y="72" font-size="13" text-anchor="middle" fill="var(--ink2)">空</text><rect x="36" y="130" width="120" height="46" rx="8" fill="var(--mem-f)" stroke="var(--mem-s)" stroke-width="1.5"/><text x="96" y="150" font-size="16" font-weight="600" text-anchor="middle" fill="var(--ink)">(0,0,1)</text><text x="96" y="168" font-size="13" text-anchor="middle" fill="var(--ink2)">有持有者</text><rect x="36" y="226" width="120" height="46" rx="8" fill="var(--mem-f)" stroke="var(--mem-s)" stroke-width="1.5"/><text x="96" y="246" font-size="16" font-weight="600" text-anchor="middle" fill="var(--ink)">(0,1,1)</text><text x="96" y="264" font-size="13" text-anchor="middle" fill="var(--ink2)">多一位 pending</text><rect x="36" y="322" width="120" height="46" rx="8" fill="var(--mem-f)" stroke="var(--mem-s)" stroke-width="1.5"/><text x="96" y="342" font-size="16" font-weight="600" text-anchor="middle" fill="var(--ink)">(0,1,0)</text><text x="96" y="360" font-size="13" text-anchor="middle" fill="var(--ink2)">交接中</text><rect x="234" y="34" width="120" height="46" rx="8" fill="var(--code-f)" stroke="var(--code-s)" stroke-width="1.5"/><text x="294" y="54" font-size="16" font-weight="600" text-anchor="middle" fill="var(--ink)">(n,0,1)</text><text x="294" y="72" font-size="13" text-anchor="middle" fill="var(--ink2)">隊首持有</text><rect x="234" y="130" width="120" height="46" rx="8" fill="var(--code-f)" stroke="var(--code-s)" stroke-width="1.5"/><text x="294" y="150" font-size="16" font-weight="600" text-anchor="middle" fill="var(--ink)">(n,0,0)</text><text x="294" y="168" font-size="13" text-anchor="middle" fill="var(--ink2)">輪到隊首</text><rect x="234" y="226" width="120" height="46" rx="8" fill="var(--code-f)" stroke="var(--code-s)" stroke-width="1.5"/><text x="294" y="246" font-size="16" font-weight="600" text-anchor="middle" fill="var(--ink)">(n,1,1)</text><text x="294" y="264" font-size="13" text-anchor="middle" fill="var(--ink2)">開始排隊</text><path d="M76 80V128" fill="none" stroke="var(--ptr)" stroke-width="1.8" marker-end="url(#st-arr)"/><text x="60" y="111" font-size="16" text-anchor="middle" fill="var(--ink)">①</text><path d="M116 130V82" fill="none" stroke="var(--ptr)" stroke-width="1.8" marker-end="url(#st-arr)"/><text x="132" y="111" font-size="16" text-anchor="middle" fill="var(--ink)">⑤</text><path d="M96 176V224" fill="none" stroke="var(--ptr)" stroke-width="1.8" marker-end="url(#st-arr)"/><text x="112" y="206" font-size="16" text-anchor="middle" fill="var(--ink)">②</text><path d="M96 272V320" fill="none" stroke="var(--ptr)" stroke-width="1.8" marker-end="url(#st-arr)"/><text x="112" y="302" font-size="16" text-anchor="middle" fill="var(--ink)">③</text><path d="M36 345H14V153H34" fill="none" stroke="var(--ptr)" stroke-width="1.8" marker-end="url(#st-arr)"/><text x="26" y="206" font-size="16" text-anchor="middle" fill="var(--ink)">④</text><path d="M156 249H232" fill="none" stroke="var(--ptr)" stroke-width="1.8" marker-end="url(#st-arr)"/><text x="194" y="241" font-size="16" text-anchor="middle" fill="var(--ink)">⑥</text><path d="M234 153H158" fill="none" stroke="var(--ptr)" stroke-width="1.8" marker-end="url(#st-arr)"/><text x="196" y="145" font-size="16" text-anchor="middle" fill="var(--ink)">⑦</text><path d="M274 80V128" fill="none" stroke="var(--ptr)" stroke-width="1.8" marker-end="url(#st-arr)"/><text x="258" y="111" font-size="16" text-anchor="middle" fill="var(--ink)">⑤</text><path d="M314 130V82" fill="none" stroke="var(--ptr)" stroke-width="1.8" marker-end="url(#st-arr)"/><text x="330" y="111" font-size="16" text-anchor="middle" fill="var(--ink)">⑧</text><path d="M354 249H376V57H356" fill="none" stroke="var(--ptr)" stroke-width="1.8" marker-end="url(#st-arr)"/><text x="368" y="206" font-size="16" text-anchor="end" fill="var(--ink)">③④</text></svg>',
  caption: '③④ 是連著的兩步，中間的 <code>(n,1,0)</code> 沒畫。沒畫的還有兩種：撤銷誤設的 pending；做 ② 時鎖剛好放掉，<code>(0,0,0)</code> 直接變 <code>(0,1,0)</code>。' })
.fig({ type: 'table', id: 'trans', cols: ['#', '誰寫', '指令', 'ordering'], rows: [
    { cells: ['①', '第一位', '<code>atomic_try_cmpxchg_acquire()</code>', 'acquire'] },
    { cells: ['②', '第二位', '<code>atomic_fetch_or_acquire()</code>', 'acquire'] },
    { cells: ['③', '持有者', '<code>smp_store_release(&amp;lock-&gt;locked, 0)</code>', 'release'] },
    { cells: ['④', 'pending 那位', '<code>WRITE_ONCE(lock-&gt;locked_pending, 1)</code>', '寫本身無；acquire 來自前面的等待'] },
    { cells: ['⑤', '持有者', '同 ③', 'release'] },
    { cells: ['⑥', '第三位以後', '<code>xchg_relaxed(&amp;lock-&gt;tail)</code>', '無；之前有 <code>smp_wmb()</code>'] },
    { cells: ['⑦', '隊首（後面沒人）', '<code>atomic_try_cmpxchg_relaxed()</code>', '無；acquire 來自前面的等待'] },
    { cells: ['⑧', '隊首（後面有人）', '<code>WRITE_ONCE(lock-&gt;locked, 1)</code>', '同 ⑦'] } ],
  caption: '⑥ 圖上只畫一處。CPU 看到 pending 或 tail 非零才決定排隊，但等它真的換 tail 時，鎖字可能已經變了，所以任何狀態都可能發生 ⑥。' })
.conclude('隊首拿鎖後就把「隊首」身分交出去，<b>解鎖端完全不必知道有沒有人排隊</b>。',
  { proof: '放鎖後依序由 CPU1、CPU2、CPU3 取得。CPU3 取得時鎖字是 <code>0x000001</code>（tail 已清）。' })

.verify('<p>量測 module 讓 CPU0 持鎖，CPU1–3 依序加入（<code>apps/ch09-sync</code> 的 <code>test=qspin</code>，B1、<code>-smp 4</code>）。持有者在臨界區裡讀鎖字：</p><pre>holder only           val=0x000001 tail_cpu=-1 pending=0 locked=1\nafter cpu1 arrives    val=0x000101 tail_cpu=-1 pending=1 locked=1\nafter cpu2 arrives    val=0x0c0101 tail_cpu=2  pending=1 locked=1\nafter cpu3 arrives    val=0x100101 tail_cpu=3  pending=1 locked=1\n#1 owner is cpu1      val=0x100001 tail_cpu=3  pending=0 locked=1\n#2 owner is cpu2      val=0x100001 tail_cpu=3  pending=0 locked=1\n#3 owner is cpu3      val=0x000001 tail_cpu=-1 pending=0 locked=1\nall released          val=0x000000 tail_cpu=-1 pending=0 locked=0</pre><p>依到達順序拿到鎖，每個中間值都能用本回的三欄解釋。想一步一步看，開 <a href="../../codeviz/09-synchronization/intro.html">逐步頁面</a>。</p>')
.next('spinlock 的等待者一直佔著 CPU。臨界區可能很長、或裡面會睡時，就要 mutex。下回看它怎麼決定「原地等」還是「睡下去」。')
.emit();
