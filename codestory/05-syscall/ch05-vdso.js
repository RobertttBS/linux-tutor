'use strict';
const { P, r, series } = require('./common.js');
const LG = 'lib/vdso/gettimeofday.c';
const H = 'include/vdso/helpers.h';
const DP = 'include/vdso/datapage.h';
const V = 'arch/arm64/kernel/vdso.c';

P.chapter({ series, n: 5 })
.recall('上回看完一趟完整的進出：<code>svc</code>、存現場、查表、做事、清待辦、<code>eret</code>。這一回看一種完全繞過這條路的「系統呼叫」。')

.section('把 kernel 的程式放進 user 的位址空間', {
  goal: '每個 process 一啟動，位址空間裡就有一段 kernel 提供的程式碼和一塊唯讀資料。',
  problem: '讀時間很頻繁：log、timeout、效能量測都在做。每次付一趟進出 kernel 的成本不划算。但時間的基準由 kernel 維護，user 不能自己生出來。需要一個「kernel 寫、user 讀」的通道。' })
.p('kernel 在 <code>exec</code> 載入程式時，多映射兩段東西。一段叫 <b>vDSO</b>（virtual dynamic shared object）：一個真正的 ELF 共享函式庫，內容跟著 kernel 映像走。另一段是它要讀的資料頁，<code>/proc/self/maps</code> 裡叫 <code>[vvar]</code>。')
.code({ file: V, fn: 'static int __setup_additional_pages(enum vdso_abi abi,', from: 'vdso_text_len = vdso_info[abi].vdso_pages << PAGE_SHIFT;', to: 'vdso_info[abi].cm);', title: '__setup_additional_pages()（節錄）', skip: [['if (IS_ERR_VALUE(vdso_base)) {', '}']], focus: {
  data: { has: 'ret = vdso_install_vvar_mapping(mm, vdso_base);', refs: ['pg-ad'] }, ctx: 'mm->context.vdso = (void *)vdso_base;', text: { has: 'VM_READ|VM_EXEC|gp_flags|', refs: ['pg-at'] } } })
.p('程式怎麼找到它？<code>exec</code> 時 kernel 在 auxiliary vector 放一項 <code>AT_SYSINFO_EHDR</code>，值就是 <code>mm-&gt;context.vdso</code>。C library 解析那份 ELF，找到 <code>__kernel_clock_gettime</code>。所有 process 映射的是<b>同一批實體頁</b>。')
.p('下圖看兩個 process 的四段映射，各自指到哪一頁：')
.fig({ type: 'tree', id: 'pg',
  title: '兩個 process 看到的是同一批實體頁',
  alt: 'process A 和 process B 的 [vvar] 都指向同一張時間資料頁，[vdso] 都指向同一份 vDSO 程式頁；kernel 只寫時間資料頁',
  width: 390, height: 282,
  legend: '同一種頁在兩個 process 裡的位址不同。[vvar] 有 4 頁（16 KiB），只畫存時間的那一頁；[vdso] 在 B1 是 2 頁（8 KiB），畫成一格。在 time namespace 裡的 process，[vvar] 的這一格會改指另一張特別的頁。',
  items: {
    pa: { shape: 'box', x: 60, y: 168, w: 108, h: 154 }, pb: { shape: 'box', x: 330, y: 168, w: 108, h: 154 },
    ph: { shape: 'box', x: 195, y: 168, w: 122, h: 154 },
    ta: { shape: 'text', x: 60, y: 262, label: 'process A', size: 14 }, tb: { shape: 'text', x: 330, y: 262, label: 'process B', size: 14 },
    tp: { shape: 'text', x: 195, y: 262, label: '實體記憶體', size: 14 },
    k: { shape: 'box', x: 195, y: 30, w: 118, h: 40, label: 'kernel' },
    ad: { shape: 'box', x: 60, y: 130, w: 84, h: 50, label: '[vvar]', sub: '唯讀' },
    at: { shape: 'box', x: 60, y: 206, w: 84, h: 50, label: '[vdso]', sub: '可執行' },
    bd: { shape: 'box', x: 330, y: 130, w: 84, h: 50, label: '[vvar]', sub: '唯讀' },
    bt: { shape: 'box', x: 330, y: 206, w: 84, h: 50, label: '[vdso]', sub: '可執行' },
    d: { shape: 'box', x: 195, y: 130, w: 104, h: 50, label: '時間資料頁', tone: 'accent' },
    t: { shape: 'box', x: 195, y: 206, w: 104, h: 50, label: 'vDSO 程式頁' } },
  edges: {
    'k-d': { from: 'k', to: 'd', label: '更新時間' },
    'ad-d': { from: 'ad', to: 'd' }, 'bd-d': { from: 'bd', to: 'd' },
    'at-t': { from: 'at', to: 't' }, 'bt-t': { from: 'bt', to: 't' } },
  hot: ['d'] })
