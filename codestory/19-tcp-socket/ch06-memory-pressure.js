'use strict';
const { P, r, series } = require('./lib');
const SOCK = 'net/core/sock.c';
const IN = 'net/ipv4/tcp_input.c';

P.chapter({ series, n: 6 })

.recall('上回說到：每條連線的 cwnd 決定送多快。視窗大，送端和收端的佇列就深。一條連線幾 MB，十萬條就超過整台機器的 RAM。')

.section('讓緩衝大小跟著每條連線的需要長', {
  goal: '快的連線拿得到大緩衝，閒的連線只佔一點。',
  problem: '緩衝太小，視窗被它卡住，頻寬用不滿。每條都給最大值，連線一多記憶體就爆。事先不知道哪條連線快。' })
.p('<code>sk_sndbuf</code> 和 <code>sk_rcvbuf</code> 是<b>上限</b>，不是預先配置的記憶體。起始值來自 <code>tcp_wmem[1]</code>、<code>tcp_rmem[1]</code>，之後自動調整，最大到 <code>[2]</code>。送端在 ACK 釋放空間時看要不要放大：')
.code({ file: IN, fn: 'static bool tcp_should_expand_sndbuf(struct sock *sk)', focus: { lock: 'if (sk->sk_userlocks & SOCK_SNDBUF_LOCK)', pr: 'if (tcp_under_memory_pressure(sk)) {', soft: 'if (sk_memory_allocated(sk) >= sk_prot_mem_limits(sk, 0))', cw: 'if (tcp_packets_in_flight(tp) >= tcp_snd_cwnd(tp))' } })
.p('四個拒絕理由：app 自己設過、有記憶體壓力、全域用量過了第一個門檻、在途已經填滿 cwnd（瓶頸不在緩衝）。都沒有才放大到約「2 × cwnd 個封包」的量。')
.p('收端用另一個方法，叫 DRS（dynamic right sizing）：量「最近一個 RTT，app 讀走多少」。比上次多，就代表對端還能更快，<code>tcp_rcvbuf_grow()</code> 放大 <code>sk_rcvbuf</code>：')
.code({ file: IN, fn: 'void tcp_rcv_space_adjust(struct sock *sk)', from: 'copied = tp->copied_seq - tp->rcvq_space.seq;', to: 'tcp_rcvbuf_grow(sk, copied);', title: 'tcp_rcv_space_adjust()（節錄）', focus: { c: 'copied = tp->copied_seq - tp->rcvq_space.seq;', q: 'copied -= inq;', g: 'tcp_rcvbuf_grow(sk, copied);' } })
.p('還躺在 receive queue 裡的量要扣掉。<b>app 不讀，緩衝就不長</b>，壓力自然傳回對端的視窗。')
.fig({ type: 'table', id: 'auto', title: '誰決定緩衝上限', cols: ['', '送端 sndbuf', '收端 rcvbuf'], rows: [
    { cells: ['自動放大的訊號', 'cwnd 長大', 'app 每 RTT 讀走的量'] },
    { cells: ['自動調整的上限', '<code>tcp_wmem[2]</code>（B3：4 MiB）', '<code>tcp_rmem[2]</code>（B3：約 7 MiB）'] },
    { cells: ['app 設了 sockopt', '<code>SO_SNDBUF</code>：停止自動調整', '<code>SO_RCVBUF</code>：停止自動調整'] } ] })
.aside('<p>常見錯誤：為了「調大」而呼叫 <code>setsockopt(SO_RCVBUF)</code>。它把值乘 2 後固定下來，並設 <code>SOCK_RCVBUF_LOCK</code>，之後 DRS 不再放大。設的值還受 <code>net.core.rmem_max</code> 限制。長肥管路上，常比不設還慢。</p>', { kind: 'warn' })
.conclude('<b>手法：上限跟著量到的需求走，使用者明確指定時就完全讓開。</b>',
  { proof: 'GDB：第一次記帳時 <code>rcvbuf=131072</code>（等於 <code>tcp_rmem[1]</code>），<code>sndbuf=2626560</code> 已經自動放大。', cite: [['net/core/sock.c', 'sk->sk_userlocks |= SOCK_RCVBUF_LOCK;'], ['net/core/sock.c', 'WRITE_ONCE(sk->sk_rcvbuf, max_t(int, val * 2, SOCK_MIN_RCVBUF));']] })

