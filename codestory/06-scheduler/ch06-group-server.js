'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const F = 'kernel/sched/fair.c', H = 'kernel/sched/sched.h', DL = 'kernel/sched/deadline.c';
const RT = 'kernel/sched/rt.c', DOC = 'Documentation/scheduler/sched-ext.rst';

P.chapter({ series: __dirname + '/series.json', n: 6 })
.recall('一顆 CPU 上的 fair task 放在同一棵樹，按權重記帳。類別之間嚴格分先後。留下兩個問題：task 分組時權重怎麼算，以及 RT 會不會把別人餓死。')

.section('把群組階層壓平成一個權重', {
  goal: '不論 cgroup 疊幾層，樹上只有 task，每個 task 帶一個折算好的權重。',
  problem: '容器和服務要分組配額：「這組拿 1/3」。直覺做法是每組一棵樹，逐層往下挑，但每次挑選和喚醒都要走好幾層。EEVDF 的合格和 deadline 判斷只想在一棵樹上做。怎麼讓一層就表達階層？' })
.p('每個 task group 在每顆 CPU 上有一個 group entity，有自己的權重。task 的有效權重是<b>沿著階層把比例連乘</b>：')
.code({ file: F, fn: 'unsigned long __calc_prop_weight(struct cfs_rq *cfs_rq, struct sched_entity *se,', focus: { m: 'weight *= se->load.weight;', d: { has: 'weight /= cfs_rq->load.weight;', refs: ['g-b1-B', 'g-fb1'] }, top: { has: 'weight /= NICE_0_LOAD;', refs: ['g-A-root', 'g-B-root'] } } })
.p('呼叫方式是從 task 往上走，起點是 <code>NICE_0_LOAD</code>。有父層的那幾層乘上「我的權重 / 這一層的總權重」。最上層只乘「我的權重 / <code>NICE_0_LOAD</code>」，<b>不除以最上層的總權重</b>；最上層的競爭由樹本身處理。結果寫進 task 的 <code>h_load</code>，第 2 回的 vruntime 與 V 全部用它。')
.p('例子：A 組 1 個 task，B 組 3 個，都是 nice 0。看每個 task 沿路乘了什麼，最後剩下哪個數字：')
.fig({ type: 'tree', id: 'g',
  title: '兩層的群組，折算成一排同一層的權重',
  alt: '上半是階層：根底下有 A 和 B，A 有 a1，B 有 b1、b2、b3。沿路把比例乘起來，下半得到 a1 1024，b1、b2、b3 各約 683',
  width: 390, height: 412,
  legend: '最上層固定除以 1024，不是除以該層的總和。A、B 的 cpu.weight 都設 100，B 在這裡變成 2048 的原因見下一節。b2、b3 的比例和 b1 相同，沒有標。',
  items: {
    root: { shape: 'box', x: 148, y: 24, w: 96, h: 32, label: '這顆 CPU' },
    A: { shape: 'box', x: 50, y: 140, w: 84, h: 48, label: 'A 組', sub: '1024' },
    B: { shape: 'box', x: 246, y: 140, w: 84, h: 48, label: 'B 組', sub: '2048' },
    a1: { shape: 'box', x: 50, y: 252, w: 78, h: 48, label: 'a1', sub: '1024' },
    b1: { shape: 'box', x: 152, y: 252, w: 78, h: 48, label: 'b1', sub: '1024' },
    b2: { shape: 'box', x: 246, y: 252, w: 78, h: 48, label: 'b2', sub: '1024' },
    b3: { shape: 'box', x: 340, y: 252, w: 78, h: 48, label: 'b3', sub: '1024' },
    down: { shape: 'text', x: 195, y: 302, label: '↓ 每個 task 沿箭頭往上乘完', size: 14 },
    flat: { shape: 'box', x: 195, y: 364, w: 382, h: 88 },
    name: { shape: 'text', x: 14, y: 335, label: '記帳時實際用的權重（只有一層）', anchor: 'start', size: 14 },
    fa1: { shape: 'box', x: 50, y: 376, w: 78, h: 48, label: 'a1', sub: '1024', tone: 'accent' },
    fb1: { shape: 'box', x: 152, y: 376, w: 78, h: 48, label: 'b1', sub: '約 683', tone: 'accent' },
    fb2: { shape: 'box', x: 246, y: 376, w: 78, h: 48, label: 'b2', sub: '約 683', tone: 'accent' },
    fb3: { shape: 'box', x: 340, y: 376, w: 78, h: 48, label: 'b3', sub: '約 683', tone: 'accent' } },
  edges: {
    'A-root': { from: 'A', to: 'root', label: '×1024/1024' }, 'B-root': { from: 'B', to: 'root', label: '×2048/1024' },
    'a1-A': { from: 'a1', to: 'A', label: '×1024/1024' }, 'b1-B': { from: 'b1', to: 'B', label: '×1024/3072' },
    'b2-B': { from: 'b2', to: 'B' }, 'b3-B': { from: 'b3', to: 'B' } } })
