'use strict';
const { P, r, series } = require('./_common.js');
const CORE = 'io_uring/io_uring.c';
const SQP = 'io_uring/sqpoll.c';
const RW = 'io_uring/rw.c';
const RSRC = 'io_uring/rsrc.c';
const KB = 'io_uring/kbuf.c';
const NET = 'io_uring/net.c';

P.chapter({ series, n: 5 })

.recall('上回說到：請求在提交者身上收尾，結果寫進 CQ，滿了就排隊。流程通了。這回看每個請求重複付的固定成本，以及五種省法。')

.section('把檔案和緩衝區先登記好', {
  goal: '熱路徑上不再查 fd 表，也不再 pin 使用者的頁。',
  problem: '每個請求要把 fd 換成 <code>struct file *</code> 並拿引用，做完放掉。多 thread 共用檔案表時，這是一次原子操作搶同一條 cache line。直接 I/O 還要把使用者緩衝區的頁 pin 住、做完放開。同一批 fd 和緩衝區一直重複使用，這些都是白做的。' })
.p('<code>IORING_REGISTER_FILES</code> 和 <code>IORING_REGISTER_BUFFERS</code> 一次做完，存進 ring 的表。之後 SQE 用<b>索引</b>指它：加 <code>IOSQE_FIXED_FILE</code>，<code>fd</code> 欄位就是表的索引。')
.code({ file: CORE, fn: 'inline struct file *io_file_get_fixed(struct io_kiocb *req, int fd,', focus: { lk: 'io_ring_submit_lock(ctx, issue_flags);', look: 'node = io_rsrc_node_lookup(&ctx->file_table.data, fd);', ref: 'node->refs++;' } })
.p('<code>node->refs++</code> 不是原子操作。它靠 <code>uring_lock</code> 保護，而提交時本來就持著這把鎖。<b>這就是省下來的部分</b>。引用歸零才真的 <code>fput()</code>：')
.code({ file: 'io_uring/rsrc.h', fn: 'static inline void io_put_rsrc_node(struct io_ring_ctx *ctx, struct io_rsrc_node *node)', focus: { la: 'lockdep_assert_held(&ctx->uring_lock);', dec: 'if (!--node->refs)' } })
.p('所以「取消註冊」或更新某一格時，還在飛的請求繼續握著舊節點，舊檔案到最後一個使用者做完才放掉。固定緩衝區用 <code>READ_FIXED</code>／<code>WRITE_FIXED</code>，kernel 只檢查位址落在登記範圍內：')
.code({ file: RSRC, fn: 'static int io_import_fixed(struct io_kiocb *req,', from: 'ret = validate_fixed_range(buf_addr, len, imu);', to: 'return -EFAULT;', toNear: 1322, title: 'io_import_fixed()（開頭）', focus: { v: 'ret = validate_fixed_range(buf_addr, len, imu);', d: 'if (!(imu->dir & (1 << ddir)))' } })
.aside('<p>登記的緩衝區一直 pin 著，不能 swap，也不容易被搬移（compaction、NUMA balancing）。非特權使用者的 pin 量記在 <code>RLIMIT_MEMLOCK</code> 上。關閉 ring 時 <code>io_ring_ctx_wait_and_kill()</code> 會立刻解除註冊。</p>', { kind: 'deep' })
.conclude('<b>手法：把每次都一樣的查找和 pin 提前做一次</b>，熱路徑只剩索引和非原子計數。代價是記憶體一直佔著。',
  { proof: '<code>run.sh fixed</code>：登記後 <code>close(fd)</code>，用索引 0 讀仍回 4096；超出登記範圍回 <code>res=-14</code>；用原本的 fd 回 <code>res=-9</code>。', cite: [RSRC, 'int io_sqe_files_register(struct io_ring_ctx *ctx, void __user *arg,'] })

