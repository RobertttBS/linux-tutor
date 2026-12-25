'use strict';
const { P, r, series } = require('./lib');

P.chapter({ series, n: 1 })

.section('讓同一套系統呼叫服務每一種協定', {
  goal: '<code>write(fd)</code> 不需要知道 fd 後面是 TCP、UDP 還是 Unix socket。',
  problem: 'socket 是一個檔案描述子。VFS 只認得 <code>struct file</code>。協定有幾十種，每一種的送收方法都不同。課本把「socket」畫成一個盒子，但 kernel 要同時滿足 VFS、socket API 和協定三邊，一個結構裝不下這三種責任。' })
.p('kernel 分成兩個物件。面向 VFS 和系統呼叫的是 <code>struct socket</code>：')
.code({ file: 'include/linux/net.h', fn: 'struct socket {', focus: { file: { has: 'struct file		*file;', refs: ['f-file'] }, sk: { has: 'struct sock		*sk;', refs: ['f-sk'] }, ops: { has: 'const struct proto_ops	*ops;', refs: ['f-ops'] } } })
.p(`它很小。${r('f-file', '<code>file</code>')} 往上接 VFS，${r('f-sk', '<code>sk</code>')} 往下接協定狀態，${r('f-ops', '<code>ops</code>')} 是一張函式表。對 IPv4 的 stream socket，這張表是 <code>inet_stream_ops</code>。連線的序號、佇列、計時器都不在這裡。它們在 <code>struct sock</code> 裡。`)
.p('<code>write()</code> 走到 socket 層後，經過兩次函式指標。第一次查 <code>sock-&gt;ops</code>，對 IPv4 是 <code>inet_sendmsg()</code>：')
.code({ file: 'net/ipv4/af_inet.c', fn: 'int inet_sendmsg(struct socket *sock', focus: { prot: 'prot = READ_ONCE(sk->sk_prot);', call: 'return INDIRECT_CALL_2(prot->sendmsg, tcp_sendmsg, udp_sendmsg,' } })
.p('第二次查 <code>sk-&gt;sk_prot</code>，TCP 的是 <code>tcp_prot</code>。兩張表分工不同：<b><code>proto_ops</code> 回答「這個 address family 的 socket 怎麼操作」，<code>proto</code> 回答「這個傳輸協定怎麼做」</b>。<code>INDIRECT_CALL_2</code> 是一個最佳化：先比對指標是不是最常見的兩個函式，是的話直接呼叫，避開昂貴的間接跳躍。')
.fig({ type: 'struct', id: 'layers', structs: [
    { name: 'struct socket', fields: [ { id: 'f-file', name: 'file', val: 'VFS 的 file' }, { id: 'f-ops', name: 'ops', val: '&inet_stream_ops' }, { id: 'f-sk', name: 'sk', val: '指向右邊', cls: 'hot' } ] },
    { name: 'struct tcp_sock（一次配置）', fields: [ { id: 'f-sock', name: 'sock', note: '所有協定共用：佇列、lock、sk_prot', cls: 'hot' }, { id: 'f-inet', name: 'inet_sock 的部分', note: 'IP 位址、port、TTL' }, { id: 'f-icsk', name: 'inet_connection_sock 的部分', note: '重傳計時器、擁塞控制指標、accept queue' }, { id: 'f-tcp', name: 'tcp_sock 的部分', note: 'snd_una、rcv_nxt、cwnd' } ] } ],
  caption: '右邊是一層包一層，不是四個分開的物件。' })
.aside('<p><code>read()</code>、<code>write()</code> 和 <code>sendmsg()</code> 最後都走到同一對 <code>ops</code>。<code>write()</code> 從 <code>sock_write_iter()</code> 進來，它把使用者的 buffer 包成 <code>msghdr</code>。所以協定只需要實作 message 介面。</p>', { kind: 'deep' })
.conclude('<b>手法：用兩層函式表分開「API 的形狀」和「協定的行為」。</b>',
  { proof: 'GDB 停在 <code>tcp_sendmsg</code>：<code>sk_prot-&gt;name</code> 是 <code>TCP</code>，<code>ops == &amp;inet_stream_ops</code> 成立；backtrace 是 <code>vfs_write → new_sync_write → sock_write_iter → __sock_sendmsg → sock_sendmsg_nosec → inet_sendmsg → tcp_sendmsg</code>。' })

