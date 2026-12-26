'use strict';
const { P, r, series } = require('./lib');

P.chapter({ series, n: 1 })

.section('讓同一套系統呼叫服務每一種協定', {
  goal: '<code>write(fd)</code> 不需要知道 fd 後面是 TCP、UDP 還是 Unix socket。',
  problem: 'socket 是一個檔案描述子。VFS 只認得 <code>struct file</code>。協定有幾十種，每一種的送收方法都不同。課本把「socket」畫成一個盒子，但 kernel 要同時滿足 VFS、socket API 和協定三邊，一個結構裝不下這三種責任。' })
.p('kernel 分成兩個物件。面向 VFS 和系統呼叫的是 <code>struct socket</code>：')
.code({ file: 'include/linux/net.h', fn: 'struct socket {', focus: { file: { has: 'struct file		*file;', refs: ['meet-file_so'] }, sk: { has: 'struct sock		*sk;', refs: ['meet-so_sk'] }, ops: { has: 'const struct proto_ops	*ops;', refs: ['meet-so_ops'] } } })
.p(`它很小。${r('meet-file_so', '<code>file</code>')} 往上接 VFS，${r('meet-so_sk', '<code>sk</code>')} 往下接協定狀態，${r('meet-so_ops', '<code>ops</code>')} 是一張函式表。對 IPv4 的 stream socket，這張表是 <code>inet_stream_ops</code>。連線的序號、佇列、計時器都不在這裡。它們在 <code>sk</code> 指向的那塊記憶體裡。`)
.p('<code>write()</code> 走到 socket 層後，經過兩次函式指標。第一次查 <code>sock-&gt;ops</code>，對 IPv4 是 <code>inet_sendmsg()</code>：')
.code({ file: 'net/ipv4/af_inet.c', fn: 'int inet_sendmsg(struct socket *sock', focus: { prot: 'prot = READ_ONCE(sk->sk_prot);', call: 'return INDIRECT_CALL_2(prot->sendmsg, tcp_sendmsg, udp_sendmsg,' } })
.p('第二次查 <code>sk-&gt;sk_prot</code>，TCP 的是 <code>tcp_prot</code>。兩張表分工不同：<b><code>proto_ops</code> 回答「這個 address family 的 socket 怎麼操作」，<code>proto</code> 回答「這個傳輸協定怎麼做」</b>。<code>INDIRECT_CALL_2</code> 是一個最佳化：先比對指標是不是最常見的兩個函式，是的話直接呼叫，避開昂貴的間接跳躍。')
.p('看圖時從左上的 fd 和左下的封包各走一次，看兩條路在哪裡會合：')
.fig({ type: 'tree', id: 'meet', title: '從 fd 和從封包，都走到同一個 tcp_sock',
  alt: 'fd 經過 file 和 struct socket 走到 tcp_sock；封包經過 ehash 走到同一個 tcp_sock。socket 指向 inet_stream_ops，tcp_sock 指向 tcp_prot',
  width: 390, height: 330,
  legend: '箭頭是「找得到」的方向，省略反向的指標。ehash 是已建立連線的查詢表，在第 3 節。',
  items: {
    l1: { shape: 'text', x: 8, y: 16, label: '從系統呼叫來', size: 14, anchor: 'start' },
    fd: { shape: 'box', x: 34, y: 50, w: 52, h: 40, label: 'fd' },
    file: { shape: 'box', x: 130, y: 50, w: 84, h: 40, label: 'file' },
    so: { shape: 'box', x: 296, y: 50, w: 160, h: 48, label: 'struct socket', sub: '給 VFS 和 API 用', tone: 'accent' },
    ops: { shape: 'box', x: 83, y: 128, w: 150, h: 48, label: 'inet_stream_ops', sub: 'socket 怎麼操作' },
    sk: { shape: 'box', x: 296, y: 206, w: 160, h: 56, label: 'tcp_sock', sub: '序號、佇列、鎖', tone: 'ok' },
    prot: { shape: 'box', x: 73, y: 206, w: 130, h: 48, label: 'tcp_prot', sub: 'TCP 怎麼做' },
    l2: { shape: 'text', x: 8, y: 268, label: '從網路來', size: 14, anchor: 'start' },
    pkt: { shape: 'box', x: 42, y: 302, w: 68, h: 40, label: '封包' },
    eh: { shape: 'box', x: 180, y: 302, w: 100, h: 40, label: 'ehash' } },
  edges: { a: { from: 'fd', to: 'file' }, file_so: { from: 'file', to: 'so' }, so_ops: { from: 'so', to: 'ops', label: 'ops' }, so_sk: { from: 'so', to: 'sk', label: 'sk' }, sk_prot: { from: 'sk', to: 'prot', label: 'sk_prot' }, b: { from: 'pkt', to: 'eh' }, c: { from: 'eh', to: 'sk' } }, hot: [ 'sk' ] })
