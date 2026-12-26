'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const MQ = 'block/blk-mq.c', TAG = 'block/blk-mq-tag.c', V = 'drivers/block/virtio_blk.c';
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, label, ...o });
const L = (y, label, o = {}) => T(6, y, label, { anchor: 'start', ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, label, tone });
const four = f => Object.fromEntries([0, 1, 2, 3].map(f));
const cpus = (k, y) => four(i => [k + i, B(51 + 96 * i, y, 84, 44, 'CPU ' + i, { sub: '軟體佇列 ' + i, tone: 'accent' })]);
const batch = (i, write) => bar(44 + 57 * i, 97 + 57 * i, write ? 98 : 56, '一批', write ? 'warn' : 'accent');

P.chapter({ series: __dirname + '/series.json', n: 5 })
.recall('上回的 <code>bio</code> 經過切割和合併，變成 <code>struct request</code>，從 plug 出來。裝置只有少數幾個硬體佇列，CPU 卻有很多個。這回看中間這層怎麼分配。')

.section('讓每個 CPU 有自己的入口', {
  goal: '多個 CPU 同時送 I/O 時，盡量不搶同一把鎖。',
  problem: '課本的磁碟有一個 request queue，加一個 elevator 依磁頭位置排序。文件說這個舊設計只有一把鎖，在多核上不能擴展；SSD 又不需要排磁頭。' })
.p('<code>blk-mq</code> 分兩層。每個 CPU 一個<b>軟體佇列</b> <code>blk_mq_ctx</code>。每個硬體佇列一個 <code>blk_mq_hw_ctx</code>。多個軟體佇列對到一個硬體佇列：')
.code({ file: 'block/blk-mq.h', fn: 'struct blk_mq_ctx {', focus: { l: 'spinlock_t		lock;', q: 'struct list_head	rq_lists[HCTX_MAX_TYPES];', cpu: 'unsigned int		cpu;', h: 'struct blk_mq_hw_ctx 	*hctxs[HCTX_MAX_TYPES];' } })
.p('<code>hctxs[]</code> 依類型分三種：一般、讀、輪詢。查表就知道要去哪個硬體佇列：')
.code({ file: 'block/blk-mq.h', fn: 'static inline enum hctx_type blk_mq_get_hctx_type(blk_opf_t opf)', focus: { p: 'type = HCTX_TYPE_POLL;', r: 'type = HCTX_TYPE_READ;' } })
.p('本章實驗開兩種裝置：<code>num-queues=1</code> 和 <code>num-queues=4</code>。看四個軟體佇列各連到哪一條硬體佇列：')
.fig({ type: 'tree', id: 'map', title: '軟體佇列跟著 CPU，硬體佇列看裝置', alt: '裝置有 1 條硬體佇列時，四個軟體佇列匯到同一條；有 4 條時一對一',
  width: 390, height: 330, legend: '本章實驗的兩種設定，4 顆 CPU。',
  items: { t1: L(14, '裝置有 1 條硬體佇列：四個匯到一條'), ...cpus('a', 52), h: B(195, 134, 200, 44, '硬體佇列 0', { sub: '4 顆 CPU 共用', tone: 'warn' }),
    t2: L(190, '裝置有 4 條硬體佇列：各走各的'), ...cpus('b', 228), ...four(i => ['g' + i, B(51 + 96 * i, 304, 92, 40, '硬體佇列 ' + i, { tone: 'ok' })]) },
  edges: { ...four(i => ['x' + i, { from: 'a' + i, to: 'h' }]), ...four(i => ['y' + i, { from: 'b' + i, to: 'g' + i }]) }, hot: ['h'] })
.p('軟體佇列的數量跟著 CPU，硬體佇列的數量看裝置。四個匯到一條時，鎖能不能分開，要再看有沒有 scheduler。')
.p('有 ctx 不代表請求一定排在裡面。掛了 I/O scheduler 時，請求插進 elevator，不進 <code>ctx->rq_lists</code>。<code>mq-deadline</code> 整個裝置只有一把 <code>dd->lock</code>，插入、合併、派送都要拿。本章單佇列的實驗正是這個設定。')
.code({ file: MQ, fn: 'static void blk_mq_insert_request(struct request *rq, blk_insert_t flags)', near: 2616, from: '} else if (q->elevator) {', to: 'spin_unlock(&ctx->lock);', title: 'blk_mq_insert_request()（節錄：一般請求的兩條路）',
  focus: { el: 'q->elevator->type->ops.insert_requests(hctx, &list, flags);', lk: 'spin_lock(&ctx->lock);', q: '&ctx->rq_lists[hctx->type]);' } })
