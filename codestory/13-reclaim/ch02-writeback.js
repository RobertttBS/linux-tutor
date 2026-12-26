'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const PW = 'mm/page-writeback.c';
const FS = 'fs/fs-writeback.c';
// 補圖用的小工具：文字、方塊、左側列名、時間條、某一刻的直線、第 6 節的柱子
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const L = (y, label, o = {}) => T(6, y, label, { anchor: 'start', ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, ...(label ? { label } : {}), tone });
const V = (x, y, h) => ({ shape: 'vline', x, y, h });
const thCol = (x, h, tone) => B(x, 176 - h / 2, 50, h, '', { tone });

P.chapter({ series: __dirname + '/series.json', n: 2 })

.recall('上回：檔案內容住在 <code>address_space</code> 的 XArray 裡，<code>read()</code> 和 <code>mmap</code> 共用同一份 folio。現在反過來，看寫入。')

.section('把一頁記成髒的', {
  goal: 'write() 複製完資料就回來，之後的人找得到「哪些頁還沒寫下去」。',
  problem: '寫入者只想把資料交出去，不想等磁碟。可是「這頁比磁碟新」這件事一定要記下來。機器上可能有幾百萬頁快取，寫回的人不能每次全部掃一遍找髒的。' })
.p('buffered write 的主迴圈是 <code>generic_perform_write()</code>（ext4 也走它）。每一輪：問檔案系統要一個 folio（<code>write_begin</code>）、把使用者資料複製進去、交還（<code>write_end</code>）。')
.code({ file: 'mm/filemap.c', fn: 'ssize_t generic_perform_write(struct kiocb *iocb, struct iov_iter *i)', title: 'generic_perform_write()（節錄：一輪寫入）', from: 'balance_dirty_pages_ratelimited(mapping);', to: 'status = a_ops->write_end(iocb, mapping, pos, bytes, copied,',
  skip: [['if (fatal_signal_pending(current)) {', 'break;', ], ['if (unlikely(pos > i_size_read(mapping->host)) &&', 'offset = offset_in_folio(folio, pos);']],
  focus: { th: 'balance_dirty_pages_ratelimited(mapping);', cp: 'copied = copy_folio_from_iter_atomic(folio, offset, bytes, i);', we: 'status = a_ops->write_end(iocb, mapping, pos, bytes, copied,' } })
.p('第一行是節流點，第 6 節再看。弄髒發生在 <code>write_end</code> 裡面。本回實驗的 ext4 用 <b>buffer_head</b> 記錄 folio 裡每個磁碟區塊的狀態。它對寫到的每個區塊呼叫 <code>mark_buffer_dirty()</code>：')
.code({ file: 'fs/buffer.c', title: 'mark_buffer_dirty()（節錄）', fn: 'void mark_buffer_dirty(struct buffer_head *bh)', from: 'if (!test_set_buffer_dirty(bh)) {', to: '__mark_inode_dirty(mapping->host, I_DIRTY_PAGES);', focus: {
    bh: 'if (!test_set_buffer_dirty(bh)) {',
    flag: { has: 'if (!folio_test_set_dirty(folio)) {', refs: ['dirty-p3'] },
    tree: { has: '__folio_mark_dirty(folio, mapping, 0);', refs: ['dirty-n0'] },
    inode: { has: '__mark_inode_dirty(mapping->host, I_DIRTY_PAGES);', refs: ['dirty-list'] } } })
