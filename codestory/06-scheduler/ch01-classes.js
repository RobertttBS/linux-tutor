'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const CORE = 'kernel/sched/core.c', H = 'kernel/sched/sched.h', RT = 'kernel/sched/rt.c', DL = 'kernel/sched/deadline.c';
const LDS = 'include/asm-generic/vmlinux.lds.h';

P.chapter({ series: __dirname + '/series.json', n: 1 })
.section('把不同的需求分開處理', {
  goal: '每一種排程需求有自己的資料結構和挑選規則，彼此不用比大小。',
  problem: '課本一次只講一種演算法：RR、priority、MLFQ。真實系統裡，音訊要在期限內跑到，編譯只要分得公平，沒事做時要有人讓 CPU 睡覺。一條公式很難同時滿足。我們需要什麼介面，讓多套演算法共存？' })
.p('Linux 的答案是 <code>struct sched_class</code>：一張函式指標表。每一類排程器實作自己的 <code>enqueue_task</code>、<code>dequeue_task</code>、<code>pick_task</code>、<code>task_tick</code>。kernel 程式只透過這張表呼叫。fair class（一般行程用的那一類）的表長這樣：')
.code({ file: 'kernel/sched/fair.c', fn: 'DEFINE_SCHED_CLASS(fair) = {', from: 'DEFINE_SCHED_CLASS(fair) = {', to: '.task_tick		= task_tick_fair,', title: 'fair_sched_class（節錄）', focus: {
    enq: '.enqueue_task		= enqueue_task_fair,', pick: '.pick_task		= pick_task_fair,', tick: '.task_tick		= task_tick_fair,' } })
.p('一共有六個類別。每個 task 有一個 <code>p-&gt;sched_class</code> 指向其中一個，換 policy（<code>sched_setscheduler()</code>）就是換這個指標。')
.fig({ type: 'table', id: 'cls', cols: ['順序', 'class', '誰在用', '怎麼挑'], rows: [
    { id: 'c-stop', cells: ['1', 'stop', 'kernel 自己的 per-CPU migration thread', '只有一個 task'] },
    { id: 'c-dl', cells: ['2', 'deadline', '<code>SCHED_DEADLINE</code>', '絕對期限最早者（EDF）'] },
    { id: 'c-rt', cells: ['3', 'rt', '<code>SCHED_FIFO</code>、<code>SCHED_RR</code>', '優先權最高的那條串列的第一個'] },
    { id: 'c-fair', cells: ['4', 'fair', '<code>SCHED_NORMAL</code>、<code>BATCH</code>、<code>IDLE</code>', 'EEVDF（第 2、3 回）'], cls: 'hot' },
    { id: 'c-ext', cells: ['5', 'ext', 'BPF 排程器（第 6 回）', '由 BPF 程式決定'] },
    { id: 'c-idle', cells: ['6', 'idle', '每顆 CPU 的 idle task', '永遠是它'] } ] })
.aside('<p><code>SCHED_IDLE</code> policy 跟 idle class 是兩回事。前者是 fair class 裡權重很小的 task，仍會跑。後者是沒有任何 task 可跑時的佔位者。</p>', { kind: 'warn' })
.conclude('<b>手法：用一張函式指標表當外掛介面</b>，新的排程策略不用改排程主迴圈。',
  { proof: '7.4 有 <code>DEFINE_SCHED_CLASS</code> 定義的 stop、dl、rt、fair、ext、idle 六個類別；<code>B1</code> 沒有開 ext，vmlinux 裡剩五個。', cite: [[H, '#define DEFINE_SCHED_CLASS(name)']] })

.section('讓優先序就是記憶體位址順序', {
  goal: '走訪類別和比較高低都不需要另外的清單或優先權欄位。',
  problem: '有了六張表，還要決定誰在前面。可以放一個陣列或串列，但每次挑 task 都要走它，而且喚醒時常要問「這個類別比那個高嗎」。有沒有不花任何資料的做法？' })
.p('<code>DEFINE_SCHED_CLASS(x)</code> 把每張表放進自己專屬的 linker section。linker script 依固定順序把這些 section 接起來：')
.code({ file: LDS, fn: '#define SCHED_DATA', end: '__sched_class_lowest = .;', title: 'vmlinux.lds.h：SCHED_DATA', focus: {
    hi: '__sched_class_highest = .;', st: '*(__stop_sched_class)', fr: '*(__fair_sched_class)', lo: '__sched_class_lowest = .;' } })
