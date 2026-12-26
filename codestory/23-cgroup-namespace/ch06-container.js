'use strict';
const { r, chapter } = require('./_common');
const NS = 'fs/namespace.c', OVN = 'fs/overlayfs/namei.c', OVF = 'fs/overlayfs/file.c', OVC = 'fs/overlayfs/copy_up.c', OVD = 'fs/overlayfs/dir.c', SC = 'kernel/seccomp.c', EC = 'include/linux/entry-common.h', OVDOC = 'Documentation/filesystems/overlayfs.rst', SCDOC = 'Documentation/userspace-api/seccomp_filter.rst';

chapter(6)
.recall('<p>namespace 決定看得到什麼，cgroup 決定能用多少。但行程的根目錄還是主機的，而且每個系統呼叫都能呼叫。這回補上這兩塊，然後把全部組起來。</p>')

.section('讓很多容器共用一份映像又能各自修改', {
  goal: '每個容器看到一個完整、可寫的目錄樹，底下的映像只有一份而且不被改到。',
  problem: '替每個容器複製一份映像太慢太佔空間。共用一份又不能讓 A 的修改被 B 看到。需要一個把「唯讀的底」和「自己的改動」疊起來的檔案系統。' })
.p('<b>overlayfs</b> 掛載時給 <code>lowerdir</code>（唯讀，可多層）、<code>upperdir</code>（可寫）、<code>workdir</code>（原子操作用的暫存區）。查一個名字時先查 upper，再由上往下查 lower：')
.code({ title: 'ovl_lookup_layers()（節錄）', file: OVN, fn: 'static int ovl_lookup_layers(struct ovl_lookup_ctx *ctx, struct ovl_lookup_data *d)', from: 'upperdir = ovl_dentry_upper(dentry->d_parent);', to: 'err = ovl_lookup_layer(upperdir, d, &ctx->upperdentry, true);',
  focus: { up: 'err = ovl_lookup_layer(upperdir, d, &ctx->upperdentry, true);' } })
.code({ title: 'ovl_lookup_layers()（節錄：往下查）', file: OVN, fn: 'static int ovl_lookup_layers(struct ovl_lookup_ctx *ctx, struct ovl_lookup_data *d)', from: 'for (i = 0; !d->stop && i < ovl_numlower(poe); i++) {', to: 'err = ovl_lookup_layer(lower.dentry, d, &this, false);',
  focus: { loop: 'for (i = 0; !d->stop && i < ovl_numlower(poe); i++) {' } })
.p('迴圈條件的 <code>!d-&gt;stop</code> 是關鍵。遇到某一層說「到此為止」（刪除記號、不透明目錄、或已經找到一個非目錄），下面的層就不看了。同名的<b>目錄</b>則會合併。')
.p('下圖有三個檔案：<code>a</code> 改過、<code>b</code> 刪掉、<code>c</code> 沒動過。每一欄從 upper 往下看，先遇到的算數：')
.fig({ type: 'tree', id: 'ov', title: '從上往下找，先遇到的算數',
  alt: '檔案 a 在 upper 有新版，容器看到新版。檔案 b 在 upper 有刪除記號，容器看不到它。檔案 c 只在 lower，容器看到 lower 那份',
  width: 390, height: 300, legend: '箭頭從先遇到的那一份，指到容器看到的結果。只畫一層 lower。同名目錄會合併，圖中沒有畫。',
  items: {
    l1: { shape: 'text', x: 8, y: 60, label: '容器看到', size: 14, anchor: 'start' },
    l2: { shape: 'text', x: 8, y: 148, label: 'upper', size: 14, anchor: 'start' }, l2b: { shape: 'text', x: 8, y: 168, label: '自己的', size: 13, anchor: 'start' },
    l3: { shape: 'text', x: 8, y: 238, label: 'lower', size: 14, anchor: 'start' }, l3b: { shape: 'text', x: 8, y: 258, label: '共用映像', size: 13, anchor: 'start' },
    h1: { shape: 'text', x: 136, y: 18, label: 'a', size: 14 }, h2: { shape: 'text', x: 234, y: 18, label: 'b', size: 14 }, h3: { shape: 'text', x: 332, y: 18, label: 'c', size: 14 },
    m1: { shape: 'box', x: 136, y: 60, w: 84, h: 44, label: '新版', tone: 'accent' }, m2: { shape: 'text', x: 234, y: 60, label: '查不到', size: 14 }, m3: { shape: 'box', x: 332, y: 60, w: 84, h: 44, label: '原版' },
    u1: { shape: 'box', x: 136, y: 156, w: 84, h: 44, label: '新版', tone: 'accent' }, u2: { shape: 'box', x: 234, y: 156, w: 84, h: 44, label: '刪除記號', tone: 'accent' },
    w1: { shape: 'box', x: 136, y: 246, w: 84, h: 44, label: '原版', tone: 'mute' }, w2: { shape: 'box', x: 234, y: 246, w: 84, h: 44, label: '原版', tone: 'mute' }, w3: { shape: 'box', x: 332, y: 246, w: 84, h: 44, label: '原版' },
    n: { shape: 'text', x: 8, y: 288, label: '灰色：檔案還在 lower，只是被 upper 擋住', size: 14, anchor: 'start' } },
  edges: { a: { from: 'u1', to: 'm1' }, b: { from: 'u2', to: 'm2' }, c: { from: 'w3', to: 'm3' } } })
