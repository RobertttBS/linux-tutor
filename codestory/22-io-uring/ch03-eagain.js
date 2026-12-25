'use strict';
const { P, r, series } = require('./_common.js');
const CORE = 'io_uring/io_uring.c';
const POLL = 'io_uring/poll.c';
const RW = 'io_uring/rw.c';
const WQ = 'io_uring/io-wq.c';
const FM = 'mm/filemap.c';

P.chapter({ series, n: 3 })

.recall('上回說到：<code>io_queue_sqe()</code> 用 <code>IO_URING_F_NONBLOCK</code> 呼叫 opcode 的 <code>issue</code>。做得完就完成。要睡的地方回 <code>-EAGAIN</code>。這回看 <code>-EAGAIN</code> 之後。')

.section('把做不完的請求分流', {
  goal: '呼叫者立刻拿回控制權，請求交給最便宜的等待方式。',
  problem: '等待有好幾種。有些檔案能在「可以讀了」的時候通知你。有些不能，只能找一個 thread 真的睡在那裡。thread 最貴：一個等待中的請求佔一條 stack 和排程器的位置。要能分辨。' })
.p('<code>io_queue_async()</code> 是分岔點：')
.code({ file: CORE, fn: 'static void io_queue_async(struct io_kiocb *req, unsigned int issue_flags, int ret)', focus: { nw: 'if (ret != -EAGAIN || (req->flags & REQ_F_NOWAIT)) {', cp: 'ret = io_req_sqe_copy(req, issue_flags);', sw: 'switch (io_arm_poll_handler(req, 0)) {', rdy: 'io_req_task_queue(req);', wq: 'io_queue_iowq(req);' } })
.p('使用者自己要求 <code>NOWAIT</code> 的請求到此為止，<code>-EAGAIN</code> 就是結果。其他的先試 poll。<code>READY</code> 表示掛的當下已經可以做了，排回去再做一次。<code>ABORTED</code> 表示 poll 用不上，交給 <code>io-wq</code>（io_uring 自己的 worker 池）。')
.fig({ type: 'chain', id: 'three', title: '-EAGAIN 之後的三條路', items: [
    { id: 'i', fn: 'issue（不睡）', note: 'io_queue_sqe()', depth: 0 },
    { id: 'cb', fn: 'page 解鎖回呼', note: 'buffered 讀；在 io_read() 內部就分出去', depth: 1 },
    { id: 'p', fn: '掛 poll', note: 'pipe、socket', depth: 1 },
    { id: 'w', fn: 'io-wq', note: '其他：一個 thread 睡著做完', depth: 1, cls: 'hot' },
    { id: 'again', fn: '回原 task 再 issue', note: '只有前兩條路需要', depth: 0 } ] })
.p('很多介紹只寫「丟給核心 thread」。thread 是最後一條路。')
.conclude('<b>手法：依能力分層退讓</b>。能用通知的就不佔 thread；thread 只留給沒有別的辦法的操作。',
  { proof: '<code>run.sh paths</code>：空 pipe 的讀取有 <code>poll_arm</code>，thread 列表只有 <code>uring</code>；fsync 有 <code>queue_async_work</code>，多出 <code>iou-wrk-212</code>。', cite: [CORE, 'We async punt it if the file wasn\'t marked NOWAIT'] })

.section('讓能通知的檔案自己叫醒請求', {
  goal: '等 socket 或 pipe 的請求，只佔一個掛在 waitqueue 上的項目。',
  problem: '<code>epoll</code> 依靠的機制是每個檔案的 <code>->poll</code>：它把等待者掛到檔案內部的 waitqueue，並回報目前狀態。同一個機制可以讓核心替應用程式等，等到了再<b>替它把讀取做掉</b>。' })
