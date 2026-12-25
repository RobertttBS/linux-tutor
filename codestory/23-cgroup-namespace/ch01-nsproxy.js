'use strict';
const { r, chapter } = require('./_common');
const NSH = 'include/linux/nsproxy.h', NSC = 'kernel/nsproxy.c', FORK = 'kernel/fork.c', PID = 'kernel/pid.c', PIDH = 'include/linux/pid.h', PNS = 'kernel/pid_namespace.c';

chapter(1)
.section('找出容器在 kernel 裡是什麼', {
  goal: '知道要到哪些結構裡找「這個行程看到的世界」。',
  problem: '課本用虛擬機講隔離：每個客戶機有自己的 kernel。容器沒有自己的 kernel。那麼「這個容器」在 kernel 裡是哪個結構？' })
.p('答案是<b>沒有這個結構</b>。kernel 只提供幾種互相獨立的「名稱空間」(namespace)。一個 namespace 是某一類全域名稱的一份獨立版本，例如主機名稱、掛載表、網路介面、PID。行程指到哪一份，就看到哪一份。指標大多集中在 <code>struct nsproxy</code>：')
.code({ file: NSH, fn: 'struct nsproxy {', focus: {
  uts: { has: 'struct uts_namespace *uts_ns;', refs: ['t-uts'] }, ipc: { has: 'struct ipc_namespace *ipc_ns;', refs: ['t-ipc'] },
  mnt: { has: 'struct mnt_namespace *mnt_ns;', refs: ['t-mnt'] }, pid: { has: 'struct pid_namespace *pid_ns_for_children;', refs: ['t-pid'] },
  net: { has: 'struct net 	     *net_ns;', refs: ['t-net'] }, cg: { has: 'struct cgroup_namespace *cgroup_ns;', refs: ['t-cg'] },
  cnt: 'refcount_t count;' } })
.p('<code>task_struct</code> 只有一個指標 <code>nsproxy</code>。所有 namespace 都相同的 task 共用同一個 <code>nsproxy</code>，<code>count</code> 記有幾個 task 在用。只要有一種要換，就複製一份新的 <code>nsproxy</code>。')
.p('有兩個例外，寫 kernel 程式時常踩到：<b>user namespace 在 <code>struct cred</code></b>（第 3 回），<b>自己所在的 PID namespace 不在 <code>nsproxy</code></b>，<code>nsproxy</code> 記的只是「子行程要用哪一個」。')
.fig({ type: 'table', id: 't', title: '八種 namespace 記在哪裡', cols: ['種類', '隔離什麼', '取得方式'], rows: [
  { id: 't-uts', cells: ['UTS', '主機名稱、domain name', '<code>nsproxy-&gt;uts_ns</code>'] },
  { id: 't-ipc', cells: ['IPC', 'System V IPC、POSIX message queue', '<code>nsproxy-&gt;ipc_ns</code>'] },
  { id: 't-mnt', cells: ['mount', '掛載表', '<code>nsproxy-&gt;mnt_ns</code>'] },
  { id: 't-net', cells: ['network', '網路介面、路由、socket 表', '<code>nsproxy-&gt;net_ns</code>'] },
  { id: 't-cg', cells: ['cgroup', '看到的 cgroup 樹根', '<code>nsproxy-&gt;cgroup_ns</code>'] },
  { id: 't-time', cells: ['time', 'monotonic 與 boottime 的偏移', '<code>nsproxy-&gt;time_ns</code>'] },
  { id: 't-pid', cells: ['PID', '行程號碼', '自己的：<code>task_active_pid_ns()</code>；子行程的：<code>nsproxy-&gt;pid_ns_for_children</code>'], cls: 'hot' },
  { id: 't-user', cells: ['user', 'uid、gid、capability', '<code>cred-&gt;user_ns</code>'], cls: 'hot' } ] })
