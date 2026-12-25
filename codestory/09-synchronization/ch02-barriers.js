'use strict';
const C = require('./common.js');
const P = C.b1(); const r = C.r;
const RW = 'include/asm-generic/rwonce.h';
const BAR = 'arch/arm64/include/asm/barrier.h';
const CORE = 'kernel/sched/core.c';
const MBD = 'Documentation/memory-barriers.txt';
const MP = 'tools/memory-model/litmus-tests/MP+pooncerelease+poacquireonce.litmus';
const SB = 'tools/memory-model/litmus-tests/SB+fencembonceonces.litmus';

P.chapter({ series: C.series, n: 2 })
.recall('上回說到，atomic 保證一個變數的「讀、改、寫」不被打斷，但沒回傳值的版本完全不保證順序。現在看兩個變數。')

.section('先在真的 CPU 上看到亂序', {
  goal: '量到「程式裡先做的事，別顆 CPU 後看到」。',
  problem: '課本的並行分析假設<b>循序一致</b>：大家看到同一個交錯順序，每顆 CPU 照程式順序做。如果這是真的，下面兩個結果永遠不會出現。' })
.p('兩個經典的小測試。<b>MP</b>（message passing）：一邊寫資料再插旗，另一邊看到旗子再讀資料。<b>SB</b>（store buffering）：兩邊各寫自己的旗子，再讀對方的。')
.fig({ type: 'table', id: 'tests', cols: ['測試', 'CPU0', 'CPU1', '循序一致時不可能'], rows: [
    { id: 't-mp', cells: ['MP', '<code>x=1; y=1;</code>', '<code>r0=y; r1=x;</code>', '<code>r0=1, r1=0</code>（看到旗子卻沒看到資料）'] },
    { id: 't-sb', cells: ['SB', '<code>x=1; r0=y;</code>', '<code>y=1; r1=x;</code>', '<code>r0=0, r1=0</code>（兩邊都沒看到對方）'] } ] })
.p('QEMU 是軟體模擬，不能拿來看記憶體序。所以 <code>apps/ch09-litmus</code> 是使用者空間程式，直接在 VM 裡的實體 arm64 kernel上跑，每種寫法 200 萬次：')
.p('<pre>gcc -O2 -static -pthread -o litmus apps/ch09-litmus/litmus.c && ./litmus\n\nSB  只有 compiler barrier  r0=0 r1=0 : 5 / 2000000\nSB  中間加 dmb ish        r0=0 r1=0 : 0 / 2000000\nMP  只有 compiler barrier  r0=1 r1=0 : 2 / 2000000\nMP  release / acquire        r0=1 r1=0 : 0 / 2000000</pre>')
.p(`${r('t-sb', 'SB')} 出現了 5 次，${r('t-mp', 'MP')} 出現了 2 次。`)
.aside('<p>次數很小而且每次不同。同一台機器連跑三次，另外兩次是 SB 0 次和 1 次，MP 都是 0 次。這正是這類 bug 難抓的原因：測 600 萬次沒事，不代表正確。</p><p>加了屏障那兩列的 0 是「沒觀察到」，不是證明。證明要靠本回最後的模型檢查。</p>', { kind: 'warn' })
.conclude('亂序不是理論。<b>寫無鎖程式要假設任何沒被明確排序的兩次存取都可能反過來。</b>',
  { proof: '實體 arm64 上 200 萬次：SB 禁止結果出現 5 次，MP 出現 2 次（<code>apps/ch09-litmus/output.txt</code>）。' })

.section('先管住編譯器', {
  goal: '讓編譯器真的照你寫的次數和順序去存取共享變數。',
  problem: '還沒輪到 CPU，編譯器就可能先動手：把迴圈裡的載入提到迴圈外、把兩次寫合併、把一次寫拆兩次。單 thread 下這些都合法。' })