.section('讓大多數記帳只改自己的欄位', {
  goal: '每個 skb 的記帳只是一次加減，偶爾才碰全域計數器。',
  problem: '要有全系統上限，就得知道全系統用了多少。每個封包都對一個全域原子變數加減，多核上這條 cache line 會來回彈跳。' })
.p('每個 socket 有一個預付額度 <code>sk_forward_alloc</code>（bytes）。用掉 skb 時從這裡扣，不夠才一次領<b>整頁</b>：')
.code({ file: 'include/net/sock.h', fn: 'static inline bool sk_wmem_schedule(struct sock *sk, int size)', focus: { d: 'delta = size - sk->sk_forward_alloc;', s: 'return delta <= 0 || __sk_mem_schedule(sk, delta, SK_MEM_SEND);' } })
.code({ file: SOCK, fn: 'int __sk_mem_schedule(struct sock *sk, int size, int kind)', focus: { pg: 'int ret, amt = sk_mem_pages(size);', add: 'sk_forward_alloc_add(sk, amt << PAGE_SHIFT);', raise: 'ret = __sk_mem_raise_allocated(sk, size, amt, kind);', undo: 'sk_forward_alloc_add(sk, -(amt << PAGE_SHIFT));' } })
.p('歸還也是整頁：<code>sk_mem_uncharge()</code> 把 bytes 加回 <code>sk_forward_alloc</code>，可回收的超過一頁就還。全域那一層前面還有一個 per-CPU 快取，累積到 256 頁（1 MiB）才併進全域原子變數：')
.code({ file: 'include/net/proto_memory.h', fn: 'sk_memory_allocated_add(const struct sock *sk, int val)', focus: { c: 'val = this_cpu_add_return(*proto->per_cpu_fw_alloc, val);', d: 'proto_memory_pcpu_drain(proto);' } })
.fig({ type: 'flow', id: 'tiers', title: '三層記帳', nodes: [
    { id: 'm-sk', label: 'sk_forward_alloc', sub: '每個 socket，bytes', kind: 'mem', col: 1, row: 1 },
    { id: 'm-cpu', label: 'per_cpu_fw_alloc', sub: '每 CPU，頁', kind: 'mem', col: 2, row: 1 },
    { id: 'm-g', label: 'tcp_memory_allocated', sub: '全域原子，頁', kind: 'mem', col: 3, row: 1 } ],
  edges: [ { from: 'm-sk', to: 'm-cpu', kind: 'data' }, { from: 'm-cpu', to: 'm-g', kind: 'data' } ],
  caption: '左到中：一次領整頁。中到右：累積到 ±256 頁才併入。/proc/net/sockstat 的 mem 讀的是最右邊，所以和真實用量有每 CPU 不到 1 MiB 的誤差。' })
.conclude('<b>手法：分層批次記帳。用一點精確度換掉熱路徑上的全域競爭。</b>',
  { proof: 'GDB 讀到 <code>mem_pcpu_rsv=256</code>。第一次記帳是 <code>size=13248</code> bytes、領 <code>amt=4</code> 頁。', cite: ['include/net/proto_memory.h', '#define SK_MEMORY_PCPU_RESERVE (1 << (20 - PAGE_SHIFT))'] })

.section('用三個門檻分出正常、節制、拒絕', {
  goal: '用量升高時先要大家收斂，到頂才拒絕。',
  problem: '單一上限只有「給」和「不給」兩種。一到上限，所有連線同時失敗。' })
