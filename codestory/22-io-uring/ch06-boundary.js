'use strict';
const { P, r, series } = require('./_common.js');
const CORE = 'io_uring/io_uring.c';
const REG = 'io_uring/register.c';
const UC = 'io_uring/uring_cmd.c';
const NET = 'io_uring/net.c';
const NOTIF = 'io_uring/notif.c';

P.chapter({ series, n: 6 })

.recall('上回說到：登記資源、SQPOLL、IOPOLL、link、multishot 各省掉一項固定成本。到這裡 io_uring 已經能開檔、收送網路、等 futex。這回看它的邊界。')

.section('決定誰可以建立 ring', {
  goal: '管理者能把整個介面關掉，或只開給特定群組。',
  problem: 'io_uring 是一大塊在核心裡解析使用者共享記憶體的程式，能做的操作很多。不需要它的系統，不該為它的漏洞承擔風險。' })
.p('<code>kernel.io_uring_disabled</code> 在 <code>io_uring_setup()</code> 一開始檢查：')
.code({ file: CORE, fn: 'static inline int io_uring_allowed(void)', focus: { two: 'if (disabled == 2)', adm: 'if (disabled == 0 || capable(CAP_SYS_ADMIN))', grp: 'if (!in_group_p(io_uring_group))', lsm: 'return security_uring_allowed();' } })
.fig({ type: 'table', id: 'dis', title: '三個值', cols: ['值', '誰能建立新的 ring'], rows: [
    { cells: ['0（預設）', '所有人'] },
    { cells: ['1', '<code>CAP_SYS_ADMIN</code>，或 <code>kernel.io_uring_group</code> 的成員'] },
    { cells: ['2', '沒有人'] } ],
  caption: '最後都還要通過 LSM。' })
.p('它只管<b>建立</b>。已經建好的 ring 繼續能用。要在事件中止血，改 sysctl 不夠，還得重啟行程。')
.conclude('<b>全域開關只擋新的 ring</b>。',
  { proof: '<code>run.sh disabled</code>：值為 1 時 uid 1000 得到 <code>Operation not permitted</code>、root 成功；值為 2 時兩者都失敗，先前建好的 ring <code>enter=1</code>。', cite: ['Documentation/admin-guide/sysctl/kernel.rst', 'Existing io_uring instances can still be', 508] })

.section('限制一個 ring 能做的操作', {
  goal: '沙箱裡的程式可以用 io_uring，但只能用允許的那幾種操作。',
  problem: '沙箱常用 seccomp 過濾 system call。seccomp 看的是進入 system call 時的編號和參數。SQE 裡的 <code>IORING_OP_OPENAT</code> 是共享記憶體裡的資料，執行它的時候沒有任何 <code>openat</code> system call 發生。' })
.p('實驗直接看結果。行程裝上 seccomp，讓 <code>openat()</code> 回 <code>EPERM</code>。同一個行程再用 SQE 開同一個檔案：')
.fig({ type: 'table', id: 'sc', title: '量到的結果', cols: ['限制', '<code>openat()</code>', '<code>IORING_OP_OPENAT</code>'], rows: [
    { cells: ['只有 seccomp', 'EPERM', '成功，拿到 fd'] },
    { cells: ['seccomp + io_uring 限制（只准 NOP）', 'EPERM', '-13（EACCES）'] } ] })
