'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const SCHED = 'include/linux/sched.h', FORK = 'kernel/fork.c';

P.chapter({ series: __dirname + '/series.json', n: 1 })

.section('用一種結構表示所有可以被排程的東西', {
  goal: '排程器只需要認識一種物件。',
  problem: '課本把 process（資源的擁有者，PCB）和 thread（執行的單位，TCB）分成兩種結構。排程器要處理 thread，資源管理要處理 process，kernel thread 又是另一種。kernel 要怎麼避免三套程式？' })
.p('Linux 只有 <code>struct task_struct</code>。每個可以被排程的執行流都有自己的一份。它很大，最前面是 <code>thread_info</code>：組合語言在入口和出口要讀的少數旗標。')
.code({ file: SCHED, fn: 'struct task_struct {', to: 'unsigned int			__state;', title: 'struct task_struct（節錄：開頭）', focus: { ti: 'struct thread_info		thread_info;' } })
.p('因為 <code>thread_info</code> 是第一個成員，「目前 task 的指標」和「目前 <code>thread_info</code> 的指標」是同一個位址。arm64 把這個位址放在 <code>SP_EL0</code> 暫存器（kernel 執行時用另一個 stack pointer，所以這個暫存器空著）。<code>current</code> 就是讀它：')
.code({ file: 'arch/arm64/include/asm/current.h', fn: 'static __always_inline struct task_struct *get_current(void)', focus: { mrs: 'asm ("mrs %0, sp_el0" : "=r" (sp_el0));' } })
.fig({ type: 'struct', id: 'ts', name: 'struct task_struct（B1 上共 4160 位元組，節錄）', fields: [
    { id: 'f-ti', name: 'thread_info', type: 'struct', note: 'offset 0，24 位元組', cls: 'hot' },
    { id: 'f-state', name: '__state', type: 'unsigned int', note: '在跑、在睡、還沒啟動' },
    { id: 'f-stack', name: 'stack', type: 'void *', note: '自己的 kernel stack（第 4 回）', cls: 'meta' },
    { gap: '排程器的欄位…' },
    { id: 'f-mm', name: 'mm / active_mm', type: 'struct mm_struct *', note: '位址空間（第 5 回）', cls: 'meta' },
    { id: 'f-pid', name: 'pid / tgid', type: 'pid_t', note: '自己的編號 / thread group 的編號' },
    { id: 'f-files', name: 'files, fs, signal, sighand, nsproxy', type: '指標', note: '可以共享的資源', cls: 'meta' },
    { id: 'f-thread', name: 'thread', type: 'struct thread_struct', note: '架構相關的暫存器存檔' } ],
  caption: '資源不內嵌在 task_struct 裡，而是用指標指過去。' })
.aside('<p><code>thread_info</code> 放在 <code>task_struct</code> 裡是 <code>CONFIG_THREAD_INFO_IN_TASK</code>，arm64 固定開啟。舊書說它在 kernel stack 底部，那是其他做法：stack 一爆就蓋掉它。</p>', { kind: 'deep' })
.conclude(`可排程的單位只有 task。${r('f-ti', '<code>thread_info</code>')} 在最前面，所以一個暫存器同時給出兩者。`,
  { proof: 'GDB：<code>sizeof(task_struct)=4160</code>，<code>thread_info</code> 在 offset 0；<code>$SP_EL0</code> 指到的 task 與它的 <code>thread_info</code> 同位址。', cite: ['arch/arm64/Kconfig', 'select THREAD_INFO_IN_TASK'] })

.section('讓共享變成逐項的選擇', {
  goal: '建立 task 時，位址空間、檔案表、訊號處理各自決定共享或複製一份。',
  problem: 'thread 要共享記憶體和檔案；fork 出來的子行程要獨立；容器還要介於兩者之間。如果寫「建立 process」和「建立 thread」兩條路，中間的組合就做不到。' })
.p('每種資源各有一個 <code>copy_xxx()</code>，看同一組 <code>clone_flags</code> 裡的一個 bit。檔案表是最清楚的例子：有 <code>CLONE_FILES</code> 就把參考計數加一、指向同一份；沒有就複製一份。')
.code({ file: FORK, fn: 'static int copy_files(u64 clone_flags, struct task_struct *tsk,', focus: {
    share: 'if (clone_flags & CLONE_FILES) {', ref: 'atomic_inc(&oldf->count);', dup: 'newf = dup_fd(oldf, NULL);' } })
.p('位址空間也是同一個形狀，看的是 <code>CLONE_VM</code>：')
.code({ file: FORK, fn: 'static int copy_mm(u64 clone_flags, struct task_struct *tsk)', from: 'oldmm = current->mm;', title: 'copy_mm()（節錄：後半）', focus: {
    kt: 'if (!oldmm)', share: 'mmget(oldmm);', dup: 'mm = dup_mm(tsk, current->mm);' } })