.aside('<p>讀 <code>nsproxy</code> 的鎖規則寫在同一個 header 的註解裡。讀<b>自己的</b>直接解參考。讀<b>別人的</b>要先 <code>task_lock()</code>，而且要檢查 <code>nsproxy</code> 是不是 NULL（那個 task 正在結束）。只有 task 自己可以改自己的 <code>nsproxy</code> 指標。寫新程式時，不要拿 <code>current-&gt;nsproxy</code> 當成「這個物件所屬的 namespace」：例如封包或 socket 的 net namespace 要從 <code>sock_net()</code>、<code>dev_net()</code> 拿，因為軟中斷裡的 <code>current</code> 是無關的 task。</p>', { kind: 'note' })
.conclude('<b>手法：把「一組很少變的全域指標」放進一個有引用計數的小物件</b>，大多數 fork 只加一次計數。', { proof: '<code>apps/ch23-lab</code> 的 <code>ns</code> 項目：clone 帶四個 <code>CLONE_NEW*</code> 後，父子的 <code>/proc/&lt;pid&gt;/ns/</code> 裡 pid、mnt、uts、net 的號碼不同，ipc、user、cgroup 相同。', cite: [NSH, 'The nsproxy is shared by tasks which share all namespaces.'] })

.section('讓沒要求隔離的 fork 幾乎不花成本', {
  goal: '<code>fork()</code> 一般情況只多一次引用計數，要隔離時才配置東西。',
  problem: '每次 <code>fork()</code>、每個新 thread 都會走到這裡。絕大多數不要新 namespace。要的時候又可能一次要好幾種，任何一種失敗都得把前面的收回來。' })
.p('入口是 <code>copy_process()</code> 呼叫的 <code>copy_namespaces()</code>：')
.code({ file: NSC, fn: 'int copy_namespaces(u64 flags, struct task_struct *tsk)', title: 'copy_namespaces()（前半）', to: 'return -EPERM;', focus: {
  uns: 'struct user_namespace *user_ns = task_cred_xxx(tsk, user_ns);', fast: 'if (likely(!(flags & (CLONE_NS_ALL & ~CLONE_NEWUSER)))) {', share: 'get_nsproxy(old_ns);', perm: '} else if (!ns_capable(user_ns, CAP_SYS_ADMIN))' } })
.p('快路徑：除了 <code>CLONE_NEWUSER</code> 以外的 <code>CLONE_NEW*</code> 都沒給，就 <code>get_nsproxy()</code> 回傳。（另一個條件是 time namespace 沒有待生效的變更，或這次是共用記憶體的 thread。）')
.p('要建新的 namespace 需要 <code>CAP_SYS_ADMIN</code>。注意檢查的對象是<b>子行程</b> cred 的 user namespace。<code>copy_process()</code> 先做 <code>copy_creds()</code>，帶 <code>CLONE_NEWUSER</code> 時子行程已經在新的 user namespace 裡。所以一般使用者可以用一次 <code>clone(CLONE_NEWUSER | CLONE_NEWNET | …)</code> 通過這個檢查。')
.p('需要配置時，<code>create_new_namespaces()</code> 對每一種呼叫自己的 <code>copy_*()</code>：')
.code({ file: NSC, fn: 'static struct nsproxy *create_new_namespaces(u64 flags,', title: 'create_new_namespaces()（節錄）', from: 'new_nsp->mnt_ns = copy_mnt_ns(flags, tsk->nsproxy->mnt_ns,', to: 'goto out_pid;', focus: {
  mnt: 'new_nsp->mnt_ns = copy_mnt_ns(flags, tsk->nsproxy->mnt_ns,', uts: 'new_nsp->uts_ns = copy_utsname(flags, user_ns, tsk->nsproxy->uts_ns);', pid: 'copy_pid_ns(flags, user_ns, tsk->nsproxy->pid_ns_for_children);' } })
.p('每個 <code>copy_*()</code> 的約定相同：沒有對應的 flag，就把舊的引用計數加一回傳；有 flag，就建一個新的。失敗時跳到一串倒序的 label，只放掉已經拿到的部分。')
.fig({ type: 'flow', id: 'u', title: '失敗時倒著退', nodes: [
  { id: 'a', label: 'copy_mnt_ns', kind: 'code', col: 1, row: 1 }, { id: 'b', label: 'copy_utsname', kind: 'code', col: 2, row: 1 },
  { id: 'c', label: 'copy_ipcs', kind: 'code', col: 3, row: 1 }, { id: 'd', label: 'copy_pid_ns', kind: 'code', col: 4, row: 1 },
  { id: 'x', label: 'put_mnt_ns', kind: 'bad', col: 1, row: 2 }, { id: 'y', label: 'put_uts_ns', kind: 'bad', col: 2, row: 2 }, { id: 'z', label: 'put_ipc_ns', kind: 'bad', col: 3, row: 2 } ],
  edges: [ { from: 'a', to: 'b', kind: 'call' }, { from: 'b', to: 'c', kind: 'call' }, { from: 'c', to: 'd', kind: 'call' },
    { from: 'd', to: 'z', kind: 'drop', label: '失敗', route: 'vh' }, { from: 'z', to: 'y', kind: 'back' }, { from: 'y', to: 'x', kind: 'back' } ],
  caption: '後面還有 cgroup、net、time，規則一樣。' })
