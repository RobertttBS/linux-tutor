'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const FM = 'mm/filemap.c', RA = 'mm/readahead.c', E = 'fs/ext4/readpage.c';

P.chapter({ series: __dirname + '/series.json', n: 3 })
.recall('路徑走完得到 dentry，<code>do_dentry_open()</code> 抄好函式表。回 1 看到 ext4 的 <code>read_iter</code> 把緩衝讀取交給 <code>generic_file_read_iter()</code>。這回看它怎麼拿資料。')

.section('讓開檔失敗時不留下半成品', {
  goal: '別的 thread 能用這個 fd 的那一刻，背後的 <code>struct file</code> 已經完整可用。',
  problem: '開檔有很多失敗點：路徑不存在、沒權限、driver 的 <code>open</code> 回錯。如果太早把 <code>file</code> 放進 fd table，別的 thread 會看到開到一半的物件。' })
.p('順序是三步：先保留一個 fd 編號，再開檔，最後才把 <code>file</code> 放進 fd table。系統呼叫的尾端把三步包成一行：')
.code({ file: 'fs/open.c', fn: 'static int do_sys_openat2(int dfd, const char __user *filename,', focus: { b: 'int err = build_open_flags(how, &op);', fd: 'return FD_ADD(how->flags, do_file_open(dfd, name, &op));' } })
.p('<code>FD_ADD()</code> 是巨集。第二個參數 <code>do_file_open()</code> 只在拿到 fd 編號後才執行：')
.code({ file: 'include/linux/file.h', fn: '#define __FD_PREPARE(_guard, _fdf, _fd_flags, _file_owned)', end: 'const struct fd_prepare *const _fdf = &_guard', title: '__FD_PREPARE()（節錄）',
  focus: { fd: 'int __fd = get_unused_fd_flags(_fd_flags);', op: '__fd_prepare(__fd, __fd < 0 ? NULL : (_file_owned));' } })
.p('<code>get_unused_fd_flags()</code> 只佔住編號，這時用這個編號查不到任何 <code>file</code>。開檔成功後 <code>fd_publish()</code> 呼叫 <code>fd_install()</code>，別人才看得到。開檔失敗時 <code>put_unused_fd()</code> 把編號還回去。編號用完時回傳錯誤，根本不會開檔。')
.p('<code>path_openat()</code> 在走路徑之前先配好空的 <code>struct file</code>，走完才呼叫 <code>do_open()</code>。失敗時用 <code>fput_close()</code> 丟掉：')
.code({ file: 'fs/namei.c', fn: 'static struct file *path_openat(struct nameidata *nd,', from: 'file = alloc_empty_file(op->open_flag, current_cred());', to: 'terminate_walk(nd);', title: 'path_openat()（節錄：主要路徑）',
  focus: { a: 'file = alloc_empty_file(op->open_flag, current_cred());', w: 'while (!(error = link_path_walk(s, nd)) &&', o: 'error = do_open(nd, file, op);' } })
.p('<code>while</code> 迴圈是 symlink：<code>open_last_lookups()</code> 遇到 symlink 回傳新字串，再走一次。')
.fig({ type: 'chain', id: 'oc', items: [ { id: 'a', fn: 'openat()', depth: 0 }, { id: 'n', fn: 'get_unused_fd_flags()', depth: 1, note: '只保留編號' }, { id: 'b', fn: 'do_file_open()', depth: 1, note: 'RCU → ref → REVAL' }, { id: 'c', fn: 'path_openat()', depth: 2 }, { id: 'd', fn: 'link_path_walk()', depth: 3 }, { id: 'e', fn: 'do_open() → vfs_open() → do_dentry_open()', depth: 3, cls: 'hot' }, { id: 'f', fn: 'fd_install()', depth: 1, note: '最後才讓 fd 可見' } ] })
.conclude('<b>手法：先把物件組完整，最後一步才讓別人看得到。</b>',
  { proof: '<code>FD_ADD()</code> 的展開順序是 <code>get_unused_fd_flags()</code>、<code>do_file_open()</code>、<code>fd_install()</code>；開不存在的檔回 <code>ENOENT</code>（實驗裡 <code>nothing</code> 兩次都是）。', cite: ['fs/namei.c', 'fput_close(file);'] })

