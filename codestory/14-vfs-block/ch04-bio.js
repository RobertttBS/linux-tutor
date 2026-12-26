'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b1/.config') });
const C = 'block/blk-core.c', MQ = 'block/blk-mq.c', M = 'block/blk-merge.c';

// 圖用的小工具：文字、方塊、靠左文字、時間區間
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const L = (y, label, o = {}) => T(6, y, label, { anchor: 'start', ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, ...(label ? { label } : {}), tone });
const fr = (x, y, label, tone = 'plain') => B(x, y, 156, 36, label, { tone });
const endG = (k, y, title, first) => ({ [k + 't']: L(y, title), [k + 'l1']: L(y + 32, '前半'), [k + 'l2']: L(y + 70, '後半'), [k + 'l3']: L(y + 108, '計數'),
  [k + 'a']: bar(52, first ? 150 : 296, y + 32, '讀取中', 'accent'), [k + 'b']: bar(66, first ? 296 : 150, y + 70, '讀取中', 'warn'),
  [k + 'c2']: bar(52, 150, y + 108, '2'), [k + 'c1']: bar(154, 296, y + 108, '1：還不通知'), [k + 'c0']: bar(300, 384, y + 108, '0：通知', 'ok') });

P.chapter({ series: __dirname + '/series.json', n: 4 })
.recall('冷讀 1 MiB 時，<code>ext4</code> 送出 46 個 <code>bio</code>，其中只有 4 個是檔案資料。每個 <code>bio</code> 帶著裝置、sector、記憶體和完成函式。這回跟著它走進 block 層。')

.section('用一個物件描述任何一段 I/O', {
  goal: '檔案系統、swap、raw 裝置讀寫、stack 裝置用同一種描述交給下層。',
  problem: '課本的磁碟介面是「讀第 N 個區塊到緩衝區」。實際的 I/O 常常磁碟位置連續，記憶體卻散在許多頁。而且下層可能要切割、重導到別的裝置、部分完成。' })
.code({ file: 'include/linux/blk_types.h', fn: 'struct bio {', from: 'struct bio {', to: 'bio_end_io_t		*bi_end_io;', title: 'struct bio（節錄：前半）',
  focus: { dev: 'struct block_device	*bi_bdev;', op: 'blk_opf_t		bi_opf;', vec: 'struct bio_vec		*bi_io_vec;', it: 'struct bvec_iter	bi_iter;', end: 'bio_end_io_t		*bi_end_io;' } })
.p('磁碟位置是<b>一段連續的 sector</b>（<code>bi_iter.bi_sector</code> 加 <code>bi_size</code>）。記憶體是 <code>bi_io_vec</code> 這個向量，每格是（page, offset, len）。<code>bi_iter</code> 是游標：誰處理到哪，只改游標，不改向量本身。所以切割和重送很便宜。')
.fig({ type: 'flow', id: 'bio', title: '磁碟連續，記憶體分散', nodes: [
  { id: 'd', label: 'sector 2050 起', sub: '連續的一段', kind: 'hw', col: 2, row: 1 }, { id: 'b', label: 'struct bio', sub: 'bi_iter 游標', kind: 'mem', col: 2, row: 2 },
  { id: 'v1', label: 'bvec 0', sub: 'folio A', kind: 'mem', col: 1, row: 3 }, { id: 'v2', label: 'bvec 1', sub: 'folio B', kind: 'mem', col: 2, row: 3 }, { id: 'v3', label: 'bvec 2', sub: 'folio C', kind: 'mem', col: 3, row: 3 } ],
 edges: [ { from: 'b', to: 'd', kind: 'data' }, { from: 'b', to: 'v1', kind: 'pass' }, { from: 'b', to: 'v2', kind: 'pass' }, { from: 'b', to: 'v3', kind: 'pass' } ] })
