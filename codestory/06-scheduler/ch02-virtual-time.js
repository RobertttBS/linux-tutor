'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const F = 'kernel/sched/fair.c', CORE = 'kernel/sched/core.c';

// 補圖：座標圖的資料（vt、lag、vd）
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, size: 15, label, ...o });
const LEFT = { anchor: 'start' }, RIGHT = { anchor: 'end' };
const VT = { type: 'timeline', id: 'vt', title: '跑一樣久，三支錶走得不一樣多', alt: '三個 task 各跑 2.5 毫秒，vruntime 分別前進 0.8、2.5、7.6 毫秒，權重越小走越多', width: 390, height: 336,
  legend: '長度按比例，上下兩半用同一把尺。算式：2.5 × 1024 / 權重。',
  items: {
    h1: T(8, 18, '實際時間：各跑 2.5 ms', LEFT),
    n1: T(8, 50, 'hog-c', LEFT), rc: { shape: 'bar', x: 100, y: 50, w: 85, label: '2.5 ms' },
    n2: T(8, 82, 'hog-a', LEFT), ra: { shape: 'bar', x: 100, y: 82, w: 85, label: '2.5 ms' },
    n3: T(8, 114, 'hog-b', LEFT), rb: { shape: 'bar', x: 100, y: 114, w: 85, label: '2.5 ms' },
    h2: T(8, 160, 'vruntime（自己的錶）走了多少', LEFT),
    m1: T(8, 192, 'hog-c', LEFT), w1: T(8, 211, '權重 3121', { ...LEFT, size: 14 }), c: { shape: 'bar', x: 100, y: 200, w: 28, tone: 'accent' }, t1: T(136, 200, '0.8 ms', LEFT),
    m2: T(8, 242, 'hog-a', LEFT), w2: T(8, 261, '權重 1024', { ...LEFT, size: 14 }), a: { shape: 'bar', x: 100, y: 250, w: 85, tone: 'accent' }, t2: T(193, 250, '2.5 ms', LEFT),
    m3: T(8, 292, 'hog-b', LEFT), w3: T(8, 311, '權重 335', { ...LEFT, size: 14 }), b: { shape: 'bar', x: 100, y: 300, w: 260, tone: 'accent', label: '7.6 ms' },
  }, edges: {} };
// lag 和 vd 共用一把尺：x = 75 + (v - 1) * 62，V = 3.352 在 x = 221
const LAG = { type: 'timeline', id: 'lag', title: '在公平線左邊的，才有資格被挑', alt: 'V 是 3.35。hog-b 的 v 是 1.18，在線左邊，合格。hog-c 3.42 和 hog-a 3.86 在線右邊，不合格', width: 390, height: 252,
  legend: '單位 ms，長度按比例；數字是文末驗收的那次快照。色條從 v 畫到 V，長度就是 lag 的大小。V 是加權平均，不是三個點的中間：hog-c 權重最大，所以 V 靠近它。',
  items: {
    V: { shape: 'vline', x: 221, y: 137, h: 190, tone: 'accent' },
    Vt: T(221, 16, 'V = 3.35（公平線）', { tone: 'accent' }),
    L: T(213, 40, '← 拿得比該得的少', { ...RIGHT, size: 14 }), R: T(229, 40, '拿得比較多 →', { ...LEFT, size: 14 }),
    n1: T(4, 72, 'hog-b', LEFT), w1: T(4, 91, '權重 335', { ...LEFT, size: 14 }),
    b: { shape: 'bar', x: 86, y: 76, w: 135, tone: 'ok', label: '欠它 2.17，合格' }, vb: T(86, 101, 'v = 1.18', { ...LEFT, size: 14 }),
    n2: T(4, 138, 'hog-c', LEFT), w2: T(4, 157, '權重 3121', { ...LEFT, size: 14 }),
    c: { shape: 'bar', x: 221, y: 142, w: 4, tone: 'warn' }, tc: T(233, 142, '多拿 0.07，不合格', { ...LEFT, size: 14 }), vc: T(225, 167, 'v = 3.42', { ...LEFT, size: 14 }),
    n3: T(4, 204, 'hog-a', LEFT), w3: T(4, 223, '權重 1024', { ...LEFT, size: 14 }),
    a: { shape: 'bar', x: 221, y: 208, w: 31, tone: 'warn' }, ta: T(258, 208, '多拿 0.51，不合格', { ...LEFT, size: 14 }), va: T(252, 233, 'v = 3.86', { ...LEFT, size: 14 }),
  }, edges: {} };
