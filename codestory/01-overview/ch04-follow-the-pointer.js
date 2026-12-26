'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const RW = 'fs/read_write.c';
const FS = 'include/linux/fs.h';

P.chapter({ series: __dirname + '/series.json', n: 4 })
.recall('前面看到 driver 在 init 時登記自己。第 1 回的呼叫鏈停在 <code>vfs_read()</code>。它之後去哪裡？')

.section('讓呼叫點告訴你要找哪一種表', {
  goal: '從一行間接呼叫，知道指標屬於哪個型別、叫哪個欄位。',
  problem: '<code>vfs_read()</code> 要能讀磁碟檔、pipe、socket、<code>/proc</code> 裡的虛擬檔。它不能列舉所有種類。C 沒有虛擬函式，只有函式指標。' })
.code({ title: 'vfs_read()（節錄）', file: RW, fn: 'ssize_t vfs_read(struct file *file, char __user *buf, size_t count, loff_t *pos)', from: 'if (file->f_op->read)', to: 'ret = -EINVAL;',
  focus: { r: 'ret = file->f_op->read(file, buf, count, pos);', it: 'ret = new_sync_read(file, buf, count, pos);' } })
.p(`兩個候選欄位：有 ${r('f-read', '<code>read</code>')} 就用它，否則用 ${r('f-riter', '<code>read_iter</code>')}。<code>f_op</code> 的型別是 <code>struct file_operations</code>。它就是一張「這種檔案支援哪些操作」的表：`)
.fig({ type: 'struct', id: 'fops', name: 'struct file_operations（節錄）', fields: [
  { id: 'f-owner', name: 'owner', type: 'struct module *', note: '提供這張表的 module', cls: 'meta' },
  { gap: '…' },
  { id: 'f-read', name: 'read', type: '函式指標', note: '舊式介面：直接拿使用者 buffer', cls: 'hot' },
  { id: 'f-write', name: 'write', type: '函式指標' },
  { id: 'f-riter', name: 'read_iter', type: '函式指標', note: '新式介面：用 iov_iter 描述 buffer', cls: 'hot' },
  { gap: '…（mmap、poll、ioctl、release 等）' } ] })
.p('課本的 VFS 圖畫的就是這張表。要注意的是<b>欄位是可選的</b>。呼叫端自己檢查 <code>NULL</code>，並決定預設行為：上面的 <code>-EINVAL</code>。<code>open()</code> 時已記下有沒有讀取函式，所以通常在 <code>vfs_read()</code> 更前面的 <code>FMODE_CAN_READ</code> 檢查就回傳了。新增欄位時要先找出所有呼叫端怎麼處理 <code>NULL</code>。', { cite: [['fs/open.c', 'f->f_mode |= FMODE_CAN_READ;'], [RW, 'if (!(file->f_mode & FMODE_CAN_READ))', 540]] })
.p('下面的實測讀的是 <code>/init</code>。它來自 initramfs，也就是開機時解開到記憶體裡的一包檔案。本教材的開機參數沒有 <code>root=</code>，所以它放在記憶體檔案系統 tmpfs，程式碼在 <code>mm/shmem.c</code>，所以函式名稱以 <code>shmem</code> 開頭。', { cite: ['init/do_mounts.c', 'if (!saved_root_name[0] && !root_fs_names)'] })
.conclude('呼叫點給你兩個線索：<b>型別是 <code>struct file_operations</code>，欄位是 <code>read</code> 或 <code>read_iter</code></b>。接下來找誰填了這個型別。',
  { proof: 'GDB 停在開機後第一次 <code>vfs_read</code>：<code>f_op->read</code> 是 0，<code>read_iter</code> 非 0，所以走 <code>new_sync_read()</code>。下一個 frame 停在 <code>shmem_file_read_iter</code>，呼叫者正是 <code>new_sync_read</code>。' })

.section('讓指標的來源告訴你是哪一張表', {
  goal: '知道 <code>file-&gt;f_op</code> 是在哪裡、依什麼被填上的。',
  problem: '樹裡有近兩千張 <code>struct file_operations</code>。光知道型別不夠。要找出<b>這一個</b> <code>struct file</code> 的指標從哪裡來。' })