.section('讓一個 kernel thread 盯著提交圈', {
  goal: '提交不需要系統呼叫。',
  problem: '批次再大，每批還是要一次 <code>io_uring_enter</code>。開了多種硬體漏洞緩解的機器上，進出 kernel 不便宜。可以讓 kernel 那邊自己來看 <code>sq.tail</code>，但沒事做時不能一直燒 CPU。' })
.p('<code>IORING_SETUP_SQPOLL</code> 建一個 <code>iou-sqp-&lt;pid&gt;</code> thread。它迴圈檢查每個掛上來的 ring，有東西就呼叫同一個 <code>io_submit_sqes()</code>：')
.code({ file: SQP, fn: 'static int __io_sq_thread(struct io_ring_ctx *ctx, struct io_sq_data *sqd,', from: 'if (to_submit || !list_empty(&ctx->iopoll_list)) {', to: 'mutex_unlock(&ctx->uring_lock);', title: '__io_sq_thread()（節錄）',
  focus: { cred: 'creds = override_creds(ctx->sq_creds);', poll: 'io_do_iopoll(ctx, true);', sub: 'ret = io_submit_sqes(ctx, to_submit);' } })
.p('它用建立 ring 的人的 <code>creds</code> 執行，權限不會變大。閒置超過 <code>sq_thread_idle</code>（沒指定是 1 秒）就準備睡。睡之前的順序很講究：')
.code({ file: SQP, fn: 'static int io_sq_thread(void *data)', from: 'bool needs_sched = true;', to: 'if (io_sqring_entries(ctx)) {', title: 'io_sq_thread()（節錄：睡前）',
  focus: { flag: 'atomic_or(IORING_SQ_NEED_WAKEUP,', mb: 'smp_mb__after_atomic();', chk: 'if (io_sqring_entries(ctx)) {' } })
.p('先看睡著以後會怎樣。下圖做三個動作：醒著時寫 tail、睡著時寫 tail、呼叫 <code>enter</code>。看最下面一列有沒有 CQE。')
.fig({ type: 'timeline', id: 'idle', title: '它睡著以後，只寫 tail 沒有人看到',
  alt: 'SQ thread 醒著時，寫 tail 就會被處理。閒置太久，它立起旗標去睡，這時寫 tail 沒有反應，要呼叫 enter 叫醒它才會處理',
  width: 390, height: 262, legend: '橫軸是時間，不按比例。灰色是睡著，這段沒有人看 tail。實測設定閒置 100 ms 就睡，睡著後只寫 tail，過了 200 ms 還是沒有 CQE。',
  items: {
    v1: { shape: 'vline', x: 100, y: 124, h: 188 }, n1: { shape: 'text', x: 100, y: 16, label: '寫 tail', size: 14 },
    v2: { shape: 'vline', x: 230, y: 124, h: 188 }, n2: { shape: 'text', x: 230, y: 16, label: '寫 tail', size: 14 },
    v3: { shape: 'vline', x: 314, y: 124, h: 188 }, n3: { shape: 'text', x: 322, y: 16, label: 'enter 叫醒', size: 14 },
    l1: { shape: 'text', x: 6, y: 54, label: 'SQ', size: 14, anchor: 'start' }, l1b: { shape: 'text', x: 6, y: 72, label: 'thread', size: 14, anchor: 'start' },
    a: { shape: 'bar', x: 58, y: 62, w: 40, h: 28, label: '看' }, a1: { shape: 'bar', x: 102, y: 62, w: 24, h: 28, label: '做', tone: 'ok' },
    a2: { shape: 'bar', x: 128, y: 62, w: 50, h: 28, label: '再看' }, a3: { shape: 'bar', x: 180, y: 62, w: 132, h: 28, tone: 'mute' },
    a3l: { shape: 'text', x: 272, y: 62, label: '睡著', size: 14 }, a4: { shape: 'bar', x: 316, y: 62, w: 68, h: 28, label: '醒來做', tone: 'ok' },
    l2: { shape: 'text', x: 6, y: 118, label: '旗標', size: 14, anchor: 'start' },
    b: { shape: 'bar', x: 58, y: 118, w: 120, h: 28 }, bl: { shape: 'text', x: 140, y: 118, label: '0', size: 14 },
    b1: { shape: 'bar', x: 180, y: 118, w: 132, h: 28, tone: 'warn' }, b1l: { shape: 'text', x: 272, y: 118, label: '要叫醒我', size: 14 },
    b2: { shape: 'bar', x: 316, y: 118, w: 68, h: 28, label: '0' },
    l3: { shape: 'text', x: 6, y: 174, label: 'CQE', size: 14, anchor: 'start' },
    c: { shape: 'text', x: 116, y: 174, label: '有', size: 14, tone: 'ok' }, c1: { shape: 'text', x: 272, y: 174, label: '沒有', size: 14, tone: 'red' }, c2: { shape: 'text', x: 350, y: 174, label: '有', size: 14, tone: 'ok' },
    r: { shape: 'text', x: 6, y: 242, label: '所以寫完 tail，要再看一次旗標。', size: 14, anchor: 'start' } },
  edges: {}, hot: ['a3', 'b1', 'c1'] })
