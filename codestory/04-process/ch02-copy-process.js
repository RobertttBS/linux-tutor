'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const FORK = 'kernel/fork.c', PROC = 'arch/arm64/kernel/process.c';
const CP = '__latent_entropy struct task_struct *copy_process(';

P.chapter({ series: __dirname + '/series.json', n: 2 })
.recall('上回看到：可排程的單位只有 <code>task_struct</code>，每一項資源由 <code>CLONE_*</code> 旗標決定共享或複製。這一回跟著 <code>fork()</code> 走完建立的全程。')

.section('先複製一份外殼', {
  goal: '有一個新的 <code>task_struct</code> 和它自己的 kernel stack。',
  problem: '<code>task_struct</code> 有幾百個欄位。逐欄初始化容易漏掉新增的欄位。父行程的大部分設定（名稱、排程策略、憑證）子行程本來就要繼承。怎麼開始最省事？' })
.p('整個結構先照抄，再把不能共享的欄位改掉。<code>fork()</code>、<code>clone()</code>、<code>kernel_thread()</code> 最後都走 <code>kernel_clone()</code>，它呼叫 <code>copy_process()</code>，第一步是 <code>dup_task_struct()</code>：')
.code({ file: FORK, fn: 'static struct task_struct *dup_task_struct(', to: 'setup_thread_stack(tsk, orig);', title: 'dup_task_struct()（節錄：前半）', focus: {
    a: 'tsk = alloc_task_struct_node(node);', c: 'err = arch_dup_task_struct(tsk, orig);', s: 'err = alloc_thread_stack_node(tsk, node);' } })
.p('arm64 的 <code>arch_dup_task_struct()</code> 核心是一行結構指派。它在複製之前先把父行程還留在 FP/SIMD 暫存器裡的值存回記憶體，否則子行程抄到舊值：')
.code({ file: PROC, fn: 'int arch_dup_task_struct(struct task_struct *dst, struct task_struct *src)', to: 'dst->thread.sve_state = NULL;', title: 'arch_dup_task_struct()（節錄：前半）', focus: {
    save: 'fpsimd_save_and_flush_current_state();', copy: '*dst = *src;', fix: 'dst->thread.sve_state = NULL;' } })
.p('照抄之後，<code>sve_state</code> 這類指標指著父行程的緩衝區，必須清掉。<b>這是「照抄再修正」的代價：每多一個指標欄位，就要想它該不該清。</b>')
.p('下圖畫兩個這樣的指標。看子的箭頭：剛抄完時指到哪裡，最後又指到哪裡。')
.fig({ type: 'tree', id: 'dup',
  title: '照抄之後，子的指標還指著父的東西',
  alt: '子 task_struct 剛抄完時，stack 和 sve_state 兩個指標都指向父的東西；接著 stack 換成新的 kernel stack，sve_state 清成 NULL',
  width: 390, height: 330,
  legend: '虛線箭頭只在剛抄完時成立，實線箭頭是最後的樣子。只畫兩個指標。mm、files 這些可以共用的，下一節逐項處理。SVE 是可選的向量暫存器，本章模擬的 cortex-a57 沒有，它的 sve_state 本來就是 NULL。',
  items: {
    pv: { shape: 'box', x: 84, y: 34, w: 150, h: 48, label: 'SVE 緩衝區', sub: '父的' },
    cv: { shape: 'box', x: 306, y: 34, w: 150, h: 48, label: 'NULL', sub: '清掉', tone: 'accent' },
    pf: { shape: 'box', x: 84, y: 165, w: 150, h: 134 },
    cf: { shape: 'box', x: 306, y: 165, w: 150, h: 134 },
    pp: { shape: 'box', x: 84, y: 124, w: 120, h: 34, label: 'sve_state' },
    pt: { shape: 'text', x: 84, y: 165, label: '父 task_struct', size: 15 },
    ps: { shape: 'box', x: 84, y: 206, w: 120, h: 34, label: 'stack' },
    cp: { shape: 'box', x: 306, y: 124, w: 120, h: 34, label: 'sve_state' },
    ct: { shape: 'text', x: 306, y: 165, label: '子 task_struct', size: 15 },
    cs: { shape: 'box', x: 306, y: 206, w: 120, h: 34, label: 'stack' },
    pk: { shape: 'box', x: 84, y: 296, w: 150, h: 48, label: 'kernel stack', sub: '父的' },
    ck: { shape: 'box', x: 306, y: 296, w: 150, h: 48, label: 'kernel stack', sub: '子的，新配置', tone: 'accent' } },
  edges: {
    'p-v': { from: 'pp', to: 'pv' }, 'p-k': { from: 'ps', to: 'pk' },
    'c-pv': { from: 'cp', to: 'pv', dashed: true }, 'c-pk': { from: 'cs', to: 'pk', dashed: true },
    'c-v': { from: 'cp', to: 'cv' }, 'c-k': { from: 'cs', to: 'ck' } },
  hot: ['cv', 'ck'] })