.p('從 fd 來要先經過 <code>struct socket</code>，從封包來不經過它。兩條路的終點是同一個 <code>tcp_sock</code>。')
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
.p('看圖時注意：四種指標都指向最上面，差別只在往下看多遠：')
.fig({ type: 'tree', id: 'nest', title: '一塊記憶體，四種指標都指向開頭',
  alt: '一個 tcp_sock 是一塊 2432 bytes 的記憶體，由上到下是 sock、inet_sock、inet_connection_sock、tcp_sock 各自加上的欄位',
  width: 390, height: 318,
  legend: '左邊是位移（bytes，B3 實測）。高度不按比例。每一層包含它上面的全部。',
  items: {
    p: { shape: 'text', x: 238, y: 16, label: '四種型別的指標都是這個位址', size: 14, tone: 'accent' },
    z: { shape: 'circle', x: 238, y: 38, r: 5, tone: 'accent' },
    o0: { shape: 'text', x: 6, y: 62, label: '0', size: 14, anchor: 'start' },
    a: { shape: 'box', x: 238, y: 88, w: 288, h: 52, label: 'struct sock', sub: '佇列、鎖、四元組、sk_prot', tone: 'accent' },
    o1: { shape: 'text', x: 6, y: 116, label: '776', size: 14, anchor: 'start' },
    b: { shape: 'box', x: 238, y: 144, w: 288, h: 52, label: '＋ inet_sock', sub: 'TTL、TOS、IP 選項', tone: 'plain' },
    o2: { shape: 'text', x: 6, y: 172, label: '1024', size: 14, anchor: 'start' },
    c: { shape: 'box', x: 238, y: 200, w: 288, h: 52, label: '＋ inet_connection_sock', sub: 'accept queue、擁塞控制', tone: 'plain' },
    o3: { shape: 'text', x: 6, y: 228, label: '1408', size: 14, anchor: 'start' },
    d: { shape: 'box', x: 238, y: 256, w: 288, h: 52, label: '＋ tcp_sock', sub: '序號、cwnd', tone: 'plain' },
    o4: { shape: 'text', x: 6, y: 284, label: '2432', size: 14, anchor: 'start' },
    e: { shape: 'text', x: 238, y: 302, label: '通用程式只看第一格，TCP 看全部', size: 13 } },
  edges: { q: { from: 'z', to: 'a' } }, hot: [ 'a' ] })
.p('所以這四層是一層包一層，不是四個分開的物件。')
.aside('<p>不是每條「連線」都要這 2432 bytes。交握做到一半的連線用 <code>tcp_request_sock</code>（320 bytes），關閉後等待中的用 <code>tcp_timewait_sock</code>（240 bytes）。三者開頭都是 <code>struct sock_common</code>，所以能放進同一張 hash table、用同一段比對程式。</p>', { kind: 'deep' })
.conclude('<b>手法：第一個欄位放基底結構，轉型零成本；大小由使用者宣告，配置由框架做。</b>',
  { proof: 'GDB 的 <code>sizeof</code>：<code>sock</code> 776、<code>inet_sock</code> 1024、<code>inet_connection_sock</code> 1408、<code>tcp_sock</code> 2432、<code>tcp_request_sock</code> 320、<code>tcp_timewait_sock</code> 240。', cite: ['include/linux/tcp.h', '/* inet_connection_sock has to be the first member of tcp_sock */'] })

.section('用四元組找到已建立的連線，而且不拿鎖', {
  goal: '收到一個 segment 時，用固定成本找到它的 <code>sock</code>，多個 CPU 同時查不互相擋。',
  problem: '查找在每個封包上都發生。一把全域鎖會讓多核變成單核。用 RCU 可以不拿鎖讀，但上一節說記憶體可能被立刻重用：你走到一半的節點，可能已經變成別的連線。' })
