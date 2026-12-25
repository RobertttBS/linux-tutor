'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const FORK = 'kernel/fork.c', ENTRY = 'arch/arm64/kernel/entry.S', MEMH = 'arch/arm64/include/asm/memory.h';
const ALLOC = 'static int alloc_thread_stack_node(struct task_struct *tsk, int node)';

P.chapter({ series: __dirname + '/series.json', n: 4 })
.recall('前兩回建立了子 task。<code>dup_task_struct()</code> 裡有一行 <code>alloc_thread_stack_node()</code>：每個 task 進 kernel 時用自己的 stack。')

.section('定下大小和對齊', {
  goal: '每個 task 有固定大小的 kernel stack，位址安排讓 overflow 容易偵測。',
  problem: 'kernel stack 不能像 user stack 一樣需要時長大：處理 page fault 本身就要用 stack。它得先配好，每個 thread 一份，所以不能太大。爆掉會蓋到別人的記憶體。' })
.p('很多教材寫「8 KB」。arm64 的基準是 <code>1 &lt;&lt; 14</code>，也就是 16 KiB；開 KASAN 再加一倍：')
.code({ file: MEMH, fn: '#define MIN_THREAD_SHIFT', end: '#define THREAD_ALIGN', title: 'arm64 的 stack 大小與對齊', focus: {
    min: '#define MIN_THREAD_SHIFT	(14 + KASAN_THREAD_SHIFT)', size: '#define THREAD_SIZE		(UL(1) << THREAD_SHIFT)', align: '#define THREAD_ALIGN		(2 * THREAD_SIZE)' } })
.p(`起點對齊到 <b>32 KiB</b>（大小的兩倍）。stack 佔 ${r('g-stk', '前 16 KiB')}，所以合法位址的 bit 14 一定是 0。往下掉出 stack（16 KiB 以內），bit 14 就變成 1。`)
.fig({ type: 'memory', id: 'align', title: '對齊到 2 倍大小之後（左邊是低位址）', regions: [
    { id: 'g-guard', label: '下面：沒映射', sub: '前一區的 guard 或空隙', w: 3, cls: 'bad' },
    { id: 'g-stk', label: 'kernel stack 16 KiB', sub: 'bit 14 = 0', w: 6, cls: 'hot' },
    { id: 'g-next', label: '本區 guard', sub: '4 KiB', w: 2, cls: 'bad' } ],
  ptrs: [ { id: 'g-base', label: 'tsk->stack', at: 'g-stk' }, { id: 'g-top', label: '初始 sp', at: 'g-stk:end' } ],
  caption: 'stack 由高位址往低位址長，overflow 往左走。寬度是示意。' })
.conclude('stack 大小固定 16 KiB，對齊 32 KiB。',
  { proof: 'module 印出 <code>THREAD_SIZE=16384 THREAD_ALIGN=32768</code>。' })

.section('從 vmalloc 區配置，順便得到 guard', {
  goal: 'stack 上下緊鄰的位址沒有映射，越界一點就 fault。',
  problem: '直接配實體連續的頁，越界只會悄悄寫進鄰居。而 fork 很頻繁，需要連續的多頁在記憶體碎片化時也可能配不到。' })
.p('<code>CONFIG_VMAP_STACK</code> 讓 stack 從 vmalloc 區配：實體頁可以分散，虛擬位址連續。vmalloc 比較慢，所以先問每個 CPU 的小快取：')
.code({ file: FORK, fn: ALLOC, near: 333, from: 'vm_area = alloc_thread_stack_node_from_cache(tsk, node);', to: 'tsk->stack = stack;', toNear: 355, title: 'alloc_thread_stack_node()（節錄：快取命中）', skip: [['if (memcg_charge_kernel_stack(vm_area)) {', 'return -ENOMEM;']], focus: {
    c: 'vm_area = alloc_thread_stack_node_from_cache(tsk, node);', clr: 'clear_pages(vm_area->addr, vm_area->nr_pages);' } })
