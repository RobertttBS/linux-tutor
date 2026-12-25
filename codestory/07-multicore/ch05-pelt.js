'use strict';
const { P, series, r, CORE, FAIR } = require('./common.js');
const PELT = 'kernel/sched/pelt.c';

P.chapter({ series, n: 5 })
.recall('上回說到：挑 CPU 和比較兩顆時用的是 <code>cpu_load()</code>，它回傳 <code>cfs_rq</code> 上的 <code>load_avg</code>。這一回看這個數字怎麼算。')

.section('用歷史比例代替隊伍長度', {
  goal: '每個排程實體和每條 cfs_rq 都帶著一組反映近期行為的數字。',
  problem: '課本的 load balance 比 ready queue 長度。一個一直算的 task 和一個偶爾醒來一下的 task，在隊伍裡都算 1。更糟的是：某個瞬間隊伍是空的，不代表那顆 CPU 閒，可能只是它的 task 剛好在等 I/O。' })
.p('數字放在 <code>struct sched_avg</code>，<code>sched_entity</code> 和 <code>cfs_rq</code> 各嵌一份：')
.code({ file: 'include/linux/sched.h', fn: 'struct sched_avg {', focus: { t: 'u64				last_update_time;', ls: { has: 'u64				load_sum;', refs: ['r-load'] }, rs: { has: 'u64				runnable_sum;', refs: ['r-run'] }, us: { has: 'u32				util_sum;', refs: ['r-util'] }, est: 'unsigned int			util_est;' } })
.fig({ type: 'table', id: 'three', cols: ['平均', '量的是', '誰用'], rows: [
    { id: 'r-load', cells: ['<code>load_avg</code>', '可執行時間比例 × weight（nice）', 'load balance 比較負載'] },
    { id: 'r-run', cells: ['<code>runnable_avg</code>', '可執行（含排隊）的比例。task 上限 1024；<code>cfs_rq</code> 按可執行 task 數累加，可到約 N×1024', '看出有沒有 task 在排隊'] },
    { id: 'r-util', cells: ['<code>util_avg</code>', '真的在跑的比例，上限 1024', '需要多少 CPU capacity、調頻'] } ] })
.p('<code>_sum</code> 是累加值，<code>_avg</code> 是換算後的結果。1024 代表一顆最強的 CPU 全速的量（<code>SCHED_CAPACITY_SCALE</code>）。', { cite: ['include/linux/sched.h', 'util_avg = running% * SCHED_CAPACITY_SCALE'] })
.p('<code>runnable_avg</code> 在 <code>cfs_rq</code> 上可以超過 1024，因為累加時傳的是 <code>h_nr_runnable</code>。load balance 的 <code>group_is_overloaded()</code> 就靠 <code>group_runnable</code> 超過 capacity 的門檻發現「很多 task 在排隊」，單看上限 1024 的 util 看不出來。', { cite: [PELT, 'cfs_rq->h_nr_runnable,'] })
.conclude('<b>手法：把「多忙」和「多重要」分開量</b>：util 不看 nice，load 看。',
  { proof: 'GDB 讀到 <code>sizeof(struct sched_avg)=64</code>，剛好一條 cache line。' })

.section('讓舊紀錄自己變淡', {
  goal: '越久以前的行為影響越小，而且不用保存歷史。',
  problem: '要反映「近期」，最直覺是存最近 N 毫秒的紀錄做滑動平均。每個 task 存一個陣列太貴，每次更新也要掃一遍。' })
