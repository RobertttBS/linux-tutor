'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const FS = 'include/linux/fs.h';
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, label, ...o });
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const bar = (x1, x2, y, label, tone) => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, label, tone });

P.chapter({ series: __dirname + '/series.json', n: 1 })

.section('讓呼叫端只認得一組操作', {
  goal: '呼叫 <code>read()</code> 的程式不需要知道檔案在 ext4、tmpfs 還是一個 driver 裡。',
  problem: '課本講「檔案」時只有一種實作。kernel 同時要支援磁碟檔案系統、記憶體檔案系統、pipe、socket、裝置節點。如果 <code>read</code> 的路徑裡用 <code>switch</code> 分辨型別，每加一種就要改核心路徑，module 也沒辦法在執行時加進來。' })
.p('做法是函式指標表。每個實作填一張表，核心路徑只透過表呼叫。最常看到的一張是 <code>struct file_operations</code>，描述「開啟後的檔案可以做什麼」：')
.code({ file: FS, fn: 'struct file_operations {', title: 'struct file_operations（節錄：前半）', from: 'struct file_operations {', to: 'int (*open) (struct inode *, struct file *);',
  focus: { rw: 'ssize_t (*read) (struct file *, char __user *, size_t, loff_t *);', it: 'ssize_t (*read_iter) (struct kiocb *, struct iov_iter *);', open: 'int (*open) (struct inode *, struct file *);' } })
.p('讀有兩個欄位。<code>read</code> 是舊形式：直接給一個使用者緩衝區。<code>read_iter</code> 是新形式：<code>kiocb</code> 描述「這次 I/O」（哪個檔案、哪個位置、旗標），<code>iov_iter</code> 描述「資料往哪裡放」。後者能用同一個函式服務 <code>read</code>、<code>readv</code>、<code>io_uring</code> 和 kernel 內部的呼叫。')
.fig({ type: 'table', id: 't-ops', title: '四張主要的函式表', cols: ['函式表', '掛在哪個物件', '回答什麼問題'], rows: [
  { cells: ['<code>super_operations</code>', '<code>super_block</code>', '怎麼配置、寫回、回收這個檔案系統的 inode'] },
  { cells: ['<code>inode_operations</code>', '<code>inode</code>', '目錄裡怎麼查名字、建立、刪除、改屬性'] },
  { cells: ['<code>file_operations</code>', '<code>file</code>', '開啟後怎麼讀、寫、<code>ioctl</code>、<code>mmap</code>'] },
  { cells: ['<code>dentry_operations</code>', '<code>dentry</code>', '名字要怎麼雜湊、比較、重新驗證（多數檔案系統不填）'] } ] })
.aside('<p><code>mmap</code> 有一個常見的過時寫法。7.4 的 <code>file_operations</code> 同時有 <code>mmap</code> 和 <code>mmap_prepare</code> 兩個欄位。文件說 <code>mmap</code> 已經淘汰，新的程式要實作 <code>mmap_prepare</code>：它在 VMA 合併之前被呼叫，拿到的是一份描述（<code>vm_area_desc</code>），不是已經建好的 VMA。兩個都填會觸發 <code>WARN_ON_ONCE</code>。所以寫新 driver 時，不要照舊教材只填 <code>mmap</code>。</p>', { kind: 'note' })
.conclude('<b>手法：用函式指標表把「做什麼」和「怎麼做」分開</b>，新的實作只要填表，不改呼叫端。',
  { proof: 'B1 上 <code>/init</code> 的 <code>i_fop</code> 是 <code>shmem_file_operations</code>（開機時的根檔案系統由 tmpfs 實作）。', cite: ['Documentation/filesystems/mmap_prepare.rst', 'It has been replaced with the ``file->f_op->mmap_prepare()`` callback which'] })

.section('把名稱、內容、開啟狀態拆成三個物件', {
  goal: '同一份內容可以有多個名字，同一個名字可以被開很多次，各自有自己的讀寫位置。',
  problem: '課本的 inode 描述一個檔案，目錄是「名字到 inode 編號」的表。實際上還有兩個問題：每次查名字都讀磁碟目錄太慢；兩個 process 打開同一個檔案，讀寫位置不能共用。' })
