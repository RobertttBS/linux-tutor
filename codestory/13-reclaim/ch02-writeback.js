'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const PW = 'mm/page-writeback.c';
const FS = 'fs/fs-writeback.c';

P.chapter({ series: __dirname + '/series.json', n: 2 })

.recall('上回：檔案內容住在 <code>address_space</code> 的 XArray 裡，<code>read()</code> 和 <code>mmap</code> 共用同一份 folio。現在反過來，看寫入。')

.section('把一頁記成髒的', {
  goal: 'write() 複製完資料就回來，之後的人找得到「哪些頁還沒寫下去」。',
  problem: '寫入者只想把資料交出去，不想等磁碟。可是「這頁比磁碟新」這件事一定要記下來。機器上可能有幾百萬頁快取，寫回的人不能每次全部掃一遍找髒的。' })
.p('buffered write 的主迴圈是 <code>generic_perform_write()</code>（ext4 也走它）。每一輪：問檔案系統要一個 folio（<code>write_begin</code>）、把使用者資料複製進去、交還（<code>write_end</code>）。')
.code({ file: 'mm/filemap.c', fn: 'ssize_t generic_perform_write(struct kiocb *iocb, struct iov_iter *i)', title: 'generic_perform_write()（節錄：一輪寫入）', from: 'balance_dirty_pages_ratelimited(mapping);', to: 'status = a_ops->write_end(iocb, mapping, pos, bytes, copied,',
  skip: [['if (fatal_signal_pending(current)) {', 'break;', ], ['if (unlikely(pos > i_size_read(mapping->host)) &&', 'offset = offset_in_folio(folio, pos);']],
  focus: { th: 'balance_dirty_pages_ratelimited(mapping);', cp: 'copied = copy_folio_from_iter_atomic(folio, offset, bytes, i);', we: 'status = a_ops->write_end(iocb, mapping, pos, bytes, copied,' } })
.p('第一行是節流點，第 6 節再看。弄髒發生在 <code>write_end</code> 裡面。本回實驗的 ext4（預設 delalloc）走 <code>ext4_da_write_end()</code> → <code>block_write_end()</code> → <code>block_commit_write()</code>，對寫到的每個 buffer 呼叫 <code>mark_buffer_dirty()</code>：')
.code({ file: 'fs/buffer.c', title: 'mark_buffer_dirty()（節錄）', fn: 'void mark_buffer_dirty(struct buffer_head *bh)', from: 'if (!test_set_buffer_dirty(bh)) {', to: '__mark_inode_dirty(mapping->host, I_DIRTY_PAGES);', focus: {
    bh: 'if (!test_set_buffer_dirty(bh)) {',
    flag: { has: 'if (!folio_test_set_dirty(folio)) {', refs: ['d-flag'] },
    tree: { has: '__folio_mark_dirty(folio, mapping, 0);', refs: ['d-mark'] },
    inode: { has: '__mark_inode_dirty(mapping->host, I_DIRTY_PAGES);', refs: ['d-inode'] } } })
.p('mmap 寫入從缺頁進來。ext4 的 <code>page_mkwrite</code> 同樣經 buffer_head 弄髒。之後缺頁路徑再呼叫 <code>folio_mark_dirty()</code>，它轉到 <code>-&gt;dirty_folio</code>（ext4 最後到 <code>block_dirty_folio()</code>）。在這個設定下，那時 folio 已經是髒的，不會重做。')
.fig({ type: 'table', id: 'wpath', title: '兩條路誰先把 folio 弄髒（B1、ext4 delalloc，ftrace 實測）', cols: ['寫法', '呼叫到 __folio_mark_dirty() 的路'], rows: [
    { cells: ['<code>write()</code>', '<code>ext4_da_write_end</code> → <code>block_write_end</code> → <code>block_commit_write</code> → <code>mark_buffer_dirty</code>'] },
    { cells: ['mmap 寫，區塊已配置', '<code>ext4_page_mkwrite</code> → <code>block_page_mkwrite</code> → <code>block_commit_write</code> → <code>mark_buffer_dirty</code>'] },
    { cells: ['mmap 寫，檔案的洞', '<code>ext4_page_mkwrite</code> → <code>block_page_mkwrite</code> → <code>__block_write_begin_int</code> → <code>mark_buffer_dirty</code>'] } ] })
