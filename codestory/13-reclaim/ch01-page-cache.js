'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const FM = 'mm/filemap.c';

P.chapter({ series: __dirname + '/series.json', n: 1 })

.section('用檔案和頁號當鑰匙', {
  goal: '知道「某個檔案的第 n 頁」在記憶體裡要去哪裡找。',
  problem: '課本講的磁碟快取常以磁碟區塊號碼當鍵。可是 <code>read()</code> 和 <code>mmap()</code> 手上拿的是「檔案 + 偏移」。每次查找都先問檔案系統「這個偏移在哪個區塊」，命中快取也要付這筆錢。' })
.p('Linux 把快取掛在<b>檔案</b>上。每個 inode 帶一個 <code>struct address_space</code>。它裡面最重要的是一個 XArray（Ch2 第 4 回），索引是檔案裡的頁號。')
.code({ file: 'include/linux/fs.h', fn: 'struct address_space {', focus: {
    host: { has: 'struct inode		*host;', refs: ['as-host'] },
    pages: { has: 'struct xarray		i_pages;', refs: ['as-pages'] },
    inv: { has: 'struct rw_semaphore	invalidate_lock;', refs: ['as-lock'] },
    nr: { has: 'unsigned long		nrpages;', refs: ['as-nr'] },
    ops: { has: 'const struct address_space_operations *a_ops;', refs: ['as-ops'] } } })
.p(`這幾行就是整個機制的骨架：${r('as-host', '<code>host</code>')} 指回 inode；${r('as-pages', '<code>i_pages</code>')} 是頁號到內容的對照；${r('as-nr', '<code>nrpages</code>')} 是目前快取了幾頁；${r('as-ops', '<code>a_ops</code>')} 是檔案系統填的回呼表，「怎麼把磁碟內容讀進來、怎麼寫回去」都從這裡進去。`)
.p('XArray 的每一格有三種可能。空的，表示沒快取。指向一個 <code>folio</code>（一頁或一組連續的頁，Ch11），表示內容在記憶體。第三種是一個<b>不是指標的整數</b>，叫 shadow entry：這頁被回收過，格子裡留了一點紀錄（第 4 回）。')
.fig({ type: 'struct', id: 'as', structs: [
    { name: 'struct address_space（inode 一份）', fields: [
      { id: 'as-host', name: 'host', val: 'inode' },
      { id: 'as-pages', name: 'i_pages', val: 'XArray', cls: 'hot' },
      { id: 'as-lock', name: 'invalidate_lock', note: '擋住 truncate 和讀入打架' },
      { id: 'as-nr', name: 'nrpages' },
      { id: 'as-ops', name: 'a_ops', note: 'read_folio、readahead、writepages…' } ] },
    { name: 'i_pages 的格子（索引 = 檔案頁號）', fields: [
      { id: 'x0', name: '[0]', val: 'folio', note: '內容在記憶體', cls: 'ok' },
      { id: 'x1', name: '[1]', val: 'folio', cls: 'ok' },
      { id: 'x2', name: '[2]', val: 'shadow', note: '被回收過，只剩紀錄', cls: 'info' },
      { id: 'x3', name: '[3]', val: 'NULL', note: '沒讀過', cls: 'dim' } ] } ] })
.aside('<p>區塊裝置本身（<code>/dev/vda</code>）也是一個 inode，也有自己的 <code>address_space</code>。檔案系統讀中繼資料、開機時掃分割表，走的就是這一份。所以一塊磁碟上的資料可能分屬兩種快取：檔案內容掛在檔案的 inode，中繼資料掛在裝置的 inode。</p>', { kind: 'deep' })
.conclude('<b>手法：讓快取的鍵等於呼叫者手上已經有的東西。</b>命中時完全不必知道資料在磁碟的哪裡。',
  { proof: '<code>verify/ch13-pagecache-b1</code>（開機時掃分割表，第一個進 page cache 的 folio）：<code>S_ISBLK(host)=1 a_ops==def_blk_aops: 1</code>，插入後 <code>nrpages=1 xa_head==folio: 1</code>。只有索引 0 一個元素時，XArray 的根直接指向 folio，不配節點。' })