.p('<code>dentry</code>（directory entry）是記憶體裡的一筆「某個父目錄下的某個名字」。它指向 <code>inode</code>。它不是磁碟上的目錄格式，是名稱查找的快取：')
.code({ file: 'include/linux/dcache.h', fn: 'struct dentry {', title: 'struct dentry（節錄：前半）', from: 'struct dentry {', to: 'struct super_block *d_sb;',
  focus: { p: 'struct dentry *d_parent;', n: 'const struct qstr d_name;', i: 'struct inode *d_inode;', seq: 'seqcount_spinlock_t d_seq;' } })
.p('<code>struct file</code> 代表一次 <code>open</code>。讀寫位置 <code>f_pos</code> 和旗標在這裡，不在 inode：')
.code({ file: FS, fn: 'struct file {', title: 'struct file（節錄：前半）', from: 'struct file {', to: 'loff_t				f_pos;',
  focus: { op: 'const struct file_operations	*f_op;', map: 'struct address_space		*f_mapping;', path: 'const struct path	f_path;', pos: 'loff_t				f_pos;' } })
.p('<code>path</code> 是 (掛載點, dentry) 這一對。同一個 dentry 可以因為 bind mount 出現在兩個地方，所以光有 dentry 不知道自己在哪。')
.p('先看四個 fd 各自通到哪裡。粗框的 file 由 fd 3 和 fd 4 共用，所以讀寫位置也共用：')
.fig({ type: 'tree', id: 'share', title: '讀寫位置跟著「開啟」走，內容只有一份', alt: 'fd 3 和 fd 4 由 dup 共用一個 file，fd 5 再 open 一次有自己的 file，fd 6 從 hard link 打開；三個 file 經過兩個 dentry 指向同一個 inode',
  width: 390, height: 420, legend: 'link 是 data 的 hard link。省略掛載點。數字是例子。',
  items: {
    f3: B(38, 30, 66, 46, 'fd 3', { sub: 'open' }), f4: B(112, 30, 66, 46, 'fd 4', { sub: 'dup' }), f5: B(195, 30, 68, 46, 'fd 5', { sub: '再 open' }), f6: B(330, 30, 84, 46, 'fd 6', { sub: 'open link' }),
    A: B(62, 118, 112, 48, 'struct file', { sub: '位置 8192', tone: 'accent' }), Bf: B(195, 118, 112, 48, 'struct file', { sub: '位置 0', tone: 'accent' }), C: B(328, 118, 112, 48, 'struct file', { sub: '位置 4096', tone: 'accent' }),
    d1: B(128, 208, 120, 48, 'dentry', { sub: '名字 data' }), d2: B(328, 208, 116, 48, 'dentry', { sub: '名字 link' }),
    ino: B(228, 298, 150, 48, 'inode', { sub: '大小、權限、函式表', tone: 'ok' }),
    sb: B(110, 388, 170, 48, 'super_block', { sub: '這個檔案系統' }), pc: B(300, 388, 150, 48, 'address_space', { sub: 'page cache' }) },
  edges: { a: { from: 'f3', to: 'A' }, b: { from: 'f4', to: 'A' }, c: { from: 'f5', to: 'Bf' }, d: { from: 'f6', to: 'C' }, e: { from: 'A', to: 'd1' }, f: { from: 'Bf', to: 'd1' }, g: { from: 'C', to: 'd2' }, h: { from: 'd1', to: 'ino' }, i: { from: 'd2', to: 'ino' }, j: { from: 'ino', to: 'sb' }, k: { from: 'ino', to: 'pc' } }, hot: ['A'] })
.p('再 <code>open</code> 一次，就多一個 file，位置各走各的。hard link 是另一個 dentry，最後仍到同一個 inode。從 file 往下，箭頭依序是這些欄位：<code>f_path</code>、<code>d_inode</code>，再從 inode 分出 <code>i_sb</code> 和 <code>i_mapping</code>。')
.p('三個物件分開後，活多久也各自不同。看 <code>unlink</code> 之後，哪一條先斷：')
.fig({ type: 'timeline', id: 'life', title: '刪掉名字，開著的檔案還讀得到', alt: 'unlink 後名字查不到，但 file 還開著，所以 inode 和資料留到 close 才釋放',
  width: 390, height: 226, legend: '不按比例。假設只有一個名字、只有這一個 fd，也沒有 mmap。',
  items: { e1: T(130, 14, 'open'), e2: T(220, 14, 'unlink'), e3: T(316, 14, 'close'), v1: { shape: 'vline', x: 130, y: 88, h: 128 }, v2: { shape: 'vline', x: 220, y: 88, h: 128 }, v3: { shape: 'vline', x: 316, y: 88, h: 128 },
    l1: T(6, 50, '名字', { anchor: 'start' }), l2: T(6, 92, '開啟', { anchor: 'start' }), l3: T(6, 134, '內容', { anchor: 'start' }),
    a: bar(56, 220, 50, '路徑查得到', 'plain'), a2: bar(224, 384, 50, '查不到了', 'mute'), b: bar(130, 316, 92, 'file 還在，內容就不能丟', 'accent'), c: bar(56, 316, 134, 'inode 和資料都還在', 'ok'), c2: bar(320, 384, 134, '釋放', 'mute'),
    t: T(6, 180, 'unlink 到 close 之間：路徑打不開，fd 照樣讀寫。', { anchor: 'start', tone: 'ok' }), t2: T(6, 208, '最後一個引用放掉，inode 才釋放。', { anchor: 'start' }) },
  edges: {}, hot: ['c'] })