.p('PELT（Per Entity Load Tracking）把時間切成 1024 µs 的 period。往前第 n 個 period 的貢獻乘上 <code>y^n</code>，<code>y</code> 選成 <code>y^32 = 0.5</code>。幾何級數的好處：<b>舊的總和整個乘一次 <code>y^n</code> 就等於所有舊紀錄都老了 n 格</b>，只要存一個數字。', { cite: [PELT, 'y^32 = 0.5'] })
.p('下圖是一個 task 先連續跑 128 ms、再睡 64 ms 的 <code>util_avg</code>。看每過 32 ms 長條變多少：')
.fig({ type: 'timeline', id: 'half',
  title: '一直跑，每 32 ms 補上剩下的一半；睡著，每 32 ms 掉一半',
  alt: '橫條圖：從 0 開始一直跑，util_avg 每過 32 ms 依序是 512、768、896、960，越來越接近上限 1024；接著睡著，每 32 ms 減半成 480、240',
  width: 390, height: 262,
  legend: '長條是 util_avg，由上往下是時間順序。綠色是這 32 ms 增加的，灰色是這 32 ms 掉掉的。數字是由 y³² = 0.5 算出的理想值，不是量測；1 ms 在這裡指一個 1024 µs 的 period。',
  items: {
    max: { shape: 'vline', x: 272, y: 142, h: 212 },
    lm: { shape: 'text', x: 272, y: 20, label: '上限 1024', size: 14 },
    na: { shape: 'text', x: 10, y: 56, label: '跑 32 ms', anchor: 'start', size: 14 },
    a: { shape: 'bar', x: 92, y: 56, w: 90, tone: 'ok' },
    va: { shape: 'text', x: 282, y: 56, label: '512 (+512)', anchor: 'start', size: 14 },
    nb: { shape: 'text', x: 10, y: 90, label: '跑 64 ms', anchor: 'start', size: 14 },
    b0: { shape: 'bar', x: 92, y: 90, w: 90, tone: 'accent' }, b: { shape: 'bar', x: 182, y: 90, w: 45, tone: 'ok' },
    vb: { shape: 'text', x: 282, y: 90, label: '768 (+256)', anchor: 'start', size: 14 },
    nc: { shape: 'text', x: 10, y: 124, label: '跑 96 ms', anchor: 'start', size: 14 },
    c0: { shape: 'bar', x: 92, y: 124, w: 135, tone: 'accent' }, c: { shape: 'bar', x: 227, y: 124, w: 23, tone: 'ok' },
    vc: { shape: 'text', x: 282, y: 124, label: '896 (+128)', anchor: 'start', size: 14 },
    nd: { shape: 'text', x: 10, y: 158, label: '跑 128 ms', anchor: 'start', size: 14 },
    d0: { shape: 'bar', x: 92, y: 158, w: 158, tone: 'accent' }, d: { shape: 'bar', x: 250, y: 158, w: 11, tone: 'ok' },
    vd: { shape: 'text', x: 282, y: 158, label: '960 (+64)', anchor: 'start', size: 14 },
    ne: { shape: 'text', x: 10, y: 202, label: '再睡 32 ms', anchor: 'start', size: 14 },
    e0: { shape: 'bar', x: 92, y: 202, w: 84, tone: 'accent' }, e: { shape: 'bar', x: 176, y: 202, w: 85, tone: 'mute' },
    ve: { shape: 'text', x: 282, y: 202, label: '480 (−480)', anchor: 'start', size: 14 },
    nf: { shape: 'text', x: 10, y: 236, label: '再睡 64 ms', anchor: 'start', size: 14 },
    f0: { shape: 'bar', x: 92, y: 236, w: 42, tone: 'accent' }, f: { shape: 'bar', x: 134, y: 236, w: 42, tone: 'mute' },
    vf: { shape: 'text', x: 282, y: 236, label: '240 (−240)', anchor: 'start', size: 14 } },
  edges: {} })
.p('不用保存這段歷史：每一列都只由上一列的一個數字，加上這 32 ms 有沒有在跑算出來。乘上 <code>y^n</code> 這一步由 <code>decay_load()</code> 做：')
.code({ file: PELT, fn: 'static u64 decay_load(u64 val, u64 n)',
  focus: { z: 'if (unlikely(n > LOAD_AVG_PERIOD * 63))', sh: { has: 'val >>= local_n / LOAD_AVG_PERIOD;', refs: ['dec-h'] }, t: { has: 'val = mul_u64_u32_shr(val, runnable_avg_yN_inv[local_n], 32);', refs: ['dec-t'] } } })