.section('讓已經讀過的資料只做複製', {
  goal: '第二次讀同一段，不發任何 I/O。',
  problem: '磁碟比記憶體慢很多個量級。課本的做法是「buffer cache」。需要決定快取的鍵是什麼、誰負責填。' })
.p('Linux 的 page cache 以（inode 的 <code>address_space</code>, 頁索引）為鍵，裡面存 <b>folio</b>（一個或多個連續 page）。<code>filemap_read()</code> 是一個迴圈：拿到一批 folio、複製到使用者空間、更新位置：')
.code({ file: FM, fn: 'ssize_t filemap_read(struct kiocb *iocb, struct iov_iter *iter,', from: 'error = filemap_get_pages(iocb, iter->count, &fbatch, false);', to: 'copied = copy_folio_to_iter(folio, offset, bytes, iter);', title: 'filemap_read()（節錄：迴圈前半）', skip: [['if (unlikely(iocb->ki_pos >= isize))', 'folio_mark_accessed(fbatch.folios[0]);'], ['if (end_offset < folio_pos(folio))', 'flush_dcache_folio(folio);']],
  focus: { g: 'error = filemap_get_pages(iocb, iter->count, &fbatch, false);', size: 'isize = i_size_read(inode);', c: 'copied = copy_folio_to_iter(folio, offset, bytes, iter);' } })
.p('<code>i_size</code> 的檢查放在<b>拿到 uptodate 的頁之後</b>。原始碼註解解釋：這樣算出的長度才不會把超過檔尾、只是補零的部分複製出去。')
.p('找頁的部分在 <code>filemap_get_pages()</code>：')
.code({ file: FM, fn: 'static int filemap_get_pages(struct kiocb *iocb, size_t count,', from: 'filemap_get_read_batch(mapping, index, last_index - 1, fbatch);', to: 'err = filemap_create_folio(iocb, fbatch);', title: 'filemap_get_pages()（節錄：查找段）',
  focus: { hit: 'filemap_get_read_batch(mapping, index, last_index - 1, fbatch);', miss: 'page_cache_sync_ra(&ractl, last_index - index);', alt: 'err = filemap_create_folio(iocb, fbatch);' } })
.p('三段式：先查 cache；沒中就發起預讀再查一次；還是沒有（例如記憶體不足）才自己配一頁。')
.fig({ type: 'flow', id: 'pc', title: '命中和沒命中', nodes: [
  { id: 'r', label: 'filemap_get_read_batch', sub: '查 cache', kind: 'code', col: 1, row: 1 },
  { id: 'h', label: '命中', sub: '複製到 user', kind: 'ok', col: 2, row: 1 },
  { id: 'm', label: 'page_cache_sync_ra', sub: '配頁、發 I/O', kind: 'code', col: 1, row: 2 },
  { id: 'w', label: '等 uptodate', sub: 'folio lock', kind: 'note', col: 2, row: 2 } ],
 edges: [ { from: 'r', to: 'h', kind: 'pass' }, { from: 'r', to: 'm', kind: 'drop', label: '沒有' }, { from: 'm', to: 'w', kind: 'pass' } ] })
.conclude('緩衝 <code>read</code> 的資料一律從 page cache 複製；cache 沒有時才向檔案系統要資料。',
  { proof: '暖讀：<code>filemap_read=257</code>，<code>ext4_readahead=0</code>，<code>submit_bio=0</code>。', cite: [FM, 'filemap_get_read_batch(mapping, index, last_index - 1, fbatch);', 2737] })

.section('把很多小讀取併成幾個大讀取', {
  goal: '用 4 KiB 一段一段讀 1 MiB，資料部分只需要幾次 I/O。',
  problem: '應用程式常用小緩衝區循序讀。每次缺頁只讀一頁的話，磁碟被問 256 次。kernel 看得出這是循序讀取，可以先讀後面的。' })
