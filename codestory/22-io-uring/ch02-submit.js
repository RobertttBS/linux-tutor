'use strict';
const { P, r, series } = require('./_common.js');
const CORE = 'io_uring/io_uring.c';
const TYPES = 'include/linux/io_uring_types.h';
const RW = 'io_uring/rw.c';
const OP = 'io_uring/opdef.c';

// 補圖用的簡寫：T 置中文字，L 靠左文字，B 方塊，bar 時間區間，V 某一刻，E 箭頭，three 一排三格
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, label, ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, label, tone });
const V = (x, y, h) => ({ shape: 'vline', x, y, h });
const E = (from, to) => ({ from, to });
const three = (p, y, labs, tone) => Object.fromEntries(labs.map((l, i) => [p + i, B(112 + 64 * i, y, 56, 38, l, { tone })]));

P.chapter({ series, n: 2 })

.recall('上回說到：使用者把請求寫進 SQE、索引放進 SQ ring、移動 <code>tail</code>，再呼叫一次 <code>io_uring_enter()</code>。回來時 8 個 NOP 的 CQE 已經在 CQ ring 裡。這回看中間發生什麼。')

.section('用一個入口同時做提交和等待', {
  goal: '一次進 kernel，先交 N 個，再視需要等 M 個完成。',
  problem: '提交和等結果如果是兩個系統呼叫，一輪批次至少進 kernel 兩次。大部分事件迴圈本來就是「把手上的交出去，然後睡到有事做」。' })
.p('<code>io_uring_enter(fd, to_submit, min_complete, flags, …)</code>。沒有開 SQPOLL 時，提交的部分長這樣：')
.code({ file: CORE, fn: 'SYSCALL_DEFINE6(io_uring_enter, unsigned int, fd, u32, to_submit,', from: '} else if (to_submit) {', to: 'mutex_unlock(&ctx->uring_lock);', toNear: 2931,
  title: 'io_uring_enter()（節錄：一般模式的提交）',
  focus: { add: 'ret = io_uring_add_tctx_node(ctx);', lk: { has: 'mutex_lock(&ctx->uring_lock);', near: 2907 }, sub: 'ret = io_submit_sqes(ctx, to_submit);', short: 'if (ret != to_submit) {', tw: '(void)io_run_local_work_locked(ctx, min_complete);' } })
.p('整批提交都在 <code>ctx->uring_lock</code> 這把 mutex 底下。它保護的是這個 ring 的提交狀態、請求快取、已註冊的資源。一批只鎖一次。')
.p('<code>ret != to_submit</code> 那一段是容易漏掉的語意：<b>沒有全部交出去時，直接返回，不等完成事件</b>。回傳值是實際交出的個數。應用程式要比較它。')
.p('下圖比較全部交出去、中途停下兩種情形，看回傳值和要不要等：')
.fig({ type: 'tree', id: 'enter', title: '交得不夠數，就不等了',
  alt: '要交 8 個、等 8 個。左邊 8 個都交出去，等完成後回 8。右邊假設第 6 個檢查不過，停在那裡，馬上回 6，不等完成',
  width: 390, height: 330, legend: '沒有開 SQPOLL，也沒有開 SUBMIT_ALL。右邊只談提交時檢查不過，而且沒有用 link；通過檢查、執行時才失敗的請求，不會讓提交停下來。',
  items: { c: B(195, 34, 250, 48, 'io_uring_enter', { sub: '交 8 個，等 8 個完成', tone: 'accent' }), s: B(195, 114, 250, 48, '一個一個交', { sub: '整批只拿一次 uring_lock' }),
    a: B(100, 204, 172, 52, '8 個都交出去了', { tone: 'ok' }), b: B(290, 204, 172, 52, '假設第 6 個檢查不過', { sub: '停。這個也算交了', tone: 'red' }),
    a2: B(100, 292, 172, 52, '等 8 個完成', { sub: '然後回 8' }), b2: B(290, 292, 172, 52, '馬上回 6，不等', { sub: '第 7、8 個還在 SQ' }) },
  edges: { e: E('c', 's'), l: E('s', 'a'), r: E('s', 'b'), l2: E('a', 'a2'), r2: E('b', 'b2') }, hot: ['b2'] })