.p('<code>net.ipv4.tcp_mem</code> 是三個數字，<b>單位是頁，不是 byte</b>。開機時依可用記憶體算出來：', { cite: ['Documentation/networking/ip-sysctl.rst', 'max: number of pages allowed for queueing by all TCP sockets.'] })
.code({ file: 'net/ipv4/tcp.c', fn: 'static void __init tcp_init_mem(void)', focus: { l: 'unsigned long limit = nr_free_buffer_pages() / 16;', a: 'sysctl_tcp_mem[0] = limit / 4 * 3;', b: 'sysctl_tcp_mem[1] = limit;', c: 'sysctl_tcp_mem[2] = sysctl_tcp_mem[0] * 2;' } })
.code({ file: SOCK, fn: 'int __sk_mem_raise_allocated(struct sock *sk, int size, int amt, int kind)', from: '/* Under limit. */', to: 'goto suppress_allocation;', toNear: 3458, title: '__sk_mem_raise_allocated()（節錄）', focus: { lo: { has: 'if (allocated <= sk_prot_mem_limits(sk, 0)) {', refs: ['z-ok'] }, pr: { has: 'if (allocated > sk_prot_mem_limits(sk, 1))', refs: ['z-pr'] }, hi: { has: 'if (allocated > sk_prot_mem_limits(sk, 2))', refs: ['z-max'] } } })
.fig({ type: 'memory', id: 'zones', title: 'allocated 落在哪一段（B3、1 GiB 的預設值，頁）', regions: [
    { id: 'z-ok', label: '正常', sub: '≤ 10890', w: 6, cls: 'ok' },
    { id: 'z-mid', label: '中間', sub: '沿用前一個狀態', w: 3, cls: 'info' },
    { id: 'z-pr', label: '壓力', sub: '> 14520', w: 4, cls: 'hot' },
    { id: 'z-max', label: '超過上限', sub: '> 21780', w: 3, cls: 'bad' } ],
  ptrs: [] })
.p('<code>[1]</code> 進壓力模式，降到 <code>[0]</code> 以下才解除。兩個門檻分開，避免在邊界上來回切換。壓力模式下 TCP 主要是「不再長大」：不自動擴大 <code>sndbuf</code>，並壓低通告視窗的成長上限。', { cite: [['net/ipv4/tcp_input.c', 'If we are under global TCP memory pressure, do not expand.'], ['net/ipv4/tcp_output.c', 'tcp_adjust_rcv_ssthresh(sk);', 3422]] })
.conclude('<b>手法：用兩個門檻做遲滯，壓力狀態才不會抖動。</b>',
  { proof: 'GDB：<code>tcp_mem=10890 14520 21780</code>。lab 把它改成 <code>768 1024 1536</code> 後 <code>TCPMemoryPressures=1</code>。' })

.section('超過門檻時，決定誰被拒絕', {
  goal: '小用戶不會被大用戶餓死，但也不能靠開很多 socket 突破上限。',
  problem: '超過門檻時一律拒絕的話，一個吃掉全部額度的連線會讓其他連線連一個封包都收不了。一律放行最小量的話，開十萬個 socket 就繞過上限。' })
