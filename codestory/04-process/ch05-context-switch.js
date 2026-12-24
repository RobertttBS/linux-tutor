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
    lazy: 'enter_lazy_tlb(prev->active_mm, next);', borrow: { has: 'next->active_mm = prev->active_mm;', refs: ['a-k'] }, grab: 'mmgrab_lazy_tlb(prev->active_mm);' } })
.p('借用時要多拿一個參考，否則原本的行程在別的 CPU 退出，<code>mm_struct</code> 和它最上層的 page table（pgd）會被釋放，這顆 CPU 卻還掛著。換回 user task 時歸還：')
.code({ file: CORE, fn: CS, near: 5552, from: 'switch_mm_irqs_off(prev->active_mm, next->mm, next);', to: 'prev->active_mm = NULL;', toNear: 5608, title: 'context_switch()（節錄：換到 user task）', focus: {
    sw: 'switch_mm_irqs_off(prev->active_mm, next->mm, next);', back: 'rq->prev_mm = prev->active_mm;' } })
.fig({ type: 'table', id: 'amm', cols: ['task', 'mm', 'active_mm'], rows: [
    { id: 'a-u', cells: ['user process A（換出前）', 'A', 'A'] },
    { id: 'a-k', cells: ['接著換上的 kworker', 'NULL', 'A（借來的）'], cls: 'hot' },
    { id: 'a-b', cells: ['再換到 user process B', 'B', 'B；A 的借用歸還'] } ] })
.p('<code>mm_struct</code> 有兩個計數。<code>mm_users</code> 是「有幾個人在用這份 user 位址空間」，歸零就拆掉所有映射。<code>mm_count</code> 是「這個結構本身還有誰指著」。借用只增加後者。')
.p('跟著單一 thread 的行程 A 走一輪「A → kworker → B」，看 A 的兩個計數：')
.fig({ type: 'table', id: 'tl', cols: ['時間點', 'A 的 mm_users', 'A 的 mm_count', '這顆 CPU 掛的位址空間'], rows: [
    { cells: ['A 在跑', '1', '1（所有 users 合算一個）', 'A'] },
    { cells: ['換到 kworker：<code>mmgrab_lazy_tlb()</code>', '1', '2', 'A（借用）'], cls: 'hot' },
    { cells: ['換到 B：<code>switch_mm</code>，記下 <code>rq-&gt;prev_mm = A</code>', '1', '2', 'B'] },
    { cells: ['B 的 <code>finish_task_switch()</code>：<code>mmdrop_lazy_tlb</code>', '1', '1', 'B'] } ] })
.p('歸還一定發生在新 task 的 stack 上，page table 已經換走之後：')
.code({ file: CORE, fn: 'static struct rq *finish_task_switch(struct task_struct *prev)', from: 'if (mm) {', to: 'mmdrop_lazy_tlb_sched(mm);', title: 'finish_task_switch()（節錄：歸還借用）', focus: { drop: 'mmdrop_lazy_tlb_sched(mm);' } })
.p('不變量：kernel thread 的 <code>mm</code> 永遠是 <code>NULL</code>，不要拿 <code>active_mm</code> 當成「它的位址空間」去讀寫 user 位址。要存取某個行程的 user 記憶體，用 <code>kthread_use_mm()</code>。')
.aside('<p>兩個 thread 屬於同一行程時 <code>prev-&gt;active_mm == next-&gt;mm</code>，arm64 的 <code>switch_mm()</code> 直接跳過。不同行程時，<code>check_and_switch_context()</code> 給每個 <code>mm</code> 一個 ASID 標籤，TLB 不必每次清空；ASID 用完一輪才清（細節在記憶體章）。</p>', { kind: 'deep' })
.conclude('<b>手法：延後切換（lazy）。</b>不會用到的狀態就留著不換，只記下「現在掛的是誰」並保住它的生命期。',
  { proof: 'GDB 在 user→kernel 切換：<code>next-&gt;mm=0</code>、<code>next-&gt;active_mm == prev-&gt;mm</code>，該 mm 的 <code>mm_users=1</code>、<code>mm_count=2</code>。', cite: ['Documentation/mm/active_mm.rst', 'we have "real address spaces" and "anonymous address spaces"'] })

.section('換 stack 和暫存器', {
  goal: 'CPU 改用下一個 task 的 kernel stack，從它上次停下的地方繼續。',
  problem: '課本說「存下全部暫存器，載入另一組」。這裡的切換是 C 程式呼叫的一個函式。編譯器依照呼叫慣例產生程式時，哪些暫存器本來就假設會被函式改掉？' })