.fig({ type: 'table', id: 'sched', title: '有沒有 scheduler 的差別（一般讀寫請求）', cols: ['', 'mq-deadline', 'none'], rows: [
  { cells: ['排在哪', 'elevator 的排序樹和 FIFO', '<code>ctx->rq_lists</code>；能直接派送就不排'] },
  { cells: ['佇列的鎖', '<code>dd->lock</code>，全裝置共用', '<code>ctx->lock</code>，每 CPU 一把'] } ] })
.p('改用 <code>none</code>，拿掉的只有 scheduler 那把共用鎖。passthrough 請求和 driver 暫時收不下的請求，仍可能走 <code>hctx->dispatch</code>。driver 自己也可能有鎖，例如 virtio 每個硬體佇列一把；只有一個硬體佇列時，所有 CPU 還是共用它。')
.aside('<p>對照表在 <code>blk_mq_map_swqueue()</code> 建立。用 <code>possible</code> CPU 而不是 <code>online</code>，熱插拔的 CPU 也先有對應。</p>', { kind: 'deep' })
.conclude('<b>手法：送出端按 CPU 分開，用固定的對照表匯聚到硬體佇列。鎖能分開到哪裡，看有沒有 scheduler。</b>',
  { proof: '<code>num-queues=1</code>：<code>hctx 0: cpus=0, 1, 2, 3</code>；<code>num-queues=4</code>：<code>hctx 0..3</code> 各一個 CPU。', cite: ['Documentation/block/blk-mq.rst', 'The former design had a single queue to store block IO requests with a single'] })

.section('用 tag 限制同時在路上的請求數', {
  goal: '送到裝置的請求永遠不超過它收得下的數量，完成時能找回是哪一個。',
  problem: '硬體佇列有固定深度。多個 CPU 一起送，需要一個便宜的方法認領位置。裝置完成時只回報一個編號，要能對回請求。' })
.p('每個硬體佇列有一組 <b>tag</b>：<code>0..depth-1</code> 的整數。請求要先拿到 tag 才能送。用 <code>sbitmap</code>（分散在多條 cache line 的位元圖）管理：')
.code({ file: TAG, fn: 'unsigned int blk_mq_get_tag(struct blk_mq_alloc_data *data)', from: 'tag = __blk_mq_get_tag(data, bt);', to: 'io_schedule();', title: 'blk_mq_get_tag()（節錄：拿不到就睡）',
  focus: { fast: 'tag = __blk_mq_get_tag(data, bt);', nw: 'if (data->flags & BLK_MQ_REQ_NOWAIT)', run: 'blk_mq_run_hw_queue(data->hctx, false);', wait: 'sbitmap_prepare_to_wait(bt, ws, &wait, TASK_UNINTERRUPTIBLE);', sl: 'io_schedule();' } })
