'use strict';
const { P, r, series } = require('./_common.js');
const CORE = 'io_uring/io_uring.c';
const TYPES = 'include/linux/io_uring_types.h';
const RW = 'io_uring/rw.c';
const OP = 'io_uring/opdef.c';

P.chapter({ series, n: 2 })

.recall('上回說到：使用者把請求寫進 SQE、索引放進 SQ ring、移動 <code>tail</code>，再呼叫一次 <code>io_uring_enter()</code>。回來時 8 個 NOP 的 CQE 已經在 CQ ring 裡。這回看中間發生什麼。')

.section('用一個入口同時做提交和等待', {
  goal: '一次進核心，先交 N 個，再視需要等 M 個完成。',
  problem: '提交和等結果如果是兩個 system call，一輪批次至少進核心兩次。大部分事件迴圈本來就是「把手上的交出去，然後睡到有事做」。' })
.p('<code>io_uring_enter(fd, to_submit, min_complete, flags, …)</code>。沒有開 SQPOLL 時，提交的部分長這樣：')
.code({ file: CORE, fn: 'SYSCALL_DEFINE6(io_uring_enter, unsigned int, fd, u32, to_submit,', from: '} else if (to_submit) {', to: 'mutex_unlock(&ctx->uring_lock);', toNear: 2931,
  title: 'io_uring_enter()（節錄：一般模式的提交）',
  focus: { add: 'ret = io_uring_add_tctx_node(ctx);', lk: { has: 'mutex_lock(&ctx->uring_lock);', near: 2907 }, sub: 'ret = io_submit_sqes(ctx, to_submit);', short: 'if (ret != to_submit) {', tw: '(void)io_run_local_work_locked(ctx, min_complete);' } })
.p('整批提交都在 <code>ctx->uring_lock</code> 這把 mutex 底下。它保護的是這個 ring 的提交狀態、請求快取、已註冊的資源。一批只鎖一次。')
.p('<code>ret != to_submit</code> 那一段是容易漏掉的語意：<b>沒有全部交出去時，直接返回，不等完成事件</b>。回傳值是實際交出的個數。應用程式要比較它。')
.fig({ type: 'flow', id: 'enter', title: 'io_uring_enter 的兩半（非 SQPOLL）', nodes: [
    { id: 'n1', label: '查 fd', sub: '得到 io_ring_ctx', kind: 'code', col: 1, row: 1 },
    { id: 'n2', label: 'io_submit_sqes', sub: '持 uring_lock', kind: 'code', col: 1, row: 2 },
    { id: 'n3', label: 'io_cqring_wait', sub: 'GETEVENTS 才做', kind: 'code', col: 1, row: 3 },
    { id: 'short', label: '直接返回', sub: '交出數不足', kind: 'bad', col: 2, row: 2 } ],
  edges: [ { from: 'n1', to: 'n2', kind: 'call' }, { from: 'n2', to: 'n3', kind: 'call' }, { from: 'n2', to: 'short', kind: 'drop' } ] })
.aside('<p>fd 也可以先用 <code>IORING_REGISTER_RING_FDS</code> 註冊成 per-task 的索引，加 <code>IORING_ENTER_REGISTERED_RING</code> 旗標。多 thread 程式的 <code>fget()</code> 要動共用的引用計數，這個旗標省掉那一步。</p>', { kind: 'deep' })
.conclude('提交和等待合在一次呼叫。<b>回傳值是交出的 SQE 數，不是完成數</b>；少於要求時不會進入等待。',
  { proof: '<code>verify/run.sh ch22-rings-b3</code>：<code>io_submit_sqes: nr=8 sq.tail=8 sq.head=0 cached_sq_head=0</code>。', cite: [CORE, 'ret = io_submit_sqes(ctx, to_submit);'] })

.section('把一格 SQE 變成核心自己的請求', {
  goal: '每個 SQE 對到一個核心物件，欄位只從使用者記憶體讀一次並驗證。',
  problem: 'SQE 在共享記憶體裡，使用者隨時能改。請求可能要很久以後才做完。核心不能一直指著那格，也不能相信裡面的值。' })