.conclude('<b>手法：建構多個子物件時，每個都提供「共用舊的或建新的」同一種介面</b>，錯誤路徑就是倒序的 <code>put</code>。', { proof: '<code>verify/ch23-ns-b3</code>：flags=<code>0x64020000</code> 時 <code>mnt_ns</code>、<code>uts_ns</code>、<code>pid_ns_for_children</code>、<code>net_ns</code> 是新指標，<code>ipc_ns</code>、<code>cgroup_ns</code> 和父行程相同。' })

.section('讓同一個行程在每一層都有號碼', {
  goal: '新 PID namespace 裡的第一個行程看到自己是 1，外層仍能用另一個號碼管它。',
  problem: '其他 namespace 是「換一份」就好。PID 不行：主機必須看得到容器裡的行程，才能送訊號、看 <code>/proc</code>。一個行程要同時有好幾個號碼。' })
.p('PID namespace 是一棵樹，子層的行程在每個祖先層都有號碼。<code>struct pid</code> 尾端是一個變長陣列，一層一格：')
.code({ file: PIDH, fn: 'struct upid {', focus: { nr: 'int nr;', ns: 'struct pid_namespace *ns;' } })
.code({ file: PIDH, fn: 'struct pid {', focus: { lv: 'unsigned int level;', tasks: 'struct hlist_head tasks[PIDTYPE_MAX];', nums: { has: 'struct upid numbers[];', refs: ['n0', 'n1'] } } })
.p('<code>alloc_pid()</code> 從最深的那一層往上走，每一層用那一層自己的 IDR（Ch2 的整數到指標的對照表）配一個號碼：')
.code({ file: PID, fn: 'struct pid *alloc_pid(struct pid_namespace *ns, pid_t *arg_set_tid,', title: 'alloc_pid()（節錄：配號迴圈）', from: 'for (tmp = ns, i = ns->level; i >= 0;) {', to: 'tmp = tmp->parent;', toNear: 307,
  skip: [['if (tid) {', 'nr = -EEXIST;'], ['if (unlikely(nr < 0)) {', 'goto out_free;']], focus: {
  loop: 'for (tmp = ns, i = ns->level; i >= 0;) {', alloc: 'nr = idr_alloc_cyclic(&tmp->idr, NULL, pid_min,', set: { has: 'pid->numbers[i].nr = nr;', refs: ['n1'] }, one: 'if (!READ_ONCE(tmp->child_reaper) && nr != 1) {' } })
.fig({ type: 'memory', id: 'pid', title: '新 namespace 第一個行程的 struct pid', regions: [
  { id: 'hd', label: 'level=1 等欄位', w: 5, cls: 'info' }, { id: 'n0', label: 'numbers[0]', sub: 'nr=主機的號碼', w: 3, cls: 'meta' }, { id: 'n1', label: 'numbers[1]', sub: 'nr=1, ns=新的', w: 3, cls: 'hot' } ],
  ptrs: [ { id: 'p', label: 'numbers[]', at: 'n0' } ], caption: '陣列長度是 level+1。每一層有自己的 slab cache，大小剛好。' })
.p('<code>child_reaper</code> 還沒設定的 namespace 只接受號碼 1：第一個進去的行程一定是它的 init。查號碼時走反方向，<code>pid_nr_ns(pid, ns)</code> 拿 <code>numbers[ns-&gt;level]</code>，而且要 <code>upid-&gt;ns == ns</code> 才算數，否則回 0（你看不到它）。')
.p('所以一個行程「在」哪個 PID namespace，是由它的 <code>struct pid</code> 最深那一層決定：')
.code({ file: PID, fn: 'struct pid_namespace *task_active_pid_ns(struct task_struct *tsk)', focus: { a: 'return ns_of_pid(task_pid(tsk));' } })
.p('PID 在建立時就定了，之後改不了。因此 <code>unshare(CLONE_NEWPID)</code> 只改 <code>pid_ns_for_children</code>：呼叫者的號碼不變，<b>下一個 fork 出來的子行程</b>才是新 namespace 的 1 號。')
.conclude('<b>手法：一個物件要在多個層級有不同名字時，把各層名字放在物件尾端的陣列</b>，用層級當索引，查詢是 O(1)。', { proof: '<code>verify/ch23-ns-b3</code>：<code>level=1</code>、<code>numbers[1].nr=1</code>、<code>numbers[0].nr</code> 大於 1。<code>pidns</code> 項目：<code>unshare(NEWPID)</code> 前後 <code>getpid</code> 都是同一個值，<code>ns/pid</code> 不變、<code>ns/pid_for_children</code> 換新，下一個子行程 <code>getpid=1</code>。' })