.p('沒位置時的順序：先跑一次硬體佇列（讓等待中的請求出去，也可能順便收完成），再試；還沒有就睡。<code>REQ_NOWAIT</code> 的呼叫端直接拿到失敗，所以非阻塞的呼叫端不會在這裡睡。')
.p('睡醒後會重新查 <code>ctx</code> 和 <code>hctx</code>：睡著期間這個 task 可能被搬到別的 CPU。')
.p('完成時反過來歸還，順便喚醒等 tag 的人：')
.code({ file: MQ, fn: 'static void __blk_mq_free_request(struct request *rq)', focus: { d: 'blk_mq_put_tag(hctx->tags, ctx, rq->tag);', s: 'blk_mq_put_tag(hctx->sched_tags, ctx, sched_tag);', r: 'blk_mq_sched_restart(hctx);', x: 'blk_queue_exit(q);' } })
.p('把領和還接起來看。注意磁碟只回報號碼，以及號碼用完時誰在等：')
.fig({ type: 'anim', id: 'tag', title: '先領號碼才能送，完成時靠號碼找回請求', alt: '四個號碼都發出去後，I/O E 只能等；磁碟回報 2 號完成，用 2 號找到請求 C，歸還號碼後 E 醒來領走 2 號',
  width: 390, height: 292, legend: '深度 4 是例子，沒掛 scheduler，領到幾號也不一定照順序。程式碼節錄自 2 個函式，省略「不肯等就失敗」的分支和睡前的準備。佇列深時，累積幾次歸還才叫醒人。',
  code: { cite: TAG, lines: ['tag = __blk_mq_get_tag(data, bt);', 'if (tag != BLK_MQ_NO_TAG)', '    goto found_tag;', 'do {', '    tag = __blk_mq_get_tag(data, bt);', '    if (tag != BLK_MQ_NO_TAG)', '        break;', '    io_schedule();', '} while (1);', '/* 歸還的人 */', 'if (!blk_mq_tag_is_reserved(…)) {', '    sbitmap_queue_clear(…);'],
    src: [null, null, null, null, null, null, null, null, null, [], 'if (!blk_mq_tag_is_reserved(tags, tag)) {', 'sbitmap_queue_clear(&tags->bitmap_tags, real_tag, ctx->cpu);'] },
  items: { ...Object.fromEntries(['A', 'B', 'C', 'D'].map((n, i) => ['t' + i, B(60 + 90 * i, 130, 80, 50, i + ' 號', { sub: i < 3 ? '請求 ' + n : '空的', tone: i < 3 ? 'accent' : 'ok' })])),
    nm: T(20, 90, '號碼池（號碼 → 請求）', { anchor: 'start' }), d: B(330, 36, 104, 44, 'I/O D', { sub: '想送', tone: 'warn' }), e: B(200, 36, 116, 44, 'I/O E', { sub: '領不到，睡著', tone: 'mute' }),
    dev: B(195, 246, 250, 48, '磁碟', { sub: '手上有 3 個' }) },
  edges: { dt: { from: 'd', to: 't3' }, back: { from: 'dev', to: 't2' }, et: { from: 'e', to: 't2' }, send: { from: 't3', to: 'dev' } }, hidden: ['e', 'dt', 'back', 'et', 'send'],
  steps: [
    { say: '磁碟同時最多收 4 個。0、1、2 號已經發出去，只剩 3 號。', hot: ['t3'] },
    { say: 'I/O D 領到 3 號。別人不能再領這一號。', line: 0, set: { t3: { sub: '領走了', tone: 'accent' }, d: { sub: '領到 3 號' } }, show: ['dt'], hot: ['dt', 't3'] },
    { say: '送出前先記下「3 號是請求 D」。', set: { t3: { sub: '請求 D' } }, hide: ['d', 'dt'], hot: ['t3'] },
    { say: '交給磁碟。磁碟手上有 4 個，滿了。', set: { dev: { sub: '手上有 4 個（滿）', tone: 'warn' } }, show: ['send'], hot: ['send', 'dev'] },
    { say: 'I/O E 來了。沒有號碼就不能送，送出者睡著等。', line: 7, hide: ['send'], show: ['e'], hot: ['e'] },
    { say: '磁碟說「2 號做完了」。用 2 號查號碼池，就知道是請求 C。', set: { dev: { sub: '手上有 3 個', tone: 'plain' } }, show: ['back'], hot: ['back', 't2'] },
    { say: 'C 收尾，歸還 2 號，並叫醒在等的人。', line: 11, set: { t2: { sub: '空的', tone: 'ok' }, e: { sub: '醒了', tone: 'warn' } }, hide: ['back'], hot: ['t2', 'e'] },
    { say: 'E 回到迴圈開頭再領一次，拿到 2 號，可以送了。', line: 4, set: { t2: { sub: '領走了', tone: 'accent' }, e: { sub: '領到 2 號' } }, show: ['et'], hot: ['et', 't2'] } ] })