.p('每個請求是一個 <code>struct io_kiocb</code>。它從 ring 自己的快取拿，做完放回去。開頭幾個欄位：')
.code({ file: TYPES, fn: 'struct io_kiocb {', from: 'union {', to: 'struct io_uring_task		*tctx;', title: 'struct io_kiocb（前半）',
  focus: { f: 'struct file		*file;', op: 'u8				opcode;', fl: 'io_req_flags_t			flags;', cqe: 'struct io_cqe			cqe;', ctx: 'struct io_ring_ctx		*ctx;', tc: 'struct io_uring_task		*tctx;' } })
.p('<code>cqe</code> 在請求裡先放一份：<code>user_data</code> 提交時就抄好，<code>res</code> 做完才填。<code>tctx</code> 記「誰交的」，之後要在那個 thread 上收尾。填這些欄位的是 <code>io_init_req()</code>：')
.code({ file: CORE, fn: 'static int io_init_req(struct io_ring_ctx *ctx, struct io_kiocb *req,', from: 'req->ctx = ctx;', to: 'def = &io_issue_defs[req->opcode];',
  focus: { op: 'req->opcode = READ_ONCE(sqe->opcode);', fl: 'sqe_flags = READ_ONCE(sqe->flags);', ud: 'req->cqe.user_data = READ_ONCE(sqe->user_data);', chk: 'if (unlikely(req->opcode >= IORING_OP_LAST)) {', ns: 'req->opcode = array_index_nospec(req->opcode, IORING_OP_LAST);' } })
.p('每個欄位一個 <code>READ_ONCE</code>。opcode 先檢查範圍，再用它當索引。後面還會擋掉不認得的旗標、opcode 不支援的 <code>ioprio</code>、IOPOLL ring 上不能輪詢的操作。檢查不過的請求<b>仍然會產生一個 CQE</b>，<code>res</code> 是負的錯誤碼。')
.aside('<p>未知旗標直接拒絕（<code>enforce forwards compatibility</code>）是刻意的：舊核心不能默默忽略新程式要求的行為。新增 SQE 欄位時也一樣，<code>prep</code> 函式要檢查自己不用的欄位是 0，之後才有辦法給它們意義。</p>', { kind: 'note' })
.conclude('<b>手法：把不可信的輸入在邊界一次抄成核心物件</b>。改 <code>prep</code> 函式時，每個欄位讀一次；之後只用核心裡的副本。',
  { proof: 'GDB：<code>sizeof(io_uring_sqe)=64 sizeof(io_kiocb)=256</code>。', cite: [CORE, '/* enforce forwards compatibility on users */'] })

.section('用一張表決定每種操作怎麼做', {
  goal: '幾十種操作共用同一套提交、重試、完成的骨架。',
  problem: '讀、寫、accept、開檔、fsync 的參數和行為都不同。如果主流程裡用 <code>switch</code> 分支，每加一種操作就要改好幾處，而且「能不能 poll」這類性質會散落各地。' })
.p('每個 opcode 在 <code>io_issue_defs[]</code> 有一筆。<code>IORING_OP_READ</code> 的：')
.code({ file: OP, fn: 'const struct io_issue_def io_issue_defs[] = {', from: '[IORING_OP_READ] = {', to: '.issue			= io_read,', toNear: 254, title: 'io_issue_defs[]（節錄：READ）',
  focus: { nf: { has: '.needs_file		= 1,', near: 243 }, pin: { has: '.pollin			= 1,', near: 245 }, plug: { has: '.plug			= 1,', near: 247 }, prep: '.prep			= io_prep_read,', iss: { has: '.issue			= io_read,', near: 253 } } })
.fig({ type: 'table', id: 'def', title: '表裡的性質給誰用', cols: ['欄位', '主流程拿它做什麼'], rows: [
    { cells: ['<code>needs_file</code>', '要先把 fd 換成 <code>struct file *</code>'] },
    { cells: ['<code>prep</code>', '提交時呼叫：解析 SQE'] },
    { cells: ['<code>issue</code>', '真正執行；可能被呼叫多次'] },
    { cells: ['<code>pollin</code> / <code>pollout</code>', '回 <code>-EAGAIN</code> 時可以掛 poll'] },
    { cells: ['<code>plug</code>', '一批請求先在 block plug 裡攢著'] },
    { cells: ['<code>async_size</code>', '重試期間要保存的狀態有多大'] } ] })