.p('第一個判斷是 kernel thread：父代沒有 <code>mm</code>，子代也沒有。<code>dup_mm()</code> 是第 3 回的主角。')
.p('把兩個分支畫出來。看新的 task 的箭頭指到哪裡：')
.fig({ type: 'tree', id: 'share',
  title: '差別只在指向新的一份，還是同一份',
  alt: '上格 fork：父和子的 task 各自指向自己的 mm 和 files。下格 pthread_create：呼叫者和新的 task 指向同一個 mm 和同一個 files',
  width: 390, height: 372,
  legend: '只畫兩種資源。fs、訊號處理函式也是各看一個旗標。fork 複製的是 mm 這個管理結構，不是把資料頁全部抄一份（第 3 回）。',
  items: {
    af: { shape: 'box', x: 195, y: 92, w: 382, h: 172 },
    at: { shape: 'text', x: 16, y: 26, label: 'fork()：沒有共享旗標', anchor: 'start', size: 15 },
    ap: { shape: 'box', x: 48, y: 108, w: 68, h: 48, label: 'task', sub: '父' },
    ac: { shape: 'box', x: 342, y: 108, w: 68, h: 48, label: 'task', sub: '子', tone: 'accent' },
    apm: { shape: 'box', x: 151, y: 74, w: 76, h: 48, label: 'mm', sub: '位址空間' },
    apf: { shape: 'box', x: 151, y: 142, w: 76, h: 48, label: 'files', sub: '檔案表' },
    acm: { shape: 'box', x: 239, y: 74, w: 76, h: 48, label: 'mm', sub: '複製的', tone: 'accent' },
    acf: { shape: 'box', x: 239, y: 142, w: 76, h: 48, label: 'files', sub: '複製的', tone: 'accent' },
    bf: { shape: 'box', x: 195, y: 280, w: 382, h: 172 },
    bt: { shape: 'text', x: 16, y: 214, label: 'pthread_create()：帶共享旗標', anchor: 'start', size: 15 },
    bp: { shape: 'box', x: 48, y: 296, w: 68, h: 48, label: 'task', sub: '呼叫者' },
    bc: { shape: 'box', x: 342, y: 296, w: 68, h: 48, label: 'task', sub: '新的', tone: 'accent' },
    bm: { shape: 'box', x: 195, y: 262, w: 100, h: 48, label: 'mm', sub: '同一份' },
    bfi: { shape: 'box', x: 195, y: 330, w: 100, h: 48, label: 'files', sub: '同一份' } },
  edges: {
    'ap-m': { from: 'ap', to: 'apm' }, 'ap-f': { from: 'ap', to: 'apf' },
    'ac-m': { from: 'ac', to: 'acm' }, 'ac-f': { from: 'ac', to: 'acf' },
    'bp-m': { from: 'bp', to: 'bm' }, 'bp-f': { from: 'bp', to: 'bfi' },
    'bc-m': { from: 'bc', to: 'bm' }, 'bc-f': { from: 'bc', to: 'bfi' } },
  hot: ['bm', 'bfi'] })
.p('兩邊都多了一個 task。差別只在新 task 的指標：<code>fork()</code> 指向複製出來的一份，<code>pthread_create()</code> 指向原來那一份。')
.p('旗標不是任意組合。<code>copy_process()</code> 一開始就擋掉語意不成立的組合：')
.code({ file: FORK, fn: '__latent_entropy struct task_struct *copy_process(', from: 'if ((clone_flags & CLONE_THREAD) && !(clone_flags & CLONE_SIGHAND))', to: 'if ((clone_flags & CLONE_SIGHAND) && !(clone_flags & CLONE_VM))',
  skip: [], focus: { t: 'if ((clone_flags & CLONE_THREAD) && !(clone_flags & CLONE_SIGHAND))', s: 'if ((clone_flags & CLONE_SIGHAND) && !(clone_flags & CLONE_VM))' } })
.p('所以有一條鏈：<b>同一個 thread group ⇒ 共享訊號處理函式 ⇒ 共享位址空間</b>。訊號處理函式是一個 user 位址；位址空間不同的兩個 task 共享它沒有意義。')
.fig({ type: 'table', id: 'flags', cols: ['你呼叫', '帶的主要旗標', '結果'], rows: [
    { id: 'r-fork', cells: ['<code>fork()</code>', '沒有任何共享旗標，只有 <code>CHILD_SETTID</code>、<code>CHILD_CLEARTID</code>', '全部複製'] },
    { id: 'r-pt', cells: ['<code>pthread_create()</code>', '<code>VM FS FILES SIGHAND THREAD SYSVSEM SETTLS</code> …', '幾乎全部共享'], cls: 'hot' },
    { id: 'r-kt', cells: ['<code>kernel_thread()</code>', 'kernel 自己加 <code>VM UNTRACED</code>', '沒有 user 位址空間可共享'] } ] })
