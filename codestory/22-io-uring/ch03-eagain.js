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
.p('下圖從上往下問。前面有一個符合，通常就不會走到最後的 <code>io-wq</code>。')
.fig({ type: 'tree', id: 'pick', title: '有人能通知，就不佔 thread',
  alt: '先不睡地做一次。做不完時，能 poll 的檔案掛 poll；不能 poll 的 buffered 讀取，在 folio 上掛 callback；都不行才交給 io-wq 的 worker',
  width: 390, height: 372,
  legend: '沒畫直接 I/O：通常送到裝置後就返回，等的時候也不佔 thread。使用者要求 NOWAIT 的請求不分流，做不完就直接結束。',
  items: {
    a: { shape: 'box', x: 104, y: 34, w: 192, h: 48, label: '先做一次，不准睡' },
    b: { shape: 'box', x: 104, y: 124, w: 192, h: 52, label: '檔案能 poll？', sub: 'pipe、socket' },
    c: { shape: 'box', x: 104, y: 214, w: 192, h: 52, label: 'buffered 讀，等磁碟？', sub: '檔案系統要支援 callback' },
    d: { shape: 'box', x: 104, y: 304, w: 192, h: 52, label: '都不行', sub: '例如 ext4 buffered 寫入' },
    ra: { shape: 'box', x: 313, y: 34, w: 138, h: 48, label: '當場完成', tone: 'ok' },
    rb: { shape: 'box', x: 313, y: 124, w: 138, h: 52, label: '掛 poll', sub: '不佔 thread', tone: 'accent' },
    rc: { shape: 'box', x: 313, y: 214, w: 138, h: 52, label: 'folio callback', sub: '不佔 thread', tone: 'accent' },
    rd: { shape: 'box', x: 313, y: 304, w: 138, h: 52, label: 'io-wq', sub: '佔一個 worker', tone: 'warn' },
    n0: { shape: 'text', x: 222, y: 18, label: '做完', size: 13 },
    n1: { shape: 'text', x: 118, y: 79, label: '做不完', size: 14, anchor: 'start' },
    n2: { shape: 'text', x: 118, y: 169, label: '不能', size: 14, anchor: 'start' },
    n3: { shape: 'text', x: 118, y: 259, label: '不是', size: 14, anchor: 'start' },
    e1: { shape: 'text', x: 195, y: 352, label: '藍色兩條：通知來了，提交的 thread 再做一次', size: 13 } },
  edges: { x1: { from: 'a', to: 'ra' }, y1: { from: 'a', to: 'b' }, x2: { from: 'b', to: 'rb' }, y2: { from: 'b', to: 'c' }, x3: { from: 'c', to: 'rc' }, y3: { from: 'c', to: 'd' }, x4: { from: 'd', to: 'rd' } },
  hot: ['rb', 'rc'] })
.p('對到函式：掛 poll 是 <code>io_arm_poll_handler()</code>。folio 的 callback 在 <code>io_read()</code> 內部就掛好，不會走到 <code>io_queue_async()</code>。交給 worker 是 <code>io_queue_iowq()</code>。fsync 一定要睡，所以連第一次都不試，直接交給 worker。')
.p('很多介紹只寫「丟給 kernel thread」。thread 是最後一條路。')
.conclude('<b>手法：依能力分層退讓</b>。能用通知的就不佔 thread；thread 只留給沒有別的辦法的操作。',
  { proof: '<code>run.sh paths</code>：空 pipe 的讀取有 <code>poll_arm</code>，thread 列表只有 <code>uring</code>；fsync 有 <code>queue_async_work</code>，多出 <code>iou-wrk-212</code>。', cite: [CORE, 'We async punt it if the file wasn\'t marked NOWAIT'] })

.section('讓能通知的檔案自己叫醒請求', {
  goal: '等 socket 或 pipe 的請求，只佔一個掛在 waitqueue 上的項目。',
  problem: '<code>epoll</code> 依靠的機制是每個檔案的 <code>->poll</code>：它把等待者掛到檔案內部的 waitqueue，並回報目前狀態。同一個機制可以讓 kernel 替應用程式等，等到了再<b>替它把讀取做掉</b>。' })