.p('送出只有一個入口 <code>submit_bio()</code>。它做記帳，然後交給 <code>submit_bio_noacct()</code>。寫到唯讀裝置時，這裡只印一次警告，<code>bio</code> 照樣往下送。超出裝置尾端的 <code>bio</code> 則在這裡以錯誤結束：', { cite: [C, 'static inline void bio_check_ro(struct bio *bio)'] })
.code({ file: C, fn: 'void submit_bio(struct bio *bio)', focus: { r: 'task_io_account_read(bio->bi_iter.bi_size);', s: 'submit_bio_noacct(bio);' } })
.code({ file: C, fn: 'void submit_bio_noacct(struct bio *bio)', from: 'if (!bio_flagged(bio, BIO_REMAPPED)) {', to: 'goto end_io;', toNear: 854, title: 'submit_bio_noacct()（節錄：位置檢查）', focus: { eod: 'if (unlikely(bio_check_eod(bio)))', p: 'unlikely(blk_partition_remap(bio)))' } })
.p('分割區在這裡變成整顆磁碟上的位移。下層的 driver 不需要知道分割區。')
.conclude('<code>bio</code> = 一段連續的磁碟位置 + 一串記憶體片段 + 完成時呼叫誰。',
  { proof: 'GDB 停在開機時第一個 <code>blk_mq_submit_bio</code>（掃分割表）：<code>op=0 sector=0 size=4096 vcnt=1</code>。', cite: ['include/linux/bvec.h', 'Current device address in 512 byte sectors.'] })

.section('讓 stack 裝置不會無限遞迴', {
  goal: 'dm、md 這類裝置把 bio 轉給下層時，kernel stack 深度不隨層數增加。',
  problem: '邏輯磁區、RAID、加密都是「虛擬裝置」，收到 bio 後改寫再送給下一層。直接函式呼叫的話，疊三層就是三層遞迴，再加上檔案系統和記憶體回收，stack 會爆。' })
.p('<code>current->bio_list</code> 就是解法。如果目前這個 task 已經在送 bio，新的 bio 只放進清單，回到最外層迴圈再處理：')
.code({ file: C, fn: 'void submit_bio_noacct_nocheck(struct bio *bio, bool split)', from: 'if (current->bio_list) {', to: '__submit_bio_noacct(bio);', title: 'submit_bio_noacct_nocheck()（節錄：分派）',
  focus: { q: 'if (current->bio_list) {', head: 'bio_list_add_head(&current->bio_list[0], bio);', tail: 'bio_list_add(&current->bio_list[0], bio);', mq: '__submit_bio_noacct_mq(bio);' } })
.code({ file: C, fn: 'static void __submit_bio_noacct_mq(struct bio *bio)', focus: { set: 'current->bio_list = bio_list;', loop: '} while ((bio = bio_list_pop(&bio_list[0])));', clr: 'current->bio_list = NULL;' } })
.p('看圖比較兩種做法各用掉幾段 stack（待送清單就是 <code>current->bio_list</code>）：')
.fig({ type: 'tree', id: 'rec', title: '疊再多層，stack 也不會變深', alt: '左邊直接呼叫時每多一層裝置就多一段 stack。右邊把下一層的 bio 記進待送清單就返回，由外層迴圈再送，stack 深度固定',
  width: 390, height: 316, legend: '例子是邏輯磁區疊在 RAID 0 上。除了待送清單，每個長方形是一段 stack，不按比例。',
  items: { t1: T(92, 16, '假設：直接呼叫下一層', { tone: 'red' }), t2: T(298, 16, '實際：先記進待送清單', { tone: 'ok' }),
    a0: fr(92, 52, '檔案系統'), a1: fr(92, 108, '邏輯磁區', 'warn'), a2: fr(92, 164, 'RAID 0', 'warn'), a3: fr(92, 220, '磁碟', 'red'), a4: T(92, 256, '每多一層，再深一段', { size: 13 }),
    b0: fr(298, 52, '檔案系統'), b1: fr(298, 108, '外層迴圈', 'accent'), b2: fr(298, 164, '這一層：邏輯磁區', 'ok'), li: B(298, 246, 156, 46, '待送清單', { sub: '記著 RAID 0 的 bio' }), b4: T(298, 290, '返回後，迴圈拿出來再送', { size: 13 }) },
  edges: { x0: { from: 'a0', to: 'a1' }, x1: { from: 'a1', to: 'a2' }, x2: { from: 'a2', to: 'a3' }, y0: { from: 'b0', to: 'b1' }, y1: { from: 'b1', to: 'b2' }, y2: { from: 'b2', to: 'li', label: '記下就返回' } }, hot: ['li', 'y2'] })
