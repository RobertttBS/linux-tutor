'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const CORE = 'kernel/sched/core.c', ENTRY = 'arch/arm64/kernel/entry.S';
const CS = 'context_switch(struct rq *rq, struct task_struct *prev,';

P.chapter({ series: __dirname + '/series.json', n: 5 })
.recall('現在每個 task 有自己的位址空間（<code>mm</code>）和自己的 kernel stack。排程器挑好了下一個 task（怎麼挑是第 6 章），這一回看怎麼換過去。')

.section('只在需要時換位址空間', {
  goal: '下一個是 user task 就換上它的 page table；是 kernel thread 就什麼都不換。',
  problem: '換 page table 有代價（要處理 TLB）。kernel thread 只碰 kernel 位址，而 kernel 位址在每個行程的翻譯裡都一樣。它沒有 <code>mm</code>，那 CPU 上掛著誰的 page table？' })
.p('<code>context_switch()</code> 看 <code>next-&gt;mm</code>。kernel thread 沒有，就<b>借用</b>前一個的，記在 <code>active_mm</code>：')
.code({ file: CORE, fn: CS, near: 5552, from: 'if (!next->mm) {', to: '} else {					// to user', title: 'context_switch()（節錄：換到 kernel thread）', focus: {
    lazy: 'enter_lazy_tlb(prev->active_mm, next);', borrow: { has: 'next->active_mm = prev->active_mm;', refs: ['lazy-mk'] }, grab: 'mmgrab_lazy_tlb(prev->active_mm);' } })
.p('借用時要多拿一個參考，否則原本的行程在別的 CPU 退出，<code>mm_struct</code> 和它最上層的 page table（pgd）會被釋放，這顆 CPU 卻還掛著。換回 user task 時歸還：')
.code({ file: CORE, fn: CS, near: 5552, from: 'switch_mm_irqs_off(prev->active_mm, next->mm, next);', to: 'prev->active_mm = NULL;', toNear: 5608, title: 'context_switch()（節錄：換到 user task）', focus: {
    sw: 'switch_mm_irqs_off(prev->active_mm, next->mm, next);', back: 'rq->prev_mm = prev->active_mm;' } })
.p('<code>mm_struct</code> 有兩個計數。<code>mm_users</code> 是「有幾個人在用這份 user 位址空間」，歸零就拆掉所有映射。<code>mm_count</code> 是「這個結構本身還有誰指著」。借用只增加後者。')
.p('跟著單一 thread 的行程 A 走一輪「A → kworker → B」，看 <code>mm_count</code> 多的那個 1 撐到什麼時候：')
.fig({ type: 'timeline', id: 'lazy',
  title: 'kworker 借用 A 的位址空間，B 上來之後才還',
  alt: '時間軸：A 換到 kworker 時 mm_count 從 1 變 2，kworker 期間 CPU 仍掛 A 的位址空間，換成 B 並收尾之後 mm_count 才回到 1',
  width: 390, height: 238,
  legend: '橫軸是時間，示意不按比例。A 只有一個 thread，這段時間在睡，沒有退出，所以 A 的 mm_users 一直是 1。所有 mm_users 合起來只算一個 mm_count。切到 B 時先換位址空間，再換 stack，所以第二列早一點變。',
  items: {
    v1: { shape: 'vline', x: 146, y: 128, h: 172 }, v2: { shape: 'vline', x: 334, y: 128, h: 172 },
    g: { shape: 'text', x: 146, y: 20, label: '借：mmgrab', size: 14 }, d: { shape: 'text', x: 334, y: 20, label: '還：mmdrop', size: 14 },
    l1: { shape: 'text', x: 12, y: 54, label: '在跑的 task', anchor: 'start', size: 14 },
    ta: { shape: 'bar', x: 12, y: 80, w: 142, h: 26, label: 'A', tone: 'accent' },
    tk: { shape: 'bar', x: 154, y: 80, w: 152, h: 26, label: 'kworker，mm＝NULL' },
    tb: { shape: 'bar', x: 306, y: 80, w: 72, h: 26, label: 'B', tone: 'ok' },
    l2: { shape: 'text', x: 12, y: 116, label: 'CPU 掛的位址空間', anchor: 'start', size: 14 },
    ma: { shape: 'bar', x: 12, y: 142, w: 134, h: 26, label: 'A', tone: 'accent' },
    mk: { shape: 'bar', x: 146, y: 142, w: 134, h: 26, label: 'A（借用）', tone: 'warn' },
    mb: { shape: 'bar', x: 280, y: 142, w: 98, h: 26, label: 'B', tone: 'ok' },
    l3: { shape: 'text', x: 12, y: 178, label: 'A 的 mm_count', anchor: 'start', size: 14 },
    c1: { shape: 'bar', x: 12, y: 204, w: 134, h: 26, label: '1' },
    c2: { shape: 'bar', x: 146, y: 204, w: 188, h: 26, label: '2', tone: 'warn' },
    c3: { shape: 'bar', x: 334, y: 204, w: 44, h: 26, label: '1' } },
  edges: {}, hot: ['mk'] })