.p('<code>unlink</code> 只斷了名字。inode 要等連結數是 0、最後一個引用也放掉，才連同資料一起釋放。')
.aside('<p>生命週期靠 reference count。<code>dup()</code> 和 <code>fork()</code> 讓多個 fd 指向同一個 <code>struct file</code>，所以它們共用 <code>f_pos</code>。分開 <code>open()</code> 則各有一個。<code>struct file</code> 持有 dentry 的 reference，dentry 持有 inode 的 reference，所以只要檔案開著，dentry 物件和內容都不會被回收。<code>unlink()</code> 只是把名字拿掉：之後用路徑查不到，已經開著的 fd 照樣能用。</p>', { kind: 'deep' })
.conclude('名字（dentry）、內容（inode）、開啟狀態（file）是三個物件，各有自己的生命週期。',
  { proof: 'B1 上量到 <code>sizeof(dentry)=192</code>、<code>sizeof(inode)=560</code>、<code>sizeof(file)=176</code>、<code>sizeof(super_block)=1408</code>。' })

.section('在開啟時就決定之後走哪個實作', {
  goal: '<code>read</code> 的熱路徑上不需要再查 inode 的型別。',
  problem: '有了函式表，還要決定「這個 file 用哪一張」。裝置節點和一般檔案在同一個檔案系統裡，需要的表不一樣。每次 <code>read</code> 都重新判斷就浪費了。' })
.p('<code>do_dentry_open()</code> 是所有開啟路徑的匯合點。它把 inode 上的東西抄進 <code>struct file</code>：')
.code({ file: 'fs/open.c', fn: 'static int do_dentry_open(struct file *f,', from: 'f->f_inode = inode;', to: 'f->f_sb_err = file_sample_sb_err(f);',
  focus: { a: 'f->f_inode = inode;', b: 'f->f_mapping = inode->i_mapping;', err: 'f->f_wb_err = filemap_sample_wb_err(f->f_mapping);' }, title: 'do_dentry_open()：抄指標' })
.code({ file: 'fs/open.c', fn: 'static int do_dentry_open(struct file *f,', from: 'f->f_op = fops_get(inode->i_fop);', to: 'f->f_mode |= FMODE_OPENED;',
  focus: { op: 'f->f_op = fops_get(inode->i_fop);', sec: 'error = security_file_open(f);', call: 'error = open(inode, f);' }, title: 'do_dentry_open()：換函式表並呼叫 ->open' })
.p('<code>fops_get()</code> 同時增加 module 的 reference count，開著的檔案不會讓 driver module 被卸載。<code>->open()</code> 還可以把 <code>f_op</code> 換成另一張。字元裝置就是這樣：inode 上是通用的表，<code>open</code> 時依裝置號換成 driver 的表。')
.fig({ type: 'chain', id: 'c-open', items: [ { id: 'a', fn: 'do_dentry_open()', depth: 0, cls: 'hot' }, { id: 'b', fn: 'f->f_op = fops_get(inode->i_fop)', depth: 1 }, { id: 'c', fn: 'security_file_open()', depth: 1, note: 'LSM 檢查' }, { id: 'd', fn: 'f->f_op->open()', depth: 1, note: '檔案系統或 driver 的 hook' } ] })
.aside('<p><code>open</code> 之後記下 <code>FMODE_CAN_READ</code>：<code>f_op</code> 有 <code>read</code> 或 <code>read_iter</code> 才會設。之後 <code>vfs_read()</code> 只檢查這個位元。<code>f_wb_err</code> 記下開啟當下的回寫錯誤序號，之後 <code>fsync</code> 回報取樣之後的錯誤；取樣當下已經發生、但還沒有任何人看過的錯誤也會回報。</p>', { kind: 'deep' })
.conclude('<b>手法：把只需要做一次的決定放在建立物件時</b>，熱路徑只讀結果。',
  { proof: 'GDB 停在第一次 <code>do_dentry_open</code>，開的是 <code>init</code>，父目錄 <code>/</code>，檔案系統型別 <code>rootfs</code>。', cite: ['fs/open.c', 'f->f_mode |= FMODE_CAN_READ;'] })