.p('同一個號碼管兩件事：有沒有位置，和這是哪個請求。沒掛 scheduler 時，<code>request</code> 結構本身也是用號碼挑的，所以圖上還沒領到號碼的 D、E，其實還是 <code>bio</code>。用號碼查請求的是 <code>blk_mq_tag_to_rq()</code>，NVMe 就這樣做。virtio 是例外：<code>virtblk_done()</code> 從 virtqueue 直接拿回請求的指標，tag 仍用來限制數量。')
.p('有兩種 tag：<code>rq->tag</code> 是硬體的；掛了 I/O scheduler 時，請求先拿 <code>internal_tag</code>（scheduler 的），要送出時才拿硬體的。所以 scheduler 可以握著很多請求排序，不佔硬體位置。')
.fig({ type: 'struct', id: 'tags', name: '一個 request 的兩個編號（有 scheduler 時）', fields: [ { id: 't1', name: 'internal_tag', val: 'sched tag', note: '配置時拿', cls: 'meta' }, { id: 't2', name: 'tag', val: 'driver tag', note: '派送時拿', cls: 'hot' } ] })
.p('沒掛 scheduler 時只需要硬體的那一個，配置 request 時就拿好：')
.fig({ type: 'table', id: 'when', title: '什麼時候拿哪個 tag（一般讀寫請求）', cols: ['', 'mq-deadline', 'none'], rows: [
  { cells: ['配置 request 時拿', '<code>internal_tag</code>（<code>sched_tags</code>）', '<code>tag</code>（<code>hctx->tags</code>）'] },
  { cells: ['派送時拿', '<code>tag</code>（<code>hctx->tags</code>）', '已經有了'] } ] })
.aside('<p>最後的 <code>blk_queue_exit()</code> 放掉 <code>q_usage_counter</code>。切換 scheduler 或改硬體佇列數時，kernel 先凍結佇列，等這個計數歸零。所以自己拿了 request 一定要釋放，否則凍結永遠等不到。</p>', { kind: 'note' })
.conclude('<b>手法：用固定大小的編號池同時做流量控制和查表。</b>',
  { proof: 'GDB 在 <code>virtio_queue_rq</code> 看到同一個請求 <code>tag&gt;=0</code> 且 <code>internal_tag&gt;=0</code>；lab 從 sysfs 的 <code>mq/0/nr_tags</code> 讀到 1024。tag 的實際值每次開機不同。', cite: ['block/blk-mq.c', 'WARN_ON_ONCE(rq->tag != BLK_MQ_NO_TAG);'] })

.section('在直接送出和排序之間二選一', {
  goal: '快裝置走最短路徑，單佇列的慢裝置仍有排序和公平性。',
  problem: '排序和合併要花 CPU，也要鎖。SSD 上可能比省下的時間還貴；旋轉磁碟或單一佇列的裝置又可能需要它。' })
.p('<code>blk_mq_submit_bio()</code> 的結尾分三條路：')
.code({ file: MQ, fn: 'void blk_mq_submit_bio(struct bio *bio)', from: 'if (plug) {', fromNear: 3240, to: 'blk_mq_run_dispatch_ops(q, blk_mq_try_issue_directly(hctx, rq));', title: 'blk_mq_submit_bio()（節錄：結尾）', near: 3115,
  focus: { pl: 'blk_add_rq_to_plug(plug, rq);', ins: 'blk_mq_insert_request(rq, 0);', as: 'blk_mq_run_hw_queue(hctx, true);', dir: 'blk_mq_run_dispatch_ops(q, blk_mq_try_issue_directly(hctx, rq));' } })
.p('沒有 plug 時，兩種情況插入佇列、非同步跑：請求掛了 scheduler（<code>RQF_USE_SCHED</code>）；或 <code>hctx->dispatch_busy</code>，而且只有一個硬體佇列或是非同步請求。其他情況走 <code>blk_mq_try_issue_directly()</code>，在目前的 task 上呼叫 driver。佇列停住或拿不到 budget、tag 時，它仍會改成插入。budget 是 driver 可以另外設的在途數量上限。7.4 只有 SCSI 用它：硬體佇列的 tag 由同一張控制卡上的裝置共用，budget 再限制每個裝置自己最多幾個。', { cite: [['block/blk-mq-sched.c', '* Only SCSI implements .get_budget and .put_budget, and SCSI restarts', 78], ['drivers/scsi/scsi_lib.c', 'token = sbitmap_get(&sdev->budget_map);']] })
.p('預設的 scheduler 看硬體佇列數。只有一個佇列（或共用 tag）時用 <code>mq-deadline</code>，否則是 <code>none</code>：')
.code({ file: 'block/elevator.c', fn: 'void elevator_set_default(struct request_queue *q)', from: 'if (q->tag_set->flags & BLK_MQ_F_NO_SCHED_BY_DEFAULT)', to: 'err = elevator_change(q, &ctx);', title: 'elevator_set_default()（節錄）',
  focus: { one: 'if ((q->nr_hw_queues == 1 ||' } })