.p('所以 io_uring 有自己的限制機制。檢查在提交路徑的 <code>io_init_req()</code>：')
.code({ file: CORE, fn: 'static int io_init_req(struct io_ring_ctx *ctx, struct io_kiocb *req,', from: 'if (!io_check_restriction(&ctx->restrictions, req->opcode,', to: 'return io_init_fail_req(req, -EACCES);', toNear: 1926, title: 'io_init_req()（節錄）' })
.p('限制可以設在兩個層次。單一 ring：用 <code>IORING_SETUP_R_DISABLED</code> 建立，登記白名單，再啟用。整個 task：<code>io_uring_register()</code> 的 fd 給 -1，之後它建的每個 ring 都繼承，<code>fork</code> 出的子行程也複製一份。')
.code({ file: CORE, fn: 'static __cold int io_uring_create(struct io_ctx_config *config)', from: 'if (current->io_uring_restrict)', to: 'io_ctx_restriction_clone(ctx, current->io_uring_restrict);', title: 'io_uring_create()（節錄）' })
.p('task 層的限制照 seccomp 的規矩：要有 <code>no_new_privs</code> 或 <code>CAP_SYS_ADMIN</code>。除了白名單，還可以掛 BPF 程式依 SQE 內容決定（<code>CONFIG_IO_URING_BPF</code>）：')
.code({ file: 'io_uring/bpf_filter.c', fn: 'int __io_uring_run_bpf_filters(struct io_bpf_filter __rcu **filters,', from: 'do {', to: '} while (filter);', title: '__io_uring_run_bpf_filters()（節錄）', focus: { run: 'ret = bpf_prog_run_pin_on_cpu(filter->prog, &bpf_ctx);', deny: { has: 'return -EACCES;', near: 86 } } })
.aside('<p>另外兩個閘門和身分有關。SQ thread 與 io-wq 用建立者或提交者的 <code>creds</code> 執行，不是核心 thread 的全權。<code>IORING_REGISTER_PERSONALITY</code> 可以登記另一組 creds 讓個別 SQE 指定，用之前過 <code>security_uring_override_creds()</code>。LSM 另有 <code>security_uring_sqpoll()</code>、<code>security_uring_cmd()</code>；開檔這類操作內部仍走 VFS 的 LSM 檢查點。</p>', { kind: 'deep' })
.conclude('<b>seccomp 管不到 SQE。</b>只擋 <code>io_uring_setup</code> 不夠：裝 seccomp 前建好的 ring、繼承來的 ring fd 仍可用。<code>io_uring_enter</code> 和 <code>io_uring_register</code> 也要擋；SQPOLL 的 ring 連 <code>enter</code> 都不必呼叫就能提交。或者用 io_uring 自己的限制。（<code>SCM_RIGHTS</code> 傳不了 ring fd，核心會拒絕。）',
  { proof: '<code>run.sh seccomp</code>：<code>只有 seccomp: IORING_OP_OPENAT -&gt; res=4（拿到 fd）</code>；<code>加上 io_uring 限制: … res=-13（Permission denied）</code>。', cite: [REG, 'Similar to seccomp, disallow setting a filter if task_no_new_privs', 248] })

.section('讓驅動用同一條路收自己的命令', {
  goal: '裝置特有的非同步命令不必新增 opcode，也不必走 ioctl。',
  problem: 'NVMe passthrough、使用者空間 block 裝置、socket 選項，各有自己的命令。<code>ioctl()</code> 是同步的。每種都加一個 opcode，核心的 io_uring 就得認識所有驅動。' })
.p('<code>IORING_OP_URING_CMD</code> 把命令交給目標檔案的 <code>->uring_cmd</code>：')
.code({ file: UC, fn: 'int io_uring_cmd(struct io_kiocb *req, unsigned int issue_flags)', from: 'if (!file->f_op->uring_cmd)', to: 'return ret;', toNear: 266, title: 'io_uring_cmd()（節錄）',
  skip: [['if (ctx->flags & IORING_SETUP_SQE128 ||', 'if (io_is_compat(ctx))']],
  focus: { no: 'if (!file->f_op->uring_cmd)', sec: 'ret = security_uring_cmd(ioucmd);', call: 'ret = file->f_op->uring_cmd(ioucmd, issue_flags);', again: 'ioucmd->flags |= IORING_URING_CMD_REISSUE;' } })
