'use strict';
const { P, series, r, SRCU } = require('./common.js');
const H = 'include/linux/srcutree.h';

P.chapter({ series, n: 5 })
.recall('上回說到：PREEMPT_RCU 讓讀者可以被搶佔，但仍然不准自願睡覺。因為寬限期是全系統共用的，一個睡著的讀者會拖住所有人。')
.section('讓睡覺的代價只落在同一群使用者身上', {
  goal: '每個子系統有自己的寬限期，讀者睡多久都不影響別的子系統。',
  problem: '走訪通知鏈時 callback 可能配置記憶體；KVM 走訪記憶體配置表時可能發生缺頁。這些讀者非睡不可。要允許它們，寬限期就不能是全系統的。' })
.p('SRCU（sleepable RCU）要你先宣告一個 <code>struct srcu_struct</code>。它定義一個 <b>domain</b>：讀者和寫者都指名這個物件，<code>synchronize_srcu(&amp;ss)</code> 只等 <code>ss</code> 的讀者。', { cite: ['Documentation/RCU/checklist.rst', 'is what makes sleeping read-side critical sections tolerable'] })
.code({ file: 'kernel/notifier.c', fn: 'int srcu_notifier_call_chain(struct srcu_notifier_head *nh,', focus: { l: 'idx = srcu_read_lock(&nh->srcu);', c: 'ret = notifier_call_chain(&nh->head, val, v, -1, NULL);', u: 'srcu_read_unlock(&nh->srcu, idx);' }, title: '真實使用者：可以睡的通知鏈' })
.p('跟 RCU 讀端有兩個看得見的差別：要傳 domain；<code>srcu_read_lock()</code> <b>回傳一個 index</b>，解鎖時要原樣傳回。這個 index 就是整套設計的重點。')
.p('自己使用時的寫法。讀端用 <code>srcu_dereference(gp, &amp;ss)</code> 或 <code>list_for_each_entry_srcu()</code>，它們讓 lockdep 檢查「你在<b>這個</b> domain 的臨界區裡」。寫端照樣用 <code>rcu_assign_pointer()</code> 發布，只是改呼叫 <code>synchronize_srcu(&amp;ss)</code> 或 <code>call_srcu(&amp;ss, ...)</code>：', { cite: ['include/linux/rculist.h', '#define list_for_each_entry_srcu(pos, head, member, cond)'] })
.fig({ type: 'table', id: 'api', title: '兩套 API 對照', cols: ['RCU', 'SRCU'], rows: [
  { cells: ['<code>rcu_read_lock()</code> / <code>rcu_read_unlock()</code>', '<code>idx = srcu_read_lock(&amp;ss)</code> / <code>srcu_read_unlock(&amp;ss, idx)</code>，或 <code>guard(srcu)(&amp;ss)</code>'] },
  { cells: ['<code>rcu_dereference(p)</code>', '<code>srcu_dereference(p, &amp;ss)</code>'] },
  { cells: ['<code>synchronize_rcu()</code>', '<code>synchronize_srcu(&amp;ss)</code>'] },
  { cells: ['<code>call_rcu()</code> / <code>rcu_barrier()</code>', '<code>call_srcu(&amp;ss, …)</code> / <code>srcu_barrier(&amp;ss)</code>'] } ] })
.p('配錯對不會編譯失敗。用 <code>synchronize_rcu()</code> 保護 SRCU 讀者是最危險的錯法：它不等睡著的 SRCU 讀者，結果是 use-after-free，本回驗收的 <code>mode=srcu</code> 量到：SRCU 讀者還在睡時，<code>synchronize_rcu</code> 只花 8 ms 就返回。')
.conclude('<b>手法：把全域的等待切成多個獨立的 domain</b>，慢的使用者只拖慢自己。', { proof: '<code>mode=srcu</code>：讀者睡 200 ms，同時間 <code>synchronize_rcu</code> 只花 8 ms。', cite: ['Documentation/RCU/checklist.rst', 'a given subsystem delays only its own updates'] })

.section('讀者只在自己那顆 CPU 上加計數', {
  goal: '讀者可能睡、可能換 CPU，寫者仍能知道還剩幾個。',
  problem: '睡覺的讀者不會有 quiescent state 可以數，只能明確計數。一個全域計數器又回到讀寫鎖的問題：所有讀者搶同一條 cache line。' })