.p('三種情形都沒有動到 lower，所以別的容器看到的仍是原版。')
.conclude('<b>手法：讀走「由上往下第一個」，寫只落在最上層。</b>', { proof: '<code>rootfs</code> 項目：<code>mount overlay=ok</code>，<code>merged/a</code> 讀得到 <code>lower/a</code> 的內容。', cite: [OVDOC, 'upperdir=/upper', 123] })

.section('讓第一次寫入時才複製', {
  goal: '只讀的檔案不佔上層空間；要寫時呼叫者不必知道發生了複製。',
  problem: 'lower 是唯讀的。應用程式直接 <code>open(O_WRONLY)</code> 一個只在 lower 的檔案。什麼時候複製？' })
.p('在 <code>open</code>。<code>ovl_open()</code> 先呼叫 <code>ovl_maybe_copy_up()</code>，之後才打開底層檔案：')
.code({ title: 'ovl_open()（節錄）', file: OVF, fn: 'static int ovl_open(struct inode *inode, struct file *file)', from: 'err = ovl_maybe_copy_up(dentry, file->f_flags);', to: 'realfile = ovl_open_realfile(file, &realpath);',
  focus: { c: { has: 'err = ovl_maybe_copy_up(dentry, file->f_flags);', refs: ['cu-tmp'] }, o: { has: 'realfile = ovl_open_realfile(file, &realpath);', refs: ['cu-ua'] } } })