.p('圖裡的旗標是 <code>NEED_WAKEUP</code>。寫完 tail 看到它是 1，就呼叫 <code>enter(SQ_WAKEUP)</code>；是 0 就不用進 kernel。難的是「正要睡」的那一瞬間：')
.p('先立旗標、放完整屏障、<b>再看一次</b> tail。使用者那邊要對稱：寫完 tail、完整屏障、再看旗標。兩邊少任何一個屏障，就可能「使用者沒看到旗標、kernel 沒看到 tail」，請求沒人做。release/acquire 不夠，因為這是「我寫 A 讀 B、你寫 B 讀 A」的情形。Ch9 第 2 回的 <code>sb</code> 圖演過這種情形。')
.fig({ type: 'table', id: 'dekker', title: '兩邊的對稱寫法', cols: ['步驟', '使用者', 'SQ thread'], rows: [
    { cells: ['1. 寫', '<code>sq.tail</code>', '<code>NEED_WAKEUP</code>'] },
    { cells: ['2. 屏障', '完整屏障', '<code>smp_mb__after_atomic()</code>'] },
    { cells: ['3. 讀', '<code>NEED_WAKEUP</code>，有就 <code>enter(SQ_WAKEUP)</code>', '<code>sq.tail</code>，有東西就不睡'] } ] })
.conclude('SQPOLL 只在持續忙碌時省掉系統呼叫。<b>旗標不能不看。</b>代價是一顆在忙時滿載的 CPU。',
  { proof: '<code>run.sh sqpoll</code>：閒置 500 ms 後 <code>NEED_WAKEUP=1</code>；只寫 tail，200 ms 後 CQ 仍是 0 筆；<code>enter(SQ_WAKEUP)</code> 之後 1 筆。GDB 量到 <code>io_submit_sqes</code> 在 <code>iou-sqp</code> thread 裡執行。', cite: [SQP, 'ctx->sq_thread_idle = HZ;'] })

.section('用輪詢代替中斷收磁碟完成', {
  goal: '極低延遲的裝置上，省掉完成中斷。',
  problem: '高速 NVMe 的一次讀取是微秒等級。中斷的進出、喚醒、排程加起來佔很大比例。如果 CPU 本來就打算等，不如直接問裝置「好了沒」。' })
.p('在 <code>IORING_SETUP_IOPOLL</code> 的 ring 上，讀寫一定要是直接 I/O，且檔案要有 <code>->iopoll</code>。讀寫請求帶 <code>IOCB_HIPRI</code> 送下去，完成靠應用程式進 kernel 時去撈：')
.code({ file: RW, fn: 'int io_do_iopoll(struct io_ring_ctx *ctx, bool force_nonspin)', from: 'list_for_each_entry(req, &ctx->iopoll_list, iopoll_node) {', to: 'ret = io_uring_classic_poll(req, &iob, poll_flags);', title: 'io_do_iopoll()（節錄）',
  focus: { loop: 'list_for_each_entry(req, &ctx->iopoll_list, iopoll_node) {', done: 'if (READ_ONCE(req->iopoll_completed))', p: 'ret = io_uring_classic_poll(req, &iob, poll_flags);' } })
