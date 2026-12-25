'use strict';
const { r, chapter } = require('./_common');
const NS = 'fs/namespace.c', OVN = 'fs/overlayfs/namei.c', OVF = 'fs/overlayfs/file.c', OVC = 'fs/overlayfs/copy_up.c', OVD = 'fs/overlayfs/dir.c', SC = 'kernel/seccomp.c', EC = 'include/linux/entry-common.h', OVDOC = 'Documentation/filesystems/overlayfs.rst', SCDOC = 'Documentation/userspace-api/seccomp_filter.rst';

chapter(6)
.recall('<p>namespace 決定看得到什麼，cgroup 決定能用多少。但行程的根目錄還是主機的，而且每個系統呼叫都能呼叫。這回補上這兩塊，然後把全部組起來。</p>')

.section('讓很多容器共用一份映像又能各自修改', {
  goal: '每個容器看到一個完整、可寫的目錄樹，底下的映像只有一份而且不被改到。',
  problem: '替每個容器複製一份映像太慢太占空間。共用一份又不能讓 A 的修改被 B 看到。需要一個把「唯讀的底」和「自己的改動」疊起來的檔案系統。' })
.p('<b>overlayfs</b> 掛載時給 <code>lowerdir</code>（唯讀，可多層）、<code>upperdir</code>（可寫）、<code>workdir</code>（原子操作用的暫存區）。查一個名字時先查 upper，再由上往下查 lower：')
.code({ title: 'ovl_lookup_layers()（節錄）', file: OVN, fn: 'static int ovl_lookup_layers(struct ovl_lookup_ctx *ctx, struct ovl_lookup_data *d)', from: 'upperdir = ovl_dentry_upper(dentry->d_parent);', to: 'err = ovl_lookup_layer(upperdir, d, &ctx->upperdentry, true);',
  focus: { up: 'err = ovl_lookup_layer(upperdir, d, &ctx->upperdentry, true);' } })
.code({ title: 'ovl_lookup_layers()（節錄：往下查）', file: OVN, fn: 'static int ovl_lookup_layers(struct ovl_lookup_ctx *ctx, struct ovl_lookup_data *d)', from: 'for (i = 0; !d->stop && i < ovl_numlower(poe); i++) {', to: 'err = ovl_lookup_layer(lower.dentry, d, &this, false);',
  focus: { loop: 'for (i = 0; !d->stop && i < ovl_numlower(poe); i++) {' } })
.p('迴圈條件的 <code>!d-&gt;stop</code> 是關鍵。遇到某一層說「到此為止」（刪除記號、不透明目錄、或已經找到一個非目錄），下面的層就不看了。同名的<b>目錄</b>則會合併。')
.conclude('<b>手法：讀走「由上往下第一個」，寫只落在最上層。</b>', { proof: '<code>rootfs</code> 項目：<code>mount overlay=ok</code>，<code>merged/a</code> 讀得到 <code>lower/a</code> 的內容。', cite: [OVDOC, 'upperdir=/upper', 123] })

.section('讓第一次寫入時才複製', {
  goal: '只讀的檔案不占上層空間；要寫時呼叫者不必知道發生了複製。',
  problem: 'lower 是唯讀的。應用程式直接 <code>open(O_WRONLY)</code> 一個只在 lower 的檔案。什麼時候複製？' })
.p('在 <code>open</code>。<code>ovl_open()</code> 先呼叫 <code>ovl_maybe_copy_up()</code>，之後才打開底層檔案：')
.code({ title: 'ovl_open()（節錄）', file: OVF, fn: 'static int ovl_open(struct inode *inode, struct file *file)', from: 'err = ovl_maybe_copy_up(dentry, file->f_flags);', to: 'realfile = ovl_open_realfile(file, &realpath);',
  focus: { c: { has: 'err = ovl_maybe_copy_up(dentry, file->f_flags);', refs: ['cu-b'] }, o: { has: 'realfile = ovl_open_realfile(file, &realpath);', refs: ['cu-c'] } } })