.p('在這條切換路徑上，歸還發生在新 task 的 stack 上，page table 已經換走之後：')
.code({ file: CORE, fn: 'static struct rq *finish_task_switch(struct task_struct *prev)', from: 'if (mm) {', to: 'mmdrop_lazy_tlb_sched(mm);', title: 'finish_task_switch()（節錄：歸還借用）', focus: { drop: 'mmdrop_lazy_tlb_sched(mm);' } })
.p('不變量：kernel thread 的 <code>mm</code> 平常是 <code>NULL</code>，不要拿 <code>active_mm</code> 當成「它的位址空間」去讀寫 user 位址。要存取某個行程的 user 記憶體，用 <code>kthread_use_mm()</code>。它會暫時把 <code>mm</code> 設成那個行程的，用完呼叫 <code>kthread_unuse_mm()</code> 設回 <code>NULL</code>。')
.aside('<p>兩個 thread 屬於同一行程時 <code>prev-&gt;active_mm == next-&gt;mm</code>，arm64 的 <code>switch_mm()</code> 直接跳過。不同行程時，<code>check_and_switch_context()</code> 給每個 <code>mm</code> 一個 ASID 標籤，TLB 不必每次清空；ASID 用完一輪才清（細節見 Ch12 第 6 回）。</p>', { kind: 'deep' })
.conclude('<b>手法：延後切換（lazy）。</b>不會用到的狀態就留著不換，只記下「現在掛的是誰」並保住它的生命期。',
  { proof: 'GDB 在 user→kernel 切換：<code>next-&gt;mm=0</code>、<code>next-&gt;active_mm == prev-&gt;mm</code>，該 mm 的 <code>mm_users=1</code>、<code>mm_count=2</code>。', cite: ['Documentation/mm/active_mm.rst', 'we have "real address spaces" and "anonymous address spaces"'] })

.section('換 stack 和暫存器', {
  goal: 'CPU 改用下一個 task 的 kernel stack，從它上次停下的地方繼續。',
  problem: '課本說「存下全部暫存器，載入另一組」。這裡的切換是 C 程式呼叫的一個函式。編譯器依照呼叫慣例產生程式時，哪些暫存器本來就假設會被函式改掉？' })
.p('AAPCS64 規定被呼叫的函式要保留 <code>x19</code>–<code>x28</code>、<code>fp</code>、<code>sp</code>，還有 SIMD 暫存器 <code>d8</code>–<code>d15</code>。kernel 用 <code>-mgeneral-regs-only</code> 編譯，自己的 C 程式不把值放在 SIMD 暫存器，所以 <code>d8</code>–<code>d15</code> 不在這裡存（user 的值另外處理，第 6 回）。<code>lr</code> 嚴格說不是 callee-saved，存它是因為它就是「下次從哪裡繼續」。<code>cpu_switch_to(prev, next)</code> 就只存這些，存在 <code>task-&gt;thread.cpu_context</code>：')
.code({ file: ENTRY, fn: 'SYM_FUNC_START(cpu_switch_to)', end: 'SYM_FUNC_END(cpu_switch_to)', focus: {
    base: 'mov	x10, #THREAD_CPU_CONTEXT', save: { has: 'stp	x19, x20, [x8], #16', refs: ['sw-pr'] }, savelr: 'str	lr, [x8]', load: { has: 'ldp	x19, x20, [x8], #16', refs: ['sw-nr'] }, sp: { has: 'mov	sp, x9', refs: ['sw-sp'] }, cur: 'msr	sp_el0, x1', ret: 'ret' } })