.p('<code>struct file</code> 在 open 時建立。<code>do_dentry_open()</code> 從 inode 抄指標：', { walk: { href: '../../codeviz/01-overview/intro.html', label: '一步一步看指標怎麼走' } })
.code({ title: 'do_dentry_open()（節錄）', file: 'fs/open.c', fn: 'static int do_dentry_open(struct file *f,', from: 'f->f_op = fops_get(inode->i_fop);', to: 'goto cleanup_all;', toNear: 981,
  focus: { g: 'f->f_op = fops_get(inode->i_fop);' } })
.p('<code>fops_get()</code> 順手對 <code>owner</code> 那個 module 加一個參考。<b>檔案開著時，module 卸不掉</b>，指標不會指到已釋放的程式。自己寫 driver 時要填 <code>.owner = THIS_MODULE</code>。')
.p('<code>inode-&gt;i_fop</code> 又是誰填的？是建立 inode 的那一方。例如裝置節點和 FIFO 由共用函式處理：')
.code({ title: 'init_special_inode()（節錄）', file: 'fs/inode.c', fn: 'void init_special_inode(struct inode *inode, umode_t mode, dev_t rdev)', to: 'inode->i_fop = &pipefifo_fops;', focus: {
    chr: 'inode->i_fop = &def_chr_fops;', fifo: 'inode->i_fop = &pipefifo_fops;' } })
.p('字元裝置多一次換手。<code>def_chr_fops</code> 只有兩個成員：<code>.llseek = noop_llseek</code> 和 <code>.open</code>。這個 <code>open</code> 依裝置號碼（分主號和次號，<code>/dev/zero</code> 是主號 1、次號 5）找到真正的 driver，再用 <code>replace_fops()</code> 把 <code>f_op</code> 換掉。driver 自己的 <code>open</code> 還可以再換一次：<code>/dev/zero</code> 的 <code>memory_open()</code> 不用 <code>replace_fops()</code>，直接寫 <code>filp-&gt;f_op</code>。所以<b><code>open</code> 之後的 <code>f_op</code> 不一定等於 <code>i_fop</code></b>。')
.p('以 <code>/dev/zero</code> 為例，看它的 <code>f_op</code> 換了幾次，<code>i_fop</code> 有沒有跟著變：')
.fig({ type: 'anim', id: 'hop',
  title: 'f_op 換了兩次，i_fop 一直沒變',
  alt: '開 /dev/zero 時，struct file 的 f_op 依序指向 def_chr_fops、memory_fops、zero_fops；inode 的 i_fop 始終指向 def_chr_fops',
  width: 390, height: 316,
  legend: '右邊三張表各只寫一個欄位。三行程式碼都在 chrdev_open() 裡。省略引用計數、鎖和安全檢查。只登記一張表的 driver，第 5 步的 open 不會再換 f_op；主號 1 由好幾個裝置共用，才要再用次號選一次。',
  code: { cite: 'fs/char_dev.c', lines: [
    'fops = fops_get(p->ops);',
    'replace_fops(filp, fops);',
    'ret = filp->f_op->open(inode, filp);' ] },
  items: {
    lt: { shape: 'text', x: 60, y: 18, label: '誰拿著指標', size: 14 },
    rt: { shape: 'text', x: 299, y: 18, label: '操作表', size: 14 },
    ino: { shape: 'box', x: 60, y: 66, w: 112, h: 54, label: 'inode', sub: '/dev/zero' },
    fil: { shape: 'box', x: 60, y: 166, w: 112, h: 54, label: 'struct file', sub: '這次開檔' },
    chr: { shape: 'box', x: 299, y: 66, w: 166, h: 54, label: 'def_chr_fops', sub: 'open = chrdev_open' },
    mem: { shape: 'box', x: 299, y: 166, w: 166, h: 54, label: 'memory_fops', sub: 'open = memory_open' },
    zero: { shape: 'box', x: 299, y: 266, w: 166, h: 54, label: 'zero_fops', sub: 'read = read_zero' } },
  edges: {
    'ino-chr': { from: 'ino', to: 'chr', label: 'i_fop' },
    'fil-chr': { from: 'fil', to: 'chr', label: 'f_op' },
    'fil-mem': { from: 'fil', to: 'mem', label: 'f_op' },
    'fil-zero': { from: 'fil', to: 'zero', label: 'f_op' } },
  hidden: ['fil', 'fil-chr', 'fil-mem', 'fil-zero'],
  steps: [
    { say: '建立裝置節點的 inode 時，init_special_inode() 讓 i_fop 指向字元裝置共用的表。（程式在別的檔案）', hot: ['ino-chr'] },
    { say: 'open() 建立 struct file。do_dentry_open() 把 i_fop 抄進 f_op，兩者指向同一張表。（程式在別的檔案）', show: ['fil', 'fil-chr'], hot: ['fil-chr'] },
    { say: '接著呼叫表裡的 open，也就是 chrdev_open()。它用主號 1 找到登記過的 memory_fops。f_op 還沒變。', line: 0, hot: ['mem'] },
    { say: 'replace_fops() 把 f_op 換成 memory_fops。inode 的 i_fop 不動。', line: 1, hide: ['fil-chr'], show: ['fil-mem'], hot: ['fil-mem'] },
    { say: '再呼叫新表的 open，也就是 memory_open()。它用次號 5 查到 zero_fops，直接寫進 f_op。', line: 2, hide: ['fil-mem'], show: ['fil-zero'], hot: ['fil-zero'] },
    { say: '之後 read() 走 f_op，叫到 read_zero()。i_fop 仍指向第一張表，從它找不到 read_zero()。（程式在別的檔案）', set: { zero: { tone: 'ok' } }, hot: ['zero'] } ],
})
.p('只從 <code>i_fop</code> 找，會停在 <code>def_chr_fops</code>，找不到 <code>read_zero()</code>。要再看每一層 <code>open</code> 做了什麼。下面實測的 <code>/init</code> 是一般檔案，沒有這幾次換手，<code>f_op</code> 就等於 <code>i_fop</code>。')
.conclude('<b>追函式指標分兩步：找指派點，再找指派的值。</b>搜 <code>f_op =</code>、<code>i_fop =</code>、<code>replace_fops</code>。',
  { proof: '第一次 <code>vfs_read</code> 時 <code>file->f_op == file->f_inode->i_fop</code> 為 1，而且等於 <code>&amp;shmem_file_operations</code>。讀的是 initramfs 裡的 <code>/init</code>。', cite: ['fs/char_dev.c', 'replace_fops(filp, fops);'] })