.p('要複製的條件：上層還沒有、不是裝置等特殊檔、而且開檔旗標會寫。若父目錄也只在 lower，<code>ovl_copy_up_flags()</code> 先從最上面那一層缺的目錄開始建，一層一層往下。')
.fig({ type: 'flow', id: 'cu', title: 'open(O_WRONLY) 一個 lower 檔案', nodes: [
  { id: 'cu-a', label: 'open', kind: 'code', col: 1, row: 1 }, { id: 'cu-b', label: 'copy up', sub: 'workdir 做好再搬', kind: 'hook', col: 2, row: 1 }, { id: 'cu-c', label: '開 upper 的檔案', kind: 'ok', col: 3, row: 1 } ],
  edges: [ { from: 'cu-a', to: 'cu-b', kind: 'call' }, { from: 'cu-b', to: 'cu-c', kind: 'pass' } ] })
.p('先在別處做好，再用一次 rename 放到定位，別的行程不會看到寫一半的檔案。代價是<b>改 1 byte 也可能複製整個大檔</b>（有 <code>metacopy</code> 選項時，只改屬性可以不複製資料）。底層操作用<b>掛載者</b>的 cred（<code>with_ovl_creds</code>），不是呼叫者的。')
.aside('<p>複製後已經開著的唯讀 fd 和新開的 fd 可能指到不同的底層檔案。文件的「Non-standard behavior」一節列出跟 POSIX 不同的地方。資料庫這類頻繁寫大檔的東西應該放在 volume，不放在 overlay 上層。</p>', { kind: 'note' })
.conclude('<b>手法：copy-on-write 的單位和時機是設計選擇</b>：這裡以檔案為單位、在 open 時做。', { proof: '<code>rootfs</code> 項目：<code>O_RDONLY</code> 後 <code>upper/a: (none)</code>；<code>O_WRONLY</code> 後、還沒寫任何 byte，<code>upper/a</code> 已是 11 bytes 的一般檔。<code>verify/ch23-ovl-b3</code>：<code>ovl_copy_up_one ← ovl_copy_up_flags ← ovl_maybe_copy_up ← ovl_open</code>。', cite: [OVC, 'int ovl_maybe_copy_up(struct dentry *dentry, int flags)'] })

.section('讓刪除唯讀層的檔案看起來像真的刪了', {
  goal: '<code>unlink</code> 之後查不到該名字，而 lower 原封不動。',
  problem: 'lower 不能改。但只要它還在，往下查就會找到。刪除必須在 upper 留下「這裡沒有」的證據。' })
.p('這個證據叫 <b>whiteout</b>：裝置號 0/0 的字元裝置。大量刪除時不想每次配一個 inode，所以盡量用硬連結共用同一個：')
.code({ title: 'ovl_whiteout()（節錄）', file: OVD, fn: 'static struct dentry *ovl_whiteout(struct ovl_fs *ofs)', from: 'if (!ofs->whiteout) {', to: 'return link;', focus: { mk: '.mode = S_IFCHR | WHITEOUT_MODE,', ln: 'link = ovl_create_temp(ofs, workdir, &(struct ovl_cattr) {' } })
.p('刪掉一個目錄後又建同名目錄時，新目錄要加 <code>trusted.overlay.opaque="y"</code>，否則舊的 lower 內容會「復活」合併進來。')
.conclude('<b>手法：在不可變的底層上，用一筆「刪除記錄」表達刪除。</b>log-structured 儲存和 LSM-tree 的 tombstone 是同一招。', { proof: '<code>rootfs</code> 項目：<code>upper/b: char device 0,0 (whiteout)</code>、<code>lower/b still there: ok</code>。', cite: [OVDOC, 'A whiteout is created as a character device with 0/0 device number'] })

.section('讓容器碰不到原本的根目錄', {
  goal: '行程的 <code>/</code> 換成 overlay，而且舊的根整個從它的掛載表消失。',
  problem: '<code>chroot</code> 只改路徑解析的起點，舊的根仍掛在那裡。有 <code>CAP_SYS_CHROOT</code> 的行程有辦法走出去。需要的是把根掛載點本身換掉。' })