.p('kernel 只要寫一次時間資料頁，所有 process 就都讀得到新的值。兩段映射在各個 process 裡的位址是隨機的，所以要靠 <code>AT_SYSINFO_EHDR</code> 告訴程式。')
.aside('<p>vDSO 匯出的符號和版本是穩定的 user ABI。同一份 vDSO 裡還有 <code>__kernel_rt_sigreturn</code>：上一回訊號 handler 返回時，就是回到這裡再發系統呼叫。</p>', { kind: 'deep' })
.conclude('<b>手法：把 kernel 的程式以函式庫形式借給 user</b>，介面是函式呼叫，實作仍由 kernel 版本決定。',
  { proof: '<code>/proc/self/maps</code> 有 <code>r--p … [vvar]</code>（16 KiB）和 <code>r-xp … [vdso]</code>（8 KiB）。', cite: ['Documentation/ABI/stable/vdso', 'maps an ELF DSO into that program\'s address space.'] })

.section('讓寫的人更新時不必等任何讀的人', {
  goal: 'kernel 能隨時更新時間基準，讀的一方能發現自己讀到一半被改了。',
  problem: '時間基準是好幾個欄位：秒、奈秒、換算係數、上次的計數值。讀到新舊混合會算出錯的時間。user 不能拿 kernel 的 lock；就算能，一個被換下 CPU 的 user process 拿著 lock，timer 中斷就卡住了。' })
.p('資料頁的主角是這個結構。第一個欄位就是解法：')
.code({ file: DP, fn: 'struct vdso_clock {', focus: {
  seq: { has: 'u32			seq;', refs: ['s-seq'] }, last: { has: 'u64			cycle_last;', refs: ['s-base'] }, mult: { has: 'u32			mult;', refs: ['s-mult'] }, base: { has: 'struct vdso_timestamp	basetime[VDSO_BASES];', refs: ['s-base'] } } })
.p('寫的一方（timekeeping 更新時呼叫 <code>update_vsyscall()</code>）把序號加成<b>奇數</b>、改資料、再加成<b>偶數</b>，中間用寫入 barrier 固定順序：')
.code({ file: H, fn: 'static __always_inline void vdso_write_begin(struct vdso_time_data *vd)', focus: { a: 'vdso_write_seq_begin(&vc[CS_HRES_COARSE]);', b: 'smp_wmb();' } })
.p('讀的一方等到偶數才開始，讀完再比一次：')
.code({ file: H, fn: 'static __always_inline u32 vdso_read_begin(const struct vdso_clock *vc)', focus: { w: { has: 'while (unlikely((seq = READ_ONCE(vc->seq)) & 1))', refs: ['s-seq'] }, mb: 'smp_rmb();' } })
.code({ file: H, fn: 'static __always_inline u32 vdso_read_retry(const struct vdso_clock *vc,', focus: { c: 'return unlikely(seq != start);' } })
.fig({ type: 'struct', id: 'vc', name: 'struct vdso_clock（224 位元組）', fields: [
  { id: 's-seq', name: 'seq', val: '偶數 = 穩定', note: '讀寫雙方唯一的協調', cls: 'hot' },
  { id: 's-base', name: 'cycle_last、basetime[]', val: '上次更新時的計數值與時間' },
  { id: 's-mult', name: 'mult、shift', val: '2^27、23', note: '計數值換算奈秒' } ] })