.p('<b>readahead</b>（預讀）依存取模式決定這次要多讀多少。第一次從檔頭讀，大小由 <code>get_init_ra_size()</code> 決定；之後每次視窗加倍（或乘 4），直到上限：')
.code({ file: RA, fn: 'static unsigned long get_init_ra_size(unsigned long size, unsigned long max)' })
.code({ file: RA, fn: 'static unsigned long get_next_ra_size(struct file_ra_state *ra,' })
.p('預讀進來的某一頁會標上 <code>PG_readahead</code>。之後讀到它時，<code>filemap_get_pages()</code> 就在還沒缺頁前先發下一輪：')
.code({ file: FM, fn: 'static int filemap_get_pages(struct kiocb *iocb, size_t count,', from: 'if (folio_test_readahead(folio)) {', to: 'goto err;', title: 'filemap_get_pages()（節錄：觸發下一輪）', focus: { t: 'if (folio_test_readahead(folio)) {', a: 'err = filemap_readahead(iocb, filp, mapping, folio, last_index);' } })
.fig({ type: 'memory', id: 'ra', title: '1 MiB 檔案的 4 個資料請求（寬度比例）', regions: [
  { id: 'w1', label: '16 KiB', w: 2, cls: 'hot' }, { id: 'w2', label: '64 KiB', w: 3, cls: 'data' }, { id: 'w3', label: '240 KiB', w: 8, cls: 'data' }, { id: 'w4', label: '704 KiB', w: 14, cls: 'data' } ],
  caption: '寬度有下限，只表示大小順序。' })
.p('送出時，<code>read_pages()</code> 用 <code>blk_start_plug()</code> 把整批請求攢起來，回 4 再看：')
.code({ file: RA, fn: 'static void read_pages(struct readahead_control *rac)', from: 'blk_start_plug(&plug);', to: 'blk_finish_plug(&plug);',
  focus: { p: 'blk_start_plug(&plug);', ra: 'aops->readahead(rac);', f: 'blk_finish_plug(&plug);' } })
.conclude('<b>手法：依歷史行為猜下一步，用一個標記頁讓下一輪在用到之前就開始。</b>',
  { proof: '冷讀 1 MiB：<code>page_cache_sync_ra=1</code>、<code>ext4_readahead=4</code>，資料 bio 是 32、128、480、1408 個 sector（16、64、240、704 KiB）。', cite: [RA, 'void page_cache_sync_ra(struct readahead_control *ractl,'] })

.section('讓檔案系統把檔案位移換成磁碟位置', {
  goal: '每個 folio 都知道要從裝置的哪個 sector 讀。',
  problem: 'page cache 只認識檔案內的索引。磁碟只認識 sector。中間的對應是檔案系統的知識，而且檔案在磁碟上可能不連續。' })
.p('這次量到的 inode 走 <code>ext4_readahead()</code>，它呼叫 <code>ext4_mpage_readpages()</code>（走 iomap 的 inode 用另一條路）。它用 <code>ext4_map_blocks()</code> 把邏輯區塊換成實體區塊，能接在上一個 <code>bio</code> 後面就接，不能就送出舊的、開新的：')
.code({ file: E, fn: 'static int ext4_mpage_readpages(struct inode *inode, struct fsverity_info *vi,', from: 'if (bio && (last_block_in_bio != first_block - 1 ||', to: 'goto submit_and_realloc;', title: 'ext4_mpage_readpages()（節錄：組 bio）',
  focus: { c: 'if (bio && (last_block_in_bio != first_block - 1 ||', al: 'bio = bio_alloc(bdev, bio_max_segs(nr_pages),', sec: 'bio->bi_iter.bi_sector = first_block << (blkbits - 9);', end: 'bio->bi_end_io = mpage_end_io;', ra: 'bio->bi_opf |= REQ_RAHEAD;', add: 'if (!bio_add_folio(bio, folio, length, 0))' } })