.p('<code>pivot_root(new_root, put_old)</code> 在目前的 mount namespace 裡做三件事：把新根掛到 <code>/</code>，把舊根掛到 <code>put_old</code>，把原本以舊根為根目錄的行程改過來。')
.code({ title: 'path_pivot_root()（節錄：換位置）', file: NS, fn: 'int path_pivot_root(struct path *new, struct path *old)', from: 'lock_mount_hash();', to: 'chroot_fs_refs(&root, new);',
  skip: [['touch_mnt_namespace', 'mnt_notify_add(new_mnt);']], focus: { a: 'attach_mnt(new_mnt, root_parent, root_mnt->mnt_mp);', b: 'attach_mnt(root_mnt, old_mnt, old_mp.mp);', c: 'chroot_fs_refs(&root, new);' } })
.p('接著 <code>umount2("/put_old", MNT_DETACH)</code> 把舊根摘掉。前面的檢查也值得看：新根要是一個掛載點（常見做法是先 bind mount 到自己）、相關掛載點不能是 shared、不能被鎖。錯誤多半是 <code>EINVAL</code>，查原因要對照這串條件。')
.aside('<p>舊版本不能從 initramfs 做 <code>pivot_root</code>，因為 rootfs 是最底層。7.4 的原始碼註解說：最底下現在是一個不可變的 nullfs，rootfs 疊在上面，所以可以。本章實驗就是在 initramfs 裡做的。</p>', { kind: 'deep' })
.conclude('<b>手法：切換根目錄要換掉掛載點本身，再卸掉舊的</b>，不能只改查找起點。', { proof: '<code>rootfs</code> 項目：<code>pivot_root=ok</code>，卸掉 <code>/oldroot</code> 後 <code>/ovl exists=ENOENT</code>，新根裡只看得到 2 個掛載。', cite: [NS, 'The immutable nullfs filesystem is mounted as the true root of the VFS'] })

.section('縮小行程能呼叫的系統呼叫範圍', {
  goal: '容器裡的程式呼叫不該用的系統呼叫時，在進到實作之前就被擋掉。',
  problem: 'namespace 和 cgroup 都沒有減少 kernel 的攻擊面：容器仍能呼叫全部幾百個系統呼叫，任何一個有漏洞就可能打穿。' })
.p('<b>seccomp</b> 讓行程替自己裝一段 BPF 程式（classic BPF），每次系統呼叫進入時執行。輸入是系統呼叫號碼、架構和參數值。進入路徑上，它排在 ptrace 之後：')
.code({ title: 'syscall_trace_enter()（節錄）', file: EC, fn: 'static __always_inline bool syscall_trace_enter(struct pt_regs *regs, unsigned long work,', from: '/* Do seccomp after ptrace, to catch any tracer changes. */', to: 'return false;', toNear: 99,
  focus: { s: 'if (!__seccomp_permit_syscall())' } })
.p('裝上去之後拿不掉，<code>fork</code> 和 <code>execve</code> 都保留，只能再疊更多。一次系統呼叫會跑鏈上<b>全部</b> filter，取最嚴格的結果：')
.code({ file: SC, fn: 'static u32 seccomp_run_filters(const struct seccomp_data *sd,', from: 'if (seccomp_cache_check_allow(f, sd))', to: 'return ret;', focus: { c: 'if (seccomp_cache_check_allow(f, sd))', all: 'for (; f; f = f->prev) {', min: 'if (ACTION_ONLY(cur_ret) < ACTION_ONLY(ret)) {' } })
.p('第一行是快路徑：裝 filter 時，kernel 模擬執行一次，找出「只看號碼和架構就一定放行」的系統呼叫，記在 bitmap。之後那些號碼不用跑 BPF。')
.p('因為會影響之後 <code>exec</code> 的程式（包括 setuid 程式），沒有 <code>CAP_SYS_ADMIN</code> 的行程要先設 <code>no_new_privs</code>：')
.code({ file: SC, fn: 'static struct seccomp_filter *seccomp_prepare_filter(struct sock_fprog *fprog)', from: 'if (!task_no_new_privs(current) &&', to: 'return ERR_PTR(-EACCES);', focus: { n: 'if (!task_no_new_privs(current) &&' } })
.aside('<p>寫 filter 一定要先檢查 <code>arch</code>。同一個號碼在另一套呼叫慣例裡是別的系統呼叫。seccomp 只能看參數的<b>值</b>，不能解參考指標，所以不能依路徑字串過濾：就算能讀，另一個 thread 也可以在檢查後改掉記憶體。</p>', { kind: 'warn' })
.conclude('<b>手法：過濾器只能加嚴、不能移除</b>，子行程繼承，所以安全性質可以往下保證。', { proof: '<code>seccomp</code> 項目：沒設 <code>no_new_privs</code> 回 <code>EACCES</code>；之後 <code>mkdir=EPERM</code>，fork 出的子行程也是 <code>EPERM</code>。<code>verify/ch23-seccomp-b3</code>：bitmap 裡 <code>getpid</code> 是 1、<code>mkdirat</code> 是 0。', cite: [SCDOC, 'number without checking the architecture value'] })

