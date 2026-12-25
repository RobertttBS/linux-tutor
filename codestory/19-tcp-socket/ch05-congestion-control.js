'use strict';
const { P, r, series } = require('./lib');
const IN = 'net/ipv4/tcp_input.c';
const CONG = 'net/ipv4/tcp_cong.c';
// 圖的簡寫：文字、靠左文字、箭頭
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label) => T(x, y, label, { anchor: 'start' });
const E = (from, to) => ({ from, to });
// who：五段時間，各由誰改 cwnd
const wx = [6, 84, 162, 240, 300, 384];
const wrow = (k, y, ts) => Object.fromEntries(ts.map((t, i) => [k + i, { shape: 'bar', x: wx[i] + 1, y, w: wx[i + 1] - wx[i] - 2, h: 34, label: t, tone: t === 'kernel' ? 'warn' : 'accent' }]));
// prr：第 d 個 ACK 的位置；1 是換到一次送出。數字照 tcp_cwnd_reduction() 推算（prior_cwnd 20、ssthresh 14、掉 1 個）
const px = d => 62 + 20 * (d - 1);
const dots = (k, y, a) => Object.fromEntries(a.map((n, i) => [k + (i + 1), { shape: 'circle', x: px(i + 1), y, r: 7, tone: n ? 'ok' : 'mute' }]));
const nums = (k, y, o) => Object.fromEntries(Object.entries(o).map(([d, v]) => [k + d, T(px(+d), y, String(v), { size: 13 })]));
// early：左邊的事、右邊的私有區
const ev = (y, label, sub, tone = 'plain') => ({ shape: 'box', x: 118, y, w: 220, h: 48, label, sub, tone });
const pv = (y, label, tone = 'plain') => ({ shape: 'box', x: 320, y, w: 128, h: 44, label, tone });

P.chapter({ series, n: 5 })

.recall('上回說到：<code>tcp_write_xmit()</code> 的其中一關是 <code>in_flight &lt; snd_cwnd</code>。<code>snd_cwnd</code> 是送端自己對網路容量的估計。怎麼估，是擁塞控制。')

.section('讓演算法只需要填幾個函式', {
  goal: '新的擁塞控制不用改 TCP 本體，註冊一張函式表就能用。',
  problem: 'Reno、CUBIC、BBR、DCTCP 想法差很多，而且研究一直在出新的。寫死在 TCP 裡，每加一種就要動共用的主流程。' })
.p('介面是 <code>struct tcp_congestion_ops</code>。開頭的註解寫明兩種接法，擇一：')
.code({ file: 'include/net/tcp.h', fn: 'struct tcp_congestion_ops {', from: '/* A congestion control (CC) must provide one of either:', to: 'u32 (*ssthresh)(struct sock *sk);', title: 'struct tcp_congestion_ops（節錄）', focus: { a: { has: 'void (*cong_avoid)(struct sock *sk, u32 ack, u32 acked);', refs: ['o-a'] }, b: { has: 'void (*cong_control)(struct sock *sk, u32 ack, int flag, const struct rate_sample *rs);', refs: ['o-b'] }, th: 'u32 (*ssthresh)(struct sock *sk);' } })
.p('註冊時檢查的最低要求很短：')
.code({ file: CONG, fn: 'int tcp_validate_congestion_control(struct tcp_congestion_ops *ca)', focus: { req: 'if (!ca->ssthresh || !ca->undo_cwnd ||', one: '!(ca->cong_avoid || ca->cong_control)) {' } })
.p('<code>ssthresh</code> 回答「丟包了，門檻降到多少」。<code>undo_cwnd</code> 回答「剛才是誤判，cwnd 還原成多少」。再加 <code>cong_avoid</code> 或 <code>cong_control</code> 其中一個。其他欄位（<code>init</code>、<code>set_state</code>、<code>pkts_acked</code>…）都是選用。')
.fig({ type: 'table', id: 'ops', title: 'B3 裡註冊的四個', cols: ['名稱', '<span data-ref="o-a">cong_avoid</span>', '<span data-ref="o-b">cong_control</span>'], rows: [
    { id: 'o-a', cells: ['<code>reno</code>、<code>cubic</code>、<code>dctcp</code>', '有', '無'] },
    { id: 'o-b', cells: ['<code>bbr</code>', '無', '有'] } ] })