.p('<code>-&gt;dirty_folio</code> 是給「手上只有 folio」的人用的入口，例如拆掉一個髒 PTE 時。別的檔案系統或掛載選項走的路可能不同；要確認就像上表一樣追一次。')
.p('只有「本來乾淨、現在變髒」的那一次才做後面兩步。<code>__folio_mark_dirty()</code> 在 XArray 上打一個 mark：')
.code({ file: PW, fn: 'void __folio_mark_dirty(struct folio *folio, struct address_space *mapping,', focus: {
    lock: 'xa_lock_irqsave(&mapping->i_pages, flags);',
    race: 'if (folio->mapping) {	/* Race with truncate? */',
    acct: 'folio_account_dirtied(folio, mapping);',
    mark: { has: 'PAGECACHE_TAG_DIRTY);', refs: ['d-mark'] } } })
.fig({ type: 'flow', id: 'dirty', title: '髒這件事記在三層', nodes: [
    { id: 'd-flag', label: 'folio 的 dirty 旗標', sub: '這個 folio 要寫', kind: 'mem', col: 0, row: 0 },
    { id: 'd-mark', label: 'XArray 的 DIRTY mark', sub: '這棵樹的哪些格要寫', kind: 'mem', col: 1, row: 0 },
    { id: 'd-inode', label: 'wb 的 b_dirty 串列', sub: '哪些檔案要寫', kind: 'mem', col: 2, row: 0 } ],
  edges: [ { from: 'd-flag', to: 'd-mark', kind: 'pass' }, { from: 'd-mark', to: 'd-inode', kind: 'pass' } ] })
.p(`三層各回答一個問題。${r('d-inode', '串列')}讓寫回的人不必看乾淨的檔案。${r('d-mark', 'mark')}會往 XArray 的上層節點傳，整棵乾淨的子樹直接跳過。${r('d-flag', '旗標')}讓手上只有 folio 的人（例如回收）一看就知道。`)
.aside('<p><code>folio_account_dirtied()</code> 同時加好幾個計數器：全機的 <code>NR_FILE_DIRTY</code>、這顆裝置的 <code>WB_RECLAIMABLE</code>、目前行程的 <code>nr_dirtied</code>。後面的門檻和節流都吃這些數字。新增一條「弄髒」的路徑時漏掉記帳，節流就失效。所以使用端呼叫 <code>folio_mark_dirty()</code>，不要只自己 <code>folio_set_dirty()</code>。</p>', { kind: 'warn' })
.conclude('<b>手法：分層的「有沒有」標記。</b>每一層只回答下一層值不值得看。',
  { proof: '上表：<code>tools/vm.sh apps/ch13-lab/run.sh b1 wpath</code>。實驗 <code>dirty</code>：寫完 32 MiB 的當下 <code>cachestat</code> 回 <code>cache=8192 dirty=8192</code>，磁碟寫出量 <code>pgpgout +0 KiB</code>。' })

.section('連透過指標寫的也抓得到', {
  goal: '行程用 mmap 直接寫記憶體，核心一樣知道那頁髒了。',
  problem: 'mmap 之後的寫入是一道普通的 store 指令，不進核心。寫回清掉 dirty 之後，行程再寫同一個位址，硬體照常完成，核心完全不知道。那份新資料可能永遠不會寫下去。' })
.p('答案是借用缺頁。需要追蹤髒頁的檔案系統（ext4 是；tmpfs 不需要），共享可寫的檔案頁<b>乾淨時在 page table 裡是唯讀的</b>。第一次寫觸發缺頁，缺頁處理弄髒 folio、改成可寫。寫回之前再把它改回唯讀：')
.code({ file: PW, fn: 'bool folio_clear_dirty_for_io(struct folio *folio)', title: 'folio_clear_dirty_for_io()（節錄）', from: 'if (mapping && mapping_can_writeback(mapping)) {', to: 'if (folio_test_clear_dirty(folio)) {', focus: {
    mk: { has: 'if (folio_mkclean(folio))', refs: ['mk-2'] },
    md: 'folio_mark_dirty(folio);',
    clr: { has: 'if (folio_test_clear_dirty(folio)) {', refs: ['mk-3'] } } })