.p('把寫者和讀者放在同一條時間軸上。看讀者的兩次嘗試，各自前後讀到的序號一不一樣：')
.fig({ type: 'timeline', id: 'ov',
  title: '讀到一半被改過，前後序號就會不同',
  alt: '時間軸：寫者改資料時序號從 238 變成 239，改完變成 240。讀者第一次讀跨過這段更新，前後讀到 238 和 240，丟掉重讀；第二次讀整段都在更新之後，前後都是 240，採用',
  width: 390, height: 276,
  legend: '橫軸是時間，不按比例，序號的數字是舉例。虛線是讀者讀序號的時刻，兩條虛線之間讀資料。如果讀者來的時候序號是奇數，它會先等到偶數才開始讀資料（圖中沒有畫）。',
  items: {
    r1: { shape: 'vline', x: 118, y: 159, h: 126 }, r2: { shape: 'vline', x: 228, y: 159, h: 126 },
    r3: { shape: 'vline', x: 274, y: 159, h: 126 }, r4: { shape: 'vline', x: 366, y: 159, h: 126 },
    lw: { shape: 'text', x: 12, y: 18, label: '寫者（kernel）', anchor: 'start', size: 14 },
    w: { shape: 'bar', x: 148, y: 44, w: 60, h: 26, label: '改資料', tone: 'accent' },
    ls: { shape: 'text', x: 12, y: 78, label: '序號（奇數＝正在改）', anchor: 'start', size: 14 },
    s0: { shape: 'bar', x: 12, y: 104, w: 130, h: 26, label: '238' },
    s1: { shape: 'bar', x: 142, y: 104, w: 72, h: 26, label: '239', tone: 'warn' },
    s2: { shape: 'bar', x: 214, y: 104, w: 164, h: 26, label: '240' },
    lr: { shape: 'text', x: 12, y: 142, label: '讀者（user）', anchor: 'start', size: 14 },
    a: { shape: 'bar', x: 118, y: 168, w: 110, h: 26, label: '第一次讀', tone: 'red' },
    b: { shape: 'bar', x: 274, y: 168, w: 92, h: 26, label: '第二次讀', tone: 'ok' },
    ln: { shape: 'text', x: 12, y: 234, label: '讀到的序號', anchor: 'start', size: 14 },
    n1: { shape: 'text', x: 118, y: 234, label: '238', size: 14 }, n2: { shape: 'text', x: 228, y: 234, label: '240', size: 14 },
    n3: { shape: 'text', x: 274, y: 234, label: '240', size: 14 }, n4: { shape: 'text', x: 366, y: 234, label: '240', size: 14 },
    va: { shape: 'text', x: 173, y: 260, label: '不同，丟掉重讀', size: 14 }, vb: { shape: 'text', x: 320, y: 260, label: '相同，採用', size: 14 } },
  edges: {}, hot: ['s1'] })
.p('讀資料的那段時間只要碰到寫者改資料，結束時的序號就跟開始時不同，讀者自己就能發現。這叫 <b>seqcount</b>。讀者可能重試，寫者永遠不等讀者。')
.p('結構裡的 ' + r('s-mult', '<code>mult</code>') + ' 和 <code>shift</code> 是計數值換算奈秒的定點數係數。這樣 user 端只需要乘法和移位。')
.aside('<p><b>seqcount 的使用條件。</b>讀區段要能重做，不能有副作用。資料裡不能有「讀了就去解參考」的指標：讀到一半的指標可能是垃圾。寫者之間需要另外互斥（這裡由 timekeeping 的 lock 保證）。kernel 裡的 <code>seqcount_t</code> 與 <code>seqlock_t</code> 是同一招。</p>', { kind: 'warn' })
.p('注意兩個 barrier 是成對的。寫者的 <code>smp_wmb()</code> 保證「序號變奇數」先於資料寫入、資料寫入先於「序號變偶數」。讀者的 <code>smp_rmb()</code> 保證資料讀取夾在兩次序號讀取之間。只放一邊沒有用：CPU 仍然可能讓另一邊看到重排後的結果。arm64 上它們分別是 <code>dmb ishst</code> 和 <code>dmb ishld</code>。')
.conclude('<b>手法：讀多寫少又不能擋寫者時，用序號讓讀者自己驗證、重試。</b>',
  { proof: 'GDB 在 <code>update_vsyscall</code> 一次前後：<code>seq</code> 由偶數加 2，<code>cycle_last</code> 前進。' })