.section('查找不拿鎖也不會拿錯', {
  goal: '很多 CPU 同時讀同一個檔案時，查快取不排隊。',
  problem: '查到 folio 指標的下一瞬間，回收可能就把它從樹裡拿掉、把記憶體配給別人。如果查找和回收共用一把鎖，熱門檔案的每次讀取都要搶這把鎖。想想看：不拿鎖，怎麼知道拿到的還是原來那一頁？' })
.p('讀的人用 RCU 走樹（Ch10），拿到指標後做兩件事：<b>先加引用計數，再重看一次格子</b>。')
.code({ file: FM, fn: 'void *filemap_get_entry(struct address_space *mapping, pgoff_t index)', focus: {
    rcu: 'rcu_read_lock();',
    load: { has: 'folio = xas_load(&xas);', refs: ['fe-1'] },
    val: 'if (!folio || xa_is_value(folio))',
    get: { has: 'if (!folio_try_get(folio))', refs: ['fe-2'] },
    re: { has: 'if (unlikely(folio != xas_reload(&xas))) {', refs: ['fe-3'] } } })
.p('<code>folio_try_get()</code> 只在引用計數不是 0 時加 1。計數是 0 表示它正在被釋放或正被回收端「凍住」（第 3 回），這時重來。加到引用之後，這個 folio 不會被釋放了，但它<b>可能已經被移出、又被拿去裝別的東西</b>。所以 <code>xas_reload()</code> 再比一次：格子裡還是同一個指標才算數。')
.fig({ type: 'flow', id: 'fe', title: '無鎖查找的三步', nodes: [
    { id: 'fe-1', label: '讀格子', sub: 'RCU 保護樹的節點', kind: 'code', col: 0, row: 0 },
    { id: 'fe-2', label: '引用 +1', sub: '計數為 0 就重來', kind: 'code', col: 1, row: 0 },
    { id: 'fe-3', label: '再讀一次格子', sub: '變了就放掉、重來', kind: 'code', col: 2, row: 0 } ],
  edges: [ { from: 'fe-1', to: 'fe-2', kind: 'call' }, { from: 'fe-2', to: 'fe-3', kind: 'call' } ] })
.p('注意 RCU 在這裡保護的是<b>樹的節點</b>，不是 folio。folio 的記憶體可以馬上被重用，安全靠的是後面兩步。')
.aside('<p>寫 kernel 程式時的常見錯法：拿到 <code>filemap_get_entry()</code> 或 <code>filemap_get_folio()</code> 的結果就直接用。回傳的 folio 有引用，但<b>沒有上鎖</b>。它可能正在被 truncate：要改內容或相信 <code>folio-&gt;mapping</code>，先 <code>folio_lock()</code>，再檢查 <code>folio-&gt;mapping == mapping</code>。用完 <code>folio_put()</code>。</p>', { kind: 'warn' })
.conclude('<b>手法：先樂觀地拿引用，再驗證一次。</b>寫的一方照常拿鎖，讀的一方只多一次比較。',
  { proof: '實驗 <code>cache</code>：同一個 80 MiB 的檔案讀第二次，<code>pgpgin +0 KiB</code>。（這個數字證明命中快取。它不證明「沒拿鎖」，那要看上面的原始碼。）', cite: [FM, 'if (unlikely(folio != xas_reload(&xas))) {'] })

.section('插入時順手處理撞車和舊紀錄', {
  goal: '兩個行程同時讀同一頁時，只有一份內容進快取。',
  problem: '查找沒鎖，所以兩邊可能都查到「沒有」，都去配一個 folio，都想插進同一格。另外，那一格可能放著上次回收留下的 shadow，不能直接蓋掉就忘了。' })