.p(`<code>mov sp, x9</code> 那一行之後，CPU 已經在 ${r('sw-ns', 'next')} 的 stack 上。最後的 <code>ret</code> 用剛載入的 <code>lr</code>，所以「返回」到 next 上次呼叫 <code>cpu_switch_to</code> 的地方。<code>msr sp_el0, x1</code> 讓 <code>current</code> 指向 next。`)
.p('逐步看 sp 和返回位址（lr）各在哪一步換成 next 的：')
.fig({ type: 'anim', id: 'sw',
  title: '同一條 ret，回到的是另一個 task',
  alt: 'CPU 先把 prev 的暫存器、sp 和返回位址存進 prev 的存檔，再載入 next 的；sp 和 current 依序改指 next，最後 ret 讓 next 從上次停下的地方繼續',
  width: 390, height: 288,
  legend: '藍色屬於 prev，綠色屬於 next。task 框裡的兩格就是存檔（cpu_context）。圖中的 next 以前跑過；新建的 task 第一次會回到 ret_from_fork（第 2 回）。程式碼是節錄，整串 stp、ldp 只列頭尾，行尾註解省略。也省略中斷開關、指標驗證金鑰和 shadow call stack。',
  code: { cite: 'arch/arm64/kernel/entry.S', lines: [
    'mov	x9, sp', 'stp	x19, x20, [x8], #16', 'stp	x29, x9, [x8], #16', 'str	lr, [x8]',
    'ldp	x19, x20, [x8], #16', 'ldp	x29, x9, [x8], #16', 'ldr	lr, [x8]', 'mov	sp, x9', 'msr	sp_el0, x1', 'ret' ],
    src: [null, 'stp	x19, x20, [x8], #16		// store callee-saved registers', null, null,
      'ldp	x19, x20, [x8], #16		// restore callee-saved registers', null, null, null, null, null] },
  items: {
    pt: { shape: 'box', x: 68, y: 199, w: 128, h: 166 },
    nt: { shape: 'box', x: 322, y: 199, w: 128, h: 166 },
    cpu: { shape: 'box', x: 195, y: 157, w: 86, h: 250 },
    t2: { shape: 'text', x: 195, y: 16, label: 'CPU', size: 14 },
    t1: { shape: 'text', x: 68, y: 132, label: 'prev 的 task', size: 14 },
    t3: { shape: 'text', x: 322, y: 132, label: 'next 的 task', size: 14 },
    ps: { shape: 'box', x: 68, y: 62, w: 128, h: 44, label: 'prev 的 stack', tone: 'accent' },
    ns: { shape: 'box', x: 322, y: 62, w: 128, h: 44, label: 'next 的 stack', tone: 'ok' },
    sp: { shape: 'box', x: 195, y: 62, w: 76, h: 44, label: 'sp', sub: 'prev 的', tone: 'accent' },
    cur: { shape: 'box', x: 195, y: 132, w: 76, h: 44, label: 'current', sub: 'prev', tone: 'accent' },
    lr: { shape: 'box', x: 195, y: 246, w: 76, h: 44, label: 'lr', sub: 'prev 的', tone: 'accent' },
    pr: { shape: 'box', x: 68, y: 180, w: 116, h: 50, label: '暫存器和 sp', sub: '舊值', tone: 'mute' },
    pl: { shape: 'box', x: 68, y: 246, w: 116, h: 50, label: '返回位址', sub: '舊值', tone: 'mute' },
    nr: { shape: 'box', x: 322, y: 180, w: 116, h: 50, label: '暫存器和 sp', sub: '上次停下時存的', tone: 'ok' },
    nl: { shape: 'box', x: 322, y: 246, w: 116, h: 50, label: '返回位址', sub: '上次停下時存的', tone: 'ok' } },
  edges: { 'sp-ps': { from: 'sp', to: 'ps' }, 'sp-ns': { from: 'sp', to: 'ns' }, 'cur-prev': { from: 'cur', to: 't1' }, 'cur-next': { from: 'cur', to: 't3' },
    'lr-pl': { from: 'lr', to: 'pl' }, 'nl-lr': { from: 'nl', to: 'lr' } },
  hidden: ['sp-ns', 'cur-next', 'lr-pl', 'nl-lr'],
  steps: [
    { say: 'prev 呼叫了 cpu_switch_to(prev, next)。CPU 還在 prev 的 stack 上，lr 是 prev 要回去的地方。' },
    { say: '把 x19–x28、fp 和 sp 存進 prev 的存檔。sp 先抄到 x9 才能存。', line: 1, set: { pr: { sub: '剛存好', tone: 'accent' } }, hot: ['pr'] },
    { say: '返回位址也存進去。prev 下次會從這裡繼續。', line: 3, show: ['lr-pl'], set: { pl: { sub: '剛存好', tone: 'accent' } }, hot: ['lr-pl', 'pl'] },
    { say: '從 next 的存檔讀回來，lr 變成 next 要回去的地方。next 的 sp 先放在 x9，stack 還沒換。', line: 6, hide: ['lr-pl'], show: ['nl-lr'], set: { lr: { sub: 'next 的', tone: 'ok' } }, hot: ['nl-lr', 'lr'] },
    { say: '換 stack 的瞬間：sp 改指 next 的 stack。', line: 7, hide: ['nl-lr', 'sp-ps'], show: ['sp-ns'], set: { sp: { sub: 'next 的', tone: 'ok' } }, hot: ['sp-ns', 'sp'] },
    { say: 'current 改指 next。', line: 8, hide: ['cur-prev'], show: ['cur-next'], set: { cur: { sub: 'next', tone: 'ok' } }, hot: ['cur-next', 'cur'] },
    { say: 'ret 跳到 lr。next 從上次停下的地方繼續，對它來說，就像那次 cpu_switch_to 剛剛返回。', line: 9, hot: ['lr', 'ns'] } ] })