.p('在這個設定下，mmap 寫入從缺頁進來，也走到同一個函式。看反白的後三行，它們各留一個記號：folio 的旗標、XArray 的 mark、inode 掛進串列。')
.aside('<p>ext4 預設開 <b>delalloc</b>：寫入時先不決定磁碟位置，寫回時才配。B1 上用 ftrace 追到三條路，最後都呼叫 <code>mark_buffer_dirty()</code>：</p><ul><li><code>write()</code>：<code>ext4_da_write_end</code> → <code>block_write_end</code> → <code>block_commit_write</code></li><li>mmap 寫，區塊已配置：<code>ext4_page_mkwrite</code> → <code>block_page_mkwrite</code> → <code>block_commit_write</code></li><li>mmap 寫，檔案的洞：<code>ext4_page_mkwrite</code> → <code>block_page_mkwrite</code> → <code>__block_write_begin_int</code></li></ul><p>mmap 那兩條之後，缺頁路徑還會呼叫 <code>folio_mark_dirty()</code>，它轉到 <code>-&gt;dirty_folio</code>（ext4 最後到 <code>block_dirty_folio()</code>）。那時 folio 已經是髒的，不會重做。<code>-&gt;dirty_folio</code> 是給「手上只有 folio」的人用的入口，例如拆掉一個髒 PTE 時。別的檔案系統或掛載選項走的路可能不同，要確認就同樣追一次。</p>', { kind: 'deep' })
.p('只有「本來乾淨、現在變髒」的那一次才做後面兩步。<code>__folio_mark_dirty()</code> 在 XArray 上打一個 mark：')
.code({ file: PW, fn: 'void __folio_mark_dirty(struct folio *folio, struct address_space *mapping,', focus: {
    lock: 'xa_lock_irqsave(&mapping->i_pages, flags);',
    race: 'if (folio->mapping) {	/* Race with truncate? */',
    acct: 'folio_account_dirtied(folio, mapping);',
    mark: { has: 'PAGECACHE_TAG_DIRTY);', refs: ['dirty-n0'] } } })
.p('有了這些記號，找髒頁就從上往下走。看圖裡哪些地方根本不用走進去：')
.fig({ type: 'tree', id: 'dirty', title: '從上往下找髒頁，乾淨的整塊跳過', alt: '裝置的串列只掛髒檔案，檔案的樹只有一邊有髒記號，往下找到兩個髒頁，乾淨的檔案和乾淨的子樹都不必看',
  width: 390, height: 372, legend: '每個節點有 64 格，每格附一個 DIRTY mark 位元，只畫用到的。假設一個 folio 是一頁。灰色是寫回時不必看的部分。',
  items: { list: B(110, 30, 200, 44, '裝置的髒檔案串列', { sub: 'b_dirty', tone: 'warn' }), clean: B(318, 30, 124, 44, '檔案 B', { sub: '乾淨，不在串列', tone: 'mute' }),
    ino: B(110, 112, 130, 44, '檔案 A', { sub: '有髒頁', tone: 'warn' }), root: B(195, 196, 190, 44, '樹的上層節點', { sub: '左格有 DIRTY mark', tone: 'warn' }),
    n0: B(110, 280, 150, 44, '第 0–63 頁', { sub: '有 DIRTY mark', tone: 'warn' }), n1: B(300, 280, 150, 44, '第 64–127 頁', { sub: '沒有，整塊跳過', tone: 'mute' }),
    p3: B(60, 350, 98, 36, '第 3 頁 髒', { tone: 'red' }), p5: B(166, 350, 98, 36, '第 5 頁 髒', { tone: 'red' }) },
  edges: { a: { from: 'list', to: 'ino' }, b: { from: 'ino', to: 'root' }, c: { from: 'root', to: 'n0' }, d: { from: 'root', to: 'n1', dashed: true }, e: { from: 'n0', to: 'p3' }, f: { from: 'n0', to: 'p5' } }, hot: ['a', 'b', 'c', 'e', 'f'] })
.p(`三層各回答一個問題。${r('dirty-list', '串列')}讓寫回的人不必看乾淨的檔案。${r('dirty-n0', 'mark')}會往 XArray 的上層節點傳，整棵乾淨的子樹直接跳過。${r('dirty-p3', '旗標')}讓手上只有 folio 的人（例如回收）一看就知道。`)
.aside('<p><code>folio_account_dirtied()</code> 同時加好幾個計數器：全機的 <code>NR_FILE_DIRTY</code>、這顆裝置的 <code>WB_RECLAIMABLE</code>、目前行程的 <code>nr_dirtied</code>。後面的門檻和節流都吃這些數字。新增一條「弄髒」的路徑時漏掉記帳，節流就失效。所以使用端呼叫 <code>folio_mark_dirty()</code>，不要只自己 <code>folio_set_dirty()</code>。</p>', { kind: 'warn' })
.conclude('<b>手法：分層的「有沒有」標記。</b>每一層只回答下一層值不值得看。',
  { proof: '進階裡的三條路：<code>tools/vm.sh apps/ch13-lab/run.sh b1 wpath</code>。實驗 <code>dirty</code>：寫完 32 MiB 的當下 <code>cachestat</code> 回 <code>cache=8192 dirty=8192</code>，磁碟寫出量 <code>pgpgout +0 KiB</code>。' })