.p('下一層的 bio 要等目前這一層返回後才送，所以疊幾層 stack 都一樣深。')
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
.p('<code>bio_chain()</code> 讓前半完成時先通知後半。後半的 <code>__bi_remaining</code> 原本是 1，<code>bio_chain()</code> 再加 1，所以從 2 開始。它要歸零，上層的 <code>bi_end_io</code> 才會被呼叫一次。')
.p('看切開前後，哪些東西變了、哪些沒變：')
.fig({ type: 'tree', id: 'sp', title: '切一刀，記憶體片段清單不動', alt: '八格記憶體片段清單只有一份，切開後新的 bio 看前四格，原本的 bio 看後四格',
  width: 390, height: 262, legend: '裝置上限是 256 個 sector，圖上的長度也以 sector 計。片段數是例子，這裡剛好切在片段邊界。sector 號碼每次執行可能不同。',
  items: { t0: L(14, '記憶體片段清單（bi_io_vec），只有一份'), ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6, 7].map(i => ['v' + i, B(28 + 47.7 * i, 46, 44, 34, String(i), { tone: i < 4 ? 'accent' : 'warn' })])),
    t1: L(90, '切之前'), o: bar(6, 384, 116, '原本的 bio：2074 起，512 個'), t2: L(152, '切之後'),
    s: bar(6, 193, 184, '新的：2074 起，256', 'accent'), r: bar(197, 384, 184, '原本的：2330 起，256', 'warn'), n1: T(100, 216, '先往下送'), n2: T(290, 216, '排回待送清單'), n3: L(246, '兩個 bio 指向同一份片段清單，各看自己那一段。') },
  edges: {}, hot: ['s', 'r'] })
.p('切割不搬資料，也不複製片段清單：新的 bio 是前半的 clone，原本的 bio 只把游標往後推。')
.conclude('<b>手法：上限放在下層，由下層切割；用引用計數把多個完成合成一個。</b>',
  { proof: '把 <code>max_sectors_kb</code> 從 4096 改成 128 後，direct 讀 1 MiB 出現 4 次 <code>block_split</code>：<code>2074 / 2330</code>、<code>2586 / 2842</code>、<code>3098 / 3354</code>、<code>3610 / 3866</code>，<code>rq_issue</code> 從 10 個變 14 個。', cite: [M, 'bio = bio_submit_split_bioset(bio, split_sectors,'] })

.section('讓相鄰的小請求黏成一個', {
  goal: '一連串相鄰的讀取，裝置只收到一個請求。',
  problem: '檔案系統常常一塊一塊送出。每個都直接交給裝置，就有固定成本：一次命令、一次中斷。硬體和虛擬化都偏好少而大的請求。' })