.p('<code>folio_mkclean()</code> 透過反向映射（Ch12）找到每個映射它的 PTE，改成唯讀並清掉 PTE 的 dirty 位元。如果有任何 PTE 是髒的，把這件事補記到 folio 上。然後才清 folio 的 dirty 旗標。之後的寫入一定再缺頁一次。')
.p('缺頁這一端的收尾在 <code>fault_dirty_shared_page()</code>。ext4 在它之前的 <code>page_mkwrite</code> 就弄髒了（上一節），這裡的 <code>folio_mark_dirty()</code> 是給沒有這樣做的檔案系統：')
.code({ file: 'mm/memory.c', fn: 'static vm_fault_t fault_dirty_shared_page(struct vm_fault *vmf)', title: 'fault_dirty_shared_page()（節錄）', from: 'dirtied = folio_mark_dirty(folio);', to: 'balance_dirty_pages_ratelimited(mapping);', focus: {
    d: 'dirtied = folio_mark_dirty(folio);', t: 'balance_dirty_pages_ratelimited(mapping);' } })
.p('注意最後一行：<b>mmap 寫入也要過節流點</b>。否則用 mmap 就能繞過限制。')
.fig({ type: 'flow', id: 'mk', title: '一個共享檔案頁的寫入循環', nodes: [
    { id: 'mk-1', label: '寫入缺頁', sub: '弄髒 folio、PTE 改可寫', kind: 'code', col: 0, row: 0 },
    { id: 'mk-2', label: 'folio_mkclean', sub: 'PTE 改回唯讀', kind: 'code', col: 1, row: 0 },
    { id: 'mk-3', label: '清 dirty、送 I/O', sub: '寫回進行中', kind: 'code', col: 2, row: 0 },
    { id: 'mk-4', label: '行程再寫', sub: 'PTE 唯讀，缺頁', kind: 'code', col: 1, row: 1 } ],
  edges: [ { from: 'mk-1', to: 'mk-2', kind: 'call' }, { from: 'mk-2', to: 'mk-3', kind: 'call' }, { from: 'mk-3', to: 'mk-4', kind: 'back' }, { from: 'mk-4', to: 'mk-1', kind: 'back' } ] })
.conclude('<b>手法：硬體不會通知你的事，用權限位元讓它缺頁。</b>乾淨的頁先設唯讀，第一次寫就是通知。',
  { proof: '實驗 <code>fault</code>：第一次寫之後再寫 <code>faults=0</code>；<code>msync(MS_SYNC)</code> 之後再寫 <code>faults=1</code>；接著再寫 <code>faults=0</code>。', cite: [PW, 'if (folio_mkclean(folio))'] })

.section('讓專人在背景寫', {
  goal: '沒有人呼叫 sync，髒資料也會在有限時間內寫出去。',
  problem: '要有人去做 I/O，而且不能是寫入者本人。要多久寫一次？太快，反覆改寫的同一頁被寫很多遍；太慢，斷電丟得多。' })
.p('每個儲存裝置有一個 <code>struct bdi_writeback</code>（簡稱 wb），上面掛一個 delayed work。workqueue 的 kworker 執行 <code>wb_workfn()</code>，它呼叫 <code>wb_do_writeback()</code>：')
.code({ file: FS, fn: 'static long wb_do_writeback(struct bdi_writeback *wb)', focus: {
    q: 'while ((work = get_next_work_item(wb)) != NULL) {',
    all: 'wrote += wb_check_start_all(wb);',
    old: 'wrote += wb_check_old_data_flush(wb);',
    bg: 'wrote += wb_check_background_flush(wb);' } })
