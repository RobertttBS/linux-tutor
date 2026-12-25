'use strict';
const { P, r, series } = require('./_common.js');
const CORE = 'io_uring/io_uring.c';
const TYPES = 'include/linux/io_uring_types.h';
const AIO = 'fs/aio.c';

P.chapter({ series, n: 1 })

.section('先看舊方法各缺哪一塊', {
  goal: '知道新介面要補的洞是什麼。',
  problem: '最直接的 I/O 是 <code>read()</code>：一次呼叫做一件事，資料沒到就讓呼叫的 thread 睡著。要同時等一萬個連線，就得有很多 thread，或另外想辦法。在 io_uring 之前，Linux 有兩個「另外的辦法」。' })
.p('第一個是 <code>epoll</code>。它回答的問題是「哪個 fd 現在<b>可以</b>讀了」。這叫 <b>readiness</b>。讀的動作還是你自己用 <code>read()</code> 做。它也只接受能回報 readiness 的檔案。一般檔案沒有這個能力，<code>epoll_ctl()</code> 直接拒絕：')
.code({ file: 'fs/eventpoll.c', fn: 'int do_epoll_ctl_file(struct file *f, int op, struct epoll_key *tf,', from: 'if (!file_can_poll(tf->file))', to: 'return -EPERM;', title: 'do_epoll_ctl_file()（節錄）', focus: { p: 'if (!file_can_poll(tf->file))' } })
.p('第二個是 Linux AIO（<code>io_submit()</code>）。它回答的是 <b>completion</b>：交出請求，之後收「做完了」的事件。問題在實作。<code>io_submit()</code> 處理讀取時，直接呼叫檔案的 <code>read_iter</code>：')
.code({ file: AIO, fn: 'static int aio_read(struct kiocb *req, const struct iocb *iocb,', from: 'ret = rw_verify_area(READ, file, &req->ki_pos, iov_iter_count(&iter));', to: 'aio_rw_done(req, file->f_op->read_iter(req, &iter));', focus: { c: 'aio_rw_done(req, file->f_op->read_iter(req, &iter));' } })
.p('<code>read_iter</code> 只有在它自己支援非同步時，才回傳 <code>-EIOCBQUEUED</code>（「已排隊，做完會叫你」）。一般的 buffered 讀取不是這樣。它在 <code>io_submit()</code> 裡面就睡著等磁碟。')
.fig({ type: 'table', id: 'old', title: '三種舊方法', cols: ['方法', '通知的是', '缺的部分'], rows: [
    { cells: ['blocking <code>read()</code> + thread pool', '呼叫返回', '每個進行中的 I/O 佔一個 thread；每個操作一次系統呼叫'] },
    { cells: ['<code>epoll</code>', '可以讀了', '一般檔案不能用；讀取本身仍是另一次系統呼叫'] },
    { cells: ['Linux AIO', '做完了', 'buffered I/O 在提交時阻塞；支援的操作種類很少'] } ],
  caption: 'Linux AIO 的操作只有讀、寫、fsync、fdsync、poll 幾種。' })
.aside('<p>AIO 也有 <code>RWF_NOWAIT</code> 這類旗標可以要求「不要睡」。那樣做的結果是拿到 <code>-EAGAIN</code>，重試要靠應用程式自己安排。io_uring 把「重試」做進 kernel 裡，這是第 3 回的主題。</p>', { kind: 'deep' })
.conclude('缺的是一個同時滿足三件事的介面：<b>任何操作都能交、交的時候不睡、結果用完成事件回報</b>。',
  { proof: '<code>run.sh aio</code>：清掉 page cache 後 <code>io_submit()</code> 回來時，事件已經在裡面（<code>回來時就有 1 個事件</code>），表示讀取是在提交時做完的。<code>epoll_ctl(一般檔案)</code> 回 <code>Operation not permitted</code>。', cite: [AIO, 'case IOCB_CMD_POLL:'] })

.section('用一次呼叫拿到一塊兩邊共用的記憶體', {
  goal: '使用者和 kernel 之間有固定的位置可以放請求和結果，不必每次複製參數。',
  problem: '系統呼叫的成本有一部分是固定的：進出 kernel、查 fd、複製參數。想一次交很多請求，就要有一個地方放一整批。放在使用者記憶體，kernel 要複製。放在 kernel 記憶體，使用者寫不到。需要一塊兩邊都能看的。' })