.p('<code>io_arm_poll_handler()</code> 先看操作和檔案適不適用：')
.code({ file: POLL, fn: 'int io_arm_poll_handler(struct io_kiocb *req, unsigned issue_flags)', focus: { d: 'if (!def->pollin && !def->pollout)', f: 'if (!io_file_can_poll(req))', arm: 'return io_arm_apoll(req, issue_flags, mask);' } })
.p('掛上去靠 <code>vfs_poll()</code> 加上自己的 callback。喚醒時走 <code>io_poll_wake()</code>：')
.code({ file: POLL, fn: 'static int io_poll_wake(struct wait_queue_entry *wait, unsigned mode, int sync,', near: 422, title: 'io_poll_wake()（節錄）', from: 'if (mask && !(mask & (poll->events & ~IO_ASYNC_POLL_COMMON)))', to: '__io_poll_execute(req, mask, IOU_F_TWQ_IN_WAKE);',
  focus: { m: 'if (mask && !(mask & (poll->events & ~IO_ASYNC_POLL_COMMON)))', own: 'if (io_poll_get_ownership(req)) {', ex: '__io_poll_execute(req, mask, IOU_F_TWQ_IN_WAKE);' } })
.p('callback 裡<b>不做 I/O</b>。它在別人的喚醒路徑上，可能持著 spinlock、可能在中斷裡。它只把請求排成 task_work，讓提交的 thread 之後再跑一次 <code>issue</code>。')
.p('<code>io_poll_get_ownership()</code> 解決競爭。同一個請求可能同時被喚醒、被取消、又剛好還在掛載中。<code>req->poll_refs</code> 是一個計數：把它從 0 加上去的那一方才可以動這個請求。其他人只留下記號，由持有者回頭重查。')
.p('下圖是一個在等空 pipe 的讀取，喚醒先到，取消緊接著到。看計數是誰從 0 加上去的。')
.fig({ type: 'anim', id: 'own', title: '從 0 加上去的人才能動請求，別人只留記號',
  alt: '喚醒把計數從 0 加到 1，取得請求並排進待辦。取消後到，留下記號，計數變 2，不能動請求。待辦執行時看到記號，結果是已取消',
  width: 390, height: 290,
  legend: '情境是舉例。計數和記號其實在同一個整數 poll_refs 裡，記號是最高的那個 bit。程式碼節錄自 4 個函式，有縮短。',
  code: { cite: 'io_uring/poll.c',
    lines: ['// 喚醒', 'if (io_poll_get_ownership(req)) {', '    __io_poll_execute(req, mask, …);', '}',
      '// 取消', 'io_poll_mark_cancelled(req);', 'if (io_poll_get_ownership(req))', '    __io_poll_execute(req, res, …);',
      '// 待辦：v 是讀到的 poll_refs', 'if (v & IO_POLL_CANCEL_FLAG)', '    return -ECANCELED;'],
    src: [[], null, '__io_poll_execute(req, mask, IOU_F_TWQ_IN_WAKE);', null, [], null, null, '__io_poll_execute(req, res, tw_flags);', [], null, null] },
  items: {
    w: { shape: 'box', x: 80, y: 34, w: 140, h: 48, label: '喚醒', sub: '還沒來' },
    x: { shape: 'box', x: 310, y: 34, w: 140, h: 48, label: '取消', sub: '還沒來' },
    f: { shape: 'box', x: 195, y: 142, w: 250, h: 88 },
    n: { shape: 'text', x: 90, y: 112, label: '請求', size: 13 },
    ct: { shape: 'box', x: 140, y: 152, w: 104, h: 44, label: '計數 0' },
    mk: { shape: 'box', x: 256, y: 152, w: 112, h: 44, label: '沒有記號', tone: 'mute' },
    tw: { shape: 'box', x: 100, y: 246, w: 176, h: 52, label: '提交者的待辦', sub: '空' },
    cqe: { shape: 'box', x: 296, y: 246, w: 164, h: 52, label: '讀取的 CQE', sub: '還沒有', tone: 'mute' } },
  edges: { a: { from: 'w', to: 'ct' }, b: { from: 'x', to: 'ct' }, m: { from: 'x', to: 'mk' }, q: { from: 'ct', to: 'tw' }, r: { from: 'tw', to: 'cqe' } },
  hidden: ['a', 'b', 'm', 'q', 'r'],
  steps: [
    { say: '起點，還沒有程式碼在跑。請求掛著等，計數是 0：現在沒有人在處理它。', hot: ['ct'] },
    { say: '有人寫了 pipe。喚醒把計數從 0 加到 1，請求歸它處理。', line: 1, set: { w: { sub: '拿到請求', tone: 'ok' }, ct: { label: '計數 1', tone: 'ok' } }, show: ['a'], hot: ['a', 'ct'] },
    { say: '它不在這裡讀資料，只把請求排進提交者的待辦（task_work）。', line: 2, set: { tw: { sub: '這個請求', tone: 'accent' } }, show: ['q'], hide: ['a'], hot: ['q', 'tw'] },
    { say: '待辦還沒跑，取消也來了。它先在請求上留一個記號。', line: 5, set: { x: { sub: '留記號', tone: 'warn' }, mk: { label: '要取消', tone: 'warn' } }, show: ['m'], hide: ['q'], hot: ['m', 'mk'] },
    { say: '取消也把計數加一，變成 2。不是從 0 加上去的，條件不成立。它不能動請求，就此離開。', line: 6, set: { ct: { label: '計數 2' }, x: { sub: '沒拿到，離開' } }, show: ['b'], hide: ['m'], hot: ['b', 'ct'] },
    { say: '輪到待辦。提交的 thread 重讀 poll_refs，看到有人要取消。', line: 9, set: { tw: { sub: '正在跑' } }, hide: ['b'], hot: ['tw', 'mk'] },
    { say: '於是不再讀 pipe。由待辦寫下讀取唯一的結果：已取消。', line: 10, set: { cqe: { sub: '-ECANCELED', tone: 'accent' } }, show: ['r'], hot: ['r', 'cqe'] } ] })