.p('驅動要遵守和其他 opcode 一樣的約定。<code>issue_flags</code> 帶 <code>NONBLOCK</code> 時不准睡，做不到就回 <code>-EAGAIN</code>。要晚點完成就回 <code>-EIOCBQUEUED</code>，之後呼叫 <code>io_uring_cmd_done()</code>。socket 層就用它做 <code>getsockopt</code>／<code>setsockopt</code>；<code>ublk</code> 用它在使用者空間實作 block 裝置。')
.aside('<p><code>SQE128</code> 讓命令有更多空間放參數，<code>CQE32</code> 讓結果多 16 byte。<code>uring_cmd</code> 是每個驅動自己解析使用者資料的地方，<code>sqe</code> 仍在共享記憶體，要用 <code>READ_ONCE</code>，需要跨過一次 issue 的值要先抄下來。</p>', { kind: 'deep' })
.conclude('<b>手法：提供一個有固定約定的通道</b>，語意留給驅動。約定比命令本身重要。',
  { proof: '未確認：本章沒有跑 <code>uring_cmd</code>。確認方法：在 socket 上送 <code>SOCKET_URING_OP_SIOCOUTQ</code> 並讀 CQE。', cite: ['net/socket.c', '.uring_cmd =    io_uring_cmd_sock,'] })

.section('網路送收不複製時，多一個完成事件', {
  goal: '知道 zero-copy 傳送的緩衝區什麼時候才能重用。',
  problem: '一般 <code>send()</code> 把資料抄進 skb，返回後緩衝區就能改。zero-copy 讓網卡直接讀使用者的頁。「送出的請求做完」和「頁沒人用了」是兩個時刻，中間可能隔著重傳和對方的 ACK。' })
.p('<code>IORING_OP_SEND_ZC</code> 在 prep 時就多配一個「通知」請求：')
.code({ file: NET, fn: 'int io_send_zc_prep(struct io_kiocb *req, const struct io_uring_sqe *sqe)', from: 'notif = zc->notif = io_alloc_notif(ctx);', to: 'notif->cqe.flags = IORING_CQE_F_NOTIF;', title: 'io_send_zc_prep()（節錄）' })
.p('網路堆疊每個引用這些頁的 skb 放掉時呼叫回呼。引用歸零才把通知送進 CQ：')
.code({ file: NOTIF, fn: 'void io_tx_ubuf_complete(struct sk_buff *skb, struct ubuf_info *uarg,', focus: { cp: 'else if (!success && !nd->zc_copied)', ref: 'if (!refcount_dec_and_test(&uarg->refcnt))', tw: '__io_req_task_work_add(notif, tw_flags);' } })
.fig({ type: 'table', id: 'zc', title: '一個 SQE，兩個 CQE', cols: ['第幾個', 'flags', 'res', '意思'], rows: [
    { cells: ['1', '<code>F_MORE</code>', '送出的位元組數', '請求做完；緩衝區<b>還不能改</b>'] },
    { cells: ['2', '<code>F_NOTIF</code>', '0 或 <code>ZC_COPIED</code>', '緩衝區可以重用'] } ] })
.p('要不要等第二個事件，看第一個 CQE 的 <code>F_MORE</code>。<b>沒有 <code>F_MORE</code> 就不會有 <code>F_NOTIF</code></b>，例如 prep 就被拒絕的請求。失敗的送出仍可能帶 <code>F_MORE</code>，所以 <code>res</code> 是錯誤時也要看旗標。')
.p('zero-copy 不保證真的沒複製。loopback 這類路徑會在交給接收端之前把使用者的頁複製掉。用 <code>IORING_SEND_ZC_REPORT_USAGE</code> 可以讓通知回報。')
.aside('<p>接收方向是 <code>zcrx</code>（<code>IORING_OP_RECV_ZC</code>）：網卡要能把 header 和 payload 分開、用 flow steering 把指定連線導到專用佇列；payload 直接進登記好的使用者記憶體，header 照常走 TCP stack。ring 必須是 <code>DEFER_TASKRUN</code> 加 32 byte CQE，登記要 <code>CAP_NET_ADMIN</code>。QEMU 的 virtio-net 在本章沒有驗證過能否設定，所以沒有實測。</p>', { kind: 'deep' })
.conclude('<b>zero-copy 把「做完」拆成兩個事件。</b>沒收到 <code>F_NOTIF</code> 就改緩衝區，送出去的資料可能是改過的。',
  { proof: '<code>run.sh zc</code>（loopback）：<code>res=4096 flags=0x2</code>，接著 <code>res=-2147483648 flags=0x8</code>，也就是 <code>IORING_NOTIF_USAGE_ZC_COPIED</code>（bit 31）。', cite: ['net/core/dev.c', 'if (unlikely(skb_orphan_frags_rx(skb, GFP_ATOMIC)))', 2564] })