.p(`因為 ${r('dec-h', '每 32 格剛好減半')}，整數部分用右移；剩下不到 32 格${r('dec-t', '查表')}，表裡是 <code>y^i × 2^32</code>。超過 63 個半衰期直接歸零。整個函式沒有迴圈、沒有浮點。`)
.fig({ type: 'tree', id: 'dec', title: 'y^n = 右移 × 查表',
  alt: '例子：值 1000 老了 70 格。70 除以 32 商 2，右移 2 位得到 250；餘 6，查表第 6 格約 0.878，乘完得到 219',
  width: 390, height: 176,
  legend: '數字是舉例。表的第 6 格是 y⁶ 約 0.878，存成乘上 2³² 的整數。',
  items: {
    v: { shape: 'text', x: 8, y: 20, label: '值 1000，老了 n = 70 格', anchor: 'start', size: 15 },
    h: { shape: 'box', x: 95, y: 82, w: 160, h: 56, label: 'n / 32 = 2', sub: '右移 2 位', tone: 'accent' },
    t: { shape: 'box', x: 295, y: 82, w: 160, h: 56, label: 'n % 32 = 6', sub: '查表第 6 格', tone: 'ok' },
    a: { shape: 'text', x: 95, y: 142, label: '1000 >> 2 = 250', size: 15 },
    b: { shape: 'text', x: 295, y: 142, label: '250 × 0.878 → 219', size: 15 } },
  edges: { 'h-t': { from: 'h', to: 't' } } })
.p('表在 <code>sched-pelt.h</code>，由 <code>Documentation/scheduler/sched-pelt.c</code> 產生。同一個檔還有 <code>LOAD_AVG_MAX 47742</code>：一直在跑的 task，累加值收斂到的上限。', { cite: ['kernel/sched/sched-pelt.h', '#define LOAD_AVG_MAX 47742'] })
.conclude('<b>手法：選衰減率讓半衰期是 2 的冪，乘法就退化成移位加小表。</b>',
  { proof: '驗收用 kernel 裡的表反覆算 <code>s = s*y + 1024</code>，收斂到 <code>47742</code>。' })

.section('只在有事發生時補算', {
  goal: '不需要每 1 ms 更新每個 task；睡很久的 task 醒來時一次補上。',
  problem: '系統裡可能有上萬個 task，大部分在睡。定時幫所有 task 衰減是純浪費。' })
.p('每份 <code>sched_avg</code> 記 <code>last_update_time</code>。入隊、出隊、tick 這些事件發生時，算出經過多久，一次補齊：')
.code({ file: PELT, fn: '___update_load_sum(u64 now, struct sched_avg *sa,', from: 'delta = now - sa->last_update_time;', to: 'sa->last_update_time += delta << 10;', title: '___update_load_sum()（節錄）',
  focus: { d: 'delta = now - sa->last_update_time;', sh: 'delta >>= 10;', up: 'sa->last_update_time += delta << 10;' } })
.p('時間單位是 1024 ns，除法就是右移。更新 <code>last_update_time</code> 時只加用掉的整數單位，零頭留到下次，不會累積誤差。')
.code({ file: PELT, fn: 'accumulate_sum(u64 delta, struct sched_avg *sa,', from: 'delta += sa->period_contrib;', to: 'sa->util_sum += contrib << SCHED_CAPACITY_SHIFT;',
  focus: { p: 'periods = delta / 1024;', d1: { has: 'sa->load_sum = decay_load(sa->load_sum, periods);', refs: ['seg-old'] }, seg: { has: 'contrib = __accumulate_pelt_segments(periods,', refs: ['seg-d1', 'seg-f1', 'seg-f2', 'seg-d3'] }, pc: 'sa->period_contrib = delta;', u: 'if (running)' }, title: 'accumulate_sum()（節錄）' })