.p('<code>io_uring_setup(entries, params)</code> 回傳一個 fd。<code>entries</code> 是提交佇列的大小，會向上取到 2 的次方。沒指定時，完成佇列是它的兩倍：')
.code({ file: CORE, fn: 'static int io_uring_fill_params(struct io_uring_params *p)', title: 'io_uring_fill_params()（節錄）', from: 'p->sq_entries = roundup_pow_of_two(entries);', to: 'p->cq_entries = 2 * p->sq_entries;', skip: [['if (!p->cq_entries)', 'return -EINVAL;', 0, 3150]], focus: { a: 'p->sq_entries = roundup_pow_of_two(entries);', b: 'p->cq_entries = 2 * p->sq_entries;' } })
.p('CQ 比較大是因為 SQE 只在提交的那一刻被讀。讀完格子就能重用。所以同時在飛的請求可以比 SQ 大，完成事件要有地方放。')
.p('接著 kernel 配置兩塊記憶體，之後由使用者 <code>mmap</code> 那個 fd 看到同樣的頁：')
.code({ file: CORE, fn: 'static __cold int io_allocate_scq_urings(struct io_ring_ctx *ctx,', from: 'ret = io_create_region(NULL, &ctx->ring_region, &rd, IORING_OFF_CQ_RING);', to: 'ctx->sq_sqes = io_region_get_ptr(&ctx->sq_region);',
  focus: { rg: 'ret = io_create_region(NULL, &ctx->ring_region, &rd, IORING_OFF_CQ_RING);', ar: 'ctx->sq_array = (u32 *)((char *)rings + rl->sq_array_offset);', sq: 'ret = io_create_region(NULL, &ctx->sq_region, &rd, IORING_OFF_SQES);' } })
.p('兩塊各放什麼、兩邊各從哪裡看到，畫成圖是這樣：')
.fig({ type: 'tree', id: 'mem', title: 'kernel 配兩塊，兩邊看的是同一份',
  alt: '第 1 塊從位移 0 開始放表頭，64 放 16 格 CQE，320 放 8 格索引；第 2 塊放 8 格 SQE。應用程式用 mmap，kernel 用指標，指到同樣的記憶體',
  width: 390, height: 330, legend: '位移和格數是實測：要 8 格 SQ，CQ 是兩倍 16 格。高度不按比例。右邊兩個是 kernel ctx 裡的指標。',
  items: {
    hu: { shape: 'text', x: 52, y: 18, label: '應用程式', size: 14 }, hm: { shape: 'text', x: 200, y: 18, label: '同一份記憶體', size: 14 }, hk: { shape: 'text', x: 342, y: 18, label: 'kernel', size: 14 },
    f1: { shape: 'box', x: 200, y: 120, w: 164, h: 172 },
    h: { shape: 'box', x: 200, y: 64, w: 148, h: 44, label: '表頭', sub: '位移 0：head、tail', tone: 'warn' },
    cq: { shape: 'box', x: 200, y: 118, w: 148, h: 48, label: 'CQE 16 格', sub: '位移 64，每格 16 B' },
    ar: { shape: 'box', x: 200, y: 174, w: 148, h: 48, label: '索引 8 格', sub: '位移 320，每格 4 B' },
    f2: { shape: 'box', x: 200, y: 266, w: 164, h: 76 }, sq: { shape: 'box', x: 200, y: 266, w: 148, h: 52, label: 'SQE 8 格', sub: '每格 64 B' },
    u1: { shape: 'box', x: 52, y: 120, w: 88, h: 48, label: 'mmap', sub: '第 1 塊', tone: 'accent' }, u2: { shape: 'box', x: 52, y: 266, w: 88, h: 48, label: 'mmap', sub: '第 2 塊', tone: 'accent' },
    k1: { shape: 'box', x: 342, y: 120, w: 84, h: 48, label: 'rings' }, k2: { shape: 'box', x: 342, y: 266, w: 84, h: 48, label: 'sq_sqes' } },
  edges: { a: { from: 'u1', to: 'f1' }, b: { from: 'u2', to: 'f2' }, c: { from: 'k1', to: 'f1' }, d: { from: 'k2', to: 'f2' } }, hot: ['f1', 'f2'] })