.p('<code>stack</code> 換成新配置的一塊，<code>sve_state</code> 清成 <code>NULL</code>。兩個都不再碰到父的東西。')
.conclude('子 task 從父的副本開始，只改必須不同的欄位。',
  { proof: '<code>sizeof(task_struct)</code> 在 B1 上是 4160 位元組，一次結構指派完成抄寫。' })

.section('把資源一項一項接上', {
  goal: '子 task 拿到憑證、檔案、位址空間和自己的 PID；任何一步失敗都能完整退回。',
  problem: '接下來有二十幾個步驟，每一步都可能因為記憶體不足或限額失敗。失敗時不能漏掉已經配置的東西，也不能讓別人看到做到一半的 task。' })
.p('<code>copy_process()</code> 對每一步用同一個形狀：呼叫、失敗就跳到對應標籤。標籤大致按<b>相反順序</b>排列，掉下去就依序撤銷前面的步驟。例外是 <code>exit_files()</code>：它移到 <code>sched_cancel_fork()</code> 之後，因為開了 sched_ext（<code>CONFIG_SCHED_CLASS_EXT</code>）時，關檔可能要拿排程器在 fork 期間持有的鎖。')
.code({ file: FORK, fn: CP, from: 'retval = copy_files(clone_flags, p, args->no_files);', to: 'retval = copy_thread(p, args);', title: 'copy_process()（節錄：複製資源）', focus: {
    f: 'retval = copy_files(clone_flags, p, args->no_files);', m: 'retval = copy_mm(clone_flags, p);', t: 'retval = copy_thread(p, args);' } })
.code({ file: FORK, fn: CP, from: 'bad_fork_cleanup_thread:', to: 'exit_nsproxy_namespaces(p);', title: 'copy_process()（節錄：錯誤路徑的一段）', focus: {
    a: 'exit_thread(p);', b: 'exit_nsproxy_namespaces(p);' } })
.p('要改這個函式時守住兩件事。第一，新步驟的撤銷標籤要插在對的位置。第二，撤銷函式要能處理「只做到一半」的狀態，例如 <code>p-&gt;files</code> 先設成 <code>NULL</code>，撤銷時才能判斷有沒有東西要放。')
.p('PID 是在資源都到手之後才由 <code>alloc_pid()</code> 配置的。在那之前，沒有任何號碼能讓別人找到這個子 task。')
.conclude('<b>手法：用倒序的 goto 標籤做錯誤回收。</b>每個步驟只負責撤銷自己。',
  { proof: '只實測了最淺的一條（下一節的上限檢查）。中段標籤未確認：開 <code>CONFIG_FAULT_INJECTION</code> 讓配置失敗來觀察。', cite: ['Documentation/process/coding-style.rst', 'The goto statement comes in handy when a function exits from multiple'] })

.section('在花成本之前擋掉不該成功的 fork', {
  goal: '超過上限、或父行程有訊號待處理時，fork 乾淨地失敗。',
  problem: '無限制的 fork 會吃光記憶體。另外，訊號如果在建立途中送到整個 process group，新的子行程可能漏收。' })
