'use strict';
const { P, r, series } = require('./_common.js');
const CORE = 'io_uring/io_uring.c';
const TW = 'io_uring/tw.c';
const WAIT = 'io_uring/wait.c';
const UAPI = 'include/uapi/linux/io_uring.h';

P.chapter({ series, n: 4 })

.recall('上回說到：做不完的請求有三條路。page 解鎖回呼和 poll 喚醒都只把請求排回原本的 task；io-wq 在 worker 上做完。這回看完成事件怎麼進 CQ。')

.section('把收尾工作送回提交的 thread', {
  goal: '在中斷或別的 thread 上發現「可以做了」時，收尾動作仍在提交者身上執行。',
  problem: '喚醒回呼跑在別人的 context。那裡不能睡、不能碰提交者的位址空間、拿不到 <code>uring_lock</code>。可是重新 issue 要複製資料到使用者緩衝區，寫 CQE 要持鎖。需要一個「請你有空時跑一下這個函式」的機制。' })
.p('這個機制叫 <b>task_work</b>：掛在某個 task 身上的待辦清單，它下次從核心回使用者空間前會跑完。io_uring 沒有為每個請求掛一次。它把請求放進自己的清單，清單從空變成非空時才掛一次：')
.code({ file: TW, fn: 'void io_req_normal_work_add(struct io_kiocb *req)', from: 'if (!mpscq_push(&tctx->task_list, &req->io_task_work.node))', to: 'io_fallback_tw(tctx);',
  focus: { push: 'if (!mpscq_push(&tctx->task_list, &req->io_task_work.node))', fl: 'atomic_or(IORING_SQ_TASKRUN, &ctx->rings->sq_flags);', sqp: '__set_notify_signal(tctx->task);', add: 'if (likely(!task_work_add(tctx->task, &tctx->task_work, ctx->notify_method)))' } })
.p('<code>mpscq</code> 是多生產者、單消費者的無鎖佇列。一百個完成事件幾乎同時到，只有第一個付 <code>task_work_add()</code> 的成本。<code>notify_method</code> 決定怎麼催對方：預設 <code>TWA_SIGNAL</code>，對方在使用者空間跑的話會收到跨 CPU 中斷，立刻進核心。')
.p('跑清單時按 ring 分組，同一個 ring 只鎖一次，最後一起 flush：')
.code({ file: TW, fn: 'void tctx_task_work_run(struct io_uring_task *tctx, unsigned int max_entries,', from: 'req = container_of(node, struct io_kiocb, io_task_work.node);', to: '(struct io_tw_req){req}, ts);', title: 'tctx_task_work_run()（節錄）',
  focus: { g: 'if (req->ctx != ctx) {', lk: 'mutex_lock(&ctx->uring_lock);', c: 'ts.cancel = io_should_terminate_tw(ctx);', call: 'INDIRECT_CALL_2(req->io_task_work.func,' } })
.p('每個請求自帶下一步要呼叫的函式 <code>io_task_work.func</code>：重新提交、poll 檢查、寫完成。<code>ts.cancel</code> 在行程正在結束時為真，各函式要改走取消。')
.conclude('<b>手法：把收尾工作轉交給擁有資源的 thread，並在轉交處做批次</b>。寫新的完成路徑時，不要在回呼裡直接寫 CQE。',
  { proof: '<code>verify/run.sh ch22-defer-b3</code>（預設 ring）：<code>io_req_normal_work_add … 來自 io_poll_wake &lt;- anon_pipe_write</code>，接著 <code>tctx_task_work 來自 task_work_run &lt;- exit_to_user_mode_loop</code>。', cite: [TW, 'mpscq_push(&tctx->task_list, &req->io_task_work.node)'] })

.section('讓應用程式決定收尾的時機', {
  goal: '收尾只在應用程式準備好收結果時執行，不在任意時刻打斷它。',
  problem: '預設方式下，事件一到就用中斷把提交 thread 拉進核心。它可能正在使用者空間算東西。打斷一次要付切換成本，而且每次只處理到一兩個事件，批次的好處沒了。' })
