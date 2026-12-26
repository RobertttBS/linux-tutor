'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const F = 'kernel/sched/fair.c';
const T = (x, y, label, o) => ({ shape: 'text', x, y, label, size: 15, ...o }), LEFT = { anchor: 'start' };
const TREE = { type: 'tree', id: 'tree', title: '到期最早的不合格，整棵左子樹一眼跳過', alt: '假想的樹。V 是 3.35。樹根 hog-b 到期 5.02，v 是 1.18，合格，挑它。左子節點 hog-c 到期 3.88 最早，但子樹最小的 v 是 3.42，大於 V，跳過。右子節點 hog-a 到期 5.26，這次沒有走到', width: 390, height: 316,
  legend: '假想的例子：數字取自實測，但假設三個 task 都在樹裡。單位 ms，左邊到期早，右邊到期晚。「子樹最小」是程式裡的 min_vruntime，搜尋迴圈只看這個值，沒有走進左子樹。灰色的 hog-a 這次沒有走到。',
  items: {
    V: T(8, 18, 'V = 3.35（v 不超過它才合格）', { ...LEFT, tone: 'accent' }),
    b: { shape: 'box', x: 195, y: 82, w: 112, h: 52, label: 'hog-b', sub: '到期 5.02', tone: 'ok' },
    b1: T(265, 58, 'v 1.18，合格', LEFT), b2: T(265, 82, '子樹最小 1.18', LEFT), b3: T(265, 106, '挑它，停', { ...LEFT, tone: 'ok' }),
    c: { shape: 'box', x: 76, y: 222, w: 112, h: 52, label: 'hog-c', sub: '到期 3.88', tone: 'warn' },
    sk: T(118, 128, '最小 3.42 > V', { anchor: 'end', size: 14 }), sk2: T(118, 148, '整棵跳過', { anchor: 'end', size: 14 }),
    c1: T(76, 266, 'v 3.42，不合格'), c2: T(76, 290, '子樹最小 3.42'),
    a: { shape: 'box', x: 314, y: 222, w: 112, h: 52, label: 'hog-a', sub: '到期 5.26', tone: 'mute' },
    a1: T(314, 266, 'v 3.86'), a2: T(314, 290, '子樹最小 3.86'),
  },
  edges: { 'b-c': { from: 'b', to: 'c' }, 'b-a': { from: 'b', to: 'a', dashed: true } }, hot: ['b'] };
const OUT = { type: 'tree', id: 'out', title: '正在跑的人站在樹外，算公平線時要加回來', alt: '左框是樹，裡面有 hog-b 和它的右子節點 hog-a。右框是 curr，裡面是正在跑的 hog-c。只算樹上的人，V 是 3.20，是錯的。加上 curr，V 是 2.53，才對', width: 390, height: 308,
  legend: '單位 ms，和上一張圖不是同一次挑選。V 是用權重加權的平均：hog-c 權重最大，漏掉它，V 就偏很多。挑好之後，換下來的先放回樹，挑中的再拿下來。',
  items: {
    tr: { shape: 'box', x: 127, y: 115, w: 242, h: 214 }, cu: { shape: 'box', x: 321, y: 115, w: 126, h: 214 },
    t1: T(16, 28, '樹：在等的人', LEFT), t2: T(268, 28, 'curr：正在跑', LEFT),
    b: { shape: 'box', x: 72, y: 74, w: 104, h: 50, label: 'hog-b', sub: 'v 1.18' }, wb: T(130, 74, '權重 335', LEFT),
    a: { shape: 'box', x: 180, y: 164, w: 104, h: 50, label: 'hog-a', sub: 'v 3.86' }, wa: T(180, 204, '權重 1024'),
    c: { shape: 'box', x: 321, y: 118, w: 104, h: 50, label: 'hog-c', sub: 'v 2.24', tone: 'accent' }, wc: T(321, 166, '權重 3121'),
    bad: T(8, 254, '只算樹上的人：V = 3.20（錯）', { ...LEFT, tone: 'red', size: 16 }),
    good: T(8, 284, '樹 + curr：V = 2.53（對）', { ...LEFT, tone: 'ok', size: 16 }),
  }, edges: { 'b-a': { from: 'b', to: 'a' } }, hot: ['c'] };
