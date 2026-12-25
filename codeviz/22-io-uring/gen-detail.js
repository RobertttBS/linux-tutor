'use strict';
// 明細：同一個 IORING_OP_READ（buffered、ext4、4096 byte）走兩次：page cache 命中、未命中。
// 移植 io_queue_sqe -> io_read -> __io_read -> filemap 的判斷分支；錨點是 v7.4 原始碼。
const { trace, VARIANT } = require('./project.js');
const RW = 'io_uring/rw.c';
const U = 'io_uring/io_uring.c';
const FM = 'mm/filemap.c';
const T = trace({
  kind: 'detail',
  title: '一個 read SQE：page cache 命中與未命中',
  gist: '先不睡地試一次；資料還沒到就掛一個解鎖 callback，資料到了再讀一次。',
  lanes: ['提交的 thread', '磁碟完成'],
  variant: VARIANT + '；ring 用預設旗標（沒有 SQPOLL、IOPOLL、DEFER_TASKRUN）',
  scale: '一次讀 4096 byte、只跨一個 4 KiB folio；SQ／CQ 畫成 4 格。',
  model: '磁碟完成和 folio 解鎖由本頁模擬：讀取完成路徑把 folio 標成 uptodate、解鎖、喚醒該 folio 的等待者。',
  notes: ['只畫一般成功路徑。沒涵蓋：短讀、讀取錯誤、直接 I/O、pipe／socket 的 poll 路徑、io-wq 路徑。',
    '對照量測：verify/ch22-miss-b3 的順序是 io_read → io_async_buf_func（不在 task context）→ io_req_task_submit → io_read。',
    '未命中時 readahead 可能已讓後面的頁一起讀進來；本頁不畫。'],
  up: { href: 'overview.html', label: '回總覽' },
});
T.fn('ss', { file: U, name: 'io_submit_sqes()', start: 2155 });
T.fn('qs', { file: U, name: 'io_queue_sqe()', start: 1789 });
T.fn('ts', { file: U, name: 'io_req_task_submit()', start: 1132 });
T.fn('fl', { file: U, name: '__io_submit_flush_completions()', start: 1244 });
T.fn('rd', { file: RW, name: '__io_read()', start: 900 });
T.fn('io', { file: RW, name: 'io_read()', start: 1014 });
T.fn('sr', { file: RW, name: 'io_rw_should_retry()', start: 781 });
T.fn('cb', { file: RW, name: 'io_async_buf_func()', start: 750 });
T.fn('gp', { file: FM, name: 'filemap_get_pages()', start: 2715 });
T.fn('up', { file: FM, name: 'filemap_update_page()', start: 2592 });
T.fn('la', { file: FM, name: '__folio_lock_async()', start: 1751 });
T.fn('sq', { file: U, name: 'io_commit_sqring()', start: 2099 });
T.fn('cm', { file: 'io_uring/io_uring.h', name: 'io_commit_cqring()', start: 448 });
T.anchors({
  take: ['ss', 2181, 'if (unlikely(!io_get_sqe(ctx, &sqe))) {'],
  issue: ['qs', 1796, 'ret = io_issue_sqe(req, issue_flags);'],
  nowait: ['rd', 929, 'kiocb->ki_flags |= IOCB_NOWAIT;'],
  first: ['rd', 942, 'ret = io_iter_do_read(rw, &io->iter);'],
  ra: ['gp', 2743, 'page_cache_sync_ra(&ractl, last_index - index);'],
  try1: ['up', 2607, 'if (iocb->ki_flags & (IOCB_NOWAIT | IOCB_NOIO))'],
  retry: ['rd', 991, 'if (!io_rw_should_retry(req)) {'],
  setw: ['sr', 811, 'kiocb->ki_flags |= IOCB_WAITQ;'],
  second: ['rd', 1003, 'ret = io_iter_do_read(rw, &io->iter);'],
  add: ['la', 1760, '__add_wait_queue_entry_tail(q, &wait->wait);'],
  queued: ['la', 1772, 'ret = -EIOCBQUEUED;'],
  skip: ['rd', 1005, 'return IOU_ISSUE_SKIP_COMPLETE;'],
  wake: ['cb', 765, 'io_req_task_queue(req);'],
  again: ['ts', 1143, 'io_queue_sqe(req, 0);'],
  done: ['io', 1021, 'return kiocb_done(req, ret, &sel, issue_flags);'],
  post: ['fl', 1264, '__io_cq_lock(ctx);'],
  sqhead: ['sq', 2111, 'smp_store_release(&rings->sq.head, ctx->cached_sq_head);'],
  commit: ['cm', 451, 'smp_store_release(&ctx->rings->cq.tail'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰讀誰寫', layout: require('./layout') });
T.panel({ id: 'mem', type: 'ds', title: 'folio 和它的等待佇列', legend: '綠色是資料可讀；黃色是還在等。' });
T.panel({ id: 'req', type: 'kv', title: '這個請求（io_kiocb）' });

const s = {};
function reset(cached) {
  Object.assign(s, {
    sqH: 0, sqT: 0, cqH: 0, cqT: 0, sqe: null, cqe: null,
    folio: cached ? { up: true, locked: false } : null, waiters: [], tw: [], disk: '閒置',
    flags: [], ret: '—', res: '—', reads: 0, user: '', core: '', rw: '', wake: '',
  });
}
const ring = (cell, h, t) => ({ cells: [cell, null, null, null], ptrs: { H: h, T: t } });
function snap(h) {
  const folio = s.folio
    ? { id: 'folio', shape: 'array', label: 'index 0 的 folio', index: false,
      cells: [[s.folio.up ? 'uptodate' : '還沒有資料', s.folio.up ? 'good' : 'need'], [s.folio.locked ? 'PG_locked=1' : 'PG_locked=0', s.folio.locked ? 'need' : 'good']] }
    : { id: 'folio', shape: 'array', label: 'index 0', index: false, cells: [['page cache 裡沒有', 'ff']] };
  return {
    map: {
      active: h.active || [], focus: h.focus || [],
      values: { user: s.user || '—', core: s.core || '—', rw: s.rw || '—', wake: s.wake || '—',
        pc: s.folio ? (s.folio.up ? 'uptodate' : '鎖住，讀取中') : '沒有', disk: s.disk, tw: s.tw.length ? s.tw.join(' ') : '空' },
      rings: { sq: ring(s.sqe ? ['R', s.sqe] : null, s.sqH, s.sqT), cq: ring(s.cqe ? ['R', 'good'] : null, s.cqH, s.cqT) },
    },
    mem: { items: [folio, { id: 'wq', shape: 'array', label: 'waitqueue', index: false,
      cells: s.waiters.length ? s.waiters.map((w) => [w, 'need']) : [['空', 'ff']] }] },
    req: { ki_flags: s.flags.length ? s.flags.join(' | ') : '0', ret: s.ret, 'cqe.res': s.res, '讀取嘗試次數': s.reads },
  };
}
const st = (a, text, o) => T.step(a, text, Object.assign({}, o, { P: snap(o.hl || {}) }));

// io_queue_sqe -> io_read -> __io_read -> filemap；回傳 true 表示請求完成
function readOnce(label) {
  s.flags = ['IOCB_NOWAIT']; s.rw = 'NONBLOCK'; s.ret = '—'; s.res = 4096;
  st('nowait', `<code>force_nonblock</code> 為真，<code>__io_read()</code> 在 <code>kiocb</code> 上設 <code>IOCB_NOWAIT</code>，下面任何一層都不准睡。`, {
    short: label + '：NOWAIT', simple: '告訴下層：這次不准停下來等。', hl: { focus: ['rw'] } });
  s.reads++;
  if (s.folio && s.folio.up) {
    s.ret = 4096; s.rw = 'ret=4096';
    st('first', `page cache 查到 uptodate 的 folio，<code>filemap_read()</code> 直接把 4096 byte 複製到使用者緩衝區。`, {
      short: label + '：複製', simple: '資料已經在記憶體，直接抄給應用程式。', hl: { active: ['look'], focus: ['pc'] },
      ask: 'folio 已經是 uptodate。這個請求需要任何 callback、task_work 或另一個 thread 嗎？',
      answer: '不需要。<code>ret</code> 等於要求的 4096，<code>__io_read()</code> 直接往回傳。' });
    return true;
  }
  return false;
}
function complete(label) {
  s.rw = '完成';
  st('done', `<code>io_read()</code> 看到 <code>ret >= 0</code>，走 <code>kiocb_done()</code> 把結果記在請求裡。因為有 <code>IO_URING_F_COMPLETE_DEFER</code>，CQE 不在這裡寫。`, {
    short: label + '：記結果', simple: '結果先記在請求上，等一下和同批一起交出去。', hl: { focus: ['rw'] } });
  s.cqe = true; s.cqT = 1; s.core = '寫 CQE';
  st('post', `<code>__io_submit_flush_completions()</code> 持 completion lock 把同批的 CQE 寫進環，再用 release store 更新 <code>cq.tail</code>。`, {
    short: label + '：寫 CQE', simple: '把結果放進完成環，再讓應用程式看見。', hl: { active: ['post'], focus: ['cq'] },
    cite: [U, 'void __io_submit_flush_completions(struct io_ring_ctx *ctx)'] });
}
function submit(label) {
  s.sqe = 'need'; s.sqT = 1; s.user = 'tail=1';
  st('take', `應用程式填好一個 <code>IORING_OP_READ</code>、推 <code>sq.tail</code>，呼叫 <code>io_uring_enter</code>。<code>io_submit_sqes()</code> 取出這個 SQE，裝進 <code>io_kiocb</code>。這時只有 kernel 自己的 <code>cached_sq_head</code> 加一，共享的 <code>sq.head</code> 還沒動。`, {
    short: label + '：取 SQE', simple: 'kernel 從提交環拿走一件工作。', hl: { active: ['fill', 'enter', 'take'] } });
  s.sqe = 'home'; s.core = 'issue';
  st('issue', `<code>io_queue_sqe()</code> 帶 <code>IO_URING_F_NONBLOCK | IO_URING_F_COMPLETE_DEFER</code> 呼叫 opcode 的 <code>issue</code>，對 READ 就是 <code>io_read()</code>。`, {
    short: label + '：issue', simple: '提交的人自己先做一次。', hl: { active: ['issue'] } });
}

// 整批都 issue 過、當場完成的 CQE 也寫出去之後，才公開 sq.head
function commitSq(label, text, o) {
  s.sqe = null; s.sqH = 1; s.core = '推 sq.head';
  st('sqhead', text, Object.assign({ short: label + '：推 sq.head', hl: { focus: ['sq'] }, cite: [U, 'io_commit_sqring(ctx);'] }, o));
}

T.phase('① 命中 page cache');
reset(true);
submit('命中');
readOnce('命中');
complete('命中');
commitSq('命中', `整批處理完，<code>io_commit_sqring()</code> 才用 release store 推共享的 <code>sq.head</code>。<code>cq.tail</code> 在上一步就動了，所以結果比 <code>sq.head</code> 早被看到。`, {
  simple: '最後才歸還提交環的格子，應用程式可以再放新工作。' });

T.phase('② 沒命中');
reset(false);
submit('未中');
readOnce('未中');
s.folio = { up: false, locked: true }; s.disk = '讀取中';
st('ra', `查不到 folio。即使帶 <code>NOWAIT</code>，<code>filemap_get_pages()</code> 仍然呼叫 <code>page_cache_sync_ra()</code>（在 <code>memalloc_noio</code> 保護下），配出鎖住的 folio 並送出磁碟讀取。`, {
  short: '送出讀取', simple: '資料不在，先請磁碟去拿。', hl: { active: ['look'], focus: ['pc', 'disk'] } });
s.ret = '-EAGAIN'; s.rw = '-EAGAIN';
st('try1', `<code>filemap_update_page()</code> 的 <code>folio_trylock()</code> 失敗。帶 <code>IOCB_NOWAIT</code> 就回 <code>-EAGAIN</code>，不等。`, {
  short: '第一次 EAGAIN', simple: '磁碟還沒讀完，不在原地等。', hl: { focus: ['pc'] },
  deep: '<code>page_cache_sync_ra()</code> 送出的讀取此時仍在進行。這次失敗沒有丟掉任何工作。' });
st('retry', `一般檔案不能 poll。<code>__io_read()</code> 把 <code>ret</code> 清成 0，進重試迴圈，先問 <code>io_rw_should_retry()</code>。`, {
  short: '可以重試嗎', simple: '看這個檔案系統支不支援「到了叫我」。', hl: { focus: ['rw'] },
  deep: '條件：沒有 <code>IOCB_DIRECT</code>／<code>IOCB_HIPRI</code>、檔案不能 poll、<code>fop_flags</code> 有 <code>FOP_BUFFER_RASYNC</code>。ext4 有宣告。不成立時回 <code>-EAGAIN</code>，改走 io-wq。',
  cite: [RW, '!(req->file->f_op->fop_flags & FOP_BUFFER_RASYNC))'] });
s.flags = ['IOCB_WAITQ']; s.ret = 0; s.rw = 'WAITQ';
st('setw', `設 <code>IOCB_WAITQ</code>、清 <code>IOCB_NOWAIT</code>，把等待項目的 callback 設成 <code>io_async_buf_func</code>。`, {
  short: '換成 callback 模式', simple: '改成：讀不到就留下聯絡方式。', hl: { focus: ['rw'] } });
s.reads++;
s.waiters = ['本請求']; s.wake = '已掛上';
st('add', `同一次 issue 裡再讀一次。又碰到鎖住的 folio，這次 <code>__folio_lock_async()</code> 把等待項目掛進 folio 的 waitqueue。`, {
  short: '掛 callback', simple: '在那一頁上掛一張「好了叫我」。', hl: { active: ['arm'], focus: ['pc'] } });
s.ret = '-EIOCBQUEUED';
st('queued', `掛好後再 <code>folio_trylock()</code> 一次。仍鎖著，回 <code>-EIOCBQUEUED</code>。`, {
  short: 'EIOCBQUEUED', simple: '確認還沒好，可以放心離開。', hl: { focus: ['wake'] },
  deep: '若這次 trylock 成功，表示在掛上去之前就解鎖了：拿掉等待項目、直接往下讀，callback 不會被呼叫。' });
s.rw = '交出';
st('skip', `<code>io_read</code> 回 <code>IOU_ISSUE_SKIP_COMPLETE</code>：現在不要寫 CQE。提交迴圈繼續下一個 SQE；這一批只有一個，迴圈結束。`, {
  short: '先不寫 CQE', simple: '還沒有結果，先不交。', hl: { focus: ['rw'] } });
commitSq('未中', `整批都試過了，<code>io_commit_sqring()</code> 推 <code>sq.head</code>，<code>enter</code> 返回。請求還沒做完，CQ 是空的，但 SQ 的格子已經可以重用。`, {
  simple: '提交環的格子先還，應用程式立刻拿回控制權。', hl: { focus: ['sq', 'user'] },
  ask: '這時有沒有任何 thread 為這個請求睡著？',
  answer: '沒有。只剩 folio 的 waitqueue 上一個項目。' });
s.folio = { up: true, locked: false }; s.disk = '完成'; s.waiters = []; s.tw = ['R']; s.flags = []; s.wake = '執行'; s.core = 'enter 已返回';
st('wake', `磁碟讀完，folio 標成 uptodate 並解鎖，喚醒等待者。<code>io_async_buf_func()</code> 在完成中斷那一側執行，清掉 <code>IOCB_WAITQ</code>，只把請求排成 task_work。`, {
  lane: 1, exec: 'model', short: '解鎖 callback', simple: '資料到了，只留一張待辦給原本的人。', hl: { active: ['io', 'irq', 'queue'], focus: ['tw'] },
  ask: 'callback 裡為什麼不直接把資料複製給應用程式？',
  answer: 'callback 不在提交者的脈絡裡（量到 <code>in_task=0</code>），沒有它的位址空間。圖上只有 task_work 清單多了一項。' });
s.tw = []; s.core = '重新提交'; s.wake = '';
st('again', `提交的 thread 回使用者空間前跑 task_work：<code>io_req_task_submit()</code> 再呼叫 <code>io_queue_sqe()</code>，整個 issue 重來。`, {
  short: '重新提交', simple: '原本的人把同一件工作再做一次。', hl: { active: ['run', 'issue'] } });
readOnce('重試');
complete('重試');
s.user = '收到 4096'; s.cqe = null; s.cqH = 1;
st('commit', `應用程式用 acquire load 讀 <code>cq.tail</code>，和 kernel 的 release store（反白行）成對。它發現多一筆，讀出 <code>res=4096</code>，再推 <code>cq.head</code>。兩條路徑給應用程式的結果一樣。`, {
  short: '收 CQE', exec: 'narr', simple: '兩條路交出一樣的結果，只差時間。', hl: { active: ['reap'] } });
T.emit(require('path').join(__dirname, 'detail.html'));
