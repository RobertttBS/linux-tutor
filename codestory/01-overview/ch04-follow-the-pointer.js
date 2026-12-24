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
.p('課本的 VFS 圖畫的就是這張表。要注意的是<b>欄位是可選的</b>。呼叫端自己檢查 <code>NULL</code>，並決定預設行為：上面的 <code>-EINVAL</code>。新增欄位時要先找出所有呼叫端怎麼處理 <code>NULL</code>。')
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
.p('字元裝置多一次換手。<code>def_chr_fops</code> 只有 <code>open</code>，它依裝置號碼找到真正的 driver，再用 <code>replace_fops()</code> 把 <code>f_op</code> 換掉。所以<b><code>open</code> 之後的 <code>f_op</code> 不一定等於 <code>i_fop</code></b>。')
.fig({ type: 'flow', id: 'fl', title: 'f_op 的來源', nodes: [
    { id: 'fsn', label: '檔案系統', sub: '建 inode 時填 i_fop', kind: 'code', col: 1, row: 1 },
    { id: 'ino', label: 'inode', sub: 'i_fop', kind: 'mem', col: 1, row: 2 },
    { id: 'fil', label: 'struct file', sub: 'f_op', kind: 'mem', col: 1, row: 3 },
    { id: 'op', label: 'open()', sub: '可能 replace_fops', kind: 'code', col: 2, row: 3 } ],
  edges: [ { from: 'fsn', to: 'ino', kind: 'data' }, { from: 'ino', to: 'fil', kind: 'data', label: 'open 時抄' }, { from: 'op', to: 'fil', kind: 'data' } ] })
.conclude('<b>追函式指標分兩步：找指派點，再找指派的值。</b>搜 <code>f_op =</code>、<code>i_fop =</code>、<code>replace_fops</code>。',
  { proof: '第一次 <code>vfs_read</code> 時 <code>file->f_op == file->f_inode->i_fop</code> 為 1，而且等於 <code>&amp;shmem_file_operations</code>。讀的是 initramfs 裡的 <code>/init</code>。', cite: ['fs/char_dev.c', 'replace_fops(filp, fops);'] })

.section('列出所有實作並一次確認', {
  goal: '手上有候選清單，並用執行中的核心指出是哪一個。',
  problem: '只讀原始碼時，一個欄位可能有幾百個實作。你需要知道這個檔案實際用哪一個，不能猜。' })
.p('實例的寫法很固定，可以直接搜：')
.p('<code>git grep -n "struct file_operations .* = {"</code>')
.p('三個實例。ext4 的一般檔案：')
.code({ title: 'ext4_file_operations（節錄）', file: 'fs/ext4/file.c', fn: 'const struct file_operations ext4_file_operations = {', to: '.open		= ext4_file_open,', focus: { r: '.read_iter	= ext4_file_read_iter,' } })
.p('<code>/dev/zero</code> 同時填了兩個欄位：')
.code({ title: 'zero_fops（節錄）', file: 'mm/char-mem.c', fn: 'static const struct file_operations zero_fops = {', to: '.read		= read_zero,', focus: { it: '.read_iter	= read_iter_zero,', rd: '.read		= read_zero,' } })
.p('<code>vfs_read()</code> 先看 <code>read</code>，所以一般 <code>read()</code> 走 <code>read_zero</code>。其他只用 <code>read_iter</code> 的路徑走另一個。<b>同一個檔案，兩個入口可能是兩個函式。</b>改其中一個時要看另一個。')
.p('確認答案最快的方法是讓核心自己印。<code>%ps</code> 把位址印成符號名（<code>apps/ch01-lab/ch01fops.c</code>）：')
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

.section('看一次核心實際走過哪些函式', {
  goal: '不讀任何原始碼，就看到一次 <code>read()</code> 的完整呼叫路徑。',
  problem: '候選太多時，逐一比對很慢。要是能讓核心自己列出它呼叫了誰，就能反過來從答案讀起。' })
.p('<code>function_graph</code> tracer 記錄每個函式的進入和離開。在 VM 裡設定成只追 <code>vfs_read</code> 底下、只追目前的 shell，然後讀一次 <code>/proc/version</code>：')
.p('<code>echo vfs_read &gt; set_graph_function</code>、<code>echo function_graph &gt; current_tracer</code>（完整指令在 <code>apps/ch01-lab/graph.sh</code>）')
.fig({ type: 'chain', id: 'graph', title: 'trace 檔的內容（節錄）', items: [
  { id: 'g0', fn: 'vfs_read()', depth: 0 },
  { id: 'g1', fn: 'proc_reg_read_iter()', depth: 1, note: '轉接層' },
  { id: 'g2', fn: 'seq_read_iter()', depth: 2, note: 'proc_ops 指向的那一層' },
  { id: 'g3', fn: 'version_proc_show()', depth: 3, cls: 'hot', note: '真正產生內容' } ] })
.p('結果比靜態追蹤多找到一層：<code>version_proc_show</code> 是 <code>seq_file</code> 框架透過又一個指標呼叫的。<b>先用 tracer 拿到路徑，再回頭讀每一層是在哪裡接上的</b>，通常比從上往下猜快。')
.aside('<p>tracer 只看得到沒被 inline、且有 ftrace 進入點的函式。看不到的函式不代表沒執行。第 5 回會看到它是怎麼掛進每個函式開頭的。</p>', { kind: 'warn' })
.conclude('不確定指標指誰時，<b>跑一次並記錄</b>，比讀完所有實作可靠。',
  { proof: 'B1 上 <code>apps/ch01-lab/graph.sh</code> 的輸出依序是 <code>vfs_read</code>、<code>proc_reg_read_iter</code>、<code>seq_read_iter</code>、<code>version_proc_show</code>、<code>seq_printf</code>。' })

.section('讓同樣的追法用在別的表上', {
  goal: '遇到任何 <code>_ops</code> 結構都能照同一套步驟走。',
  problem: '核心幾乎每一層都用函式指標表接下一層。有時指標不是從欄位直接呼叫，而是被<b>當成參數傳進去</b>，呼叫點上看不到欄位名稱。' })
.p('常見的表：')
.fig({ type: 'table', id: 'ops', cols: ['結構', '管什麼', '指派的地方常在'], rows: [
  { cells: ['<code>file_operations</code>', '一個開啟的檔案', '<code>inode-&gt;i_fop</code>'] },
  { cells: ['<code>inode_operations</code>', '查名字、建檔、改屬性', '建 inode 時填 <code>i_op</code>'] },
  { cells: ['<code>super_operations</code>', '一個掛載的檔案系統', '掛載時填 <code>s_op</code>'] },
  { cells: ['<code>address_space_operations</code>', 'page cache 和磁碟之間', '建 inode 時填 <code>a_ops</code>'] },
  { cells: ['<code>vm_operations_struct</code>', '一段 mmap 區域', '<code>mmap</code> 時填 <code>vm_ops</code>'] } ] })
.p('例子：ext4 的讀取走到 page cache 層的 <code>filemap_read</code>。頁不在時，它這樣叫下一層：')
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