.p('每顆 CPU 有自己的計數器，而且有<b>兩組</b>；每組一個「進場數」一個「離場數」。', { cite: [H, 'struct srcu_ctr srcu_ctrs[2];'] })
.code({ file: H, fn: 'struct srcu_ctr {', focus: { l: { has: 'atomic_long_t srcu_locks;', refs: ['cur'] }, u: { has: 'atomic_long_t srcu_unlocks;', refs: ['c0u'] } } })
.code({ file: SRCU, fn: 'int __srcu_read_lock(struct srcu_struct *ssp)', focus: { p: { has: 'struct srcu_ctr __percpu *scp = READ_ONCE(ssp->srcu_ctrp);', refs: ['cur'] }, inc: { has: 'this_cpu_inc(scp->srcu_locks.counter);', refs: ['cur'] }, mb: 'smp_mb(); /* B */  /* Avoid leaking the critical section. */' } })
.p(`${r('cur', '<code>srcu_ctrp</code>')} 指向「目前這一組」。進場在本 CPU 的那一組加一，回傳組號。離場時在<b>離場當下的 CPU</b> 上，給同一組的 <code>unlocks</code> 加一。`)
.code({ file: SRCU, fn: 'void __srcu_read_unlock(struct srcu_struct *ssp, int idx)', focus: { mb: 'smp_mb(); /* C */  /* Avoid leaking the critical section. */', inc: 'this_cpu_inc(__srcu_ctr_to_ptr(ssp, idx)->srcu_unlocks.counter);' } })
.p('讀者睡一覺醒來在別顆 CPU 是常事。所以單看一顆 CPU，進場和離場對不起來；<b>只有全部 CPU 加總才有意義</b>。實驗讓讀者在 CPU0 進場、CPU1 離場，量到的計數：')
.fig({ type: 'table', id: 'cnt', title: 'mode=srcu 的 idx=0 那一組', cols: ['時刻', 'CPU0 locks / unlocks', 'CPU1 locks / unlocks', '總和'], rows: [
  { id: 'cur', cells: ['讀者在裡面', '1 / 0', '0 / 0', '1 − 0：還有 1 個'] },
  { id: 'c0u', cells: ['結束後', '2 / 1', '0 / 1', '2 − 2：清空'] } ],
  caption: '多出來的那一對是 synchronize_srcu 內部登記 callback 時自己也當了一次讀者。兩顆 CPU 的分配每次不同。' })
.p('跟一般 RCU 比，讀端貴了：兩個 <code>this_cpu_inc</code> 加兩個 full barrier（arm64 是 <code>dmb ish</code>）。barrier 是因為寫者沒有 context switch 之類的事件可借用順序，只能讀端自己出。', { cite: [SRCU, 'smp_mb(); /* B */  /* Avoid leaking the critical section. */'] })
.conclude('<b>手法：計數拆到每顆 CPU，只要求總和正確</b>，讀者之間不搶 cache line。', { proof: '<code>ch10-asm-b1</code>：<code>__srcu_read_lock</code> 是一段 <code>ldxr/stxr</code> 加到 per-CPU 位址，接 <code>dmb ish</code>。' })

.section('寫者在新讀者不斷進場時仍能等完', {
  goal: '寫者等的那一組不再收新讀者，不會被後來的人一直補。',
  problem: '寫者加總進場和離場，相等才算清空。但如果新讀者一直加在同一組，總和可能永遠不相等。' })
.p('兩組就是為這個。寫者翻面（<code>srcu_flip</code>）：讓 <code>srcu_ctrp</code> 指向另一組，新讀者進新的，舊組不再收新讀者。')
.code({ file: SRCU, fn: 'static void srcu_advance_state(struct srcu_struct *ssp, bool is_atomic)', from: 'if (rcu_seq_state(READ_ONCE(ssp->srcu_sup->srcu_gp_seq)) == SRCU_STATE_SCAN1) {', to: 'srcu_gp_end(ssp, is_atomic);  /* Releases ->srcu_gp_mutex. */', title: 'srcu_advance_state() 的兩輪掃描（節錄）',
  skip: [['raw_spin_lock_irqsave_rcu_node(ssp->srcu_sup, flags);', 'raw_spin_unlock_irqrestore_rcu_node(ssp->srcu_sup, flags);', 2075]],
  focus: { s1: { has: 'if (!try_check_zero(ssp, idx, 1)) {', refs: ['flip-g1'] }, flip: { has: 'srcu_flip(ssp);', refs: ['flip-door'] }, s2: { has: 'if (!try_check_zero(ssp, idx, 2)) {', refs: ['flip-g0'] } } })