.conclude('<b>手法：介面只要求「少數必填＋其他選填」，讓簡單的實作能很短。</b>',
  { proof: 'GDB 走訪 <code>tcp_cong_list</code>：<code>reno/cubic/dctcp</code> 只有 <code>cong_avoid</code>，<code>bbr</code> 只有 <code>cong_control</code>。', cite: [CONG, 'struct tcp_congestion_ops tcp_reno = {'] })

.section('讓 kernel 決定什麼時候問、問什麼', {
  goal: '兩種接法在同一個呼叫點分流。',
  problem: '送端對每個 ACK 都要更新狀態：是不是丟包了、現在在恢復中嗎、cwnd 該長還是該縮。這些和演算法無關的部分，不該每個 module 各寫一份。' })
.p('<code>tcp_ack()</code> 處理完 SACK、清完重傳樹、更新遺失標記之後，算出這次的 <code>rate_sample</code>（這段時間送達幾個、花多久、RTT 多少），交給分派函式：')
.code({ file: IN, fn: 'static void tcp_cong_control(struct sock *sk, u32 ack, u32 acked_sacked,', focus: { cc: 'icsk->icsk_ca_ops->cong_control(sk, ack, flag, rs);', red: 'tcp_cwnd_reduction(sk, acked_sacked, rs->losses, flag);', av: 'tcp_cong_avoid(sk, ack, acked_sacked);', pace: 'tcp_update_pacing_rate(sk);' } })
.p('有 <code>cong_control</code> 的 module 拿走這一步，然後直接返回。沒有的 module 由 kernel 分兩種情況：在 recovery 或 CWR 中，kernel 用 PRR（proportional rate reduction）慢慢把 cwnd 降下來；否則呼叫 <code>cong_avoid</code> 讓它長。<code>cong_avoid</code> 型 module 丟包時的減窗由 kernel 做，module 只用 <code>ssthresh</code> 給目標。但 <code>cong_avoid</code> 裡也可以自己減：Vegas 量到佇列堆積時就把 cwnd 減 1。', { cite: ['net/ipv4/tcp_vegas.c', 'tcp_snd_cwnd_set(tp, tcp_snd_cwnd(tp) - 1);'] })
.p('同一個 <code>cwnd</code>，平常、丟包恢復、逾時（RTO）這三種時候各由誰改？比較兩列的「丟包恢復」：')
.fig({ type: 'timeline', id: 'who', title: '每一段時間，cwnd 由誰改',
  alt: '傳統 module 平常自己改 cwnd，丟包恢復和逾時由 kernel 改。BBR 只有逾時那一刻由 kernel 改，其他時段都由 module 改',
  width: 390, height: 190, legend: '由左到右是時間，不按比例。省略 MTU probing、閒置後重設和誤判後還原。',
  items: { h0: T(45, 18, '平常'), h1: T(123, 18, '丟包恢復'), h2: T(201, 18, '平常'), h3: T(270, 18, '逾時'), h4: T(342, 18, '平常'),
    t1: L(6, 50, 'CUBIC、Reno（cong_avoid）'), ...wrow('a', 80, ['module', 'kernel', 'module', 'kernel', 'module']),
    t2: L(6, 130, 'BBR（cong_control）'), ...wrow('b', 160, ['module', 'module', 'module', 'kernel', 'module']) },
  edges: {} })