.p('setup 時給 <code>IORING_SETUP_SINGLE_ISSUER | IORING_SETUP_DEFER_TASKRUN</code>。請求改放在 ring 自己的 <code>work_list</code>，不掛 task_work：')
.code({ file: 'io_uring/tw.h', fn: 'static inline void __io_req_task_work_add(struct io_kiocb *req, unsigned flags)', focus: { d: 'if (req->ctx->flags & IORING_SETUP_DEFER_TASKRUN)', l: 'io_req_local_work_add(req, flags);', n: 'io_req_normal_work_add(req);' } })
.p('清單只在提交者帶 <code>IORING_ENTER_GETEVENTS</code> 進核心（或在那裡睡醒）時處理。提交者正睡著等 N 個事件時，新增端看呼叫者有沒有帶 <code>IOU_F_TWQ_LAZY_WAKE</code>：')
.code({ file: TW, fn: 'void io_req_local_work_add(struct io_kiocb *req, unsigned flags)', from: 'nr_wait = atomic_read(&ctx->cq_wait_nr);', to: 'wake_up_state(ctx->submitter_task, TASK_INTERRUPTIBLE);', title: 'io_req_local_work_add()（後半）',
  focus: { none: 'if (nr_wait <= 0)', lazy: 'if (!atomic_dec_and_test(&ctx->cq_wait_nr))', wake: 'wake_up_state(ctx->submitter_task, TASK_INTERRUPTIBLE);' } })
.p('帶旗標的只把計數減一。等 8 個、8 個都帶旗標時，第 8 個才喚醒。這叫 lazy wake。沒帶旗標的立即喚醒。帶旗標的有 poll 喚醒、直接 I/O 完成（<code>io_complete_rw()</code>）和 zero-copy 通知。buffered 未命中的解鎖回呼走 <code>io_req_task_queue()</code>，旗標是 0，一到就喚醒。有 link 的請求、標了 <code>REQ_F_POLL_NO_LAZY</code> 的 poll 也不套用。')
.fig({ type: 'table', id: 'mode', title: '兩種模式', cols: ['', '預設', 'DEFER_TASKRUN'], rows: [
    { cells: ['請求放哪', '每個 task 的清單', '每個 ring 的清單'] },
    { cells: ['何時執行', '下次返回使用者前', '<code>enter(GETEVENTS)</code> 時'] },
    { cells: ['不呼叫 enter 時 CQ 會長嗎', '會', '不會'] },
    { cells: ['限制', '無', '只有指定的那個 thread（通常是建立者）能交和收'] } ],
  caption: '自己實作事件迴圈、用 DEFER_TASKRUN 時，只輪詢 cq.tail 會永遠等不到。' })
.aside('<p>中間路線是 <code>IORING_SETUP_COOP_TASKRUN</code>：仍用 task_work，但不發跨 CPU 中斷（<code>TWA_SIGNAL_NO_IPI</code>）。加 <code>IORING_SETUP_TASKRUN_FLAG</code> 時，核心在 <code>sq_flags</code> 設 <code>IORING_SQ_TASKRUN</code>，告訴使用者「進來一下」。io_uring fd 本身被 <code>epoll</code> 時，有待處理的 local work 也回報 <code>EPOLLIN</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：讓消費者決定何時處理</b>，換到批次和不被打斷。代價寫進 API：單一提交者。',
  { proof: '<code>run.sh defer</code>：預設 ring 在 <code>write()</code> 回來後、不呼叫 enter，CQ 裡有 1 筆；DEFER_TASKRUN 是 0 筆，<code>enter(0,0,GETEVENTS)</code> 之後有 1 筆。', cite: [CORE, 'DEFER_TASKRUN we require the completion task to be the same as'] })

.section('等到夠多的結果再醒來', {
  goal: '提交者睡著，直到 CQ 有指定數量的事件、逾時或有信號。',
  problem: '忙等浪費 CPU。一有事件就醒又回到逐個處理。還要處理「睡下去之前事件剛好到了」的空窗。' })