.p('四件事寫在 <code>bio</code> 裡：裝置、起始 sector、記憶體（folio）、完成後叫誰（<code>bi_end_io</code>）。<code>REQ_RAHEAD</code> 告訴下層這是預讀，資源不夠時可以放棄。')
.fig({ type: 'struct', id: 'b', name: '這時的一個 bio', fields: [ { id: 'x', name: 'bi_bdev', val: 'vda' }, { id: 'y', name: 'bi_iter.bi_sector', val: '2050', note: '第一個區塊 << 1', cls: 'hot' }, { id: 'z', name: 'bi_opf', val: 'REQ_OP_READ | REQ_RAHEAD' }, { id: 'w', name: 'bi_end_io', val: 'mpage_end_io', cls: 'hot' } ] })
.aside('<p>ext2/3 格式的檔案不用 extent，用間接區塊。讀資料前要先讀間接區塊，這些小讀取在 trace 裡是 <code>R 548 + 2</code> 這種（1 KiB）。所以檔案的資料 bio 會在區塊邊界斷開。</p>', { kind: 'deep' })
.conclude('檔案系統的主要工作是「位移到 sector 的對應」，其餘交給 page cache 和 block 層。',
  { proof: 'trace 第一個資料 bio 是 <code>RA 2050 + 32</code>，<code>RA</code> 就是讀取加 <code>REQ_RAHEAD</code>。' })

.section('讓等資料的人睡著，完成時一次叫醒', {
  goal: 'I/O 還在路上時不忙等，完成後所有等同一頁的人都被喚醒。',
  problem: '頁已經在 cache 裡，但內容還沒到。可能有好幾個 task 同時要它。' })
.p('預讀配頁時把 folio <b>鎖住</b>。讀者看到沒 uptodate 的頁，就在鎖上睡覺：')
.code({ file: FM, fn: 'static int filemap_update_page(struct kiocb *iocb,', from: 'if (!folio_trylock(folio)) {', to: 'return AOP_TRUNCATED_PAGE;', title: 'filemap_update_page()（節錄：等鎖）', focus: { t: 'if (!folio_trylock(folio)) {', nw: 'if (iocb->ki_flags & (IOCB_NOWAIT | IOCB_NOIO))', w: 'folio_put_wait_locked(folio, TASK_KILLABLE);' } })
.p('睡之前放掉 reference，醒來後回傳 <code>AOP_TRUNCATED_PAGE</code> 讓呼叫端重新查 cache：睡著期間這頁可能已經被移除。')
.p('I/O 完成時，<code>bi_end_io</code> 被呼叫：')
.code({ file: E, fn: 'static void __read_end_io(struct bio *bio)', focus: { e: 'folio_end_read(fi.folio, bio->bi_status == 0);', put: 'bio_put(bio);' } })
.code({ file: FM, fn: 'void folio_end_read(struct folio *folio, bool success)', focus: { u: 'mask |= 1 << PG_uptodate;', w: 'folio_wake_bit(folio, PG_locked);' } })
.p('一次原子操作同時設 uptodate、清 locked，再喚醒等待者。出錯時不設 uptodate，讀者看到後回錯誤。')
.fig({ type: 'flow', id: 'done', title: '誰鎖、誰開', nodes: [
  { id: 'l', label: '預讀配頁', sub: 'folio 上鎖', kind: 'code', col: 1, row: 1 }, { id: 's', label: '讀者', sub: '睡在 PG_locked', kind: 'note', col: 2, row: 1 },
  { id: 'd', label: '裝置完成', sub: '中斷', kind: 'hw', col: 1, row: 2 }, { id: 'e', label: 'folio_end_read', sub: 'uptodate + 解鎖 + 喚醒', kind: 'code', col: 2, row: 2 } ],
 edges: [ { from: 'l', to: 'd', kind: 'data', label: 'bio' }, { from: 'd', to: 'e', kind: 'call' }, { from: 'e', to: 's', kind: 'pass', label: '喚醒' } ] })
.conclude('<b>手法：用物件自己的一個鎖位元表示「內容還沒到」，完成者解鎖即通知。</b>',
  { proof: '<code>filemap_read</code> 在暖讀和冷讀都呼叫 257 次（256 次資料加 1 次檔尾），差別只在有沒有 <code>ext4_readahead</code> 和 <code>submit_bio</code>。', cite: [FM, 'folio_put_wait_locked(folio, TASK_KILLABLE);'] })