.p('<code>*(__stop_sched_class)</code> 是 linker script 語法：把所有目的檔裡名叫這個的 section 放在目前位置。它不是指標也不是乘號。結果是六張表在記憶體中相鄰，位址低的優先權高。於是：')
.code({ file: H, fn: '#define for_class_range(class, _from, _to)', end: '#define sched_class_above(_a, _b)', title: 'sched.h：走訪與比較', focus: {
    walk: 'for (class = (_from); class < (_to); class++)', above: '#define sched_class_above(_a, _b)	((_a) < (_b))' } })
.fig({ type: 'memory', id: 'sec', title: '.rodata 裡的六張表', regions: [
    { id: 'm-stop', label: 'stop', w: 2, cls: 'meta' }, { id: 'm-dl', label: 'dl', w: 2, cls: 'meta' }, { id: 'm-rt', label: 'rt', w: 2, cls: 'meta' },
    { id: 'm-fair', label: 'fair', w: 2, cls: 'hot' }, { id: 'm-ext', label: 'ext', w: 2, cls: 'dim' }, { id: 'm-idle', label: 'idle', w: 2 } ],
  ptrs: [ { id: 'p-hi', label: 'highest', at: 'm-stop' }, { id: 'p-lo', label: 'lowest', at: 'm-idle:end' } ],
  caption: '低位址在左。class++ 就是往右走一格，a < b 就是 a 比較優先。B1 沒有 ext 那一格。' })
.conclude('比較優先權是<b>一次指標比較</b>，走訪是指標加一。<b>手法：讓 linker 幫你排表。</b>',
  { proof: 'GDB（<code>verify/run.sh ch06-class-b1</code>）：位址由小到大是 <code>stop &lt; dl &lt; rt &lt; fair &lt; idle</code>。' })

.section('挑下一個時，通常不必問六次', {
  goal: '全部都是一般 task 的常見情況，直接進 fair class。',
  problem: '照順序問：stop 有人嗎、deadline 有人嗎、rt 有人嗎。多數機器多數時間這三個都是空的，而挑 task 是很熱的路徑。怎麼省掉，又不讓高優先權 task 漏掉？' })
.p('<code>__pick_next_task()</code> 先檢查一個捷徑：runqueue 上的 task 總數等於 fair class 的 task 數，就代表沒有別類的人。')
.code({ file: CORE, fn: '__pick_next_task(struct rq *rq, struct rq_flags *rf)', from: 'rq->dl_server = NULL;', to: 'BUG(); /* The idle class', title: '__pick_next_task()', focus: {
    scx: { has: 'if (scx_enabled())', refs: ['f-ext'] }, cond: { has: 'rq->nr_running == rq->cfs.h_nr_queued)) {', refs: ['f-cond'] }, fair: { has: 'p = pick_task_fair(rq, rf);', refs: ['f-fast'] }, loop: { has: 'for_each_active_class(class) {', refs: ['f-loop'] }, call: { has: 'p = class->pick_task(rq, rf);', refs: ['f-loop'] } } })