// x = 24 + t * 86；1.26 → 132，3.71 → 343
const LATE = { type: 'timeline', id: 'late', title: '份用完的那一刻沒人發現，多跑的記在帳上', alt: 'hog-b 被挑中後，1.26 ms 時這次的份就用完了，但沒有人檢查。它一直跑到 3.71 ms 才被換下，超支 2.45 ms。帳上它的 v 從 1.18 走到 12.52，V 只到 4.20', width: 390, height: 262,
  legend: '長度按比例。1.26 是由快照算出來的。3.71 是換下的時刻；發現的時刻，還有那是不是 tick，都沒有直接量。',
  items: {
    h: T(8, 18, 'hog-b 被挑中後的實際時間', LEFT),
    l1: T(132, 52, '到期，但沒人檢查'), l2: T(382, 52, '檢查才發現，換人', { anchor: 'end' }),
    e: { shape: 'vline', x: 132, y: 100, h: 72 }, f: { shape: 'vline', x: 343, y: 100, h: 72 },
    ok: { shape: 'bar', x: 24, y: 100, w: 108, h: 30, tone: 'ok', label: '還剩的份' }, over: { shape: 'bar', x: 132, y: 100, w: 211, h: 30, tone: 'warn', label: '超支 2.45 ms' },
    x0: T(24, 152, '0'), x1: T(132, 152, '1.26 ms'), x2: T(343, 152, '3.71 ms'),
    k: T(8, 194, '帳上（vruntime）', LEFT), k1: T(8, 218, 'hog-b 的 v：1.18 → 12.52', { ...LEFT, tone: 'warn' }), k2: T(8, 242, '公平線 V：3.35 → 4.20，還差很遠', { ...LEFT, tone: 'accent' }),
  }, edges: {}, hot: ['over'] };

P.chapter({ series: __dirname + '/series.json', n: 3 })
.recall('每個 fair task 有 <code>vruntime</code>（用了多少）和 <code>deadline</code>（何時到期）。<code>V</code> 是加權平均，<code>v ≤ V</code> 的 task 合格。規則是：<b>合格者中 deadline 最早的先跑</b>。')

.section('用到期日當排序鍵', {
  goal: '樹的左邊永遠是最早到期的人。',
  problem: '很多資料會告訴你「CFS 按 vruntime 排紅黑樹、挑最左邊」。現在有兩個鍵：合格與否看 vruntime，先後看 deadline。樹只能按一個鍵排。要按哪個？' })
.p('按 <b>deadline</b> 排。插入時的比較函式只看 deadline：')
.code({ file: F, fn: 'static inline bool entity_before(const struct sched_entity *a,', focus: { cmp: 'return vruntime_cmp(a->deadline, "<", b->deadline);' } })
.p('整個系統的 fair task 都在<b>同一棵</b>樹上：<code>rq-&gt;cfs.tasks_timeline</code>，一顆 CPU 一棵。cgroup 不另外長樹（第 6 回）。<code>rb_add_augmented_cached()</code> 還會記住最左節點，取最早到期者是 O(1)。')
.aside('<p>舊資料常寫「cgroup 是每層一棵樹、逐層往下挑」。7.4 的 <code>__enqueue_entity()</code> 有兩個 <code>WARN_ON_ONCE</code>：<code>cfs_rq</code> 必須是 <code>rq-&gt;cfs</code>，放進來的必須是 task。</p>', { kind: 'deep' })
.conclude('<b>樹的順序給「最早到期」，另一個條件「合格」要靠樹上的額外資訊。</b>',
  { proof: '<code>verify/run.sh ch06-pick-b1</code>：樹的中序走訪按 deadline 遞增，輸出 <code>1</code>。', cite: [F, 'WARN_ON_ONCE(&rq_of(cfs_rq)->cfs != cfs_rq);', 1020] })