.p('順序是關鍵。先檢查硬上限，超過就直接走拒絕。沒超過硬上限，才有三種通行：')
.code({ file: SOCK, fn: 'int __sk_mem_raise_allocated(struct sock *sk, int size, int amt, int kind)', from: 'if (kind == SK_MEM_RECV) {', to: 'return 1;', toNear: 3501, title: '__sk_mem_raise_allocated()（節錄：例外）', focus: { rm: 'if (atomic_read(&sk->sk_rmem_alloc) < sk_get_rmem0(sk, prot))', wm: 'if (sk->sk_wmem_queued < wmem0)', flag: 'if (!sk_under_global_memory_pressure(sk))', fair: 'if (sk_prot_mem_limits(sk, 2) > alloc *' } })
.p('第一種是保底：這個 socket 的用量低於 <code>tcp_rmem[0]</code>／<code>tcp_wmem[0]</code>。第二種：<b>全域壓力旗標沒開就一律放行</b>。所以只超過 <code>[0]</code>、旗標沒立起來時，硬上限以下都拿得到。第三種是公平：全域壓力下，用量低於平均的（自己的頁數 × socket 數 &lt; 硬上限）還能要。三種都排在硬上限檢查之後，原始碼註解說明保底不能越過硬上限是為了防 DoS。', { cite: [SOCK, 'This rule does NOT stand when exceeds global or memcg\'s hard'] })
.p('拒絕時，stream 的送端還有一條特例：先把 <code>sndbuf</code> 縮到約已排隊量的一半；如果排隊量加這次需求仍達到 <code>sndbuf</code>，就<b>強制給</b>。理由寫在註解：這種 socket 之後有 ACK 可以喚醒它，不給會卡住的反而是手上幾乎沒東西的。', { cite: [[SOCK, 'Fail only if socket is _under_ its sndbuf.'], ['include/net/sock.h', 'val = min(sk->sk_sndbuf, sk->sk_wmem_queued >> 1);']] })
.aside('<p>還有不經判斷的路：<code>sk_forced_mem_schedule()</code> 直接記帳、不回傳成敗。用在 receive queue 是空的卻收不下資料、collapse 需要新 skb、送出佇列的第一個 skb 這類「不給就會卡死」的地方。所以 <code>tcp_mem[2]</code> <b>不是嚴格的天花板</b>。</p>', { kind: 'warn' })
.conclude('<b>手法：硬上限先擋掉一般的例外；只有「不給就沒人能叫醒它」的情況可以越過。</b>送端在拒絕路徑上仍可能強制拿到（memcg 端用 <code>__GFP_NOFAIL</code> 記帳），所以硬上限擋不住每一次配置。',
  { proof: 'lab 的小 <code>tcp_mem</code> 那次，<code>sockstat</code> 的 <code>mem</code> 是 1784 頁，超過上限 1536。超出多少來自哪一條路：未確認，可用 ftrace 掛 <code>sk_forced_mem_schedule</code> 和 <code>sock:sock_exceed_buf_limit</code> 查。', cite: ['net/ipv4/tcp.c', 'void sk_forced_mem_schedule(struct sock *sk, int size)'] })

.section('讓容器各自受限，也能退出全域記帳', {
  goal: 'socket 緩衝算進擁有者 cgroup 的記憶體；需要時可只受 cgroup 管。',
  problem: '全域上限不分租戶。一個容器開滿連線，其他容器跟著受壓力。' })
.p('非 root cgroup 的 task 建立的 socket 記著它的 memcg（<code>sk_memcg</code>）。記帳時多做一次 <code>mem_cgroup_sk_charge()</code>，失敗就和超過硬上限同一條路。被動連線在 <code>accept()</code> 時才歸屬，因為建立它的是 softirq，沒有「目前的 process」可算。', { cite: [['mm/memcontrol.c', 'Do not associate the sock with unrelated interrupted task'], ['net/ipv4/af_inet.c', '__sk_charge(newsk, GFP_KERNEL);']] })
.code({ file: SOCK, fn: 'int __sk_mem_raise_allocated(struct sock *sk, int size, int amt, int kind)', from: 'if (!sk->sk_bypass_prot_mem) {', to: 'return 1;', toNear: 3439, title: '__sk_mem_raise_allocated()（節錄：開頭）', focus: { g: 'sk_memory_allocated_add(sk, amt);', m: 'charged = mem_cgroup_sk_charge(sk, amt, gfp_memcg_charge());', by: 'if (sk->sk_bypass_prot_mem)' } })
.p('<code>net.core.bypass_prot_mem</code> 打開後<b>建立</b>的 socket 帶著 <code>sk_bypass_prot_mem</code>：不加全域計數、不看 <code>tcp_mem</code>，只受 memcg 限制。預設關閉。已經存在的 socket 不受影響。', { cite: [[SOCK, 'if (READ_ONCE(net->core.sysctl_bypass_prot_mem))'], ['Documentation/admin-guide/sysctl/net.rst', 'Skip charging socket buffers to the global per-protocol memory']] })
.fig({ type: 'table', id: 'cg', title: '誰管這個 socket', cols: ['socket', '全域 tcp_mem', 'memcg'], rows: [
    { cells: ['root cgroup 的 process', '管', '不管'] }, { cells: ['root cgroup＋<code>bypass_prot_mem</code>', '不管', '不管'] }, { cells: ['子 cgroup 的 process', '管', '管'] }, { cells: ['子 cgroup＋<code>bypass_prot_mem</code>', '不管', '管'] } ] })