.p('捷徑的條件不成立時，就由上往下逐類問。看下圖問到哪一類停下來：<code>R</code> 是 RT task，<code>a</code>、<code>b</code>、<code>c</code> 是一般 task。')
.fig({ type: 'tree', id: 'ask',
  title: '由上往下問，第一個有人的類別就給答案',
  alt: '一顆 CPU 的 runqueue 裡有五個類別，由上到下是 stop、dl、rt、fair、idle。stop 和 dl 沒有人，rt 有 R，所以選 R；fair 有 a、b、c 三個 task，但不會被問到',
  width: 390, height: 408,
  legend: 'B1 沒有 ext。只畫逐類詢問的路；全是一般 task 時走捷徑，見下一張圖。隊伍的真正形狀不同：rt 是陣列加串列，fair 是樹。',
  items: {
    rq: { shape: 'box', x: 195, y: 214, w: 378, h: 376 },
    t: { shape: 'text', x: 18, y: 42, label: '一顆 CPU 的 runqueue', anchor: 'start', size: 15 },
    t2: { shape: 'text', x: 268, y: 42, label: '各自的隊伍', size: 15 },
    stop: { shape: 'box', x: 68, y: 82, w: 92, h: 38, label: 'stop' },
    dl: { shape: 'box', x: 68, y: 156, w: 92, h: 38, label: 'dl' },
    rt: { shape: 'box', x: 68, y: 230, w: 92, h: 38, label: 'rt', tone: 'ok' },
    fair: { shape: 'box', x: 68, y: 304, w: 92, h: 38, label: 'fair', tone: 'mute' },
    idle: { shape: 'box', x: 68, y: 370, w: 92, h: 38, label: 'idle', tone: 'mute' },
    e1: { shape: 'box', x: 268, y: 82, w: 48, h: 38, label: '空', tone: 'mute' },
    e2: { shape: 'box', x: 268, y: 156, w: 48, h: 38, label: '空', tone: 'mute' },
    R: { shape: 'box', x: 268, y: 230, w: 48, h: 38, label: 'R', tone: 'ok' },
    a: { shape: 'box', x: 208, y: 304, w: 48, h: 38, label: 'a' },
    b: { shape: 'box', x: 268, y: 304, w: 48, h: 38, label: 'b' },
    c: { shape: 'box', x: 328, y: 304, w: 48, h: 38, label: 'c' },
    it: { shape: 'box', x: 268, y: 370, w: 108, h: 38, label: 'idle task' },
    no: { shape: 'text', x: 22, y: 267, label: '↓ 這次不會問到', anchor: 'start', size: 15 } },
  edges: { 'stop-dl': { from: 'stop', to: 'dl', label: '沒人，問下一個' }, 'dl-rt': { from: 'dl', to: 'rt', label: '沒人，問下一個' }, 'rt-R': { from: 'rt', to: 'R', label: '有人，就是它' } },
  hot: ['rt', 'R'] })
.p('一般 task 排得再多，這次也是 <code>R</code> 先跑：類別之間不比較 task，只看誰先被問到。下一張圖講什麼時候可以不用逐類問。')
.fig({ type: 'flow', id: 'fp', nodes: [
    { id: 'f-start', label: '__schedule()', kind: 'code', col: 0, row: 0 },
    { id: 'f-ext', label: 'BPF 排程器在跑？', kind: 'note', col: 0, row: 1 },
    { id: 'f-cond', label: '可走捷徑？', sub: '全是 fair', kind: 'note', col: 0, row: 2 },
    { id: 'f-fast', label: 'pick_task_fair', kind: 'ok', col: 0, row: 3 },
    { id: 'f-loop', label: '逐類呼叫 pick_task', sub: 'stop → dl → rt → …', kind: 'code', col: 1, row: 2 } ],
  edges: [ { from: 'f-start', to: 'f-ext', kind: 'call' }, { from: 'f-ext', to: 'f-cond', kind: 'call', label: '否' }, { from: 'f-ext', to: 'f-loop', kind: 'call', label: '是', route: 'hv' }, { from: 'f-cond', to: 'f-fast', kind: 'call', label: '是' }, { from: 'f-cond', to: 'f-loop', kind: 'call', label: '否' } ],
  caption: '「全是 fair」之外，還要求上一個 task 的類別不高於 fair。' })
.p('快速路徑還有一個條件：上一個 task 的類別不能比 fair 高。從 RT task 換下來時要走完整迴圈，因為迴圈前的 <code>prev_balance()</code> 會讓較高的類別有機會從別顆 CPU 拉工作過來。')
.p('程式裡的 <code>rq-&gt;donor</code> 是提供排程身分的 task。沒有開 proxy execution 時（<code>B1</code> 沒開），它就是 <code>rq-&gt;curr</code>。本章把兩者當成同一個，差別在 Ch7 第 1 回。', { cite: [H, 'struct task_struct __rcu	*donor;  /* Scheduling context */'] })
.p('迴圈最後的 <code>BUG()</code> 表達一個不變量：<b>idle class 一定回傳得出 task</b>。挑完以後，<code>put_prev_set_next_task()</code> 讓舊類別收尾、新類別就位。')
.aside('<p><code>pick_task</code> 可能回傳 <code>RETRY_TASK</code>。fair class 在發現自己沒 task 時會去別顆 CPU 拉（newidle balance），過程中要放掉 runqueue lock；期間若出現更高類別的 task，就得從頭挑一次。改排程程式時記住：<b>放過鎖，之前讀到的狀態就要重讀</b>。</p>', { kind: 'deep', })
.conclude('<b>手法：為常見情況開快速路徑，用一個便宜且保守的條件保護它。</b>',
  { proof: '原始碼的條件是 <code>likely(!sched_class_above(rq-&gt;donor-&gt;sched_class, &amp;fair_sched_class) &amp;&amp; rq-&gt;nr_running == rq-&gt;cfs.h_nr_queued)</code>。', cite: [CORE, 'we know that if all tasks are in the fair class we can'] })