.section('讓整棵不合格的子樹一次跳過', {
  goal: '從樹根就能知道某棵子樹裡有沒有合格的人。',
  problem: 'deadline 最早的可能不合格。從左往右一個個檢查最壞要 O(n)。合格的條件是 vruntime ≤ V，樹上能多存什麼，讓我們不用進子樹就知道答案？' })
.p('每個節點多存一個欄位 <code>min_vruntime</code>：<b>以它為根的子樹中最小的 vruntime</b>。子樹的最小值都大於 V，裡面就沒有合格者。')
.p('插入、刪除、旋轉時要保持這個值正確。kernel 的 augmented rbtree 讓使用者用巨集宣告「怎麼從子節點算出自己的值」，旋轉時自動呼叫。這是第 2 章看過的手法，這裡一次維護三個值：')
.code({ file: F, fn: 'RB_DECLARE_CALLBACKS(static, min_vruntime_cb,', end: 'RB_AUG(slice, max_slice, max));', title: 'fair.c：三個子樹摘要', focus: {
    mv: 'RB_AUG(vruntime, min_vruntime, __min_vruntime),', ms: 'RB_AUG(slice, min_slice, min),', xs: 'RB_AUG(slice, max_slice, max));' } })
.code({ file: F, fn: 'static void __enqueue_entity(struct cfs_rq *cfs_rq, struct sched_entity *se)', from: 'sum_w_vruntime_add(cfs_rq, se);', to: '__entity_less, &min_vruntime_cb);', title: '__enqueue_entity()（節錄）', focus: {
    sum: 'sum_w_vruntime_add(cfs_rq, se);', init: 'se->min_vruntime = se->vruntime;', add: 'rb_add_augmented_cached(&se->run_node, &cfs_rq->tasks_timeline,' } })
.p('<code>min_slice</code> 和 <code>max_slice</code> 給第 4 回用。')
.conclude('<b>手法：在樹節點上存「子樹的摘要」，把範圍查詢變成剪枝。</b>',
  { proof: '<code>verify/run.sh ch06-pick-b1</code>：每個節點的 <code>min_vruntime</code> 等於子樹最小值，輸出 <code>1</code>。' })

.section('沿著樹往下走一次就找到', {
  goal: '在 O(log n) 內找到合格者中 deadline 最早的。',
  problem: '有了排序鍵和子樹最小值。在每個節點上，應該往左、停下、還是往右？' })
.p('答案是固定的優先順序：左子樹有合格者就往左（左邊 deadline 更早）。否則看自己合格不合格。都不行才往右。')
.code({ file: F, fn: 'static struct sched_entity *pick_eevdf(struct cfs_rq *cfs_rq, bool protect)', from: '/* Pick the leftmost entity if it\'s eligible */', to: 'best = curr;', title: 'pick_eevdf()（節錄：搜尋）', focus: {
    first: { has: 'if (se && entity_eligible(cfs_rq, se)) {', refs: ['tree-c'] }, left: { has: 'if (left && vruntime_eligible(cfs_rq,', refs: ['tree-c'] }, self: { has: 'if (entity_eligible(cfs_rq, se)) {', refs: ['tree-b'] }, right: { has: 'node = node->rb_right;', refs: ['tree-a'] }, curr: 'if (!best || (curr && entity_before(curr, best)))' } })