.section('列出所有實作並一次確認', {
  goal: '手上有候選清單，並用執行中的 kernel 指出是哪一個。',
  problem: '只讀原始碼時，一個欄位可能有幾百個實作。你需要知道這個檔案實際用哪一個，不能猜。' })
.p('實例的寫法很固定，可以直接搜：')
.p('<code>git grep -n "struct file_operations .* = {"</code>')
.p('三個實例。ext4 的一般檔案：')
.code({ title: 'ext4_file_operations（節錄）', file: 'fs/ext4/file.c', fn: 'const struct file_operations ext4_file_operations = {', to: '.open		= ext4_file_open,', focus: { r: '.read_iter	= ext4_file_read_iter,' } })
.p('<code>/dev/zero</code> 同時填了兩個欄位：')
.code({ title: 'zero_fops（節錄）', file: 'mm/char-mem.c', fn: 'static const struct file_operations zero_fops = {', to: '.read		= read_zero,', focus: { it: '.read_iter	= read_iter_zero,', rd: '.read		= read_zero,' } })
.p('<code>vfs_read()</code> 先看 <code>read</code>，所以一般 <code>read()</code> 走 <code>read_zero</code>。其他只用 <code>read_iter</code> 的路徑走另一個。<b>同一個檔案，兩個入口可能是兩個函式。</b>改其中一個時要看另一個。')
.p('確認答案最快的方法是讓 kernel 自己印。<code>%ps</code> 把位址印成符號名（<code>apps/ch01-lab/ch01fops.c</code>）：')
.fig({ type: 'table', id: 'out', title: 'insmod ch01fops.ko 的輸出', cols: ['路徑', 'f_op', 'read', 'read_iter'], rows: [
  { cells: ['<code>/init</code>', '<code>shmem_file_operations</code>', 'NULL', '<code>shmem_file_read_iter</code>'] },
  { cells: ['<code>/proc/version</code>', '<code>proc_iter_file_ops</code>', 'NULL', '<code>proc_reg_read_iter</code>'] },
  { cells: ['<code>/dev/zero</code>', '<code>zero_fops</code>', '<code>read_zero</code>', '<code>read_iter_zero</code>'] },
  { cells: ['<code>/proc/uptime</code>', '<code>proc_iter_file_ops</code>', 'NULL', '<code>proc_reg_read_iter</code>'] } ] })