.p('已建立的連線放在 <code>ehash</code>。鍵是四元組，hash 加了一個秘密值（第一次 <code>listen()</code> 或 <code>connect()</code> 時隨機產生），遠端猜不出哪些連線會撞在同一個 bucket：', { cite: ['net/ipv4/inet_hashtables.c', 'net_get_random_sleepable_once(&inet_ehash_secret,'] })
.code({ file: 'net/ipv4/inet_hashtables.c', fn: 'struct sock *__inet_lookup_established(const struct net *net,', from: 'begin:', to: 'goto begin;', toNear: 569, focus: {
    walk: 'sk_nulls_for_each_rcu(sk, node, &head->chain) {',
    ref: 'if (unlikely(!refcount_inc_not_zero_acquire(&sk->sk_refcnt)))',
    again: 'if (unlikely(hlist_nulls_unhashed_lockless(&sk->sk_nulls_node) ||',
    nulls: 'if (get_nulls_value(node) != slot)' } })
.p('重用記憶體有三個風險，各有一道檢查。第一，物件可能正在釋放：<code>refcount_inc_not_zero</code> 只在 reference count 還不是 0 時加一。第二，拿到 reference 時它可能已經是別條連線：<b>加完之後再比對一次四元組</b>，不符就放掉重來（同樣的手法見 Ch12 第 2 回和 Ch13 第 1 回）。第三，節點可能被搬到另一條串列，走訪會跟著走到別的 bucket。這種串列的尾端不是 <code>NULL</code>，而是一個記著 bucket 編號的值（nulls marker）。尾端的編號不是自己出發的 bucket，就重查。')
.p('第三個風險最難想像。看讀者站著的 B 被搬走之後，它跟著走到哪裡：')
.fig({ type: 'anim', id: 'nulls', title: '尾端的號碼不對，就知道自己走錯串列',
  alt: '讀者在 3 號串列走到 B，B 的記憶體被重用、掛到 7 號串列。讀者跟著走到 7 號的尾端，發現號碼不是 3，從頭再查',
  width: 390, height: 286,
  legend: '節點是連線，B 和 B′ 是同一塊記憶體。程式碼節錄自 3 個函式，省略比 hash、加計數和再比一次。另一顆 CPU 改串列時拿著 spinlock。',
  code: { cite: 'net/ipv4/inet_hashtables.c',
    lines: [ '// 讀者', 'begin:', 'sk_nulls_for_each_rcu(sk, node, …) {', '    if (inet_match(…)) {', '        goto found;', '    }', '}', 'if (get_nulls_value(node) != slot)', '    goto begin;', '// 另一顆 CPU', '__sk_nulls_del_node_init_rcu(sk);', '__sk_nulls_add_node_rcu(sk, list);' ],
    src: [ [], null, 'sk_nulls_for_each_rcu(sk, node, &head->chain) {', 'if (likely(inet_match(net, sk, acookie, ports, dif, sdif))) {', null, null, null, null, null, [], null, null ] },
  items: {
    h3: { shape: 'box', x: 32, y: 34, w: 48, h: 40, label: '3 號' },
    A: { shape: 'box', x: 110, y: 34, w: 48, h: 40, label: 'A' },
    B: { shape: 'box', x: 184, y: 34, w: 48, h: 40, label: 'B', tone: 'warn' },
    C: { shape: 'box', x: 258, y: 34, w: 48, h: 40, label: 'C', tone: 'ok' },
    t3: { shape: 'box', x: 344, y: 34, w: 60, h: 40, label: '尾 3', tone: 'black' },
    R: { shape: 'box', x: 258, y: 146, w: 110, h: 40, label: '讀者找 C', tone: 'accent' },
    h7: { shape: 'box', x: 32, y: 252, w: 48, h: 40, label: '7 號' },
    D: { shape: 'box', x: 184, y: 252, w: 48, h: 40, label: 'D' },
    t7: { shape: 'box', x: 344, y: 252, w: 60, h: 40, label: '尾 7', tone: 'black' } },
  edges: { a: { from: 'h3', to: 'A' }, b: { from: 'A', to: 'B' }, c: { from: 'B', to: 'C' }, d: { from: 'C', to: 't3' }, ac: { from: 'A', to: 'C' }, e: { from: 'h7', to: 'D' }, f: { from: 'D', to: 't7' }, g: { from: 'h7', to: 'B' }, h: { from: 'B', to: 'D' }, rA: { from: 'R', to: 'A' }, rB: { from: 'R', to: 'B' }, rC: { from: 'R', to: 'C' }, rD: { from: 'R', to: 'D' }, r7: { from: 'R', to: 't7' } }, hidden: [ 'ac', 'g', 'h', 'rA', 'rC', 'rD', 'r7' ],
  steps: [
    { say: '讀者從 3 號串列出發找 C，現在站在 B。它沒有拿鎖。', line: 2, hot: [ 'R', 'rB' ] },
    { say: '另一顆 CPU 關掉 B 這條連線，把它從串列拿下。B 的 next 還留著，讀者照樣能往下走。', line: 10, set: { B: { y: 88, tone: 'mute' } }, show: [ 'ac' ], hide: [ 'b' ], hot: [ 'B', 'ac' ] },
    { say: 'B 被釋放，同一塊記憶體馬上配給新連線 B′，掛到 7 號最前面，next 改成指向 D。讀者還站在上面。', line: 11, set: { B: { x: 110, y: 252, label: 'B′', tone: 'warn' } }, hide: [ 'c', 'e' ], show: [ 'g', 'h' ], hot: [ 'B', 'g', 'h' ] },
    { say: '讀者照著 next 走，走到 D。它不知道自己已經換了串列。', line: 2, show: [ 'rD' ], hide: [ 'rB' ], hot: [ 'rD', 'D' ] },
    { say: '走到尾端。尾端記的是 7，讀者是從 3 出發的，號碼不同。', line: 7, show: [ 'r7' ], hide: [ 'rD' ], hot: [ 'r7', 't7' ] },
    { say: '所以「沒找到」不能算數，回到 3 號從頭查。', line: 8, show: [ 'rA' ], hide: [ 'r7' ], hot: [ 'rA', 'h3' ] },
    { say: '這次走到 C，找到了。', line: 4, show: [ 'rC' ], hide: [ 'rA' ], hot: [ 'rC', 'C' ] } ] })