const VD = { type: 'timeline', id: 'vd', title: '左端決定合不合格，右端決定先後', alt: '同一次快照。hog-c 到期 3.88 最早，但起點在 V 右邊，不合格。hog-b 到期 5.02，是唯一合格的，所以挑它。hog-a 到期 5.26，不合格', width: 390, height: 282,
  legend: '和上一節的圖同一次快照、同一把尺，單位 ms。剛發新到期日時，色條長度是 1.4 × 1024 / 權重：hog-c 0.46、hog-a 1.4、hog-b 4.3。hog-b 在那之後又跑了一點，左端右移，所以比 4.3 短。',
  items: {
    V: { shape: 'vline', x: 221, y: 151, h: 230, tone: 'accent' },
    Vt: T(221, 16, 'V = 3.35（公平線）', { tone: 'accent' }),
    n1: T(4, 75, 'hog-b', LEFT), b: { shape: 'bar', x: 86, y: 75, w: 238, tone: 'ok' }, tb: T(94, 75, '唯一合格，挑它', LEFT),
    vb: T(86, 100, 'v = 1.18', { ...LEFT, size: 14 }), db: T(324, 51, '到期 5.02', { size: 14 }),
    n2: T(4, 157, 'hog-c', LEFT), c: { shape: 'bar', x: 225, y: 157, w: 28, tone: 'warn' }, tc: T(259, 157, '最早，但不合格', LEFT),
    vc: T(225, 182, 'v = 3.42', { ...LEFT, size: 14 }), dc: T(259, 133, '到期 3.88', { size: 14 }),
    n3: T(4, 239, 'hog-a', LEFT), a: { shape: 'bar', x: 252, y: 239, w: 87, tone: 'warn', label: '不合格' },
    va: T(252, 264, 'v = 3.86', { ...LEFT, size: 14 }), da: T(339, 215, '到期 5.26', { size: 14 }),
  }, edges: {} };

P.chapter({ series: __dirname + '/series.json', n: 2 })
.recall('六個類別照順序挑。一般行程都在 fair class。現在 <code>hog-a</code>（nice 0）、<code>hog-b</code>（nice 5）、<code>hog-c</code>（nice -5）綁在同一顆 CPU，全都只想一直跑。')

.section('把 nice 值換成分配比例', {
  goal: '每個 task 有一個權重，權重比就是 CPU 時間比。',
  problem: 'nice 是 -20 到 19 的整數。「nice 低一點」到底多拿多少？如果是固定加減百分比，10 個 task 和 2 個 task 的效果會不一樣。需要一個跟人數無關的定義。' })
.p('kernel 用一張查表把 nice 換成<b>權重</b>。相鄰兩級大約差 1.25 倍：')
.code({ file: CORE, fn: 'const int sched_prio_to_weight[40] = {', focus: { m5: { has: '/*  -5 */', refs: ['w-c'] }, z: { has: '/*   0 */', refs: ['w-a'] }, p5: { has: '/*   5 */', refs: ['w-b'] } } })
.p('每個 task 拿到的比例是 <code>自己的權重 / 所有可跑 task 的權重總和</code>。三個 hog 的算法：')
.fig({ type: 'table', id: 'w', cols: ['task', 'nice', '權重', '權重 / 4480', '量到的比例'], rows: [
    { id: 'w-a', cells: ['hog-a', '0', '1024', '22.9%', '22.9%'] },
    { id: 'w-b', cells: ['hog-b', '5', '335', '7.5%', '7.4%'] },
    { id: 'w-c', cells: ['hog-c', '-5', '3121', '69.7%', '69.7%'], cls: 'hot' } ] })
.aside('<p>64 位元上 kernel 內部把權重再左移 10 位（<code>scale_load</code>），nice 0 是 <code>1 &lt;&lt; 20</code>，讓除法少損失精度。讀 GDB 輸出時記得除掉 1024。</p>', { kind: 'deep' })
.conclude('<b>nice 是相對的</b>：只有比例有意義。同樣的 nice 0，對手多了就拿得少。',
  { proof: '<code>apps/ch06-lab/trio.c</code> 量到 22.9%、7.4%、69.7%。', cite: [CORE, 'const int sched_prio_to_weight[40] = {'] })

.section('讓權重小的錶走得比較快', {
  goal: '用一個時間軸比較不同權重的 task：誰的值小，誰就被虧待得多。',
  problem: '課本的 RR 給大家一樣長的時間片。要按權重分，可以給不同長度，但 task 會睡覺、醒來、進出，每次都重算每個人的時間片很麻煩。能不能讓每個 task 只記一個自己的數字？' })