.p('應用程式對同一個 fd 做兩次 <code>mmap</code>。偏移 0 拿到表頭、CQE 和索引陣列，偏移 <code>IORING_OFF_SQES</code> 拿到 SQE 陣列。任何一邊寫進去，另一邊不用複製就看得到。')
.p('使用者端不寫死任何偏移。kernel 在 <code>params</code> 裡回報每個欄位在哪，也回報自己支援哪些功能（<code>features</code>）。結構的版面因此可以改，舊程式照樣能跑。')
.aside('<p><code>IORING_SETUP_NO_MMAP</code> 反過來：記憶體由應用程式提供，kernel pin 住。<code>IORING_OFF_SQ_RING</code> 和 <code>IORING_OFF_CQ_RING</code> 兩個偏移都對到同一個 ring region，<code>features</code> 裡的 <code>IORING_FEAT_SINGLE_MMAP</code> 告訴使用者一次 mmap 就夠。</p>', { kind: 'deep' })
.conclude('<b>手法：把版面資訊當回傳值</b>。共享記憶體的 ABI 只固定「怎麼查偏移」，不固定偏移本身。',
  { proof: '<code>run.sh rings</code> 要 8 格，拿到 <code>sq_entries=8 cq_entries=16</code>，<code>sq.tail=4 cq.head=8 cqes=64 array=320</code>；<code>/proc/self/maps</code> 有兩段 <code>anon_inode:[io_uring]</code>。', cite: [CORE, 'p->sq_off.tail = offsetof(struct io_rings, sq.tail);'] })

.section('讓兩邊不用鎖也看得到完整的資料', {
  goal: '一邊放東西、另一邊拿東西，拿的人不會看到寫到一半的內容。',
  problem: '使用者 thread 和 kernel 可能在不同 CPU 上同時跑。CPU 和編譯器都會重排記憶體存取。如果新的 tail 比 SQE 的內容先被看到，kernel 會讀到上一輪的舊請求。使用者和 kernel 之間又沒有共用的鎖。' })
.p('每個 ring 是一對 <code>head</code> 和 <code>tail</code>。兩者一直往上加，取格子時才用 mask。<b>每個 index 只有一邊會寫</b>：')
.code({ file: TYPES, fn: 'struct io_rings {', from: 'struct io_uring		sq, cq;', to: 'atomic_t		sq_flags;', focus: { x: 'struct io_uring		sq, cq;', m: 'u32			sq_ring_mask, cq_ring_mask;', f: 'atomic_t		sq_flags;' } })
.p('index 走到圈尾不歸零，一直往上加。加到 32 bit 的上限會變回 0，但 <code>tail - head</code> 是無號相減，結果仍然正確。不在圈尾歸零的原因看這張圖：放好 8 個請求之後，進 kernel 之前和回來以後，<code>head</code> 和 <code>tail</code> 都對到第 0 格。')
.fig({ type: 'tree', id: 'wrap', title: 'head 和 tail 指同一格，相減才知道滿還是空',
  alt: '8 格的 SQ。tail 是 8、head 是 0 時，兩者都對到第 0 格，相減是 8，全滿。head 也變成 8 時，兩者還是對到第 0 格，相減是 0，全空',
  width: 390, height: 262, legend: '數字是本回實測。黃色是 kernel 還沒拿走的格子，灰色是空的。取格子時才用 mask：8 & 7 = 0。',
  items: {
    t1: { shape: 'text', x: 12, y: 18, label: '寫完 sq.tail，還沒進 kernel', size: 14, anchor: 'start' },
    a0: { shape: 'box', x: 33, y: 52, w: 40, h: 34, label: '0', tone: 'warn' }, a1: { shape: 'box', x: 79, y: 52, w: 40, h: 34, label: '1', tone: 'warn' }, a2: { shape: 'box', x: 125, y: 52, w: 40, h: 34, label: '2', tone: 'warn' }, a3: { shape: 'box', x: 171, y: 52, w: 40, h: 34, label: '3', tone: 'warn' },
    a4: { shape: 'box', x: 217, y: 52, w: 40, h: 34, label: '4', tone: 'warn' }, a5: { shape: 'box', x: 263, y: 52, w: 40, h: 34, label: '5', tone: 'warn' }, a6: { shape: 'box', x: 309, y: 52, w: 40, h: 34, label: '6', tone: 'warn' }, a7: { shape: 'box', x: 355, y: 52, w: 40, h: 34, label: '7', tone: 'warn' },
    p1: { shape: 'text', x: 12, y: 86, label: '↑ head = 0，tail = 8，都對到第 0 格', size: 14, anchor: 'start' }, r1: { shape: 'text', x: 12, y: 112, label: '8 − 0 = 8，全滿', size: 14, anchor: 'start', tone: 'ok' },
    t2: { shape: 'text', x: 12, y: 154, label: 'enter 回來以後', size: 14, anchor: 'start' },
    b0: { shape: 'box', x: 33, y: 188, w: 40, h: 34, label: '0', tone: 'mute' }, b1: { shape: 'box', x: 79, y: 188, w: 40, h: 34, label: '1', tone: 'mute' }, b2: { shape: 'box', x: 125, y: 188, w: 40, h: 34, label: '2', tone: 'mute' }, b3: { shape: 'box', x: 171, y: 188, w: 40, h: 34, label: '3', tone: 'mute' },
    b4: { shape: 'box', x: 217, y: 188, w: 40, h: 34, label: '4', tone: 'mute' }, b5: { shape: 'box', x: 263, y: 188, w: 40, h: 34, label: '5', tone: 'mute' }, b6: { shape: 'box', x: 309, y: 188, w: 40, h: 34, label: '6', tone: 'mute' }, b7: { shape: 'box', x: 355, y: 188, w: 40, h: 34, label: '7', tone: 'mute' },
    p2: { shape: 'text', x: 12, y: 222, label: '↑ head = 8，tail = 8，都對到第 0 格', size: 14, anchor: 'start' }, r2: { shape: 'text', x: 12, y: 248, label: '8 − 8 = 0，全空', size: 14, anchor: 'start', tone: 'ok' } },
  edges: {}, hot: ['a0', 'b0'] })