.p('等待由 <code>io_cqring_wait()</code> 做，要全部交出去，而且帶 <code>IORING_ENTER_GETEVENTS</code> 旗標，才會走到。')
.aside('<p>fd 也可以先用 <code>IORING_REGISTER_RING_FDS</code> 註冊成 per-task 的索引，加 <code>IORING_ENTER_REGISTERED_RING</code> 旗標。多 thread 程式的 <code>fget()</code> 要動共用的引用計數，這個旗標省掉那一步。</p>', { kind: 'deep' })
.conclude('提交和等待合在一次呼叫。<b>回傳值是交出的 SQE 數，不是完成數</b>；少於要求時不會進入等待。',
  { proof: '<code>verify/run.sh ch22-rings-b3</code>：<code>io_submit_sqes: nr=8 sq.tail=8 sq.head=0 cached_sq_head=0</code>。', cite: [CORE, 'ret = io_submit_sqes(ctx, to_submit);'] })

.section('把一格 SQE 變成 kernel 自己的請求', {
  goal: '每個 SQE 對到一個 kernel 物件，欄位只從使用者記憶體讀一次並驗證。',
  problem: 'SQE 在共享記憶體裡，使用者隨時能改。請求可能要很久以後才做完。kernel 不能一直指著那格，也不能相信裡面的值。' })
.p('每個請求是一個 <code>struct io_kiocb</code>。它從 ring 自己的快取拿，做完放回去。開頭幾個欄位：')
.code({ file: TYPES, fn: 'struct io_kiocb {', from: 'union {', to: 'struct io_uring_task		*tctx;', title: 'struct io_kiocb（前半）',
  focus: { f: 'struct file		*file;', op: 'u8				opcode;', fl: 'io_req_flags_t			flags;', cqe: 'struct io_cqe			cqe;', ctx: 'struct io_ring_ctx		*ctx;', tc: 'struct io_uring_task		*tctx;' } })
.p('<code>cqe</code> 在請求裡先放一份：<code>user_data</code> 提交時就抄好，<code>res</code> 做完才填。<code>tctx</code> 記「誰交的」，之後要在那個 thread 上收尾。填這些欄位的是 <code>io_init_req()</code>：')
.code({ file: CORE, fn: 'static int io_init_req(struct io_ring_ctx *ctx, struct io_kiocb *req,', from: 'req->ctx = ctx;', to: 'def = &io_issue_defs[req->opcode];',
  focus: { op: 'req->opcode = READ_ONCE(sqe->opcode);', fl: 'sqe_flags = READ_ONCE(sqe->flags);', ud: 'req->cqe.user_data = READ_ONCE(sqe->user_data);', chk: 'if (unlikely(req->opcode >= IORING_OP_LAST)) {', ns: 'req->opcode = array_index_nospec(req->opcode, IORING_OP_LAST);' } })
.p('要留下來用的欄位都用 <code>READ_ONCE</code> 抄一次。opcode 先檢查範圍，再用它當索引。後面還會擋掉不認得的旗標、opcode 不支援的 <code>ioprio</code>、IOPOLL ring 上不能輪詢的操作。檢查不過的請求<b>仍然會產生一個 CQE</b>，<code>res</code> 是負的錯誤碼。')
.p('為什麼只能讀一次？下圖讓另一個 thread 在檢查之後改掉 opcode：')
.fig({ type: 'timeline', id: 'fetch', title: '抄一次再檢查，之後別人改也沒用',
  alt: '假設 kernel 每次都重讀：檢查時讀到 22，通過；應用程式改成 200，查表時讀到 200 就越界。實際只抄一次，檢查和查表用的是同一份副本 22',
  width: 390, height: 260, legend: '示意，長短不代表時間。opcode 22 是讀取；這一版只有 0 到 64，200 超出範圍。',
  items: { v: V(196, 52, 36), va: V(196, 86, 32), vb: V(196, 194, 60), vt: T(196, 18, '另一個 thread 把 22 改成 200', { size: 13 }),
    t1: L(8, 54, '假設：每次用都重讀'), a1: bar(24, 104, 86, '讀到 22'), a2: bar(108, 188, 86, '檢查通過', 'ok'), a3: bar(204, 288, 86, '讀到 200', 'red'), a4: bar(292, 382, 86, '查表越界', 'red'),
    r1: L(24, 120, '檢查的和使用的不是同一個值', { tone: 'red' }),
    t2: L(8, 176, '實際：抄一次'), b1: bar(24, 104, 208, '抄下 22', 'accent'), b2: bar(108, 188, 208, '檢查通過', 'ok'), b3: bar(204, 382, 208, '用副本 22 查表', 'ok'),
    r2: L(24, 242, '共享記憶體變成 200，已經沒有影響', { tone: 'ok' }) },
  edges: {}, hot: ['a3', 'b3'] })