.p('<code>copy_process()</code> 在配置任何東西之前先看訊號。有待處理的訊號就回 <code>-ERESTARTNOINTR</code>，處理完訊號後系統呼叫自動重做，user 看不到這個錯誤碼：')
.code({ file: FORK, fn: CP, from: 'retval = -ERESTARTNOINTR;', to: 'goto fork_out;', toNear: 2148, title: 'copy_process()（節錄：訊號檢查）', focus: { r: 'retval = -ERESTARTNOINTR;', s: 'if (task_sigpending(current))' } })
.p('這個檢查只管已經到的訊號。檢查完才送給整個 process group（或更大範圍）的，由另一份紀錄 <code>delayed</code> 接住。父行程在檢查之前就掛上它（建立 thread 時不掛），途中送來的訊號會多記一份在裡面。子行程公開時，這份紀錄變成它的待處理訊號，效果等於訊號在 fork 完成後才到。', { cite: [[FORK, 'hlist_add_head(&delayed.node, &current->signal->multiprocess);'], ['kernel/signal.c', '/* Let multiprocess signals appear after on-going forks */'], [FORK, 'p->signal->shared_pending.signal = delayed.signal;']] })
.p('拿到憑證後檢查兩個上限：這個使用者的 <code>RLIMIT_NPROC</code>，和全系統的 <code>max_threads</code>。兩者都回 <code>-EAGAIN</code>。這時 <code>task_struct</code> 和 kernel stack 已經配好，但還沒複製檔案和位址空間，失敗時要退回：')
.code({ file: FORK, fn: CP, from: 'if (is_rlimit_overlimit(task_ucounts(p), UCOUNT_RLIMIT_NPROC, rlimit(RLIMIT_NPROC))) {', to: 'goto bad_fork_cleanup_count;', toNear: 2222, title: 'copy_process()（節錄：上限）', skip: [], focus: {
    u: 'if (is_rlimit_overlimit(task_ucounts(p), UCOUNT_RLIMIT_NPROC, rlimit(RLIMIT_NPROC))) {', m: 'if (data_race(nr_threads >= max_threads))' } })
.p('注意兩件事。<code>INIT_USER</code>（root）和有 <code>CAP_SYS_RESOURCE</code> 或 <code>CAP_SYS_ADMIN</code> 的行程不受 <code>RLIMIT_NPROC</code> 限制，但仍受 <code>max_threads</code> 限制。<code>data_race()</code> 表示這裡故意不拿鎖讀：上限只是防 fork bomb，多建一兩個沒有關係。')
.conclude('<b>手法：便宜的檢查放最前面；粗略的上限可以不精確，省下鎖。</b>',
  { proof: '實測：把 <code>/proc/sys/kernel/threads-max</code> 設成 20，root 的 <code>fork()</code> 回 <code>-1</code>、<code>errno=EAGAIN</code>。' })

.section('讓別人看得到，但還不能跑', {
  goal: '子 task 出現在行程樹和 PID 表裡，而且沒有任何 CPU 能執行它。',
  problem: '一旦別人能用 PID 找到它，<code>kill</code> 或喚醒就可能打過來。這時它還沒排進任何 runqueue。' })
.p('<code>sched_fork()</code> 很早就把狀態設成 <code>TASK_NEW</code>，任何喚醒都不會把它排進去：')
.code({ file: 'kernel/sched/core.c', fn: 'int sched_fork(u64 clone_flags, struct task_struct *p)', to: 'p->__state = TASK_NEW;', title: 'sched_fork()（節錄：開頭）', focus: { n: 'p->__state = TASK_NEW;' } })
.p('公開的那一段在 <code>write_lock_irq(&amp;tasklist_lock)</code> 之下。進鎖後先檢查最後一次失敗條件，之後<b>不再有任何失敗路徑</b>：')
.code({ file: FORK, fn: CP, from: '/* Let kill terminate clone/fork in the middle */', to: 'init_task_pid_links(p);', title: 'copy_process()（節錄：最後一個失敗點）', focus: {
    k: 'if (fatal_signal_pending(current)) {', n: '/* No more failure paths after this point. */' } })
.p('最後由 <code>kernel_clone()</code> 喚醒它。<code>wake_up_new_task()</code> 把狀態改成 <code>TASK_RUNNING</code>、挑一顆 CPU、放進 runqueue：')
.code({ file: FORK, fn: 'pid_t kernel_clone(struct kernel_clone_args *args)', from: 'pid = get_task_pid(p, PIDTYPE_PID);', to: 'wake_up_new_task(p);', title: 'kernel_clone()（節錄）', skip: [['if (clone_flags & CLONE_VFORK) {', 'task_unlock(p);']], focus: {
    nr: 'nr = pid_vnr(pid);', w: 'wake_up_new_task(p);' } })