.p('插入在 XArray 自己的鎖裡做。鎖內先看撞到什麼：')
.code({ file: FM, title: '__filemap_add_folio()（節錄：插入迴圈）', fn: 'noinline int __filemap_add_folio(struct address_space *mapping,', from: 'for (;;) {', to: 'mapping->nrpages += nr;', skip: [['if (old) {', 'xas_reset(&xas);']],
  focus: {
    lock: 'xas_lock_irq(&xas);',
    conf: 'xas_for_each_conflict(&xas, entry) {',
    real: 'if (!xa_is_value(entry)) {',
    exist: 'xas_set_err(&xas, -EEXIST);',
    store: 'xas_store(&xas, folio);' } })
.p('撞到真的 folio 就回 <code>-EEXIST</code>：別人先到了。撞到的是 shadow（<code>xa_is_value</code>）就記下來、照樣蓋過去。略過的那段處理「舊的是一個大範圍的 shadow」，要先切小。')
.p('<code>__filemap_get_folio()</code> 拿到 <code>-EEXIST</code> 時跳回去重新查找，用贏家的那一份，自己配的丟掉。包在外面的 <code>filemap_add_folio()</code> 做三件事：記帳、上鎖、看 shadow。')
.code({ file: FM, fn: 'int filemap_add_folio(struct address_space *mapping, struct folio *folio,', focus: {
    charge: 'ret = mem_cgroup_charge(folio, NULL, gfp);',
    lock: '__folio_set_locked(folio);',
    ref: 'if (!(gfp & __GFP_WRITE) && shadow)',
    wr: 'workingset_refault(folio, shadow);',
    lru: 'folio_add_lru(folio);' } })
.p('<b>folio 進樹時就是鎖住的</b>，內容還沒讀好。別人查到它，看到 uptodate 旗標沒設，就在 folio 鎖上睡覺，等讀入完成。所以同一頁的 I/O 只會發一次。')
.p('兩個伏筆。<code>mem_cgroup_charge()</code> 把這頁算在某個 cgroup 頭上，超過上限時回收就在這裡發生（第 3 回）。<code>folio_add_lru()</code> 把它掛上回收用的串列（第 4 回）。')
.aside('<p><code>__GFP_WRITE</code> 表示這頁馬上要被整段覆寫，這時不算 refault。原始碼註解寫的理由：為了即將被蓋掉的資料去擠掉別人的常用資料，是浪費記憶體。</p>', { kind: 'deep', })
.conclude('<b>不變量：一個 (mapping, index) 同時只有一個 folio；內容沒好之前 folio 保持鎖住。</b>改 page cache 的程式不能打破這兩條。',
  { proof: '實驗 <code>cache</code>：<code>drop_caches</code> 後 <code>cache=0</code>；讀完 80 MiB 後 <code>cache=20480</code> 頁，剛好 80 MiB，沒有重複的份。', cite: [FM, 'WARN_ON_ONCE(folio_test_active(folio));'] })

.section('讀一個位元組時多讀幾頁', {
  goal: 'read() 從快取拿到資料；不在快取時，順便把接下來可能要的也讀進來。',
  problem: '磁碟一次 I/O 的固定成本遠高於多傳幾頁。可是核心不知道你接下來要讀哪裡，猜錯就是浪費記憶體和頻寬。' })
.p('<code>read()</code> 到了 <code>filemap_read()</code>。它用迴圈做兩件事：拿一批 folio，複製到使用者緩衝區。拿 folio 的部分是：')
.code({ file: FM, title: 'filemap_get_pages()（節錄）', fn: 'static int filemap_get_pages(struct kiocb *iocb, size_t count,', from: 'filemap_get_read_batch(mapping, index, last_index - 1, fbatch);', to: 'trace_mm_filemap_get_pages(mapping, index, last_index - 1);',
  focus: {
    hit: 'filemap_get_read_batch(mapping, index, last_index - 1, fbatch);',
    sync: 'page_cache_sync_ra(&ractl, last_index - index);',
    make: 'err = filemap_create_folio(iocb, fbatch);',
    async: 'if (folio_test_readahead(folio)) {',
    upd: 'err = filemap_update_page(iocb, mapping, count, folio,' } })
