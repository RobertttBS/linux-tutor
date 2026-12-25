'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const C = 'block/blk-core.c', MQ = 'block/blk-mq.c', M = 'block/blk-merge.c';

P.chapter({ series: __dirname + '/series.json', n: 4 })
.recall('冷讀 1 MiB 時，<code>ext4</code> 送出 46 個 <code>bio</code>，其中只有 4 個是檔案資料。每個 <code>bio</code> 帶著裝置、sector、記憶體和完成函式。這回跟著它走進 block 層。')

.section('用一個物件描述任何一段 I/O', {
  goal: '檔案系統、swap、raw 裝置讀寫、堆疊裝置用同一種描述交給下層。',
  problem: '課本的磁碟介面是「讀第 N 個區塊到緩衝區」。實際的 I/O 常常磁碟位置連續，記憶體卻散在許多頁。而且下層可能要切割、重導到別的裝置、部分完成。' })
.code({ file: 'include/linux/blk_types.h', fn: 'struct bio {', from: 'struct bio {', to: 'bio_end_io_t		*bi_end_io;', title: 'struct bio（節錄：前半）',
  focus: { dev: 'struct block_device	*bi_bdev;', op: 'blk_opf_t		bi_opf;', vec: 'struct bio_vec		*bi_io_vec;', it: 'struct bvec_iter	bi_iter;', end: 'bio_end_io_t		*bi_end_io;' } })
.p('磁碟位置是<b>一段連續的 sector</b>（<code>bi_iter.bi_sector</code> 加 <code>bi_size</code>）。記憶體是 <code>bi_io_vec</code> 這個向量，每格是（page, offset, len）。<code>bi_iter</code> 是游標：誰處理到哪，只改游標，不改向量本身。所以切割和重送很便宜。')
.fig({ type: 'flow', id: 'bio', title: '磁碟連續，記憶體分散', nodes: [
  { id: 'd', label: 'sector 2050 起', sub: '連續的一段', kind: 'hw', col: 2, row: 1 }, { id: 'b', label: 'struct bio', sub: 'bi_iter 游標', kind: 'mem', col: 2, row: 2 },
  { id: 'v1', label: 'bvec 0', sub: 'folio A', kind: 'mem', col: 1, row: 3 }, { id: 'v2', label: 'bvec 1', sub: 'folio B', kind: 'mem', col: 2, row: 3 }, { id: 'v3', label: 'bvec 2', sub: 'folio C', kind: 'mem', col: 3, row: 3 } ],
 edges: [ { from: 'b', to: 'd', kind: 'data' }, { from: 'b', to: 'v1', kind: 'pass' }, { from: 'b', to: 'v2', kind: 'pass' }, { from: 'b', to: 'v3', kind: 'pass' } ] })
.p('送出只有一個入口 <code>submit_bio()</code>。它做記帳，然後交給 <code>submit_bio_noacct()</code> 做檢查：超出裝置尾端、唯讀、分割區位移：')
.code({ file: C, fn: 'void submit_bio(struct bio *bio)', focus: { r: 'task_io_account_read(bio->bi_iter.bi_size);', s: 'submit_bio_noacct(bio);' } })
.code({ file: C, fn: 'void submit_bio_noacct(struct bio *bio)', from: 'if (!bio_flagged(bio, BIO_REMAPPED)) {', to: 'goto end_io;', toNear: 854, title: 'submit_bio_noacct()（節錄：位置檢查）', focus: { eod: 'if (unlikely(bio_check_eod(bio)))', p: 'unlikely(blk_partition_remap(bio)))' } })
.p('分割區在這裡變成整顆磁碟上的位移。下層的 driver 不需要知道分割區。')
.conclude('<code>bio</code> = 一段連續的磁碟位置 + 一串記憶體片段 + 完成時呼叫誰。',
  { proof: 'GDB 停在開機時第一個 <code>blk_mq_submit_bio</code>（掃分割表）：<code>op=0 sector=0 size=4096 vcnt=1</code>。', cite: ['include/linux/bvec.h', 'Current device address in 512 byte sectors.'] })

.section('讓堆疊裝置不會無限遞迴', {
  goal: 'dm、md 這類裝置把 bio 轉給下層時，kernel stack 深度不隨層數增加。',
  problem: '邏輯磁區、RAID、加密都是「虛擬裝置」，收到 bio 後改寫再送給下一層。直接函式呼叫的話，疊三層就是三層遞迴，再加上檔案系統和記憶體回收，stack 會爆。' })