.p('用一棵<b>假想</b>的樹來走：數字取自一次實測，但假設三個 task 都在樹裡、沒有人正在跑。<code>V = 3.352</code>（時間以第一次快照的最小值為 0，單位 ms）：')
.p('看左邊的 <code>hog-c</code> 為什麼不用走進去。子樹最小值能跳過整棵子樹的原理在 Ch2 第 3 回。')
.fig(TREE)
.p('<code>hog-c</code> 到期最早，但它的子樹最小值已經大於 V，所以整棵跳過。根 <code>hog-b</code> 合格，就挑它，右邊不用看。真實的那一次走得更短，見下一節。接著看上面程式碼的結尾。')
.p('最後一行很重要：<b>正在跑的 <code>curr</code> 不在樹裡</b>。樹上找到最佳者後，要跟 <code>curr</code> 比一次。函式開頭把不合格的 <code>curr</code> 設成 <code>NULL</code>，讓它不參加。')
.aside('<p>只有一個 task 時（<code>h_nr_queued == 1</code>），函式直接回傳它，連合格檢查都省掉。</p>', { kind: 'deep' })
.conclude('<b>手法：讓一棵樹同時回答兩個條件</b>：一個用排序，一個用子樹摘要。',
  { proof: 'GDB 快照 40 次，逐次用「合格者中 deadline 最小」重算，40 次都與 kernel 挑的 task 相同。' })

.section('把剛挑中的 task 從樹上拿下來', {
  goal: '正在跑的 task 不在樹裡，換下來再放回去。',
  problem: '正在跑的 task 的 vruntime 一直在變。留在樹上，每次更新都要動累加器和子樹摘要。' })
.p('換人的順序是固定的：<b>先挑好下一個，再把舊的放回樹，最後把新的拿下來</b>。所以挑選的當下，<code>curr</code> 還在樹外。', { cite: [['kernel/sched/core.c', 'p = pick_task_fair(rq, rf);'], ['kernel/sched/sched.h', 'prev->sched_class->put_prev_task(rq, prev, next);']] })
.code({ file: F, fn: 'static void put_prev_task_fair(struct rq *rq, struct task_struct *prev, struct task_struct *next)', from: '/* Put \'current\' back into the tree. */', to: '__enqueue_entity(cfs_rq, se);', title: 'put_prev_task_fair()（節錄：放回去）', focus: { e: '__enqueue_entity(cfs_rq, se);', n: 'cfs_rq->curr = NULL;' } })
.code({ file: F, fn: 'static void set_next_task_fair(struct rq *rq, struct task_struct *p, enum snt_e type)', from: 'clear_buddies(cfs_rq, se);', to: '__dequeue_entity(cfs_rq, se);', title: 'set_next_task_fair()（節錄：拿下來）', focus: { d: '__dequeue_entity(cfs_rq, se);' } })
.p('所以讀 <code>cfs_rq</code> 時要分清楚：<code>on_rq == 1</code> 只代表「算在 runqueue 上」，不代表在樹裡。<code>curr</code> 的節點就在樹外。')
.p('回到上一節借用數字的那一次（第 5 次快照），真實的過程是這樣：')
.fig({ type: 'table', id: 'real', cols: ['順序', '發生什麼', '樹上的 hog'], rows: [
    { cells: ['1 看 curr', '<code>hog-c</code> 剛跑完，v = 3.42 &gt; V = 3.35，不合格，退出', 'b、a'] },
    { cells: ['2 看最左', '<code>hog-b</code> 合格，直接挑中，沒有進搜尋迴圈', 'b、a'], cls: 'hot' },
    { cells: ['3 放回', '<code>hog-c</code> 放回樹裡', 'c、b、a'] },
    { cells: ['4 拿下來', '<code>hog-b</code> 成為新的 <code>curr</code>', 'c、a'] } ],
  caption: 'GDB 停在第 3 步之後、第 4 步之前；前兩步的樹是由前後兩次快照推回去的。另外開機一次，直接停在挑選的入口看了 40 次：curr 都不在樹裡，樹上只有另外兩個（<code>apps/ch06-lab/entry.sh</code>）。' })