.p('存檔共 13 個 64 位元欄位，104 位元組。兩邊存的返回位址常常是同一個數字，都在 <code>__switch_to()</code> 裡。分出你我的是 stack：<code>__switch_to()</code> 再往上返回時，讀的是 next 自己 stack 上的內容。')
.p('其他暫存器去哪了？呼叫端的 C 程式已把需要的暫時值存在自己的 stack 上。user 的暫存器在進 kernel 時就存進 <code>pt_regs</code>，也在同一塊 stack 上。')
.conclude('<b>手法：把切換做成普通函式呼叫</b>，讓編譯器替你存大部分暫存器。',
  { proof: 'GDB：<code>sizeof(struct cpu_context)=104</code>；睡著的下一個 task，存的 <code>pc</code> 是 <code>__switch_to+252</code>。' })

.section('在新的 stack 上替前一個收尾', {
  goal: '前一個 task 確實離開 CPU 之後，別的 CPU 才能接手它；死掉的 task 才能回收。',
  problem: 'runqueue 的鎖在切換前拿了，切換後誰來放？前一個 task 的 stack 在切換完成前還在用，誰能釋放它？' })
.p('先弄清楚「前一個」是誰。例子：A 切換到 B，過一陣子，某顆 CPU 從 C 切換回 A。A 醒來時回到自己的 stack，區域變數還是睡前的值，要收尾的卻是 C：')
.fig({ type: 'table', id: 'last', title: 'A 醒來時，誰是「剛離開的 task」', cols: ['A 看到的值', 'A 切換出去時', '醒來，還沒覆寫', '覆寫之後'], rows: [
  { cells: ['區域變數 <code>prev</code>', 'A', 'A', '<b>C</b>'], cls: 'ok' },
  { cells: ['區域變數 <code>next</code>', 'B', 'B', 'B（過時，不再用）'] },
  { cells: ['<code>cpu_switch_to()</code> 的回傳值', '還沒返回', 'C', 'C'] } ],
  caption: '切換回 A 的那一次，是 C 呼叫 cpu_switch_to(C, A)。第一個參數和回傳值都放在 x0，組語沒有改 x0，所以 A 拿到的回傳值是 C。' })