.p('四個分支，依序是：查到就用；一頁都沒有就做<b>同步 readahead</b>；readahead 也沒生出東西，就自己建一個 folio 讀；拿到的 folio 帶著 readahead 記號，就<b>非同步</b>先把下一段讀起來。')
.p('讀多少由 <code>struct file</code> 裡的 <code>f_ra</code> 記著。從檔頭開始或接著上次讀，視窗會逐步放大。起始大小是：')
.code({ file: 'mm/readahead.c', fn: 'static unsigned long get_init_ra_size(unsigned long size, unsigned long max)' })
.fig({ type: 'table', id: 'ra', cols: ['情況', '讀多少'], rows: [
    { cells: ['從檔頭或接續上次（順序讀）', '<code>get_init_ra_size()</code> 起跳，之後靠非同步 readahead 放大'] },
    { cells: ['中間某處，前面沒有快取過的痕跡', '只讀要求的份量，不留狀態'] },
    { cells: ['<code>posix_fadvise(POSIX_FADV_RANDOM)</code>', '只讀要求的份量'] } ] })
.p('複製完之後，<code>filemap_read()</code> 會呼叫 <code>folio_mark_accessed()</code>，告訴回收端「這頁被用過」。連續兩次讀在同一個 folio 裡只算一次（第 4 回會用到這個細節）。')
.code({ file: FM, title: 'filemap_read()（節錄：複製迴圈）', fn: 'ssize_t filemap_read(struct kiocb *iocb, struct iov_iter *iter,', from: 'if (!pos_same_folio(iocb->ki_pos, last_pos - 1,', to: 'copied = copy_folio_to_iter(folio, offset, bytes, iter);', focus: {
    same: 'if (!pos_same_folio(iocb->ki_pos, last_pos - 1,', mark: 'folio_mark_accessed(folio);', copy: 'copied = copy_folio_to_iter(folio, offset, bytes, iter);' } })
.conclude('<b>預讀是一個猜測，猜測的依據存在每個開啟的檔案上。</b>知道自己是隨機存取時，用 <code>posix_fadvise</code> 告訴它。',
  { proof: '實驗 <code>cache</code>：<code>pread</code> 1 個位元組後 <code>cache=4</code> 頁；加上 <code>POSIX_FADV_RANDOM</code> 後 <code>cache=1</code> 頁。' })

.section('讓 mmap 的缺頁共用同一份內容', {
  goal: 'mmap 一個檔案後，讀那段位址用的是 page cache 裡的同一個 folio。',
  problem: '上一章的缺頁處理到 file-backed 的 VMA 時，要拿到「這個檔案的第 n 頁」。可能要做 I/O，而這時行程正握著保護位址空間的鎖。握著它睡幾毫秒，同一行程的其他 thread 想 <code>mmap</code> 就全卡住。' })
.p('檔案系統在 <code>vm_ops-&gt;fault</code> 填的常常就是 <code>filemap_fault()</code>。它先查快取。查不到才算 <b>major fault</b>：')
.code({ file: FM, title: 'filemap_fault()（節錄：查找與建立）', fn: 'vm_fault_t filemap_fault(struct vm_fault *vmf)', from: 'folio = filemap_get_folio(mapping, index);', to: '/* Did it get truncated? */', skip: [['ret = filemap_fault_recheck_pte_none(vmf);', 'return ret;']],
  focus: {
    look: 'folio = filemap_get_folio(mapping, index);',
    async: 'fpin = do_async_mmap_readahead(vmf, folio);',
    maj: 'count_vm_event(PGMAJFAULT);',
    sync: 'fpin = do_sync_mmap_readahead(vmf);',
    create: 'FGP_CREAT|FGP_FOR_MMAP,',
    lock: 'if (!lock_folio_maybe_drop_mmap(vmf, folio, &fpin))' } })