.p('寫者翻面時，看 A、Z、N 三個讀者各算在哪一組：')
.fig({ type: 'anim', id: 'flip',
  title: '翻面以後，要等的那組不再收新讀者',
  alt: '寫者先等非目前組清空，翻面，再等剛退下的第 0 組清空；翻面後才來的讀者 N 進第 1 組，不影響等待',
  width: 390, height: 300,
  legend: '進場、離場是全部 CPU 加總，從 0 算起。讀者數量是舉例，灰色是已經離場。省略鎖和記憶體屏障。',
  code: { cite: SRCU, lines: ['if (!try_check_zero(ssp, idx, 1)) {', '    return; /* readers present, retry later. */', 'srcu_flip(ssp);', 'if (!try_check_zero(ssp, idx, 2)) {', '    return; /* readers present, retry later. */', 'srcu_gp_end(ssp, is_atomic);'],
    src: [null, null, null, null, null, 'srcu_gp_end(ssp, is_atomic);  /* Releases ->srcu_gp_mutex. */'] },
  items: {
    door: { shape: 'box', x: 195, y: 34, w: 150, h: 40, label: '新讀者走這裡', tone: 'accent' },
    g0: { shape: 'box', x: 100, y: 152, w: 172, h: 124 },
    g1: { shape: 'box', x: 290, y: 152, w: 172, h: 124 },
    n0: { shape: 'text', x: 14, y: 76, label: '第 0 組', anchor: 'start', size: 14 },
    n1: { shape: 'text', x: 376, y: 76, label: '第 1 組', anchor: 'end', size: 14 },
    k0: { shape: 'text', x: 100, y: 134, label: '進場 1、離場 0', size: 14 },
    k1: { shape: 'text', x: 290, y: 134, label: '進場 1、離場 0', size: 14 },
    A: { shape: 'box', x: 66, y: 180, w: 56, h: 40, label: 'A', tone: 'warn' },
    Z: { shape: 'box', x: 256, y: 180, w: 56, h: 40, label: 'Z', tone: 'warn' },
    N: { shape: 'box', x: 324, y: 180, w: 56, h: 40, label: 'N', tone: 'ok' },
    w: { shape: 'box', x: 195, y: 260, w: 210, h: 40, label: '寫者：開始等' } },
  edges: { d0: { from: 'door', to: 'g0' }, d1: { from: 'door', to: 'g1' } },
  hidden: ['d1', 'N'],
  steps: [
    { say: '新讀者目前進第 0 組，A 在裡面。Z 在上次翻面前就拿到組號 1，拖到現在才加進第 1 組。' },
    { say: '寫者先看新讀者不走的第 1 組。Z 還在，進場和離場不相等，過一會兒再來。', line: 0, set: { w: { label: '寫者：等第 1 組' } }, hot: ['k1', 'w'] },
    { say: 'Z 離開。寫者再來看，第 1 組進場和離場相等，清空了。', line: 0, set: { Z: { tone: 'mute' }, k1: { label: '進場 1、離場 1' } }, hot: ['Z', 'k1'] },
    { say: '寫者翻面。從現在起，新讀者改進第 1 組。', line: 2, set: { w: { label: '寫者：翻面' } }, hide: ['d0'], show: ['d1'], hot: ['door', 'd1'] },
    { say: '新讀者 N 進來，算在第 1 組。', set: { k1: { label: '進場 2、離場 1' } }, show: ['N'], hot: ['N', 'k1'] },
    { say: '寫者改等剛退下的第 0 組。它只需要等 A，不用管 N。', line: 3, set: { w: { label: '寫者：等第 0 組' } }, hot: ['k0', 'w'] },
    { say: 'A 睡醒離開。寫者再來看，第 0 組也清空了。', line: 3, set: { A: { tone: 'mute' }, k0: { label: '進場 1、離場 1' } }, hot: ['A', 'k0'] },
    { say: '兩組都清過一次，寬限期結束。N 還在讀，但它是後來的，不用等。', line: 5, set: { w: { label: '寫者：等完了', tone: 'ok' } }, hot: ['w'] } ] })