.p('<code>mq-deadline</code> 保留兩種序列：依 sector 排好的，和依到達時間的 FIFO。它一次照 sector 順序送一批，最多 <code>fifo_batch</code> 個。批次結束才重選方向：有讀就選讀；但有寫在等、而且讀已經連選 <code>writes_starved</code> 次，就改選寫。期限只在選定的方向裡生效：該方向最舊的請求過期，下一批就從它開始。寫過期不會讓方向提前切換。')
.code({ file: 'block/mq-deadline.c', fn: 'static struct request *__dd_dispatch_request(struct deadline_data *dd,', from: 'rq = deadline_next_request(per_prio, dd->last_dir);', to: 'goto dispatch_writes;', title: '__dd_dispatch_request()（節錄）',
  focus: { b: 'if (rq && dd->batching < dd->fifo_batch) {', rd: 'if (!list_empty(&per_prio->fifo_list[DD_READ])) {', w: '(dd->starved++ >= dd->writes_starved))' } })
.p('看寫在第一批讀的中間過期之後，要等到第幾批：')
.fig({ type: 'timeline', id: 'bat', title: '寫過期也不插隊，等讀選過兩批才輪到', alt: '讀寫都一直有請求時，順序是讀、讀、寫、讀、讀、寫；寫在第一批讀的中間過期，仍等到第三批',
  width: 390, height: 236, legend: '不按比例。假設讀和寫一直都有請求在等，優先權相同。每格是一批，最多 16 個請求。',
  items: { e: T(70, 14, '寫過期'), v: { shape: 'vline', x: 70, y: 70, h: 96 }, l1: L(56, '讀'), l2: L(98, '寫'),
    r0: batch(0), r1: batch(1), w0: batch(2, true), r2: batch(3), r3: batch(4), w1: batch(5, true),
    t1: L(150, '每批結束才重選方向：有讀就先選讀。'), t2: L(178, '讀已經連選 2 批，寫還在等，就換寫。', { tone: 'ok' }), t3: L(206, '輪到寫時，從最早過期的那個開始送。') },
  edges: {}, hot: ['w0', 'v'] })
.p('過期只決定「輪到寫時從哪個開始」，不決定「什麼時候輪到寫」。下面是這幾個參數的預設值：')
.fig({ type: 'table', id: 'dl', title: 'mq-deadline 的預設值', cols: ['參數', '值', '意義'], rows: [ { cells: ['<code>read_expire</code>', 'HZ/2', '讀請求的軟性期限'] }, { cells: ['<code>write_expire</code>', '5 HZ', '寫請求的軟性期限'] }, { cells: ['<code>fifo_batch</code>', '16', '一批照順序送幾個'] }, { cells: ['<code>writes_starved</code>', '2', '寫在等時，讀最多連選幾批'] } ] })
.aside('<p>這些值在 <code>/sys/block/&lt;dev&gt;/queue/iosched/</code> 可調。改了只影響該裝置。原始碼註解寫明期限是軟性的（<code>these limits are SOFT</code>）。</p>', { kind: 'deep' })
.conclude('排序是可換的 module；多佇列的裝置預設不用它，單佇列的預設用 <code>mq-deadline</code>。',
  { proof: '1 個佇列：<code>scheduler=none [mq-deadline] kyber bfq</code>；4 個佇列：<code>scheduler=[none] mq-deadline kyber bfq</code>，<code>nr_requests</code> 從 256 變 1024。', cite: ['block/elevator.c', 'For single queue devices, default to using mq-deadline. If we'] })

.section('讓裝置拒絕時請求不遺失', {
  goal: 'driver 暫時收不下時，請求回到佇列，稍後重送。',
  problem: 'tag 只保證數量。driver 仍可能缺 DMA 映射、缺硬體資源。此時不能丟掉請求，也不能忙等。' })