.p('要複製的條件：上層還沒有、不是裝置等特殊檔、而且開檔旗標會寫。若父目錄也只在 lower，<code>ovl_copy_up_flags()</code> 先從最上面那一層缺的目錄開始建，一層一層往下。')
.p('下圖看一個 11 bytes 的檔案怎麼從 lower 到 upper。注意應用程式什麼時候才拿到 fd：')
.fig({ type: 'anim', id: 'cu', title: '為了寫而開檔，整個檔案就先複製好',
  alt: '應用程式以寫入方式開啟只在 lower 的檔案。kernel 在 workdir 建沒有名字的暫存檔，複製內容和屬性，再一次接到 upper，最後才讓 open 成功',
  width: 390, height: 262, legend: '畫一般檔、upper 支援 O_TMPFILE 的情形。程式碼節錄自 ovl_copy_up_tmpfile()，沒開 metacopy。開檔帶 O_TRUNC 時（例如 echo x > a），大小先當成 0，不複製舊內容。程式裡的 temp 是那個暫存檔，upper 是上層的「a」這個名字。第一步是起點，最後一步在 ovl_open()，所以都沒有亮行。',
  code: { cite: OVC, lines: [
    'tmpfile = ovl_do_tmpfile(ofs, …);', 'if (!c->metacopy && c->stat.size) {', '    err = ovl_copy_up_file(ofs, …);', '    if (err)', '        goto out_fput;', '}',
    'err = ovl_copy_up_metadata(c, temp);', 'if (err)', '    goto out;', 'if (!IS_ERR(upper)) {', '    err = ovl_do_link(ofs, temp, …);', '}'],
    src: ['tmpfile = ovl_do_tmpfile(ofs, c->workdir, c->stat.mode);', null, 'err = ovl_copy_up_file(ofs, c->dentry, tmpfile, c->stat.size,', null, null, null, null, null, null, null, 'err = ovl_do_link(ofs, temp, udir, upper);', null] },
  items: {
    app: { shape: 'box', x: 74, y: 48, w: 124, h: 48, label: '應用程式', sub: 'open 要寫' },
    up: { shape: 'box', x: 292, y: 48, w: 176, h: 64 }, ut: { shape: 'text', x: 292, y: 94, label: 'upper（自己的）', size: 13 }, ua: { shape: 'box', x: 292, y: 48, w: 150, h: 44, label: 'a', sub: '11 bytes' },
    wk: { shape: 'box', x: 74, y: 180, w: 124, h: 64 }, wt: { shape: 'text', x: 74, y: 226, label: 'workdir', size: 13 }, tmp: { shape: 'box', x: 74, y: 180, w: 108, h: 44, label: '沒有名字', sub: '0 bytes' },
    lo: { shape: 'box', x: 292, y: 180, w: 176, h: 64 }, lt: { shape: 'text', x: 292, y: 226, label: 'lower（共用映像）', size: 13 }, la: { shape: 'box', x: 292, y: 180, w: 150, h: 44, label: 'a', sub: '11 bytes' } },
  edges: { cp: { from: 'la', to: 'tmp', label: '複製' }, ln: { from: 'tmp', to: 'ua', label: '接上' }, op: { from: 'app', to: 'ua' } }, hidden: ['ua', 'tmp', 'cp', 'ln', 'op'],
  steps: [
    { say: '檔案 a 只在 lower，upper 是空的。應用程式要用寫入方式開它。', hot: ['app', 'la'] },
    { say: 'open 還沒回傳。kernel 先在 workdir 建一個暫存檔。它沒有名字，別人查不到。', line: 0, show: ['tmp'], hot: ['tmp'] },
    { say: '把整個檔案的內容複製過去。應用程式一個 byte 都還沒寫。', line: 2, show: ['cp'], set: { tmp: { sub: '11 bytes' } }, hot: ['cp', 'tmp'] },
    { say: '再抄擁有者、權限和延伸屬性。這時別人查 a，看到的仍是 lower 那份。', line: 6, hide: ['cp'], set: { tmp: { sub: '加上屬性' } }, hot: ['tmp'] },
    { say: '在 upper 替它接上名字 a。這一步是一次完成的，別人不會看到半成品。', line: 10, show: ['ua', 'ln'], hot: ['ua', 'ln'] },
    { say: '接好後，open 才打開 upper 的 a，應用程式拿到 fd。lower 的 a 沒有變。', hide: ['tmp', 'ln'], show: ['op'], set: { app: { sub: '拿到 fd' } }, hot: ['op', 'ua'] } ] })
.p('先在別處做好，再一次接到定位，別的行程不會看到寫一半的檔案。一般檔在 upper 支援 <code>O_TMPFILE</code> 時（例如 ext4、xfs、tmpfs）用硬連結接上，其他情形用 rename。代價是<b>改 1 byte 也可能複製整個大檔</b>。開檔帶 <code>O_TRUNC</code> 時不複製舊內容，反正要丟掉。有 <code>metacopy</code> 選項時，只改屬性也不複製資料。底層操作用<b>掛載者</b>的 cred（<code>with_ovl_creds</code>），不是呼叫者的。',
  { cite: [OVC, '/* maybe truncate regular file. this has no effect on dirs */'] })