.p('送出者先放一個 <code>blk_plug</code>。plug 在 stack 上，掛在 <code>current->plug</code>。之後送出的請求先留在裡面：')
.code({ file: C, fn: 'void blk_start_plug_nr_ios(struct blk_plug *plug, unsigned short nr_ios)', focus: { n: 'if (tsk->plug)', set: 'tsk->plug = plug;' } })
.p('巢狀的 plug 被忽略，只有最外層生效。新的 bio 先試著接到 plug 裡最後一個請求後面：')
.code({ file: M, fn: 'bool blk_attempt_plug_merge(struct request_queue *q, struct bio *bio,', focus: { pl: 'if (!plug || rq_list_empty(&plug->mq_list))', t: 'rq = plug->mq_list.tail;', m: 'return blk_attempt_bio_merge(q, rq, bio, nr_segs, false) ==' } })
.p('plug 裡只有同一顆磁碟的請求時，只看尾端，成本固定。plug 不會無限長大：')
.code({ file: MQ, fn: 'static void blk_add_rq_to_plug(struct blk_plug *plug, struct request *rq)', focus: { cnt: '} else if (plug->rq_count >= blk_plug_max_rq_count(plug) ||', sz: 'blk_rq_bytes(last) >= BLK_PLUG_FLUSH_SIZE)) {', fl: 'blk_mq_flush_plug_list(plug, false);' } })
.p('裡面已經有 32 個請求（混有多顆磁碟的請求時是 64 個），或在允許合併的佇列上，plug 裡第一個請求已達 128 KiB，就先送出。變數叫 <code>last</code>，但 <code>rq_list_peek()</code> 取的是開頭。')
.p('看 32 個相鄰的 <code>bio</code> 怎麼變成一個請求（程式碼節錄自 <code>blk_mq_submit_bio()</code>）：')
.fig({ type: 'anim', id: 'plug', title: '先攢在手上，相鄰的就黏成一個', alt: '第一個 bio 在 plug 裡變成請求，後面相鄰的 bio 一個個接上去，清空時只送出一個請求',
  width: 390, height: 268, legend: '數字是「起始 sector + 長度」。例子是檔案系統讀 inode 表，32 個 1 KiB 的 bio。省略 scheduler、合併函式的參數、建立請求的程式碼，和同一個 plug 裡另一個 1 KiB 的讀取。',
  code: { cite: 'block/blk-mq.c', lines: ['if (blk_mq_attempt_bio_merge(…))', '    goto queue_exit;', 'if (plug) {', '    blk_add_rq_to_plug(plug, rq);', '    return;'],
    src: ['if (blk_mq_attempt_bio_merge(q, bio, nr_segs))', null, null, null, null] },
  items: { fr: B(195, 136, 370, 76), nm: T(286, 86, 'plug（送出者自己的）'), rq: B(80, 136, 110, 44, '98312 + 2', { sub: '請求', tone: 'accent' }),
    bio: B(80, 36, 130, 44, 'bio 98312 + 2', { tone: 'warn' }), n: T(286, 36, '已處理 0 個 bio'), dev: B(195, 236, 150, 44, '磁碟', { sub: '收到 0 個請求' }) },
  edges: { in: { from: 'bio', to: 'rq' }, out: { from: 'rq', to: 'dev' } }, hidden: ['rq', 'in', 'out'],
  steps: [
    { say: '檔案系統先掛上 plug，意思是「我還有很多要送」。第一個 bio 來了。', hot: ['bio'] },
    { say: 'plug 是空的，沒得接。這個 bio 做成一個請求，留在 plug 裡，還不給磁碟。', line: 3, set: { n: { label: '已處理 1 個 bio' } }, hide: ['bio'], show: ['rq'], hot: ['rq'] },
    { say: '第二個 bio 來了，先試著合併。它從 98314 開始，正好是請求的結尾（98312 + 2）。', line: 0, set: { bio: { label: 'bio 98314 + 2' } }, show: ['bio', 'in'], hot: ['bio', 'in'] },
    { say: '合併成功：接在後面，請求變長。不必再做新的請求，直接跳到結尾。', line: 1, set: { rq: { label: '98312 + 4', x: 95, w: 140 }, n: { label: '已處理 2 個 bio' } }, hide: ['bio', 'in'], hot: ['rq'] },
    { say: '後面 30 個也都相鄰，一個個接上去。還是只有一個請求，離 32 個請求的上限很遠。', line: 1, set: { rq: { label: '98312 + 64', x: 195, w: 330 }, n: { label: '已處理 32 個 bio' } }, hot: ['rq'] },
    { say: '檔案系統說「送完了」，plug 清空。這 32 個 bio，磁碟只收到一個 32 KiB 的請求。', set: { rq: { sub: '送走了', tone: 'mute' }, dev: { sub: '收到 1 個請求', tone: 'ok' } }, show: ['out'], hot: ['out', 'dev'] } ] })