.section('讓即時 task 用固定時間找到下一個', {
  goal: 'RT class 不論有多少 task，挑選成本都一樣。',
  problem: 'RT 有 99 個優先權（1–99）。每次要找最高的那個。用排序樹是 O(log n)，但 RT 的規則很單純：同優先權就照排隊順序。' })
.p('RT runqueue 是「每個優先權一條串列」加一張 bitmap。bit 為 1 代表那條串列不是空的：')
.code({ file: H, fn: 'struct rt_prio_array {', focus: { bm: { has: 'DECLARE_BITMAP(bitmap', refs: ['rtq-b49'] }, q: { has: 'struct list_head queue[MAX_RT_PRIO];', refs: ['rtq-q49'] } } })
.code({ file: RT, fn: 'static struct sched_rt_entity *pick_next_rt_entity(struct rt_rq *rt_rq)', from: 'idx = sched_find_first_bit(array->bitmap);', to: 'return next;', focus: {
    bit: { has: 'idx = sched_find_first_bit(array->bitmap);', refs: ['rtq-b49'] }, first: { has: 'next = list_entry(queue->next', refs: ['rtq-R1'] } } })
.p('內部索引越小越優先。看下圖：由上往下找第一個 1，再往右拿第一個 task。')
.fig({ type: 'tree', id: 'rtq',
  title: '找到第一個 1，拿那條串列的第一個',
  alt: '四列，索引 0、49、89、98。索引 0 和 98 的 bit 是 0，串列是空的。索引 49 的 bit 是 1，串列上有 R1、R2。索引 89 的 bit 是 1，串列上有 R3。第一個 1 是索引 49，所以下一個跑 R1',
  width: 390, height: 352,
  legend: '只畫 100 條中的 4 條，⋮ 是省略的，那些 bit 都是 0。索引 = 99 − 使用者設的優先權，所以 49 是優先權 50，89 是優先權 10。',
  items: {
    h1: { shape: 'text', x: 34, y: 18, label: 'bitmap', size: 15 },
    h2: { shape: 'text', x: 138, y: 18, label: '串列', size: 15 },
    h3: { shape: 'text', x: 288, y: 18, label: '排隊的 task', size: 15 },
    b0: { shape: 'box', x: 34, y: 54, w: 40, h: 38, label: '0', tone: 'mute' },
    q0: { shape: 'box', x: 138, y: 54, w: 96, h: 38, label: 'queue[0]', tone: 'mute' },
    n0: { shape: 'text', x: 240, y: 54, label: '空', size: 15 },
    d1: { shape: 'text', x: 34, y: 92, label: '⋮' }, g1: { shape: 'text', x: 138, y: 92, label: '⋮' },
    b49: { shape: 'box', x: 34, y: 142, w: 40, h: 38, label: '1', tone: 'ok' },
    q49: { shape: 'box', x: 138, y: 142, w: 96, h: 38, label: 'queue[49]', tone: 'ok' },
    R1: { shape: 'box', x: 240, y: 142, w: 48, h: 38, label: 'R1', tone: 'ok' },
    R2: { shape: 'box', x: 336, y: 142, w: 48, h: 38, label: 'R2' },
    f: { shape: 'text', x: 8, y: 176, label: '第一個 1', anchor: 'start', size: 15 },
    nx: { shape: 'text', x: 240, y: 108, label: '下一個跑', size: 15 },
    d2: { shape: 'text', x: 34, y: 204, label: '⋮' }, g2: { shape: 'text', x: 138, y: 204, label: '⋮' },
    b89: { shape: 'box', x: 34, y: 242, w: 40, h: 38, label: '1' },
    q89: { shape: 'box', x: 138, y: 242, w: 96, h: 38, label: 'queue[89]' },
    R3: { shape: 'box', x: 240, y: 242, w: 48, h: 38, label: 'R3' },
    d3: { shape: 'text', x: 34, y: 282, label: '⋮' }, g3: { shape: 'text', x: 138, y: 282, label: '⋮' },
    b98: { shape: 'box', x: 34, y: 322, w: 40, h: 38, label: '0', tone: 'mute' },
    q98: { shape: 'box', x: 138, y: 322, w: 96, h: 38, label: 'queue[98]', tone: 'mute' },
    n98: { shape: 'text', x: 240, y: 322, label: '空', size: 15 } },
  edges: { 'b49-q49': { from: 'b49', to: 'q49' }, 'q49-R1': { from: 'q49', to: 'R1' }, 'R1-R2': { from: 'R1', to: 'R2' }, 'q89-R3': { from: 'q89', to: 'R3' } },
  hot: ['b49', 'q49', 'R1'] })