.p('下圖把這幾個時刻排在一起。看「公開」和「喚醒」之間的空檔。')
.fig({ type: 'timeline', id: 'seen',
  title: '先讓別人找得到，再讓它能跑',
  alt: '時間軸：過了最後一次檢查，fork 不再失敗；接著公開，用 PID 找得到子 task；喚醒之後它才能被 CPU 執行。公開到喚醒之間找得到但不能跑',
  width: 390, height: 262,
  legend: '橫軸是時間，示意不按比例。灰色是不成立的期間。「公開」指 attach_pid()，「喚醒」指 wake_up_new_task()。最後檢查和公開都在同一次持有 tasklist_lock 的期間內。空檔裡的狀態是 TASK_NEW，它從 sched_fork() 就設好，比圖上的空檔早。',
  items: {
    pub: { shape: 'vline', x: 148, y: 138, h: 216, label: '公開' },
    wake: { shape: 'vline', x: 276, y: 138, h: 216, label: '喚醒' },
    l1: { shape: 'text', x: 8, y: 40, label: 'fork 會不會失敗', anchor: 'start', size: 14 },
    f: { shape: 'bar', x: 8, y: 66, w: 126, h: 28, tone: 'warn', label: '還可能失敗' },
    fx: { shape: 'bar', x: 134, y: 66, w: 248, h: 28, tone: 'mute', label: '不會再失敗' },
    l2: { shape: 'text', x: 8, y: 100, label: '用 PID 找得到嗎', anchor: 'start', size: 14 },
    nx: { shape: 'bar', x: 8, y: 126, w: 140, h: 28, tone: 'mute', label: '找不到' },
    n: { shape: 'bar', x: 148, y: 126, w: 234, h: 28, tone: 'accent', label: '找得到' },
    l3: { shape: 'text', x: 8, y: 160, label: 'CPU 能執行嗎', anchor: 'start', size: 14 },
    rx: { shape: 'bar', x: 8, y: 186, w: 268, h: 28, tone: 'mute', label: '不能' },
    r: { shape: 'bar', x: 276, y: 186, w: 106, h: 28, tone: 'ok', label: '能' },
    gap: { shape: 'bar', x: 148, y: 230, w: 128, h: 28, tone: 'accent', label: '找得到但不能跑' } },
  edges: {}, hot: ['gap'] })
.p('空檔裡有人送 <code>kill</code>，也不會把它排進 runqueue：一般的喚醒只認睡眠狀態，不認 <code>TASK_NEW</code>。fork 會失敗的檢查，在公開之前就全部做完了。')
.p('注意順序：<b>PID 號碼在喚醒之前就讀好</b>。喚醒後子 task 可能立刻跑完並釋放。改這段程式時，喚醒之後不能再解參考 <code>p</code>，除非自己先拿了參考（<code>vfork</code> 就用 <code>get_task_struct()</code>）。')
.conclude('公開（加進串列與 PID 表）和啟動（放進 runqueue）是兩個分開的步驟。',
  { proof: '原始碼：喚醒前 <code>__state</code> 是 <code>TASK_NEW</code>；<code>wake_up_new_task()</code> 第一件事是設成 <code>TASK_RUNNING</code>。', cite: [['kernel/sched/core.c', 'WRITE_ONCE(p->__state, TASK_RUNNING);', 5047], ['kernel/fork.c', 'Do this prior waking up the new thread']] })

.section('安排子 task 第一次從哪裡開始', {
  goal: '子行程第一次被排到時回到使用者空間，<code>fork()</code> 的回傳值是 0。',
  problem: '子 task 從來沒有執行過，沒有「上次停下來的地方」。context switch 只會從存檔的暫存器繼續。那麼存檔要填什麼？' })
.p('<code>copy_thread()</code> 偽造兩份存檔。一份是回 user 用的 <code>pt_regs</code>（放在 kernel stack 頂端），一份是 context switch 用的 <code>cpu_context</code>：')
.code({ file: PROC, fn: 'int copy_thread(struct task_struct *p, const struct kernel_clone_args *args)', from: 'if (likely(!args->fn)) {', to: 'childregs->regs[0] = 0;', title: 'copy_thread()（節錄：user task 分支）', focus: {
    cp: '*childregs = *current_pt_regs();', zero: 'childregs->regs[0] = 0;' } })