.p('每個 <code>sched_entity</code>（排程器眼中的 task）有一個 <code>vruntime</code>。task 跑了 <code>delta_exec</code> 奈秒，<code>vruntime</code> 增加的量要除以權重：')
.code({ file: F, fn: 'static inline u64 calc_delta_fair(u64 delta, struct sched_entity *se)', focus: { nz: 'if (se->h_load.weight != NICE_0_LOAD)', calc: '__calc_delta(delta, NICE_0_LOAD, &se->h_load);' } })
.code({ file: F, fn: 'static void update_curr(struct cfs_rq *cfs_rq)', from: 'delta_exec = update_se(rq, curr);', to: 'resched = update_deadline(cfs_rq, curr);', title: 'update_curr()（節錄）', focus: {
    real: 'delta_exec = update_se(rq, curr);', virt: { has: 'curr->vruntime += calc_delta_fair(delta_exec, curr);', refs: ['vt-c', 'vt-a', 'vt-b'] } } })
.p('意思是 <code>vruntime 增量 = 實際時間 × 1024 / 權重</code>。nice 0 的虛擬時間等於實際時間。')
.p('下圖讓三個 task 各跑一樣久，看它們的錶各走多少：')
.fig(VT)
.p('反過來，要讓三支錶都前進 2.5 ms，'+r('vt-c','hog-c')+' 得跑 7.6 ms，'+r('vt-a','hog-a')+' 跑 2.5 ms，'+r('vt-b','hog-b')+' 只跑 0.8 ms。數字和圖上剛好對調：圖比的是跑一樣久，這裡比的是錶走一樣多。大家的 vruntime 齊頭並進，實際時間就自然按權重分。')
.p('<code>h_load</code> 是「折算過群組之後的權重」。task 在最上層時等於自己的權重；在 cgroup 裡時要逐層折算，可能變小，也可能變大（第 6 回）。')
.aside('<p><code>vruntime</code> 是 <code>u64</code>，一直加會繞回。比較一律用 <code>vruntime_cmp()</code>，它把差值轉成 <code>s64</code> 再看正負號。自己寫 <code>a-&gt;vruntime &lt; b-&gt;vruntime</code> 在繞回時會判錯。</p>', { kind: 'deep' })
.conclude('<b>手法：把「按比例分配」換算成「讓一個數字保持一致」</b>，每個 task 只管自己的帳。',
  { proof: 'GDB 記錄：<code>hog-c</code> 跑 2.46 ms，<code>vruntime</code> 前進 0.806 ms，等於 2.46×1024/3121。' })

.section('算出公平的平均值在哪裡', {
  goal: '得到一個基準 V：在理想的機器上，每個 task 的虛擬時間都該等於它。',
  problem: '只比大小能知道誰最落後，不知道某個 task 是「欠它」還是「它已經多拿」。需要一個中間線。task 數量隨時在變，又不能每次把整個佇列加一遍。' })
.p('中間線是 vruntime 的<b>加權平均</b>：')
.p('<code>V = Σ(wᵢ·vᵢ) / Σwᵢ</code>')
.p('直接乘會溢位，因為 <code>vᵢ</code> 很大。改用相對某個參考點 <code>v0</code>（<code>zero_vruntime</code>）的差值，並且在 task 進出樹時增減兩個累加器：')
.code({ file: F, fn: '__sum_w_vruntime_add(struct cfs_rq *cfs_rq, struct sched_entity *se)', from: 'unsigned long weight = avg_vruntime_weight', to: 'cfs_rq->sum_weight += weight;', focus: {
    key: 's64 w_vruntime, key = entity_key(cfs_rq, se);', s: 'cfs_rq->sum_w_vruntime += w_vruntime;', w: 'cfs_rq->sum_weight += weight;' } })
.p('要 V 的時候再除一次。正在跑的 <code>curr</code> <b>不在樹裡、也不在累加器裡</b>，要另外補上：')
.code({ file: F, fn: 'u64 avg_vruntime(struct cfs_rq *cfs_rq)', from: 'if (weight) {', to: 'delta = div64_long(runtime, weight);', title: 'avg_vruntime()（節錄）', focus: {
    sum: { has: 's64 runtime = cfs_rq->sum_w_vruntime;', refs: ['av-tree'] }, cur: { has: 'runtime += entity_key(cfs_rq, curr) * w;', refs: ['av-curr'] }, div: 'delta = div64_long(runtime, weight);' } })