.conclude('<b>手法：租戶隔離另加一層記帳，和系統層的上限並存，並提供明確的退出開關。</b>',
  { proof: 'GDB：lab 的 socket 在 root cgroup，<code>sk_memcg</code> 是 NULL，<code>bypass=0</code>。子 cgroup 的行為未在本章實測：建一個 cgroup 設 <code>memory.max</code>，看 <code>memory.stat</code> 的 <code>sock</code>。' })

.section('讓接收端依缺什麼決定先丟什麼', {
  goal: '收不下時用代價最小的辦法騰位置，已經累積 ACK 的資料不丟。',
  problem: '「收不下」有兩種原因：這個 socket 超過自己的 <code>rcvbuf</code>，或全域／memcg 不給額度。兩者缺的東西不同，做法也不同。' })
.p('資料要排進佇列前先過 <code>tcp_try_rmem_schedule()</code>。兩個原因寫在同一個 <code>if</code> 裡：')
.code({ file: IN, fn: 'static int tcp_try_rmem_schedule(struct sock *sk, const struct sk_buff *skb,', focus: { can: 'if (!tcp_can_ingest(sk, skb) ||', q: 'if (tcp_prune_queue(sk, skb) < 0)', o: 'if (!tcp_prune_ofo_queue(sk, skb))' } })
.p('<code>tcp_can_ingest()</code> 只比 <code>sk_rmem_alloc &lt;= sk_rcvbuf</code>。進了 <code>tcp_prune_queue()</code> 之後：')
.code({ file: IN, fn: 'static int tcp_prune_queue(struct sock *sk, const struct sk_buff *in_skb)', near: 6080, from: 'if (!tcp_can_ingest(sk, in_skb))', to: 'tcp_prune_ofo_queue(sk, in_skb);', title: 'tcp_prune_queue()（節錄）', focus: { cl: 'tcp_clamp_window(sk);', adj: 'tcp_adjust_rcv_ssthresh(sk);', ret: { has: 'return 0;', near: 6097 }, c1: 'tcp_collapse_ofo_queue(sk);', ofo: 'tcp_prune_ofo_queue(sk, in_skb);' } })
.p('<b>沒超過 <code>rcvbuf</code>、只是拿不到額度時</b>，第二個 <code>tcp_can_ingest()</code> 立刻成立，函式回 0：不 collapse。（receive 端完全沒有資料時更早就回 -1。）回到呼叫端的 <code>while</code>，只剩丟 ofo 一招。<b>超過 <code>rcvbuf</code> 時</b>才會一路往下走。')
.fig({ type: 'flow', id: 'prune', title: '兩條路', nodes: [
    { id: 'p0', label: '超過 rcvbuf', kind: 'note', col: 1, row: 1 },
    { id: 'p1', label: 'clamp window', sub: '能放大就放大', kind: 'code', col: 1, row: 2 },
    { id: 'p2', label: 'collapse', sub: '重抄成緊密的 skb', kind: 'code', col: 1, row: 3 },
    { id: 'p3', label: '丟 ofo queue', sub: '從序號最大的開始', kind: 'code', col: 1, row: 4 },
    { id: 'q0', label: '全域／memcg 不給', sub: '但沒超過 rcvbuf', kind: 'note', col: 2, row: 1 },
    { id: 'q3', label: '丟 ofo queue', sub: '丟到拿得到額度', kind: 'code', col: 2, row: 4 },
    { id: 'p4', label: '丟新來的封包', sub: '等重傳', kind: 'code', col: 1, row: 5 } ],
  edges: [ { from: 'p0', to: 'p1', kind: 'pass' }, { from: 'p1', to: 'p2', kind: 'pass' }, { from: 'p2', to: 'p3', kind: 'pass' }, { from: 'q0', to: 'q3', kind: 'pass' }, { from: 'p3', to: 'p4', kind: 'pass' }, { from: 'q3', to: 'p4', kind: 'pass' } ],
  caption: '每一步之後夠了就停。' })
