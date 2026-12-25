'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const N = 'fs/namei.c', D = 'fs/dcache.c';

P.chapter({ series: __dirname + '/series.json', n: 2 })
.recall('上回看到四個物件：<code>file</code> 指向 <code>dentry</code>，<code>dentry</code> 指向 <code>inode</code>。<code>open()</code> 拿到的只是一串字元，例如 <code>/mnt/a/b/c/data</code>。這回把這串字元變成 dentry。')

.section('用父目錄和名字找到快取的項目', {
  goal: '走過的路徑第二次走時，不用呼叫檔案系統，也不用讀磁碟。',
  problem: '名稱查找要一層一層做。每一層都向磁碟目錄要答案的話，<code>/usr/lib</code> 這種熱門路徑會被讀上百萬次。需要一個快取，鍵是「哪個目錄」加「什麼名字」。' })
.p('dentry cache 是一張全域 hash table。鍵是 (parent dentry, 名字的 hash)。走訪時先切出一個路徑成分並算 hash，再到對應的 bucket 找。這是持鎖版本的查找：')
.code({ file: D, fn: 'struct dentry *__d_lookup(const struct dentry *parent, const struct qstr *name)', title: '__d_lookup()（節錄：走訪 bucket）',
  from: 'hlist_bl_for_each_entry_rcu(dentry, node, b, d_hash) {', to: 'spin_unlock(&dentry->d_lock);\n\t\tbreak;'.split('\n')[1], toNear: 2752,
  focus: { h: 'if (dentry->d_name.hash != hash)', p: 'if (dentry->d_parent != parent)', u: 'if (d_unhashed(dentry))', ref: 'dentry->d_lockref.count++;' } })
.p('比對順序由便宜到貴：hash 值、父目錄、是否已移出 hash、最後才比字串。找到後增加 reference count，之後呼叫端必須 <code>dput()</code>。reference count 只保住 dentry 的生命週期，不阻止 <code>d_move()</code> 改它的名字或父目錄。')
.fig({ type: 'flow', id: 'ht', title: '鍵是（父目錄, 名字）', nodes: [
  { id: 'root', label: '/', sub: 'dentry', kind: 'mem', col: 1, row: 1 }, { id: 'mnt', label: 'mnt', sub: '掛載點', kind: 'mem', col: 2, row: 1 },
  { id: 'a', label: 'a', kind: 'mem', col: 3, row: 1 }, { id: 'b', label: 'b', kind: 'mem', col: 4, row: 1 },
  { id: 'h', label: 'dentry_hashtable', sub: 'hash(parent, name)', kind: 'mem', col: 2, row: 2, span: 2 } ],
 edges: [ { from: 'root', to: 'mnt', kind: 'pass' }, { from: 'mnt', to: 'a', kind: 'pass' }, { from: 'a', to: 'b', kind: 'pass' }, { from: 'h', to: 'b', kind: 'data', label: '查 (a, "b")' } ] })
.aside('<p>沒人使用的 dentry（count 為 0）不會立刻釋放，放在 LRU 上，記憶體吃緊時才回收。<code>retain_dentry()</code> 決定要不要留：已經移出 hash、或設了 <code>DCACHE_DONTCACHE</code> 的不留。</p>', { kind: 'deep' })
.conclude('名稱查找結果被快取成 dentry，鍵是（父目錄, 名字），不是整條路徑字串。',
  { proof: '實驗裡第二次開同一個檔案，5 次 <code>lookup_fast</code>，沒有任何 <code>ext4_lookup</code>。', cite: [D, 'struct hlist_bl_head *b = d_hash(hash);'] })

.section('把「不存在」也記下來', {
  goal: '重複查不存在的檔名，不再問檔案系統。',
  problem: '程式找設定檔或函式庫時，會沿著一串目錄試很多個不存在的名字。快取只記「存在」的話，每次失敗都要問一次磁碟。' })
.p('dentry 的 <code>d_inode</code> 可以是 <code>NULL</code>。這種叫 <b>negative dentry</b>：名字查過了，裡面沒有東西。走到它時直接回 <code>-ENOENT</code>：')
.code({ file: N, fn: 'static __always_inline const char *step_into(struct nameidata *nd, int flags,', title: 'step_into()（快路徑）',
  focus: { rcu: 'if (likely((nd->flags & LOOKUP_RCU) &&', inode: 'struct inode *inode = dentry->d_inode;', chk: 'if (read_seqcount_retry(&dentry->d_seq, nd->next_seq))', neg: 'if (unlikely(!inode))' } })