.section('在 user space 把時間算完', {
  goal: '一次 <code>clock_gettime(CLOCK_MONOTONIC)</code> 只靠記憶體讀取和一個暫存器讀取。',
  problem: '資料頁裡的基準時間是上次 tick 時的。要得到「現在」，得知道之後又過了多久。必須有一個 user 能直接讀、且持續前進的計數器。' })
.p('arm64 有 <code>CNTVCT_EL0</code>，一個 EL0 可讀的計數暫存器。高解析度時鐘的讀法：')
.code({ file: LG, fn: 'bool do_hres(const struct vdso_time_data *vd, const struct vdso_clock *vc,', from: 'do {', to: 'vdso_set_timespec(ts, sec, ns);', title: 'do_hres()（節錄）', focus: {
  b: { has: 'if (vdso_read_begin_timens(vc, &seq))', refs: ['f-seq'] }, ts: { has: 'if (!vdso_get_timestamp(vd, vc, clk, &sec, &ns))', refs: ['f-cnt'] }, re: { has: '} while (vdso_read_retry(vc, seq));', refs: ['f-re'] } } })
.p('<code>vdso_get_timestamp()</code> 讀計數器，再用 <code>(cycles − cycle_last) × mult + 基準</code>，右移 <code>shift</code> 位得到奈秒。<b>計數器的讀取必須夾在兩次讀序號之間</b>，arm64 為此加了順序限制：')
.code({ file: 'arch/arm64/include/asm/arch_timer.h', fn: 'static __always_inline u64 __arch_counter_get_cntvct(void)', focus: { rd: 'u64 cnt = arch_timer_read_cntvct_el0();', ord: 'arch_counter_enforce_ordering(cnt);' } })
.p('讀系統暫存器不受一般記憶體 barrier 約束。第一行在沒有 <code>FEAT_ECV</code> 的 CPU（例如 cortex-a57）上是 <code>isb</code> 加 <code>mrs cntvct_el0</code>，<code>isb</code> 避免提早讀計數器；有 ECV 的 CPU 開機時改寫成自帶同步的 <code>CNTVCTSS_EL0</code>，不需要 <code>isb</code>；第二行用讀到的值造出一個假的位址相依，讓後面讀序號的動作排在它之後。')
.fig({ type: 'chain', id: 'fc', title: 'B1 的 __kernel_clock_gettime 反組譯出來的主幹', items: [
  { id: 'f-seq', fn: 'ldr w7, [x3] ; tbnz w7, #0 ; dmb ishld', depth: 0, note: '讀 seq，奇數就重來' },
  { id: 'f-cnt', fn: 'isb ; mrs x2, cntvct_el0 ; …假相依', depth: 0, note: '讀計數器', cls: 'hot' },
  { id: 'f-re', fn: 'dmb ishld ; ldr w4, [x3] ; cmp w7, w4 ; b.ne', depth: 0, note: '序號變了就回頭' } ] })
.p('整條路徑沒有 <code>svc</code>。在 QEMU 這台機器上計數器頻率是 62.5 MHz，一格 16 奈秒；資料頁裡 <code>mult = 2^27</code>、<code>shift = 23</code>，正好是乘 16。')
.aside('<p><code>vdso_read_begin_timens()</code> 處理 time namespace：container 裡的 process 映射到一張特殊的資料頁，它的 <code>seq</code> 固定是 1。一般 process 只有在寫者正在更新時才會多看一眼是不是這種頁，常見路徑不多花成本。</p>', { kind: 'deep' })
.p('這裡也看得出「不灌進資料頁」的取捨。如果讓 kernel 每微秒更新一次「現在時間」，讀的一方更簡單，但 CPU 會一直被更新工作叫醒。改成基準加計數器，kernel 只要偶爾更新，精度由硬體計數器決定。<code>*_COARSE</code> 時鐘則刻意只回基準值：少讀一次計數器，換來只精確到上次更新。')
.conclude('時間 = kernel 給的基準 + 自己讀計數器算出的差，全部在 EL0 完成。',
  { proof: '反組譯 <code>__kernel_clock_gettime</code> 的高解析度路徑只有 <code>ldr</code>、<code>mrs cntvct_el0</code>、barrier 和算術；<code>CNTFRQ_EL0 = 62500000</code>。' })