.p('kernel 有兩個工具。<code>barrier()</code> 是一行空的 inline assembly，告訴編譯器「記憶體可能全變了」：')
.code({ file: 'include/linux/compiler.h', fn: '/* Optimization barrier */', end: '# define barrier() __asm__ __volatile__("": : :"memory")', title: 'barrier()（節錄）', focus: { b: '# define barrier() __asm__ __volatile__("": : :"memory")' } })
.p('它<b>不產生任何指令</b>，CPU 照樣可以亂序。另一個工具只針對單一變數：')
.code({ file: RW, fn: '#define __READ_ONCE(x)', end: '} while (0)', title: 'READ_ONCE / WRITE_ONCE（節錄）', focus: { rd: '#define __READ_ONCE(x)	(*(const volatile __unqual_scalar_typeof(x) *)&(x))', wr: '*(volatile typeof(x) *)&(x) = (val);' },
  note: '中間的 <code>compiletime_assert_rwonce_type</code> 限制型別大小：太大的型別不能用一次存取完成。' })
.p('轉成 <code>volatile</code> 指標再存取：編譯器必須真的做、只做一次、整個做。迴圈 <code>while (!READ_ONCE(flag)) cpu_relax();</code> 少了它，編譯器可以只讀一次 <code>flag</code>，然後無限迴圈。')
.aside('<p>文件列了一長串編譯器可以做的事：合併連續載入、重讀、虛構寫入、拆成多次較小的存取。它們在 <code>Documentation/memory-barriers.txt</code> 的 COMPILER BARRIER 一節，寫共享資料前值得讀一次。</p><p>KCSAN（資料競爭偵測器）也把 <code>READ_ONCE</code>/<code>WRITE_ONCE</code> 當作「我知道這裡有並行存取」的標記。</p>', { kind: 'deep' })
.conclude('共享且沒有鎖保護的變數，<b>讀寫一律用 <code>READ_ONCE</code>/<code>WRITE_ONCE</code></b>。它們只管編譯器，不管 CPU。',
  { proof: '上一節 litmus 的「只有 compiler barrier」列：編譯器順序沒問題，CPU 仍讓禁止結果出現。', cite: [MBD, 'The READ_ONCE() and WRITE_ONCE() functions can prevent any number of'] })

.section('用一對單向屏障傳資料', {
  goal: '一方發布資料，另一方看到旗子時，保證也看到資料。',
  problem: 'MP 需要兩個保證：寫方「資料先於旗子」，讀方「旗子先於資料」。完整屏障做得到，但它還順便擋了我們不需要擋的組合。' })