.p('如果先 mask 再存，兩種情況存下來的都是 0 和 0，分不出滿和空。所以共享區放的是沒 mask 的值。AF_XDP 的 ring 用同一個辦法，見 Ch20 第 4 回。')
.fig({ type: 'table', id: 'own', title: '誰寫哪個 index', cols: ['欄位', '寫的人', '讀的人', '寫的方式'], rows: [
    { id: 'sqt', cells: ['<code>sq.tail</code>', '使用者', 'kernel', 'store-release：SQE 內容先寫完'] },
    { id: 'sqh', cells: ['<code>sq.head</code>', 'kernel', '使用者', 'store-release：kernel 已讀完 SQE'] },
    { id: 'cqt', cells: ['<code>cq.tail</code>', 'kernel', '使用者', 'store-release：CQE 內容先寫完'] },
    { id: 'cqh', cells: ['<code>cq.head</code>', '使用者', 'kernel', 'store-release：使用者已讀完 CQE'] } ],
  caption: 'SQ 的兩個 index 和 cq.tail 用 release 寫配 acquire 讀。例外是 kernel 讀 cq.head：READ_ONCE 加 control dependency（看到有空位才寫 CQE），不是 acquire。' })
.p('kernel 讀 SQ tail 用 acquire，寫 CQ tail 用 release：')
.code({ file: 'io_uring/io_uring.h', fn: 'static inline unsigned int __io_sqring_entries(struct io_ring_ctx *ctx)', focus: { acq: 'entries = smp_load_acquire(&rings->sq.tail) - ctx->cached_sq_head;', mn: 'return min(entries, ctx->sq_entries);' } })
.code({ file: 'io_uring/io_uring.h', fn: 'static inline void io_commit_cqring(struct io_ring_ctx *ctx)', focus: { rel: 'smp_store_release(&ctx->rings->cq.tail, ctx->cached_cq_tail);' } })
.p('順序顛倒時對方會讀到什麼，Ch10 第 1 回有圖：同樣是內容先寫好，再公開。')
.p('注意兩件事。第一，kernel 自己記一份 <code>cached_sq_head</code> 和 <code>cached_cq_tail</code>，做完一批才寫回共享區一次。第二，<code>min()</code> 那一行：使用者寫的 tail 不可信。亂寫一個大數字，kernel 最多處理 <code>sq_entries</code> 個。')
.aside('<p>同一個道理讓 <code>io_uring.c</code> 開頭的註解要求：從共享記憶體讀的每個值都用 <code>READ_ONCE()</code>。編譯器否則可能讀兩次。第一次拿來檢查、第二次拿來用，使用者在中間改掉，檢查就白做了。這叫 double fetch。</p>', { kind: 'note' })
.conclude('<b>手法：單一寫入者的 index 加上 release/acquire</b>，換掉跨特權層的鎖。改這裡的程式時，守兩條：共享值只讀一次；用來當索引前先夾範圍。',
  { proof: '<code>run.sh rings</code>：寫完 tail 之後、呼叫之前是 <code>sq.head=0 sq.tail=8 cq.tail=0</code>。只寫記憶體不會發生任何事。', cite: [CORE, 'from data shared between the kernel and application'] })