.section('讓讀取在出錯和並發截斷時仍然正確', {
  goal: '讀到一半出錯時，呼叫端拿到已經讀到的部分；檔案同時被截斷時，不把舊內容重新放回 cache。',
  problem: '課本的 read 只有成功和失敗。實際上，1 MiB 的讀取可能前半成功、後半壞軌。另一個 CPU 也可能正在 <code>truncate</code> 或打洞，把你剛要載入的區塊收回。' })
.p('<code>filemap_read()</code> 的回傳值先看有沒有讀到東西：')
.code({ file: FM, fn: 'ssize_t filemap_read(struct kiocb *iocb, struct iov_iter *iter,', from: 'file_accessed(filp);', to: 'return already_read ? already_read : error;', title: 'filemap_read()（節錄：結尾）',
  focus: { r: 'return already_read ? already_read : error;', ra: 'ra->prev_pos = last_pos;' } })
.p('有讀到任何位元組就回傳長度，錯誤留到下一次 <code>read</code> 再出現。所以呼叫端看到比要求短的回傳值，不能當成檔尾。')
.p('同步讀單一 folio 的錯誤路徑在 <code>filemap_read_folio()</code>：')
.code({ file: FM, fn: 'static int filemap_read_folio(struct file *file, filler_t filler,', focus: { f: 'error = filler(file, folio);', w: 'error = folio_wait_locked_killable(folio);', u: 'if (folio_test_uptodate(folio))', s: 'shrink_readahead_size_eio(&file->f_ra);', e: 'return -EIO;' } })
.p('沒有 uptodate 就是失敗。順手把預讀視窗縮小：裝置有壞塊時，大視窗會讓一個壞塊拖垮一大段。')
.p('改檔案系統時要守兩條文件寫明的規則。第一，<code>->read_folio</code> 收到的 folio 是鎖住的，不管成功或失敗都要解鎖；漏掉解鎖，讀者會永遠睡著。第二，截斷或打洞之前要<b>獨占</b>拿 <code>mapping->invalidate_lock</code>；從磁碟載入頁的一方拿共享模式。')
.fig({ type: 'table', id: 'lk', title: '誰拿 invalidate_lock', cols: ['動作', '模式', '擋住什麼'], rows: [
  { cells: ['read、fault、readahead 載入頁', '共享', '不讓截斷在載入中途收回區塊'] },
  { cells: ['truncate、hole punch', '獨占', '不讓舊的磁碟內容被重新載入'] } ] })
.conclude('<b>手法：部分成功就回報部分成功；「填 cache」和「作廢 cache」用一把讀寫鎖分開。</b>',
  { proof: '原始碼層面的規則；這個實驗沒有注入 I/O 錯誤。未確認：用 <code>fail_make_request</code>（需要 <code>CONFIG_FAIL_MAKE_REQUEST</code>）注入後觀察 <code>read</code> 的回傳值。', cite: [['Documentation/filesystems/locking.rst', 'invalidate_lock before invalidating page cache in truncate / hole punch'], ['Documentation/filesystems/vfs.rst', 'once the read has completed, whether it was successful or not.']] })

.verify('<p><code>apps/ch14-lab</code> 用 ftrace 數一次 <code>dd bs=4k</code>（1 MiB）呼叫各函式幾次：</p><pre>ch14 read-cold: filemap_read=257 page_cache_sync_ra=1 ext4_read_folio=0 ext4_readahead=4 submit_bio=46 blk_mq_submit_bio=46 virtio_queue_rq=6\nch14 read-warm: filemap_read=257 page_cache_sync_ra=0 ext4_read_folio=0 ext4_readahead=0 submit_bio=0 blk_mq_submit_bio=0 virtio_queue_rq=0</pre><p>對照目標：暖讀只做複製。冷讀由 1 次同步預讀起頭，後面 3 次由 <code>PG_readahead</code> 觸發。46 個 <code>bio</code> 裡只有 4 個是檔案資料，其他是檔案系統讀自己的 metadata。</p>')
.next('<code>ext4</code> 送出 46 個 <code>bio</code>，裝置收到的請求卻少很多。下回看 block 層怎麼處理 <code>bio</code>。')
.emit();