.p('block 裝置要有 poll queue 才行。沒有的話，帶 <code>REQ_POLLED</code> 的 bio 直接以「不支援」結束：')
.code({ file: 'block/blk-mq.c', fn: 'void blk_mq_submit_bio(struct bio *bio)', from: 'if ((bio->bi_opf & REQ_POLLED) && !blk_mq_can_poll(q)) {', to: 'bio_endio_status(bio, BLK_STS_NOTSUPP);', toNear: 3177, title: 'blk_mq_submit_bio()（節錄）' })
.p('注意這個錯誤出現在 <b>CQE 的 <code>res</code></b>，不是 setup 或 enter。IOPOLL ring 上的非 I/O 操作（沒標 <code>.iopoll</code>）更早失敗，在提交檢查時就不過，結果同樣寫在 CQE，<code>res</code> 是 <code>-EINVAL</code>。')
.aside('<p>NVMe 用 module 參數 <code>nvme.poll_queues</code>、virtio-blk 用 <code>virtio_blk.poll_queues</code> 開 poll queue。<code>IORING_SETUP_HYBRID_IOPOLL</code> 先睡一小段再開始輪詢，省 CPU。IOPOLL 和 SQPOLL 可以一起開，輪詢改由 SQ thread 做。</p>', { kind: 'deep' })
.conclude('IOPOLL 把「誰通知誰」反過來。<b>需要裝置和驅動配合</b>，而且 CPU 在等的時候不能做別的事。本章不量效能：QEMU 的數字沒有意義。',
  { proof: '<code>run.sh iopoll</code>：<code>iopoll: user_data=1 res=-95</code>（<code>EOPNOTSUPP</code>）。<code>POLLQ=1 run.sh iopoll</code>：<code>res=4096</code>。', cite: [RW, 'if (!(kiocb->ki_flags & IOCB_DIRECT) || !file->f_op->iopoll)'] })

.section('把有先後關係的請求串起來', {
  goal: '「寫完才 fsync」這種順序一次交出去，不用在使用者空間等。',
  problem: '同一批 SQE 之間沒有順序保證。有些操作就是有依賴。如果每一步都收 CQE 再交下一步，批次就沒了。' })
.p('SQE 加 <code>IOSQE_IO_LINK</code>，下一個 SQE 接在它後面。提交時只有鏈頭會 issue：')
.code({ file: CORE, fn: 'static inline int io_submit_sqe(struct io_ring_ctx *ctx, struct io_kiocb *req,', from: 'if (unlikely(link->head)) {', to: 'goto fallback;', title: 'io_submit_sqe()（節錄：組鏈）',
  focus: { add: 'link->last->link = req;', more: 'if (req->flags & IO_REQ_LINK_FLAGS)', fl: 'req = link->head;' } })