.p('下排就是各 task 的 <code>h_load</code>。1024 比 683 × 3 是 1:2，所以 a1 拿 33.3%，每個 b 拿 22.2%，和下一節量到的相同。')
.p('權重改變時要保持公平：<code>reweight_eevdf()</code> 保住 lag、按比例縮放到期日，用第 2 回的移出再放回。tick 和換上 CPU 時會重算。')
.conclude('<b>手法：把階層的結果預先算進葉子</b>，熱路徑只處理一層。',
  { proof: '<code>__enqueue_entity()</code> 只接受 task entity；<code>task_tick_fair()</code> 沿 parent 累乘後呼叫 <code>reweight_eevdf()</code>。', cite: [[F, 'weight = __calc_prop_weight(cfs_rq, se, weight);', 15365], [F, 'reweight_eevdf(cfs_rq, se, weight, se->on_rq);', 15362]] })

.section('讓多 CPU 上的群組拿到合理的份', {
  goal: '能預測 cpu.weight 在多核機器上實際分出多少。',
  problem: 'cpu.weight 是整組的權重，但 runqueue 是每顆 CPU 一個。要把整組的權重拆到各 CPU 的 group entity 上。拆法決定了一組有很多 task 時能不能多拿。' })
.p('每顆 CPU 的 group entity 權重由 <code>calc_group_shares</code> 算。7.4 有五種算法可切換，預設是 <code>concur</code>：先把 cpu.weight 乘上 <code>nr</code>，再依這顆 CPU 佔全組負載的比例分。')
.code({ file: F, fn: 'static long calc_concur_shares(struct cfs_rq *cfs_rq)', focus: { nr: { has: 'int nr = min(tg_tasks(tg), tg_cpus(tg));', refs: ['cg-c'] }, call: 'return __calc_smp_shares(cfs_rq, nr * tg_shares, nr * tg_shares);' } })
.p('<code>nr</code> 是 <code>min(tg_tasks(tg), tg_cpus(tg))</code>。<code>tg_tasks()</code> 不是數 task：它讀整組的 <code>runnable_avg</code> 右移 10 位，至少 1，是「平均有幾個 task 可跑」的估計。<code>runnable_avg</code> 是會隨時間衰減的平均值，每個一直可跑的 task 約貢獻 1024（算法在 Ch7 第 5 回）。這台機器 2 顆，B 組 3 個 task 一直可跑，所以 B 的有效權重是 2 倍。全部都綁在 CPU 1 上：')
.fig({ type: 'table', id: 'cg', cols: ['設定', 'a1', 'b1、b2、b3 各', '依據'], rows: [
    { id: 'cg-0', cells: ['不分組', '25.0%', '25.0%', '4 個同權重 task'] },
    { id: 'cg-c', cells: ['concur，A=100 B=100', '33.3%', '22.2%', 'A:B = 1:2'], cls: 'hot' },
    { id: 'cg-s', cells: ['smp，A=100 B=100', '50.0%', '16.7%', 'A:B = 1:1'] },
    { id: 'cg-3', cells: ['concur，A=100 B=300', '14.3%', '28.6%', 'A:B = 1:6'] } ],
  caption: '量測：apps/ch06-lab/group.c。' })