.p('兩個 <code>/proc</code> 檔指到同一個函式。表還有第二層：')
.code({ file: 'fs/proc/inode.c', fn: 'static ssize_t proc_reg_read_iter(struct kiocb *iocb, struct iov_iter *iter)', focus: { perm: 'return pde->proc_ops->proc_read_iter(iocb, iter);', use: 'ret = pde->proc_ops->proc_read_iter(iocb, iter);' } })
.p('它是轉接層：處理「這個 <code>/proc</code> 項目正要被移除」的情況，再經過<b>另一個</b>指標 <code>proc_ops-&gt;proc_read_iter</code>。追到轉接層時不要停，再做一次同樣的兩步。')
.aside('<p>不想寫 module 時，用 ftrace 的 function graph tracer 看一次 <code>read()</code> 實際走過的函式，或在 GDB 對 <code>vfs_read</code> 下斷點後印 <code>file-&gt;f_op</code>。</p>', { kind: 'note' })
.conclude('<b>靜態找候選，動態定答案。</b>函式指標換來可擴充性，代價是只看原始碼時呼叫目標不唯一。',
  { proof: '上表是 B1 上的實際輸出。樹裡符合 <code>struct file_operations 名稱 = {</code> 的初始化有 1986 處。' })

.section('讓自己寫的表不踩到雷', {
  goal: '知道新增一張 <code>file_operations</code> 時哪些組合是錯的。',
  problem: '每個欄位都可選，編譯器不會阻止你填出自相矛盾的組合。錯了不會馬上爆，要等某條少走的路徑用到它。' })
.p('kernel 自己讀檔案時走另一個入口 <code>__kernel_read()</code>。它的要求比 <code>vfs_read()</code> 嚴：')
.code({ file: 'fs/read_write.c', fn: 'ssize_t __kernel_read(struct file *file, void *buf, size_t count, loff_t *pos)', from: 'if (unlikely(!file->f_op->read_iter || file->f_op->read))', to: 'ret = file->f_op->read_iter(&kiocb, &iter);',
  focus: { no: 'if (unlikely(!file->f_op->read_iter || file->f_op->read))', w: 'return warn_unsupported(file, "read");' } })
.p('只要表裡有 <code>read</code>，這個入口就拒絕。原因寫在註解：兩個都掛表示語意很複雜。<code>/dev/zero</code> 兩個都掛，所以 <code>ch01fops.ko</code> 用 <code>kernel_read()</code> 讀它時得到 <code>-EINVAL</code>（-22），dmesg 印出 <code>kernel read not supported</code>。其他三個路徑讀到 4 個位元組。')
.p('寫新的表時照這個清單檢查：')
.fig({ type: 'table', id: 'rules', cols: ['做法', '原因'], rows: [
  { cells: ['宣告成 <code>static const</code>', '表放進唯讀區，執行時不能被改寫指標'] },
  { cells: ['module 裡填 <code>.owner = THIS_MODULE</code>', '檔案開著時不讓 module 卸載'] },
  { cells: ['新程式只填 <code>read_iter</code>', '使用者讀取和 kernel 讀取都走得通'] },
  { cells: ['沒支援的操作留 <code>NULL</code>', '呼叫端決定預設錯誤碼'] } ] })
.aside('<p>註解只解釋 <code>read</code> 和 <code>read_iter</code> 並存時為什麼拒絕。表裡其他欄位是否有類似限制，要各自看呼叫端。</p>', { kind: 'deep' })
.conclude('<b>手法：用一個呼叫端拒絕模糊的組合</b>，而不是猜該用哪一個。',
  { proof: '<code>ch01 /dev/zero kernel_read=-22</code>；<code>/init</code>、<code>/proc/version</code>、<code>/proc/uptime</code> 都是 4。' })

.section('看一次 kernel 實際走過哪些函式', {
  goal: '不讀任何原始碼，就看到一次 <code>read()</code> 的完整呼叫路徑。',
  problem: '候選太多時，逐一比對很慢。要是能讓 kernel 自己列出它呼叫了誰，就能反過來從答案讀起。' })