.p('<b>release</b> 是「我之前的存取，不能跑到這次寫入之後」。<b>acquire</b> 是「我之後的存取，不能跑到這次讀取之前」。arm64 各有一條指令：')
.code({ file: BAR, fn: '#define __smp_store_release(p, v)', end: 'case 2:', title: '__smp_store_release()（前半）', focus: { st: 'asm volatile ("stlrb %w1, %0"' } })
.code({ file: BAR, fn: '#define __smp_load_acquire(p)', end: 'case 2:', title: '__smp_load_acquire()（前半）', focus: { ld: 'asm volatile ("ldarb %w0, %1"' } })
.p('這是 1 位元組的分支，其他大小只是換 <code>stlr</code>/<code>ldar</code> 的寬度。<code>st<b>l</b>r</code> 的 l 是 release，<code>ld<b>a</b>r</code> 的 a 是 acquire。')
.p('下圖看兩邊各擋哪個方向。資料剛好都在被擋的那一側。')
.fig({ type: 'tree', id: 'mpf',
  title: '各擋一個方向，合起來剛好夠傳資料',
  alt: '左邊的 release 擋住前面的寫資料往下移，右邊的 acquire 擋住後面的讀資料往上移；反方向的移動兩邊都准',
  width: 390, height: 270,
  legend: '由上往下是程式順序。紅字是不准的移動，綠字是准的移動。',
  items: {
    l0: { shape: 'text', x: 95, y: 20, label: 'CPU0：發布', size: 14 },
    l1: { shape: 'text', x: 295, y: 20, label: 'CPU1：取用', size: 14 },
    w1: { shape: 'box', x: 95, y: 60, w: 140, h: 40, label: '寫資料 x = 1', tone: 'accent' },
    n1: { shape: 'text', x: 95, y: 100, label: '✕ 不准往下移', size: 14, tone: 'red' },
    w2: { shape: 'box', x: 95, y: 144, w: 140, h: 46, label: 'release', sub: '寫旗子 y = 1', tone: 'warn' },
    n2: { shape: 'text', x: 95, y: 188, label: '↑ 可以往上移', size: 14, tone: 'ok' },
    w3: { shape: 'box', x: 95, y: 228, w: 140, h: 40, label: '之後的存取' },
    r0: { shape: 'box', x: 295, y: 60, w: 140, h: 40, label: '之前的存取' },
    n3: { shape: 'text', x: 295, y: 100, label: '↓ 可以往下移', size: 14, tone: 'ok' },
    r1: { shape: 'box', x: 295, y: 144, w: 140, h: 46, label: 'acquire', sub: '讀到 y = 1', tone: 'warn' },
    n4: { shape: 'text', x: 295, y: 188, label: '✕ 不准往上移', size: 14, tone: 'red' },
    r2: { shape: 'box', x: 295, y: 228, w: 140, h: 40, label: '讀資料 x', tone: 'accent' } },
  edges: { 'w2-r1': { from: 'w2', to: 'r1' } },
  hot: ['n1', 'n4'] })
.p('只有當 acquire 真的讀到 release 寫的值，左邊的資料才保證看得到。圖中的「可以」是 kernel 介面允許的移動，某些 CPU 會擋得更多。')
.p('排程器裡有一對真實例子。一個 task 切走時，原 CPU 最後寫 <code>on_cpu = 0</code>；另一顆 CPU 要喚醒它時先等這個 0：')
.code({ file: CORE, fn: 'static inline void finish_task(struct task_struct *prev)', focus: { rel: 'smp_store_release(&prev->on_cpu, 0);' } })
.p('喚醒端在 <code>try_to_wake_up()</code> 用 <code>smp_cond_load_acquire(&amp;p-&gt;on_cpu, !VAL)</code> 配對：「等到條件成立的那次讀取」帶 acquire。註解寫明這讓被喚醒的 task 看到自己睡前的所有寫入。')
.aside('<p>kernel 慣例：<b>每個屏障都要有註解，寫明它和誰配對</b>。<code>finish_task()</code> 的 “Pairs with …” 就是樣板。review 時看到沒有註解的屏障，通常會被要求補。</p>', { kind: 'note' })
.conclude('<b>手法：發布資料用 release，取用用 acquire，兩邊成對，註解互指。</b>',
  { proof: 'litmus 的 MP：release/acquire 版 200 萬次沒有出現 <code>r0=1 r1=0</code>。', cite: [CORE, 'Pairs with the smp_store_release() in finish_task().'] })

.section('只有完整屏障擋得住雙方互看', {
  goal: '分清哪些形狀用 acquire/release 就夠，哪些一定要 <code>smp_mb()</code>。',
  problem: 'SB 的兩邊都是「先寫，後讀」。release 擋的是「之前的不能往後」，acquire 擋的是「之後的不能往前」。寫 A 後讀 B 這個方向，兩者都沒管到。' })