.p('前兩道檢查守的是「找到的是不是它」，尾端的編號守的是「沒找到算不算數」。查到候選之後的兩道檢查是這樣：')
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
.p('綁定網卡的、純 IPv4 的、用 <code>SO_INCOMING_CPU</code> 指定為目前這顆 CPU 的，分數較高。最後一項要自己設定：listener 收到封包時，kernel 不會更新這個欄位，沒設定時是 -1。沿著串列走，碰到分數更高的就換成它。如果它在 reuseport 群組裡，就當場由群組用 hash（或掛上的 BPF 程式）挑一個，挑到就不再往後看。這就是多個 worker 各開一個 listener、由 kernel 分流的做法。', { cite: [['net/ipv4/inet_hashtables.c', 'result = inet_lookup_reuseport(net, sk, skb, doff,'], ['net/core/sock.c', 'reuseport_update_incoming_cpu(sk, val);'], ['net/ipv4/tcp_ipv4.c', 'sk_incoming_cpu_update(sk);']] })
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
.p('看圖時由左到右，看每件事發生時多配了什麼：')
.fig({ type: 'timeline', id: 'hs', title: '走到哪一步，才配哪一種物件',
  alt: '收到 SYN 時只配 320 bytes 的 request_sock；ACK 回來才配 2432 bytes 的 tcp_sock；accept 時才配 socket 和 file',
  width: 390, height: 290,
  legend: '時間和大小都不按比例，省略 listener。這裡畫的是 ACK 到了之後才呼叫 accept()。改用 SYN cookie 時，ACK 回來之前不留 request_sock。',
  items: {
    e1: { shape: 'text', x: 40, y: 18, label: 'SYN', size: 14 },
    e2: { shape: 'text', x: 186, y: 18, label: 'ACK', size: 14 },
    e3: { shape: 'text', x: 318, y: 18, label: 'accept()', size: 14 },
    v1: { shape: 'vline', x: 40, y: 132, h: 204 },
    v2: { shape: 'vline', x: 186, y: 132, h: 204 },
    v3: { shape: 'vline', x: 318, y: 132, h: 204 },
    n1: { shape: 'text', x: 46, y: 48, label: 'request_sock，320 B', size: 13, anchor: 'start' },
    a: { shape: 'bar', x: 42, y: 74, w: 142, h: 20, label: '在 ehash 裡', tone: 'accent' },
    a2: { shape: 'bar', x: 188, y: 74, w: 128, h: 20, label: '排隊等 accept', tone: 'plain' },
    n2: { shape: 'text', x: 192, y: 110, label: 'tcp_sock，2432 B', size: 13, anchor: 'start' },
    b: { shape: 'bar', x: 188, y: 150, w: 198, h: 52, label: '在 ehash 裡，已經能收資料', tone: 'ok' },
    n3: { shape: 'text', x: 353, y: 194, label: 'socket', size: 13 },
    c: { shape: 'bar', x: 320, y: 216, w: 66, h: 20, label: 'file、fd', tone: 'plain' },
    r1: { shape: 'text', x: 6, y: 254, label: '假的來源停在第一段，只花 320 bytes。', size: 14, anchor: 'start', tone: 'accent' },
    r2: { shape: 'text', x: 6, y: 278, label: 'accept() 沒有建立連線，只是領走它。', size: 14, anchor: 'start' } }, edges: {}, hot: [ 'a', 'b' ] })