.aside('<p>這是容易踩到的地方：按「權重相同就各半」去理解，在多核、且一組的 task 都擠在少數 CPU 時會錯。要驗證用 <code>cat /sys/kernel/debug/sched/cgroup_mode</code> 看目前模式（括號是現行值）。</p>', { kind: 'warn' })
.aside('<p>另一個會讓「nice 失效」的機制是 autogroup：<code>CONFIG_SCHED_AUTOGROUP=y</code> 時，每個 session 是一個群組，nice 只在組內比。<code>sysctl kernel.sched_autogroup_enabled</code> 控制。本章量測的程式都在 root 群組。</p>', { kind: 'note' })
.conclude('<b>群組權重是按每顆 CPU 拆的，拆法是策略</b>，要看實際機器上量到的比例。',
  { proof: '量到 33.3% 對 22.2%（concur）與 50.0% 對 16.7%（smp）。', cite: [[F, 'DEFINE_STATIC_CALL(calc_group_shares, calc_concur_shares);'], [F, 'Scales between "smp" and "max" in a natural way']] })

.section('替一般 task 保留一點時間', {
  goal: 'RT 迴圈不能完全餓死 fair task。',
  problem: '類別順序是嚴格的。一個 FIFO 無窮迴圈永遠比 fair 優先，shell 就打不動了。舊做法是限制 RT 每個週期能跑多久，但那會讓 RT 在沒有人要跑時也被停。要怎麼「只在有人被餓時」出手？' })
.p('<b>deadline server</b>：一個假的 deadline entity，代表整個 fair class。deadline 類別比 RT 高，所以它在需要時能搶過 RT。開機時給每顆 CPU 每秒 50 ms：')
.code({ file: DL, fn: 'void sched_init_dl_servers(void)', from: 'u64 runtime =  50 * NSEC_PER_MSEC;', to: 'setup_new_dl_entity(dl_se);', title: 'sched_init_dl_servers()（節錄：fair server）', focus: { rt: 'u64 runtime =  50 * NSEC_PER_MSEC;', pd: 'u64 period = 1000 * NSEC_PER_MSEC;', df: 'dl_se->dl_defer = 1;' } })
.p('它被挑中時，不是執行自己，而是叫 fair class 挑一個 task 出來跑：')
.code({ file: F, fn: 'fair_server_pick_task(struct sched_dl_entity *dl_se, struct rq_flags *rf)', focus: { p: 'return pick_task_fair(dl_se->rq, rf);' } })
.p('<code>dl_defer = 1</code> 表示「先等」。fair 正常拿到時間時，<code>update_curr()</code> 裡的 <code>dl_server_update()</code> 把它記在 server 帳上，週期往後推，server 永遠不必出手。只有 fair 真的沒跑到，它才在期限快到時啟動。')
.fig({ type: 'table', id: 'sv', cols: ['狀況', '一般迴圈拿到'], rows: [
    { cells: ['FIFO 迴圈 + 一般迴圈，fair server 開（預設）', '5.2–5.5%'] },
    { cells: ['同上，fair server runtime 寫 0', '0.0%'], cls: 'bad' },
    { cells: ['再把 sched_rt_runtime_us 寫成 500000', '0.0%'], cls: 'bad' } ] })
.aside('<p>舊的 <code>sched_rt_runtime_us</code> 這個 sysctl 還在。但節流 RT 的程式在 <code>CONFIG_RT_GROUP_SCHED</code> 裡面，B1 沒開，整段沒編進去。寫小它限制不了 RT（上表第三列）。保底靠 deadline server，<code>sched_ext</code> 也有一個 <code>ext_server</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：把「保底」做成一個有預算的虛擬排程實體</b>，沒被餓就不介入。',
  { proof: '<code>apps/ch06-lab/starve.c</code>：5.2–5.5% 對 0.0%，關掉時 dmesg 印出 <code>Fair server disabled on CPU 1</code>。', cite: [[RT, 'int sysctl_sched_rt_runtime = 1000000;'], [RT, '#ifdef CONFIG_RT_GROUP_SCHED', 986], [F, 'dl_server_update(&rq->fair_server, delta_exec);']] })