.section('讓代替別人做的工作記到對的帳上', {
  goal: '寫 kernel 功能時，知道配置的記憶體會記給誰，記錯時怎麼改。',
  problem: '記帳預設看 <code>current</code>。但 kernel 常常替別人做事：中斷裡收封包、kworker 裡做非同步 I/O、kthread 服務某個行程。照預設記，帳會落在無關的行程或 root 上，限制形同虛設。' })
.p('第一件事：kernel 物件<b>預設不記帳</b>。配置時帶 <code>__GFP_ACCOUNT</code>，或 slab cache 建立時帶 <code>SLAB_ACCOUNT</code> 才算。<code>nsproxy</code> 的 cache 就帶了：')
.code({ file: 'kernel/nsproxy.c', fn: 'int __init nsproxy_cache_init(void)', focus: { a: 'nsproxy_cachep = KMEM_CACHE(nsproxy, SLAB_PANIC|SLAB_ACCOUNT);' } })
.p('使用者能讓 kernel 無限制配置的物件都應該記帳，否則 <code>memory.max</code> 擋不住用系統呼叫堆出來的 kernel 記憶體。')
.p('第二件事：代別人做事時，用 <code>set_active_memcg()</code> 劃一段範圍。配置路徑先看它，再看 task 自己的：')
.code({ title: 'current_obj_cgroup()（節錄）', file: 'mm/memcontrol.c', fn: '__always_inline struct obj_cgroup *current_obj_cgroup(void)', from: 'if (in_task()) {', to: 'return rcu_dereference_check(root_mem_cgroup->nodeinfo[nid]->objcg, 1);', toNear: 3148,
  focus: { a: 'memcg = current->active_memcg;', o: 'objcg = READ_ONCE(current->objcg);', irq: 'memcg = this_cpu_read(int_active_memcg);' } })
.p('中斷裡沒有「目前的行程」可言，所以只認顯式設定的 <code>int_active_memcg</code>，否則記給 root。')
.fig({ type: 'table', id: 'who', title: '誰在配置、預設記給誰', cols: ['情境', '預設', '要做什麼'], rows: [
  { cells: ['系統呼叫、缺頁', '呼叫者的 memcg', '帶 <code>__GFP_ACCOUNT</code> 即可'] },
  { cells: ['workqueue、kthread', 'root', '存下發起者的 memcg 引用，用 <code>set_active_memcg()</code> 包住'], cls: 'hot' },
  { cells: ['中斷、softirq', 'root', '同上'] } ] })
.p('用法固定：先拿引用，<code>old = set_active_memcg(m)</code>，配置，<code>set_active_memcg(old)</code>。它可以巢狀，所以一定要還原舊值。')
.conclude('<b>手法：用範圍（scope）暫時指定「代表誰」</b>，不用在每個配置函式加參數。', { proof: '未確認：寫一個 module 在 workqueue 裡配 8 MiB <code>GFP_KERNEL_ACCOUNT</code>，比較有無 <code>set_active_memcg()</code> 時發起者 cgroup 的 <code>memory.stat</code>。', cite: ['include/linux/sched/mm.h', '__GFP_ACCOUNT allocations till the end of the scope will be charged to the'] })