.p(`${r('seg-old', '第一步衰減舊總和')}，${r('seg-d1 seg-f1 seg-f2 seg-d3', '第二步把這段時間的新貢獻加上')}。新貢獻分三段：上次那格沒填滿的部分、中間的完整格、目前這格的零頭。<code>period_contrib</code> 記住目前這格填到哪。`)
.p('看格線把「上次更新」到「現在」切成哪幾截，每一截各打幾折：')
.fig({ type: 'timeline', id: 'seg',
  title: '補算的時間切成三截，越早打的折越多',
  alt: '時間軸：每格 1024。上次更新在第 1 格的 600 處，現在在第 4 格的 300 處。舊總和與第 1 格剩下的 424 乘 y 的 3 次方，中間兩個完整格分別乘 y 平方和 y，目前這格的 300 不打折',
  width: 390, height: 210,
  legend: '由左到右是時間，兩條格線之間是 1024（約 1 ms）；數字是舉例，假設這段時間 task 都在跑，舊總和也含更早的所有紀錄。經過 424 + 2048 + 300 = 2772，跨過 3 條格線，所以 periods = 3。更新後 period_contrib 從 600 變成 300。',
  items: {
    g0: { shape: 'vline', x: 14, y: 68, h: 50 }, g1: { shape: 'vline', x: 104, y: 68, h: 50 }, g2: { shape: 'vline', x: 194, y: 68, h: 50 },
    g3: { shape: 'vline', x: 284, y: 68, h: 50 }, g4: { shape: 'vline', x: 374, y: 68, h: 50 },
    last: { shape: 'vline', x: 67, y: 58, h: 60 }, now: { shape: 'vline', x: 310, y: 58, h: 60 },
    ll: { shape: 'text', x: 67, y: 18, label: '上次更新', size: 14 }, ln: { shape: 'text', x: 310, y: 18, label: '現在', size: 14 },
    old: { shape: 'bar', x: 14, y: 68, w: 53, h: 30, label: '舊總和' },
    d1: { shape: 'bar', x: 67, y: 68, w: 37, h: 30, label: 'd1', tone: 'warn' },
    f1: { shape: 'bar', x: 104, y: 68, w: 90, h: 30, label: '完整格', tone: 'accent' },
    f2: { shape: 'bar', x: 194, y: 68, w: 90, h: 30, label: '完整格', tone: 'accent' },
    d3: { shape: 'bar', x: 284, y: 68, w: 26, h: 30, label: 'd3', tone: 'ok' },
    n1: { shape: 'text', x: 86, y: 110, label: '424', size: 14 }, n2: { shape: 'text', x: 149, y: 110, label: '1024', size: 14 }, n3: { shape: 'text', x: 239, y: 110, label: '1024', size: 14 }, n4: { shape: 'text', x: 298, y: 110, label: '300', size: 14 },
    lz: { shape: 'text', x: 14, y: 142, label: '累加前先打折：', anchor: 'start', size: 14 },
    z0: { shape: 'text', x: 38, y: 168, label: '× y³', size: 14 }, z1: { shape: 'text', x: 86, y: 168, label: '× y³', size: 14 },
    z2: { shape: 'text', x: 149, y: 168, label: '× y²', size: 14 }, z3: { shape: 'text', x: 239, y: 168, label: '× y', size: 14 }, z4: { shape: 'text', x: 302, y: 168, label: '不打折', size: 14 },
    q1: { shape: 'text', x: 62, y: 192, label: '約 0.94', size: 14 }, q2: { shape: 'text', x: 149, y: 192, label: '約 0.96', size: 14 }, q3: { shape: 'text', x: 239, y: 192, label: '約 0.98', size: 14 } },
  edges: {} })
.p('每跨過一條格線就多乘一次 <code>y</code>。舊總和（裡面含更早的所有紀錄）和 d1 都跨過 3 條，所以乘 <code>y^3</code>；d3 還在目前這格，不打折。')
.p('<code>load</code>、<code>runnable</code>、<code>running</code> 三個參數決定哪個總和要加。睡著時三個都是 0，只衰減。')
.conclude('<b>手法：惰性更新：存時間戳，用到時一次算到現在。</b>',
  { proof: '未確認：用 ftrace 的 <code>pelt_se_tp</code> tracepoint 看更新時機，需要自己寫 probe module。' })