.section('讓保底只在快來不及時出手', {
  goal: 'fair 正常拿到時間時，server 不插手；快到期限還沒拿到時才啟動。',
  problem: '若 server 一有額度就搶，它會在每個週期開頭壓過 RT，讓 RT 的延遲變差。怎麼讓它盡量晚出手？' })
.p('fair 的每一段執行都扣 server 的額度。額度在 server 還沒啟動時就扣光，代表這個週期 fair 已經拿夠，直接開下一個週期：')
.code({ file: DL, fn: 'static void update_curr_dl_se(struct rq *rq, struct sched_dl_entity *dl_se, s64 delta_exec)', from: 'if (dl_se->dl_defer && dl_se->dl_throttled && dl_runtime_exceeded(dl_se)) {', to: 'replenish_dl_new_period(dl_se, dl_se->rq);', toNear: 1486, skip: [['* While the server is marked idle', 'dl_se->runtime = 0;']], title: 'update_curr_dl_se()（節錄：延後模式）', focus: { c: 'if (dl_se->dl_defer && dl_se->dl_throttled && dl_runtime_exceeded(dl_se)) {', r: 'dl_se->dl_defer_running = 0;', n: 'replenish_dl_new_period(dl_se, dl_se->rq);' } })
.p('沒拿夠時，計時器在「期限減掉剩餘額度」那一刻到期（再晚就做不完）：')
.code({ file: DL, fn: 'static enum hrtimer_restart dl_server_timer(struct hrtimer *timer, struct sched_dl_entity *dl_se)', from: 'if (dl_se->dl_defer_armed) {', to: 'enqueue_dl_entity(dl_se, ENQUEUE_REPLENISH);', title: 'dl_server_timer()（節錄）', focus: { run: 'dl_se->dl_defer_running = 1;', q: 'enqueue_dl_entity(dl_se, ENQUEUE_REPLENISH);' } })
.p('到期時 server 才進隊。<code>replenish_dl_entity()</code> 把期限重設成「現在 + 1000 ms」，額度給滿 50 ms。50 ms 用完就停下，等下一次補充。比較一般 task 跑得到和跑不到時，保底各在什麼時候出手：')
.fig({ type: 'timeline', id: 'per',
  title: '一般 task 跑不到時，保底才出手',
  alt: '兩列時間軸。第一列一般 task 每累計跑滿 50 ms，保底就重新等，從不出手。第二列 RT 一直佔著，保底在約 950 ms 和 1950 ms 各出手一次，每次 50 ms',
  width: 390, height: 228,
  legend: '橫軸是從保底開始等起的時間。上列不按比例，綠色格子裡的數字是一般 task 跑的毫秒數；下列按比例。',
  items: {
    t1: { shape: 'text', x: 14, y: 16, label: '一般 task 有跑到：保底不出手', anchor: 'start', size: 15 },
    r1: { shape: 'bar', x: 14, y: 46, w: 58, h: 28, label: 'RT' },
    f1: { shape: 'bar', x: 72, y: 46, w: 36, h: 28, label: '30', tone: 'ok' },
    r2: { shape: 'bar', x: 108, y: 46, w: 54, h: 28, label: 'RT' },
    f2: { shape: 'bar', x: 162, y: 46, w: 30, h: 28, label: '20', tone: 'ok' },
    r3: { shape: 'bar', x: 192, y: 46, w: 50, h: 28, label: 'RT' },
    f3: { shape: 'bar', x: 242, y: 46, w: 32, h: 28, label: '25', tone: 'ok' },
    r4: { shape: 'bar', x: 274, y: 46, w: 58, h: 28, label: 'RT' },
    f4: { shape: 'bar', x: 332, y: 46, w: 32, h: 28, label: '25', tone: 'ok' },
    n1: { shape: 'text', x: 188, y: 80, label: '滿 50，重新等', size: 14 },
    n2: { shape: 'text', x: 336, y: 80, label: '滿 50，重新等', size: 14 },
    t2: { shape: 'text', x: 14, y: 128, label: 'RT 一直佔著：保底定時讓一般 task 跑', anchor: 'start', size: 15 },
    m1: { shape: 'text', x: 170, y: 154, label: '約 950 ms', size: 14 },
    m2: { shape: 'text', x: 340, y: 154, label: '約 1950 ms', size: 14 },
    R1: { shape: 'bar', x: 14, y: 180, w: 152, h: 28, label: 'RT' },
    s1: { shape: 'bar', x: 166, y: 180, w: 8, h: 28, tone: 'accent' },
    R2: { shape: 'bar', x: 174, y: 180, w: 152, h: 28, label: 'RT' },
    s2: { shape: 'bar', x: 326, y: 180, w: 8, h: 28, tone: 'accent' },
    R3: { shape: 'bar', x: 334, y: 180, w: 42, h: 28, label: 'RT' },
    e1: { shape: 'text', x: 170, y: 212, label: '保底出手 50 ms', size: 14 },
    e2: { shape: 'text', x: 326, y: 212, label: '保底出手 50 ms', size: 14 } },
  edges: {} })