.aside('<p>複製之前就開好的唯讀 fd，之後 <code>read()</code> 會改讀 upper，看得到新內容。但用這個 fd 做的 <code>mmap</code> 仍對應 lower 的舊檔，看不到之後的修改。文件的「Non-standard behavior」一節列出跟 POSIX 不同的地方。資料庫這類頻繁寫大檔的東西應該放在 volume，不放在 overlay 上層。</p>', { kind: 'note' })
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
.p('下圖從左到右看主機的根掛在哪裡：')
.fig({ type: 'tree', id: 'pr', title: '新舊根對調，再把舊根卸掉',
  alt: '原本主機的根在最上面，overlay 掛在它底下。pivot_root 後 overlay 變成根，主機的根掛在 /oldroot。卸掉 /oldroot 後，從 overlay 走不到主機的根',
  width: 390, height: 290, legend: '路徑取自本節實驗，每一格是一個掛載點。箭頭指向掛在它底下的掛載點。省略 /ovl 的 tmpfs、/proc 和最底層的 nullfs。',
  items: {
    t1: { shape: 'text', x: 68, y: 18, label: '1 原本', size: 14 }, a: { shape: 'box', x: 68, y: 66, w: 112, h: 48, label: '主機的根', sub: '/' }, b: { shape: 'box', x: 68, y: 158, w: 112, h: 48, label: 'overlay', sub: '/ovl/merged', tone: 'accent' },
    t2: { shape: 'text', x: 195, y: 18, label: '2 pivot_root 後', size: 14 }, c: { shape: 'box', x: 195, y: 66, w: 112, h: 48, label: 'overlay', sub: '/', tone: 'accent' }, d: { shape: 'box', x: 195, y: 158, w: 112, h: 48, label: '主機的根', sub: '/oldroot' },
    t3: { shape: 'text', x: 322, y: 18, label: '3 卸掉舊根', size: 14 }, e: { shape: 'box', x: 322, y: 66, w: 112, h: 48, label: 'overlay', sub: '/', tone: 'accent' }, f: { shape: 'box', x: 322, y: 158, w: 112, h: 48, label: '主機的根', sub: '沒有路徑可到', tone: 'mute' },
    n1: { shape: 'text', x: 8, y: 216, label: 'chroot 不動掛載：一直停在第 1 欄，', size: 14, anchor: 'start' }, n2: { shape: 'text', x: 8, y: 238, label: '只是查路徑改從 overlay 開始。', size: 14, anchor: 'start' },
    n3: { shape: 'text', x: 8, y: 268, label: '主機自己的掛載表是另一份，不受影響。', size: 14, anchor: 'start' } },
  edges: { x: { from: 'a', to: 'b' }, y: { from: 'c', to: 'd' } } })
.p('到了第 3 欄，這個 mount namespace 裡已經沒有主機的根，行程想走出去也沒有路徑。前提是沒有留著換根前開的目錄 fd，所以 <code>execve</code> 前要關掉。')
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
.p('中斷裡沒有「目前的行程」可言，所以只認顯式設定的 <code>int_active_memcg</code>，否則記給 root。對象是 root 時，kernel 直接跳過 charge，所以不算在任何容器的帳上。', { cite: ['mm/memcontrol.c', 'if (!objcg || obj_cgroup_is_root(objcg))'] })
.fig({ type: 'table', id: 'who', title: '誰在配置、預設記給誰', cols: ['情境', '預設', '要做什麼'], rows: [
  { cells: ['系統呼叫裡配置 kernel 物件', '不記帳', '帶 <code>__GFP_ACCOUNT</code>，或用 <code>SLAB_ACCOUNT</code> 的 cache，就記給呼叫者的 memcg'] },
  { cells: ['使用者缺頁拿到的頁', '這個 <code>mm</code> 所屬的 memcg', '不看 <code>__GFP_ACCOUNT</code>；缺頁路徑自己呼叫 <code>mem_cgroup_charge()</code>'] },
  { cells: ['workqueue、kthread 替人配置', '帶了旗標也記給 root', '存下發起者的 memcg 引用，用 <code>set_active_memcg()</code> 包住'], cls: 'hot' },
  { cells: ['中斷、softirq', '帶了旗標也記給 root', '同上'] } ] })
.p('用法固定：先拿引用，<code>old = set_active_memcg(m)</code>，配置，<code>set_active_memcg(old)</code>。它可以巢狀，所以一定要還原舊值。')
.conclude('<b>手法：用範圍（scope）暫時指定「代表誰」</b>，不用在每個配置函式加參數。', { proof: '未確認：寫一個 module 在 workqueue 裡配 8 MiB <code>GFP_KERNEL_ACCOUNT</code>，比較有無 <code>set_active_memcg()</code> 時發起者 cgroup 的 <code>memory.stat</code>。', cite: ['include/linux/sched/mm.h', '__GFP_ACCOUNT allocations till the end of the scope will be charged to the'] })