.p('如果送出者還沒送完就要睡覺，排程器會替它清空 plug，見下一節。')
.conclude('<b>手法：批次化。呼叫端用 plug 宣告「我還有很多要送」，下層才知道可以等一下。</b>',
  { proof: '冷讀時 trace 有 32 個連續的 <code>RA ... + 2</code>，31 個 <code>block_bio_backmerge</code>，最後一次 <code>block_rq_issue: RA 32768 () 98312 + 64</code>。本章列出的 sector 號碼取決於檔案系統配置，每次執行可能不同。', cite: [M, 'bool blk_attempt_plug_merge(struct request_queue *q, struct bio *bio,'] })

.section('讓攢著的請求在睡覺前送出去', {
  goal: '送出者在等結果時，不會因為請求還攢在自己手上而永遠等不到。',
  problem: 'plug 把請求放在送出者身上。如果送出者接著睡覺等某一頁，而那一頁的請求還沒送給裝置，它永遠醒不來。要求每個呼叫端記得先 <code>finish</code> 太脆弱。' })
.p('排程器在 task 即將睡覺時自動清掉 plug：')
.code({ file: 'kernel/sched/core.c', fn: 'static inline void sched_submit_work(struct task_struct *tsk)', from: '* If we are going to sleep and we have plugged IO queued,', to: 'blk_flush_plug(tsk->plug, true);', title: 'sched_submit_work()（節錄）', focus: { f: 'blk_flush_plug(tsk->plug, true);' } })
.p('第二個參數 <code>from_schedule=true</code>。這時不在目前的 task 上跑 dispatch，而是以 <code>blk_mq_run_hw_queue(hctx, true)</code> 交給 kblockd workqueue（<code>hctx</code> 是硬體佇列，下回細講）：')
.code({ file: MQ, fn: 'static void blk_mq_dispatch_list(struct rq_list *rqs, bool from_sched)', from: 'trace_block_unplug(this_hctx->queue, depth, !from_sched);', to: 'blk_mq_insert_requests(this_hctx, this_ctx, &list, from_sched);', title: 'blk_mq_dispatch_list()（節錄：分三路）',
  focus: { el: '} else if (this_hctx->queue->elevator) {', ins: 'this_hctx->queue->elevator->type->ops.insert_requests(this_hctx,', run: 'blk_mq_run_hw_queue(this_hctx, from_sched);', last: 'blk_mq_insert_requests(this_hctx, this_ctx, &list, from_sched);' } })
.fig({ type: 'flow', id: 'fl', title: 'plug 什麼時候清空', nodes: [
  { id: 'a', label: 'blk_finish_plug', sub: '呼叫端主動', kind: 'code', col: 1, row: 1 }, { id: 'b', label: 'task 要睡', sub: 'schedule', kind: 'code', col: 3, row: 1 }, { id: 'c', label: '滿了', sub: '32 個或 128 KiB', kind: 'note', col: 2, row: 1 },
  { id: 'd', label: 'blk_mq_flush_plug_list', kind: 'code', col: 2, row: 2 }, { id: 'e', label: '裝置', kind: 'hw', col: 2, row: 3 } ],
 edges: [ { from: 'a', to: 'd', kind: 'call' }, { from: 'b', to: 'd', kind: 'call' }, { from: 'c', to: 'd', kind: 'call' }, { from: 'd', to: 'e', kind: 'data', label: '直接或 kworker' } ] })