.p('這段同時示範了下一節的手法：先讀 <code>d_inode</code>，再用 <code>d_seq</code> 確認讀的期間沒人改過它，最後才判斷是不是 <code>NULL</code>。順序不能反過來。')
.fig({ type: 'struct', id: 'neg', name: '同一個 struct dentry 的兩種狀態', fields: [
  { id: 'n1', name: 'd_name', val: '"data" / "nothing"' }, { id: 'n2', name: 'd_inode', val: '指向 inode / NULL', note: 'NULL 就是 negative', cls: 'hot' } ] })
.aside('<p>不是每個檔案系統都想留 negative dentry。ramfs 這類用 <code>simple_lookup()</code> 的，會設 <code>DCACHE_DONTCACHE</code>：名字本來就全在記憶體裡，留著只是浪費。所以在 initramfs 裡量查不到的行為，和在 ext4 上量到的不一樣。</p>', { kind: 'deep' })
.conclude('負面結果也值得快取，它和正面結果用同一個結構，差別只在 <code>d_inode</code> 是不是 <code>NULL</code>。',
  { proof: '對不存在的 <code>/mnt/a/b/c/nothing</code>：第一次 <code>open</code> 呼叫 <code>ext4_lookup</code> 一次，第二次 0 次，兩次都回 <code>ENOENT</code>。', cite: ['fs/libfs.c', 'dentry->d_flags |= DCACHE_DONTCACHE;', 75] })

.section('讓熱路徑只讀不寫', {
  goal: '許多 CPU 同時走 <code>/usr/lib</code> 時，不因為鎖和 reference count 搶同一條 cache line。',
  problem: '上面的查找要拿 <code>d_lock</code>、加 reference count。根目錄和熱門目錄每個 CPU 都要經過，這兩個寫入讓同一條 cache line 在 CPU 之間搬來搬去。查找本身只是讀，寫入只是為了讓 dentry 在比對中途不被改、用完前不被回收。' })
.p('kernel 換一種保證法：<b>不阻止別人改，事後檢查有沒有被改過</b>。整趟走訪放在 <code>rcu_read_lock()</code> 裡，保證 dentry 的記憶體不會被釋放。每個 dentry 有一個序號 <code>d_seq</code>，改名、刪除、換 inode 時會遞增。讀者記下序號，讀完欄位，再比一次：')
.code({ file: D, fn: 'struct dentry *__d_lookup_rcu(const struct dentry *parent,', title: '__d_lookup_rcu()（節錄：走訪 bucket）',
  from: 'hlist_bl_for_each_entry_rcu(dentry, node, b, d_hash) {', to: 'return dentry;',
  focus: { s: 'seq = raw_seqcount_begin(&dentry->d_seq);', p: 'if (dentry->d_parent != parent)', o: '*seqp = seq;' } })
.p('注意沒有 <code>spin_lock</code>，也沒有 <code>count++</code>。回傳 dentry 的同時回傳序號。呼叫端用完資料後，必須用 <code>read_seqcount_retry()</code> 驗證序號。')
.p('這叫 <b>RCU-walk</b>。上一節那種拿鎖加 count 的叫 <b>ref-walk</b>。')
.fig({ type: 'table', id: 't2', title: '兩種走法', cols: ['', 'RCU-walk', 'ref-walk'], rows: [
  { cells: ['保護記憶體', '<code>rcu_read_lock()</code>', 'reference count'] },
  { cells: ['比對時的改名', '<code>d_seq</code> 重讀比對', '拿 <code>d_lock</code> 比對'] },
  { cells: ['寫共享資料', '不寫', '寫 <code>d_lockref</code>'] },
  { cells: ['可以睡眠', '不可以', '可以'] } ] })