.p('前一個完成、回收時，<code>io_queue_next()</code> 把下一個排成 task_work。前一個<b>失敗</b>時，後面整串以 <code>-ECANCELED</code> 結束。')
.p('下圖比較三條鏈。看第一個只讀到 10 byte 時，後面的請求怎麼了。')
.fig({ type: 'tree', id: 'lnk', title: '讀不滿也算失敗，後面整串取消',
  alt: '讀滿時下一個照常執行。只讀到 10 byte 時，IO_LINK 後面兩個都被取消，IO_HARDLINK 的下一個照常執行',
  width: 390, height: 290, legend: '三種情形都是實測，每次要求讀 4096 byte。箭頭是鏈的順序。灰色是沒有執行，CQE 的結果是 -125（ECANCELED）。',
  items: {
    t1: { shape: 'text', x: 12, y: 18, label: 'IO_LINK，讀滿', size: 14, anchor: 'start' },
    a0: { shape: 'box', x: 65, y: 58, w: 104, h: 52, label: '讀取', sub: '4096', tone: 'ok' }, a1: { shape: 'box', x: 195, y: 58, w: 104, h: 52, label: '第 2 個', sub: '執行了', tone: 'ok' },
    t2: { shape: 'text', x: 12, y: 114, label: 'IO_LINK，只讀到 10', size: 14, anchor: 'start' },
    b0: { shape: 'box', x: 65, y: 154, w: 104, h: 52, label: '讀取', sub: '10，算失敗', tone: 'red' }, b1: { shape: 'box', x: 195, y: 154, w: 104, h: 52, label: '第 2 個', sub: '取消 -125', tone: 'mute' }, b2: { shape: 'box', x: 325, y: 154, w: 104, h: 52, label: '第 3 個', sub: '取消 -125', tone: 'mute' },
    t3: { shape: 'text', x: 12, y: 210, label: 'IO_HARDLINK，只讀到 10', size: 14, anchor: 'start' },
    c0: { shape: 'box', x: 65, y: 250, w: 104, h: 52, label: '讀取', sub: '10，算失敗', tone: 'red' }, c1: { shape: 'box', x: 195, y: 250, w: 104, h: 52, label: '第 2 個', sub: '執行了', tone: 'ok' } },
  edges: { x: { from: 'a0', to: 'a1' }, y: { from: 'b0', to: 'b1' }, y2: { from: 'b1', to: 'b2' }, z: { from: 'c0', to: 'c1' } }, hot: ['b1', 'b2', 'c1'] })
.p('讀寫的結果不等於要求的長度，就標記為失敗：')
.code({ file: RW, fn: 'static void __io_complete_rw_common(struct io_kiocb *req, long res)', focus: { eq: 'if (res == req->cqe.res)', f: 'req_set_fail(req);' } })
.p('鏈只保證<b>順序</b>，不傳資料。讀到的長度不會自動變成下一個寫入的長度。')
.conclude('<code>IO_LINK</code> 是「成功才繼續」，短讀寫也算不成功。<b>需要無論如何都做時用 <code>IO_HARDLINK</code></b>。',
  { proof: '<code>run.sh link</code>：<code>soft: user_data=2 res=-125</code>；<code>hard: user_data=2 res=0</code>。' })

.section('讓一個請求持續產生結果', {
  goal: '一個 accept 或 recv 的 SQE，每來一個事件出一個 CQE。',
  problem: '伺服器的接收是「做完馬上再交一個一模一樣的」。每次重交要付一次準備和掛 poll 的成本。另外，一萬個閒置連線如果各自先給一個緩衝區，大部分記憶體在空等。' })
.p('兩個機制一起解決。<b>multishot</b>：請求做完不結束，CQE 帶 <code>IORING_CQE_F_MORE</code> 表示後面還有。<b>provided buffer ring</b>：應用程式另外登記一圈緩衝區，資料<b>到了</b>kernel 才挑一個：')
.code({ file: KB, fn: 'static struct io_br_sel io_ring_buffer_select(struct io_kiocb *req, size_t *len,', from: 'tail = smp_load_acquire(&br->tail);', to: 'req->buf_index = READ_ONCE(buf->bid);',
  focus: { t: 'tail = smp_load_acquire(&br->tail);', e: 'if (unlikely(tail == head))', ok: 'if (unlikely(!access_ok(sel.addr, *len))) {', bid: 'req->buf_index = READ_ONCE(buf->bid);' } })
.p('這又是一個共享的圈：應用程式寫 <code>tail</code>，kernel 推進自己的 <code>head</code>。挑中的緩衝區編號放在 <code>cqe.flags</code> 高 16 位。收完一次，multishot 這樣決定要不要繼續：')
.code({ file: NET, fn: 'static inline bool io_recv_finish(struct io_kiocb *req,', from: 'if ((req->flags & REQ_F_APOLL_MULTISHOT) && !mshot_finished &&', to: 'return false;', toNear: 937, title: 'io_recv_finish()（節錄）',
  focus: { post: 'io_req_post_cqe(req, sel->val, cflags | IORING_CQE_F_MORE)) {', cap: 'if (sr->nr_multishot_loops++ < MULTISHOT_MAX_RETRY &&' } })