.p('arm64 的 SMP 屏障是三種 <code>dmb</code>（data memory barrier）：')
.code({ file: BAR, fn: '#define __smp_mb()', end: '#define __smp_wmb()	dmb(ishst)', title: 'arm64 SMP 屏障', focus: { mb: { has: '#define __smp_mb()	dmb(ish)', refs: ['b-mb'] }, rmb: { has: '#define __smp_rmb()	dmb(ishld)', refs: ['b-rmb'] }, wmb: { has: '#define __smp_wmb()	dmb(ishst)', refs: ['b-wmb'] } } })
.fig({ type: 'table', id: 'bars', cols: ['kernel API', 'arm64', '擋什麼'], rows: [
    { id: 'b-mb', cells: ['<code>smp_mb()</code>', '<code>dmb ish</code>', '前面任何存取 vs 後面任何存取（含寫→讀）'] },
    { id: 'b-rmb', cells: ['<code>smp_rmb()</code>', '<code>dmb ishld</code>', '前面的讀 vs 後面的讀'] },
    { id: 'b-wmb', cells: ['<code>smp_wmb()</code>', '<code>dmb ishst</code>', '寫 vs 寫'] },
    { cells: ['<code>smp_store_release()</code>', '<code>stlr</code>', '之前的存取不能越過它往後'] },
    { cells: ['<code>smp_load_acquire()</code>', '<code>ldar</code>', '之後的存取不能越過它往前'] } ],
  caption: '右欄是 kernel API 的保證。<code>dmb ishld</code> 在硬體上還擋讀→寫，但 <code>smp_rmb()</code> 沒有承諾，不可依賴。<code>ish</code> 是 inner shareable：範圍是同一套 OS 管的所有 CPU。和裝置打交道用另一組 <code>dma_*</code>、<code>mb()</code>。' })