.p('ref-walk 放掉 <code>d_lock</code> 之後，手上的 reference 擋不住改名。要讀穩定的名字，拿 <code>d_lock</code> 或用 <code>take_dentry_name_snapshot()</code>。要擋住某目錄裡的改名，拿父目錄的 <code>i_rwsem</code>。')
.aside('<p><code>d_seq</code> 保護的是單一 dentry 的父子關係和名字。走到 <code>..</code> 這類情況要靠全域的 <code>rename_lock</code>、掛載點靠 <code>mount_lock</code>。<code>path_init()</code> 一開始就記下這兩個序號。<code>Documentation/filesystems/path-lookup.rst</code> 有完整推導。</p>', { kind: 'deep' })
.conclude('<b>手法：讀多寫少的結構，用「RCU 保命、序號驗證」取代鎖和 reference count。</b>',
  { proof: '開已快取的檔案時，整趟只有最後一次 <code>try_to_unlazy</code>（把結果轉成有 reference 的），中間沒有任何一次。', cite: [N, 'nd->r_seq = __read_seqcount_begin(&rename_lock.seqcount);'] })

.section('無法保證時換一套走法，而不是重來一遍', {
  goal: 'RCU-walk 碰到做不到的事時，把已經走好的部分保留下來。',
  problem: 'RCU-walk 不能睡眠。快取沒命中要讀磁碟、<code>d_revalidate</code> 要問網路檔案系統、走到終點要把結果交給呼叫端，全都需要 reference。整條路徑從頭用 ref-walk 走一次會浪費前面的工作。' })
.p('<code>try_to_unlazy()</code> 把目前位置「合法化」：替手上的 (mount, dentry) 加 reference，然後檢查序號。加不到或序號變了就放棄：')
.code({ file: N, fn: 'static bool try_to_unlazy(struct nameidata *nd)',
  focus: { p: 'struct dentry *parent = nd->path.dentry;', leg: 'if (unlikely(!legitimize_path(nd, &nd->path, nd->seq)))', leave: 'leave_rcu(nd);' } })
.code({ file: N, fn: 'static bool __legitimize_path(struct path *path, unsigned seq, unsigned mseq)',
  focus: { m: 'int res = __legitimize_mnt(path->mnt, mseq);', ref: 'if (unlikely(!lockref_get_not_dead(&path->dentry->d_lockref))) {', chk: 'return !read_seqcount_retry(&path->dentry->d_seq, seq);' } })
.p('順序是「先拿 reference，再比序號」。反過來的話，比完和拿之間還可以被改掉。<code>lockref_get_not_dead()</code> 拒絕已經開始回收的 dentry。')
.p('這個「換軌」失敗時，函式回 <code>-ECHILD</code>。最外層收到它，整條路徑用 ref-walk 重走一次：')
.code({ file: N, fn: 'struct file *do_file_open(int dfd, struct filename *pathname,', focus: { a: 'filp = path_openat(&nd, op, flags | LOOKUP_RCU);', b: 'filp = path_openat(&nd, op, flags);', c: 'filp = path_openat(&nd, op, flags | LOOKUP_REVAL);' } })
.p('三次嘗試逐步放寬：先 RCU-walk，再 ref-walk，最後 <code>LOOKUP_REVAL</code>（網路檔案系統的資料過期時，全部重新驗證）。')
.fig({ type: 'flow', id: 'fb', title: '退路有兩層', nodes: [
  { id: 'r', label: 'RCU-walk', sub: '不寫共享資料', kind: 'code', col: 1, row: 1 },
  { id: 'u', label: 'try_to_unlazy', sub: '目前位置加 reference', kind: 'note', col: 2, row: 1 },
  { id: 'f', label: 'ref-walk', sub: '從目前位置繼續', kind: 'code', col: 3, row: 1 },
  { id: 'e', label: '-ECHILD', sub: '整條重走 ref-walk', kind: 'bad', col: 2, row: 2 } ],
 edges: [ { from: 'r', to: 'u', kind: 'pass' }, { from: 'u', to: 'f', kind: 'pass', label: '成功' }, { from: 'u', to: 'e', kind: 'drop', label: '失敗' } ] })
.conclude('<b>手法：快路徑寫成「樂觀、可放棄」，放棄時分兩級：就地升級，或整個重做。</b>',
  { proof: '清掉快取後第一次開檔，trace 裡有 <code>try_to_unlazy &lt;- lookup_fast</code> 一次，之後三次 <code>lookup_slow</code> 不再嘗試 RCU。', cite: [N, 'return ERR_PTR(-ECHILD);', 1868] })