.p('<code>function_graph</code> tracer 記錄每個函式的進入和離開。在 VM 裡設定成只追 <code>vfs_read</code> 底下、只追目前的 shell，然後讀一次 <code>/proc/version</code>：')
.p('<code>echo vfs_read &gt; set_graph_function</code>、<code>echo function_graph &gt; current_tracer</code>（完整指令在 <code>apps/ch01-lab/graph.sh</code>）。這裡的 VM 指 QEMU 開的 B1，在 Mac 上用 <code>tools/vm.sh env TEST=apps/ch01-lab/graph.sh tools/qemu.sh b1</code> 執行（這行指令未驗證）。')
.p('由上往下是 trace 裡的呼叫順序。看每個箭頭旁邊：經過哪個指標，又是誰填的：')
.fig({ type: 'tree', id: 'graph',
  title: '讀一次 /proc/version，要跳三個函式指標',
  alt: '由上往下四個函式：vfs_read、proc_reg_read_iter、seq_read_iter、version_proc_show。三個箭頭各經過一個函式指標，旁邊寫出指標名稱和誰填的',
  width: 390, height: 388,
  legend: '四個函式名稱來自 trace；指標和填的人是讀原始碼補上的，trace 不會列出。第一跳省略中間的 new_sync_read()；i_fop 在 open 時抄進 f_op。前兩跳填的是「指向整張表」的指標，第三跳填的是 show 這個欄位；proc_version_init() 先登記好 version_proc_show，open 時才抄進去。',
  items: {
    g0: { shape: 'box', x: 102, y: 28, w: 196, h: 40, label: 'vfs_read()' },
    g0n: { shape: 'text', x: 210, y: 28, label: '起點', size: 14, anchor: 'start' },
    p1: { shape: 'text', x: 116, y: 72, label: 'f_op->read_iter', size: 15, anchor: 'start' },
    w1: { shape: 'text', x: 116, y: 94, label: '建 inode 時 proc_get_inode() 填 i_fop', size: 13, anchor: 'start' },
    g1: { shape: 'box', x: 102, y: 138, w: 196, h: 40, label: 'proc_reg_read_iter()' },
    g1n: { shape: 'text', x: 210, y: 138, label: '/proc 的轉接層', size: 14, anchor: 'start' },
    p2: { shape: 'text', x: 116, y: 182, label: 'proc_ops->proc_read_iter', size: 15, anchor: 'start' },
    w2: { shape: 'text', x: 116, y: 204, label: '登記時 proc_create_single_data() 填', size: 13, anchor: 'start' },
    g2: { shape: 'box', x: 102, y: 248, w: 196, h: 40, label: 'seq_read_iter()' },
    g2n: { shape: 'text', x: 210, y: 248, label: 'seq_file 框架', size: 14, anchor: 'start' },
    p3: { shape: 'text', x: 116, y: 292, label: 'm->op->show', size: 15, anchor: 'start' },
    w3: { shape: 'text', x: 116, y: 314, label: 'open 時 single_open() 填', size: 13, anchor: 'start' },
    g3: { shape: 'box', x: 102, y: 358, w: 196, h: 40, label: 'version_proc_show()', tone: 'ok' },
    g3n: { shape: 'text', x: 210, y: 358, label: '真正產生內容', size: 14, anchor: 'start' } },
  edges: { 'g0-g1': { from: 'g0', to: 'g1' }, 'g1-g2': { from: 'g1', to: 'g2' }, 'g2-g3': { from: 'g2', to: 'g3' } },
  hot: ['g0-g1', 'g1-g2', 'g2-g3'] })
.p('結果比靜態追蹤多找到一層：<code>version_proc_show</code> 是 <code>seq_file</code> 框架透過又一個指標呼叫的。<b>先用 tracer 拿到路徑，再回頭讀每一層是在哪裡接上的</b>，通常比從上往下猜快。')
.aside('<p>tracer 只看得到沒被 inline、且有 ftrace 進入點的函式。看不到的函式不代表沒執行。第 5 回會看到它是怎麼掛進每個函式開頭的。</p>', { kind: 'warn' })
.conclude('不確定指標指誰時，<b>跑一次並記錄</b>，比讀完所有實作可靠。',
  { proof: 'B1 上 <code>apps/ch01-lab/graph.sh</code> 的輸出依序是 <code>vfs_read</code>、<code>proc_reg_read_iter</code>、<code>seq_read_iter</code>、<code>version_proc_show</code>、<code>seq_printf</code>。' })