.aside('<p>資源太多時，新的旗標寫在 <code>clone3()</code> 的結構裡。舊的 <code>clone()</code> 只有 32 位元旗標，最低 8 bit 還要放子行程結束時送給父行程的訊號號碼。</p>', { kind: 'deep', title: '進階（可跳過）：clone 與 clone3' })
.conclude('<b>手法：把「兩種物件」拆成一組獨立的開關</b>，新的組合不需要新的結構。',
  { proof: 'ftrace 的 <code>task:task_newtask</code> 事件：<code>fork</code> 是 <code>clone_flags=1200000</code>，<code>pthread_create</code> 是 <code>3d0f00</code>。' })

.section('分清 pid、tgid 和 kernel thread', {
  goal: '看到一個 task，能判斷它是主 thread、其他 thread，還是 kernel thread。',
  problem: '共享是逐項的，但使用者仍然期待「一個 process 一個 PID」：<code>getpid()</code> 在所有 thread 要回傳同一個值，<code>kill</code> 要能打到整組。' })
.p('每個 task 有自己的 <code>pid</code>。同組的 task 另外有相同的 <code>tgid</code>（thread group ID）：')
.code({ file: FORK, fn: '__latent_entropy struct task_struct *copy_process(', from: 'p->pid = pid_nr(pid);', title: 'copy_process()（節錄：填 pid 與 tgid）', to: 'p->tgid = p->pid;', focus: {
    pid: 'p->pid = pid_nr(pid);', th: 'p->tgid = current->tgid;', proc: 'p->tgid = p->pid;' } })
.p('user 看到的 PID 是 <code>tgid</code>，user 看到的 TID 是 <code>pid</code>。在 kernel 裡讀程式時，看到 <code>pid</code> 要想成「thread 編號」。')
.p('kernel thread 的特徵是 <code>PF_KTHREAD</code> 旗標，而且沒有 <code>mm</code>。要拿別的 task 的 <code>mm</code>，不能直接讀指標：那個 task 可能正在退出。要用 <code>get_task_mm()</code>：')
.code({ file: FORK, fn: 'struct mm_struct *get_task_mm(struct task_struct *task)', focus: {
    kt: 'if (task->flags & PF_KTHREAD)', lock: 'task_lock(task);', get: 'mmget(mm);' } })
.p('<code>task_lock()</code> 保護 <code>task-&gt;mm</code> 不在讀的當下被換掉，<code>mmget()</code> 增加參考計數，用完要配 <code>mmput()</code>。kernel thread 可能暫時借用別人的 <code>mm</code>（<code>kthread_use_mm()</code>），所以要先檢查 <code>PF_KTHREAD</code>，只看指標不夠。')
.aside('<p><code>copy_process()</code> 之外，還有兩個包裝：<code>kernel_thread()</code> 建立有 <code>PF_KTHREAD</code> 的 thread；<code>user_mode_thread()</code> 建立一個沒有 <code>PF_KTHREAD</code>、之後會 exec 成 user 程式的 thread。PID 1 是 <code>rest_init()</code> 直接呼叫 <code>kernel_clone()</code> 建的，同樣沒有 <code>PF_KTHREAD</code>，起步時也沒有 <code>mm</code>。</p>', { kind: 'deep' })
.conclude('<code>tgid</code> 是「process」，<code>pid</code> 是「thread」，<code>PF_KTHREAD</code> 是 kernel thread。常見錯法是直接解參考 <code>other-&gt;mm</code>。',
  { proof: 'GDB 停在第一次 <code>wake_up_new_task</code>：新 task 的 <code>PF_KTHREAD=0</code> 而 <code>mm=0</code>，它的起始函式是 <code>kernel_init</code>（PID 1）。', cite: [['init/main.c', 'kernel_init,', 755], ['init/main.c', 'pid = kernel_clone(&init_args);']] })

.section('安全地拿住別的 task', {
  goal: '用 PID 找到一個 task 之後，它在你用完之前不會被釋放。',
  problem: 'driver 或子系統常要「對 PID 1234 做某件事」。查到指標的下一刻，那個 task 可能在另一顆 CPU 上退出。' })
.p('查表要在 RCU 讀取區內做，離開之前先加一個參考。<code>find_get_task_by_vpid()</code> 把兩步包好：')
.code({ file: 'kernel/pid.c', fn: 'struct task_struct *find_get_task_by_vpid(pid_t nr)', focus: {
    lock: 'rcu_read_lock();', find: 'task = find_task_by_vpid(nr);', get: 'get_task_struct(task);', un: 'rcu_read_unlock();' } })