.p('<code>current->bio_list</code> 就是解法。如果目前這個 task 已經在送 bio，新的 bio 只放進清單，回到最外層迴圈再處理：')
.code({ file: C, fn: 'void submit_bio_noacct_nocheck(struct bio *bio, bool split)', from: 'if (current->bio_list) {', to: '__submit_bio_noacct(bio);', title: 'submit_bio_noacct_nocheck()（節錄：分派）',
  focus: { q: 'if (current->bio_list) {', head: 'bio_list_add_head(&current->bio_list[0], bio);', tail: 'bio_list_add(&current->bio_list[0], bio);', mq: '__submit_bio_noacct_mq(bio);' } })
.code({ file: C, fn: 'static void __submit_bio_noacct_mq(struct bio *bio)', focus: { set: 'current->bio_list = bio_list;', loop: '} while ((bio = bio_list_pop(&bio_list[0])));', clr: 'current->bio_list = NULL;' } })
.p('沒有自己 <code>submit_bio</code> 的裝置（一般的 <code>blk-mq</code> 磁碟）走上面這個短迴圈。虛擬裝置走較長的版本，它把新 bio 依「同一層」和「下一層」排序，先做下層。')
.aside('<p><code>split</code> 參數決定插在清單頭或尾：切割剩下的部分要排在最前面，才能緊接著原本的順序處理。</p>', { kind: 'deep' })
.conclude('<b>手法：把遞迴換成 task 上的工作清單。</b>',
  { proof: '原始碼。下一節的切割就走這條清單。', cite: [C, 'We only want one ->submit_bio to be active at a time, else stack'] })

.section('把太大的 bio 切成裝置收得下的大小', {
  goal: '上層不需要知道裝置的上限，照樣可以送大的 bio。',
  problem: '每個裝置有上限：單次最多多少 sector、最多幾段記憶體、段之間能否有間隙。檔案系統要是得遵守這些，每個檔案系統都要重寫一次。' })
.p('<code>blk_mq_submit_bio()</code> 一開始呼叫 <code>__bio_split_to_limits()</code>。小的 bio 走快路徑，只有一段時不用算：')
.code({ file: 'block/blk.h', fn: 'static inline struct bio *__bio_split_to_limits(struct bio *bio,', focus: { may: 'if (bio_may_need_split(bio, lim))', rw: 'return bio_split_rw(bio, lim, nr_segs);', one: '*nr_segs = 1;' } })
.p('要切時，<code>bio_split_io_at()</code> 逐段累加，超過上限就停。然後切：')
.code({ file: M, fn: 'struct bio *bio_submit_split_bioset(struct bio *bio, unsigned int split_sectors,',
  focus: { s: 'struct bio *split = bio_split(bio, split_sectors, GFP_NOIO, bs);', ch: 'bio_chain(split, bio);', re: 'submit_bio_noacct_nocheck(bio, true);', ret: 'return split;' } })
.p('<code>bio_split()</code> 複製出前半段，原本的 <code>bio</code> 游標往後推成剩下的部分。前半直接繼續走，後半放回清單。')
.code({ file: 'block/bio.c', fn: 'void bio_chain(struct bio *bio, struct bio *parent)', focus: { p: 'bio->bi_private = parent;', inc: 'bio_inc_remaining(parent);' } })
.p('<code>bio_chain()</code> 讓前半完成時先通知後半。後半的 <code>__bi_remaining</code> 要歸零，上層的 <code>bi_end_io</code> 才會被呼叫一次。')
.fig({ type: 'memory', id: 'sp', title: 'max_sectors 是 256 時，一個 512 sector 的 bio', regions: [ { id: 'f', label: 'split：2074 + 256', w: 4, cls: 'hot' }, { id: 'r', label: '剩下的 bio：2330 + 256', w: 4, cls: 'data' } ], caption: '前半是新的 clone，後半是原本那個物件。sector 號碼取決於檔案配置，每次執行可能不同。' })
.conclude('<b>手法：上限放在下層，由下層切割；用引用計數把多個完成合成一個。</b>',
  { proof: '把 <code>max_sectors_kb</code> 從 4096 改成 128 後，direct 讀 1 MiB 出現 4 次 <code>block_split</code>：<code>2074 / 2330</code>、<code>2586 / 2842</code>、<code>3098 / 3354</code>、<code>3610 / 3866</code>，<code>rq_issue</code> 從 10 個變 14 個。', cite: [M, 'bio = bio_submit_split_bioset(bio, split_sectors,'] })

.section('讓相鄰的小請求黏成一個', {
  goal: '一連串相鄰的讀取，裝置只收到一個請求。',
  problem: '檔案系統常常一塊一塊送出。每個都直接交給裝置，就有固定成本：一次命令、一次中斷。硬體和虛擬化都偏好少而大的請求。' })