.section('讓通用層和協定層共用同一塊記憶體', {
  goal: '通用程式用 <code>struct sock *</code>，TCP 程式用 <code>struct tcp_sock *</code>，兩個是同一個位址。',
  problem: '通用的 socket 程式要碰佇列和 lock。TCP 要碰序號和 cwnd。分成兩個物件就要多一次配置、多一次追指標，還多一條「其中一個配置失敗」的路徑。' })
.p('做法是 C 的「結構繼承」：<b>把父結構放在子結構的第一個欄位</b>。')
.code({ file: 'include/net/inet_sock.h', fn: 'struct inet_sock {', from: 'struct inet_sock {', to: 'struct sock		sk;', title: 'struct inet_sock（節錄：開頭）', focus: { first: 'struct sock		sk;' } })
.p('往上兩層也一樣：<code>inet_connection_sock</code> 的第一個欄位是 <code>icsk_inet</code>，<code>tcp_sock</code> 的第一個欄位是 <code>inet_conn</code>。所以四個指標型別指向同一個位址，轉型不用算偏移。配置大小由協定決定：')
.code({ file: 'net/ipv4/tcp_ipv4.c', fn: 'struct proto tcp_prot = {', from: '.memory_allocated', to: '.diag_destroy', focus: { size: '.obj_size		= sizeof(struct tcp_sock),', rcu: '.slab_flags		= SLAB_TYPESAFE_BY_RCU,' } })
.p('<code>.obj_size</code> 讓通用的 <code>sk_alloc()</code> 配出夠大的物件。<code>.slab_flags</code> 的 <code>SLAB_TYPESAFE_BY_RCU</code> 表示：物件被釋放後，這塊記憶體在 RCU 寬限期內<b>可能立刻被另一個 socket 重用</b>，但型別仍是 TCP socket。下一節的查找要處理這件事。')
.fig({ type: 'memory', id: 'nest', title: '一個 tcp_sock 的四層（B3 的大小，bytes）', regions: [
    { id: 'n-sock', label: 'sock', sub: '0 → 776', w: 776, cls: 'head' },
    { id: 'n-inet', label: 'inet_sock', sub: '→ 1024', w: 248, cls: 'meta' },
    { id: 'n-icsk', label: 'icsk', sub: '→ 1408', w: 384, cls: 'info' },
    { id: 'n-tcp', label: 'tcp_sock', sub: '→ 2432', w: 1024, cls: 'data' } ],
  ptrs: [ { id: 'n-p', label: 'sk = tcp_sk(sk)', at: 'n-sock' } ] })
.aside('<p>不是每條「連線」都要這 2432 bytes。交握做到一半的連線用 <code>tcp_request_sock</code>（320 bytes），關閉後等待中的用 <code>tcp_timewait_sock</code>（240 bytes）。三者開頭都是 <code>struct sock_common</code>，所以能放進同一張 hash table、用同一段比對程式。</p>', { kind: 'deep' })
.conclude('<b>手法：第一個欄位放基底結構，轉型零成本；大小由使用者宣告，配置由框架做。</b>',
  { proof: 'GDB 的 <code>sizeof</code>：<code>sock</code> 776、<code>inet_sock</code> 1024、<code>inet_connection_sock</code> 1408、<code>tcp_sock</code> 2432、<code>tcp_request_sock</code> 320、<code>tcp_timewait_sock</code> 240。', cite: ['include/linux/tcp.h', '/* inet_connection_sock has to be the first member of tcp_sock */'] })

.section('用四元組找到已建立的連線，而且不拿鎖', {
  goal: '收到一個 segment 時，用固定成本找到它的 <code>sock</code>，多個 CPU 同時查不互相擋。',
  problem: '查找在每個封包上都發生。一把全域鎖會讓多核變成單核。用 RCU 可以不拿鎖讀，但上一節說記憶體可能被立刻重用：你走到一半的節點，可能已經變成別的連線。' })