.p('<code>request_sock</code> 在 ACK 之後還沒釋放。它離開 <code>ehash</code>，改當 accept queue 的節點，用 <code>req-&gt;sk</code> 指著 child。<code>accept()</code> 取走 child 時才放掉它。')
.p('<code>struct socket</code> 和 <code>file</code> 到 <code>accept()</code> 才配。在那之前，child 是一個沒有 fd 的 <code>sock</code>，但它<b>已經能收資料</b>。')
.code({ file: 'net/socket.c', fn: 'struct file *do_accept(struct file *file, struct proto_accept_arg *arg,', from: 'newsock = sock_alloc();', to: 'err = ops->accept(sock, newsock, arg);', focus: { a: 'newsock = sock_alloc();', b: 'newfile = sock_alloc_file(newsock, flags, sock->sk->sk_prot_creator->name);', c: 'err = ops->accept(sock, newsock, arg);' } })
.aside('<p>整條 SYN 處理路徑<b>不拿 listener 的 socket lock</b>。<code>tcp_v4_rcv()</code> 看到 <code>TCP_LISTEN</code> 就直接呼叫 <code>tcp_v4_do_rcv()</code>。同一個 listener 上的 SYN 可以在多個 CPU 並行處理。所以在這條路徑上改 listener 的欄位要用原子操作或另外的鎖。</p>', { kind: 'deep' })
.conclude('<b>手法：依生命週期分配物件大小，不信任的對端只能讓你花最小的那一種。</b>',
  { proof: '同一次交握在 GDB 依序看到：listener <code>state=10</code>、SYN-ACK 查到 <code>state=2</code>、ACK 查到 <code>state=12</code>。<code>tcp_request_sock</code> 是 320 bytes，<code>tcp_sock</code> 是 2432 bytes。' })

.verify('<p>跑 <code>verify/run.sh ch19-lookup-b3</code>。它開 B3，讓 <code>apps/ch19-lab/tcplab</code> 在 loopback 上建一條連線：</p><pre>ch19 sizeof socket=128 sock=776 inet_sock=1024\n    inet_connection_sock=1408 tcp_sock=2432\nch19 sizeof tcp_request_sock=320 tcp_timewait_sock=240\nch19 ehash_buckets=8192 lhash2_buckets=512\nch19 first tcp_v4_rcv in_serving_softirq=1\nch19 SYN listener state=10 prot=TCP\nch19 SYNACK ehash state=2\nch19 ACK ehash state=12 prot=TCP\nch19 sendmsg prot=TCP ops_is_inet_stream=1 file_private_is_socket=1</pre><p>從封包方向：三個 segment 分別查到 listener、client 的 socket、半開連線。從 fd 方向：<code>file-&gt;private_data</code> 是 <code>struct socket</code>，再到 <code>sk</code>。兩個方向走到同一種 <code>sock</code>。</p>')
.next('兩個方向都走得到同一個 <code>sock</code>，代表兩邊會同時改它：一邊是收封包的 softirq，一邊是呼叫系統呼叫的 thread。下一回看它們怎麼不打架。')
.emit();