.p('重用的 stack 要<b>清零</b>：裡面留著上一個 task 的資料。沒命中才走 <code>__vmalloc_node()</code>：')
.code({ file: FORK, fn: ALLOC, near: 333, from: 'stack = __vmalloc_node(THREAD_SIZE, THREAD_ALIGN,', to: 'node, __builtin_return_address(0));', title: 'alloc_thread_stack_node()（節錄：vmalloc）', focus: { v: 'stack = __vmalloc_node(THREAD_SIZE, THREAD_ALIGN,' } })
.p('guard 頁在哪一端？vmalloc 把多出的一頁加在每個區塊的<b>高位址端</b>：')
.code({ file: 'mm/vmalloc.c', fn: 'struct vm_struct *__get_vm_area_node(unsigned long size,', from: 'if (!(flags & VM_NO_GUARD))', to: 'size += PAGE_SIZE;', title: '__get_vm_area_node()（節錄）', focus: { g: 'size += PAGE_SIZE;' } })
.p('stack 往低位址長，所以 overflow 撞到的<b>不是自己的 guard</b>，而是下面那一區尾端的 guard，或一段還沒配置的空隙。原始碼註解說「你的 top guard 是別人的 bottom guard」，因此 vmalloc 不准省掉它。', { cite: ['mm/vmalloc.c', "Your top guard is someone else's bottom guard."] })
.p('保證沒映射的只有<b>一頁</b>。一個超過 4 KiB 的 frame 可能整個跳過它，寫進更下面的別人的記憶體而不 fault。這是不能在 kernel stack 放大陣列的另一個理由。')
.p('下圖三列只差 frame 的大小。看它的左端，也就是新的 <code>sp</code>，落在哪一塊：')
.fig({ type: 'tree', id: 'jump',
  title: 'guard 只有一頁，大的 frame 會跳過它',
  alt: '三列記憶體，左邊是低位址，由左到右是別人的記憶體、沒映射的頁、kernel stack。第一列的 frame 留在 stack 裡；第二列的左端落在沒映射的頁；第三列的左端跨過沒映射的頁，落在別人的記憶體',
  width: 390, height: 374,
  legend: '左邊是低位址，寬度不按比例。橫條是新的 frame，左端是新的 sp。第三列畫的是只寫到 frame 左端的情況；只要有一次存取落在 guard，還是會 fault。guard 和 stack 之間還可能有沒映射的空隙，那時要跳得更遠才會寫到別人。',
  items: {
    at: { shape: 'text', x: 8, y: 16, label: '正常：frame 還在 stack 裡', anchor: 'start', size: 15 },
    an: { shape: 'box', x: 63, y: 52, w: 110, h: 46, label: '別的配置', sub: '別人的記憶體' },
    ag: { shape: 'box', x: 168, y: 52, w: 100, h: 46, label: '沒映射', sub: 'guard 4 KiB', tone: 'mute' },
    as: { shape: 'box', x: 300, y: 52, w: 164, h: 46, label: 'kernel stack', sub: '16 KiB', tone: 'accent' },
    af: { shape: 'bar', x: 262, y: 92, w: 84, label: 'frame', tone: 'ok' },
    ap: { shape: 'text', x: 246, y: 92, label: 'sp', size: 14 },
    bt: { shape: 'text', x: 8, y: 144, label: '小幅越界：寫到沒映射的頁，當場 fault', anchor: 'start', size: 15 },
    bn: { shape: 'box', x: 63, y: 180, w: 110, h: 46, label: '別的配置', sub: '別人的記憶體' },
    bg: { shape: 'box', x: 168, y: 180, w: 100, h: 46, label: '沒映射', sub: 'guard 4 KiB', tone: 'mute' },
    bs: { shape: 'box', x: 300, y: 180, w: 164, h: 46, label: 'kernel stack', sub: '16 KiB', tone: 'accent' },
    bf: { shape: 'bar', x: 176, y: 220, w: 170, label: 'frame', tone: 'warn' },
    bp: { shape: 'text', x: 160, y: 220, label: 'sp', size: 14 },
    ct: { shape: 'text', x: 8, y: 272, label: '一次跳過：寫到別人的記憶體，沒有 fault', anchor: 'start', size: 15 },
    cn: { shape: 'box', x: 63, y: 312, w: 110, h: 46, label: '別的配置', sub: '被寫壞', tone: 'red' },
    cg: { shape: 'box', x: 168, y: 312, w: 100, h: 46, label: '沒映射', sub: 'guard 4 KiB', tone: 'mute' },
    cs: { shape: 'box', x: 300, y: 312, w: 164, h: 46, label: 'kernel stack', sub: '16 KiB', tone: 'accent' },
    cf: { shape: 'bar', x: 60, y: 352, w: 286, label: '超過 4 KiB 的 frame', tone: 'red' },
    cp: { shape: 'text', x: 44, y: 352, label: 'sp', size: 14 } },
  edges: {}, hot: ['cn'] })