.section('讓舊介面和新介面在同一個入口分流', {
  goal: '<code>read()</code> 系統呼叫能服務只寫了 <code>read</code> 的舊 driver，也能服務只寫了 <code>read_iter</code> 的檔案系統。',
  problem: 'kernel 裡有大量舊 driver 只實作 <code>->read</code>。不能為了新介面一次改掉全部。' })
.p('<code>vfs_read()</code> 先做所有實作都需要的檢查，最後才分流：')
.code({ file: 'fs/read_write.c', fn: 'ssize_t vfs_read(struct file *file, char __user *buf, size_t count, loff_t *pos)',
  focus: { m: 'if (!(file->f_mode & FMODE_READ))', ok: 'if (unlikely(!access_ok(buf, count)))', v: 'ret = rw_verify_area(READ, file, pos, count);', max: 'count =  MAX_RW_COUNT;', r: 'ret = file->f_op->read(file, buf, count, pos);', it: 'ret = new_sync_read(file, buf, count, pos);' } })
.p('依序檢查：開啟模式、使用者指標範圍、<code>rw_verify_area()</code>（位置與長度是否合理、LSM 的 <code>security_file_permission()</code>、<code>fsnotify</code> 的權限事件）、長度上限。driver 的函式拿到的參數已經過了這些檢查。')
.p('<code>new_sync_read()</code> 把傳統參數包成 <code>kiocb</code> 加 <code>iov_iter</code>：')
.code({ file: 'fs/read_write.c', fn: 'static ssize_t new_sync_read(struct file *filp, char __user *buf, size_t len, loff_t *ppos)',
  focus: { k: 'init_sync_kiocb(&kiocb, filp);', i: 'iov_iter_ubuf(&iter, ITER_DEST, buf, len);', c: 'ret = filp->f_op->read_iter(&kiocb, &iter);', q: 'BUG_ON(ret == -EIOCBQUEUED);' } })
.p('<code>-EIOCBQUEUED</code> 表示「已排入，稍後回報」。同步的 <code>read</code> 不能接受這個回傳值，所以用 <code>BUG_ON</code> 擋住。寫 <code>read_iter</code> 時，要依 <code>kiocb</code> 判斷呼叫端能不能接受非同步。')
.fig({ type: 'flow', id: 'disp', title: 'read() 的分流', nodes: [
  { id: 'k', label: 'ksys_read()', sub: '找 file，取得 f_pos', kind: 'code', col: 2, row: 1 },
  { id: 'v', label: 'vfs_read()', sub: '共同檢查', kind: 'code', col: 2, row: 2 },
  { id: 'r', label: '->read', sub: '舊介面', kind: 'code', col: 1, row: 3 },
  { id: 'n', label: 'new_sync_read()', sub: '包成 kiocb', kind: 'code', col: 3, row: 3 },
  { id: 'ri', label: '->read_iter', sub: 'ext4、shmem', kind: 'code', col: 3, row: 4 } ],
 edges: [ { from: 'k', to: 'v', kind: 'call' }, { from: 'v', to: 'r', kind: 'call' }, { from: 'v', to: 'n', kind: 'call' }, { from: 'n', to: 'ri', kind: 'call' } ] })
.aside('<p><code>ksys_read()</code> 用 <code>CLASS(fd_pos, f)</code> 取得 file。一般檔案和目錄設了 <code>FMODE_ATOMIC_POS</code>，有多個使用者共用同一個 <code>struct file</code> 時，它會拿 <code>f_pos_lock</code>，讓兩個 thread 的 <code>read</code> 不會讀到同一段。<code>pread</code> 自帶位置，不需要這把鎖。</p>', { kind: 'deep' })
.conclude('共同的檢查放在 VFS，做完才呼叫實作；新舊介面用一個轉接函式並存。',
  { proof: 'GDB 印出 <code>/init</code> 的 <code>i_op=shmem_inode_operations</code>、<code>i_fop=shmem_file_operations</code>、<code>a_ops=shmem_aops</code>、<code>s_op=shmem_ops</code>。' })