.p('送出者先放一個 <code>blk_plug</code>。plug 在 stack 上，掛在 <code>current->plug</code>。之後送出的請求先留在裡面：')
.code({ file: C, fn: 'void blk_start_plug_nr_ios(struct blk_plug *plug, unsigned short nr_ios)', focus: { n: 'if (tsk->plug)', set: 'tsk->plug = plug;' } })
.p('巢狀的 plug 被忽略，只有最外層生效。新的 bio 先試著接到 plug 裡最後一個請求後面：')
.code({ file: M, fn: 'bool blk_attempt_plug_merge(struct request_queue *q, struct bio *bio,', focus: { pl: 'if (!plug || rq_list_empty(&plug->mq_list))', t: 'rq = plug->mq_list.tail;', m: 'return blk_attempt_bio_merge(q, rq, bio, nr_segs, false) ==' } })
.p('只看尾端（單一佇列時），成本固定。plug 不會無限長大：')
.code({ file: MQ, fn: 'static void blk_add_rq_to_plug(struct blk_plug *plug, struct request *rq)', focus: { cnt: '} else if (plug->rq_count >= blk_plug_max_rq_count(plug) ||', sz: 'blk_rq_bytes(last) >= BLK_PLUG_FLUSH_SIZE)) {', fl: 'blk_mq_flush_plug_list(plug, false);' } })
.p('單一佇列時超過 32 個請求（跨多個佇列時是 64），或在允許合併的佇列上尾端請求已達 128 KiB，就先送出。')
.fig({ type: 'queue', id: 'q', title: 'ext2 讀 inode 表：32 個 1 KiB 的 bio', slots: [ { id: 's1', label: '16396', cls: 'hot' }, { id: 's2', label: '16398' }, { id: 's3', label: '16400' }, { id: 's4', label: '…' }, { id: 's5', label: '16458' } ] })
.conclude('<b>手法：批次化。呼叫端用 plug 宣告「我還有很多要送」，下層才知道可以等一下。</b>',
  { proof: '冷讀時 trace 有 32 個連續的 <code>RA ... + 2</code>，31 個 <code>block_bio_backmerge</code>，最後一次 <code>block_rq_issue: RA 32768 () 16396 + 64</code>。本章列出的 sector 號碼取決於檔案系統配置，每次執行可能不同。', cite: [M, 'bool blk_attempt_plug_merge(struct request_queue *q, struct bio *bio,'] })

.section('讓攢著的請求在睡覺前送出去', {
  goal: '送出者在等結果時，不會因為請求還攢在自己手上而永遠等不到。',
  problem: 'plug 把請求放在送出者身上。如果送出者接著睡覺等某一頁，而那一頁的請求還沒送給裝置，它永遠醒不來。要求每個呼叫端記得先 <code>finish</code> 太脆弱。' })
.p('排程器在 task 即將睡覺時自動清掉 plug：')
.code({ file: 'kernel/sched/core.c', fn: 'static inline void sched_submit_work(struct task_struct *tsk)', from: '* If we are going to sleep and we have plugged IO queued,', to: 'blk_flush_plug(tsk->plug, true);', title: 'sched_submit_work()（節錄）', focus: { f: 'blk_flush_plug(tsk->plug, true);' } })
.p('第二個參數 <code>from_schedule=true</code>。這時不在目前的 task 上跑 dispatch，而是以 <code>blk_mq_run_hw_queue(hctx, true)</code> 交給 kblockd workqueue：')
.code({ file: MQ, fn: 'static void blk_mq_dispatch_list(struct rq_list *rqs, bool from_sched)', from: 'trace_block_unplug(this_hctx->queue, depth, !from_sched);', to: 'blk_mq_insert_requests(this_hctx, this_ctx, &list, from_sched);', title: 'blk_mq_dispatch_list()（節錄：分三路）',
  focus: { el: '} else if (this_hctx->queue->elevator) {', ins: 'this_hctx->queue->elevator->type->ops.insert_requests(this_hctx,', run: 'blk_mq_run_hw_queue(this_hctx, from_sched);', last: 'blk_mq_insert_requests(this_hctx, this_ctx, &list, from_sched);' } })
.fig({ type: 'flow', id: 'fl', title: 'plug 什麼時候清空', nodes: [
  { id: 'a', label: 'blk_finish_plug', sub: '呼叫端主動', kind: 'code', col: 1, row: 1 }, { id: 'b', label: 'task 要睡', sub: 'schedule', kind: 'code', col: 3, row: 1 }, { id: 'c', label: '滿了', sub: '32 個或 128 KiB', kind: 'note', col: 2, row: 1 },
  { id: 'd', label: 'blk_mq_flush_plug_list', kind: 'code', col: 2, row: 2 }, { id: 'e', label: '裝置', kind: 'hw', col: 2, row: 3 } ],
 edges: [ { from: 'a', to: 'd', kind: 'call' }, { from: 'b', to: 'd', kind: 'call' }, { from: 'c', to: 'd', kind: 'call' }, { from: 'd', to: 'e', kind: 'data', label: '直接或 kworker' } ] })