.p('<code>io_cqring_wait()</code> 算出目標 <code>cq_tail = head + min_events</code>，然後在迴圈裡睡。睡前檢查：')
.code({ file: WAIT, fn: 'static inline int io_cqring_wait_schedule(struct io_ring_ctx *ctx,', focus: { ov: 'if (unlikely(READ_ONCE(ctx->check_cq)))', lw: 'if (unlikely(io_local_work_pending(ctx)))', tw: 'if (unlikely(task_work_pending(current)))', sig: 'if (unlikely(task_sigpending(current)))', done: 'if (unlikely(io_should_wake(iowq)))' } })
.p('順序很重要：呼叫者先把自己標成睡眠狀態（或登記 <code>cq_wait_nr</code>），才做這些檢查。事件如果在檢查後到，喚醒端看得到登記，會把它叫起來。這是 Ch9 的「先掛號，再看條件」。')
.p('睡醒後自己跑 local work 和 task_work，再檢查一次。返回值只看 CQ 是否為空：')
.code({ file: WAIT, fn: 'int io_cqring_wait(struct io_ring_ctx *ctx, int min_events, u32 flags,', from: 'guard(rcu)();', to: 'return READ_ONCE(io_get_rings(ctx)->cq.head)', title: 'io_cqring_wait()（結尾）' })
.p('所以逾時或信號發生時，只要 CQ 裡有東西就回 0。應用程式不能假設「回 0 就代表收到 <code>min_complete</code> 個」。要自己數。')
.aside('<p><code>IORING_ENTER_EXT_ARG</code> 傳逾時時間和信號遮罩；<code>min_wait_usec</code> 表示「至少先等這麼久湊批次」。<code>in_iowait</code> 會在還有 I/O 在飛時設起來，影響 CPU 頻率調節；不想要就給 <code>IORING_ENTER_NO_IOWAIT</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：等「數量」而不是等「事件」，並讓喚醒端知道缺幾個。</b>',
  { proof: '<code>run.sh paths</code> 的 B、D：trace 出現 <code>io_uring_cqring_wait</code>，之後才有 <code>complete</code>。', cite: [WAIT, 'application must reap them itself, as they reside on the shared cq ring'] })

.section('CQ 滿的時候把結果先收在核心', {
  goal: '使用者收得慢時，完成事件排隊，順序不亂，最後補進 CQ。',
  problem: 'CQ 大小固定。同時在飛的請求沒有硬上限。核心不能蓋掉使用者還沒讀的格子，也不能卡住完成路徑等使用者。' })
.p('寫 CQE 要不到空格時，配置一個 <code>io_overflow_cqe</code> 串到 <code>cq_overflow_list</code>：')
.code({ file: CORE, fn: 'static __cold bool io_cqring_add_overflow(struct io_ring_ctx *ctx,', from: 'if (!ocqe) {', to: 'list_add_tail(&ocqe->list, &ctx->cq_overflow_list);',
  focus: { drop: 'WRITE_ONCE(r->cq_overflow, READ_ONCE(r->cq_overflow) + 1);', bit: 'set_bit(IO_CHECK_CQ_OVERFLOW_BIT, &ctx->check_cq);', flag: 'atomic_or(IORING_SQ_CQ_OVERFLOW, &ctx->rings->sq_flags);', add: 'list_add_tail(&ocqe->list, &ctx->cq_overflow_list);' } })
.p('只有<b>連排隊用的記憶體都配不到</b>才真的丟，並累加 <code>cq_overflow</code>。丟過之後，之後某次<b>需要睡下去</b>、返回時 CQ 仍是空的等待才回 <code>-EBADR</code>。CQ 裡的事件已達 <code>min_complete</code> 時直接回 0，不檢查。同一次呼叫有提交時，返回值是提交數。所以要可靠偵測，讀環裡的 <code>cq_overflow</code> 計數。')
.p('順序靠一條規則：overflow list 非空時，新的完成不准插隊：')
.code({ file: CORE, fn: 'bool io_cqe_cache_refill(struct io_ring_ctx *ctx, bool overflow, bool cqe32)', from: 'if (!overflow && (ctx->check_cq & BIT(IO_CHECK_CQ_OVERFLOW_BIT)))', to: 'return false;', toNear: 796, title: 'io_cqe_cache_refill()（節錄）' })
.p('補寫發生在使用者下次帶 <code>GETEVENTS</code> 進核心時：')
.code({ file: CORE, fn: 'static void __io_cqring_overflow_flush(struct io_ring_ctx *ctx, bool dying)', from: 'if (!dying && __io_cqring_events(ctx) == ctx->cq_entries)', to: 'kfree(ocqe);', title: '__io_cqring_overflow_flush()（前半）',
  focus: { full: 'if (!dying && __io_cqring_events(ctx) == ctx->cq_entries)', one: 'ocqe = list_first_entry(&ctx->cq_overflow_list,', get: 'if (!io_get_cqe_overflow(ctx, &cqe, true, is_cqe32))', cp: 'memcpy(cqe, &ocqe->cqe, cqe_size);' } })