.p('待辦的本體是 <code>io_poll_task_func()</code>，它收到 <code>-ECANCELED</code> 就讓請求以失敗完成。換成取消先到，就由它把請求排進待辦，喚醒只把計數加一，讀取的結果一樣是 <code>-ECANCELED</code>。取消本身也是一個請求，它自己的 CQE <code>res</code> 是 0，意思是「找到了，已留記號」。')
.aside('<p>喚醒不保證有資料。別的讀者可能先讀走。<code>io_poll_check_events()</code> 重新 <code>vfs_poll()</code> 一次，沒事件就繼續等。還有一個上限 <code>APOLL_MAX_RETRY</code>（128），避免檔案一直說可讀、讀卻一直 <code>-EAGAIN</code> 時空轉，超過就改走 io-wq。驅動的 <code>->poll</code> 和 <code>read_iter</code> 對「可讀」的判斷不一致，就會走到這裡。</p>', { kind: 'deep' })
.conclude('<b>手法：喚醒 callback 只轉交，不做事；誰能動物件用一個原子計數決定。</b>',
  { proof: '<code>run.sh paths</code> 的 C：<code>poll_arm → task_add → complete → task_work_run</code>，全部在 <code>uring-212</code> 上。', cite: [POLL, 'bump it and acquire ownership. It\'s disallowed to modify requests while not'] })

.section('讓沒命中快取的讀取也不佔 thread', {
  goal: '等磁碟的時候，只在 folio 的等待佇列掛一個 callback。',
  problem: '一般檔案沒有 <code>->poll</code>，照上一節的條件只能走 io-wq。可是資料庫類的負載正是大量沒命中快取的讀取。每個都佔一個 thread，就跟 thread pool 一樣了。' })