.section('看懂一個檔案系統要填哪些表', {
  goal: '打開任何一個檔案系統的原始碼時，知道從哪裡開始讀。',
  problem: '檔案系統的原始碼很大。沒有入口點的話，很容易從中間讀起，看不出誰呼叫誰。' })
.p('入口是掛載：檔案系統註冊一個 <code>file_system_type</code>，掛載時建立 <code>super_block</code>，填 <code>s_op</code> 和根目錄。之後每建一個 inode，就依型別填三樣東西。ext4 的一般檔案用這張 <code>file_operations</code>：')
.code({ file: 'fs/ext4/file.c', fn: 'const struct file_operations ext4_file_operations = {', title: 'ext4_file_operations（節錄：前半）', from: 'const struct file_operations ext4_file_operations = {', to: '.write_iter	= ext4_file_write_iter,',
  focus: { r: '.read_iter	= ext4_file_read_iter,' } })
.p('它的 <code>read_iter</code> 很短。一般的緩衝讀取直接交給通用的 page cache 程式：')
.code({ file: 'fs/ext4/file.c', fn: 'static ssize_t ext4_file_read_iter(struct kiocb *iocb, struct iov_iter *to)',
  focus: { sd: 'if (unlikely(ext4_forced_shutdown(inode->i_sb)))', dio: 'return ext4_dio_read_iter(iocb, to);', gen: 'return generic_file_read_iter(iocb, to);' } })
.fig({ type: 'struct', id: 'ino', name: 'ext4 一般檔案的 inode 上掛的表', fields: [
  { id: 'a', name: 'i_op', val: 'ext4_file_inode_operations', note: '屬性、權限' },
  { id: 'b', name: 'i_fop', val: 'ext4_file_operations', note: 'open 時抄到 file', cls: 'hot' },
  { id: 'c', name: 'i_mapping->a_ops', val: 'ext4_*_aops', note: 'page cache 怎麼向磁碟要資料', cls: 'hot' } ] })
.p('第三張表 <code>address_space_operations</code> 是檔案系統和 page cache 的介面：<code>read_folio</code>、<code>readahead</code>、寫回相關的函式。ext4 依掛載模式在幾張 aops 之間選。第 3 回會走到這裡。')
.aside('<p><code>ext4_set_aops()</code> 依 journal 模式、DAX、是否走 iomap、delalloc 挑一張表。改檔案系統時，若只改了其中一張表的某個函式，要確認其他幾張是否也需要同樣的修改。</p>', { kind: 'deep', })
.conclude('讀一個檔案系統時，先找它的 <code>file_system_type</code>，再找建立 inode 時填的 <code>i_op</code>、<code>i_fop</code>、<code>a_ops</code>。',
  { proof: '實驗裡 <code>dd</code> 冷讀時，<code>ext4_readahead</code> 被呼叫 4 次，<code>ext4_read_folio</code> 0 次。', cite: ['fs/ext4/inode.c', 'void ext4_set_aops(struct inode *inode)'] })

.verify('<p><code>verify/run.sh ch14-vfs-b1</code>（開機停在 <code>run_init_process</code>，再停在第一次 <code>do_dentry_open</code>）：</p><pre>ch14 sizeof super_block=1408 inode=560 dentry=192 file=176\nch14 dentry offsets d_seq=4 d_hash=8 d_parent=24 d_name=32 d_inode=48 d_shortname=56 d_lockref=128\nch14 open name=init parent=/ sb-&gt;s_type=rootfs\nch14 i_fop: shmem_file_operations in section .rodata\nch14 a_ops: shmem_aops in section .rodata</pre><p>對照目標：同一個 <code>read</code>，打開 <code>rootfs</code> 上的檔案走 shmem 的表，打開 <code>/mnt</code> 底下的走 ext4 的表。分歧在 <code>open</code> 就決定了。</p>')
.next('四個物件準備好了，但 <code>open()</code> 只拿到一串字元。下回看 kernel 怎麼把路徑走成 dentry，而且多數時候一個 bit 都不寫。')
.emit();