.section('按正確順序組起來', {
  goal: '能自己寫出一個最小的容器啟動流程，並知道它沒隔離什麼。',
  problem: '零件之間有順序依賴。cgroup 要在配記憶體之前加入；mount 要在切傳播之後；seccomp 裝上後可能擋掉組裝本身需要的系統呼叫。' })
.fig({ type: 'table', id: 'ord', title: '一種可行的順序', cols: ['步驟', '做什麼', '為什麼在這個位置'], rows: [
  { cells: ['1', '建 cgroup、寫上限，行程以 <code>CLONE_INTO_CGROUP</code> 出生', '記帳不會漏掉前面配的頁'] },
  { cells: ['2', '帶 <code>CLONE_NEWUSER|NEWNS|NEWPID|NEWNET|NEWUTS|NEWIPC</code>', 'user namespace 先建，其他歸它'] },
  { cells: ['3', '父行程寫 <code>uid_map</code>、<code>gid_map</code>；接 veth', '子行程自己只能寫一行、長度 1 的對應'] },
  { cells: ['4', '<code>unshare(CLONE_NEWCGROUP)</code>；<code>/</code> 改 private，掛 overlay，掛 <code>/proc</code>', '<code>/proc</code> 要由新 PID namespace 裡的行程掛'] },
  { cells: ['5', '<code>pivot_root</code>，卸掉舊根', '之後看不到主機的路徑'] },
  { cells: ['6', '丟掉不需要的 capability，設 <code>no_new_privs</code>，裝 seccomp，<code>execve</code>', '放最後，前面的步驟需要那些權限'] } ] })
.p('<code>CLONE_NEWCGROUP</code> 刻意不放在第 2 步。新 cgroup namespace 的根取自 <code>current</code> 所在的 cgroup。<code>clone</code> 進行中的 <code>current</code> 是父行程，所以根會是父行程的 cgroup。要等子行程已經在目標 cgroup 裡再 <code>unshare</code>。')
.code({ title: 'copy_cgroup_ns()（節錄）', file: 'kernel/cgroup/namespace.c', fn: 'struct cgroup_namespace *copy_cgroup_ns(u64 flags,', from: 'spin_lock_irq(&css_set_lock);', to: 'spin_unlock_irq(&css_set_lock);', focus: { c: 'cset = task_css_set(current);' } })
.p('注意沒有任何一步建立「容器物件」。每一步單獨可用，例如 systemd 只用 cgroup，沙盒只用 namespace 和 seccomp。')
.p('<b>仍然共用的東西</b>決定了隔離的上限：同一個 kernel（任何 kernel 漏洞都通用）、page cache 和排程器、沒有 namespace 版本的資源（時鐘的牆上時間、多數 <code>/sys</code> 和硬體、kernel log、kernel module）。需要更強的邊界時，用 VM（Ch24）。')
.conclude('<b>容器是使用者空間組出來的概念</b>。寫 kernel 功能時要問的是「這個狀態該跟哪一個 namespace 或 cgroup 走」。', { proof: '<code>rootfs</code> 項目在一個行程裡用了 mount、PID namespace、overlayfs、<code>pivot_root</code>：<code>getpid=1</code>，只看得到自己的根。' })

.verify('<p><code>apps/ch23-lab/run.sh rootfs seccomp</code>：</p><pre>after open(O_RDONLY) of a:\n  upper/a: (none)\nafter open(O_WRONLY) of a, before any write:\n  upper/a: regular file, 11 bytes\nafter unlink b:\n  upper/b: char device 0,0 (whiteout)\n  lower/b still there: ok\npivot_root=ok\nin new root: /ovl exists=ENOENT, /oldroot/bin exists=ENOENT, getpid=1\nmkdir=EPERM\nchild of filtered task: mkdir=EPERM</pre><p>根目錄換掉了、映像沒被改、系統呼叫被擋住。</p>')
.emit();