.p('傳統 module 在丟包恢復時把 cwnd 交給 kernel，BBR 不交，只有逾時那一刻例外（完整清單見第 4 節的表）。進入恢復時，兩種都會被問一次 <code>ssthresh</code>。平常那幾格，有資料在途時，BBR 每個有效的 ACK（不是過期的）都被叫，傳統 module 要 kernel 判斷「可以長」才被叫。')
.p('丟包恢復時，kernel 怎麼把 cwnd 從 20 降到 14？看灰色的位置：')
.fig({ type: 'timeline', id: 'prr', title: '每來 10 個只放 7 個，不會突然停住',
  alt: '假設一次砍到 14，第一個 ACK 換到重傳之後，連續五個 ACK 都不能送。PRR 把不能送的 ACK 分散開，cwnd 從 20 慢慢降到 14',
  width: 390, height: 210, legend: '推算：cwnd 20，目標 14，掉 1 個，資料足夠，每個 ACK 多確認 1 個，第一個就進入恢復。綠色是這個 ACK 換到一次送出，灰色是不能送。第 1 個一定送，那是重傳；最後連兩個灰，是因為在途已降到 14，只能補到 14。',
  items: { l0: L(4, 20, '第幾個'), ...nums('x', 20, { 1: 1, 4: 4, 7: 7, 10: 10, 13: 13, 16: 16 }),
    t1: L(4, 54, '假設：一次砍到 14'), n1: L(4, 82, 'ACK'), ...dots('a', 82, [1, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]),
    t2: L(4, 126, 'PRR：分散開來'), n2: L(4, 154, 'ACK'), ...dots('b', 154, [1, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 1, 0, 0, 1]),
    n3: L(4, 190, 'cwnd'), ...nums('c', 190, { 1: 19, 4: 18, 7: 17, 10: 16, 14: 15, 15: 14 }) },
  edges: {} })
.p('兩種做法的 cwnd 最後都是 14。一次砍會連停 5 個 ACK，PRR 把它們分散開，最多連停 2 個。')
.aside('<p>「可以長」的條件在 <code>tcp_may_raise_cwnd()</code>：平常要有資料被累積確認。偵測到的重排程度大於 sysctl <code>tcp_reordering</code> 時，任何有進展的 ACK 都算。丟包偵測和恢復狀態機（<code>tcp_fastretrans_alert()</code>、RACK）在 kernel 裡，兩種 module 共用。</p>', { kind: 'deep' })
.conclude('<b>手法：把「何時」放在框架，把「多少」放在 module。</b>',
  { proof: 'GDB：CUBIC 的 backtrace 是 <code>cubictcp_cong_avoid ← tcp_cong_avoid ← tcp_cong_control ← tcp_ack</code>；BBR 是 <code>bbr_main ← tcp_cong_control ← tcp_ack</code>。' })

.section('看 CUBIC 怎麼只回答一個問題', {
  goal: '知道最常用的預設演算法實際做的事只有：丟包時記下高點，之後沿三次曲線長回去。',
  problem: 'Reno 每個 RTT 只加一個封包。在大頻寬、長延遲的路徑上，掉一次包要很久才爬得回來。' })