.section('換算成可以直接比較的比例', {
  goal: '<code>util_avg</code> 落在 0 到 1024，一直在跑就貼近 1024，不隨目前這格填多少而抖動。',
  problem: '<code>_sum</code> 的上限不是常數：目前這格才剛開始時，一直在跑的 task 的總和也比較小。用固定的除數，數字會在格子邊界上下跳。' })
.code({ file: PELT, fn: '___update_load_avg(struct sched_avg *sa, unsigned long load)', focus: { dv: 'u32 divider = get_pelt_divider(sa);', l: 'sa->load_avg = div_u64(load * sa->load_sum, divider);', u: 'WRITE_ONCE(sa->util_avg, sa->util_sum / divider);' } })
.p('除數是 <code>PELT_MIN_DIVIDER + period_contrib</code>，也就是 <code>LOAD_AVG_MAX - 1024 + 目前這格已經過的量</code>：跟著當下的最大可能值走。', { cite: ['kernel/sched/pelt.h', 'return PELT_MIN_DIVIDER + avg->period_contrib;'] })
.p('<code>load</code> 參數：task 傳 weight，<code>cfs_rq</code> 傳 1（weight 已經在累加時乘進去了）。')
.p('還有一個容易忽略的前提：時間是 <code>rq_clock_pelt</code>，不是牆上時間。在比較弱或降頻的 CPU 上，同樣 1 ms 做的事比較少，kernel 把經過時間按 capacity 和頻率縮小後才累加。這樣 util 代表「工作量」，搬到另一種 CPU 上仍然可比。', { cite: ['kernel/sched/pelt.h', 'delta = cap_scale(delta, arch_scale_cpu_capacity(cpu_of(rq)));'] })
.aside('<p>半衰期 32 ms 代表：一個原本是 0 的訊號開始一直跑，約 32 ms 到一半；睡 32 ms 掉一半。新 fork 的 fair task 不從 0 起：<code>post_init_entity_util_avg()</code> 依 <code>cfs_rq</code> 現況推估初值，上限是這顆 CPU 剩餘 capacity 的一半。想讓排程器更快反應的需求（手機、遊戲）靠 <code>util_est</code> 和 uclamp 補，而不是改 <code>y</code>。</p>', { kind: 'deep', title: '進階（可跳過）：反應速度' })
.conclude('<b>手法：定義訊號時先固定它的單位和上限</b>（0–1024、與頻率無關），使用者才能寫門檻。',
  { proof: 'lab 的 <code>duty</code> 程式：忙 25% 在幾次開機量到 <code>util_avg</code> 約 280–335，50% 約 420–540，100% 是 1023–1024。前兩項在 TCG 上每次開機不同。' })

.section('搬家時把自己的份量帶走', {
  goal: 'task 換 CPU 後，舊 cfs_rq 扣掉它，新 cfs_rq 立刻加上它。',
  problem: '<code>cfs_rq</code> 的平均是上面所有實體的總和，包含睡著的。task 搬走後不處理，舊 CPU 要等衰減很久才顯得空，新 CPU 則顯得比實際閒，下一個 task 又被放過去。喚醒端此時沒拿舊 rq 的鎖，不能直接改舊 <code>cfs_rq</code>。' })