.p('下面是另一次挑選，當時 <code>hog-c</code> 正在跑。看少算它一個，V 會差多少：')
.fig(OUT)
.p('所以 <code>vruntime_eligible()</code> 和 <code>avg_vruntime()</code> 都先取樹上的累加值，再把 <code>curr</code> 加進去。')
.aside('<p>看程式還會遇到 <code>cfs_rq-&gt;h_curr</code>。它是每一層 cgroup 的「目前 entity」，供記帳用；<code>rq-&gt;cfs.curr</code> 則是正在跑的 task entity。</p>', { kind: 'deep' })
.conclude('改這裡時守的不變量：<b>樹 + <code>curr</code> = 全部可挑的 entity</b>，漏掉任何一邊都會算錯 V。',
  { proof: '原始碼：<code>ineligible_vruntime()</code> 上方的推導寫明 <code>curr</code> 不在 <code>sum_weight</code> 裡；<code>verify/run.sh ch06-pick-b1</code> 第三行輸出 <code>1</code>。', cite: [F, 'When v_j happens to be curr, then'] })

.section('讓目前的 task 把這次的份跑完', {
  goal: '目前的 task 不會一被更早的 deadline 追過就被換掉。',
  problem: '每次喚醒都重新挑，兩個 task 的 deadline 很接近時會來回切換。切換後 cache、TLB 要重新暖。需要一段保護期。' })
.p('挑中時設一條界線 <code>vprot</code>（長短由 <code>RUN_TO_PARITY</code> 功能決定）。vruntime 還沒到界線、而且仍合格，<code>pick_eevdf()</code> 直接回傳 <code>curr</code>。有一個例外排在它前面，第 4 回講：')
.code({ file: F, fn: 'static struct sched_entity *pick_eevdf(struct cfs_rq *cfs_rq, bool protect)', from: 'if (curr && (!curr->on_rq || !entity_eligible(cfs_rq, curr)))', to: 'return curr;', toNear: 1160, title: 'pick_eevdf()（節錄：保護期）', focus: { drop: 'curr = NULL;', p: 'if (curr && protect && protect_slice(curr))' } })
.code({ file: F, fn: 'static inline void set_protect_slice(struct cfs_rq *cfs_rq, struct sched_entity *se)', from: 'u64 slice = normalized_sysctl_sched_base_slice;', to: 'se->vprot = vprot;', title: 'set_protect_slice()（節錄）', focus: { d: 'u64 vprot = se->deadline;', min: 'slice = cfs_rq_min_slice(cfs_rq);', sh: 'if (slice != se->slice) {' } })
.p('大家 slice 相同時，<code>vprot</code> 就是自己的 <code>deadline</code>。樹上有人要求更短的 slice，保護期縮短（第 4 回）。')
.conclude('<b>手法：用一段可預期的保護期換掉抖動。</b>',
  { proof: '開機後 <code>cat /sys/kernel/debug/sched/features</code> 列出 <code>RUN_TO_PARITY</code>。', cite: [F, 'vprot = min_vruntime(vprot, se->vruntime + calc_delta_fair(slice, se));'] })

.section('超支的部分記在帳上，下次少跑', {
  goal: '看懂實際跑的時間為什麼常常比 slice 長，以及多跑的怎麼還。',
  problem: '保護期走完的那一刻，CPU 正在跑 task 的程式，不是排程器。誰來發現時間到了？晚發現的那一段算誰的？' })