.p('<code>switch_to(prev, next, prev)</code> 的第三個參數就是用來接回傳值的：它把 <code>prev</code> 從 A 覆寫成 C。少了這一步，<code>finish_task_switch(prev)</code> 會替 A 自己收尾，C 就沒有人收：', { cite: ['include/asm-generic/switch_to.h', '((last) = __switch_to((prev), (next)));'] })
.code({ file: CORE, fn: CS, near: 5552, from: '/* Here we just switch the register state and the stack. */', to: 'return finish_task_switch(prev);', title: 'context_switch()（節錄：結尾）', focus: {
    sw: 'switch_to(prev, next, prev);', fin: 'return finish_task_switch(prev);' } })
.code({ file: CORE, fn: 'static struct rq *finish_task_switch(struct task_struct *prev)', from: 'prev_state = READ_ONCE(prev->__state);', to: 'finish_lock_switch(rq);', title: 'finish_task_switch()（節錄：交接）', focus: {
    st: 'prev_state = READ_ONCE(prev->__state);', off: 'finish_task(prev);', un: 'finish_lock_switch(rq);' } })
.code({ file: CORE, fn: 'static struct rq *finish_task_switch(struct task_struct *prev)', from: 'if (unlikely(prev_state == TASK_DEAD)) {', to: 'put_task_struct_rcu_user(prev);', title: 'finish_task_switch()（節錄：回收死掉的 task）', focus: {
    s: 'put_task_stack(prev);', t: 'put_task_struct_rcu_user(prev);' } })
.p('<code>finish_task()</code> 用 release 語意寫 <code>prev-&gt;on_cpu = 0</code>。想喚醒 <code>prev</code> 的另一顆 CPU 會等這個欄位變 0，才把它放到別處執行。順序很重要：<b>先讀 <code>__state</code>，再清 <code>on_cpu</code></b>。清掉之後，<code>prev</code> 隨時可能在別處跑起來。')
.p('看 <code>prev</code> 剛睡著就被另一顆 CPU 喚醒的情形，注意換完 stack 之後 <code>on_cpu</code> 還是 1 的那一段：')
.fig({ type: 'timeline', id: 'oncpu',
  title: 'on_cpu 變 0 之前，別的 CPU 不能接手 prev',
  alt: '時間軸：CPU0 換到 next 的 stack 之後，prev 的 on_cpu 仍是 1，直到 finish_task() 才變 0；CPU1 等到這時才把 prev 排進 runqueue',
  width: 390, height: 238,
  legend: '橫軸是時間，示意不按比例。prev 剛睡著就被喚醒。CPU1 也可能不等，改成請 CPU0 稍後代為喚醒（ttwu_queue_wakelist）；圖中畫等待的那條路。',
  items: {
    v1: { shape: 'vline', x: 160, y: 128, h: 172 }, v2: { shape: 'vline', x: 250, y: 128, h: 172 },
    g: { shape: 'text', x: 150, y: 20, label: '換 stack', size: 14 }, d: { shape: 'text', x: 262, y: 20, label: 'finish_task()', size: 14 },
    l1: { shape: 'text', x: 12, y: 54, label: 'CPU0 用的 stack', anchor: 'start', size: 14 },
    sp: { shape: 'bar', x: 12, y: 80, w: 148, h: 26, label: 'prev 的', tone: 'accent' },
    sn: { shape: 'bar', x: 160, y: 80, w: 218, h: 26, label: 'next 的', tone: 'ok' },
    l2: { shape: 'text', x: 12, y: 116, label: 'prev 的 on_cpu', anchor: 'start', size: 14 },
    o1: { shape: 'bar', x: 12, y: 142, w: 148, h: 26, label: '1', tone: 'warn' },
    o2: { shape: 'bar', x: 160, y: 142, w: 90, h: 26, label: '還是 1', tone: 'warn' },
    o0: { shape: 'bar', x: 250, y: 142, w: 128, h: 26, label: '0' },
    l3: { shape: 'text', x: 12, y: 178, label: 'CPU1 想喚醒 prev', anchor: 'start', size: 14 },
    w: { shape: 'bar', x: 80, y: 204, w: 170, h: 26, label: '等 on_cpu 變 0', tone: 'mute' },
    q: { shape: 'bar', x: 250, y: 204, w: 128, h: 26, label: '排進 runqueue', tone: 'accent' } },
  edges: {}, hot: ['o2'] })