.section('連透過指標寫的也抓得到', {
  goal: '行程用 mmap 直接寫記憶體，kernel 一樣知道那頁髒了。',
  problem: 'mmap 之後的寫入是一道普通的 store 指令，不進 kernel。寫回清掉 dirty 之後，行程再寫同一個位址，硬體照常完成，kernel 完全不知道。那份新資料可能永遠不會寫下去。' })
.p('答案是借用缺頁。需要追蹤髒頁的檔案系統（ext4 是；tmpfs 不需要），共享可寫的檔案頁<b>乾淨時在 page table 裡是唯讀的</b>。第一次寫觸發缺頁，缺頁處理弄髒 folio、改成可寫。寫回之前再把它改回唯讀：')
.code({ file: PW, fn: 'bool folio_clear_dirty_for_io(struct folio *folio)', title: 'folio_clear_dirty_for_io()（節錄）', from: 'if (mapping && mapping_can_writeback(mapping)) {', to: 'if (folio_test_clear_dirty(folio)) {', focus: {
    mk: { has: 'if (folio_mkclean(folio))', refs: ['mk-pte'] },
    md: 'folio_mark_dirty(folio);',
    clr: { has: 'if (folio_test_clear_dirty(folio)) {', refs: ['mk-pg'] } } })
.p('<code>folio_mkclean()</code> 透過反向映射（Ch12）找到每個映射它的 PTE，改成唯讀並清掉 PTE 的 dirty 位元。如果有任何 PTE 是髒的，把這件事補記到 folio 上。然後才清 folio 的 dirty 旗標。之後的寫入一定再缺頁一次。')
.p('缺頁這一端的收尾在 <code>fault_dirty_shared_page()</code>。ext4 在它之前的 <code>page_mkwrite</code> 就弄髒了（上一節），這裡的 <code>folio_mark_dirty()</code> 是給沒有這樣做的檔案系統：')
.code({ file: 'mm/memory.c', fn: 'static vm_fault_t fault_dirty_shared_page(struct vm_fault *vmf)', title: 'fault_dirty_shared_page()（節錄）', from: 'dirtied = folio_mark_dirty(folio);', to: 'balance_dirty_pages_ratelimited(mapping);', focus: {
    d: 'dirtied = folio_mark_dirty(folio);', t: 'balance_dirty_pages_ratelimited(mapping);' } })