.p('派送迴圈呼叫 driver 的 <code>->queue_rq()</code>，依回傳值處理：')
.code({ file: MQ, fn: 'bool blk_mq_dispatch_rq_list(struct blk_mq_hw_ctx *hctx, struct list_head *list,', from: 'bd.rq = rq;', to: 'blk_mq_commit_rqs(hctx, queued, false);', title: 'blk_mq_dispatch_rq_list()（節錄）',
  focus: { last: 'bd.last = list_empty(list);', call: 'ret = q->mq_ops->queue_rq(hctx, &bd);', res: 'case BLK_STS_RESOURCE:', dev: 'case BLK_STS_DEV_RESOURCE:', err: 'blk_mq_end_request(rq, ret);', com: 'blk_mq_commit_rqs(hctx, queued, false);' } })
.p('<code>BLK_STS_OK</code>：driver 收下了。<code>RESOURCE</code> 和 <code>DEV_RESOURCE</code>：暫時沒資源，剩下的請求放回 <code>hctx->dispatch</code>。兩者差在誰負責重跑：<code>DEV_RESOURCE</code> 是 driver 保證之後會再跑佇列（通常靠在途 I/O 的完成）；<code>RESOURCE</code> 是系統層級資源不足，可能沒有任何在途 I/O，由 core 安排重跑。其他值是錯誤，當場結束請求。', { cite: ['include/linux/blk_types.h', 'device related resources are unavailable, but the driver can guarantee'] })
.p('把出現過的位置排在一起，看一個請求可能在哪（省略 driver 要求重送時暫放的 <code>requeue_list</code>）：')
.fig({ type: 'table', id: 'where', title: '請求現在可能在哪（一般讀寫請求）', cols: ['位置', '為什麼在這裡', '哪種設定會出現'], rows: [
  { cells: ['plug', '送出者還在攢', '都可能，看有沒有掛 plug'] },
  { cells: ['elevator', '等 scheduler 挑', '有 scheduler'] },
  { cells: ['<code>ctx->rq_lists</code>', '沒有直接派送，等硬體佇列來取', '沒有 scheduler'] },
  { cells: ['<code>hctx->dispatch</code>', '派送到一半，driver 收不下，或拿不到 budget、tag', '都可能'] },
  { cells: ['裝置', 'driver 收下了，等完成', '都會'] } ] })
.p('<code>bd.last</code> 讓 driver 只在最後一個時敲硬體門鈴。中途失敗時，「最後一個」永遠不會到，所以有 <code>->commit_rqs()</code> 補敲。')
.p('virtio 的實作示範了 driver 要守的順序：')
.code({ file: V, fn: 'static blk_status_t virtio_queue_rq(struct blk_mq_hw_ctx *hctx,', from: 'status = virtblk_prep_rq(hctx, vblk, req, vbr);', to: 'notify = true;', title: 'virtio_queue_rq()（節錄）',
  focus: { prep: 'status = virtblk_prep_rq(hctx, vblk, req, vbr);', add: 'err = virtblk_add_req(vblk->vqs[qid].vq, vbr);', stop: 'blk_mq_stop_hw_queue(hctx);', kick: 'if (bd->last && virtqueue_kick_prepare(vblk->vqs[qid].vq))' } })