.p('典型的 SB 就是睡眠和喚醒：睡的一方「寫自己的狀態，再檢查條件」，喚醒方「寫條件，再檢查對方狀態」。兩邊都需要完整屏障，否則兩邊都看到舊值，喚醒就丟了。所以 <code>set_current_state()</code> 附帶 <code>smp_mb()</code>。喚醒的一方，<code>wake_up_process()</code> 會在讀對方狀態之前執行完整屏障。<code>wake_up()</code> 只有真的叫醒人時才保證有，所以不能拿它當自己程式的 <code>smp_mb()</code>；先用 <code>waitqueue_active()</code> 看有沒有人在等時，要自己加。', { cite: ['Documentation/memory-barriers.txt', 'wake_up_process() always executes a general memory barrier.'] })
.p('Ch7 第 2 回的 <code>miss</code> 圖只看程式順序。下圖補上 CPU 的部分：順序都寫對了，看寫入什麼時候才送到記憶體。')
.fig({ type: 'anim', id: 'sb',
  title: '寫入太晚送到，兩邊就都讀到舊值',
  alt: '兩顆 CPU 的寫入都還留在自己這邊，就先讀到對方的舊值；兩邊都加上完整屏障後，寫入先送到記憶體，才准讀',
  width: 390, height: 330,
  code: { cite: 'tools/memory-model/litmus-tests/SB+fencembonceonces.litmus',
    lines: ['WRITE_ONCE(*x, 1);', 'smp_mb();', 'r0 = READ_ONCE(*y);'] },
  legend: '簡化模型，真實 CPU 亂序的原因不只這一種。程式碼是等待者那一邊，喚醒者把 x、y 對調。「沒有屏障」那幾步，請當作 smp_mb() 那一行不存在。',
  items: {
    t0: { shape: 'text', x: 95, y: 18, label: '等待者（CPU0）', size: 14 },
    t1: { shape: 'text', x: 295, y: 18, label: '喚醒者（CPU1）', size: 14 },
    r0: { shape: 'box', x: 95, y: 56, w: 160, h: 40, label: '還沒讀 y', tone: 'plain' },
    r1: { shape: 'box', x: 295, y: 56, w: 160, h: 40, label: '還沒讀 x', tone: 'plain' },
    b0: { shape: 'box', x: 95, y: 116, w: 160, h: 44, label: '還沒送出：無', tone: 'plain' },
    b1: { shape: 'box', x: 295, y: 116, w: 160, h: 44, label: '還沒送出：無', tone: 'plain' },
    f: { shape: 'box', x: 195, y: 228, w: 366, h: 100 },
    x: { shape: 'box', x: 95, y: 216, w: 150, h: 48, label: 'x = 0', sub: '1：我要睡了', tone: 'plain' },
    y: { shape: 'box', x: 295, y: 216, w: 150, h: 48, label: 'y = 0', sub: '1：條件成立', tone: 'plain' },
    fn: { shape: 'text', x: 195, y: 262, label: '記憶體（大家看得到）', size: 14 },
    res: { shape: 'text', x: 195, y: 306, label: '沒有屏障', size: 15 } },
  edges: { 'b0-x': { from: 'b0', to: 'x' }, 'b1-y': { from: 'b1', to: 'y' } },
  hidden: ['b0-x', 'b1-y'],
  steps: [
    { say: '先看沒有屏障的情況。兩邊都是先寫自己的，再讀對方的。x、y 一開始都是 0。' },
    { say: '等待者寫 x = 1，喚醒者寫 y = 1。兩個值都先留在自己這邊，記憶體還是 0。', line: 0,
      set: { b0: { label: '還沒送出：x = 1', tone: 'warn' }, b1: { label: '還沒送出：y = 1', tone: 'warn' } }, hot: ['b0', 'b1'] },
    { say: '沒人叫它們等，兩邊接著讀對方。讀到的都是舊的 0。', line: 2,
      set: { r0: { label: '讀到 y = 0', tone: 'red' }, r1: { label: '讀到 x = 0', tone: 'red' } }, hot: ['r0', 'r1'] },
    { say: '寫入這時才送到，太晚了。等待者以為條件沒成立，去睡；喚醒者以為沒人要睡，不叫。',
      set: { b0: { label: '還沒送出：無', tone: 'plain' }, b1: { label: '還沒送出：無', tone: 'plain' }, x: { label: 'x = 1' }, y: { label: 'y = 1' }, res: { label: '沒有屏障：喚醒丟了' } },
      show: ['b0-x', 'b1-y'], hot: ['b0-x', 'b1-y'] },
    { say: '全部歸零重來。這次兩邊的寫和讀中間都有 smp_mb()。',
      set: { r0: { label: '還沒讀 y', tone: 'plain' }, r1: { label: '還沒讀 x', tone: 'plain' }, x: { label: 'x = 0' }, y: { label: 'y = 0' }, res: { label: '兩邊都有 smp_mb()' } },
      hide: ['b0-x', 'b1-y'] },
    { say: '兩邊一樣先寫，值一樣先留在自己這邊。', line: 0,
      set: { b0: { label: '還沒送出：x = 1', tone: 'warn' }, b1: { label: '還沒送出：y = 1', tone: 'warn' } }, hot: ['b0', 'b1'] },
    { say: '屏障不准後面的讀先做。要等寫入送到、大家都看得到，才能往下。', line: 1,
      set: { b0: { label: '還沒送出：無', tone: 'plain' }, b1: { label: '還沒送出：無', tone: 'plain' }, x: { label: 'x = 1' }, y: { label: 'y = 1' } },
      show: ['b0-x', 'b1-y'], hot: ['b0-x', 'b1-y'] },
    { say: '現在才讀，這次兩邊都讀到 1。等待者不睡，喚醒者也知道要叫。', line: 2,
      set: { r0: { label: '讀到 y = 1', tone: 'ok' }, r1: { label: '讀到 x = 1', tone: 'ok' }, res: { label: '兩邊都有 smp_mb()：沒漏掉' } },
      hide: ['b0-x', 'b1-y'], hot: ['r0', 'r1'] } ] })