.section('做不到的時候退回真正的系統呼叫', {
  goal: '任何 clock ID、任何硬體上，呼叫端拿到的行為都正確。',
  problem: 'vDSO 只能算資料頁裡有基準的時鐘。某個 process 自己用掉的 CPU 時間，資料頁裡沒有。時鐘源若不能從 user 讀，算出來也不對。' })
.code({ file: LG, fn: '__cvdso_clock_gettime_data(const struct vdso_time_data *vd, clockid_t clock,', focus: {
  try: 'ok = __cvdso_clock_gettime_common(vd, clock, ts);', fb: 'return clock_gettime_fallback(clock, ts);' } })
.p('<code>__cvdso_clock_gettime_common()</code> 用 bit mask 判斷：高解析度和 coarse 類在 user 算，其他回 <code>false</code>。退路就是一般的 <code>svc #0</code>，x8 放 <code>__NR_clock_gettime</code>：')
.code({ file: 'arch/arm64/include/asm/vdso/gettimeofday.h', fn: 'long clock_gettime_fallback(clockid_t _clkid, struct __kernel_timespec *_ts)', focus: { nr: 'register long nr asm("x8") = __NR_clock_gettime;', svc: '"       svc #0\\n"' } })
.fig({ type: 'table', id: 'ids', cols: ['clock ID', '誰算', 'seccomp 擋掉 syscall 時'], rows: [
  { cells: ['<code>MONOTONIC</code>、<code>REALTIME</code>', 'vDSO（讀計數器）', '照常'], cls: 'ok' },
  { cells: ['<code>*_COARSE</code>', 'vDSO（只讀基準，不讀計數器）', '照常'], cls: 'ok' },
  { cells: ['<code>PROCESS_CPUTIME_ID</code>', 'kernel', '失敗'], cls: 'bad' } ] })
.p('這帶來觀測上的後果：<code>strace</code> 看不到走 vDSO 的 <code>clock_gettime</code>，seccomp 也管不到。把它當 syscall 來追蹤或限制會漏掉。')
.p('這裡還藏著一個相容性承諾：新 kernel 換掉資料頁格式沒關係，因為讀它的程式跟 kernel 一起出貨。user 只依賴函式簽名。')
.conclude('<b>手法：快路徑只處理自己確定能答對的情況，其餘交回完整路徑。</b>',
  { proof: 'lab 實測：filter 擋掉 <code>clock_gettime</code> 後，<code>MONOTONIC</code>、<code>MONOTONIC_COARSE</code> 仍 <code>ok</code>，<code>PROCESS_CPUTIME_ID</code> 回 <code>Operation not permitted</code>。' })

.verify('<p><code>apps/ch05-lab/lab.sh</code> 的 <code>vdso</code> 程式：</p><pre>vdso syscall(SYS_clock_gettime, MONOTONIC)        -&gt; Operation not permitted\nvdso clock_gettime(MONOTONIC)                     -&gt; ok\nvdso clock_gettime(MONOTONIC_COARSE)              -&gt; ok\nvdso clock_gettime(PROCESS_CPUTIME_ID)            -&gt; Operation not permitted</pre><p><code>verify/run.sh ch05-vdso-b1</code>：</p><pre>ch05 before: seq even=1 clock_mode=1 mult=134217728 shift=23\nch05 sizeof(struct vdso_clock)=224 CNTFRQ=62500000 Hz, ns per cycle=16\nch05 after: seq - before = 2, cycle_last advanced 1</pre><p>對照總目標：syscall 被擋住，libc 的呼叫照樣成功，所以它確實沒進 kernel。</p>')
.emit();