.p('找第一個 1 是固定的幾次指令，後面排了幾個 task 都不影響。索引 49 還有人時，輪不到 <code>R3</code>。')
.p('時間片規則也簡單。<code>SCHED_FIFO</code> 沒有時間片：自己睡覺、讓出，或被更高的搶走才停。<code>SCHED_RR</code> 多了時間片，用完就排到同優先權的隊尾：')
.code({ file: RT, fn: 'static void task_tick_rt(struct rq *rq, struct task_struct *p, int queued)', from: 'if (p->policy != SCHED_RR)', to: 'resched_curr(rq);', title: 'task_tick_rt()（節錄）', focus: { fifo: 'if (p->policy != SCHED_RR)', req: 'requeue_task_rt(rq, p, 0);' } })
.p('回到上一張圖：<code>R1</code> 是 <code>SCHED_RR</code> 時，用完時間片就移到 <code>R2</code> 後面，下一個跑 <code>R2</code>。<code>R3</code> 仍然輪不到。')
.aside('<p>deadline class 用另一套：每個 task 宣告 runtime、deadline、period 三個數字，kernel 依絕對期限最早者執行（EDF），並用 CBS 限制每個週期只能用 runtime 那麼久。加入前要通過頻寬檢查，超過就回 <code>-EBUSY</code>。這是三類裡唯一有「保證」的：承諾得起才收。</p>', { kind: 'note' })
.conclude('<b>手法：鍵的範圍小而固定時，用 bitmap 加陣列，比排序結構省。</b>',
  { proof: '<code>MAX_RT_PRIO</code> 是 100，<code>sched_find_first_bit()</code> 掃的是固定長度的 bitmap。', cite: ['include/linux/sched/prio.h', '#define MAX_RT_PRIO'] })

.section('高類別醒來時立刻要求換人', {
  goal: '一個 RT task 被喚醒，目前的 fair task 馬上收到「該換了」。',
  problem: '挑選順序只在呼叫 <code>schedule()</code> 時有用。目前的 task 如果一直跑，誰叫它停？' })
.p('喚醒路徑把 task 放上 runqueue 後呼叫 <code>wakeup_preempt()</code>。它比的是類別：')
.code({ file: CORE, fn: 'void wakeup_preempt(struct rq *rq, struct task_struct *p, int flags)', from: 'if (p->sched_class == rq->next_class) {', to: 'rq->next_class = p->sched_class;', title: 'wakeup_preempt()（節錄）', focus: {
    same: 'rq->next_class->wakeup_preempt(rq, p, flags);', higher: 'sched_class_above(p->sched_class, rq->next_class)', now: 'resched_curr(rq);' } })