.p('用完一定要 <code>put_task_struct()</code>。這個參考只保住 <code>task_struct</code> 本身。它不保證 task 還活著，也不保住 <code>mm</code>（要用 <code>get_task_mm()</code>）和 kernel stack（第 4 回）。')
.p('下圖是一個 task 退出的過程，你從它還活著時就拿著參考。看你放手之前，哪些東西已經沒了：')
.fig({ type: 'timeline', id: 'life',
  title: '你的參考只留住 task_struct',
  alt: '時間軸：你拿著參考的期間，task 的 mm 先變成 NULL，接著 kernel stack 釋放、PID 查不到，只有 task_struct 留到你呼叫 put_task_struct',
  width: 390, height: 308,
  legend: '橫軸是時間，示意不按比例。實心是還在，虛線是已經沒了。畫的是由父行程 wait 回收的主 thread。父行程可能在最後一次切換之前就回收，這時 stack 和 PID 的先後相反。mm 可能還有別的 thread 在用，這裡只表示這個 task 的指標。放手之後，task_struct 要等其他參考也放掉才釋放。',
  items: {
    l1: { shape: 'text', x: 12, y: 16, label: 'task->mm', anchor: 'start', size: 14 },
    mm: { shape: 'bar', x: 12, y: 40, w: 118, h: 26, tone: 'ok' },
    mmx: { shape: 'bar', x: 130, y: 40, w: 220, h: 26, tone: 'mute', label: 'exit_mm() 設成 NULL' },
    l2: { shape: 'text', x: 12, y: 72, label: 'kernel stack', anchor: 'start', size: 14 },
    st: { shape: 'bar', x: 12, y: 96, w: 154, h: 26, tone: 'ok' },
    stx: { shape: 'bar', x: 166, y: 96, w: 184, h: 26, tone: 'mute', label: '最後一次切換後釋放' },
    l3: { shape: 'text', x: 12, y: 128, label: '用 PID 找得到', anchor: 'start', size: 14 },
    pid: { shape: 'bar', x: 12, y: 152, w: 192, h: 26, tone: 'ok' },
    pidx: { shape: 'bar', x: 204, y: 152, w: 146, h: 26, tone: 'mute', label: '父行程 wait 後移除' },
    l4: { shape: 'text', x: 12, y: 184, label: 'task_struct', anchor: 'start', size: 14 },
    ts: { shape: 'bar', x: 12, y: 214, w: 338, h: 26, tone: 'accent', label: '參考還在，就不會被釋放' },
    ref: { shape: 'bar', x: 64, y: 262, w: 286, h: 26, tone: 'accent', label: '你拿著參考' },
    get: { shape: 'text', x: 64, y: 292, label: 'get_task_struct()', anchor: 'start', size: 14 },
    put: { shape: 'text', x: 292, y: 292, label: 'put_task_struct()', size: 14 } },
  edges: {}, hot: ['ts'] })
.p('只有 <code>task_struct</code> 撐到你放手。其他三樣各有自己的結束時間，不會等你。')
.p('常見錯法有三種：把指標存起來卻沒加參考；加了參考卻在錯誤路徑忘了放；拿到參考就以為 <code>task-&gt;mm</code> 一定非 <code>NULL</code>。')
.conclude('<b>手法：在保護下查到，離開保護前換成參考。</b>每一種資源的生命期各自管理。',
  { proof: '未確認：開 build <code>B2</code>（KASAN），寫一個不加參考就保存指標的 module，可觀察到 use-after-free 報告。' })

.verify('<p>在 <code>B1</code> 上跑 <code>apps/ch04-lab/lab.sh</code>。<code>kcmp(2)</code> 讓 user 程式問 kernel：「這兩個 task 的某項資源是不是同一份？」1 表示同一份。</p>' +
  '<pre>ch04 fork     same_tgid=0 mm=0 files=0 fs=0 sighand=0\nch04 pthread  same_tgid=1 mm=1 files=1 fs=1 sighand=1\nch04 CLONE_VM same_tgid=0 mm=1 files=0 fs=0 sighand=0\nch04 clone_flags=1200000\nch04 clone_flags=3d0f00\nch04 clone_flags=100</pre>' +
  '<p>第三列是自己用 <code>clone(CLONE_VM)</code> 做的「半個 thread」：共享記憶體，其他都是複製。它不在同一個 thread group，可見共享是逐項的。</p>')
.next('旗標決定了要共享什麼。下一回跟著 <code>copy_process()</code> 看子 task 怎麼一步步長出來，以及它第一次執行時從哪裡開始。')
.emit();