.p('<code>on_cpu</code> 變 0，表示 CPU0 已經離開 <code>prev</code> 的 stack，存檔也寫好了。提早接手，就可能有兩顆 CPU 用同一塊 stack。')
.p('改排程相關程式時的規則：切換前後這一段持有 runqueue lock，中斷關著，不能睡眠。')
.aside('<p>新建的 task 沒有「上次呼叫 <code>context_switch</code>」可返回，所以第 2 回的 <code>ret_from_fork</code> 先呼叫 <code>schedule_tail()</code>，它做的就是 <code>finish_task_switch()</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：自己拆不掉的東西，交給下一個執行者收尾。</b>stack、鎖、借來的 <code>mm</code> 都在切換之後處理。',
  { proof: '原始碼：<code>finish_task()</code> 是 <code>smp_store_release(&amp;prev-&gt;on_cpu, 0)</code>。', cite: [[CORE, 'smp_store_release(&prev->on_cpu, 0);'], [CORE, 'This must be the very last reference to @prev from this CPU.']] })

.section('在不能切換的地方睡覺會被抓到', {
  goal: '持有 spinlock 或關掉搶佔時呼叫了會睡的函式，kernel 立刻指出來。',
  problem: '切換走之後，鎖仍被持有，等它的 CPU 會一直轉。這是寫 driver 最常見的錯之一：在 <code>spin_lock()</code> 裡呼叫 <code>kmalloc(GFP_KERNEL)</code>、<code>mutex_lock()</code>、<code>msleep()</code>。' })
.p('<code>__schedule()</code> 一開始的 <code>schedule_debug()</code> 檢查搶佔計數。spinlock 和 <code>preempt_disable()</code> 都會增加它：')
.code({ file: CORE, fn: 'static inline void schedule_debug(struct task_struct *prev, bool preempt)', from: 'if (unlikely(in_atomic_preempt_off())) {', to: 'preempt_count_set(PREEMPT_DISABLED);', title: 'schedule_debug()（節錄）', focus: { c: 'if (unlikely(in_atomic_preempt_off())) {', b: '__schedule_bug(prev);' } })
.p('訊息是 <code>BUG: scheduling while atomic: 名稱/pid/preempt_count</code>。它只在<b>真的切換</b>時才出現，沒睡到就漏掉。開發時用 <code>CONFIG_DEBUG_ATOMIC_SLEEP</code>（build <code>B2</code> 一類）加上 <code>might_sleep()</code>，沒睡到也會報。')
.conclude('<b>手法：在單一必經之處檢查不變量</b>，比在每個呼叫點檢查可靠。',
  { proof: '實測：<code>insmod stk.ko atomic=1</code> 印出 <code>BUG: scheduling while atomic: insmod/78/0x00000002</code>。' })

.verify('<p><code>verify/run.sh ch04-switch-b1</code> 在 <code>cpu_switch_to</code> 停兩次（條件中斷點：user→kernel thread、kernel thread→user）：</p>' +
  '<pre>ch04 user-&gt;kernel: next-&gt;mm=0: 1, next-&gt;active_mm == prev-&gt;mm: 1\nch04 user-&gt;kernel: mm_users=1 mm_count=2\nch04 next resumes at 0xffff800081468cfc &lt;__switch_to+252&gt;\nch04 kernel-&gt;user: prev-&gt;active_mm=0: 1, next-&gt;active_mm == next-&gt;mm: 1\nch04 sizeof cpu_context=104</pre>' +
  '<p>對照總目標：換到 kernel thread 時借用位址空間；換回 user 時歸還。在自己的系統上觀察切換次數：<code>/proc/&lt;pid&gt;/status</code> 的 <code>voluntary_ctxt_switches</code>，或 ftrace 的 <code>sched:sched_switch</code> 事件。</p>')
.next('<code>cpu_switch_to</code> 只換了最少的暫存器。thread pointer、FP/SIMD 這些呢？下回看它外面那層 <code>__switch_to()</code>。')
.emit();