.section('讓同樣的追法用在別的表上', {
  goal: '遇到任何 <code>_ops</code> 結構都能照同一套步驟走。',
  problem: 'kernel 幾乎每一層都用函式指標表接下一層。有時指標不是從欄位直接呼叫，而是被<b>當成參數傳進去</b>，呼叫點上看不到欄位名稱。' })
.p('常見的表：')
.fig({ type: 'table', id: 'ops', cols: ['結構', '管什麼', '指派的地方常在'], rows: [
  { cells: ['<code>file_operations</code>', '一個開啟的檔案', '<code>inode-&gt;i_fop</code>'] },
  { cells: ['<code>inode_operations</code>', '查名字、建檔、改屬性', '建 inode 時填 <code>i_op</code>'] },
  { cells: ['<code>super_operations</code>', '一個掛載的檔案系統', '掛載時填 <code>s_op</code>'] },
  { cells: ['<code>address_space_operations</code>', 'page cache 和磁碟之間', '建 inode 時填 <code>a_ops</code>'] },
  { cells: ['<code>vm_operations_struct</code>', '一段 mmap 區域', '<code>mmap</code> 時填 <code>vm_ops</code>'] } ] })
.p('例子：ext4 的讀取走到 page cache 層的 <code>filemap_read</code>。頁已在 page cache、但內容還沒讀好時，它可能這樣叫下一層（folio 是一頁或連續好幾頁，page cache 以它為單位）：')
.code({ file: 'mm/filemap.c', fn: 'static int filemap_update_page(struct kiocb *iocb,', from: 'error = filemap_read_folio(iocb->ki_filp, mapping->a_ops->read_folio,', to: 'goto unlock_mapping;', toNear: 2638, title: 'filemap_update_page()（節錄）',
  focus: { f: 'error = filemap_read_folio(iocb->ki_filp, mapping->a_ops->read_folio,' } })
.p('欄位值是參數。真正的呼叫在裡面，寫成 <code>filler(file, folio)</code>：')
.code({ file: 'mm/filemap.c', fn: 'static int filemap_read_folio(struct file *file, filler_t filler,', from: '/* Start the actual read. The read will unlock the page. */', to: 'psi_memstall_leave(&pflags);', toNear: 2400, title: 'filemap_read_folio()（節錄）',
  focus: { call: 'error = filler(file, folio);' } })
.p('搜 <code>-&gt;read_folio</code> 只會找到傳入點，搜不到呼叫點。反向搜：找型別 <code>filler_t</code>，再看誰傳什麼進去。ext4 的實例在 <code>fs/ext4/inode.c</code>：<code>.read_folio = ext4_read_folio</code>，另一個組態填 <code>ext4_iomap_read_folio</code>。同一個檔案系統有多張表，選哪一張由建 inode 時的條件決定。')
.conclude('<b>指標可能走一段參數才被呼叫。</b>呼叫點看不到欄位時，就追那個指標的型別。',
  { proof: '原始碼：<code>fs/ext4/inode.c</code> 有 3 張表填 <code>ext4_read_folio</code>、1 張填 <code>ext4_iomap_read_folio</code>。執行時選哪一張未確認：需要掛一個 ext4 磁碟後在 GDB 印 <code>a_ops</code>。', cite: [['fs/ext4/inode.c', '= ext4_iomap_read_folio,'], ['mm/filemap.c', 'error = filemap_read_folio(file, mapping->a_ops->read_folio, folio);']] })

.verify('<p>跑 <code>verify/run.sh ch01-read-b1</code>：</p>' +
  '<pre>ch01 vfs_read name=init\nch01 f_op==shmem_file_operations: 1\nch01 f_op==i_fop: 1\nch01 has read=0 has read_iter=1\nch01 stopped in shmem_file_read_iter\nch01 caller: new_sync_read</pre>' +
  '<p>對照目標：由呼叫點（<code>read_iter</code>）、指派點（<code>i_fop</code>）、實例（<code>shmem_file_operations</code>）推出的函式，就是 GDB 停下的那一個。</p>')
.next('到這裡，你能從原始碼追到函式。但還有一種情況：函式裡的 <code>if</code> 和記憶體裡的指令對不起來。')
.emit();