.code({ file: PROC, fn: 'int copy_thread(struct task_struct *p, const struct kernel_clone_args *args)', from: 'p->thread.cpu_context.pc = (unsigned long)ret_from_fork;', to: 'p->thread.cpu_context.sp = (unsigned long)childregs;', title: 'copy_thread()（節錄：結尾）', focus: {
    pc: { has: 'p->thread.cpu_context.pc = (unsigned long)ret_from_fork;', refs: ['first-pc'] }, sp: { has: 'p->thread.cpu_context.sp = (unsigned long)childregs;', refs: ['first-sp'] } } })
.p(`<code>pt_regs</code> 的 ${r('first-x0', '<code>x0</code>')} 是系統呼叫的回傳值。子行程抄了父的暫存器，只把這一格改成 0。kernel thread 走另一個分支：沒有 user 暫存器可抄，改把函式位址放在 <code>cpu_context.x19</code>、參數放 <code>x20</code>。`)
.p('下圖把兩份存檔依序填好，再看 CPU 怎麼用它們。注意父和子的 <code>pt_regs</code> 最後差在哪一格。')
.fig({ type: 'anim', id: 'first',
  title: '填好兩份存檔，子行程就像剛從 fork() 回來',
  alt: '父的 pt_regs 整份抄給子，只把 x0 改成 0；再填子的 cpu_context，讓 CPU 第一次切到子時從 ret_from_fork 開始，最後用子的 pt_regs 回到 user',
  width: 390, height: 322,
  legend: '程式碼是節錄。只畫 fork 的 user task，kernel thread 走另一個分支。pt_regs 和 cpu_context 只畫關鍵的兩格，其他暫存器省略。整個 cpu_context 先清成 0，所以沒畫的 x19 也是 0。x0 的舊值是系統呼叫的第一個參數。',
  code: { cite: 'arch/arm64/kernel/process.c', lines: [
    '*childregs = *current_pt_regs();',
    'childregs->regs[0] = 0;',
    'p->thread.cpu_context.pc = (unsigned long)ret_from_fork;',
    'p->thread.cpu_context.sp = (unsigned long)childregs;' ] },
  items: {
    pf: { shape: 'box', x: 77, y: 68, w: 146, h: 122 },
    pt: { shape: 'text', x: 77, y: 22, label: '父的 pt_regs', size: 14 },
    ppc: { shape: 'box', x: 77, y: 56, w: 138, h: 34, label: 'pc：fork 返回處' },
    px: { shape: 'box', x: 77, y: 100, w: 138, h: 34, label: 'x0：舊值' },
    regs: { shape: 'box', x: 299, y: 68, w: 174, h: 122 },
    ct: { shape: 'text', x: 299, y: 22, label: '子的 pt_regs', size: 14 },
    cpc: { shape: 'box', x: 299, y: 56, w: 164, h: 34, label: 'pc：fork 返回處' },
    x0: { shape: 'box', x: 299, y: 100, w: 164, h: 34, label: 'x0：舊值' },
    ctx: { shape: 'box', x: 299, y: 246, w: 174, h: 122 },
    sp: { shape: 'box', x: 299, y: 214, w: 164, h: 34, label: 'sp：0' },
    pc: { shape: 'box', x: 299, y: 258, w: 164, h: 34, label: 'pc：0' },
    xt: { shape: 'text', x: 299, y: 292, label: '子的 cpu_context', size: 14 },
    cpu: { shape: 'box', x: 77, y: 246, w: 146, h: 60, label: '之後跑子的 CPU', sub: '正在跑別的 task' } },
  edges: {
    copy: { from: 'pf', to: 'regs', label: '整份抄' },
    'sp-regs': { from: 'sp', to: 'regs' },
    load: { from: 'ctx', to: 'cpu', label: '載入' },
    ret: { from: 'regs', to: 'cpu', label: '載回' } },
  hidden: ['regs', 'ct', 'cpc', 'x0', 'ctx', 'sp', 'pc', 'xt', 'copy', 'sp-regs', 'load', 'ret'],
  steps: [
    { say: '父行程正在 fork 系統呼叫裡。它的 user 暫存器已經存在自己的 kernel stack 上，這份存檔叫 pt_regs。' },
    { say: '整份抄到子的 kernel stack 頂端。子也有了同一個 user 返回位置。', line: 0, show: ['regs', 'ct', 'cpc', 'x0', 'copy'], hot: ['copy'] },
    { say: '只改 x0。回到 user 時，x0 就是 fork() 的回傳值。', line: 1, hide: ['copy'], set: { x0: { label: 'x0：0', tone: 'accent' } }, hot: ['x0'] },
    { say: '第二份存檔 cpu_context 給 context switch 用。pc 填 ret_from_fork，這是子第一次執行的起點。', line: 2,
      show: ['ctx', 'sp', 'pc', 'xt'], set: { pc: { label: 'pc：ret_from_fork', tone: 'accent' } }, hot: ['pc'] },
    { say: 'sp 指向子的 pt_regs。這樣 ret_from_fork 就找得到第一份存檔。', line: 3, show: ['sp-regs'],
      set: { sp: { label: 'sp：子的 pt_regs', tone: 'accent' } }, hot: ['sp-regs'] },
    { say: '子行程第一次被排到。CPU 載入 cpu_context，從 ret_from_fork 開始跑，還在 kernel 裡。', show: ['load'],
      set: { cpu: { sub: '跑 ret_from_fork', tone: 'accent' } }, hot: ['load'] },
    { say: 'ret_from_fork 收尾後，從子的 pt_regs 載回暫存器並回到 user。位置和父相同，x0 是 0。', hide: ['load'], show: ['ret'],
      set: { cpu: { sub: '回到 user，x0＝0', tone: 'ok' } }, hot: ['ret'] } ] })