.p('搬移分兩種。持著舊 rq 鎖搬（load balance）時，先把 <code>on_rq</code> 設成 <code>TASK_ON_RQ_MIGRATING</code> 再出隊，<code>dequeue_entity()</code> 當場用 <code>DO_DETACH</code> 把份量扣掉，不經過待扣區。喚醒端沒有舊 rq 的鎖，才需要下面這條延後扣除的路。', { cite: [FAIR, 'action |= DO_DETACH;'] })
.p('第 1 回的 <code>set_task_cpu()</code> 會呼叫類別的 callback：')
.code({ file: FAIR, fn: 'static void migrate_task_rq_fair(struct task_struct *p, int new_cpu)', focus: { c: 'if (!task_on_rq_migrating(p)) {', rm: { has: 'remove_entity_load_avg(se);', refs: ['mv-rm'] }, z: { has: 'se->avg.last_update_time = 0;', refs: ['mv-ts'] } } })
.code({ file: FAIR, fn: 'static void remove_entity_load_avg(struct sched_entity *se)', focus: { l: 'raw_spin_lock_irqsave(&cfs_rq->removed.lock, flags);', u: 'cfs_rq->removed.util_avg	+= se->avg.util_avg;' } })
.p(`不拿舊 rq 鎖，只把數字記到 ${r('mv-rm', '<code>removed</code> 這個待扣區')}（自己有一把小鎖）。舊 CPU 下次 <code>update_cfs_rq_load_avg()</code> 時${r('mv-s0', '一次扣掉')}。${r('mv-ts', '<code>last_update_time = 0</code>')} 是給新 CPU 的記號：入隊時看到 0，就用 <code>attach_entity_load_avg()</code> 把這個 task 的平均加進新的 <code>cfs_rq</code>。`, { cite: [FAIR, 'attach_entity_load_avg(cfs_rq, se);', 6035] })
.p('下圖中，喚醒的人把 T 從 CPU0 改到 CPU1。看兩邊的總和各在哪一步變：')
.fig({ type: 'anim', id: 'mv',
  title: '舊 CPU 的份量要等它自己扣，中間可能兩邊都算',
  alt: '動畫：喚醒的人把 T 的份量 200 記在 CPU0 的待扣區；CPU1 讓 T 入隊時加上 200；CPU0 下次更新才扣掉 200，中間兩邊都算了 T',
  width: 390, height: 300,
  legend: '數字是舉例，只畫 util_avg，並忽略這段時間的衰減。第 4 步（CPU1 加上）和第 6 步（CPU0 扣掉）誰先發生不一定。程式碼節錄自四個函式。',
  code: { cite: 'kernel/sched/fair.c', lines: ['cfs_rq->removed.util_avg\t+= se->avg.util_avg;', 'se->avg.last_update_time = 0;', 'attach_entity_load_avg(cfs_rq, se);', '__update_sa(sa, util, -r, -r*divider);'] },
  items: {
    o0: { shape: 'box', x: 97, y: 208, w: 174, h: 166 }, o1: { shape: 'box', x: 293, y: 208, w: 174, h: 166 },
    n0: { shape: 'text', x: 97, y: 142, label: 'CPU0 的 cfs_rq', size: 14 }, n1: { shape: 'text', x: 293, y: 142, label: 'CPU1 的 cfs_rq', size: 14 },
    T: { shape: 'box', x: 97, y: 32, w: 150, h: 46, label: 'T（睡著）', sub: '份量 200' },
    ts: { shape: 'text', x: 97, y: 74, label: '更新時間：上次的', size: 14 },
    s0: { shape: 'box', x: 97, y: 182, w: 146, h: 48, label: '總和 600', sub: '含 T 的 200', tone: 'accent' },
    rm: { shape: 'box', x: 97, y: 258, w: 146, h: 40, label: '待扣區 0' },
    s1: { shape: 'box', x: 293, y: 182, w: 146, h: 48, label: '總和 100', sub: '不含 T', tone: 'accent' } },
  edges: { 'rm-s0': { from: 'rm', to: 's0' } },
  hidden: ['rm-s0'],
  steps: [
    { say: 'T 睡著了，上次在 CPU0 跑。CPU0 的總和 600 裡，還有 T 的 200。' },
    { say: '喚醒的人要把 T 改到 CPU1。它沒有 CPU0 的 rq 鎖，不能改總和，只在待扣區記下 200。', line: 0, hot: ['rm'], set: { rm: { label: '待扣區 200', tone: 'warn' } } },
    { say: '接著把 T 的更新時間設成 0。這是留給新 CPU 看的記號。', line: 1, hot: ['ts'], set: { ts: { label: '更新時間：0' } } },
    { say: 'CPU1 讓 T 入隊，看到 0，就把 T 的更新時間改成跟自己一致，並把 200 加進自己的總和。', line: 2, hot: ['s1'],
      set: { T: { x: 293, label: 'T（可執行）' }, ts: { x: 293, label: '更新時間：同 CPU1' }, s1: { label: '總和 300', sub: '含 T 的 200' } } },
    { say: '這時 CPU0 的總和還是 600。同一個 T 在兩邊各算了一次，CPU0 看起來比實際忙。', hot: ['s0', 's1'] },
    { say: 'CPU0 下次更新負載時，取出待扣的 200，從總和扣掉：600 變成 400。', line: 3, show: ['rm-s0'], hot: ['s0'],
      set: { s0: { label: '總和 400', sub: '不含 T' }, rm: { label: '待扣區 0', tone: 'plain' } } } ] })