.p('解決「握鎖睡覺」的是 <code>fpin</code>。要做 I/O 或等 folio 鎖之前，先把檔案的引用抓住（pin），<b>放掉 fault 用的鎖</b>，做完回傳 <code>VM_FAULT_RETRY</code>。上層重新查 VMA、整個 fault 再跑一次。第二次跑時資料已在快取。')
.p('鎖到 folio 之後一定要再檢查 <code>folio-&gt;mapping</code>：睡覺期間檔案可能被 truncate。還要重看檔案大小，超出就送 <code>SIGBUS</code>。')
.code({ file: FM, title: 'filemap_fault()（節錄：truncate 檢查）', fn: 'vm_fault_t filemap_fault(struct vm_fault *vmf)', from: '/* Did it get truncated? */', to: 'goto retry_find;', focus: { t: 'if (unlikely(folio->mapping != mapping)) {' } })
.p('另一個省 fault 的手段在呼叫端。讀缺頁先試 <b>fault-around</b>：把周圍已經在快取、不用 I/O 的頁一次掛上。')
.code({ file: 'mm/memory.c', title: 'do_read_fault()（節錄：前半）', fn: 'static vm_fault_t do_read_fault(struct vm_fault *vmf)', to: 'ret = __do_fault(vmf);', focus: { fa: 'if (should_fault_around(vmf)) {', map: 'ret = do_fault_around(vmf);', slow: 'ret = __do_fault(vmf);' } })
.p('一次涵蓋的大小預設是 64 KiB，也就是 16 個 4 KiB 頁。')
.fig({ type: 'table', id: 'ft', title: '實驗 fault：對 16 MiB 的映射逐頁讀一次（4096 頁）', cols: ['情境', 'majflt', 'minflt'], rows: [
    { cells: ['快取是空的', '1', '255'] },
    { cells: ['再 mmap 一次（已在快取）', '0', '256'] },
    { cells: ['快取是空的 + <code>MADV_RANDOM</code>', '4096', '0'] },
    { cells: ['已在快取 + <code>MADV_RANDOM</code>', '0', '256'] } ] })
.p('前兩列都是 256 次 fault：4096 / 16。第一列只有第一次要做 I/O，之後 readahead 已經先讀好。<code>MADV_RANDOM</code> 只關掉預讀。fault-around 仍然開著（<code>should_fault_around()</code> 不看 <code>VM_RAND_READ</code>）。第三列是 4096 次 major fault，因為周圍的頁都還不在快取，沒有東西可掛。第四列快取是熱的，又回到 256 次 minor fault。')
.aside('<p>寫入型的缺頁走另一條路。<code>MAP_PRIVATE</code> 的寫入把快取頁複製成 anon 頁（Ch12 的 COW）。<code>MAP_SHARED</code> 的寫入直接改快取頁，還要讓回寫知道它髒了（下回）。</p>', { kind: 'deep' })
.conclude('read 和 mmap 只是同一棵 XArray 的兩個入口。<b>手法：要做慢事之前先放掉大鎖，做完整個重試。</b>',
  { proof: '上表四列實測值（<code>tools/vm.sh apps/ch13-lab/run.sh b1 fault</code>）。', cite: [FM, 'return ret | VM_FAULT_RETRY;'] })

.verify('<pre>ch13 cold                   /mnt/mid   cache=0\nch13 after 1st read         /mnt/mid   cache=20480\nch13 1st read: pgpgin +81920 KiB, 2nd read: pgpgin +0 KiB\nch13 pread 1 byte: cache=4 pages\nch13 pread 1 byte, FADV_RANDOM: cache=1 pages</pre><p>對照總目標：第一次讀讓 80 MiB 全部進快取；第二次讀沒有任何磁碟讀取。<code>cache=</code> 來自 <code>cachestat(2)</code> 系統呼叫，它直接數一個檔案的 XArray 裡有幾頁、幾個髒頁、幾個 shadow。開發時查 page cache 狀態很好用。</p>')
.next('讀的問題解決了。寫比較麻煩：<code>write()</code> 只改了記憶體，磁碟上還是舊的。誰負責寫下去、什麼時候寫、寫不完怎麼辦？')
.emit();