.code({ file: V, fn: 'static blk_status_t virtblk_prep_rq(struct blk_mq_hw_ctx *hctx,', focus: { map: 'num = virtblk_map_data(hctx, req, vbr);', start: 'blk_mq_start_request(req);' } })
.p('<code>blk_mq_start_request()</code> 啟動逾時計時並把請求標成 in-flight。driver 收下請求前必須呼叫它，否則逾時處理不會看它。「環」是 virtqueue 放描述的固定格子。一個請求有時佔不只一格，所以還有 tag 時，環也可能滿。環滿了（<code>-ENOSPC</code>）時停掉硬體佇列，完成中斷再啟動。停和啟動都在 <code>vblk->vqs[qid].lock</code> 裡做。沒有同一把鎖的話，重啟可能插在「發現環滿」和「停佇列」之間，佇列就沒人再啟動。')
.p('比較兩組的「完成」那一列，看重啟落在停佇列之前還是之後：')
.fig({ type: 'timeline', id: 'stop', title: '「發現環滿」和「停佇列」中間不能插進重啟', alt: '沒有同一把鎖時，完成端在發現環滿和停佇列之間重啟，之後佇列停住沒人啟動；有鎖時重啟一定在停之後',
  width: 390, height: 410, legend: '不按比例，第一組是反例，不是現在的程式。情形是只有 1 條硬體佇列，在途的請求剛好全部做完，之後不會再有完成中斷。外框是送出端拿著鎖的時間。',
  items: { t1: L(14, '沒有同一把鎖', { tone: 'red' }), l1: L(46, '送出'), l2: L(86, '完成'), l3: L(126, '佇列'),
    a1: bar(52, 134, 46, '發現環滿'), a2: bar(260, 330, 46, '停佇列', 'warn'), b1: bar(138, 256, 86, '全收完，重啟', 'ok'), c1: bar(52, 292, 126, '開著', 'ok'), c2: bar(296, 384, 126, '停著', 'red'),
    r0: L(160, '重啟時佇列還開著，等於沒做。'), r1: L(186, '接著才停下來，之後沒有人會再啟動它。', { tone: 'red' }),
    t2: L(236, '兩邊拿同一把鎖', { tone: 'ok' }), l4: L(270, '送出'), l5: L(310, '完成'), l6: L(350, '佇列'),
    d0: { shape: 'bar', x: 48, y: 270, w: 164, h: 36, tone: 'plain' }, d1: bar(52, 134, 270, '發現環滿'), d2: bar(138, 208, 270, '停佇列', 'warn'), e1: bar(138, 212, 310, '等鎖', 'mute'), e2: bar(216, 334, 310, '全收完，重啟', 'ok'),
    f1: bar(52, 170, 350, '開著', 'ok'), f2: bar(174, 290, 350, '停著', 'warn'), f3: bar(294, 384, 350, '開著', 'ok'), r2: L(386, '重啟一定在停之後，佇列會再跑。', { tone: 'ok' }) },
  edges: {}, hot: ['b1', 'e2'] })
.p('有同一把鎖，「發現環滿」和「停佇列」對完成端來說是一步，重啟插不進去。整理成規則：')
.fig({ type: 'table', id: 'ct', title: '寫 queue_rq 的規則', cols: ['狀況', '回傳', '還要做'], rows: [ { cells: ['收下', '<code>BLK_STS_OK</code>', '先 <code>blk_mq_start_request()</code>；<code>bd->last</code> 時敲門鈴'] }, { cells: ['暫時滿', '<code>BLK_STS_DEV_RESOURCE</code>', '停佇列，完成時重啟；兩邊拿同一把鎖'] }, { cells: ['缺記憶體', '<code>BLK_STS_RESOURCE</code>', '不停佇列，core 稍後重試'] }, { cells: ['硬錯誤', '其他值', 'core 結束請求'] } ] })
.aside('<p><code>queue_rq</code> 在 <code>blk_mq_run_dispatch_ops()</code> 裡呼叫，多數情況拿著 RCU read lock，不能睡眠。要睡的 driver 必須設 <code>BLK_MQ_F_BLOCKING</code>。有 <code>->queue_rqs()</code> 時（virtio 有），plug 清空的批次可能走它而不經過 <code>queue_rq</code>。</p>', { kind: 'note' })
.conclude('<b>手法：把「暫時失敗」和「永久失敗」用不同的回傳值分開，暫時的由 kernel 排隊重送。</b>',
  { proof: 'GDB 的 backtrace：<code>virtio_queue_rq</code> ← <code>blk_mq_dispatch_rq_list</code> ← <code>__blk_mq_do_dispatch_sched</code> ← ... ← <code>blk_mq_run_work_fn</code>（在 kworker 上）。', cite: ['include/linux/blk-mq.h', 'requests to hardware, it must define this function. In case of errors'] })

.section('讓完成回到送出請求的那顆 CPU', {
  goal: '完成處理用的是送出者快取裡還熱的資料。',
  problem: '中斷落在哪顆 CPU 由硬體和中斷路由決定。在別顆 CPU 上做完成，請求、bio、等待的 task 全要跨 CPU 搬 cache line。' })