.p('預設是 <code>cubic</code>（Kconfig 的 <code>DEFAULT_TCP_CONG</code>）。丟包時 <code>ssthresh</code> 回傳：', { cite: ['net/ipv4/Kconfig', 'default "cubic"', 754] })
.code({ file: 'net/ipv4/tcp_cubic.c', fn: '__bpf_kfunc static u32 cubictcp_recalc_ssthresh(struct sock *sk)', focus: { e: 'ca->epoch_start = 0;', fc: 'ca->last_max_cwnd = (tcp_snd_cwnd(tp) * (BICTCP_BETA_SCALE + beta))', m: 'ca->last_max_cwnd = tcp_snd_cwnd(tp);', r: 'return max((tcp_snd_cwnd(tp) * beta) / BICTCP_BETA_SCALE, 2U);' } })
.p('記下當時的 cwnd（<code>last_max_cwnd</code>），門檻設成約 0.7 倍（<code>beta=717/1024</code>，Reno 是 0.5）。長回去時：')
.code({ file: 'net/ipv4/tcp_cubic.c', fn: '__bpf_kfunc static void cubictcp_cong_avoid(struct sock *sk, u32 ack, u32 acked)', focus: { lim: 'if (!tcp_is_cwnd_limited(sk))', ss: 'acked = tcp_slow_start(tp, acked);', up: 'bictcp_update(ca, tcp_snd_cwnd(tp), acked);', ai: 'tcp_cong_avoid_ai(tp, ca->cnt, acked);' } })
.p('第一行很重要：<b>app 沒有用滿 cwnd 時不長</b>，否則閒著的連線會累積一個沒驗證過的大視窗。<code>ssthresh</code> 以下是慢啟動。以上，<code>bictcp_update()</code> 算出「每確認幾個封包加 1」（<code>cnt</code>），三次曲線讓它遠離高點時快、接近高點時慢。<code>tcp_cong_avoid_ai()</code> 累積 ACK 數，湊滿 <code>cnt</code> 就加 1。')
.fig({ type: 'svg', id: 'cubic', title: 'cwnd 在丟包之後的走法（示意）', svg: '<svg viewBox="0 0 520 190" role="img" aria-label="CUBIC 與 Reno 的視窗曲線示意"><line x1="40" y1="160" x2="500" y2="160" stroke="var(--line)"/><line x1="40" y1="20" x2="40" y2="160" stroke="var(--line)"/><line x1="40" y1="50" x2="500" y2="50" stroke="var(--mute)" stroke-dasharray="4 4"/><text x="46" y="44" font-size="13" fill="var(--ink)">last_max_cwnd</text><path d="M60 100 C 130 52, 190 50, 260 50 C 330 50, 390 48, 470 24" fill="none" stroke="var(--accent)" stroke-width="2.5"/><path d="M60 115 L 470 45" fill="none" stroke="var(--mute)" stroke-width="2"/><text x="240" y="124" font-size="13" fill="var(--accent)">CUBIC：先快、停住、再探</text><text x="240" y="148" font-size="13" fill="var(--ink)">Reno：固定斜率</text><text x="380" y="180" font-size="13" fill="var(--ink)">時間</text><text x="14" y="26" font-size="13" fill="var(--ink)">cwnd</text></svg>', caption: '曲線只是形狀，不是量測值。' })
.aside('<p>CUBIC 在短 RTT 上可能比 Reno 慢，所以 <code>bictcp_update()</code> 另外估一個「Reno 會有多大」，取比較積極的那個（TCP friendly）。慢啟動的提早結束（HyStart）掛在 <code>pkts_acked</code> 和 <code>cong_avoid</code> 路徑上，這裡略過。</p>', { kind: 'deep' })
.conclude('<b>手法：用固定點整數做三次函數，因為一般的 kernel 程式碼不用浮點。</b>',
  { proof: 'GDB 第一次進 <code>cubictcp_cong_avoid</code>：<code>cwnd=10</code>、<code>ssthresh</code> 是無限大，所以走慢啟動。lab 在 20 ms、1% 丟包時，cubic 結束時 <code>cwnd</code> 只有 8～15。', cite: ['net/ipv4/tcp_cubic.c', 'static int beta __read_mostly = 717;'] })

.section('看 BBR 怎麼接手視窗和速率', {
  goal: '知道 <code>cong_control</code> 型的 module 拿走了什麼、沒拿走什麼。',
  problem: 'BBR 不以丟包為訊號。它量瓶頸頻寬和最小 RTT，直接決定送出速率。「丟包就把 cwnd 減半」的 kernel 邏輯會和它打架。' })