.p('<code>MULTISHOT_MAX_RETRY</code>（32）讓一個很忙的 socket 不能獨佔 task_work。緩衝區用完時，請求以 <code>-ENOBUFS</code> 結束，<b>沒有 <code>F_MORE</code></b>。應用程式要補緩衝區、重新交。')
.p('下圖把整個過程走一遍。看請求什麼時候還在，什麼時候結束。')
.fig({ type: 'anim', id: 'br', title: '交一次，收很多次，直到緩衝區用完',
  alt: '一個 recv 請求收到兩則訊息，各用掉一個緩衝區，CQE 都標「還有」。緩衝區用完時請求結束，應用程式補回緩衝區後還要重新交',
  width: 390, height: 250, legend: '假設圈裡只有 2 個緩衝區，socket 是 Unix datagram。剛交時和收完第 1 則之後，kernel 也會先挑一次，沒資料就放回，圖中省略。程式碼節錄自 2 個函式；第 1、8 步是應用程式的動作，沒有重點行。',
  code: { cite: 'io_uring/net.c',
    lines: ['// 挑：io_recv_buf_select()', '*sel = io_buffer_select(req, …);', 'if (!sel->addr)', '    return -ENOBUFS;', '// 收完或失敗：io_recv_finish()', 'cflags |= io_put_kbuf(req, …);', 'if (… && !mshot_finished &&', '    io_req_post_cqe(… F_MORE)) {', '    … return …;  // 請求還在', '}', 'io_req_set_res(req, sel->val, cflags);'],
    src: [[], '*sel = io_buffer_select(req, &len, sr->buf_group, issue_flags);', null, null, [], 'cflags |= io_put_kbuf(req, consumed, sel->buf_list);', 'if ((req->flags & REQ_F_APOLL_MULTISHOT) && !mshot_finished &&', 'io_req_post_cqe(req, sel->val, cflags | IORING_CQE_F_MORE)) {', ['return false;', 'return true;'], null, null] },
  items: {
    rq: { shape: 'box', x: 88, y: 34, w: 160, h: 52, label: 'recv 請求', sub: '等訊息', tone: 'accent' }, ms: { shape: 'box', x: 300, y: 34, w: 160, h: 52, label: 'socket', sub: '沒有訊息' },
    l1: { shape: 'text', x: 8, y: 118, label: '緩衝區', size: 14, anchor: 'start' },
    b0: { shape: 'box', x: 120, y: 118, w: 96, h: 46, label: '0 號', sub: '空的', tone: 'ok' }, b1: { shape: 'box', x: 224, y: 118, w: 96, h: 46, label: '1 號', sub: '空的', tone: 'ok' },
    hd: { shape: 'text', x: 288, y: 108, label: 'head = 0', size: 14, anchor: 'start' }, tl: { shape: 'text', x: 288, y: 130, label: 'tail = 2', size: 14, anchor: 'start' },
    l2: { shape: 'text', x: 8, y: 174, label: 'CQE', size: 14, anchor: 'start' },
    c1: { shape: 'text', x: 72, y: 174, label: '—', size: 14, anchor: 'start' }, c2: { shape: 'text', x: 72, y: 202, label: '—', size: 14, anchor: 'start' }, c3: { shape: 'text', x: 72, y: 230, label: '—', size: 14, anchor: 'start' } },
  edges: { p0: { from: 'rq', to: 'b0' } }, hidden: ['p0'],
  steps: [
    { say: '應用程式交一個 recv，圈裡放了兩個空的緩衝區。請求等訊息，等的時候不佔緩衝區。', hot: ['rq', 'b0', 'b1'] },
    { say: '第 1 則訊息到了。kernel 這時才從 head 那格挑緩衝區：0 號。', line: 1, set: { rq: { sub: '收第 1 則' }, ms: { sub: '第 1 則' }, b0: { sub: '挑中' } }, show: ['p0'], hot: ['p0', 'b0'] },
    { say: '資料收進 0 號，head 往前一格。這個緩衝區用掉了。', line: 5, set: { ms: { sub: '沒有訊息' }, b0: { sub: '第 1 則', tone: 'warn' }, hd: { label: 'head = 1' } }, hide: ['p0'], hot: ['b0', 'hd'] },
    { say: '寫一個 CQE，帶 F_MORE，意思是「後面還有」。請求沒有結束，繼續等。', line: 7, set: { c1: { label: '用了 0 號，還有' }, rq: { sub: '等訊息' } }, hot: ['c1', 'rq'] },
    { say: '第 2 則照同樣的步驟，用掉 1 號，再寫一個 CQE。應用程式沒有重新交請求。', line: 7, set: { b1: { sub: '第 2 則', tone: 'warn' }, hd: { label: 'head = 2' }, c2: { label: '用了 1 號，還有' } }, hot: ['b1', 'hd', 'c2'] },
    { say: '這種 socket 不說還剩多少，所以 kernel 不等通知就再試一次。試讀前要先挑緩衝區，但 head 已經等於 tail，挑不到，回傳 -ENOBUFS。', line: 3, set: { rq: { sub: '挑不到緩衝區' } }, hot: ['rq', 'hd', 'tl'] },
    { say: '出錯時 mshot_finished 成立，不走 F_MORE 那段。最後一個 CQE 沒有「還有」，請求結束。', line: 10, set: { c3: { label: '-ENOBUFS，沒有「還有」', tone: 'red' }, rq: { sub: '結束', tone: 'mute' } }, hot: ['c3', 'rq'] },
    { say: '應用程式用完資料，把兩個緩衝區放回圈裡、推 tail。請求還是結束的，要再交一個 recv。', set: { b0: { sub: '空的', tone: 'ok' }, b1: { sub: '空的', tone: 'ok' }, tl: { label: 'tail = 4' } }, hot: ['b0', 'b1', 'tl'] } ] })