.p('翻面後不管來多少個 N，第 0 組都不會因此變多。只有少數還看到舊組號的讀者可能晚到，次數有限，所以寫者等得完。')
.p('為什麼翻面前還要先清一次另一組？讀者先讀 <code>srcu_ctrp</code>、再加計數，中間可能被搶佔很久。它手上拿的是舊組號，之後才加上去。所以<b>任何時刻兩組都可能有讀者</b>，兩組都要清過一次。', { cite: [SRCU, 'Because readers might be delayed for an extended period after'] })
.p('加總時的順序也有講究：<b>先加 <code>unlocks</code>，<code>smp_mb()</code>，再加 <code>locks</code></b>。這樣凡是算到了某人離場，一定也算到他進場；反過來可能把一進一出算成「抵銷了別人」。', { cite: [SRCU, 'Make sure that a lock is always counted if the corresponding', 602] })
.p('讀者 1 一直在讀，讀者 2 剛好在兩次加總之間進場又離場。比較兩種順序算出什麼：')
.fig({ type: 'timeline', id: 'sum',
  title: '先數離場，才不會漏掉還在讀的人',
  alt: '先數進場再數離場，得到 1 等於 1，誤判清空；先數離場再數進場，得到 0 不等於 2，寫者會繼續等',
  width: 390, height: 300,
  legend: '不按比例。兩個讀者在同一組，計數從 0 開始。',
  items: {
    l1: { shape: 'text', x: 8, y: 30, label: '讀者 1', anchor: 'start', size: 14 },
    l2: { shape: 'text', x: 8, y: 70, label: '讀者 2', anchor: 'start', size: 14 },
    r1: { shape: 'bar', x: 66, y: 30, w: 312, h: 28, label: '一直在讀', tone: 'warn' },
    r2: { shape: 'bar', x: 176, y: 70, w: 90, h: 28, label: '進場又離場' },
    t1: { shape: 'text', x: 8, y: 120, label: '錯：先數進場', anchor: 'start', size: 14 },
    a1: { shape: 'bar', x: 66, y: 150, w: 96, h: 28, label: '進場共 1' },
    a2: { shape: 'bar', x: 280, y: 150, w: 98, h: 28, label: '離場共 1' },
    v1: { shape: 'text', x: 222, y: 184, label: '1 = 1，誤以為清空', size: 14, tone: 'red' },
    t2: { shape: 'text', x: 8, y: 222, label: '對：先數離場', anchor: 'start', size: 14 },
    b1: { shape: 'bar', x: 66, y: 252, w: 96, h: 28, label: '離場共 0' },
    b2: { shape: 'bar', x: 280, y: 252, w: 98, h: 28, label: '進場共 2' },
    v2: { shape: 'text', x: 222, y: 286, label: '0 ≠ 2，再等', size: 14, tone: 'ok' } },
  edges: {}, hot: ['v1', 'v2'] })
.p('先數離場，最壞只是多等一輪；先數進場，會在讀者 1 還在讀時就放行。')
.p('清不掉就返回，不佔著 CPU。<code>process_srcu()</code> 這個 work 過一會兒再來一次。整個狀態機跑在 workqueue 上，不需要專屬 kthread。', { cite: [SRCU, 'srcu_advance_state(ssp, false);', 2330] })
.conclude('<b>手法：雙緩衝翻面</b>，讓等待的那一組不再收新讀者。', { proof: '<code>mode=srcu</code>：<code>synchronize_srcu</code> 等到睡 200 ms 的讀者離開（量到約 240 ms）。' })

.section('不讓自己等到自己', {
  goal: '知道哪些寫法會讓 SRCU 死結，以及怎麼提早發現。',
  problem: '讀者可以睡，代表它可以去拿 mutex、等事件。如果那件事要靠寫者做完 <code>synchronize_srcu()</code>，兩邊就互等。' })
.p('直接的形式是在同一個 domain 的臨界區裡呼叫 <code>synchronize_srcu()</code>。間接的形式比較常見：')
.fig({ type: 'tree', id: 'dead',
  title: '沿著箭頭走，會回到原點',
  alt: '讀者等 mutex M，M 在寫者手上，寫者等 ss 的寬限期結束，寬限期等讀者離開，四個箭頭繞成一圈',
  width: 390, height: 240,
  legend: '依程式碼推演，沒有實際造出這個死結。',
  items: {
    r: { shape: 'box', x: 76, y: 46, w: 136, h: 60, label: '讀者', sub: '在 ss 臨界區裡', tone: 'warn' },
    m: { shape: 'box', x: 314, y: 46, w: 136, h: 60, label: 'mutex M' },
    w: { shape: 'box', x: 314, y: 194, w: 136, h: 60, label: '寫者', sub: '拿著 M', tone: 'accent' },
    g: { shape: 'box', x: 76, y: 194, w: 136, h: 60, label: 'ss 的寬限期' } },
  edges: {
    rm: { from: 'r', to: 'm', label: '等這把鎖' },
    mw: { from: 'm', to: 'w', label: '在它手上' },
    wg: { from: 'w', to: 'g', label: '等它結束' },
    gr: { from: 'g', to: 'r', label: '等它離開' } },
  hot: ['rm', 'mw', 'wg', 'gr'] })