.p('已建立的連線放在 <code>ehash</code>。鍵是四元組，hash 加了開機時產生的秘密值，遠端猜不出哪些連線會撞在同一個 bucket：')
.code({ file: 'net/ipv4/inet_hashtables.c', fn: 'struct sock *__inet_lookup_established(const struct net *net,', from: 'begin:', to: 'goto begin;', toNear: 569, focus: {
    walk: 'sk_nulls_for_each_rcu(sk, node, &head->chain) {',
    ref: 'if (unlikely(!refcount_inc_not_zero_acquire(&sk->sk_refcnt)))',
    again: 'if (unlikely(hlist_nulls_unhashed_lockless(&sk->sk_nulls_node) ||',
    nulls: 'if (get_nulls_value(node) != slot)' } })
.p('重用記憶體的兩個風險，各有一道檢查。第一，物件可能正在釋放：<code>refcount_inc_not_zero</code> 只在 reference count 還不是 0 時加一。第二，拿到 reference 時它可能已經是別條連線：<b>加完之後再比對一次四元組</b>，不符就放掉重來。第三個風險是節點被搬到另一條串列，走訪會跟著走到別的 bucket。這種串列的尾端不是 <code>NULL</code>，而是一個記著 bucket 編號的值（nulls marker）。尾端的編號不是自己出發的 bucket，就重查。')
.fig({ type: 'flow', id: 'look', title: '查到一個候選之後', nodes: [
    { id: 'l1', label: 'hash 與四元組相符', kind: 'code', col: 1, row: 1 },
    { id: 'l2', label: 'refcount 不是 0？', sub: '加一', kind: 'note', col: 1, row: 2 },
    { id: 'l3', label: '再比一次四元組', sub: '而且還掛在表上', kind: 'note', col: 1, row: 3 },
    { id: 'l4', label: '回傳（帶 reference）', kind: 'ok', col: 1, row: 4 },
    { id: 'l5', label: '找不到', kind: 'bad', col: 2, row: 2 },
    { id: 'l6', label: '放掉，從頭查', kind: 'bad', col: 2, row: 3 } ],
  edges: [ { from: 'l1', to: 'l2', kind: 'pass' }, { from: 'l2', to: 'l3', kind: 'pass' }, { from: 'l3', to: 'l4', kind: 'pass' }, { from: 'l2', to: 'l5', kind: 'drop' }, { from: 'l3', to: 'l6', kind: 'drop' } ] })
.aside('<p>寫入端（插入、移除）要拿 bucket 對應的 spinlock，見 <code>inet_ehash_insert()</code>。讀的一方才是不拿鎖的那個。</p><p>改這類程式的規則：<code>SLAB_TYPESAFE_BY_RCU</code> 的物件，<b>拿到 reference 之前讀到的任何欄位都只能當提示</b>，拿到之後要重驗。</p>', { kind: 'deep' })
.conclude('<b>手法：讀端不拿鎖，改用「拿 reference，再驗證一次」。</b>',
  { proof: 'B3、1 GiB RAM 的 guest 上 <code>ehash</code> 有 8192 個 bucket。第三個 segment（交握的 ACK）在表裡查到 <code>state=12</code>（<code>TCP_NEW_SYN_RECV</code>），第二個（SYN-ACK）查到 <code>state=2</code>（<code>TCP_SYN_SENT</code>）。', cite: ['net/ipv4/inet_hashtables.c', 'return lport + __inet_ehashfn(laddr, 0, faddr, fport,'] })

.section('表裡沒有時，挑一個 listener', {
  goal: 'SYN 找到該收它的監聽 socket，同一個 port 有多個 listener 時也有確定的挑法。',
  problem: 'SYN 代表一條還不存在的連線，<code>ehash</code> 查不到。監聽的 socket 只有本地位址和 port，沒有對端。而且可能有人綁特定 IP、有人綁 <code>0.0.0.0</code>、有人用 <code>SO_REUSEPORT</code> 開了很多個。' })