.section('按正確順序組起來', {
  goal: '能自己寫出一個最小的容器啟動流程，並知道它沒隔離什麼。',
  problem: '零件之間有順序依賴。cgroup 要在配記憶體之前加入；mount 要在切傳播之後；seccomp 裝上後可能擋掉組裝本身需要的系統呼叫。' })
.fig({ type: 'table', id: 'ord', title: '一種可行的順序', cols: ['步驟', '做什麼', '為什麼在這個位置'], rows: [
  { cells: ['1', '建 cgroup、寫上限，行程以 <code>CLONE_INTO_CGROUP</code> 出生', '記帳不會漏掉前面配的頁'] },
  { cells: ['2', '帶 <code>CLONE_NEWUSER|NEWNS|NEWPID|NEWNET|NEWUTS|NEWIPC</code>', 'user namespace 先建，其他歸它'] },
  { cells: ['3', '父行程寫 <code>uid_map</code>、<code>gid_map</code>；接 veth', '子行程自己只能寫一行、長度 1 的對應'] },
  { cells: ['4', '<code>unshare(CLONE_NEWCGROUP)</code>；<code>/</code> 改 private，掛 overlay，掛 <code>/proc</code>', '<code>/proc</code> 要由新 PID namespace 裡的行程掛；<code>unshare</code> 也可併進第 2 步'] },
  { cells: ['5', '<code>pivot_root</code>，卸掉舊根', '之後看不到主機的路徑'] },
  { cells: ['6', '丟掉不需要的 capability，設 <code>no_new_privs</code>，裝 seccomp，<code>execve</code>', '放最後，前面的步驟需要那些權限'] } ] })
.p('<code>CLONE_NEWCGROUP</code> 放第 2 步或第 4 步都可以。<code>clone3()</code> 同時帶 <code>CLONE_INTO_CGROUP</code> 和 <code>CLONE_NEWCGROUP</code> 時，根就是目標 cgroup：下面的 <code>copy_cgroup_ns()</code> 先記下 <code>current</code>（父行程）的 cgroup，之後 <code>cgroup_post_fork()</code> 再換成子行程的（依據是原始碼，沒有實測）。如果是先 <code>clone</code>、之後才搬 cgroup，就要等搬完再 <code>unshare</code>，否則根會停在搬之前的 cgroup。本章的 <code>cg</code> 項目就是先搬再 <code>unshare</code>。')
.code({ title: 'copy_cgroup_ns()（節錄）', file: 'kernel/cgroup/namespace.c', fn: 'struct cgroup_namespace *copy_cgroup_ns(u64 flags,', from: 'spin_lock_irq(&css_set_lock);', to: 'spin_unlock_irq(&css_set_lock);', focus: { c: 'cset = task_css_set(current);' } })
.p('注意沒有任何一步建立「容器物件」。每一步單獨可用，例如 systemd 只用 cgroup，沙盒只用 namespace 和 seccomp。')
.p('<b>仍然共用的東西</b>決定了隔離的上限：同一個 kernel（任何 kernel 漏洞都通用）、page cache 和排程器、沒有 namespace 版本的資源（時鐘的牆上時間、多數 <code>/sys</code> 和硬體、kernel log、kernel module）。需要更強的邊界時，用 VM（Ch24）。')
.conclude('<b>容器是使用者空間組出來的概念</b>。寫 kernel 功能時要問的是「這個狀態該跟哪一個 namespace 或 cgroup 走」。', { proof: '<code>rootfs</code> 項目在一個行程裡用了 mount、PID namespace、overlayfs、<code>pivot_root</code>：<code>getpid=1</code>，只看得到自己的根。' })

.verify('<p><code>apps/ch23-lab/run.sh rootfs seccomp</code>：</p><pre>after open(O_RDONLY) of a:\n  upper/a: (none)\nafter open(O_WRONLY) of a, before any write:\n  upper/a: regular file, 11 bytes\nafter unlink b:\n  upper/b: char device 0,0 (whiteout)\n  lower/b still there: ok\npivot_root=ok\nin new root: /ovl exists=ENOENT, /oldroot/bin exists=ENOENT, getpid=1\nmkdir=EPERM\nchild of filtered task: mkdir=EPERM</pre><p>根目錄換掉了、映像沒被改、系統呼叫被擋住。</p>')
.emit();