.p('四個箭頭都不會先消失，所以兩邊永遠等下去。')
.code({ file: SRCU, fn: 'static void __synchronize_srcu(struct srcu_struct *ssp, bool do_norm)', from: 'srcu_lock_sync(&ssp->dep_map);', to: '"Illegal synchronize_srcu() in same-type SRCU (or in RCU) read-side critical section");', title: '__synchronize_srcu() 開頭（節錄）',
  focus: { dep: 'srcu_lock_sync(&ssp->dep_map);', w: 'RCU_LOCKDEP_WARN(lockdep_is_held(ssp) ||' } })
.p('<code>srcu_lock_sync()</code> 把這次等待告訴 lockdep，它才能把 mutex 和 SRCU domain 放進同一張相依圖，在 B2 上還沒真的卡住就報出環。')
.p('選用原則很簡單：<b>不需要睡就用 RCU</b>。SRCU 讀端較貴，要多管一個物件（動態配置的要 <code>init_srcu_struct()</code> 和 <code>cleanup_srcu_struct()</code>），寫者也要傳對 domain。KVM 是典型的重度使用者：vCPU 走訪 memslot 時拿 <code>kvm-&gt;srcu</code>。', { cite: [['Documentation/RCU/checklist.rst', 'you should be using RCU rather than SRCU'], ['virt/kvm/kvm_main.c', 'synchronize_srcu_expedited(&kvm->srcu);', 1677]] })
.aside('<p>7.4 還有 <code>srcu_read_lock_fast()</code>：讀端拿掉 <code>smp_mb()</code>，改由寫者用 <code>synchronize_rcu()</code> 補順序。讀更快、寫更慢。同一個 <code>srcu_struct</code> 不能混用不同 flavor，開 <code>CONFIG_PROVE_RCU</code> 會抓。</p>', { kind: 'deep', title: '進階（可跳過）：SRCU-fast' })
.conclude('<b>改 SRCU 使用者時要檢查的不變量：寫者等寬限期時持有的任何東西，讀者臨界區裡都不能去等。</b>', { proof: '未確認（執行期）：沒有實際造出這個死結。查法是在 B2 寫一個拿著 mutex 呼叫 <code>synchronize_srcu()</code> 的 module，看 lockdep splat。' })

.section('收掉一個 domain 時不留下任何人', {
  goal: '動態配置的 <code>srcu_struct</code> 能安全釋放。',
  problem: 'domain 自己也是一塊記憶體，加上一組 per-CPU 計數器、callback 清單、排程中的 work。物件要銷毀時，可能還有讀者在裡面，或還有 <code>call_srcu()</code> 的 callback 沒跑。' })
.p('順序固定三步：<b>先讓新的讀者和新的 <code>call_srcu()</code> 進不來</b>（這是你的程式的責任），再 <code>srcu_barrier()</code> 等已排隊的 callback，最後 <code>cleanup_srcu_struct()</code>。KVM 銷毀 VM 時就是這個順序：', { cite: ['virt/kvm/kvm_main.c', 'srcu_barrier(&kvm->srcu);', 1336] })
.code({ file: SRCU, fn: 'void cleanup_srcu_struct(struct srcu_struct *ssp)', from: 'if (WARN_ON(!delay))', to: 'return; /* Forgot srcu_barrier(), so just leak it! */',
  skip: [['irq_work_sync(&sup->irq_work);', 'flush_work(&sdp->work);']], title: 'cleanup_srcu_struct() 的防呆（節錄）',
  focus: { r: { has: 'if (WARN_ON(srcu_readers_active(ssp)))', refs: ['k-r'] }, b: { has: 'return; /* Forgot srcu_barrier(), so just leak it! */', refs: ['k-b'] } } })
.fig({ type: 'table', id: 'leak', cols: ['發現', 'kernel 的反應'], rows: [
  { id: 'k-r', cells: ['還有讀者', '<code>WARN_ON</code> 後直接返回，不釋放'] },
  { id: 'k-b', cells: ['還有 callback（忘了 <code>srcu_barrier()</code>）', '同上'] } ] })