.p('這台機器上 <code>HRTICK</code> 功能是關的，沒有準時的鬧鐘。slice 用完要等下一次記帳才被發現，通常是下一個 tick（HZ=250，每 4 ms）。快照裡相鄰兩次挑選多數相隔約 2.5 到 4 ms（39 次裡有 32 次，全部在 1.56 到 7.78 ms 之間），都超過 1.4 ms 的 slice。這是挑選的間隔，不是某個 task 連續跑的時間。')
.p('看其中一次：<code>hog-b</code> 被挑中時，這次的份只剩 1.26 ms，它實際跑了多久？')
.fig(LATE)
.p('多跑的 2.45 ms 沒有消失：<code>hog-b</code> 的 <code>vruntime</code> 被推到 V 的右邊很遠，要等 V 追上來才合格。快照裡它隔了約 38 ms 才再被挑中。')
.aside('<p><code>HRTICK</code> 預設值由 <code>CONFIG_HRTIMER_REARM_DEFERRED</code> 決定；arm64 的 <code>B1</code> 沒有它。長期比例不受影響：超支的部分反映在 <code>vruntime</code> 上，下次自然少跑。</p>', { kind: 'deep' })
.conclude('<b>手法：不準時停下也可以，超支用帳本追回。</b>',
  { proof: '開機後 <code>cat /sys/kernel/debug/sched/features</code> 列出 <code>NO_HRTICK</code>。', cite: ['kernel/sched/features.h', 'SCHED_FEAT(HRTICK, false)'] })

.section('讓跑太久的 task 被請下來', {
  goal: '目前的 task 用完要求或失去保護時，系統立起重排旗標。',
  problem: '挑選只在 schedule() 時發生。一個不睡覺的 task，誰來發現它該讓了？' })
.p('每個 tick（和其他需要最新帳的時刻）呼叫 <code>update_curr()</code>：加 vruntime、必要時發新 deadline，再判斷要不要重排：')
.code({ file: F, fn: 'static void update_curr(struct cfs_rq *cfs_rq)', from: 'curr->vruntime += calc_delta_fair(delta_exec, curr);', to: 'resched_curr_lazy(rq);', title: 'update_curr()（節錄）', focus: { v: 'curr->vruntime += calc_delta_fair(delta_exec, curr);', dl: 'resched = update_deadline(cfs_rq, curr);', srv: 'dl_server_update(&rq->fair_server, delta_exec);', one: 'if (cfs_rq->h_nr_queued == 1)', go: 'if (resched || !protect_slice(curr)) {' } })
.p('兩個條件任一成立就要求：這張到期日走完了（<code>resched</code>），或保護期過了。只有一個 task 時直接返回，沒人可換。這裡只立旗標，挑誰由下一次 <code>pick_eevdf()</code> 決定，挑到自己也可以。')
.p('所以快照裡有些挑選挑中的還是原來那個（<code>SNT_REPICK</code>）：旗標起了，重挑的結果沒變。')
.conclude('<b>手法：記帳和「該不該換」放在同一個點更新，挑選另外做。</b>',
  { proof: '40 次快照中有多次挑中原本的 <code>curr</code>（例如第 4 次挑 <code>hog-c</code>，它仍合格且 deadline 最早）。', cite: [F, 'if (resched || !protect_slice(curr)) {'] })

.verify('<p><code>verify/run.sh ch06-pick-b1</code> 在第一次樹上加上 curr 至少有 3 個 entity 的挑選停下：</p>' +
  '<pre>ch06 rbtree in-order is sorted by deadline: 1\nch06 every node: min_vruntime == min of its subtree: 1\nch06 sum_weight == sum of tree entity weights (curr not counted): 1</pre>' +
  '<p><code>apps/ch06-lab/pick.json</code> 記錄的 40 次快照裡，第 5、16、28 次，把 <code>curr</code> 也算進來時，deadline 最早的 task 不合格，所以沒被挑中。第 5、28 次它就是 <code>curr</code>，函式開頭就退出；第 16 次它在樹上，由搜尋迴圈跳過。給你一棵樹和 V，能手算出挑誰，就達到總目標。逐步畫面：<a href="../../codeviz/06-scheduler/eevdf.html">圖解頁</a>。</p>')
.next('現在只考慮三個永遠在跑的 task。真實的 task 會睡覺和醒來。下回看帳怎麼保存。')
.emit();