.p('注意最後一行：<b>mmap 寫入也要過節流點</b>。否則用 mmap 就能繞過限制。')
.p('一步一步看 PTE 的權限什麼時候放開、什麼時候收走：')
.fig({ type: 'anim', id: 'mk', title: '寫回前收走寫入權限，下次寫就會缺頁', alt: '唯讀的頁被寫會缺頁，kernel 標髒並開放寫入，之後再寫不通知；寫回前改回唯讀，下一次寫又會缺頁',
  width: 390, height: 250, legend: '假設 PTE 一開始就在，而且是唯讀。只畫一個行程映射這頁。',
  code: { cite: 'mm/page-writeback.c', lines: ['if (folio_mkclean(folio))', '    folio_mark_dirty(folio);', 'if (folio_test_clear_dirty(folio)) {'] },
  items: { app: B(54, 50, 96, 56, '行程', { sub: '還沒寫' }), pte: B(195, 50, 96, 56, 'PTE', { sub: '唯讀' }), k: B(336, 50, 96, 56, 'kernel', { sub: '沒事' }),
    pg: B(125, 180, 170, 60, '快取頁：v1', { sub: '乾淨', tone: 'ok' }), dk: B(320, 180, 120, 60, '磁碟：v1') },
  edges: { w: { from: 'app', to: 'pte' }, f: { from: 'pte', to: 'k', }, m: { from: 'pte', to: 'pg' }, io: { from: 'pg', to: 'dk' } }, hidden: ['w', 'f', 'io'],
  steps: [
    { say: '頁和磁碟內容一樣。PTE 刻意設成唯讀，讀沒問題，寫會被擋。', hot: ['pte'] },
    { say: '行程寫這頁。PTE 不准寫，CPU 觸發缺頁，kernel 因此知道有人要寫。', set: { app: { sub: '寫 v2' }, k: { sub: '收到缺頁', tone: 'accent' } }, show: ['w', 'f'], hot: ['w', 'f'] },
    { say: 'kernel 先把頁記成髒的，再把 PTE 改成可寫。', set: { pg: { sub: '髒', tone: 'warn' }, pte: { sub: '可寫', tone: 'warn' }, k: { sub: '已記下' } }, hide: ['f'], hot: ['pg', 'pte'] },
    { say: '寫入重做成功。接著再寫 v3，PTE 准寫，不會缺頁，kernel 也不需要知道。', set: { app: { sub: '寫 v2、v3' }, pg: { label: '快取頁：v3' }, k: { sub: '沒收到通知', tone: 'plain' } }, hot: ['w', 'pg'] },
    { say: '要寫回了。kernel 先把 PTE 改回唯讀，以後的寫都會被擋。', line: 0, set: { pte: { sub: '唯讀', tone: 'plain' }, app: { sub: '沒在寫' }, k: { sub: '準備寫回' } }, hide: ['w'], hot: ['pte'] },
    { say: '真的有 PTE 被改，表示先前開放過寫入。把這件事補記成 folio 的髒，下一步再一起清。', line: 1, hot: ['pg'] },
    { say: '權限收走之後，才清掉 dirty 旗標，把 v3 寫到磁碟。寫完後兩邊又一樣了。', line: 2, set: { dk: { label: '磁碟：v3' }, pg: { sub: '乾淨', tone: 'ok' } }, show: ['io'], hot: ['io', 'dk'] },
    { say: '行程又要寫 v4。PTE 是唯讀，再缺頁一次，kernel 又知道了。', set: { app: { sub: '寫 v4' }, k: { sub: '收到缺頁', tone: 'accent' } }, show: ['w', 'f'], hide: ['io'], hot: ['w', 'f'] } ] })
.p('實驗量到其中兩步：第 4 步的寫 <code>faults=0</code>，第 8 步的寫 <code>faults=1</code>。')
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
.p('寫回的工作單位是 inode，順序大致是「誰先髒誰先寫」。實際送出 I/O 的是檔案系統的 <code>-&gt;writepages()</code>；kernel 只決定何時、寫誰、寫多少。')
.aside('<p>定期寫回不是資料安全的保證。要保證落盤，呼叫 <code>fsync()</code>。上面的時間只限制「正常運作時資料在記憶體停多久」。</p>', { kind: 'note' })
.conclude('<b>手法：把「何時」做成可調的兩個參數（多久醒一次、多舊才寫），讓短命資料有機會在寫出前就被刪掉或改寫。</b>',
  { proof: '<code>verify/ch13-reclaim-b1</code>：<code>writeback_centisecs=500 expire_centisecs=3000</code>。' })

.section('門檻不只看整台機器', {
  goal: '能解釋為什麼髒頁遠低於 10% 時，背景寫回已經開始。',
  problem: '課堂和很多文件的說法是「髒頁超過 <code>dirty_background_ratio</code>（10%）才背景寫回」。本章實驗的機器算出來約 88 MiB。寫 32 MiB，照這個說法應該安靜等 30 秒。' })