.p('<code>io_arm_poll_handler()</code> 先看操作和檔案適不適用：')
.code({ file: POLL, fn: 'int io_arm_poll_handler(struct io_kiocb *req, unsigned issue_flags)', focus: { d: 'if (!def->pollin && !def->pollout)', f: 'if (!io_file_can_poll(req))', arm: 'return io_arm_apoll(req, issue_flags, mask);' } })
.p('掛上去靠 <code>vfs_poll()</code> 加上自己的回呼。喚醒時走 <code>io_poll_wake()</code>：')
.code({ file: POLL, fn: 'static int io_poll_wake(struct wait_queue_entry *wait, unsigned mode, int sync,', near: 422, title: 'io_poll_wake()（節錄）', from: 'if (mask && !(mask & (poll->events & ~IO_ASYNC_POLL_COMMON)))', to: '__io_poll_execute(req, mask, IOU_F_TWQ_IN_WAKE);',
  focus: { m: 'if (mask && !(mask & (poll->events & ~IO_ASYNC_POLL_COMMON)))', own: 'if (io_poll_get_ownership(req)) {', ex: '__io_poll_execute(req, mask, IOU_F_TWQ_IN_WAKE);' } })
.p('回呼裡<b>不做 I/O</b>。它在別人的喚醒路徑上，可能持著 spinlock、可能在中斷裡。它只把請求排成 task_work，讓提交的 thread 之後再跑一次 <code>issue</code>。')
.p('<code>io_poll_get_ownership()</code> 解決競爭。同一個請求可能同時被喚醒、被取消、又剛好還在掛載中。<code>req->poll_refs</code> 是一個計數：把它從 0 加上去的那一方才可以動這個請求。其他人只留下記號，由持有者回頭重查。')
.aside('<p>喚醒不保證有資料。別的讀者可能先讀走。<code>io_poll_check_events()</code> 重新 <code>vfs_poll()</code> 一次，沒事件就繼續等。還有一個上限 <code>APOLL_MAX_RETRY</code>（128），避免檔案一直說可讀、讀卻一直 <code>-EAGAIN</code> 時空轉，超過就改走 io-wq。驅動的 <code>->poll</code> 和 <code>read_iter</code> 對「可讀」的判斷不一致，就會走到這裡。</p>', { kind: 'deep' })
.conclude('<b>手法：喚醒回呼只轉交，不做事；誰能動物件用一個原子計數決定。</b>',
  { proof: '<code>run.sh paths</code> 的 C：<code>poll_arm → task_add → complete → task_work_run</code>，全部在 <code>uring-212</code> 上。', cite: [POLL, 'bump it and acquire ownership. It\'s disallowed to modify requests while not'] })

.section('讓沒命中快取的讀取也不佔 thread', {
  goal: '等磁碟的時候，只在 folio 的等待佇列掛一個回呼。',
  problem: '一般檔案沒有 <code>->poll</code>，照上一節的條件只能走 io-wq。可是資料庫類的負載正是大量沒命中快取的讀取。每個都佔一個 thread，就跟 thread pool 一樣了。' })
.p('page cache 本來就用「folio 上鎖」表示「資料還在路上」，讀完由 I/O 完成路徑解鎖並喚醒等待者。所以只要把「睡著等解鎖」換成「解鎖時呼叫我」。第一次不睡地讀，<code>page_cache_sync_ra()</code> 已經把磁碟讀取送出去了，但 folio 還鎖著，回 <code>-EAGAIN</code>。<code>__io_read()</code> 接著檢查能不能重試：')
.code({ file: RW, fn: 'static bool io_rw_should_retry(struct io_kiocb *req)', focus: { d: 'if (kiocb->ki_flags & (IOCB_DIRECT | IOCB_HIPRI))', pl: 'if (io_file_can_poll(req) ||', ra: '!(req->file->f_op->fop_flags & FOP_BUFFER_RASYNC))', fn: 'wait->wait.func = io_async_buf_func;', wq: 'kiocb->ki_flags |= IOCB_WAITQ;', nw: 'kiocb->ki_flags &= ~IOCB_NOWAIT;' } })
.p('條件是檔案系統宣告 <code>FOP_BUFFER_RASYNC</code>。ext4、XFS、btrfs、f2fs 和 block device 有。通過後同一次 <code>issue</code> 裡立刻再讀一次，這次帶 <code>IOCB_WAITQ</code>。page cache 碰到鎖著的 folio 改呼叫 <code>__folio_lock_async()</code>：')
.code({ file: FM, fn: 'static int __folio_lock_async(struct folio *folio, struct wait_page_queue *wait)', focus: { add: '__add_wait_queue_entry_tail(q, &wait->wait);', try: 'ret = !folio_trylock(folio);', q: 'ret = -EIOCBQUEUED;' } })
.p('掛上佇列後再 <code>trylock</code> 一次，蓋住「掛上去之前就解鎖了」的空窗。回 <code>-EIOCBQUEUED</code>，<code>io_read</code> 回 <code>IOU_ISSUE_SKIP_COMPLETE</code>，提交路徑往下走。磁碟讀完、folio 解鎖時：')
.code({ file: RW, fn: 'static int io_async_buf_func(struct wait_queue_entry *wait, unsigned mode,', focus: { m: 'if (!wake_page_match(wpq, key))', del: 'list_del_init(&wait->entry);', q: 'io_req_task_queue(req);' } })
.p('<code>io_req_task_queue()</code> 把請求排回原 task，在那裡<b>整個重新 issue</b>。這次資料在快取裡，複製到使用者緩衝區，完成。複製發生在提交者的 thread 上，因為目的地是它的位址空間。')
.fig({ type: 'chain', id: 'miss', title: '沒命中快取的讀取（GDB 量到的順序）', items: [
    { id: 'a', fn: 'io_read()', note: 'NONBLOCK；第一次讀 -EAGAIN', depth: 0 },
    { id: 'b', fn: '__folio_lock_async()', note: '掛回呼，-EIOCBQUEUED', depth: 1 },
    { id: 'c', fn: 'io_async_buf_func()', note: '磁碟完成中斷那一側，不在 task context', depth: 0, cls: 'hot' },
    { id: 'd', fn: 'io_req_task_submit()', note: 'task_work，回到 uring thread', depth: 0 },
    { id: 'e', fn: 'io_read()', note: '再一次 NONBLOCK；命中', depth: 1 } ] })