.p('所以檢查和使用的都要是 <code>req->opcode</code> 這份副本，不能回頭再讀 <code>sqe->opcode</code>。')
.aside('<p>未知旗標直接拒絕（<code>enforce forwards compatibility</code>）是刻意的：舊 kernel 不能默默忽略新程式要求的行為。新增 SQE 欄位時也一樣，<code>prep</code> 函式要檢查自己不用的欄位是 0，之後才有辦法給它們意義。</p>', { kind: 'note' })
.conclude('<b>手法：把不可信的輸入在邊界一次抄成 kernel 物件</b>。改 <code>prep</code> 函式時，每個欄位讀一次；之後只用 kernel 裡的副本。',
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
.p('下圖把做完、寫進 CQ 格子、公開拆開來看。注意 <code>cq.tail</code> 只動一次：')
.fig({ type: 'anim', id: 'batch', title: '一批做完，才一次公開',
  alt: '三個請求逐一做完，先串在 kernel 裡。整批交完才寫進 CQ，然後推一次 cq.tail，收回請求，最後推 sq.head',
  width: 390, height: 250, legend: '用 3 個 NOP 舉例，灰色格子是空的。第 1 步是起點，沒有對應的程式碼。程式碼節錄自 4 個函式，有縮短。',
  code: { cite: CORE, lines: [
      '// 每個請求：不睡地做一次之後', 'if (ret == IOU_COMPLETE)', '    if (… & IO_URING_F_COMPLETE_DEFER)', '        io_req_complete_defer(req);',
      '// 整批交完：每個請求填一格 CQE', 'if (… && !io_fill_cqe_req(ctx, req))', '    // CQ 沒有空格才進來',
      '// 全部填完之後', 'io_commit_cqring(ctx);', 'if (!wq_list_empty(…))', '    io_free_batch_list(ctx, …);', 'io_commit_sqring(ctx);'],
    src: [[], 'if (ret == IOU_COMPLETE) {', 'if (issue_flags & IO_URING_F_COMPLETE_DEFER)', null,
      [], ['if (!(req->flags & (REQ_F_CQE_SKIP | REQ_F_REISSUE)) &&', 'unlikely(!io_fill_cqe_req(ctx, req))) {'], [],
      [], null, 'if (!wq_list_empty(&state->compl_reqs)) {', 'io_free_batch_list(ctx, state->compl_reqs.first);', null] },
  items: { l1: L(8, 34, 'SQ'), ...three('s', 34, ['A', 'B', 'C'], 'accent'), sh: L(280, 34, 'sq.head = 0'),
    l2: L(8, 104, '先串著'), ...three('k', 104, ['', '', ''], 'mute'), l2n: L(280, 104, '在 kernel 裡', { size: 13 }),
    l3: L(8, 174, 'CQ'), ...three('c', 174, ['', '', ''], 'mute'), ct: L(280, 174, 'cq.tail = 0'),
    see: T(195, 226, '應用程式看到：0 個完成') },
  edges: {},
  steps: [
    { say: 'SQ 裡有三個請求。kernel 還沒開始。', hot: ['s0', 's1', 's2'] },
    { say: 'A 當場做完。結果先串在 kernel 裡，CQ 沒有動。', line: 3, set: { k0: { label: 'A', tone: 'ok' } }, hot: ['k0'] },
    { say: 'B、C 也一樣，做一個串一個。三個都做完了，應用程式還是看不到。', line: 3, set: { k1: { label: 'B', tone: 'ok' }, k2: { label: 'C', tone: 'ok' } }, hot: ['k1', 'k2'] },
    { say: '整批交完，三個結果寫進 CQ 的格子。tail 還沒動，所以還是看不到。', line: 5, set: { c0: { label: 'A', tone: 'ok' }, c1: { label: 'B', tone: 'ok' }, c2: { label: 'C', tone: 'ok' } }, hot: ['c0', 'c1', 'c2'] },
    { say: '推一次 cq.tail，三個結果同時公開。', line: 8, set: { ct: { label: 'cq.tail = 3', tone: 'ok' }, see: { label: '應用程式看到：3 個完成', tone: 'ok' } }, hot: ['ct', 'see'] },
    { say: '串著的請求用完了，收回快取，給下一批用。', line: 10, set: { k0: { label: '', tone: 'mute' }, k1: { label: '', tone: 'mute' }, k2: { label: '', tone: 'mute' } }, hot: ['k0', 'k1', 'k2'] },
    { say: '最後才推 sq.head，SQ 的格子可以重用。所以結果比 sq.head 早被看到。', line: 11, set: { sh: { label: 'sq.head = 3', tone: 'ok' }, s0: { label: '', tone: 'mute' }, s1: { label: '', tone: 'mute' }, s2: { label: '', tone: 'mute' } }, hot: ['sh', 's0', 's1', 's2'] } ] })
.p('實驗交 8 個 NOP，量到同樣的順序：8 個都做完時 <code>cq.tail</code> 還是 0；flush 之後 <code>cq.tail</code> 是 8，<code>sq.head</code> 仍是 0。')
.aside('<p>SQE 格子會被重用，請求可能還沒開始做（交給 io-wq 或掛 poll）。所以在離開提交路徑之前，需要 SQE 內容的 opcode 要先抄一份：<code>io_req_sqe_copy()</code> 呼叫 <code>sqe_copy</code>。同樣地，字串、<code>iovec</code> 這類指向使用者記憶體的參數要在 <code>prep</code> 抄進 kernel。<code>features</code> 裡的 <code>IORING_FEAT_SUBMIT_STABLE</code> 就是這個保證：<code>enter</code> 返回後，提交用的描述資料可以丟掉。<b>資料緩衝區不在此列</b>，它要活到 CQE 出現。</p>', { kind: 'deep' })
.conclude('<b>手法：批次內延後公開</b>，一次鎖、一次 release。代價是任何「先完成、立刻讓別人看到」的路徑要自己先 flush。',
  { proof: 'GDB：第一次 flush 前 <code>io_nop 已呼叫 8 次，cq.tail=0</code>；之後 <code>cq.tail=8 sq.head=0</code>。', cite: [CORE, 'Ensure any loads from the SQEs are done at this point,'] })

.verify('<p><code>verify/run.sh ch22-rings-b3</code>：</p><pre>ch22 io_submit_sqes: nr=8 sq.tail=8 sq.head=0 cached_sq_head=0\nch22 io_issue_sqe ud=100 NONBLOCK=1 COMPLETE_DEFER=1 INLINE=1 uring_lock_held=1\nch22 io_issue_sqe ud=107 NONBLOCK=1 COMPLETE_DEFER=1 INLINE=1 uring_lock_held=1\nch22 第一次 flush 前：io_nop 已呼叫 8 次，cq.tail=0\nch22 flush 之後 cq.tail=8 sq.head=0</pre><p>對照目標：8 個請求在呼叫者的 context、持 <code>uring_lock</code>、以不睡模式執行，結果一次公開。整個過程沒有喚醒任何 thread。</p>')
.next('本回實驗裡的 NOP 和命中快取的讀取都當場做完。下回看 <code>io_queue_async()</code>：拿到 <code>-EAGAIN</code> 之後，請求去哪裡。')
.emit();