.fig({ type: 'table', id: 'why', title: '寫回的幾種理由', cols: ['理由', '誰要求', '寫哪些'], rows: [
    { cells: ['work list', '<code>sync</code>、umount 等明確要求', '要求指定的範圍'] },
    { cells: ['periodic', '每 5 秒自己醒（<code>dirty_writeback_centisecs</code>）', '髒超過 30 秒的 inode（<code>dirty_expire_centisecs</code>）'] },
    { cells: ['background', '髒頁超過背景門檻', '不看年齡，寫到降回門檻下'] } ] })
.p('「髒超過 30 秒」的判斷在挑 inode 的時候做。到期的 inode 從 <code>b_dirty</code> 搬到 <code>b_io</code>：')
.code({ file: FS, fn: 'static void queue_io(struct bdi_writeback *wb, struct wb_writeback_work *work,', focus: {
    more: 'list_splice_init(&wb->b_more_io, &wb->b_io);',
    exp: 'moved = move_expired_inodes(&wb->b_dirty, &wb->b_io, dirtied_before);' } })
.p('<code>b_more_io</code> 放的是「這一輪額度用完、還有髒頁」的 inode。它們下一次直接併回 <code>b_io</code>，不必再等到期。額度的目的是公平：一個大檔案不能讓其他檔案永遠排不到。')
.p('寫回的工作單位是 inode，順序大致是「誰先髒誰先寫」。實際送出 I/O 的是檔案系統的 <code>-&gt;writepages()</code>；核心只決定何時、寫誰、寫多少。')
.aside('<p>定期寫回不是資料安全的保證。要保證落盤，呼叫 <code>fsync()</code>。上面的時間只限制「正常運作時資料在記憶體停多久」。</p>', { kind: 'note' })
.conclude('<b>手法：把「何時」做成可調的兩個參數（多久醒一次、多舊才寫），讓短命資料有機會在寫出前就被刪掉或改寫。</b>',
  { proof: '<code>verify/ch13-reclaim-b1</code>：<code>writeback_centisecs=500 expire_centisecs=3000</code>。' })

.section('門檻不只看整台機器', {
  goal: '能解釋為什麼髒頁遠低於 10% 時，背景寫回已經開始。',
  problem: '課堂和很多文件的說法是「髒頁超過 <code>dirty_background_ratio</code>（10%）才背景寫回」。本章實驗的機器算出來約 88 MiB。寫 32 MiB，照這個說法應該安靜等 30 秒。' })
.p('實際的條件有兩個，任一成立就寫：')
.code({ file: PW, fn: 'static bool domain_over_bg_thresh(struct dirty_throttle_control *dtc)', focus: {
    g: { has: 'if (dtc->dirty > dtc->bg_thresh)', refs: ['bg-g'] },
    wb: { has: 'if (dtc->wb_dirty > dtc->wb_bg_thresh)', refs: ['bg-w'] } } })
.p(`第二個條件是<b>這顆裝置分到的那一份</b>。份額按各裝置最近完成寫出的比例分配：寫得快的磁碟分得多。一顆還沒寫過東西的磁碟比例近乎 0。為了不讓它一寫就被卡住，有一個下限：`)
.code({ file: PW, fn: 'static unsigned long __wb_calc_thresh(struct dirty_throttle_control *dtc,', title: '__wb_calc_thresh()（節錄：下限）', from: 'if (thresh > dtc->dirty) {', to: 'wb_thresh = max(wb_thresh, (thresh - dtc->dirty) / 8);', focus: { min: 'wb_thresh = max(wb_thresh, (thresh - dtc->dirty) / 8);' } })
.fig({ type: 'table', id: 'bg', title: '實驗的數字（單位：頁）', cols: ['', '剛寫完', '寫出 6144 頁後'], rows: [
    { id: 'bg-g', cells: ['全機髒頁 vs 背景門檻 22634', '8192，不超過', '2048，不超過'] },
    { id: 'bg-w', cells: ['裝置髒頁 vs 裝置份額（下限）', '8192 &gt; (22634−8192)/8 = 1805', '2048 &lt; (22634−2048)/8 = 2573'] },
    { cells: ['結果', '開始背景寫回', '停'], cls: 'hot' } ] })