.p('第三列最危險：下一次例外的入口檢查也許會發現 <code>sp</code> 超出範圍，但那時資料已經被寫壞。')
.p('task 死掉時，stack 不能當場釋放：它正在上面跑。要等下一個 task 在 <code>finish_task_switch()</code> 裡替它放掉。放的時候先試著塞回快取：')
.code({ file: FORK, fn: 'static bool try_release_thread_stack_to_cache(struct vm_struct *vm_area)', from: 'for (i = 0; i < NR_CACHED_STACKS; i++) {', fromNear: 265, to: 'return true;', title: 'try_release_thread_stack_to_cache()（節錄）', focus: { x: 'if (this_cpu_try_cmpxchg(cached_stacks[i], &tmp, vm_area))' } })
.p('每個 CPU 最多留 <code>NR_CACHED_STACKS</code>（2）個。用 per-CPU 的 cmpxchg，不需要鎖。')
.aside('<p>用 vmap stack 之後，stack 上的緩衝區<b>不能拿去做 DMA</b>：它的實體頁不連續，<code>virt_to_phys()</code> 也不適用。這是舊 driver 搬到新 kernel 常見的錯。DMA 緩衝區要用 <code>kmalloc()</code>。</p>', { kind: 'warn', title: '寫 driver 時會碰到' })
.conclude('<b>手法：昂貴的配置用小而固定的 per-CPU 快取擋在前面。</b>',
  { proof: '實測：依序建立並結束的 kthread 1 和 2 拿到同一段位址 <code>ffff800083480000..ffff800083484000</code>。重用不保證：另一次執行中相同的是 1 和 3。', cite: [['Documentation/mm/vmalloced-kernel-stacks.rst', 'VMAP_STACK is enabled, it is not possible to run DMA on stack'], [FORK, '#define NR_CACHED_STACKS 2']] })

.section('在用壞之前抓到 overflow', {
  goal: 'stack 爆掉時印出能用的訊息，而不是無聲地當掉。',
  problem: '越界寫到 guard 會 fault。CPU 進例外處理，第一件事是把暫存器推到 stack 上，而 stack 正是壞掉的那個。結果是例外裡面再例外，永遠出不來。' })
.p('arm64 的例外入口在碰 stack 之前先檢查 <code>sp</code>。此時沒有任何暫存器可以借用，所以用加減法把值換來換去：')
.code({ file: ENTRY, fn: '.macro kernel_ventry, el:req, ht:req, regsize:req, label:req', end: 'Did we overflow the ventry slot?', from: 'sub	sp, sp, #PT_REGS_SIZE', to: 'b	el\\el\\ht\\()_\\regsize\\()_\\label', title: 'kernel_ventry（節錄：overflow 檢查）', focus: {
    sub: 'sub	sp, sp, #PT_REGS_SIZE', bit: { has: 'tbnz	x0, #THREAD_SHIFT, 0f', refs: ['g-bit'] } } })