.fig({ type: 'struct', id: 'av', structs: [ { name: 'struct cfs_rq（累加器）', fields: [
    { id: 'av-zero', name: 'zero_vruntime', note: '參考點 v0，跟著 V 移動' },
    { id: 'av-tree', name: 'sum_w_vruntime', note: '樹上 entity 的 Σ(v−v0)·w' },
    { id: 'av-w', name: 'sum_weight', note: '樹上 entity 的 Σw' },
    { id: 'av-curr', name: 'curr', note: '正在跑的那個，算平均時另外加', cls: 'hot' } ] } ] })
.aside('<p>改 fair.c 時最容易踩的就是這條：<b>任何改動樹上 entity 的 vruntime 或權重的地方，都要先移出累加器、改完再加回</b>。<code>reweight_eevdf()</code> 就是先 <code>__dequeue_entity()</code>，改完再 <code>__enqueue_entity()</code>。</p>', { kind: 'warn' })
.conclude('<b>手法：維護兩個累加器，平均值隨時 O(1) 取得。</b>',
  { proof: '<code>verify/run.sh ch06-pick-b1</code>：<code>sum_weight</code> 等於樹上各 entity 權重和（<code>curr</code> 不計），輸出 <code>1</code>。' })

.section('判斷一個 task 有沒有資格被挑', {
  goal: '只讓「還沒拿夠」的 task 參加挑選。',
  problem: '有些 task 剛剛跑超過了自己的份。若它 deadline 又很早，會一直插隊。需要一個門檻。' })
.p('<b>lag</b> 是「該拿到的」減「實際拿到的」，換成虛擬時間就是 <code>V − vᵢ</code>。lag ≥ 0 代表 kernel 欠它，稱為 <b>eligible</b>（合格）。也就是 <code>vᵢ ≤ V</code>。下圖把三個 hog 和 V 放在同一條軸上，看誰在線的哪一邊：')
.fig(LAG)
.p('把三個 lag 各乘上自己的權重再相加，會是 0：'+r('lag-b','hog-b')+' 被欠的 728，等於 '+r('lag-c','hog-c')+' 多拿的 209 加上 '+r('lag-a','hog-a')+' 多拿的 520（四捨五入造成差 1）。有人多拿，就有人被欠。')
.p('程式不做除法，把 <code>vᵢ ≤ V</code> 的兩邊同乘總權重：')
.code({ file: F, fn: 'static int vruntime_eligible(struct cfs_rq *cfs_rq, u64 vruntime)', from: 'struct sched_entity *curr = cfs_rq->curr;', to: 'key = vruntime_op(vruntime, "-", cfs_rq->zero_vruntime);', focus: {
    cur: 'avg += entity_key(cfs_rq, curr) * weight;', key: 'key = vruntime_op(vruntime, "-", cfs_rq->zero_vruntime);' }, title: 'vruntime_eligible()（前半：湊出 Σ 和 W）' })
.code({ file: F, fn: 'static int vruntime_eligible(struct cfs_rq *cfs_rq, u64 vruntime)', from: '#ifdef CONFIG_ARCH_SUPPORTS_INT128', to: 'return avg >= (__int128)key * load;', title: 'vruntime_eligible()（節錄：64 位元的比較）', focus: { cmp: 'return avg >= (__int128)key * load;' } })
.p('<code>avg &gt;= key * load</code> 就是「平均 ≥ 我」。用 128 位元是因為兩個大數相乘可能超過 64 位元。')
.p('課本沒有這個概念：它的作用是限制「提早拿」。一個 task 只有在沒超支時，才能靠早 deadline 搶先。')
.conclude('<b>eligible ⇔ vruntime ≤ 加權平均</b>。多拿的人要等別人追上來。',
  { proof: '下面驗收的快照裡，<code>hog-c</code> 的 deadline 最早，但 <code>v=3.419 &gt; V=3.352</code>，因此沒被挑中。' })

.section('給每個 task 一張到期日', {
  goal: '在合格的人之間分先後，而且權重大的、要求短的排前面。',
  problem: '合格的可能有很多個。只看 lag 會讓想要快速回應的 task 沒有表達方式。' })
.p('每個 task 有一個要求量 <code>slice</code>（預設相同），換算成虛擬時間加在起點上，就是 <b>virtual deadline</b>：<code>dᵢ = vᵢ + slice × 1024 / wᵢ</code>。vruntime 走到 deadline，代表這次要求做完了，發下一張：')
.code({ file: F, fn: 'static bool update_deadline(struct cfs_rq *cfs_rq, struct sched_entity *se)', from: 'if (vruntime_cmp(se->vruntime, "<", se->deadline))', to: 'return true;', focus: {
    not: 'if (vruntime_cmp(se->vruntime, "<", se->deadline))', slice: 'se->slice = sysctl_sched_base_slice;', dl: { has: 'se->deadline = se->vruntime + calc_delta_fair(se->slice, se);', refs: ['vd-c', 'vd-a', 'vd-b'] } } })