.section('讓 SQE 的填寫順序和提交順序分開', {
  goal: '使用者可以照任何順序準備 SQE，再決定哪幾個、照什麼順序交出去。',
  problem: 'CQ 的格子由 kernel 依序填。SQ 這邊，應用程式可能有好幾個地方在準備請求，有的先拿到格子卻晚填完。如果 ring 本身就是 SQE 陣列，沒填完的那格會擋住後面的。' })
.p('所以 SQ ring 裡放的是<b>索引</b>。<code>sq_array[i]</code> 說「第 i 個要交的，是 <code>sqes[]</code> 的第幾格」：')
.code({ file: CORE, fn: 'static bool io_get_sqe(struct io_ring_ctx *ctx, const struct io_uring_sqe **sqe)', from: 'unsigned mask = ctx->sq_entries - 1;', to: '*sqe = &ctx->sq_sqes[head];', skip: [['The cached sq head (or cq tail)', 'application is the one updating it.']],
  focus: { c: 'unsigned head = ctx->cached_sq_head++ & mask;', a: 'head = READ_ONCE(ctx->sq_array[head]);', chk: 'if (unlikely(head >= ctx->sq_entries)) {', ns: 'head = array_index_nospec(head, ctx->sq_entries);' } })
.p('超出範圍的索引不會讓 kernel 出錯。kernel 把 <code>sq_dropped</code> 加一，停止這一批。<code>array_index_nospec</code> 再擋一次 CPU 推測執行時的越界讀取。')
.p('大多數程式其實讓 <code>sq_array[i] = i</code>，這層間接沒有用處。新的 setup 旗標 <code>IORING_SETUP_NO_SQARRAY</code> 把它拿掉。')
.p('有 <code>sq_array</code> 時，兩層的關係是這樣。看第 1 格 SQE 還沒填完，會不會擋到別人：')
.fig({ type: 'tree', id: 'q', title: '圈裡放的是索引，沒填完的那格不會擋路',
  alt: '索引圈第 0 格寫 2，指到 SQE 第 2 格；第 1 格寫 0，指到 SQE 第 0 格。SQE 第 1 格還沒填完，沒有人指它',
  width: 390, height: 262, legend: '示意，只畫 4 格。灰色是還沒用到的格子。head 是下一個要交的，tail 是下一個要放的位置。',
  items: {
    t1: { shape: 'text', x: 12, y: 18, label: '索引圈：照這個順序交', size: 14, anchor: 'start' }, hd: { shape: 'text', x: 60, y: 48, label: 'head', size: 13 }, tl: { shape: 'text', x: 240, y: 48, label: 'tail', size: 13 },
    a0: { shape: 'box', x: 60, y: 80, w: 80, h: 40, label: '2', tone: 'accent' }, a1: { shape: 'box', x: 150, y: 80, w: 80, h: 40, label: '0', tone: 'accent' }, a2: { shape: 'box', x: 240, y: 80, w: 80, h: 40, label: '', tone: 'mute' }, a3: { shape: 'box', x: 330, y: 80, w: 80, h: 40, label: '', tone: 'mute' },
    s0: { shape: 'box', x: 60, y: 190, w: 80, h: 48, label: '第 0 格', sub: '填好了', tone: 'ok' }, s1: { shape: 'box', x: 150, y: 190, w: 80, h: 48, label: '第 1 格', sub: '還在填', tone: 'warn' }, s2: { shape: 'box', x: 240, y: 190, w: 80, h: 48, label: '第 2 格', sub: '填好了', tone: 'ok' }, s3: { shape: 'box', x: 330, y: 190, w: 80, h: 48, label: '第 3 格', tone: 'mute' },
    t2: { shape: 'text', x: 12, y: 240, label: 'SQE 陣列：照填的人方便', size: 14, anchor: 'start' } },
  edges: { x: { from: 'a0', to: 's2' }, y: { from: 'a1', to: 's0' } }, hot: ['x', 'y'] })
.p('kernel 先做第 2 格，再做第 0 格。第 1 格沒有人指，填多久都不影響這兩個。')
.conclude('SQ 是一圈「索引」，SQE 是另一個陣列。<b>填寫順序由使用者決定，提交順序由索引圈決定。</b>',
  { proof: '<code>verify/run.sh ch22-rings-b3</code>：<code>sizeof(io_uring_sqe)=64 sizeof(io_uring_cqe)=16</code>，8 格 SQ 配 16 格 CQ。', cite: [CORE, 'WRITE_ONCE(ctx->rings->sq_dropped,'] })