.p('<code>__inet_lookup()</code> 先查已建立的表，沒有才找 listener：')
.code({ file: 'include/net/inet_hashtables.h', fn: 'static inline struct sock *__inet_lookup(struct net *net,', focus: { est: 'sk = __inet_lookup_established(net, saddr, sport,', ref: '*refcounted = true;', no: '*refcounted = false;', lis: 'return __inet_lookup_listener(net, skb, doff, saddr,' } })
.p('注意 <code>refcounted</code>。<b>established 查到的帶一個 reference，呼叫端用完要 <code>sock_put()</code>；listener 查到的不帶</b>，只在目前的 RCU read-side 區段內安全。忘了分這兩種，就會多放或少放一次。')
.p('listener 那邊先給 BPF 的 <code>sk_lookup</code> 程式機會改派。接著用「本地位址＋port」查 <code>lhash2</code>，再用 <code>INADDR_ANY</code> 查一次。同一個 bucket 裡用分數挑：')
.code({ file: 'net/ipv4/inet_hashtables.c', fn: 'static inline int compute_score(struct sock *sk,', focus: { addr: 'if (sk->sk_rcv_saddr != daddr)', dev: 'score =  sk->sk_bound_dev_if ? 2 : 1;', cpu: 'if (READ_ONCE(sk->sk_incoming_cpu) == raw_smp_processor_id())' } })
.p('綁定網卡的、純 IPv4 的、上次在這個 CPU 收過的，分數較高。分數最高的那個如果在 reuseport 群組裡，再由群組用 hash（或掛上的 BPF 程式）挑一個。這就是多個 worker 各開一個 listener、由 kernel 分流的做法。')
.fig({ type: 'table', id: 'order', title: '收到一個 segment 時查什麼', cols: ['順序', '查哪裡', '鍵', '拿 reference'], rows: [
    { id: 'o0', cells: ['0', 'skb 上已經指定的 socket（<code>bpf_sk_assign</code> 等）', '—', '看情況'] },
    { id: 'o1', cells: ['1', '<code>ehash</code>：已建立、半開、TIME_WAIT', '四元組', '是'] },
    { id: 'o2', cells: ['2', 'BPF <code>sk_lookup</code>', '程式自己決定', '—'] },
    { id: 'o3', cells: ['3', '<code>lhash2</code>：listener', '本地位址＋port', '否'] },
    { id: 'o4', cells: ['4', '<code>lhash2</code>：萬用位址', '<code>0.0.0.0</code>＋port', '否'] } ] })
.aside('<p>找不到任何 socket 時，<code>tcp_v4_rcv()</code> 在檢查過 checksum 後回一個 RST。這就是「連到沒人聽的 port 立刻被拒絕」的來源。</p>', { kind: 'note' })
.conclude('<b>先查最精確的鍵，再逐步放寬。</b>listener 路徑不拿 reference，呼叫端用 <code>refcounted</code> 區分。',
  { proof: 'GDB 停在第一個 SYN：<code>__inet_lookup_listener</code> 回傳的 socket <code>state=10</code>（<code>TCP_LISTEN</code>），<code>prot</code> 是 <code>TCP</code>。', cite: ['net/ipv4/tcp_ipv4.c', 'tcp_v4_send_reset(NULL, skb, sk_rst_convert_drop_reason(drop_reason));'] })

.section('讓交握做到一半的連線只花很少的記憶體', {
  goal: '收到 SYN 不配完整的 socket；交握完成才配，<code>accept()</code> 只是把它領走。',
  problem: '任何人都能送 SYN，而且可以偽造來源。每個 SYN 配一個 2432 bytes 的 <code>tcp_sock</code>，一場 SYN flood 就把記憶體吃光。' })