.p('<code>prep</code> 和 <code>issue</code> 分開是必要的。<code>prep</code> 只在提交時跑一次。<code>issue</code> 可能先跑一次回 <code>-EAGAIN</code>，晚一點在別的地方再跑。')
.p('<code>plug</code> 那一項是批次提交的另一個好處。block 層的 plug 讓同一批的讀寫先留在呼叫者身上，之後一起送下去，可以合併。條件寫在 <code>io_submit_state_start()</code>：這一批超過 2 個才啟用。')
.conclude('<b>手法：差異放進表，骨架只看性質</b>。新增 opcode 就是新增一筆 <code>prep</code>／<code>issue</code> 和幾個布林值。',
  { proof: 'GDB 在 <code>io_nop</code> 下斷點：8 個 NOP 走到它 8 次。', cite: [CORE, 'state->need_plug = max_ios > 2;'] })

.section('提交當下就先不睡地做一次', {
  goal: '資料現成的請求，在呼叫者身上當場做完，不換 thread。',
  problem: '最簡單的非同步做法是把每個請求丟給 worker thread。但很多讀取的資料早在 page cache，抄一下就完了。為它喚醒 worker、換手兩次，可能比工作本身還貴。直接做又有風險：萬一要等，呼叫者就被卡住。' })
.p('答案是<b>先做，但要求不准睡</b>：')
.code({ file: CORE, fn: 'static inline void io_queue_sqe(struct io_kiocb *req, unsigned int extra_flags)', focus: { nb: 'unsigned int issue_flags = IO_URING_F_NONBLOCK |', cd: 'IO_URING_F_COMPLETE_DEFER | extra_flags;', is: 'ret = io_issue_sqe(req, issue_flags);', as: 'io_queue_async(req, issue_flags, ret);' } })
.p('<code>IO_URING_F_NONBLOCK</code> 傳到 opcode 手上。讀取把它翻成 VFS 本來就有的 <code>IOCB_NOWAIT</code>：')
.code({ file: RW, fn: 'static int __io_read(struct io_kiocb *req, struct io_br_sel *sel,', from: 'if (force_nonblock) {', to: 'ret = io_iter_do_read(rw, &io->iter);', toNear: 940,
  focus: { sup: 'if (unlikely(!io_file_supports_nowait(req, EPOLLIN)))', nw: 'kiocb->ki_flags |= IOCB_NOWAIT;', rd: { has: 'ret = io_iter_do_read(rw, &io->iter);', near: 940 } } })
.p('<code>io_iter_do_read()</code> 呼叫的是檔案自己的 <code>read_iter</code>，和 <code>read()</code> 走同一份程式。這就是「沿用同步的檔案程式碼」的做法：<b>不重寫檔案系統，只要求它在會睡的地方改回 <code>-EAGAIN</code></b>。沒有宣告支援的檔案，不試，直接當 <code>-EAGAIN</code>。')
.aside('<p>ext4 的<b>直接 I/O</b> 讀取在 <code>IOCB_NOWAIT</code> 下用 <code>inode_trylock_shared()</code>，拿不到就回 <code>-EAGAIN</code>（buffered 讀取走的是通用的 page cache 程式）。改檔案系統或驅動的讀寫路徑時要知道：在 <code>NOWAIT</code> 下，鎖、記憶體配置、讀中繼資料都不能睡。漏掉一處，症狀是 io_uring 的提交偶爾卡很久，而不是錯誤。</p>', { kind: 'deep' })
.conclude('<b>手法：先樂觀地走快路徑，用 <code>-EAGAIN</code> 表示「要等」</b>。很多「非同步」請求在 <code>io_uring_enter</code> 返回前就做完了。',
  { proof: '<code>run.sh paths</code> 的 A：page cache 命中時 <code>enter=1，回來時 CQ 裡已有 1 筆</code>，trace 只有 <code>submit_req</code>、<code>file_get</code>、<code>complete</code>。', cite: ['fs/ext4/file.c', 'if (!inode_trylock_shared(inode))', 75] })

.section('把一批做完的結果一次寫回去', {
  goal: '8 個當場完成的請求，只公開一次 CQ tail、只歸還一次 SQ head。',
  problem: '每完成一個就寫一次共享的 tail，兩邊的 CPU 會一直搶同一條 cache line。每完成一個就釋放請求、放掉檔案引用，也是重複的固定成本。' })