.p('下圖的色條從 v 畫到 deadline。先看左端在不在 V 左邊，再比右端誰最早：')
.fig(VD)
.p(r('vd-c','hog-c')+' 到期最早，但它不合格，所以輪到 '+r('vd-b','hog-b')+'。要是合格的不只一個，才比誰的右端早。')
.p('預設 <code>base_slice</code> 是 0.7 ms 乘上 <code>1 + log2(CPU 數)</code>（CPU 數上限 8）。這台 2 核的機器是 1.4 ms。')
.aside('<p>名字叫 slice，但它是「一次要求多少」，不是保證跑滿、也不是一定跑完就換。第 3 回會看到實際一段常常比它長，因為換人只發生在 tick 或喚醒時。</p>', { kind: 'warn' })
.conclude('<b>公平靠 lag，先後靠 deadline</b>：兩件事用兩個數字，各自調整互不干擾。',
  { proof: '<code>verify/run.sh ch06-class-b1</code>：<code>sysctl_sched_base_slice=1400000</code>。', cite: [[F, 'unsigned int sysctl_sched_base_slice'], [F, 'factor = 1 + ilog2(cpus);']] })

.section('改權重時不讓任何人佔便宜', {
  goal: 'task 的 nice 改了，它的欠帳大小不變，目前這張到期日剩下的距離立刻照新權重縮放。',
  problem: 'vruntime 和 deadline 都是「除過權重」的量。權重一變，同一個數字代表的實際時間就變了。在樹上直接改權重，累加器也會錯。' })
.p('lag 的實際意義是 <code>w × (V − v)</code>（實際時間）。要保住它，虛擬 lag 得乘上舊權重除以新權重：')
.code({ file: F, fn: 'rescale_entity(struct sched_entity *se, unsigned long weight, bool rel_vprot)', from: 'se->vlag = div64_long(se->vlag * old_weight, weight);', to: 'se->deadline = div64_long(se->deadline * old_weight, weight);', title: 'rescale_entity()（節錄）', skip: [['* DEADLINE', "= V  + (d - V)*w/w'"]], focus: { l: 'se->vlag = div64_long(se->vlag * old_weight, weight);', d: 'se->deadline = div64_long(se->deadline * old_weight, weight);' } })
.p('前後順序是固定的：算出相對量，移出累加器和樹，改權重，再放回：')
.code({ file: F, fn: 'static void reweight_eevdf(struct cfs_rq *cfs_rq, struct sched_entity *se,', from: 'cfs_rq->h_nr_queued--;', to: 'update_load_set(&se->h_load, weight);', title: 'reweight_eevdf()（節錄）', focus: { r: 'rescale_entity(se, weight, rel_vprot);', s: 'update_load_set(&se->h_load, weight);' } })
.conclude('<b>手法：改參數前先把狀態換成跟參數無關的量（lag），改完再換回來。</b>',
  { proof: '原始碼註解的兩個推論：重設權重時 vruntime 要調整，加權平均 V 不變。', cite: [F, 'COROLLARY #2: Re-weight does NOT affect weighted average'] })

.verify('<p>三個 hog 在跑時，GDB 記下 CPU 1 上連續的挑選，資料在 <code>apps/ch06-lab/pick.json</code>。<code>apps/ch06-lab/trace.sh</code> 可以重錄，但它會覆寫這個檔，終端機也不印下表；數值每次開機不同。下面是第 5 次（時間以第一次快照的最小值為 0，單位 ms）：</p>' +
  '<pre>V = 3.352\nhog-c  v= 3.419  deadline= 3.878  eligible=0\nhog-b  v= 1.178  deadline= 5.024  eligible=1   &lt;- 挑它\nhog-a  v= 3.859  deadline= 5.259  eligible=0</pre>' +
  '<p>對照總目標：<code>hog-b</code> 權重最小、deadline 很遠，但只有它合格，所以輪到它。長期比例則由 vruntime 的增速決定，量到 22.9%、7.4%、69.7%。</p>')
.next('帳本有了。挑的時候要在所有 task 中找「合格且 deadline 最早」的那個。下回看那棵樹怎麼排、怎麼剪枝。')
.emit();