.p('收到 SYN 時只建一個 <code>request_sock</code>，先檢查兩個上限：')
.code({ file: 'net/ipv4/tcp_input.c', fn: 'int tcp_conn_request(struct request_sock_ops *rsk_ops,', from: 'if (syncookies == 2 || inet_csk_reqsk_queue_is_full(sk)) {', to: 'req = inet_reqsk_alloc(rsk_ops, sk, !want_cookie);', title: 'tcp_conn_request()（節錄）', focus: { syn: 'if (syncookies == 2 || inet_csk_reqsk_queue_is_full(sk)) {', acc: 'if (sk_acceptq_is_full(sk)) {', req: 'req = inet_reqsk_alloc(rsk_ops, sk, !want_cookie);' } })
.p('半開的太多，就改用 SYN cookie：把連線資訊編進 SYN-ACK 的序號，本地不存東西。cookie 關掉的話直接丟。<b>accept queue 滿了也丟</b>，並計入 <code>ListenOverflows</code>。兩個上限用的都是 <code>listen()</code> 給的 backlog，而 backlog 又被 <code>somaxconn</code> 夾住。')
.p('<code>request_sock</code> 掛進 <code>ehash</code>，狀態是 <code>TCP_NEW_SYN_RECV</code>。第三個 ACK 回來時查到它，<code>tcp_v4_rcv()</code> 走另一條分支：<code>tcp_check_req()</code> 驗證後建出完整的 child socket，換掉表裡的 request，放進 listener 的 accept queue。')
.fig({ type: 'flow', id: 'hs', title: '一條被動連線的三個物件', nodes: [
    { id: 'h1', label: 'SYN', sub: '查到 listener', kind: 'code', col: 1, row: 1 },
    { id: 'h2', label: 'request_sock', sub: 'ehash，NEW_SYN_RECV', kind: 'mem', col: 2, row: 1 },
    { id: 'h3', label: 'ACK', sub: '查到 request_sock', kind: 'code', col: 1, row: 2 },
    { id: 'h4', label: 'child tcp_sock', sub: 'ehash＋accept queue', kind: 'mem', col: 2, row: 2 },
    { id: 'h5', label: 'accept()', sub: '配 socket 和 file', kind: 'ok', col: 2, row: 3 } ],
  edges: [ { from: 'h1', to: 'h2', kind: 'call', label: '建立' }, { from: 'h3', to: 'h4', kind: 'call', label: 'tcp_check_req' }, { from: 'h2', to: 'h4', kind: 'redirect', label: '換掉' }, { from: 'h4', to: 'h5', kind: 'pass' } ] })
.p('<code>struct socket</code> 和 <code>file</code> 到 <code>accept()</code> 才配。在那之前，child 是一個沒有 fd 的 <code>sock</code>，但它<b>已經能收資料</b>。')
.code({ file: 'net/socket.c', fn: 'struct file *do_accept(struct file *file, struct proto_accept_arg *arg,', from: 'newsock = sock_alloc();', to: 'err = ops->accept(sock, newsock, arg);', focus: { a: 'newsock = sock_alloc();', b: 'newfile = sock_alloc_file(newsock, flags, sock->sk->sk_prot_creator->name);', c: 'err = ops->accept(sock, newsock, arg);' } })
.aside('<p>整條 SYN 處理路徑<b>不拿 listener 的 socket lock</b>。<code>tcp_v4_rcv()</code> 看到 <code>TCP_LISTEN</code> 就直接呼叫 <code>tcp_v4_do_rcv()</code>。同一個 listener 上的 SYN 可以在多個 CPU 並行處理。所以在這條路徑上改 listener 的欄位要用原子操作或另外的鎖。</p>', { kind: 'deep' })
.conclude('<b>手法：依生命週期分配物件大小，不信任的對端只能讓你花最小的那一種。</b>',
  { proof: '同一次交握在 GDB 依序看到：listener <code>state=10</code>、SYN-ACK 查到 <code>state=2</code>、ACK 查到 <code>state=12</code>。<code>tcp_request_sock</code> 是 320 bytes，<code>tcp_sock</code> 是 2432 bytes。' })

.verify('<p>跑 <code>verify/run.sh ch19-lookup-b3</code>。它開 B3，讓 <code>apps/ch19-lab/tcplab</code> 在 loopback 上建一條連線：</p><pre>ch19 sizeof socket=128 sock=776 inet_sock=1024\n    inet_connection_sock=1408 tcp_sock=2432\nch19 sizeof tcp_request_sock=320 tcp_timewait_sock=240\nch19 ehash_buckets=8192 lhash2_buckets=512\nch19 first tcp_v4_rcv in_serving_softirq=1\nch19 SYN listener state=10 prot=TCP\nch19 SYNACK ehash state=2\nch19 ACK ehash state=12 prot=TCP\nch19 sendmsg prot=TCP ops_is_inet_stream=1 file_private_is_socket=1</pre><p>從封包方向：三個 segment 分別查到 listener、client 的 socket、半開連線。從 fd 方向：<code>file-&gt;private_data</code> 是 <code>struct socket</code>，再到 <code>sk</code>。兩個方向走到同一種 <code>sock</code>。</p>')
.next('兩個方向都走得到同一個 <code>sock</code>，代表兩邊會同時改它：一邊是收封包的 softirq，一邊是呼叫系統呼叫的 thread。下一回看它們怎麼不打架。')
.emit();