.section('改這個子系統前要記住的事', {
  goal: '新增或修改一個 opcode 時，知道要碰哪裡、守哪些不變量。',
  problem: 'io_uring 的同一段 <code>issue</code> 程式可能在三種 context 執行：提交者的 system call、task_work、io-wq worker。假設錯一種，就是難重現的 bug。' })
.fig({ type: 'table', id: 'add', title: '新增 opcode 要碰的地方', cols: ['位置', '內容'], rows: [
    { cells: ['<code>include/uapi/linux/io_uring.h</code>', '在 <code>enum io_uring_op</code> 尾端加編號'] },
    { cells: ['新的 <code>.c</code> 檔', '<code>prep</code>（解析、檢查保留欄位）、<code>issue</code>'] },
    { cells: ['<code>opdef.c</code>', '<code>io_issue_defs</code> 和 <code>io_cold_defs</code> 各一筆'] },
    { cells: ['liburing', 'prep helper 與測試'] } ],
  caption: '兩張表的大小有 BUILD_BUG_ON 對著 IORING_OP_LAST。' })
.code({ file: 'io_uring/opdef.c', fn: 'void __init io_uring_optable_init(void)', focus: { a: 'BUILD_BUG_ON(ARRAY_SIZE(io_cold_defs) != IORING_OP_LAST);', b: 'BUILD_BUG_ON(ARRAY_SIZE(io_issue_defs) != IORING_OP_LAST);' } })
.fig({ type: 'table', id: 'inv', title: '要守的不變量', cols: ['不變量', '違反時'], rows: [
    { cells: ['<code>NONBLOCK</code> 時不睡', '提交卡住，SQPOLL 整個 thread 停擺'] },
    { cells: ['<code>IO_URING_F_UNLOCKED</code> 時自己拿 <code>uring_lock</code>（<code>io_ring_submit_lock</code>）', 'io-wq 上和提交路徑競爭'] },
    { cells: ['指向使用者記憶體的描述資料在 <code>prep</code> 抄進來', '<code>enter</code> 返回後使用者改掉，重試讀到垃圾'] },
    { cells: ['配置的狀態在 <code>cleanup</code> 釋放', '取消路徑漏記憶體'] },
    { cells: ['長時間掛著的要能被取消找到', '行程退不出去'] } ] })
.p('測試不只在核心樹裡。MAINTAINERS 的 <code>IO_URING</code> 條目列出 liburing 的 git 樹，上游的回歸測試在那裡。改完跑它，再開 <code>CONFIG_KASAN</code>、<code>CONFIG_PROVE_LOCKING</code> 跑一次。修補寄到 <code>io-uring@vger.kernel.org</code>。')
.conclude('<b>一段 issue 程式要在三種 context 下都正確。</b>review 時先問：這裡現在持什麼鎖、能不能睡、<code>current</code> 是誰。',
  { proof: '<code>run.sh paths</code> 的 trace 看得到 <code>complete</code> 分別發生在 <code>uring-212</code> 和 <code>iou-wrk-212-213</code>。', cite: ['MAINTAINERS', 'git://git.kernel.org/pub/scm/linux/kernel/git/axboe/liburing.git'] })

.verify('<p><code>apps/ch22-lab/run.sh disabled seccomp zc</code>（節錄）：</p><pre>io_uring_disabled=1\n  root       io_uring_setup -> OK\n  uid 1000   io_uring_setup -> Operation not permitted\n只有 seccomp: openat() -> Operation not permitted\n只有 seccomp: IORING_OP_OPENAT -> res=4（拿到 fd）\n加上 io_uring 限制: IORING_OP_OPENAT -> res=-13（Permission denied）\nsend_zc: user_data=1 res=4096 flags=0x2\nsend_zc: user_data=1 res=-2147483648 flags=0x8</pre><p>對照目標：你能說出誰能建 ring、seccomp 的缺口和補法、zero-copy 的兩段完成。<code>uring_cmd</code> 和 <code>zcrx</code> 只讀了原始碼。</p>')
.emit();