.p('帶著 <code>IO_URING_F_COMPLETE_DEFER</code> 的完成不立刻寫 CQE，只把請求串到 <code>submit_state.compl_reqs</code>。整批交完後：')
.code({ file: CORE, fn: 'static void io_submit_state_end(struct io_ring_ctx *ctx)', focus: { fl: 'io_submit_flush_completions(ctx);', pl: 'blk_finish_plug(&state->plug);' } })
.p('flush 持一次 CQ 的鎖，逐個填 CQE，最後 store-release 一次 <code>tail</code>。之後 <code>io_submit_sqes()</code> 才歸還 SQ head：')
.code({ file: CORE, fn: 'int io_submit_sqes(struct io_ring_ctx *ctx, unsigned int nr)', from: 'io_submit_state_end(ctx);', to: 'io_commit_sqring(ctx);', focus: { e: 'io_submit_state_end(ctx);', c: 'io_commit_sqring(ctx);' } })
.p('順序的後果：<b>CQE 可能比 <code>sq.head</code> 先被看到</b>。所以 <code>head</code> 只代表 SQE 格子可以重用，跟請求有沒有做完無關。')
.fig({ type: 'memory', id: 'batch', title: '一批 8 個 NOP 的三個時刻', states: [
    { name: '8 個都 issue 完', note: 'CQE 還沒公開', regions: [ { id: 'r', label: 'compl_reqs', sub: '8 個請求', w: 5, cls: 'hot' }, { id: 'c', label: 'cq.tail = 0', w: 3, cls: 'dim' }, { id: 's', label: 'sq.head = 0', w: 3, cls: 'dim' } ] },
    { name: 'flush 之後', note: '一次公開 8 個', regions: [ { id: 'r', label: '請求回快取', w: 5, cls: 'free' }, { id: 'c', label: 'cq.tail = 8', w: 3, cls: 'ok' }, { id: 's', label: 'sq.head = 0', w: 3, cls: 'dim' } ] },
    { name: 'commit 之後', note: 'SQE 格子可以重用', regions: [ { id: 'r', label: '請求回快取', w: 5, cls: 'free' }, { id: 'c', label: 'cq.tail = 8', w: 3, cls: 'ok' }, { id: 's', label: 'sq.head = 8', w: 3, cls: 'ok' } ] } ] })
.aside('<p>SQE 格子會被重用，請求可能還沒開始做（交給 io-wq 或掛 poll）。所以在離開提交路徑之前，需要 SQE 內容的 opcode 要先抄一份：<code>io_req_sqe_copy()</code> 呼叫 <code>sqe_copy</code>。同樣地，字串、<code>iovec</code> 這類指向使用者記憶體的參數要在 <code>prep</code> 抄進核心。<code>features</code> 裡的 <code>IORING_FEAT_SUBMIT_STABLE</code> 就是這個保證：<code>enter</code> 返回後，提交用的描述資料可以丟掉。<b>資料緩衝區不在此列</b>，它要活到 CQE 出現。</p>', { kind: 'deep' })
.conclude('<b>手法：批次內延後公開</b>，一次鎖、一次 release。代價是任何「先完成、立刻讓別人看到」的路徑要自己先 flush。',
  { proof: 'GDB：第一次 flush 前 <code>io_nop 已呼叫 8 次，cq.tail=0</code>；之後 <code>cq.tail=8 sq.head=0</code>。', cite: [CORE, 'Ensure any loads from the SQEs are done at this point,'] })

.verify('<p><code>verify/run.sh ch22-rings-b3</code>：</p><pre>ch22 io_submit_sqes: nr=8 sq.tail=8 sq.head=0 cached_sq_head=0\nch22 io_issue_sqe ud=100 NONBLOCK=1 COMPLETE_DEFER=1 INLINE=1 uring_lock_held=1\nch22 io_issue_sqe ud=107 NONBLOCK=1 COMPLETE_DEFER=1 INLINE=1 uring_lock_held=1\nch22 第一次 flush 前：io_nop 已呼叫 8 次，cq.tail=0\nch22 flush 之後 cq.tail=8 sq.head=0</pre><p>對照目標：8 個請求在呼叫者的 context、持 <code>uring_lock</code>、以不睡模式執行，結果一次公開。整個過程沒有喚醒任何 thread。</p>')
.next('本回實驗裡的 NOP 和命中快取的讀取都當場做完。下回看 <code>io_queue_async()</code>：拿到 <code>-EAGAIN</code> 之後，請求去哪裡。')
.emit();