.p('page cache 本來就用「folio 上鎖」表示「資料還在路上」，讀完由 I/O 完成路徑解鎖並喚醒等待者。所以只要把「睡著等解鎖」換成「解鎖時呼叫我」。第一次不睡地讀，<code>page_cache_sync_ra()</code> 已經把磁碟讀取送出去了，但 folio 還鎖著，回 <code>-EAGAIN</code>。<code>__io_read()</code> 接著檢查能不能重試：')
.code({ file: RW, fn: 'static bool io_rw_should_retry(struct io_kiocb *req)', focus: { d: 'if (kiocb->ki_flags & (IOCB_DIRECT | IOCB_HIPRI))', pl: 'if (io_file_can_poll(req) ||', ra: '!(req->file->f_op->fop_flags & FOP_BUFFER_RASYNC))', fn: 'wait->wait.func = io_async_buf_func;', wq: 'kiocb->ki_flags |= IOCB_WAITQ;', nw: 'kiocb->ki_flags &= ~IOCB_NOWAIT;' } })
.p('條件是檔案系統宣告 <code>FOP_BUFFER_RASYNC</code>。ext4、XFS、btrfs、f2fs 和 block device 有。通過後同一次 <code>issue</code> 裡立刻再讀一次，這次帶 <code>IOCB_WAITQ</code>。page cache 碰到鎖著的 folio 改呼叫 <code>__folio_lock_async()</code>：')
.code({ file: FM, fn: 'static int __folio_lock_async(struct folio *folio, struct wait_page_queue *wait)', focus: { add: '__add_wait_queue_entry_tail(q, &wait->wait);', try: 'ret = !folio_trylock(folio);', q: 'ret = -EIOCBQUEUED;' } })
.p('掛上佇列後再 <code>trylock</code> 一次，蓋住「掛上去之前就解鎖了」的空窗。這和 Ch7 第 2 回的「先宣告，再檢查」是同一個順序。回 <code>-EIOCBQUEUED</code>，<code>io_read</code> 回 <code>IOU_ISSUE_SKIP_COMPLETE</code>，提交路徑往下走。磁碟讀完、folio 解鎖時：')
.code({ file: RW, fn: 'static int io_async_buf_func(struct wait_queue_entry *wait, unsigned mode,', focus: { m: 'if (!wake_page_match(wpq, key))', del: 'list_del_init(&wait->entry);', q: 'io_req_task_queue(req);' } })
.p('<code>io_req_task_queue()</code> 把請求排回原 task，在那裡<b>整個重新 issue</b>。這次資料在快取裡，複製到使用者緩衝區，完成。複製發生在提交者的 thread 上，因為目的地是它的位址空間。')
.fig({ type: 'chain', id: 'miss', title: '沒命中快取的讀取（GDB 量到的順序）', items: [
    { id: 'a', fn: 'io_read()', note: 'NONBLOCK；第一次讀 -EAGAIN', depth: 0 },
    { id: 'b', fn: '__folio_lock_async()', note: '掛 callback，-EIOCBQUEUED', depth: 1 },
    { id: 'c', fn: 'io_async_buf_func()', note: '磁碟完成中斷那一側，不在 task context', depth: 0, cls: 'hot' },
    { id: 'd', fn: 'io_req_task_submit()', note: 'task_work，回到 uring thread', depth: 0 },
    { id: 'e', fn: 'io_read()', note: '再一次 NONBLOCK；命中', depth: 1 } ] })
.aside('<p><code>filemap_read()</code> 在 <code>IOCB_WAITQ</code> 模式下，已經抄到一部分時會改成 <code>NOWAIT</code>，不在後面的 folio 上再掛 callback。部分完成由 <code>__io_read()</code> 的迴圈記在 <code>io->bytes_done</code> 再續讀。buffered <b>寫入</b>是另一套條件（<code>FOP_BUFFER_WASYNC</code>），不支援的檔案系統會直接走 io-wq。</p>', { kind: 'deep' })
.conclude('<b>手法：把既有的「睡著等某個 bit」改成「掛一個 callback」</b>，不必改磁碟驅動或 I/O 排程。',
  { proof: '<code>verify/run.sh ch22-miss-b3</code>（磁碟限速）：<code>io_read → io_async_buf_func in_task=0 → io_req_task_submit → io_read</code>。沒有經過 <code>io_queue_async</code> 或 <code>io_queue_iowq</code>。', cite: [RW, 'will register a callback when the page is unlocked at IO completion.'] })