.p('對整台機器來說，條件有兩個，任一成立就寫：')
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
.p('在有開 cgroup writeback 的 cgroup 裡（ext4 支援），同樣兩個條件會再用 cgroup 自己的可用記憶體算一次。所以有記憶體上限時，寫回可能更早開始。這個實驗沒有放進 cgroup，只看全機這一層。', { cite: [PW, 'return domain_over_bg_thresh(&mdtc);'] })
.aside('<p>那次寫出的額度 <code>to_write=6144</code> 來自 <code>writeback_chunk_size()</code>：取「裝置寫速的一半」和「髒頁上限的 1/8」較小者，加上 1024 再向下對齊 1024。本次 45325/8 = 5665，得 6144。</p>', { kind: 'deep' })
.conclude('<b>調寫回行為時，先看是哪個條件成立。</b>全機比例只是其中一個。',
  { proof: '<code>writeback_single_inode: ... index=6144 to_write=6144 wrote=6144</code>；10 秒後 <code>cachestat</code> 回 <code>dirty=2048</code>，20 秒後 <code>dirty=0</code>。裝置份額的實際值沒有直接量到；上表的份額欄是套下限公式算的。', cite: [PW, 'if (dtc->wb_dirty > dtc->wb_bg_thresh)'] })

.section('寫出中的頁另外做記號', {
  goal: '寫回進行中，新的寫入不會遺失，想等寫完的人也等得到。',
  problem: 'I/O 要花時間。這段期間 folio 既不是「髒」（資料已在路上），也不是「乾淨」（還沒落盤）。行程可能又改了它。<code>fsync</code> 要知道還有誰在路上。' })
.p('所以有第二個旗標 writeback，和對應的第二個 XArray mark。送 I/O 前：')
.code({ file: PW, fn: 'void __folio_start_writeback(struct folio *folio, bool keep_write)', title: '__folio_start_writeback()（節錄）', from: 'xas_lock_irqsave(&xas, flags);', to: 'xas_unlock_irqrestore(&xas, flags);', focus: {
    wb: 'folio_test_set_writeback(folio);', set: 'xas_set_mark(&xas, PAGECACHE_TAG_WRITEBACK);', redirty: 'if (!folio_test_dirty(folio))' } })
.p('先設 writeback mark，再清 dirty mark；而且只在 folio 沒有又變髒時才清。<b>任何時刻，一個資料還沒寫完的 folio 至少帶一個 mark。</b>')
.p('看圖中間，第一份還在寫出、行程又改了同一頁的那一段：')
.fig({ type: 'timeline', id: 'mark', title: '寫出途中又被改，兩個 mark 會同時存在', alt: '第一次寫出途中行程又弄髒同一頁，DIRTY 和 WRITEBACK 兩個 mark 重疊，寫完後還要再寫一次',
  width: 390, height: 230, legend: '不按比例。兩列是同一頁在 XArray 上的兩個 mark。假設裝置允許寫出途中改內容。',
  items: { e1: T(80, 16, '弄髒'), e2: T(150, 16, '送出'), e3: T(222, 16, '又弄髒'), e4: T(312, 16, '再送出'), e5: T(270, 154, '寫完'), v5: V(270, 90, 100),
    v1: V(80, 90, 120), v2: V(150, 90, 120), v3: V(222, 90, 120), v4: V(312, 90, 120),
    l1: L(66, '髒'), l2: L(116, '寫出中'), d1: bar(80, 150, 66, '要寫', 'warn'), d2: bar(222, 312, 66, '還要再寫', 'warn'),
    w1: bar(150, 270, 116, '第一份在路上', 'accent'), w2: bar(312, 384, 116, '第二份', 'accent'),
    t: L(180, '從弄髒到最後寫完，每一刻至少有一條。', { tone: 'ok' }), t2: L(208, '第一份寫完時「髒」還在，所以知道要再寫。') },
  edges: {}, hot: ['d2', 'w1'] })
.p('所以途中的修改不會漏掉。folio 自己的 dirty 旗標不在圖上，它比 mark 早一點清（在 <code>folio_clear_dirty_for_io()</code>），那時 folio 還鎖著。')
.p('inode 層也有同樣的順序問題。寫完一個 inode 後，先清 <code>I_DIRTY</code>，再看樹上還有沒有髒 mark：')
.code({ file: FS, fn: '__writeback_single_inode(struct inode *inode, struct writeback_control *wbc)', title: '__writeback_single_inode()（節錄）', from: 'spin_lock(&inode->i_lock);', to: 'inode_state_set(inode, I_DIRTY_PAGES);', focus: {
    clr: 'inode_state_clear(inode, dirty);', mb: 'smp_mb();', chk: 'if (mapping_tagged(mapping, PAGECACHE_TAG_DIRTY))' } })