.p('在 trace 裡看得到這件事。實驗的 <code>direct-1m</code> 段落（<code>dd bs=1M iflag=direct</code>）開頭是這樣（省略裝置編號和優先權欄）：')
.p('<pre>block_bio_queue: RS 2050 + 24 [dd]\nblock_getrq: RS 2050 + 24 [dd]\nblock_plug: [dd]\nblock_bio_queue: R 548 + 2 [dd]\nblock_getrq: R 548 + 2 [dd]\nblock_unplug: [dd] 2\nblock_rq_insert: RS 12288 () 2050 + 24 [dd]\nblock_rq_insert: R 1024 () 548 + 2 [dd]</pre>')
.p('<code>block_plug</code> 表示第一個請求放進空的 plug。兩個 <code>bio</code> 的 sector 不相鄰，所以各自成為一個請求。<code>block_unplug: [dd] 2</code> 的數字是請求數：這次從 plug 放出 2 個。接著兩個 <code>block_rq_insert</code> 就是它們排進 scheduler。', { cite: [['include/trace/events/block.h', '__entry->nr_rq = depth;'], [MQ, 'trace_block_plug(rq->q);', 1402]] })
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
.p('回到切成兩半的 <code>bio</code>，看先完成的那一半發生什麼事：')
.fig({ type: 'timeline', id: 'end', title: '不管哪一半先完成，歸零那次才通知上層', alt: '前半先完成或後半先完成，計數都從 2 減到 1 再到 0，歸零時才呼叫一次上層的完成函式',
  width: 390, height: 294, legend: '由左到右是時間，不按比例。計數是後半（原本的 bio）的 __bi_remaining。',
  items: { ...endG('p', 14, '前半先完成', true), ...endG('q', 160, '後半先完成', false) }, edges: {}, hot: ['pc0', 'qc0'] })
.p('先完成的一半只把計數減 1，後完成的那一半讓計數歸零，上層的 <code>bi_end_io</code> 才被呼叫一次。')
.aside('<p>寫 bio-based driver 的常見錯法：收到 <code>bio</code> 後某條錯誤路徑直接 <code>return</code>，忘了 <code>bio_endio()</code> 或 <code>bio_io_error()</code>。結果等在 folio 上的 task 永遠睡著。反過來，呼叫兩次會讓記憶體被重複使用。</p>', { kind: 'note' })
.conclude('<b>手法：切割時建父子鏈，用一個原子計數把 N 個完成收成 1 個。</b>',
  { proof: '原始碼。未驗證的觀察方法：在上面的切割實驗用 function tracer 追 <code>iomap_dio_bio_end_io</code>，它的次數應等於原始 direct <code>bio</code> 數，不隨切割增加。<code>block_bio_complete</code> 在這裡看不到，因為 request 完成時已先清掉它的旗標；<code>block_rq_complete</code> 數的是 request。', cite: [['block/bio.c', 'bio_inc_remaining(parent);'], ['block/blk-mq.c', 'bool blk_update_request(struct request *req, blk_status_t error,']] })

.verify('<p>實驗的 <code>first-cold</code> 段落（<code>dd bs=4k</code> 冷讀）。46 個 <code>bio</code>、31 次合併、15 個請求：</p><pre>block_bio_queue: RA 98312 + 2\nblock_bio_queue: RA 98314 + 2\nblock_bio_backmerge: RA 98314 + 2\n...（共 31 次）\nblock_rq_issue: RA 32768 () 98312 + 64 [dd]\nblock_rq_issue: R 1024 () 548 + 2 [kworker/3:1H]</pre><p>對照目標：上層照自己的粒度送，裝置收到的是合併後的請求。46 − 31 = 15，數字對得起來。</p>')
.next('請求離開 plug 之後，要在很多 CPU 和很少的硬體佇列之間分配。下回看 <code>blk-mq</code>。')
.emit();