.p('同類別：交給該類自己判斷（fair 的判斷在第 4 回）。更高類別：直接 <code>resched_curr()</code>，立起「立即重排」旗標，對方在別顆 CPU 就送 IPI（處理器間中斷）。更低類別：什麼都不做。<code>rq-&gt;next_class</code> 記住目前已知最高的類別，避免重複要求。旗標立起之後何時生效，是第 5 回。')
.conclude('類別之間沒有公平可言：<b>高類別有 task 就先跑</b>。所以一個不睡覺的 <code>SCHED_FIFO</code> 迴圈能佔住 CPU，kernel 另外用保底機制擋住（第 6 回）。',
  { proof: '<code>apps/ch06-lab/starve.c</code>：FIFO 迴圈和一般迴圈綁同一顆 CPU，一般迴圈只拿到 5.5%。' })

.section('認清每個類別都在同一把鎖下工作', {
  goal: '改任何一個排程類別時，知道呼叫者已經替你拿了什麼鎖、切換路徑怎麼把它們串起來。',
  problem: '函式指標表很好外掛，但 runqueue 是多顆 CPU 共同讀寫的資料。每個 callback 能假設什麼？' })
.p('<code>__schedule()</code> 先拿目前 CPU 的 runqueue lock（<code>rq_lock</code>），之後整段挑選和切換都在鎖裡，中斷關著。要睡覺的 task 先移出，再挑下一個：')
.code({ file: CORE, fn: 'static void __sched notrace __schedule(int sched_mode)', from: '} else if (!preempt && prev_state) {', to: 'next = pick_next_task(rq, &rf);', title: '__schedule()（節錄）', focus: { b: { has: 'try_to_block_task(rq, prev, &prev_state,', refs: ['s-b'] }, p: { has: 'next = pick_next_task(rq, &rf);', refs: ['s-p'] } } })
.fig({ type: 'chain', id: 's', items: [
    { id: 's-l', fn: 'rq_lock()', depth: 0, note: '關中斷、拿 runqueue lock' },
    { id: 's-b', fn: 'try_to_block_task()', depth: 0, note: '要睡就 dequeue' },
    { id: 's-p', fn: 'pick_next_task()', depth: 0, note: '各類別的 pick_task', cls: 'hot' },
    { id: 's-c', fn: 'context_switch()', depth: 0, note: '鎖交給下一個 task 放' } ] })
.p('注意 <code>preempt</code> 這個參數：被搶佔時（<code>SM_PREEMPT</code>）即使 <code>__state</code> 不是 0 也不移出。task 可能剛把自己標成睡眠、還沒檢查條件就被搶走。')
.aside('<p>寫類別 callback 時的規則：<code>enqueue_task</code>、<code>dequeue_task</code>、<code>pick_task</code> 進來時 rq lock 已經拿著，不能睡眠。要碰別顆 CPU 的 rq，得照固定順序拿兩把鎖。<code>lockdep_assert_rq_held()</code> 是檢查手段，開 <code>CONFIG_LOCKDEP</code> 的 build 會抓到。</p>', { kind: 'warn' })
.p('例外是喚醒時選 CPU（<code>select_task_rq</code>）：那時只拿著 <code>p-&gt;pi_lock</code>，還沒拿任何 rq 鎖（Ch7 第 3 回）。每個 callback 進來時有哪把鎖，寫在 <code>struct sched_class</code> 的註解裡。', { cite: [H, 'select_task_rq: p->pi_lock'] })
.conclude('<b>手法：用一把 per-CPU 鎖保護挑選和切換</b>，這段路上每個類別不必自己同步。',
  { proof: '<code>__resched_curr()</code> 開頭是 <code>lockdep_assert_rq_held(rq);</code>。', cite: [[CORE, 'rq_lock(rq, &rf);', 7300], [CORE, 'lockdep_assert_rq_held(rq);', 1229]] })

.verify('<p><code>verify/run.sh ch06-class-b1</code> 在第一次 <code>kernel_execve</code> 停下：</p>' +
  '<pre>ch06 sched_class by address: stop &lt; dl &lt; rt &lt; fair &lt; idle\nch06 highest is stop: 1, lowest is after idle: 1</pre>' +
  '<p>對照總目標：順序來自 linker 的排列；fair 的快速路徑看 <code>nr_running</code>；更高類別的喚醒直接要求重排。在自己的系統上用 <code>chrt -p &lt;pid&gt;</code> 看一個行程在哪一類。</p>')
.next('一般 task 全在 fair class 裡。三個 nice 值不同的行程要怎麼分一顆 CPU？下回先把帳本建起來。')
.emit();
