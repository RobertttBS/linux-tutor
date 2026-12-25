'use strict';
const { trace, VARIANT } = require('./project.js');
const T = trace({
  kind: 'overview',
  title: 'io_uring 一個請求的全程',
  gist: '應用程式和 kernel 共用兩個環，做得完的當場做完，做不完的之後再做。',
  variant: VARIANT,
  scale: '示意值；一個請求。',
  up: { href: 'intro.html', label: '回概念頁' },
});
T.fn('cr', { file: 'io_uring/io_uring.c', name: 'io_uring_create()', start: 2927 });
T.fn('en', { file: 'io_uring/io_uring.c', name: 'io_uring_enter()', start: 2849 });
T.fn('ss', { file: 'io_uring/io_uring.c', name: 'io_submit_sqes()', start: 2155 });
T.fn('qs', { file: 'io_uring/io_uring.c', name: 'io_queue_sqe()', start: 1789 });
T.fn('qa', { file: 'io_uring/io_uring.c', name: 'io_queue_async()', start: 1764 });
T.fn('tw', { file: 'io_uring/tw.c', name: 'io_req_normal_work_add()', start: 0 || require('fs').readFileSync('/Volumes/LinuxSrc/linux/io_uring/tw.c', 'utf8').split('\n').findIndex((l) => l.startsWith('void io_req_normal_work_add')) + 1 });
T.fn('sq', { file: 'io_uring/io_uring.c', name: 'io_commit_sqring()', start: 2099 });
T.fn('fl', { file: 'io_uring/io_uring.c', name: '__io_submit_flush_completions()', start: 1244 });
T.anchors({
  enter: ['en', 2849, 'SYSCALL_DEFINE6(io_uring_enter'],
  take: ['ss', 2181, 'if (unlikely(!io_get_sqe(ctx, &sqe))) {'],
  issue: ['qs', 1796, 'ret = io_issue_sqe(req, issue_flags);'],
  poll: ['qa', 1777, 'switch (io_arm_poll_handler(req, 0)) {'],
  tw: ['tw', 0 || require('fs').readFileSync('/Volumes/LinuxSrc/linux/io_uring/tw.c', 'utf8').split('\n').findIndex((l) => l.includes('mpscq_push(&tctx->task_list')) + 1, 'mpscq_push(&tctx->task_list'],
  sqhead: ['sq', 2111, 'smp_store_release(&rings->sq.head, ctx->cached_sq_head);'],
  post: ['fl', 1264, '__io_cq_lock(ctx);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰讀誰寫', layout: require('./layout') });
const one = (cell, h, t) => ({ cells: [cell, null, null, null], ptrs: { H: h, T: t } });
const v = { sq: one(null, 0, 0), cq: one(null, 0, 0) };
const st = (a, text, o) => T.step(a, text, Object.assign({ exec: 'narr' }, o, { P: { map: { active: o.active || [], focus: o.focus || [], rings: { sq: v.sq, cq: v.cq } } } }));
v.sq = one(['R', 'need'], 0, 1);
st('enter', '應用程式寫好 SQE、用 release store 推 <code>sq.tail</code>，再呼叫 <code>io_uring_enter()</code>。', { short: '提交', simple: '把工作放進環，敲一次門。', active: ['fill', 'enter'] });
v.sq = one(['R', 'home'], 0, 1);
st('take', '<code>io_submit_sqes()</code> 讀 tail、逐個取出 SQE 裝成 <code>io_kiocb</code>。這時只動 kernel 自己的計數，共享的 <code>sq.head</code> 還沒動。', { short: '取件', simple: 'kernel 把工作拿走。', active: ['take'] });
st('issue', '每個請求先以 <code>IO_URING_F_NONBLOCK</code> 執行。做得完就完成。', { short: '先試', simple: '提交的人自己先做一次。', active: ['issue', 'look'],
  drill: { page: 'detail.html', short: '命中：issue', label: '同一個 read 的命中與未命中' } });
st('poll', '回 <code>-EAGAIN</code> 時分流：可 poll 的掛 poll，其他交 io-wq。page cache 未命中的 buffered 讀在 <code>io_read</code> 裡自己掛解鎖 callback，不走到這裡。', { short: '分流', simple: '做不完的，換一種便宜的等法。', focus: ['core'] });
v.sq = one(null, 1, 1);
st('sqhead', '這一批都處理過了，才用 release store 推 <code>sq.head</code>，SQ 的格子可以重用。當場做完的請求，CQE 在這之前就寫好了；這裡畫的是還要等的請求，所以 CQ 是空的。', { short: '還 SQ 格子', simple: '整批處理過，才歸還提交環的格子。', focus: ['sq'] });
st('tw', '事件到了，callback 只把請求放進提交者的 task_work 清單，回到原本的 thread 再執行。', { short: '回原 thread', simple: '通知的人只留待辦，不代做。', active: ['queue', 'run'] });
v.cq = one(['R', 'good'], 0, 1);
st('post', '完成的請求批次寫 CQE、release store <code>cq.tail</code>。應用程式讀環即可，不必再進 kernel。', { short: '完成', simple: '結果放進另一個環。', active: ['post', 'reap'] });
T.emit(require('path').join(__dirname, 'overview.html'));
