'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const F = 'kernel/sched/fair.c', CORE = 'kernel/sched/core.c';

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
.fig({ type: 'table', id: 'vt', cols: ['task', '實際跑', 'vruntime 增加'], rows: [
    { id: 'vt-c', cells: ['hog-c（3121）', '2.5 ms', '約 0.8 ms'], cls: 'hot' },
    { id: 'vt-a', cells: ['hog-a（1024）', '2.5 ms', '2.5 ms'] },
    { id: 'vt-b', cells: ['hog-b（335）', '2.5 ms', '約 7.6 ms'] } ],
  caption: '大家都讓 vruntime 齊頭並進，實際時間自然按權重分。' })
.p('<code>h_load</code> 是「折算過群組之後的權重」。task 在最上層時等於自己的權重；在 cgroup 裡時較小（第 6 回）。')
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
.p('<b>lag</b> 是「該拿到的」減「實際拿到的」，換成虛擬時間就是 <code>V − vᵢ</code>。lag ≥ 0 代表 kernel 欠它，稱為 <b>eligible</b>（合格）。也就是 <code>vᵢ ≤ V</code>。程式不做除法，把兩邊同乘總權重：')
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
    not: 'if (vruntime_cmp(se->vruntime, "<", se->deadline))', slice: 'se->slice = sysctl_sched_base_slice;', dl: { has: 'se->deadline = se->vruntime + calc_delta_fair(se->slice, se);', refs: ['d-c', 'd-a', 'd-b'] } } })
.fig({ type: 'table', id: 'd', cols: ['task', 'slice', 'slice 換成虛擬時間', '意義'], rows: [
    { id: 'd-c', cells: ['hog-c', '1.4 ms', '0.46 ms', '到期日近，常被挑'] },
    { id: 'd-a', cells: ['hog-a', '1.4 ms', '1.4 ms', ''] },
    { id: 'd-b', cells: ['hog-b', '1.4 ms', '4.3 ms', '到期日遠，偶爾被挑'] } ] })
.p('預設 <code>base_slice</code> 是 0.7 ms 乘上 <code>1 + log2(CPU 數)</code>（CPU 數上限 8）。這台 2 核的機器是 1.4 ms。')
.aside('<p>名字叫 slice，但它是「一次要求多少」，不是保證跑滿、也不是一定跑完就換。第 3 回會看到實際一段常常比它長，因為換人只發生在 tick 或喚醒時。</p>', { kind: 'warn' })
.conclude('<b>公平靠 lag，先後靠 deadline</b>：兩件事用兩個數字，各自調整互不干擾。',
  { proof: '<code>verify/run.sh ch06-class-b1</code>：<code>sysctl_sched_base_slice=1400000</code>。', cite: [[F, 'unsigned int sysctl_sched_base_slice'], [F, 'factor = 1 + ilog2(cpus);']] })

.section('改權重時不讓任何人佔便宜', {
  goal: 'task 的 nice 改了，它的欠帳大小不變，下一張到期日照新權重縮放。',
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