.p('collapse 是把很多幾乎空的 skb 重抄進少數幾個大 skb。它要走完佇列、很貴，所以要累積至少 <code>rcvbuf/8</code> 的新資料才准再做一次，否則對端可以讓你每個封包都 collapse 一次。', { cite: [IN, 'if (tp->rcv_collapse_credit >= (u32)sk->sk_rcvbuf >> 3) {'] })
.p('兩條路都走完還是沒有額度時，新封包會被丟。例外是 receive queue 空著（或封包沒帶資料）：此時 <code>tcp_data_queue()</code> 強制記帳收下，否則 app 讀不到東西、記憶體也不會釋放。', { cite: [IN, 'if (skb_queue_len(&sk->sk_receive_queue) && skb->len) {'] })
.p('<b>receive queue 裡的資料已經被累積 ACK，對端可能已釋放，不能丟。</b>ofo 的資料只被 SACK 過，丟掉後送端會重傳。', { cite: [IN, 'Reset SACK state.  A conforming SACK implementation will'] })
.fig({ type: 'table', id: 'who', title: '四種情況，兩個方向', cols: ['情況', '收端', '送端'], rows: [
    { cells: ['超過自己的 <code>rcvbuf</code>', 'clamp → collapse → 丟 ofo → 丟新封包', '不相關。送端看 <code>sndbuf</code>：滿了就睡或回 <code>EAGAIN</code>'] },
    { cells: ['全域壓力區（旗標開，未過硬上限）', '保底或低於平均就給；否則丟 ofo，再丟新封包', '保底或低於平均就給；否則縮 <code>sndbuf</code>，排隊量仍達上限就強制給，不然等'] },
    { cells: ['超過硬上限', '沒有保底；丟 ofo，再丟新封包（queue 空則強制收）', '沒有保底；同樣的強制給或等待'] },
    { cells: ['memcg 記帳失敗', '同「超過硬上限」', '同「超過硬上限」；強制給時 memcg 用 <code>__GFP_NOFAIL</code>'] } ] })
.aside('<p>寫這類程式的規則：<b>只能丟「對端還留著」的東西。</b>要在收端加新的佇列時，先問它裡面的資料 ACK 了沒。</p><p>觀察：<code>PruneCalled</code>（兩條路都會加）、<code>TCPRcvCollapsed</code>、<code>OfoPruned</code>、<code>RcvPruned</code>、<code>TCPRcvQDrop</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：過載時先分清缺的是什麼，再依「能不能復原、代價多大」降級。</b>',
  { proof: 'lab 小 <code>tcp_mem</code>、64 條沒人讀的連線：<code>PruneCalled=320 TCPRcvQDrop=128</code>，<code>TCPRcvCollapsed=0</code>、<code>OfoPruned=0</code>，走的是「不給額度」那條路。總共寫進的量從約 23 MiB 降到 4.7 MiB。' })

.verify('<p>跑 <code>verify/run.sh ch19-mem-b3</code> 看起點：</p><pre>ch19 raise size=13248 amt_pages=4 kind=0 state=1\nch19 tcp_mem=10890 14520 21780 page=4096 pcpu_rsv=256\nch19 tcp_rmem=4096 131072 7434560\nch19 tcp_wmem=4096 16384 4194304\nch19 sk rcvbuf=131072 sndbuf=2626560 forward_alloc=19520 bypass=0\n    memcg_set=0\nch19 raise bt __sk_mem_raise_allocated &lt;- __sk_mem_schedule &lt;-\n    sk_wmem_schedule &lt;- tcp_wmem_schedule &lt;- tcp_sendmsg_locked</pre><p>再跑 <code>apps/ch19-lab/lab.sh</code> 看壓力：</p><pre>== tcp_mem default: 10890 14520 21780\n  conns=64 accepted_by_write=23376 KiB (per conn 365 KiB)\n== tcp_mem small: 768 1024 1536\n  conns=64 accepted_by_write=4728 KiB (per conn 73 KiB)\n  sockstat TCP: inuse 129 orphan 0 tw 8 alloc 129 mem 1784\n  counters: ... TCPTimeouts=64 TCPMemoryPressures=1 PruneCalled=320\n    TCPRcvQDrop=128</pre><p>同一個程式、同樣 64 條連線。只改全域上限，每條能塞的量掉到五分之一。</p>')
.emit();