.code({ file: 'net/ipv4/tcp_bbr.c', fn: '__bpf_kfunc static void bbr_main(struct sock *sk, u32 ack, int flag, const struct rate_sample *rs)', focus: { m: 'bbr_update_model(sk, rs);', bw: 'bw = bbr_bw(sk);', p: 'bbr_set_pacing_rate(sk, bw, bbr->pacing_gain);', c: 'bbr_set_cwnd(sk, rs, rs->acked_sacked, bw, bbr->cwnd_gain);' } })
.p('有資料在途時，每個有效的 ACK：更新模型，設 pacing 速率（主要旋鈕），再設 cwnd（上限，約 <code>cwnd_gain × 頻寬 × min_rtt</code>）。有 <code>cong_control</code> 的 module 自己決定 cwnd 和速率，所以 kernel 不再做下表前五件事；後三件照做：')
.fig({ type: 'table', id: 'skip', title: '有 cong_control 時，kernel 的差別', cols: ['kernel 動作', '傳統 module', 'cong_control'], rows: [
    { cells: ['PRR 減窗', '做', '不做'] },
    { cells: ['恢復結束時把 cwnd 設成 ssthresh', '做', '不做'] },
    { cells: ['閒置後重設 cwnd', '做（sysctl 開著時）', '不做'] },
    { cells: ['app 限制時縮 cwnd', '做（<code>slow_start_after_idle</code> 開著時）', '不做'] },
    { cells: ['用 <code>tcp_update_pacing_rate()</code> 算速率', '做', '不做'] },
    { cells: ['進入恢復時呼叫 <code>ssthresh</code>', '呼叫', '也呼叫'] },
    { cells: ['RTO 時把 cwnd 設成「在途＋1」', '做', '<b>也做</b>'] },
    { cells: ['MTU probing 調整 cwnd', '做', '<b>也做</b>'] } ] })
.code({ file: IN, fn: 'static inline void tcp_end_cwnd_reduction(struct sock *sk)', focus: { cc: 'if (inet_csk(sk)->icsk_ca_ops->cong_control)' } })
.p('所以「接手全部行為」有例外：<b>RTO 時 <code>tcp_enter_loss()</code> 仍直接改 cwnd</b>，MTU probing（sysctl <code>tcp_mtu_probing</code> 開著時）送探測、成功、失敗時也會改。BBR 用 <code>set_state</code> 得知進了 Loss，之後在 <code>bbr_set_cwnd()</code> 恢復。', { cite: [[IN, 'tcp_snd_cwnd_set(tp, tcp_packets_in_flight(tp) + 1);'], ['net/ipv4/tcp_output.c', 'tcp_snd_cwnd_set(tp, tcp_snd_cwnd(tp) - 1);'], [IN, 'tcp_snd_cwnd_set(tp, max_t(u32, 1U, val));'], [IN, 'WRITE_ONCE(tp->snd_ssthresh, inet_csk(sk)->icsk_ca_ops->ssthresh(sk));'], ['net/ipv4/tcp_output.c', '!ca_ops->cong_control)'], ['include/net/tcp.h', 'tp->packets_out || ca_ops->cong_control)']] })
.aside('<p><code>bbr_ssthresh()</code> 只是存下目前的 cwnd，回傳原本的 <code>snd_ssthresh</code>。BBR 在 <code>init</code> 把 <code>sk_pacing_status</code> 從 <code>NONE</code> 改成 <code>NEEDED</code>，沒有 <code>fq</code> qdisc 時就用第 4 回的內部 pacing 計時器。原始碼的註解建議搭配 <code>fq</code>。</p>', { kind: 'deep', })
.conclude('<b>手法：給「想全部自己來」的使用者一個單一入口，框架只保留安全底線。</b>',
  { proof: 'lab 在 20 ms、1% 丟包時，bbr 傳 4 MiB 用 0.58～0.71 秒（reno 6.3～11.7、cubic 5.9～9.6，兩者快慢不固定），結束時 cwnd 仍上千。QEMU 的秒數只比相對大小。', cite: ['net/ipv4/tcp_bbr.c', 'bbr_main,'] })

.section('讓每條連線各自記狀態，而且能換演算法', {
  goal: 'module 的狀態跟著 socket 走，不另外配置；app 和管理者能選演算法。',
  problem: 'module 需要記每條連線的高點、時間戳、估計值。每條連線另外配一塊記憶體，多一次配置和失敗路徑。' })