.section('在使用者端照同一套規矩交和收', {
  goal: '自己寫得出提交和收割的最短程式，知道每一步為什麼在那裡。',
  problem: '一般程式用 liburing，看不到 ring。但讀 kernel 的 selftest、寫壓測、除錯卡住的服務時，都需要知道使用者端做了什麼。順序寫錯不會當場出錯，只會偶爾拿到舊資料。' })
.p('kernel 原始碼樹自帶一個精簡版 <code>tools/include/io_uring/mini_liburing.h</code>，selftest 在用。提交分三步：拿一格 SQE、填索引圈、公開 tail。')
.code({ file: 'tools/include/io_uring/mini_liburing.h', fn: 'static inline int io_uring_submit(struct io_uring *ring)', title: 'io_uring_submit()（節錄）', from: 'ktail = *sq->ktail;', to: '*sq->ktail = ktail;', skip: [['ktail += to_submit;', 'return 0;']],
  focus: { idx: 'sq->array[ktail++ & mask] = sq->sqe_head++ & mask;', b: { has: 'write_barrier();', near: 240 }, t: '*sq->ktail = ktail;' } })
.p('順序是固定的。先把 SQE 和 <code>sq_array</code> 寫好，放屏障，最後才寫 <code>tail</code>。這裡的 <code>write_barrier()</code> 在 arm64 展開成 <code>__sync_synchronize()</code>，是完整屏障，比需要的強。實驗程式 <code>apps/ch22-lab/uring.c</code> 用一次 store-release 完成同一件事。')
.p('收割相反：')
.code({ file: 'tools/include/io_uring/mini_liburing.h', fn: 'static inline int io_uring_wait_cqe(struct io_uring *ring,', focus: { rb: 'read_barrier();', chk: 'if (head != *cq->ktail) {', e: 'ret = io_uring_enter(ring->ring_fd, 0, 1,' } })
.p('CQ 裡有東西就直接拿，不進 kernel。空的才用 <code>IORING_ENTER_GETEVENTS</code> 去睡。用完呼叫 <code>io_uring_cqe_seen()</code> 把 <code>head</code> 加一。<b>加一之後那一格隨時可能被蓋掉</b>，所以要先把 <code>res</code> 和 <code>user_data</code> 抄出來。')
.fig({ type: 'table', id: 'bug', title: '使用者端常見錯法', cols: ['錯法', '會看到什麼'], rows: [
    { cells: ['先寫 tail，再填 SQE', 'kernel 讀到上一輪殘留的內容'] },
    { cells: ['SQE 沒先清零', '舊的 <code>flags</code>、<code>ioprio</code> 留著，得到 <code>-EINVAL</code> 或意外的行為'] },
    { cells: ['先移 <code>cq.head</code>，再讀 CQE', '讀到新的完成事件蓋掉的內容'] },
    { cells: ['用完成順序配對請求', '完成順序不保證等於提交順序。要用 <code>user_data</code>'] } ],
  caption: 'user_data 是 64 bit 的值，kernel 原封不動抄進 CQE。通常放指向請求物件的指標。' })
.conclude('使用者端的規矩只有兩條：<b>內容先於 tail</b>、<b>讀完才移 head</b>。配對靠 <code>user_data</code>。',
  { proof: '<code>run.sh rings</code> 照這個順序寫，8 個 <code>user_data</code> 為 100～107 的 NOP 一次交出，<code>cq.tail=8</code>。', cite: ['tools/include/io_uring/mini_liburing.h', '#define write_barrier()', 61] })

.verify('<p><code>apps/ch22-lab/run.sh rings</code>（節錄）：</p><pre>sq_entries=8 cq_entries=16 features=0x7ffff\nbefore enter: sq.head=0 sq.tail=0 cq.tail=0\nafter store tail: sq.head=0 sq.tail=8 cq.tail=0\nenter(to_submit=8, min_complete=0)=8 -> sq.head=8 cq.tail=8</pre><p>對照目標：8 個請求用<b>一次</b> <code>io_uring_enter</code> 交出。回來時 8 個 CQE 已經在共享記憶體裡。讀它們只需要讀 <code>cq.tail</code>、讀格子、寫 <code>cq.head</code>，沒有系統呼叫。</p>')
.next('<code>enter</code> 回來時結果就在了，可是我們沒有看到任何非同步的東西。下回進到 <code>io_uring_enter</code> 裡面，看 kernel 拿到 SQE 之後做什麼。')
.emit();