.p('所以補緩衝區和重新交是兩件事，少一件都收不到。本節量測用 Unix datagram socket 和 4 個緩衝區：第 4 次 send 用掉最後一個，kernel 馬上又去挑，所以同時多一個 <code>-105</code>（<code>ENOBUFS</code>）的 CQE。')
.p('TCP 不一樣。它會回報 socket 裡還剩多少，收空時 kernel 就回去等通知。緩衝區剛好用完時不會馬上看到 <code>-ENOBUFS</code>，要等下一筆資料到了才會。實測給 2 個緩衝區：前 2 次 send 各得到一個帶 <code>F_MORE</code> 的 CQE，停 1 秒沒有新的 CQE，第 3 次 send 之後才出現 <code>-105</code>（<code>run.sh mshot-tcp</code>）。', { cite: [[NET, 'if (cflags & IORING_CQE_F_SOCK_NONEMPTY || kmsg->msg.msg_inq < 0) {'], ['net/ipv4/tcp.c', 'msg->msg_inq = tcp_inq_hint(sk);']] })
.conclude('<b>手法：把「重新提交」和「事先配緩衝區」都拿掉。</b>處理 CQE 的程式一定要看 <code>F_MORE</code>：沒有就是這個請求結束了。',
  { proof: '<code>run.sh mshot</code>：1 個 SQE，4 次 send 得到 4 個 <code>MORE=1</code> 的 CQE（bid 0～3）；第 4 次同時多一個 <code>res=-105</code>（<code>ENOBUFS</code>）、<code>MORE=0</code>。', cite: [NET, 'mshot_finished = ret <= 0;'] })

.section('從外面看出一個 ring 在做什麼', {
  goal: '服務變慢或卡住時，不改程式就知道請求停在哪。',
  problem: '這些省法都減少了系統呼叫。<code>strace</code> 因此幾乎看不到東西：提交是寫記憶體，SQPOLL 模式下連 <code>enter</code> 都沒有。需要別的觀察點。' })