.section('快取沒有時讓同名查找只做一次', {
  goal: '兩個 task 同時查同一個不在快取的名字，檔案系統只被問一次。',
  problem: '快取沒命中要呼叫 <code>i_op->lookup</code>，可能睡很久。同時，別人可能正在查同一個名字。兩邊各自讀磁碟、各自建一個 dentry，就會有兩個物件代表同一個名字。' })
.code({ file: N, fn: 'static struct dentry *__lookup_slow(const struct qstr *name,', focus: {
    dead: 'if (unlikely(IS_DEADDIR(inode)))', al: 'dentry = d_alloc_parallel(dir, name);', in: 'if (unlikely(!d_in_lookup(dentry))) {', lk: 'old = inode->i_op->lookup(inode, dentry, flags);', done: 'd_lookup_done(dentry);' } })
.p('<code>d_alloc_parallel()</code> 先掛一個標記「查找中」（<code>d_in_lookup</code>）的 dentry。第一個來的呼叫 <code>->lookup</code>，之後來的看到標記就等它完成。')
.p('呼叫端用目錄 inode 的 <code>i_rwsem</code> 保護：')
.code({ file: N, fn: 'static noinline struct dentry *lookup_slow(const struct qstr *name,', focus: { l: 'inode_lock_shared(inode);', c: 'res = __lookup_slow(name, dir, flags | LOOKUP_SHARED);' } })
.p('查找用<b>共享</b>模式，多個不同名字可以同時查；建立和刪除拿<b>獨占</b>模式，所以查找期間，經由 VFS 的建立和刪除不會插進來（網路檔案系統的遠端修改不受它管）。寫檔案系統的 <code>->lookup</code> 時要假設：同一個目錄可能同時有多個 <code>lookup</code> 在跑。')
.fig({ type: 'chain', id: 'slow', items: [
  { id: 's1', fn: 'lookup_slow()', depth: 0, note: 'i_rwsem 共享' }, { id: 's2', fn: 'd_alloc_parallel()', depth: 1, note: '掛「查找中」的 dentry' }, { id: 's3', fn: 'i_op->lookup() = ext4_lookup()', depth: 1, cls: 'hot', note: '讀目錄區塊' }, { id: 's4', fn: 'd_lookup_done()', depth: 1, note: '喚醒等的人' } ] })
.aside('<p><code>->lookup</code> 通常用 <code>d_splice_alias()</code> 回傳結果，它可能回傳另一個已存在的 dentry（例如 NFS 匯出時的目錄），所以上面要處理 <code>old</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：先放一個「處理中」的佔位物件，讓後來者等它，而不是拿一把大鎖擋所有人。</b>',
  { proof: '清快取後第一次開 <code>/mnt/a/b/c/data</code>：<code>ext4_lookup</code> 4 次（<code>a</code>、<code>b</code>、<code>c</code>、<code>data</code>），<code>mnt</code> 是掛載點，本來就在快取裡。' })

.verify('<p><code>apps/ch14-lab</code> 用小程式 <code>onelookup</code> 只追一次 <code>open()</code>（<code>函式 &lt;- 呼叫者</code>）：</p><pre>cold:  lookup_fast &lt;-link_path_walk        # mnt 命中（RCU-walk）\n       lookup_fast &lt;-link_path_walk        # a 沒中\n       try_to_unlazy &lt;-lookup_fast         # 換軌到 ref-walk\n       lookup_slow &lt;-link_path_walk\n       ext4_lookup &lt;-__lookup_slow         # b、c 同樣各一次\n       lookup_fast &lt;-path_openat           # 最後一個成分\n       ext4_lookup &lt;-lookup_open\nwarm:  lookup_fast x4（link_path_walk）+ 1（path_openat）\n       try_to_unlazy &lt;-complete_walk       # 走到底才拿 reference</pre><p>對照目標：快路徑全程沒寫任何共享資料，直到最後一步要交出結果。</p>')
.next('拿到 dentry 之後就能開檔。下回跟著 <code>read()</code> 走進 page cache，看資料不在的時候誰去磁碟拿。')
.emit();