.p('實測的 trace 正是如此：寫入後幾秒內，一次 <code>reason=background</code> 寫了 6144 頁。剩下的 2048 頁在 <code>b_more_io</code>，下一次定期寫回帶走。整個過程沒有任何一頁活到 30 秒。')
.aside('<p>那次寫出的額度 <code>to_write=6144</code> 來自 <code>writeback_chunk_size()</code>：取「裝置寫速的一半」和「髒頁上限的 1/8」較小者，加上 1024 再向下對齊 1024。本次 45325/8 = 5665，得 6144。</p>', { kind: 'deep' })
.conclude('<b>調寫回行為時，先看是哪個條件成立。</b>全機比例只是其中一個。',
  { proof: '<code>writeback_single_inode: ... age=40 index=6144 to_write=6144 wrote=6144</code>；10 秒後 <code>cachestat</code> 回 <code>dirty=2048</code>，20 秒後 <code>dirty=0</code>。裝置份額的實際值沒有直接量到；上表的份額欄是套下限公式算的。', cite: [PW, 'if (dtc->wb_dirty > dtc->wb_bg_thresh)'] })

.section('寫出中的頁另外做記號', {
  goal: '寫回進行中，新的寫入不會遺失，想等寫完的人也等得到。',
  problem: 'I/O 要花時間。這段期間 folio 既不是「髒」（資料已在路上），也不是「乾淨」（還沒落盤）。行程可能又改了它。<code>fsync</code> 要知道還有誰在路上。' })
.p('所以有第二個旗標 writeback，和對應的第二個 XArray mark。送 I/O 前：')
.code({ file: PW, fn: 'void __folio_start_writeback(struct folio *folio, bool keep_write)', title: '__folio_start_writeback()（節錄）', from: 'xas_lock_irqsave(&xas, flags);', to: 'xas_unlock_irqrestore(&xas, flags);', focus: {
    wb: 'folio_test_set_writeback(folio);', set: 'xas_set_mark(&xas, PAGECACHE_TAG_WRITEBACK);', redirty: 'if (!folio_test_dirty(folio))' } })
.p('先設 writeback mark，再清 dirty mark；而且只在 folio 沒有又變髒時才清。<b>任何時刻，一個資料還沒寫完的 folio 至少帶一個 mark。</b>')
.p('inode 層也有同樣的順序問題。寫完一個 inode 後，先清 <code>I_DIRTY</code>，再看樹上還有沒有髒 mark：')
.code({ file: FS, fn: '__writeback_single_inode(struct inode *inode, struct writeback_control *wbc)', title: '__writeback_single_inode()（節錄）', from: 'spin_lock(&inode->i_lock);', to: 'inode_state_set(inode, I_DIRTY_PAGES);', focus: {
    clr: 'inode_state_clear(inode, dirty);', mb: 'smp_mb();', chk: 'if (mapping_tagged(mapping, PAGECACHE_TAG_DIRTY))' } })
.p('這裡的 <code>smp_mb()</code> 和 <code>__mark_inode_dirty()</code> 裡的那一個成對（Ch9 的 store buffering）。弄髒的一方：先打 mark，再看 <code>I_DIRTY_PAGES</code>。寫回的一方：先清旗標，再看 mark。兩邊都有屏障，才不會雙方都看到舊值。')
.aside('<p>改這一段時要問的問題：「如果另一顆 CPU 在這兩行中間弄髒一頁，誰會發現？」先清再查是固定形狀。反過來寫（先查再清）就有遺失的窗口。</p>', { kind: 'warn' })
.conclude('<b>不變量：還沒寫完的資料一定看得到某個 mark 或旗標。手法：先清旗標、屏障、再重查。</b>',
  { proof: '原始碼的順序。執行期沒有可靠的方法刻意打中這個窗口，未確認。', cite: [FS, 'Paired with smp_mb() in __mark_inode_dirty().'] })

.section('寫太快的人被叫去睡', {
  goal: '髒頁不會無限增加：寫入的速度被壓到磁碟寫得完的速度。',
  problem: '寫記憶體比寫磁碟快得多。背景寫回追不上時，髒頁會吃光記憶體。硬性上限「滿了就擋住」會讓寫入者忽快忽停。' })