.aside('<p>常見錯法：以為 <code>blk_finish_plug()</code> 之後請求一定已經到裝置上。它只保證離開 plug，可能還在 scheduler 或 dispatch 清單。</p>', { kind: 'deep' })
.conclude('<b>手法：把「一定要做的收尾」掛在排程器上，不靠每個呼叫端記得。</b>',
  { proof: '冷讀共 15 個 <code>block_rq_issue</code>，9 個由 <code>kworker</code> 送出。用 stack trace 分類非同步的 <code>run_hw_queue</code>：5 次來自 <code>blk_mq_dispatch_list</code>（清 plug），4 次來自 <code>blk_mq_submit_bio</code>（沒有 plug、掛了 scheduler 的請求本來就非同步執行）。', cite: [MQ, 'if (async || !cpumask_test_cpu(raw_smp_processor_id(), hctx->cpumask)) {'] })

.section('讓切開和合併後的 I/O 仍然只回報一次完成', {
  goal: '上層的 <code>bi_end_io</code> 對每個原始 <code>bio</code> 恰好呼叫一次，錯誤不會被吞掉。',
  problem: '一個 bio 可能被切成好幾個，好幾個 bio 也可能併成一個請求。完成順序不固定。上層（例如 page cache）只想知道「我交出去的那一段好了沒、有沒有錯」。' })
.p('所有完成都走 <code>bio_endio()</code>。它先扣 <code>__bi_remaining</code>，沒歸零就直接返回：')
.code({ file: 'block/bio.c', fn: 'void bio_endio(struct bio *bio)', from: 'again:', to: 'goto again;', title: 'bio_endio()（節錄：前半）',
  focus: { rem: 'if (!bio_remaining_done(bio))', chain: 'if (bio->bi_end_io == bio_chain_endio) {', loop: 'bio = __bio_chain_endio(bio);' } })
.p('鏈上的子 <code>bio</code> 完成時，用迴圈往上走到父 <code>bio</code>，不用遞迴（原始碼註解說明：避免 stack 爆掉）。')
.p('反方向的合併由 request 處理：一個 <code>request</code> 串著多個 <code>bio</code>（<code>bi_next</code>），完成時 <code>blk_update_request()</code> 依完成的位元組數逐個呼叫。裝置只完成一部分時，只有前面那些 <code>bio</code> 被結束。')
.fig({ type: 'flow', id: 'end', title: '一個大的 bio 切成兩半', nodes: [
  { id: 'c', label: 'split 完成', sub: '子', kind: 'code', col: 1, row: 1 }, { id: 'p', label: '剩下的完成', sub: '父', kind: 'code', col: 3, row: 1 },
  { id: 'r', label: '__bi_remaining', sub: '歸零才往下', kind: 'mem', col: 2, row: 2 }, { id: 'e', label: 'bi_end_io', sub: '呼叫一次', kind: 'ok', col: 2, row: 3 } ],
 edges: [ { from: 'c', to: 'r', kind: 'call' }, { from: 'p', to: 'r', kind: 'call' }, { from: 'r', to: 'e', kind: 'pass' } ] })
.aside('<p>寫 bio-based driver 的常見錯法：收到 <code>bio</code> 後某條錯誤路徑直接 <code>return</code>，忘了 <code>bio_endio()</code> 或 <code>bio_io_error()</code>。結果等在 folio 上的 task 永遠睡著。反過來，呼叫兩次會讓記憶體被重複使用。</p>', { kind: 'note' })
.conclude('<b>手法：切割時建父子鏈，用一個原子計數把 N 個完成收成 1 個。</b>',
  { proof: '原始碼。可觀察點：<code>block_bio_complete</code> tracepoint。未確認：在上面的切割實驗打開它，確認每個原始 <code>bio</code> 只出現一次。', cite: [['block/bio.c', 'bio_inc_remaining(parent);'], ['block/blk-mq.c', 'bool blk_update_request(struct request *req, blk_status_t error,']] })

.verify('<p>實驗的 <code>first-cold</code> 段落（<code>dd bs=4k</code> 冷讀）。46 個 <code>bio</code>、31 次合併、15 個請求：</p><pre>block_bio_queue: RA 16396 + 2\nblock_bio_queue: RA 16398 + 2\nblock_bio_backmerge: RA 16398 + 2\n...（共 31 次）\nblock_rq_issue: RA 32768 () 16396 + 64 [dd]\nblock_rq_issue: R 1024 () 548 + 2 [kworker/2:1H]</pre><p>對照目標：上層照自己的粒度送，裝置收到的是合併後的請求。46 − 31 = 15，數字對得起來。</p>')
.next('請求離開 plug 之後，要在很多 CPU 和很少的硬體佇列之間分配。下回看 <code>blk-mq</code>。')
.emit();