.fig({ type: 'memory', id: 'ovf', title: 'CQ 8 格、交 20 個（量到的數字）', states: [
    { name: '交完，沒收', note: '12 個排在核心', regions: [ { id: 'cq', label: 'CQ：1～8', w: 4, cls: 'hot' }, { id: 'ov', label: 'overflow list：9～20', w: 6, cls: 'meta' } ] },
    { name: '收走 8 個後進核心', note: '補進 8 個', regions: [ { id: 'cq', label: 'CQ：9～16', w: 4, cls: 'hot' }, { id: 'ov', label: '剩 17～20', w: 3, cls: 'meta' } ] },
    { name: '再收、再進核心', note: '清空，旗標清掉', regions: [ { id: 'cq', label: 'CQ：17～20', w: 4, cls: 'ok' }, { id: 'ov', label: '空', w: 2, cls: 'free' } ] } ] })
.aside('<p><code>features</code> 裡的 <code>IORING_FEAT_NODROP</code> 就是指這套排隊行為。overflow 的記憶體用 <code>__GFP_ACCOUNT</code> 配置，算在行程的 cgroup 上。它沒有數量上限，所以「靠 overflow 撐著」不是設計方法：應用程式要自己限制在飛的請求數。</p>', { kind: 'deep' })
.conclude('CQ 滿不等於丟事件。<b>看到 <code>sq_flags</code> 裡的 <code>IORING_SQ_CQ_OVERFLOW</code>，先收 CQE，再呼叫 <code>enter(GETEVENTS)</code>。</b>',
  { proof: '<code>run.sh overflow</code>：交 20 個不收，CQ 裡 8 筆、旗標 1、<code>cq_overflow=0</code>；最後收到 20 筆、順序 1..20。GDB：<code>io_cqring_add_overflow</code> 共 12 次。', cite: [UAPI, 'IORING_SQ_CQ_OVERFLOW'] })

.section('讓已經交出去的請求收得回來', {
  goal: '能取消一個還在等的請求，而且取消和完成同時發生時不出錯。',
  problem: '讀一個永遠沒資料的 socket，請求會永遠掛著。行程要結束、連線要關閉時，得把它收回來。難點是請求「現在在哪」不固定：可能在 io-wq 佇列、掛在 poll、在計時器裡、在等磁碟，或正好在完成。' })
.p('<code>IORING_OP_ASYNC_CANCEL</code> 用 <code>user_data</code>（或 fd、opcode）指認目標。<code>io_try_cancel()</code> 只找五個地方：')
.code({ file: 'io_uring/cancel.c', fn: 'int io_try_cancel(struct io_uring_task *tctx, struct io_cancel_data *cd,', from: 'ret = io_async_cancel_one(tctx, cd);', to: 'ret = io_timeout_cancel(ctx, cd);',
  focus: { wq: 'ret = io_async_cancel_one(tctx, cd);', run: 'cd->running = true;', poll: 'ret = io_poll_cancel(ctx, cd, issue_flags);', wi: 'ret = io_waitid_cancel(ctx, cd, issue_flags);', fx: 'ret = io_futex_cancel(ctx, cd, issue_flags);', to: 'ret = io_timeout_cancel(ctx, cd);' } })
.fig({ type: 'table', id: 'cres', title: '取消請求自己的結果', cols: ['res', '意思'], rows: [
    { cells: ['0', '找到而且收回了。目標另外產生一個 <code>-ECANCELED</code> 的 CQE'] },
    { cells: ['<code>-ENOENT</code>', '那五個地方都沒有。可能不存在、已經做完，<b>也可能還在等磁碟</b>或排在 task_work 裡'] },
    { cells: ['<code>-EALREADY</code>', '正在 worker 上跑。送了信號，不保證停得下來'] } ] })