.p('下圖一步一步看兩個暫存器的內容，注意 <code>x0</code> 原本的值一直算得回來：')
.fig({ type: 'anim', id: 'swap',
  title: '不用第三個暫存器，也能檢查 sp',
  alt: 'sp 和 x0 兩格。先把 x0 加進 sp，再相減，讓 x0 暫時變成 sp 的值；測完 bit 14 之後再用兩個減法把兩格都還原',
  width: 390, height: 150,
  legend: 'S＝減去 pt_regs 大小之後的 sp。X＝被打斷的程式留在 x0 的值。只畫沒有 overflow 的路。省略 EL0 入口開頭多出的指令和行尾註解。',
  code: { cite: 'arch/arm64/kernel/entry.S', lines: [
    'sub	sp, sp, #PT_REGS_SIZE',
    'add	sp, sp, x0',
    'sub	x0, sp, x0',
    'tbnz	x0, #THREAD_SHIFT, 0f',
    'sub	x0, sp, x0',
    'sub	sp, sp, x0' ],
  src: [ null,
    "add	sp, sp, x0			// sp' = sp + x0",
    "sub	x0, sp, x0			// x0' = sp' - x0 = (sp + x0) - x0 = sp",
    null,
    "sub	x0, sp, x0			// x0'' = sp' - x0' = (sp + x0) - sp = x0",
    "sub	sp, sp, x0			// sp'' = sp' - x0 = (sp + x0) - x0 = sp" ] },
  items: {
    sp: { shape: 'box', x: 100, y: 56, w: 170, h: 72, label: 'sp', sub: '舊的 sp' },
    x0: { shape: 'box', x: 290, y: 56, w: 170, h: 72, label: 'x0', sub: 'X', tone: 'accent' },
    calc: { shape: 'text', x: 195, y: 128, label: '', size: 16 },
    bit: { shape: 'text', x: 290, y: 128, label: 'bit 14＝0：沒爆掉', size: 14, tone: 'ok' } },
  edges: {}, hidden: ['calc', 'bit'],
  steps: [
    { say: '例外進來。x0 裡是被打斷的程式的值 X，不能弄丟。tbnz 又不能直接測 sp。', hot: ['x0'] },
    { say: '先在 stack 上留出 pt_regs 的位置。只改 sp，還沒有寫記憶體。', line: 0, set: { sp: { sub: 'S' } }, hot: ['sp'] },
    { say: '把 x0 加進 sp。現在 sp 同時記著 S 和 X，減掉一個就得到另一個。', line: 1, show: ['calc'], set: { sp: { sub: 'S＋X', tone: 'warn' }, calc: { label: 'sp＝S＋X' } }, hot: ['sp'] },
    { say: '用 sp 減掉 X，x0 就變成 S。X 沒有遺失，它還在 sp 的總和裡。', line: 2, set: { x0: { sub: 'S', tone: 'warn' }, calc: { label: 'x0＝(S＋X)－X＝S' } }, hot: ['x0'] },
    { say: 'S 在 x0 裡，可以測 bit 14 了。1 代表掉出 stack，會跳走；這裡是 0，往下走。', line: 3, show: ['bit'], hide: ['calc'], hot: ['x0'] },
    { say: '測完，還原 x0：用總和減掉 S，得到 X。', line: 4, show: ['calc'], hide: ['bit'], set: { x0: { sub: 'X', tone: 'accent' }, calc: { label: 'x0＝(S＋X)－S＝X' } }, hot: ['x0'] },
    { say: '再還原 sp：用總和減掉 X，得到 S。兩格都回到檢查前的值，接著正常處理例外。', line: 5, set: { sp: { sub: 'S', tone: 'plain' }, calc: { label: 'sp＝(S＋X)－X＝S' } }, hot: ['sp'] } ] })
.p('檢查完，<code>sp</code> 和 <code>x0</code> 都還原了，沒有動到別的暫存器。bit 14 的結果決定接下來走哪條路：')
.fig({ type: 'flow', id: 'ovf', title: '例外入口的分岔', nodes: [
    { id: 'g-in', label: '例外進來', sub: 'sp 減去 pt_regs', kind: 'code', col: 1, row: 1 },
    { id: 'g-bit', label: 'sp 的 bit 14 是 1？', kind: 'note', col: 2, row: 1 },
    { id: 'g-ok', label: '正常處理', kind: 'ok', col: 3, row: 1 },
    { id: 'g-ov', label: '切到 overflow stack', sub: '每個 CPU 一塊 4 KiB', kind: 'mem', col: 2, row: 2 },
    { id: 'g-die', label: 'panic_bad_stack', sub: '印位址後 panic', kind: 'bad', col: 3, row: 2 } ],
  edges: [ { from: 'g-in', to: 'g-bit', kind: 'call' }, { from: 'g-bit', to: 'g-ok', kind: 'pass', label: '否' }, { from: 'g-bit', to: 'g-ov', kind: 'drop', label: '是' }, { from: 'g-ov', to: 'g-die', kind: 'call' } ] })
.p('切到 overflow stack 後，C 函式 <code>panic_bad_stack()</code> 印出三塊 stack 的範圍：')
.code({ file: 'arch/arm64/kernel/traps.c', fn: 'void __noreturn panic_bad_stack(struct pt_regs *regs, unsigned long esr, unsigned long far)', from: 'pr_emerg("Insufficient stack space to handle exception!");', to: 'nmi_panic(NULL, "kernel stack overflow");', title: 'panic_bad_stack()（節錄）', skip: [['pr_emerg("IRQ stack:', 'ovf_stk, ovf_stk + OVERFLOW_STACK_SIZE);']], focus: {
    far: 'pr_emerg("FAR: 0x%016lx\\n", far);', task: 'pr_emerg("Task stack:     [0x%016lx..0x%016lx]\\n",' } })