.p('子行程沒有真的執行過 <code>fork()</code>，只是從同一個位置回到 user，拿到的 <code>x0</code> 是 0。父和子誰先回到 user 並不固定。')
.p('第一次切到它時，CPU 跳到 <code>ret_from_fork</code>：')
.code({ file: 'arch/arm64/kernel/entry.S', fn: 'SYM_CODE_START(ret_from_fork)', end: 'SYM_CODE_END(ret_from_fork)', focus: {
    tail: 'bl	schedule_tail', br: 'cbz	x19, 1f', call: 'blr	x19', ret: 'b	ret_to_user' } })
.p('<code>schedule_tail()</code> 替前一個 task 做完切換收尾（第 5 回）。<code>x19</code> 是 0 就直接回 user；不是 0 就先呼叫那個函式。kernel thread 的函式如果回傳（例如 <code>kernel_init</code> exec 成功之後），也走同一條路回 user。')
.conclude('<b>手法：讓新物件偽裝成「剛好停在收尾程式前」</b>，切換程式就不需要特例。',
  { proof: 'GDB 停在 <code>wake_up_new_task</code>：子的 <code>cpu_context.pc == ret_from_fork</code>，<code>regs[0]=0</code>，user 的 <code>pc</code> 和 <code>sp</code> 與父相同。' })

.verify('<p><code>verify/run.sh ch04-fork-b1</code> 停在第一次 <code>wake_up_new_task</code>（kernel 建立 PID 1），以及第一次由 user 行程發起的建立：</p>' +
  '<p><code>apps/ch04-lab/task.c</code> 的最後一步觸發一條失敗路徑（<code>threads-max=20</code>）：</p><pre>ch04 threads-max=20: fork=-1 errno=EAGAIN</pre>' +
  '<p>GDB 的結果：</p><pre>ch04 new task: kthread=0 mm=0: 1\nch04 cpu_context.pc == ret_from_fork: 1\nch04 cpu_context.x19 = 0xffff800081466df0 &lt;kernel_init&gt;\nch04 sp == stack + 16384 - sizeof(pt_regs): 1 (sizeof pt_regs=336)\nch04 user fork: child x0=0, child pc == parent pc: 1, child sp == parent sp: 1\nch04 user fork: same mm: 0, same files: 0, child-&gt;tgid==child-&gt;pid: 1</pre>' +
  '<p>對照總目標：第 5 行就是「回傳兩次」。父從系統呼叫正常回去，子從同一個 user 指令位置回去，只有 <code>x0</code> 不同。</p>')
.next('子行程的 <code>mm</code> 是新的一份。父行程可能有好幾 GB 記憶體，<code>fork()</code> 怎麼不花那麼久？下回看 <code>dup_mm()</code>。')
.emit();