.p('AAPCS64 規定被呼叫的函式要保留 <code>x19</code>–<code>x28</code>、<code>fp</code>、<code>sp</code>，還有 SIMD 暫存器 <code>d8</code>–<code>d15</code>。kernel 用 <code>-mgeneral-regs-only</code> 編譯，自己的 C 程式不把值放在 SIMD 暫存器，所以 <code>d8</code>–<code>d15</code> 不在這裡存（user 的值另外處理，第 6 回）。<code>lr</code> 嚴格說不是 callee-saved，存它是因為它就是「下次從哪裡繼續」。<code>cpu_switch_to(prev, next)</code> 就只存這些，存在 <code>task-&gt;thread.cpu_context</code>：')
.code({ file: ENTRY, fn: 'SYM_FUNC_START(cpu_switch_to)', end: 'SYM_FUNC_END(cpu_switch_to)', focus: {
    base: 'mov	x10, #THREAD_CPU_CONTEXT', save: { has: 'stp	x19, x20, [x8], #16', refs: ['c-prev'] }, savelr: 'str	lr, [x8]', load: { has: 'ldp	x19, x20, [x8], #16', refs: ['c-next'] }, sp: { has: 'mov	sp, x9', refs: ['c-sp'] }, cur: 'msr	sp_el0, x1', ret: 'ret' } })
.p(`<code>mov sp, x9</code> 那一行之後，CPU 已經在 ${r('c-next', 'next')} 的 stack 上。最後的 <code>ret</code> 用剛載入的 <code>lr</code>，所以「返回」到 next 上次呼叫 <code>cpu_switch_to</code> 的地方。<code>msr sp_el0, x1</code> 讓 <code>current</code> 指向 next。`)
.fig({ type: 'struct', id: 'cc', structs: [
    { name: 'prev->thread.cpu_context', fields: [ { id: 'c-prev', name: 'x19–x28, fp, sp, pc', val: '現在的值寫進來', cls: 'hot' } ] },
    { name: 'next->thread.cpu_context', fields: [ { id: 'c-next', name: 'x19–x28, fp', val: '讀回 CPU', cls: 'meta' }, { id: 'c-sp', name: 'sp', val: '換 stack 的瞬間', cls: 'meta' }, { id: 'c-pc', name: 'pc', val: '__switch_to 裡的返回點' } ] } ],
  caption: '13 個 64 位元欄位，共 104 位元組。' })
.p('其他暫存器去哪了？呼叫端的 C 程式已把需要的暫時值存在自己的 stack 上。user 的暫存器在進 kernel 時就存進 <code>pt_regs</code>，也在同一塊 stack 上。')
.conclude('<b>手法：把切換做成普通函式呼叫</b>，讓編譯器替你存大部分暫存器。',
  { proof: 'GDB：<code>sizeof(struct cpu_context)=104</code>；睡著的下一個 task，存的 <code>pc</code> 是 <code>__switch_to+252</code>。' })

.section('在新的 stack 上替前一個收尾', {
  goal: '前一個 task 確實離開 CPU 之後，別的 CPU 才能接手它；死掉的 task 才能回收。',
  problem: 'runqueue 的鎖在切換前拿了，切換後誰來放？前一個 task 的 stack 在切換完成前還在用，誰能釋放它？' })
.p('<code>switch_to(prev, next, prev)</code> 第三個參數接回「實際上剛離開的是誰」。一個 task 醒來時，它區域變數裡的 <code>next</code> 早已過時：')
.code({ file: CORE, fn: CS, near: 5552, from: '/* Here we just switch the register state and the stack. */', to: 'return finish_task_switch(prev);', title: 'context_switch()（節錄：結尾）', focus: {
    sw: 'switch_to(prev, next, prev);', fin: 'return finish_task_switch(prev);' } })
.code({ file: CORE, fn: 'static struct rq *finish_task_switch(struct task_struct *prev)', from: 'prev_state = READ_ONCE(prev->__state);', to: 'finish_lock_switch(rq);', title: 'finish_task_switch()（節錄：交接）', focus: {
    st: 'prev_state = READ_ONCE(prev->__state);', off: 'finish_task(prev);', un: 'finish_lock_switch(rq);' } })
.code({ file: CORE, fn: 'static struct rq *finish_task_switch(struct task_struct *prev)', from: 'if (unlikely(prev_state == TASK_DEAD)) {', to: 'put_task_struct_rcu_user(prev);', title: 'finish_task_switch()（節錄：回收死掉的 task）', focus: {
    s: 'put_task_stack(prev);', t: 'put_task_struct_rcu_user(prev);' } })
.p('<code>finish_task()</code> 用 release 語意寫 <code>prev-&gt;on_cpu = 0</code>。想喚醒 <code>prev</code> 的另一顆 CPU 會等這個欄位變 0，才把它放到別處執行。順序很重要：<b>先讀 <code>__state</code>，再清 <code>on_cpu</code></b>。清掉之後，<code>prev</code> 隨時可能在別處跑起來。')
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