.p('跑得到時，額度一直被扣光重來，出手的時刻就一直往後延。RT 一直佔著時，第一次等約 950 ms，之後約每 1000 ms 出手一次。')
.conclude('<b>手法：保底服務等到最晚能啟動的時刻，才第一次出手</b>（zero-laxity）；RT 一直佔著時，之後約每 1000 ms 出手一次，每次約 50 ms。',
  { proof: '量到 5.2–5.5%，接近保底的 50/1000。未確認：多出的部分從哪來。查法是用 ftrace 記 <code>sched_switch</code>，量 server 每次實際跑多久。', cite: [[DL, 'dl_time_before(rq_clock(dl_se->rq),', 1174], [DL, 'dl_se->dl_defer_running = 1;', 1184], [DL, 'dl_se->deadline = rq_clock(rq) + pi_of(dl_se)->dl_deadline;', 818]] })

.section('讓排程政策能在執行時換掉', {
  goal: '用 BPF 程式實作排程器，寫錯時系統自己退回。',
  problem: '改 fair.c 要重編、重開機，出錯會當機。不同工作負載想要不同策略。要讓外部程式決定，又不能讓它毀掉系統。' })
.p('<code>sched_ext</code> 是優先序在 fair 之下的類別。BPF 程式填一張 <code>struct sched_ext_ops</code> callback 表（用 <code>struct_ops</code> 機制）。預設載入後接管所有一般 task，也能只接管標成 <code>SCHED_EXT</code> 的。')
.code({ file: H, fn: 'static inline const struct sched_class *next_active_class(const struct sched_class *class)', focus: { inc: 'class++;', ret: 'return class;' }, note: '灰色部分 B1 沒有編譯進去。' })
.p('全部接管時跳過 fair，沒載入時跳過 ext。兩個判斷都用 static key，不載入 BPF 排程器就幾乎沒有成本。安全網：有錯誤、或某個可跑 task 太久沒跑到（watchdog），就中止 BPF 排程器，task 全部回到 fair。')
.conclude('<b>手法：可插拔策略要配一個不依賴插件的退路。</b>',
  { proof: '未確認：<code>B1</code> 沒有開 <code>CONFIG_SCHED_CLASS_EXT</code>（需要 BTF）；<code>B3</code> 已開，但沒有實際載入過 BPF 排程器。要驗證，在 <code>B3</code> 上跑 <code>tools/sched_ext</code> 的 <code>scx_simple</code>（能不能直接跑也未驗證）。', cite: [[DOC, 'detection of any internal error including stalled runnable tasks aborts the'], [DOC, 'When the BPF scheduler is loaded and ``SCX_OPS_SWITCH_PARTIAL`` is not set'], ['kernel/sched/ext/ext.c', 'static bool check_rq_for_timeouts(struct rq *rq)']] })

.verify('<p><code>apps/ch06-lab/lab.sh</code> 的輸出節錄：</p>' +
  '<pre>starve on  normal   5.5%\nstarve off normal   0.0%\ngroup concur a=100 b=100 a1      33.3%\ngroup smp a=100 b=100 a1      50.0%</pre>' +
  '<p>對照總目標：群組壓平成 task 權重；多核時的拆法由 <code>cgroup_mode</code> 決定；RT 迴圈下一般 task 仍有約 5%；<code>sched_ext</code> 這次只讀原始碼。</p>')
.emit();