.p('清單上沒有「等磁碟」。等 folio 解鎖的 buffered 讀取、已送到裝置的直接 I/O，都不在這五個地方。取消回 <code>-ENOENT</code>，讀取之後照常完成，照常寫使用者緩衝區。')
.p('所以<b><code>-ENOENT</code> 不代表目標結束了</b>。緩衝區只能以<b>目標自己的</b> CQE 為準才釋放或重用。看到取消的 <code>-ENOENT</code> 就釋放，核心稍後寫進已釋放的記憶體，就是 use-after-free。linked timeout 也走 <code>io_try_cancel()</code>，一樣切不斷磁碟 I/O。')
.fig({ type: 'table', id: 'paths', title: '等待中的請求：怎麼被叫醒、能不能取消', cols: ['路徑', '誰叫醒（DEFER_TASKRUN 是否 lazy）', '可否取消', '取消的 res'], rows: [
    { cells: ['掛 poll（pipe、socket）', '<code>io_poll_wake</code>（lazy；link、<code>EPOLLEXCLUSIVE</code> 除外）', '可', '0；目標 <code>-ECANCELED</code>'] },
    { cells: ['buffered 未命中', '<code>io_async_buf_func</code>（立即）', '不可', '<code>-ENOENT</code>'] },
    { cells: ['直接 I/O 在裝置上', '<code>io_complete_rw</code>（lazy；link 除外）', '不可', '<code>-ENOENT</code>'] },
    { cells: ['io-wq 排隊中', 'worker 空出來就做', '可', '0；目標 <code>-ECANCELED</code>'] },
    { cells: ['io-wq 執行中', 'worker 自己', '不保證', '<code>-EALREADY</code>'] },
    { cells: ['timeout、futex、waitid', '計時器或喚醒者', '可', '0'] } ],
  caption: '這張表是不帶 IORING_ASYNC_CANCEL_ALL／ANY 的情形；帶了之後 res 是取消的個數。' })
.aside('<p>限時等待用 linked timeout：在請求後面接 <code>IORING_OP_LINK_TIMEOUT</code>。兩者互相解除：請求先做完就取消計時器，計時器先到就取消請求。實作在 <code>io_uring/timeout.c</code>。關閉 ring 或行程結束時，<code>io_uring_try_cancel_requests()</code> 迴圈取消全部，再等不可取消的做完（<code>io_ring_exit_work()</code>）。</p>', { kind: 'deep' })
.conclude('<b>手法：非同步物件要先想好怎麼收回</b>。新增一種會長時間掛著的請求，就要能在取消路徑上找到它。',
  { proof: '<code>run.sh cancel</code>：取消空 pipe 的讀取，得到 <code>user_data=1 res=-125</code> 和 <code>user_data=2 res=0</code>；取消不存在的 99 得到 <code>res=-2</code>。取消等磁碟中的 buffered 讀取也得到 <code>res=-2</code>，之後讀取照常完成 <code>res=4096</code>。', cite: ['io_uring/cancel.c', 'Fall-through even for -EALREADY, as we may have poll armed'] })

.verify('<p><code>verify/run.sh ch22-defer-b3 ch22-overflow-b3</code>：</p><pre>ch22 io_req_normal_work_add in_task=1 來自 io_poll_wake &lt;- anon_pipe_write\nch22 tctx_task_work 來自 task_work_run &lt;- exit_to_user_mode_loop\nch22 io_req_local_work_add in_task=1 來自 io_poll_wake &lt;- anon_pipe_write\nch22 __io_run_local_work 來自 __arm64_sys_io_uring_enter\nch22 io_cqring_add_overflow 第 1 次 ud=9 ocqe 配到=1 cq.tail=8\nch22 io_cqring_add_overflow 第 12 次 ud=20 ocqe 配到=1 cq.tail=8\nch22 overflow 總次數=12</pre><p>對照目標：收尾在提交 thread 上執行，時機由 ring 的模式決定；第 9 個起的完成事件排隊，沒有丟。丟棄的那條路（配置失敗）本章沒有實測。</p>')
.next('到這裡一個請求的一生講完了。但每個請求還是要付 system call、查 fd、pin 使用者記憶體的錢。下回看怎麼省。')
.emit();