.p('<code>inet_connection_sock</code> 尾端保留 104 bytes（<code>icsk_ca_priv</code>），module 用 <code>inet_csk_ca(sk)</code> 轉型使用。cubic 的 <code>bictcp</code> 用 60 bytes，dctcp 用 36，BBR 剛好用滿 104。大小在編譯期檢查：')
.code({ file: 'net/ipv4/tcp_bbr.c', fn: 'static int __init bbr_register(void)', focus: { b: 'BUILD_BUG_ON(sizeof(struct bbr) > ICSK_CA_PRIV_SIZE);' } })
.p('生命週期分兩步。建立 socket 時 <code>tcp_assign_congestion_control()</code> 選定 module 並把私有區清 0。連線建立後，<code>tcp_init_transfer()</code> 才呼叫 <code>init</code>。')
.code({ file: CONG, fn: 'void tcp_assign_congestion_control(struct sock *sk)', focus: { ca: 'ca = rcu_dereference(net->ipv4.tcp_congestion_control);', fb: 'ca = &tcp_reno;', z: 'memset(icsk->icsk_ca_priv, 0, sizeof(icsk->icsk_ca_priv));' } })
.p('<b>有一個寫 module 的人容易踩的順序：<code>cong_control</code> 可能在 <code>init</code> 之前就被呼叫。</b>主動連線端處理 SYN-ACK 時，<code>tcp_ack()</code> 在 <code>tcp_finish_connect()</code> 之前。callback 必須能接受全 0 的私有區。', { cite: [[IN, 'tcp_ack(sk, skb, FLAG_SLOWPATH);'], [IN, 'tcp_finish_connect(sk, skb);']] })
.p('下圖左邊是發生的事，右邊是當時私有區的內容，看第 2 格：')
.fig({ type: 'tree', id: 'early', title: '主動連線時，cong_control 比 init 早到',
  alt: '建立 socket 時私有區清成 0。收到 SYN-ACK 時先呼叫 cong_control，私有區還是 0，之後才呼叫 init 填好初始值',
  width: 390, height: 318, legend: '由上往下是時間。第 2、3 格處理的是同一個 SYN-ACK。',
  items: { h1: T(118, 16, '發生的事'), h2: T(320, 16, 'module 的私有區'),
    a: ev(58, '建立 socket', '選 module，清私有區'), b: ev(134, '收到 SYN-ACK', '第一次叫 cong_control', 'warn'), c: ev(210, '連線建立', '叫 init', 'ok'), d: ev(286, '之後的 ACK', '再叫 cong_control'),
    p1: pv(58, '全部是 0'), p2: pv(134, '還是 0', 'warn'), p3: pv(210, '填好初始值', 'ok'), p4: pv(286, '正常使用') },
  edges: { ab: E('a', 'b'), bc: E('b', 'c'), cd: E('c', 'd'), e1: E('a', 'p1'), e2: E('b', 'p2'), e3: E('c', 'p3'), e4: E('d', 'p4') }, hot: ['b', 'p2'] })
.p('所以 <code>cong_control</code> 不能假設 <code>init</code> 已經填好任何欄位。')
.p('選擇的順序：路由上指定的、<code>setsockopt(TCP_CONGESTION)</code> 指定的、網路 namespace 的預設（sysctl <code>net.ipv4.tcp_congestion_control</code>）。沒有 <code>CAP_NET_ADMIN</code> 的 process 只能選標了 <code>TCP_CONG_NON_RESTRICTED</code> 的。', { cite: [['net/ipv4/tcp_minisocks.c', 'if (!ca_got_dst &&'], [CONG, 'else if (!((ca->flags & TCP_CONG_NON_RESTRICTED) || cap_net_admin))']] })
.conclude('<b>手法：在宿主物件裡預留固定大小的私有區，用 <code>BUILD_BUG_ON</code> 守住。</b>',
  { proof: 'GDB：<code>ca_priv=104 bictcp=60 bbr=104 dctcp=36</code>。第一次 <code>bbr_main</code> 時 <code>pacing_status=0</code>（<code>init</code> 還沒跑），下一次是 1。' })