.p('讀這種 log 的方法：拿 <code>FAR</code>（出事的位址）跟 <code>Task stack</code> 下界比。剛好在下界之下，就是 overflow。')
.aside('<p>另一個舊機制是 stack 最底端的 <code>STACK_END_MAGIC</code>。<code>CONFIG_SCHED_STACK_END_CHECK</code> 開啟時，排程器每次切換前檢查它。<code>B1</code> 沒開。</p><p>預防比偵測重要：不要在 stack 上放大陣列、不要遞迴。<code>B1</code> 的 <code>CONFIG_FRAME_WARN=2048</code> 會讓編譯器警告超過 2 KiB 的 frame，但它看不到呼叫鏈的總和。</p>', { kind: 'deep' })
.conclude('<b>手法：錯誤處理路徑要有自己保證可用的資源</b>（備用 stack），不能依賴出錯的那一份。',
  { proof: '實測：遞迴的 module 觸發 <code>Insufficient stack space to handle exception!</code>，<code>FAR 0xffff80008347ff08</code> 在 task stack 下界 <code>0xffff800083480000</code> 之下。' })

.section('讀別人的 stack 之前確認它還在', {
  goal: '走訪另一個 task 的 stack 時，不會讀到已經釋放或被別人重用的記憶體。',
  problem: 'stack 在 task 最後一次切換後就放掉，但 <code>task_struct</code> 可能還有人拿著參考。第 1 回的 <code>get_task_struct()</code> 保不住 stack。' })
.p('<code>task_struct</code> 另有一個 <code>stack_refcount</code>。歸零代表 stack 已經或即將放掉，這時拿不到：')
.code({ file: 'include/linux/sched/task_stack.h', fn: 'static inline void *try_get_task_stack(struct task_struct *tsk)', near: 68, focus: { inc: 'return refcount_inc_not_zero(&tsk->stack_refcount) ?' } })
.p('用法固定：<code>try_get_task_stack()</code> 回 <code>NULL</code> 就放棄，成功的話讀完呼叫 <code>put_task_stack()</code>。kernel 自己印別人的 call trace 時也這樣做：')
.code({ file: 'kernel/stacktrace.c', fn: 'unsigned int stack_trace_save_tsk(struct task_struct *tsk, unsigned long *store,', near: 140, title: 'stack_trace_save_tsk()', focus: { get: 'if (!try_get_task_stack(tsk))', put: 'put_task_stack(tsk);' } })
.p('觀察 stack 的方法：<code>/proc/&lt;pid&gt;/stack</code> 看睡著的 task 停在哪條呼叫鏈；<code>CONFIG_DEBUG_STACK_USAGE</code> 讓 task 退出時回報用掉最多的深度（<code>B1</code> 沒開）。')
.conclude('<b>手法：同一個物件裡生命期不同的部分，各給一個參考計數。</b>',
  { proof: '未確認：在 <code>B2</code>（KASAN）讀一個剛退出的 task 的 stack 可驗證；本章沒有跑。' })

.verify('<p><code>apps/ch04-stack</code> 是一個 module。執行：</p><pre>tools/module.sh apps/ch04-stack b1\ntools/vm.sh env MODS=apps/ch04-stack/stk.ko TEST=apps/ch04-stack/run.sh tools/qemu.sh b1</pre>' +
  '<p><code>run.sh</code> 載入 module 三次。下面第一段來自第一次（正常）載入，第二段來自最後一次（<code>overflow=1</code>），所以兩段的位址不相干：</p><pre>ch04 THREAD_SIZE=16384 THREAD_ALIGN=32768\nch04 current=ffff0000041ed140 &amp;current-&gt;thread_info=ffff0000041ed140 same=1\nch04 sp=ffff8000834fba60 stack=ffff8000834f8000 bit14 of sp=0\nch04 kthread 1: vm area size=20480 pages=4 mm=0</pre><pre>Insufficient stack space to handle exception!\nESR: 0x0000000096000047 -- DABT (current EL)\nFAR: 0xffff80008347ff08\nTask stack:     [0xffff800083480000..0xffff800083484000]\nKernel panic - not syncing: kernel stack overflow</pre>' +
  '<p>對照總目標：4 頁共 16 KiB，vm area 是 20480 位元組，多出的一頁是高位址端的 guard。爆掉時 <code>FAR</code> 落在下界之下，kernel 印得出完整訊息。（位址每次執行不同。）</p>')
.next('每個 task 有自己的 stack 了。下回看 CPU 怎麼從一個 task 的 stack 換到另一個的。')
.emit();