.aside('<p><code>filemap_read()</code> 在 <code>IOCB_WAITQ</code> 模式下，已經抄到一部分時會改成 <code>NOWAIT</code>，不在後面的 folio 上再掛回呼。部分完成由 <code>__io_read()</code> 的迴圈記在 <code>io->bytes_done</code> 再續讀。buffered <b>寫入</b>是另一套條件（<code>FOP_BUFFER_WASYNC</code>），不支援的檔案系統會直接走 io-wq。</p>', { kind: 'deep' })
.conclude('<b>手法：把既有的「睡著等某個 bit」改成「掛一個回呼」</b>，不必改磁碟驅動或 I/O 排程。',
  { proof: '<code>verify/run.sh ch22-miss-b3</code>（磁碟限速）：<code>io_read → io_async_buf_func in_task=0 → io_req_task_submit → io_read</code>。沒有經過 <code>io_queue_async</code> 或 <code>io_queue_iowq</code>。', cite: [RW, 'will register a callback when the page is unlocked at IO completion.'] })

.section('剩下的交給一池 worker', {
  goal: '沒有通知機制的操作也能非同步，而且不會失控地開 thread。',
  problem: 'fsync、開檔、不支援 <code>NOWAIT</code> 的檔案寫入，內部一定要睡。需要 thread。如果每個請求開一個，一批十萬個 fsync 就開十萬個。如果只開固定幾個，讀空 socket 的永久等待會把名額佔光。' })
.p('<code>io_queue_iowq()</code> 把請求放進<b>提交者自己的</b> io-wq。池分兩類：')
.code({ file: 'io_uring/tctx.c', fn: 'static struct io_wq *io_init_wq_offload(struct io_ring_ctx *ctx,', from: '/* Do QD, or 4 * CPUS, whatever is smallest */', to: 'return io_wq_create(concurrency, &data);', title: 'io_init_wq_offload()（節錄）', focus: { c: 'concurrency = min(ctx->sq_entries, 4 * num_online_cpus());' } })
.fig({ type: 'table', id: 'acct', title: 'bounded 和 unbound', cols: ['', 'bounded', 'unbound'], rows: [
    { cells: ['給誰', '一般檔案、block device', '其他檔案上標了 <code>unbound_nonreg_file</code> 的操作（socket、pipe）'] },
    { cells: ['等待時間', '有限（裝置遲早回應）', '可能永遠'] },
    { cells: ['上限', '<code>min(SQ 大小, 4×CPU 數)</code>', '<code>RLIMIT_NPROC</code>'] } ],
  caption: '上限可以用 IORING_REGISTER_IOWQ_MAX_WORKERS 調。' })