.section('讓容器的 init 一死，裡面全部跟著消失', {
  goal: '不留下沒人收屍、也沒人管得到的行程。',
  problem: 'init 負責收養孤兒。一個 PID namespace 的 init 死了，裡面的行程沒有地方可以掛。另一方面，容器裡的程式不能隨手把自己的 init 殺掉。' })
.p('第二件事靠 <code>SIGNAL_UNKILLABLE</code>。<code>copy_process()</code> 發現新行程是某個 namespace 的第一號時，記下 <code>child_reaper</code> 並設這個旗標：')
.code({ title: 'copy_process()（節錄）', file: FORK, fn: '__latent_entropy struct task_struct *copy_process(', from: 'if (is_child_reaper(pid)) {', fromNear: 2538, to: 'p->signal->flags |= SIGNAL_UNKILLABLE;', focus: { w: 'WRITE_ONCE(ns->child_reaper, p);', f: 'p->signal->flags |= SIGNAL_UNKILLABLE;' } })
.p('訊號層看到這個旗標，就丟掉「還是預設處理方式」的訊號。例外是從祖先 namespace 來的 <code>SIGKILL</code> 和 <code>SIGSTOP</code>（程式裡的 <code>force</code>）：')
.code({ file: 'kernel/signal.c', fn: 'static bool sig_task_ignored(struct task_struct *t, int sig, bool force)', focus: { g: 'if (unlikely(is_global_init(t) && sig_kernel_only(sig)))', u: 'if (unlikely(t->signal->flags & SIGNAL_UNKILLABLE) &&', h: 'handler == SIG_DFL && !(force && sig_kernel_only(sig)))' } })
.p('所以容器裡 <code>kill(1, SIGKILL)</code> 回傳成功，但什麼事都不發生。主機對同一個行程 <code>kill -9</code> 則有效。')
.p('init 真的結束時，<code>find_child_reaper()</code> 找不到同一個 thread group 裡的接班人，就呼叫 <code>zap_pid_ns_processes()</code>：')
.code({ title: 'zap_pid_ns_processes()（節錄）', file: PNS, fn: 'void zap_pid_ns_processes(struct pid_namespace *pid_ns)', from: 'disable_pid_allocation(pid_ns);', to: '} while (rc != -ECHILD);',
  skip: [['* Ignore SIGCHLD causing', 'spin_unlock_irq(&me->sighand->siglock);']], focus: { d: 'disable_pid_allocation(pid_ns);', k: 'group_send_sig_info(SIGKILL, SEND_SIG_PRIV, task, PIDTYPE_MAX);', w: 'rc = kernel_wait4(-1, NULL, __WALL, NULL);' } })
.p('順序很重要：<b>先禁止再配 PID</b>，再掃一遍送 <code>SIGKILL</code>，最後收屍並等計數歸零。先掃後禁的話，掃描期間 fork 出來的行程會漏掉。<code>copy_process()</code> 那一端也有對應檢查：拿到 <code>tasklist_lock</code> 後發現 <code>PIDNS_ADDING</code> 已經清掉，就讓 fork 失敗。')
.aside('<p>fork 失敗回的是 <code>ENOMEM</code>，不是比較貼切的錯誤碼。原始碼註解說這是長年的行為，也寫在文件裡，改不了。這是「使用者看得到的錯誤碼屬於 ABI」的例子。</p>', { kind: 'deep' })
.conclude('<b>手法：拆除一群物件時，先關入口，再清現有成員，最後等計數歸零</b>。', { proof: '<code>verify/ch23-pidns-b3</code>：進 <code>zap_pid_ns_processes</code> 時 <code>level=1 pids=3</code>。<code>pidns</code> 項目：忽略 SIGTERM、睡 100 秒的孫行程在 init 結束後立刻消失，之後的 fork 回 <code>ENOMEM</code>。', cite: [PNS, 'disable_pid_allocation(pid_ns);'] })