.p('兩邊的寫入就算一先一後送到，後送到的那邊讀的時候，對方的值已經在了，所以至少一邊會讀到 1。只有一邊加屏障時，另一邊仍可能太早讀到舊值，所以兩邊都要。')
.aside('<p>還有兩種不用屏障指令的順序：<b>address dependency</b>（用讀到的指標去解參考），和 <b>control dependency</b>（依讀到的值決定要不要寫）。後者只保證「讀→寫」，不保證「讀→讀」，而且編譯器看不懂它，很容易被最佳化掉。用之前讀 <code>memory-barriers.txt</code> 的 CONTROL DEPENDENCIES。</p>', { kind: 'deep' })
.conclude('「先寫我的、再讀你的」這種互相檢查，<b>兩邊都要 <code>smp_mb()</code></b>。acquire/release 不夠。',
  { proof: 'litmus 的 SB：加 <code>dmb ish</code> 後 200 萬次 0 次，沒加時出現 5 次。', cite: ['include/linux/sched.h', 'smp_store_mb(current->__state, (state_value));'] })

.section('讓等待的 CPU 停下來而不是狂讀', {
  goal: '一顆 CPU 等另一顆改某個變數時，不要一直發出載入。',
  problem: '<code>while (!READ_ONCE(flag)) ;</code> 是正確的，但很浪費：它不停地讀同一個位置。鎖的等待迴圈遍布整個 kernel，需要一個統一又省的寫法。' })
.p('kernel 把它包成 <code>smp_cond_load_acquire(ptr, cond)</code>：一直讀到條件成立，成立的那次讀取帶 acquire。條件裡用 <code>VAL</code> 代表剛讀到的值。arm64 有自己的版本：')
.code({ file: BAR, fn: '#define smp_cond_load_acquire(ptr, cond_expr)', title: 'smp_cond_load_acquire()（節錄）', focus: {
    ld: 'VAL = smp_load_acquire(__PTR);', c: 'if (cond_expr)', w: { has: '__cmpwait_relaxed(__PTR, VAL);', refs: ['w-wfe'] } } })
.p('條件不成立時呼叫 <code>__cmpwait_relaxed()</code>。它的 kernel 是這幾條指令：')
.code({ file: 'arch/arm64/include/asm/cmpxchg.h', fn: '#define __CMPWAIT_CASE(w, sfx, sz)', near: 213, end: ': [val] "r" (val));', title: '__cmpwait 巨集（節錄）', focus: {
    lx: { has: 'ldxr', refs: ['w-ld'] }, cmp: 'cbnz', wfe: { has: '"	wfe\\n"', refs: ['w-wfe'], near: 225 } } })
.fig({ type: 'flow', id: 'wfe', nodes: [
    { id: 'w-ld', label: 'ldxr 讀值', sub: '同時盯住這條 cache line', col: 1, row: 1, kind: 'code' },
    { id: 'w-wfe', label: 'wfe', sub: '暫停，直到有事件', col: 1, row: 2, kind: 'hw' },
    { id: 'w-wr', label: '別的 CPU 寫入', sub: '獨佔登記失效', col: 2, row: 2, kind: 'note' },
    { id: 'w-re', label: '醒來，回頭重讀', col: 1, row: 3, kind: 'code' } ],
  edges: [ { from: 'w-ld', to: 'w-wfe', kind: 'pass' }, { from: 'w-wr', to: 'w-wfe', kind: 'data', label: '事件' }, { from: 'w-wfe', to: 'w-re', kind: 'pass' } ] })