.p('分類和序列化在 <code>io_prep_async_work()</code> 決定：')
.code({ file: CORE, fn: 'static void io_prep_async_work(struct io_kiocb *req)', title: 'io_prep_async_work()（節錄）', from: 'if (req->file && (req->flags & REQ_F_ISREG)) {', to: 'atomic_or(IO_WQ_WORK_UNBOUND, &req->work.flags);',
  focus: { h: 'bool should_hash = def->hash_reg_file;', hw: 'io_wq_hash_work(&req->work, file_inode(req->file));', u: 'atomic_or(IO_WQ_WORK_UNBOUND, &req->work.flags);' } })
.p('寫入這邊有一個容易被忽略的條件。buffered 寫一般檔案時，檔案系統沒宣告 <code>FOP_BUFFER_WASYNC</code> 就<b>連試都不試</b>，直接走 io-wq。v7.4 的 ext4 沒有宣告這個旗標：')
.code({ file: RW, fn: 'int io_write(struct io_kiocb *req, unsigned int issue_flags)', from: 'if (force_nonblock) {', to: 'kiocb->ki_flags |= IOCB_NOWAIT;', title: 'io_write()（節錄）', focus: { w: '!(req->file->f_op->fop_flags & FOP_BUFFER_WASYNC) &&', g: { has: 'goto ret_eagain;', near: 1146 } } })
.p('<b>hash</b> 的意思是：同一個 inode 的 hashed 工作<b>不平行跑</b>。寫一般檔案的操作標了 <code>hash_reg_file</code>。讓多個 worker 同時寫同一個檔案，只是在 <code>i_rwsem</code> 上排隊。支援平行 direct write 的檔案系統（<code>FOP_DIO_PARALLEL_WRITE</code>）例外。')
.p('worker 跑的是 <code>io_wq_submit_work()</code>。它呼叫同一個 <code>issue</code>，只是不帶 <code>NONBLOCK</code>。worker 是提交行程的一個 thread（<code>PF_IO_WORKER</code>），共享它的位址空間和檔案表，所以同步的檔案程式不必改就能用。')
.aside('<p><code>IOSQE_ASYNC</code> 讓請求直接走 io-wq，不先試。對能 poll 的檔案，<code>io_wq_submit_work()</code> 仍然先不睡地試，再掛 poll，不會傻等。什麼時候用：你確定一定要睡、又不想讓提交的 thread 付第一次嘗試的成本。用錯的代價是每個請求多兩次換手。</p>', { kind: 'deep' })
.conclude('<b>手法：依「等待有沒有上界」分池，依資源（inode）序列化。</b>io-wq thread 名稱是 <code>iou-wrk-&lt;pid&gt;</code>，<code>ps -T</code> 看到一大堆就代表你的請求在走最慢的路。',
  { proof: '<code>run.sh paths</code> 的 E：資料在快取裡但加 <code>IOSQE_ASYNC</code>，仍出現 <code>queue_async_work</code>，<code>complete</code> 發生在 <code>iou-wrk-212-213</code>。', cite: [WQ, 'Work items that hash to the same value will not be done in parallel.'] })

.verify('<p><code>apps/ch22-lab/run.sh paths</code>，同一個程式六個請求。要單跑 <code>paths</code>；不帶項目全部連跑時，B 的 trace 和這裡可能不同：</p><pre>== A 命中 page cache      回來時 CQ 裡已有 1 筆   submit_req, file_get, complete\n== B 沒命中 page cache    回來時 CQ 裡有 0 筆     …, complete, task_work_run\n== C 空的 pipe            回來時 CQ 裡有 0 筆     …, poll_arm, task_add, complete, task_work_run\n== D fsync                …, queue_async_work, complete (iou-wrk), task_work_run\n== E 命中 + IOSQE_ASYNC   …, queue_async_work, complete (iou-wrk), task_work_run\n== F ext4 buffered 寫入    …, queue_async_work, complete (iou-wrk), task_work_run</pre><p>（上面把每行 trace 併成一行。）對照目標：A 當場做完；B、C 在等待時沒有多出任何 thread；只有 D、E、F 用到 worker。F 是 ext4 上最普通的寫入。</p>')
.next('三條路最後都要回到同一件事：在對的地方寫 CQE。下回看 task_work 由誰執行、什麼時候執行，以及 CQ 滿了怎麼辦。')
.emit();