.p('每個行程累計弄髒一些頁之後，呼叫 <code>balance_dirty_pages()</code>。低於 <b>freerun 線</b>（門檻和背景門檻的平均）時直接放行：')
.code({ file: PW, fn: 'static unsigned long dirty_freerun_ceiling(unsigned long thresh,' })
.p('超過之後，算出這個行程該有的速率，換成一段睡眠時間：')
.code({ file: PW, fn: 'static int balance_dirty_pages(struct bdi_writeback *wb,', title: 'balance_dirty_pages()（節錄：算出暫停時間並睡）', from: 'task_ratelimit = ((u64)dirty_ratelimit * sdtc->pos_ratio) >>', to: 'io_schedule_timeout(pause);',
  skip: [['if (pause < min_pause) {', 'break;', ], ['if (unlikely(pause > max_pause)) {', 'pause = max_pause;'], ['trace_balance_dirty_pages(wb,', 'start_time);']],
  focus: { rate: 'task_ratelimit = ((u64)dirty_ratelimit * sdtc->pos_ratio) >>', per: 'period = HZ * pages_dirtied / task_ratelimit;', sleep: 'io_schedule_timeout(pause);' } })
.p('<code>dirty_ratelimit</code> 是這顆裝置目前撐得住的基本速率。<code>pos_ratio</code> 是修正係數：髒頁比目標多，係數小於 1；比目標少，大於 1。<b>基本週期 <code>period</code> = 剛弄髒的頁數 / 允許速率。</b>真正睡的 <code>pause</code> 還要扣掉上次暫停以來行程自己花掉的時間（think time）。扣完小於下限 <code>min_pause</code> 就這次不睡，大於 <code>max_pause</code> 就截到上限。所以越接近上限睡越久，是連續的斜坡，不是一道牆。')
.fig({ type: 'memory', id: 'th', title: '實驗 throttle：dirty_bytes = 8 MiB、dirty_background_bytes = 4 MiB（單位：頁）', regions: [
    { id: 'th-a', label: '放行', sub: '0 – 1024', w: 5, cls: 'ok' },
    { id: 'th-b', label: '背景寫回中', sub: '1024 – 1536', w: 3, cls: 'ok' },
    { id: 'th-c', label: '開始睡', sub: '1536 – 2048', w: 4, cls: 'hot' } ],
  ptrs: [ { id: 'th-bg', label: '背景門檻 1024', at: 'th-b' }, { id: 'th-fr', label: 'freerun 1536', at: 'th-c' }, { id: 'th-lim', label: 'limit 2048', at: 'th-c:end' } ],
  caption: 'trace 印出的 setpoint=1792 正好是 freerun 和 limit 的中點。' })
.conclude('<b>手法：用回授控制代替硬上限。</b>節流點放在製造問題的行程上，誰弄髒誰付時間。',
  { proof: '實驗 <code>throttle</code>（磁碟限速 8 MiB/s，寫 128 MiB）：<code>events=810, slept=438, total pause=11560 ms, max=76 ms</code>。一筆樣本：<code>limit=2048 setpoint=1792 dirty=2048 ... pause=12</code>。數字每次不同。' })

.verify('<pre>ch13 just after write  cache=8192 dirty=8192 writeback=0\nch13 10 s later        cache=8192 dirty=2048\nch13 20 s later        cache=8192 dirty=0\nch13 wrote 128 MB: balance_dirty_pages events=810, slept=438, total pause=11560 ms, max=76 ms</pre><p>對照總目標：寫入立刻回來（第 1 行）；沒有人呼叫 sync，髒頁自己歸零（第 2、3 行）；磁碟慢時寫入者被壓住（第 4 行）。寫出後頁還在快取（<code>cache=8192</code> 不變），只是變乾淨。開發時觀察這條路：<code>/proc/meminfo</code> 的 <code>Dirty</code>、<code>Writeback</code>，以及 <code>events/writeback/</code> 下的 tracepoint。</p>')
.next('乾淨的快取頁可以直接丟，髒的要先寫。但「什麼時候該丟」還沒回答。下回看回收的三個入口。')
.emit();