.p('第一個是 <code>/proc/&lt;pid&gt;/fdinfo/&lt;ring fd&gt;</code>。它列出 SQ／CQ 的 index、還沒收的 CQE、SQ thread 的 CPU 時間、登記的檔案和緩衝區，以及下面兩段：')
.code({ file: 'io_uring/fdinfo.c', fn: 'static void __io_uring_show_fdinfo(struct io_ring_ctx *ctx, struct seq_file *m)', from: 'seq_puts(m, "PollList:\\n");', to: 'seq_puts(m, "CqOverflowList:\\n");', title: '__io_uring_show_fdinfo()（節錄）',
  focus: { pl: 'seq_puts(m, "PollList:\\n");', op: 'seq_printf(m, "  op=%d, task_works=%d\\n", req->opcode,' } })
.p('<code>PollList</code> 是掛在 poll 上等事件的請求。<code>op=</code> 是 opcode 編號。io_uring 的欄位要拿到 <code>uring_lock</code> 才印得出來，而且用 <code>mutex_trylock</code>：<b>拿不到就只剩 <code>pos</code>、<code>flags</code> 這幾行通用欄位</b>。看不到 io_uring 的欄位，不代表 ring 是空的。', { cite: ['fs/proc/fd.c', 'file->f_op->show_fdinfo(m, file);'] })
.p('第二個是 tracepoint（<code>events/io_uring/</code>）。前幾回用的就是它。')
.fig({ type: 'table', id: 'diag', title: '症狀對照', cols: ['看到', '代表', '下一步'], rows: [
    { cells: ['很多 <code>iou-wrk</code> thread', '請求走最慢的路', '查是不是 ext4 buffered 寫入、fsync、或檔案不支援 NOWAIT'] },
    { cells: ['<code>queue_async_work</code> 很多', '同上', '看 opcode 和目標檔案'] },
    { cells: ['<code>cqe_overflow</code>', 'CQ 收得太慢', '限制在飛數量或加大 CQ（<code>IORING_SETUP_CQSIZE</code>）'] },
    { cells: ['<code>PollList</code> 一直在', '對端沒送資料', '考慮 linked timeout 或取消'] },
    { cells: ['CQ 不動、行程在使用者空間轉', 'DEFER_TASKRUN 沒呼叫 enter，或 SQPOLL 睡著', '檢查 <code>sq_flags</code>'] } ] })
.conclude('<b>先看請求走哪條路，再談調效能。</b><code>fdinfo</code> 看目前停在哪，tracepoint 看走過哪裡。',
  { proof: '<code>run.sh overflow</code>：<code>SqTail: 20</code>、<code>CqTail: 8</code>、<code>CqOverflowList</code> 從 <code>user_data=9</code> 開始。<code>run.sh cancel</code>：<code>PollList</code> 有 <code>op=22, task_works=0</code>（22 是 <code>IORING_OP_READ</code>）。', cite: ['io_uring/fdinfo.c', 'if (mutex_trylock(&ctx->uring_lock)) {'] })

.verify('<p><code>apps/ch22-lab/run.sh fixed sqpoll link mshot iopoll</code>（節錄）：</p><pre>fixed file + fixed buf: user_data=1 res=4096\n閒置 500 ms 後 NEED_WAKEUP=1\n只寫 tail、不叫醒，200 ms 後 CQ 裡有 0 筆\nsoft: user_data=2 res=-125\n第 4 次 send 之後收到：res=-105 flags=0x0 MORE=0\niopoll: user_data=1 res=-95</pre><p>對照目標：五種省法各拿掉一項固定成本，各帶一個使用者一定要處理的條件：記憶體常駐、喚醒旗標、裝置要有 poll queue、短讀寫斷鏈、<code>F_MORE</code> 與緩衝區用完。</p>')
.next('機制講完了。最後一回換個角度：這個介面能做的事幾乎等於整個系統呼叫表，誰來管它？')
.emit();