.p('所以舊 CPU 的總和要等它自己下次更新才變小。份量不會漏掉，只是有一小段時間可能兩邊都算了它。')
.p('另外，只靠 <code>util_avg</code> 會低估睡很久才醒一次的大工作。出隊時 <code>util_est_update()</code> 另存一份估計：新值較高就直接採用，較低才用 1/4 的權重慢慢降。', { cite: [FAIR, 'Reset EWMA on utilization increases, the moving average is used only'] })
.code({ file: FAIR, fn: 'static inline void util_est_update(struct sched_entity *se)', from: 'if (ewma <= dequeued) {', to: 'ewma >>= UTIL_EST_WEIGHT_SHIFT;', title: 'util_est_update()（節錄）',
  focus: { up: 'if (ewma <= dequeued) {', skip: 'if ((dequeued + UTIL_EST_MARGIN) < READ_ONCE(se->avg.runnable_avg))', w: 'ewma  -= last_ewma_diff;' } })
.p('中間有一個細節值得學：如果 <code>runnable_avg</code> 明顯高於 <code>util_avg</code>，代表這個 task 一直在排隊、沒拿到想要的 CPU 時間，這次的 util 偏低，不拿來更新估計。整段只用移位做 1/4 權重的指數平均。')
.aside('<p>改排程程式時的不變量：每個 attach 都要有對應的 detach 或 removed。漏掉一邊，<code>cfs_rq</code> 的 <code>load_avg</code> 會永久偏高或扣成負數（程式用 <code>lsub_positive</code> 之類的手法夾在 0，錯誤因此不會當掉，只會讓放置變差）。症狀是某顆 CPU 長期被避開。</p>', { kind: 'warn', title: '常見錯法', })
.conclude('<b>手法：不能拿對方的鎖時，把差值記在對方的待處理欄位，讓擁有者自己套用。</b>',
  { proof: '未確認：搬移前後的 <code>cfs_rq</code> 值沒有量。可用 GDB 在 <code>migrate_task_rq_fair</code> 與下一次 <code>update_cfs_rq_load_avg</code> 讀 <code>removed</code>。' })

.verify('<p>兩個量測。先用 GDB（<code>verify/run.sh ch07-pelt-b1</code>）讀 kernel 裡的表：</p><pre>ch07 runnable_avg_yN_inv[1]=0xfa83b2da [31]=0x82cd8698\nch07 fixed point of s = s*y + 1024: 47742\nch07 sizeof(struct sched_avg)=64\nch07 cpu0 cfs.avg: period_contrib&lt;1024: 1, util_avg&lt;=1024: 1</pre><p>再用 lab 的 <code>duty</code>（某一次開機）：</p><pre>duty=25%  load_avg=336  runnable_avg=336  util_avg=334\nduty=50%  load_avg=561  runnable_avg=561  util_avg=540\nduty=100%  load_avg=1023  runnable_avg=1024  util_avg=1023</pre><p>對照總目標：數字大致跟忙碌比例成正比；nice 0 且不用排隊時，三個平均幾乎相同。中間值的誤差來自 TCG 的時間抖動和取樣瞬間落在忙或閒的哪一段。</p>')
.next('有了可以比較的負載，最後一塊是：誰在什麼時候發現不平衡，從哪裡拉 task。下回看 sched domain 和 load balance。')
.emit();