.section('剩下的交給一池 worker', {
  goal: '沒有通知機制的操作也能非同步，而且不會失控地開 thread。',
  problem: 'fsync、開檔、不支援 <code>NOWAIT</code> 的檔案寫入，內部一定要睡。需要 thread。如果每個請求開一個，一批十萬個 fsync 就開十萬個。如果只開固定幾個，少數可能永遠等下去的操作（例如讀一個不能 poll 的字元裝置）會把名額佔光。' })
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
.p('下圖比較兩種做法。三個請求依序是：寫檔案 A、再寫檔案 A、寫檔案 B。看 worker 2 的時間花在哪裡。')
.fig({ type: 'timeline', id: 'lane', title: '同一個檔案的寫入，一次只跑一筆',
  alt: '假設同一個檔案的兩筆同時跑，檔案 A 的兩筆寫入各佔一個 worker，第二筆只是在等鎖，檔案 B 要晚點才輪到。實際上檔案 A 的兩筆在同一個 worker 上接連跑，另一個 worker 可以馬上寫檔案 B',
  width: 390, height: 292,
  legend: '示意，不按比例。假設兩個 worker 都閒著，三個請求都已排進佇列。灰色是睡著等檔案的鎖（i_rwsem）。',
  items: {
    t1: { shape: 'text', x: 6, y: 18, label: '假設：同一個檔案的兩筆同時跑', size: 14, anchor: 'start' },
    l1: { shape: 'text', x: 6, y: 50, label: 'worker 1', size: 14, anchor: 'start' },
    a1: { shape: 'bar', x: 74, y: 50, w: 150, h: 28, label: '寫 A，第 1 筆', tone: 'accent' },
    a3: { shape: 'bar', x: 228, y: 50, w: 154, h: 28, label: '寫 B', tone: 'ok' },
    l2: { shape: 'text', x: 6, y: 88, label: 'worker 2', size: 14, anchor: 'start' },
    w: { shape: 'bar', x: 74, y: 88, w: 150, h: 28, label: '等 A 的鎖', tone: 'mute' },
    a2: { shape: 'bar', x: 228, y: 88, w: 154, h: 28, label: '寫 A，第 2 筆', tone: 'accent' },
    r1: { shape: 'text', x: 74, y: 120, label: 'worker 2 白白睡著，B 晚點才輪到', size: 13, anchor: 'start' },
    t2: { shape: 'text', x: 6, y: 166, label: '實際：同一個檔案一次跑一筆', size: 14, anchor: 'start' },
    l3: { shape: 'text', x: 6, y: 198, label: 'worker 1', size: 14, anchor: 'start' },
    b1: { shape: 'bar', x: 74, y: 198, w: 150, h: 28, label: '寫 A，第 1 筆', tone: 'accent' },
    b2: { shape: 'bar', x: 228, y: 198, w: 154, h: 28, label: '寫 A，第 2 筆', tone: 'accent' },
    l4: { shape: 'text', x: 6, y: 236, label: 'worker 2', size: 14, anchor: 'start' },
    b3: { shape: 'bar', x: 74, y: 236, w: 150, h: 28, label: '寫 B', tone: 'ok' },
    r2: { shape: 'text', x: 74, y: 268, label: 'B 馬上開始，沒有人睡著等鎖', size: 13, anchor: 'start' } },
  edges: {}, hot: ['w', 'b3'] })
.p('第 2 筆沒有佔住 worker，它留在佇列裡，通常由寫完第 1 筆的 worker 接著做。hash 值只有 64 種，兩個不同的檔案偶爾算出同一個值，那時也會排隊。')
.p('worker 跑的是 <code>io_wq_submit_work()</code>。它呼叫同一個 <code>issue</code>，只是不帶 <code>NONBLOCK</code>。worker 是提交行程的一個 thread（<code>PF_IO_WORKER</code>），共享它的位址空間和檔案表，所以同步的檔案程式不必改就能用。')
.aside('<p><code>IOSQE_ASYNC</code> 讓請求直接走 io-wq，不先試。對能 poll 的檔案，<code>io_wq_submit_work()</code> 仍然先不睡地試，再掛 poll，不會傻等。什麼時候用：你確定一定要睡、又不想讓提交的 thread 付第一次嘗試的成本。用錯的代價是每個請求多兩次換手。</p>', { kind: 'deep' })
.conclude('<b>手法：依「等待有沒有上界」分池，依資源（inode）序列化。</b>io-wq thread 名稱是 <code>iou-wrk-&lt;pid&gt;</code>，<code>ps -T</code> 看到一大堆就代表你的請求在走最慢的路。',
  { proof: '<code>run.sh paths</code> 的 E：資料在快取裡但加 <code>IOSQE_ASYNC</code>，仍出現 <code>queue_async_work</code>，<code>complete</code> 發生在 <code>iou-wrk-212-213</code>。', cite: [WQ, 'Work items that hash to the same value will not be done in parallel.'] })

.verify('<p><code>apps/ch22-lab/run.sh paths</code>，同一個程式六個請求。要單跑 <code>paths</code>；不帶項目全部連跑時，B 的 trace 和這裡可能不同：</p><pre>== A 命中 page cache      回來時 CQ 裡已有 1 筆   submit_req, file_get, complete\n== B 沒命中 page cache    回來時 CQ 裡有 0 筆     …, complete, task_work_run\n== C 空的 pipe            回來時 CQ 裡有 0 筆     …, poll_arm, task_add, complete, task_work_run\n== D fsync                …, queue_async_work, complete (iou-wrk), task_work_run\n== E 命中 + IOSQE_ASYNC   …, queue_async_work, complete (iou-wrk), task_work_run\n== F ext4 buffered 寫入    …, queue_async_work, complete (iou-wrk), task_work_run</pre><p>（上面把每行 trace 併成一行。）對照目標：A 當場做完；B、C 在等待時沒有多出任何 thread；只有 D、E、F 用到 worker。F 是 ext4 上最普通的寫入。</p>')
.next('三條路最後都要回到同一件事：在對的地方寫 CQE。下回看 task_work 由誰執行、什麼時候執行，以及 CQ 滿了怎麼辦。')
.emit();