.p('這裡的 <code>smp_mb()</code> 和 <code>__mark_inode_dirty()</code> 裡的那一個成對（Ch9 第 2 回的 store buffering）。弄髒的一方：先打 mark，再看 <code>I_DIRTY_PAGES</code>。寫回的一方：先清旗標，再看 mark。兩邊都有屏障，才不會雙方都看到舊值。')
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
.p('實驗 <code>throttle</code> 設 <code>dirty_bytes</code> = 8 MiB（2048 頁）、<code>dirty_background_bytes</code> = 4 MiB（1024 頁），freerun 線就在 1536 頁。背景寫回從 1024 頁就開始，到 1536 頁為止都不管寫入者。和 freerun 線、目標、上限比較時，「髒頁數」是 <code>Dirty</code> 加 <code>Writeback</code>；背景寫回那條線只算 <code>Dirty</code>。看超過之後 <code>pos_ratio</code> 怎麼降：', { cite: [PW, 'domain_dirty_avail(dtc, true);'] })
.fig({ type: 'tree', id: 'th', title: '越靠近上限，准許的寫入速度越低', alt: '髒頁從 1536 增加到 2048，准許速度從基本速率的 2 倍，經 1 倍，降到 0',
  width: 390, height: 262, legend: '高度是基本速率的倍數，照公式算出來，不是實測。只算髒頁總量這一項，實際還會依這顆裝置的髒頁數修正。',
  items: { c0: thCol(50, 120, 'ok'), c1: thCol(120, 67.5, 'ok'), c2: thCol(190, 60, 'accent'), c3: thCol(260, 52.5, 'warn'), c4: B(330, 174, 50, 4, '', { tone: 'red' }),
    a0: T(50, 42, '2 倍'), a1: T(120, 94, '1.1 倍'), a2: T(190, 97, '1 倍'), a3: T(260, 110, '0.9 倍'), a4: T(330, 158, '0'),
    x0: T(50, 194, '1536'), x1: T(120, 194, '1664'), x2: T(190, 194, '1792'), x3: T(260, 194, '1920'), x4: T(330, 194, '2048'),
    y0: T(50, 216, '開始管', { size: 13 }), y2: T(190, 216, '目標', { size: 13 }), y4: T(330, 216, '上限', { size: 13 }), t: T(195, 244, '髒頁數（1536 以下不管）', { size: 13 }) },
  edges: {}, hot: ['c2', 'c4'] })
.p('髒頁少於目標就放快，多於目標就放慢，到上限才降到 0。trace 印出的 <code>setpoint=1792</code> 就是圖上的目標，正好是 1536 和 2048 的中點。')
.conclude('<b>手法：用回授控制代替硬上限。</b>節流點放在製造問題的行程上，誰弄髒誰付時間。',
  { proof: '實驗 <code>throttle</code>（磁碟限速 8 MiB/s，寫 128 MiB）：<code>events=810, slept=438, total pause=11560 ms, max=76 ms</code>。一筆樣本：<code>limit=2048 setpoint=1792 dirty=2048 ... pause=12</code>。數字每次不同。' })

.verify('<pre>ch13 just after write  cache=8192 dirty=8192 writeback=0\nch13 10 s later        cache=8192 dirty=2048\nch13 20 s later        cache=8192 dirty=0\nch13 wrote 128 MB: balance_dirty_pages events=810, slept=438, total pause=11560 ms, max=76 ms</pre><p>對照總目標：寫入立刻回來（第 1 行）；沒有人呼叫 sync，髒頁自己歸零（第 2、3 行）；磁碟慢時寫入者被壓住（第 4 行）。寫出後頁還在快取（<code>cache=8192</code> 不變），只是變乾淨。開發時觀察這條路：<code>/proc/meminfo</code> 的 <code>Dirty</code>、<code>Writeback</code>，以及 <code>events/writeback/</code> 下的 tracepoint。</p>')
.next('乾淨的快取頁可以直接丟，髒的要先寫。但「什麼時候該丟」還沒回答。下回看回收的三個入口。')
.emit();