.p('virtio 的中斷處理把完成的請求逐一取出，交給 <code>blk_mq_complete_request()</code>：')
.code({ file: V, fn: 'static void virtblk_done(struct virtqueue *vq)', focus: { lk: 'spin_lock_irqsave(&vblk->vqs[qid].lock, flags);', get: 'while ((vbr = virtqueue_get_buf(vblk->vqs[qid].vq, &len)) != NULL) {', c: 'blk_mq_complete_request(req);', st: 'blk_mq_start_stopped_hw_queues(vblk->disk->queue, true);' } })
.code({ file: MQ, fn: 'bool blk_mq_complete_request_remote(struct request *rq)', focus: { st: 'WRITE_ONCE(rq->state, MQ_RQ_COMPLETE);', loc: 'return false;', ipi: 'blk_mq_complete_send_ipi(rq);', sirq: 'blk_mq_raise_softirq(rq);' } })
.p('三種結果：就在原地完成；送 IPI 給送出 CPU；單一硬體佇列時改到 softirq。輪詢的請求，或硬體佇列只對到目前這顆 CPU 時，直接就地完成。其餘的由 <code>blk_mq_complete_need_ipi()</code> 決定要不要送 IPI。預設設定下，同一顆 CPU，或共享快取且算力相同時，不送：多佇列就地處理，單佇列改到 softirq。')
.p('最後走到 <code>virtblk_request_done()</code> 和 <code>blk_mq_end_request()</code>。它分兩步。<code>blk_update_request()</code> 對讀寫完的每個 <code>bio</code> 呼叫 <code>bio_endio()</code>，再到 <code>bi_end_io</code>，接回第 3 回的 <code>folio_end_read()</code>（flush 序列裡的 bio 延後處理）。<code>__blk_mq_end_request()</code> 之後才收掉 <code>request</code>。')
.code({ file: MQ, fn: 'void blk_mq_end_request(struct request *rq, blk_status_t error)', focus: { u: 'if (blk_update_request(rq, error, blk_rq_bytes(rq)))', e: '__blk_mq_end_request(rq, error);' } })
.fig({ type: 'chain', id: 'cc', items: [ { id: 'a', fn: 'virtblk_done()', depth: 0, note: '中斷' }, { id: 'b', fn: 'blk_mq_complete_request()', depth: 1 }, { id: 'c', fn: 'virtblk_request_done()', depth: 2, note: '原地、IPI 或 softirq' }, { id: 'd', fn: 'blk_mq_end_request()', depth: 3 }, { id: 'e', fn: 'blk_update_request() → bio_endio() → bi_end_io → folio_end_read()', depth: 4, cls: 'hot' } ] })
.aside('<p>完成路徑常在中斷或 softirq 裡，所以 <code>bi_end_io</code> 不能睡眠。需要睡眠的收尾（例如 fsverity 驗證）要丟給 workqueue；第 3 回的 <code>mpage_end_io()</code> 就是這樣。7.4 也可以在 <code>bio</code> 設 <code>BIO_COMPLETE_IN_TASK</code>，完成時若在不能睡眠的環境，block 層會改到 workqueue 呼叫 <code>bi_end_io</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：記下是誰送的，完成時把工作搬回它的快取附近。</b>',
  { proof: '原始碼。未確認：在 QEMU 開 <code>irq_handler_entry</code> 和 <code>block_rq_complete</code> 事件比較兩者的 CPU 編號，可看到是否換 CPU。', cite: [MQ, '/* same CPU or cache domain and capacity?  Complete locally */'] })

.verify('<p><code>verify/run.sh ch14-bio-b1</code>（QEMU 掛一顆 <code>null-co</code> 的 virtio 磁碟，停在開機的分割表讀取）：</p><pre>ch14 bio op=0 sector=0 size=4096 vcnt=1\nch14 queue nr_hw_queues=1 max_sectors=8192 max_segments=254 logical_block_size=512\nch14 elevator=mq-deadline\nch14 virtio_queue_rq hctx=0 driver tag&gt;=0: 1 sched tag&gt;=0: 1 sector=0 bytes=4096 last=1\nch14 bt #1 blk_mq_dispatch_rq_list\nch14 bt #6 blk_mq_run_work_fn</pre><p>對照目標：一個佇列、預設 <code>mq-deadline</code>、請求帶兩個 tag、最後一個請求 <code>last=1</code>。</p>')
.emit();