.conclude('<b>手法：清理時發現狀態不對，就警告並洩漏，不冒險釋放</b>。一次洩漏遠比一次 use-after-free 好查。', { proof: '未確認（執行期）：實驗 module 用 <code>DEFINE_STATIC_SRCU</code>，沒有走手動清理。查法是改用 <code>init_srcu_struct()</code>，在讀者還沒離開時呼叫 cleanup。' })

.section('沒人爭用的 domain 保持很小', {
  goal: '成千上萬個 <code>srcu_struct</code> 各自只花少量記憶體，熱門的才長出樹。',
  problem: '第 3 回的樹能撐住大量 CPU，但每個 domain 都配一棵樹太浪費。多數 domain 很少有人呼叫 <code>call_srcu()</code>。' })
.p('Tree SRCU 一開始沒有樹（<code>SRCU_SIZE_SMALL</code>）。發現鎖爭用嚴重時，才配置 <code>srcu_node</code> 樹，分幾個寬限期逐步切換到 <code>SRCU_SIZE_BIG</code>。這是可能的 CPU 數（<code>nr_cpu_ids</code>）不到 128 時的預設行為；達到 128 時，初始化就配置樹，不等爭用。', { cite: [[SRCU, 'if (nr_cpu_ids >= big_cpu_lim) {'], ['include/linux/srcutree.h', '#define SRCU_SIZE_SMALL'], ['include/linux/srcutree.h', 'Once the state']] })
.fig({ type: 'chain', id: 'sz', items: [ { id: 'z1', fn: 'SMALL', depth: 0, note: '只有 per-CPU 資料' }, { id: 'z2', fn: 'ALLOC', depth: 0, note: '配置樹，還不用' }, { id: 'z3', fn: 'WAIT_BARRIER / WAIT_CALL / WAIT_CBS', depth: 0, note: '每個寬限期前進一步，讓舊路徑上的人先走完' }, { id: 'z4', fn: 'BIG', depth: 0, note: '全面使用樹', cls: 'ok' } ] })
.p('轉換期間新舊兩種路徑並存。它用的正是 RCU 的思路：<b>切換資料結構時，等一個世代讓舊使用者離開</b>。')
.p('另一個自適應的地方：domain 閒置一陣子（最近沒有寬限期，也沒有等待中的 callback）後的第一個 <code>synchronize_srcu()</code> 會自動走 expedited。原因是 Classic SRCU 就有這個行為，使用者依賴它。expedited 仍由 work 推進，只是盡量不延遲，並多忙等幾次。', { cite: [[SRCU, 'if (srcu_should_expedite(ssp) || rcu_gp_is_expedited())'], [SRCU, 'expedite the first request.  This semantic was provided by Classic SRCU,']] })
.conclude('<b>手法：先用最省的形式，量到爭用才升級</b>，升級過程本身分世代完成。', { proof: '未確認（執行期）：QEMU 2 顆 CPU 造不出足夠的鎖爭用。查法是開機加 <code>srcutree.small_contention_lim=0</code> 降低門檻，讓兩顆 CPU 同時對同一個 domain 大量 <code>call_srcu()</code>，再用 GDB 看 <code>srcu_sup-&gt;srcu_size_state</code> 有沒有離開 0。' })

.verify('<p><code>apps/ch10-lab/lab.sh b1</code> 的 <code>mode=srcu</code>：</p><pre>ch10 reader: srcu_read_lock idx=0 on cpu0\nch10 inside cpu0: locks=1,0 unlocks=0,0\nch10 inside cpu1: locks=0,0 unlocks=0,0\nch10 writer: synchronize_rcu took 8 ms\nch10 reader: srcu_read_unlock on cpu1\nch10 writer: synchronize_srcu took 243 ms\nch10 done cpu0: locks=2,0 unlocks=1,0\nch10 done cpu1: locks=0,0 unlocks=1,0</pre><p>對照總目標：讀者睡覺又換了 CPU，只有同一個 domain 的寫者被拖住；全部 CPU 加總後進出相等。毫秒數和每顆 CPU 的分配每次不同。</p>')
.next('讀端要快，靠的是「每顆 CPU 寫自己的那份」。下一回看這個手法本身：per-CPU 變數，以及 arm64 怎麼處理算好位址後被搬走的瞬間。')
.emit();