.section('讓執行中的行程也能換世界', {
  goal: '不必 fork 就能脫離或加入 namespace，失敗時完全不留痕跡。',
  problem: '<code>clone()</code> 改的是還沒跑的新 task，出錯就整個丟掉。<code>unshare()</code> 和 <code>setns()</code> 改的是正在跑的自己。改到一半失敗，行程就卡在新舊混合的狀態。' })
.p('兩者都分兩段。第一段把所有要換的東西準備在旁邊，這段可以失敗。第二段只換指標，不會失敗。<code>setns()</code> 的主幹：')
.code({ file: NSC, fn: 'SYSCALL_DEFINE2(setns, int, fd, int, flags)', from: 'err = prepare_nsset(flags, &nsset);', to: 'put_nsset(&nsset);', focus: {
  p: 'err = prepare_nsset(flags, &nsset);', v1: 'err = validate_ns(&nsset, ns);', v2: 'err = validate_nsset(&nsset, pidfd_pid(fd_file(f)));', c: 'commit_nsset(&nsset);' } })
.p('<code>fd</code> 有兩種。<code>/proc/&lt;pid&gt;/ns/uts</code> 這種檔案代表一個 namespace；pidfd 代表一個行程，<code>flags</code> 指定要跟它共用哪幾種，一次全換。<code>validate_ns()</code> 對每一種呼叫該類的 <code>install</code>，在那裡做權限檢查，裝進暫時的 <code>nsset</code>。')
.p('最後換指標：')
.code({ file: NSC, fn: 'void switch_task_namespaces(struct task_struct *p, struct nsproxy *new)', focus: { l: 'task_lock(p);', s: 'p->nsproxy = new;', put: 'put_nsproxy(ns);' } })
.p('鎖只包住指標交換。舊的 <code>nsproxy</code> 在鎖外放掉，因為放掉最後一個引用可能牽動卸載整棵掛載樹，會睡眠。')
.fig({ type: 'flow', id: 'two', title: '先準備，全部成功才提交', nodes: [
  { id: 'pr', label: 'prepare_nsset', sub: '複製一份 nsproxy', kind: 'code', col: 1, row: 1 }, { id: 'va', label: 'validate', sub: '逐類 install', kind: 'code', col: 2, row: 1 },
  { id: 'co', label: 'commit_nsset', sub: '換指標', kind: 'ok', col: 3, row: 1 }, { id: 'no', label: 'put_nsset', sub: '丟掉暫時物件', kind: 'bad', col: 2, row: 2 } ],
  edges: [ { from: 'pr', to: 'va', kind: 'call' }, { from: 'va', to: 'co', kind: 'pass' }, { from: 'va', to: 'no', kind: 'drop', label: '任一失敗' } ] })
.conclude('<b>手法：改自己的狀態時分成「可能失敗的準備」和「不會失敗的提交」</b>。', { proof: '<code>verify/ch23-ns-b3</code>：<code>switch_task_namespaces ← commit_nsset ← __do_sys_setns</code>，只有 <code>uts_ns</code> 換了，<code>net_ns</code>、<code>mnt_ns</code> 不變，主機名稱從 <code>(none)</code> 變成 <code>box</code>。' })

.verify('<p>跑 <code>apps/ch23-lab/run.sh ns pidns</code>。重點輸出：</p><pre>child : getpid=1 getppid=0 hostname=box\nchild : interfaces in /proc/net/dev=1\nparent: hostname=(none) /tmp/only-in-child: ENOENT\nparent: setns(uts)=ok hostname=box\nfirst child: kill(1, SIGKILL) from inside=ok\nfirst child: still alive, now exits\nparent: fork after init died=ENOMEM</pre><p>子行程有自己的主機名稱和 PID 1，父行程的主機名稱沒變。<code>getppid=0</code> 是因為父行程在新 PID namespace 裡沒有號碼。</p>')
.next('子行程的 <code>/proc/net/dev</code> 只剩一個介面，它掛的 tmpfs 父行程看不到。下回看掛載表和網路 stack 是怎麼複製一份的，以及什麼時候隔離沒有你想的那麼乾淨。')
.emit();