.p('<code>wfe</code>（wait for event）讓 CPU 停著。<code>ldxr</code> 建立的獨佔登記被別人的寫入打掉時，硬體會產生事件把它叫醒。所以它等的是「這個位置被寫了」，不必一直讀。前面的 <code>sevl; wfe</code> 是先把可能殘留的事件清掉。')
.aside('<p>別的架構多半用通用版：迴圈加 <code>cpu_relax()</code>。所以寫可攜的程式要用 <code>smp_cond_load_*</code> 這個介面，不要自己寫 <code>wfe</code>。QEMU TCG 下量不出省了多少，本章不提數字。</p>', { kind: 'deep' })
.conclude('<b>手法：等某個值改變時，用 <code>smp_cond_load_acquire()</code>，不要手寫讀取迴圈。</b>下一回的 spinlock 全靠它。',
  { proof: 'arm64 版本的迴圈本體是 <code>smp_load_acquire</code>、判斷、<code>__cmpwait_relaxed</code>（內含 <code>ldxr</code> 與 <code>wfe</code>）。', cite: ['arch/arm64/include/asm/barrier.h', '#define smp_cond_load_acquire(ptr, cond_expr)'] })

.section('讓「我覺得這樣安全」變成可以檢查', {
  goal: '不靠跑很多次，而是列舉模型允許的所有結果。',
  problem: '上面的 0 次只是沒撞到。kernel 要在很多種 CPU 上正確，需要一個比任何一顆 CPU 都明確的規格。' })
.p('<code>tools/memory-model/</code> 是 <b>LKMM</b>（Linux-kernel memory model）：用形式語言寫的記憶體模型。工具 <code>herd7</code> 對一個小測試（litmus test）窮舉所有合法執行。kernel 附的 MP 測試長這樣：')
.code({ file: MP, fn: 'P0(int *buf, int *flag)', end: 'exists (1:r0=1 /\\ 1:r1=0)', title: 'MP+pooncerelease+poacquireonce.litmus（節錄）', focus: {
    rel: 'smp_store_release(flag, 1);', acq: 'r0 = smp_load_acquire(flag);', ex: 'exists (1:r0=1 /\\ 1:r1=0)' } })
.p('<code>exists</code> 寫的是「壞結果」。<code>herd7</code> 回答它有沒有任何一種合法執行能達到。實跑 kernel 附的四個測試（herd7 7.58，<code>apps/ch09-litmus/herd7-output.txt</code>）：')
.p('<pre>cd tools/memory-model\nherd7 -conf linux-kernel.cfg litmus-tests/SB+poonceonces.litmus\n\nObservation SB+poonceonces Sometimes 1 3\nObservation SB+fencembonceonces Never 0 3\nObservation MP+poonceonces Sometimes 1 3\nObservation MP+pooncerelease+poacquireonce Never 0 3</pre>')
.p('<code>Sometimes 1 3</code> 的意思是：4 種合法結果裡有 1 種是壞的。<code>Never</code> 是模型層級的保證。四列和前面實機量測的方向一致。')
.aside('<p>Ubuntu 的 <code>herdtools7</code> 套件少了模型函式庫（找不到 <code>stdlib.cat</code>）。本章另外抓 herdtools7 7.58 的原始碼，用 <code>herd7 -set-libdir &lt;原始碼&gt;/herd/libdir</code> 指過去。</p><p>litmus 只能處理很小的程式。實務是把你的協定縮成 2～4 個 thread、每個幾行，再檢查那個骨架。</p>', { kind: 'deep' })
.conclude('<b>手法：把無鎖協定縮成 litmus test，跟 patch 一起給 reviewer。</b>',
  { proof: '<code>MP+pooncerelease+poacquireonce</code> 回報 <code>Never</code>，<code>SB+poonceonces</code> 回報 <code>Sometimes</code>。', cite: ['tools/memory-model/README', 'This directory contains the memory consistency model'] })

.verify('<p>總目標是「看出缺哪個屏障，並能驗證」。三份證據對得上：</p><pre>實機   SB 無屏障 5 次   SB + dmb ish 0 次   MP 無屏障 2 次   MP rel/acq 0 次\nherd7  Sometimes        Never               Sometimes        Never</pre>')
.next('有了 atomic 和屏障，就能做鎖。最簡單的 test-and-set 在多核下很糟。下回看 kernel 的 spinlock 怎麼用 4 個位元組排隊。')
.emit();