.section('讓擁塞控制不用重編 kernel 就能換', {
  goal: '用一支 BPF 程式實作 <code>tcp_congestion_ops</code>，載入後像內建 module 一樣被選用。',
  problem: '改演算法要重編、重開機，實驗很慢。kernel module 寫錯會當機。' })
.p('BPF 的 <code>struct_ops</code> 讓一組 BPF 程式填進 kernel 的函式表。TCP 這邊的接點很薄：')
.code({ file: 'net/ipv4/bpf_tcp_ca.c', fn: 'static struct bpf_struct_ops bpf_tcp_congestion_ops = {', from: 'static struct bpf_struct_ops bpf_tcp_congestion_ops = {', to: '.cfi_stubs = &__bpf_ops_tcp_congestion_ops,', title: 'bpf_tcp_congestion_ops（節錄）', focus: { v: '.verifier_ops = &bpf_tcp_ca_verifier_ops,', reg: '.reg = bpf_tcp_ca_reg,', up: '.update = bpf_tcp_ca_update,', val: '.validate = bpf_tcp_ca_validate,' } })
.p('<code>reg</code> 就是 <code>tcp_register_congestion_control()</code>，和內建 module 走同一個註冊、同一個最低要求檢查。安全靠 verifier：它只放行寫入 <code>tcp_sock</code> 的特定欄位（<code>snd_cwnd</code>、<code>snd_ssthresh</code>、<code>sk_pacing_rate</code>、私有區等），可呼叫的 kernel 函式也是白名單（<code>tcp_slow_start</code>、<code>tcp_cong_avoid_ai</code>…）。', { cite: [['net/ipv4/bpf_tcp_ca.c', 'case offsetof(struct tcp_sock, snd_cwnd):'], ['net/ipv4/bpf_tcp_ca.c', 'BTF_ID_FLAGS(func, tcp_slow_start)']] })
.aside('<p>替換演算法用 <code>update</code>：先把新的加進串列，再拿掉舊的，最後 <code>synchronize_rcu()</code>。已經建立的連線仍指著舊的那張表，靠 module reference 撐住。卸載時 struct_ops 要等 RCU tasks 寬限期，因為 CPU 可能正在 trampoline 裡。本章沒有實際載入 BPF 擁塞控制：VM 沒有編 BPF 物件的工具鏈。範例在 <code>tools/testing/selftests/bpf/progs/bpf_cubic.c</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：把既有的 ops 介面開放給沙箱程式，重用同一套註冊與檢查。</b>',
  { proof: '未確認：需要 clang 和 <code>bpftool struct_ops register</code>，載入 <code>bpf_cubic.c</code> 後看 <code>sysctl net.ipv4.tcp_available_congestion_control</code>。', cite: ['net/ipv4/bpf_tcp_ca.c', 'return tcp_register_congestion_control(kdata);'] })

.verify('<p>跑 <code>verify/run.sh ch19-cc-b3</code>：</p><pre>ch19 ca reno   cong_avoid=1 cong_control=0\nch19 ca bbr    cong_avoid=0 cong_control=1\nch19 ca cubic  cong_avoid=1 cong_control=0\nch19 ca dctcp  cong_avoid=1 cong_control=0\nch19 ca_priv=104 bictcp=60 bbr=104 dctcp=36\nch19 cubic first cong_avoid cwnd=10 ssthresh=2147483647\nch19 cubic bt cubictcp_cong_avoid &lt;- tcp_cong_avoid &lt;-\n    tcp_cong_control &lt;- tcp_ack\nch19 bbr_main pacing_status=0\nch19 bbr bt bbr_main &lt;- tcp_cong_control &lt;- tcp_ack &lt;-\n    tcp_rcv_synsent_state_process\nch19 bbr_main(2nd) pacing_status=1</pre><p>兩種接法走同一個分派點。倒數第二行是 <code>init</code> 之前就被呼叫的證據。</p>')
.next('送得快的連線會堆出很多緩衝。下一回看十萬條連線一起堆時，誰先被限制。')
.emit();
