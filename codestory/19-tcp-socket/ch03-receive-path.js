'use strict';
const { P, r, series } = require('./lib');
const IN = 'net/ipv4/tcp_input.c';

// 圖
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const bar = (x1, x2, y, label, tone) => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, label, tone });
const V = (x, y, h) => ({ shape: 'vline', x, y, h });
const cx = [122, 184, 244, 306, 361], cw = [54, 58, 52, 52, 48];
const cells = (k, y, vals, tone) => Object.fromEntries(vals.map((v, i) => [`${k}${i}`, B(cx[i], y, cw[i], 34, v, { tone: tone(i) })]));
const row = (k, y, name, vals, bad, res) => ({ ['n' + k]: L(4, y, name, { size: 13 }), ...cells(k, y, vals, i => i === bad ? 'warn' : 'plain'), ['r' + k]: L(4, y + 34, res, { tone: bad < 0 ? 'ok' : 'warn' }) });
const sx = i => 104 + 50 * (i - 1);
const seg = (i, y, tone) => B(sx(i), y, 44, 38, String(i), { tone });
const pred = { type: 'tree', id: 'pred', title: '三件事疊成一個值，一次比完',
  alt: '標頭長度、旗標、視窗合成一個 32 位元值，和預先算好的 pred_flags 比一次，再比序號和 ACK。多了 FIN 或序號跳號就走慢速路徑。pred_flags 是 0 時一定比不中',
  width: 390, height: 400, legend: '數字是舉例。PSH 旗標和保留位元不比。只畫 if 的三個條件，之後的檢查在上面的正文。',
  items: { wd: B(183, 62, 184, 96), hw: T(183, 28, 'pred_flags，32 位元', { tone: 'accent' }),
    ...Object.fromEntries(['標頭長', '旗標', '視窗', '序號', 'ACK 號'].map((s, i) => ['h' + i, T(cx[i], 52, s, { size: 13 })])),
    np: L(4, 84, '期待的值', { size: 13 }), ...cells('p', 84, ['32', 'ACK', '501', '1000', '範圍'], () => 'accent'),
    ...row('a', 144, '正常', ['32', 'ACK', '501', '1000', '內'], -1, '全中：走快速路徑'),
    ...row('b', 214, '結束連線', ['32', '＋FIN', '501', '1000', '內'], 1, '旗標不同：走慢速路徑'),
    ...row('c', 284, '前面掉一個', ['32', 'ACK', '501', '2448', '內'], 3, '序號不是 rcv_nxt：走慢速路徑'),
    x1: L(4, 356, '例如有亂序資料或接收視窗是 0：pred_flags 設成 0。'), x2: L(4, 382, '沒有封包會是 0，所以全部走慢速路徑。') },
  edges: {}, hot: ['b1', 'c3'] };
const seq = { type: 'tree', id: 'seq', title: '讀到哪、ACK 到哪，是兩件事',
  alt: '同一條序號軸分兩列。上列是 app 讀走了、receive queue、還可以收；下列是已經 ACK、還沒 ACK。copied_seq 和 rcv_wup 各自前進',
  width: 390, height: 210, legend: '右邊的序號比較大，寬度是示意，沒畫亂序的資料。rcv_wup 也可能在 copied_seq 左邊。rcv_wup + rcv_wnd 是上次 ACK 時通告的視窗右緣。',
  items: { vc: V(116, 94, 100), vw: V(182, 114, 140), vn: V(246, 94, 100), ve: V(384, 94, 100),
    c: T(116, 34, 'copied_seq', { size: 13 }), n: T(246, 34, 'rcv_nxt', { size: 13 }), e: T(318, 14, 'rcv_wup + rcv_wnd', { size: 13 }), w: T(182, 194, 'rcv_wup', { size: 13 }),
    a1: bar(6, 114, 68, 'app 讀走了', 'mute'), a2: bar(118, 244, 68, 'receive queue', 'accent'), a3: bar(248, 382, 68, '還可以收', 'plain'),
    b1: bar(6, 180, 122, '已經 ACK', 'ok'), b2: bar(184, 244, 122, '還沒', 'warn') },
  edges: {}, hot: ['a2', 'b2'] };
const at = i => ({ nx: { x: sx(i) }, nl: { x: sx(i) + 18 } });
const ofo = { type: 'anim', id: 'ofo', title: '補上一個洞，只接到下一個洞為止',
  alt: '動畫：1 已收好，3、4、6 先放進亂序樹。2 補上後，3、4 依序接回 receive queue；6 前面還缺 5，所以留在樹裡',
  width: 390, height: 252, legend: '一格是一個 segment，橫向是序號；相鄰的資料實際上可能併成一個 skb。程式碼只節錄補洞之後跑的 tcp_ofo_queue()，其他步驟沒有重點行。省略重疊、合併和 FIN 的處理。',
  code: { cite: 'net/ipv4/tcp_input.c', lines: ['p = rb_first(&tp->out_of_order_queue);', 'while (p) {', '  skb = rb_to_skb(p);', '  if (after(…->seq, tp->rcv_nxt))', '    break;', '  p = rb_next(p);', '  rb_erase(&skb->rbnode, …);', '  tcp_rcv_nxt_update(tp, …->end_seq);', '  if (!eaten)  /* 沒併進尾端 */', '    tcp_add_receive_queue(sk, skb);', '}'],
    src: [null, null, null, 'if (after(TCP_SKB_CB(skb)->seq, tp->rcv_nxt))', null, null, 'rb_erase(&skb->rbnode, &tp->out_of_order_queue);', 'tcp_rcv_nxt_update(tp, TCP_SKB_CB(skb)->end_seq);', 'if (!eaten)', null, null] },
  items: { ...Object.fromEntries([1, 2, 3, 4, 5, 6].map(i => ['x' + i, T(sx(i), 14, String(i), { size: 13 })])),
    f1: B(195, 56, 382, 56), l1: L(8, 47, 'receive', { size: 13 }), l1b: L(8, 65, 'queue', { size: 13 }), f2: B(195, 146, 382, 56), l2: L(8, 146, '亂序樹', { size: 13 }),
    s1: seg(1, 56, 'ok'), s2: seg(2, 56, 'ok'), s3: seg(3, 146, 'accent'), s4: seg(4, 146, 'accent'), s6: seg(6, 146, 'accent'),
    nx: { shape: 'circle', x: sx(2), y: 101, r: 7, tone: 'black' }, nl: L(sx(2) + 18, 101, 'rcv_nxt', { size: 13 }),
    a: L(8, 202, '最近回給對端：ACK 到 2 之前'), k: L(8, 230, 'SACK：無') },
  edges: {}, hidden: ['s2', 's3', 's4', 's6'],
  steps: [
    { say: '1 已經收好，正在等 2。2 掉了，3 先到：放進亂序樹，rcv_nxt 不動，用 SACK 說「3 我有了」。', set: { k: { label: 'SACK：3　' } }, show: ['s3'], hot: ['s3', 'k'] },
    { say: '4 到了，剛好接在樹裡最後一個的後面。看一眼最後一個就知道位置，不用走樹。', set: { k: { label: 'SACK：3–4　' } }, show: ['s4'], hot: ['s4', 'k'] },
    { say: '5 也掉了，6 先到，同樣放進樹。現在有兩個洞：2 和 5。SACK 把最新到的排前面。', set: { k: { label: 'SACK：6、3–4　' } }, show: ['s6'], hot: ['s6', 'k'] },
    { say: '2 補上了。它正是下一個該收的，直接排進 receive queue，rcv_nxt 到 3。', set: at(3), show: ['s2'], hot: ['s2', 'nx'] },
    { say: '接著看樹裡序號最小的。3 接得上，搬進 receive queue，rcv_nxt 到 4。', line: 9, set: { s3: { y: 56, tone: 'ok' }, ...at(4) }, hot: ['s3', 'nx'] },
    { say: '再看一次最小的。4 也接得上，搬過去，rcv_nxt 到 5。', line: 9, set: { s4: { y: 56, tone: 'ok' }, ...at(5) }, hot: ['s4', 'nx'] },
    { say: '剩下 6，但 rcv_nxt 是 5。中間還有洞，迴圈停下來，6 留在樹裡。', line: 4, hot: ['s6', 'nx'] },
    { say: '回一個 ACK：5 之前都連續收到了，後面還有 6。對端看得出只缺 5。', set: { a: { label: '最近回給對端：ACK 到 5 之前' }, k: { label: 'SACK：6　' } }, hot: ['a', 'k'] } ] };

P.chapter({ series, n: 3 })

.recall('上回說到：segment 找到 socket 之後，socket 沒人持有就直接進 <code>tcp_v4_do_rcv()</code>，有人持有就先進 backlog、稍後處理。兩條路最後都呼叫同一批函式，而且都在「只有自己能改這個 socket」的前提下。')

.section('讓「下一個該到的封包」只做一次比對', {
  goal: '連線順利時，大部分封包只走很短的一段程式。',
  problem: '接收端要檢查旗標、序號、視窗、timestamp、ACK、亂序、緊急資料。大量傳輸時，絕大多數封包的答案都一樣：「是下一個、沒有意外」。每個封包都跑完整套檢查太浪費。' })
.p('<code>ESTABLISHED</code> 狀態的封包進 <code>tcp_rcv_established()</code>。它先做 <b>header prediction</b>：kernel 事先把「下一個正常封包的 header 第 4 個 32-bit word」算好，存在 <code>tp-&gt;pred_flags</code>。這個 word 包含 header 長度、flag 和視窗值。')
.code({ file: IN, fn: 'void tcp_rcv_established(struct sock *sk, struct sk_buff *skb)', from: 'if ((tcp_flag_word(th) & TCP_HP_BITS) == tp->pred_flags &&', to: 'int flag = 0;', title: 'tcp_rcv_established()（節錄：三個條件）', focus: {
    w: { has: 'if ((tcp_flag_word(th) & TCP_HP_BITS) == tp->pred_flags &&', refs: ['pred-wd'] }, s: { has: 'TCP_SKB_CB(skb)->seq == tp->rcv_nxt &&', refs: ['pred-p3'] }, a: { has: 'between(TCP_SKB_CB(skb)->ack_seq, tp->snd_una, tp->snd_nxt)) {', refs: ['pred-p4'] } } })
.p(`三個比對：${r('pred-wd', 'header 長相')}、${r('pred-p3', '序號剛好是 <code>rcv_nxt</code>')}、${r('pred-p4', 'ACK 落在送出中的範圍')}。全部成立就走快速路徑。之後仍要檢查 timestamp、checksum、是否超出接收視窗，以及這個 skb 的記憶體夠不夠。checksum 不對就丟掉封包，其他任何一項不過就跳回慢速路徑。`)
.p('下圖把三種封包和期待的值並排。看外框裡的三格：它們在同一個 word 裡，只比一次。')
.fig(pred)
.p('header 長度、flag、視窗只要有一個和預期不同，這一次比對就不中，不用分開檢查。')
.p('什麼時候把快速路徑打開？只有「現在沒有任何需要特別處理的事」的時候：')
.code({ file: 'include/net/tcp.h', fn: 'static inline void tcp_fast_path_check(struct sock *sk)', focus: { o: 'if (RB_EMPTY_ROOT(&tp->out_of_order_queue) &&', w: 'tp->rcv_wnd &&', m: 'atomic_read(&sk->sk_rmem_alloc) < sk->sk_rcvbuf &&', u: '!tp->urg_data)' } })
.p('有亂序資料、接收視窗是 0、有 urgent data 時，<code>pred_flags</code> 會被設成 0，之後每個封包都走慢速路徑。要這三項都解除，而且接收緩衝沒滿，才會重新打開。<b>異常狀態只要在「設定 pred_flags」這一個地方處理</b>，快速路徑不用一一檢查。')
.aside('<p><code>pred_flags</code> 為 0 時一定比不中，因為每個 TCP segment 的那個 word 至少有 header 長度，不會是 0。pure ACK 也走快速路徑：呼叫 <code>tcp_ack()</code>、釋放 skb、看看能不能多送。</p><p>視窗值寫在 <code>pred_flags</code> 裡，所以對端通告的視窗一變，那個封包就走慢速路徑一次。</p>', { kind: 'deep' })
.conclude('<b>手法：把多個條件預先編碼成一個可比較的值，讓熱路徑用一次比較排除所有異常。</b>',
  { proof: 'GDB 停在第一個進 <code>tcp_rcv_established</code> 的資料段：<code>pred_flags != 0</code>，<code>seq == rcv_nxt</code>，<code>len=16416</code>。lab 的無 netem 傳輸，<code>TCPHPHits</code> 是上千次。' })

.section('讓依序的資料排進佇列就好', {
  goal: '依序到達的資料掛到 receive queue 尾端，喚醒在等的 thread。',
  problem: 'receive queue 裡每個 skb 有自己的管理開銷。對端送很多小 segment 時，開銷可能比資料本身大。' })
.code({ file: IN, fn: 'static int __must_check tcp_queue_rcv(struct sock *sk, struct sk_buff *skb,', focus: {
    co: 'tcp_try_coalesce(sk, tail,', nxt: 'tcp_rcv_nxt_update(tcp_sk(sk), TCP_SKB_CB(skb)->end_seq);', add: 'tcp_add_receive_queue(sk, skb);', own: 'skb_set_owner_r(skb, sk);' } })
.p('先試著併進尾端那個 skb。併得進去（<code>eaten</code>）就不用多掛一個，呼叫端把空殼釋放。併不進去才掛上，並用 <code>skb_set_owner_r()</code> 把這塊記憶體記到這個 socket 的 <code>sk_rmem_alloc</code>。<code>rcv_nxt</code> 往前移，代表這些 bytes 可以被 ACK、也可以被讀了。')
.p('下圖是同一段序號看兩次：上列看資料在哪裡，下列看 ACK 到哪裡。')
.fig(seq)
.p('<code>copied_seq</code> 由讀的一方推進，<code>rcv_nxt</code> 由收封包推進，<code>rcv_wup</code> 在送出 ACK 時才跟上 <code>rcv_nxt</code>。所以 <code>rcv_nxt - rcv_wup</code> 是收了還沒 ACK 的量，第 4 節用它決定要不要馬上 ACK。')
.aside('<p>收到資料後呼叫 <code>tcp_data_ready()</code>。它只在夠滿足 <code>SO_RCVLOWAT</code>、或緩衝快滿等情況才真的呼叫 <code>sk-&gt;sk_data_ready</code> 喚醒。<code>sk_data_ready</code> 是函式指標：epoll、BPF sockmap、kernel 內的使用者（NVMe/TCP 之類）都從這裡接手。</p>', { kind: 'deep' })
.conclude('<b>手法：入列時就合併，把「每個封包一份開銷」攤成「每段連續資料一份」。</b>',
  { proof: 'GDB：第一個資料段的 <code>pred_flags</code> 不是 0、序號也相符，但 <code>sk_forward_alloc=0</code>、小於 skb 的 <code>truesize</code>，所以不能走完快速路徑，<code>tcp_queue_rcv</code> 是從 <code>tcp_data_queue ← tcp_rcv_established</code> 進來的。第一個封包要先去記帳（第 6 回）。', cite: [IN, 'if ((int)skb->truesize > sk->sk_forward_alloc)'] })

.section('讓亂序的資料先按序號排好', {
  goal: '中間缺一段時，後面到的資料先存起來，缺口補上後一次接回去。',
  problem: '掉一個封包時，後面整個視窗的資料都會先到。丟掉它們要重傳一大堆。放進 receive queue 又會讓讀的人讀到有洞的資料。需要一個能依序號插入、查重疊的結構。' })
.p('亂序資料放進 <code>out_of_order_queue</code>，是一棵以序號排序的 rbtree。最常見的情況是一個接一個往後長，所以先看最後一個節點 <code>ooo_last_skb</code>：')
.code({ file: IN, fn: 'static void tcp_data_queue_ofo(struct sock *sk, struct sk_buff *skb)', from: 'if (tcp_ooo_try_coalesce(sk, tp->ooo_last_skb,', to: 'goto insert;', toNear: 5507, title: 'tcp_data_queue_ofo()（節錄：快路）', focus: { a: 'if (tcp_ooo_try_coalesce(sk, tp->ooo_last_skb,', b: 'if (!before(seq, TCP_SKB_CB(tp->ooo_last_skb)->end_seq)) {' } })
.p('併得進最後一個就併；接在它後面就直接掛右子節點。兩者都不用走樹。走樹的那段再處理重疊：被完全蓋住的丟掉並記 D-SACK，新的蓋住舊的就替換。插完後把涵蓋的範圍記進 SACK block，隨下一個 ACK 告訴對端「這些我有了，只缺前面」。')
.p('缺口補上時，<code>tcp_data_queue()</code> 呼叫 <code>tcp_ofo_queue()</code>，從最小的序號開始搬：')
.code({ file: IN, fn: 'static void tcp_ofo_queue(struct sock *sk)', from: 'p = rb_first(&tp->out_of_order_queue);', to: 'tcp_rcv_nxt_update(tp, TCP_SKB_CB(skb)->end_seq);', title: 'tcp_ofo_queue()（節錄）', focus: { stop: 'if (after(TCP_SKB_CB(skb)->seq, tp->rcv_nxt))', er: 'rb_erase(&skb->rbnode, &tp->out_of_order_queue);', nxt: 'tcp_rcv_nxt_update(tp, TCP_SKB_CB(skb)->end_seq);' } })
.p('下圖有 2 和 5 兩個洞。看補上 2 之後，樹裡的資料接回去多少、在哪裡停。')
.fig(ofo)
.p('補上一個洞，只會接到下一個洞為止。ACK 說「連續收到哪裡」，SACK 說「後面還有哪些」，對端合起來看就知道缺哪一段。')
.aside('<p>ofo queue 裡的資料<b>已經用 SACK 告訴對端收到了，但沒有累積 ACK</b>。記憶體不夠時 kernel 仍可能把它丟掉（第 6 回）。所以送端不能因為收到 SACK 就釋放資料，要等累積 ACK。</p><p>觀察：<code>TCPOFOQueue</code>、<code>TCPOFOMerge</code>、<code>TCPOFODrop</code>、<code>OfoPruned</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：依最常見的到達模式加一個指標快取，把 O(log n) 的插入變成 O(1)。</b>',
  { proof: 'lab 在 20 ms 延遲、25% 重排時，一次傳輸的 <code>TCPOFOQueue</code> 是 494（另兩次 514、526）。' })

.section('讓 ACK 不太多也不太少', {
  goal: '對端要 ACK 才能往前送；但每個封包回一個 ACK 太浪費。',
  problem: 'ACK 立刻送，往返快、丟包偵測快。延後送，可以合併，或搭回程資料的便車。兩個目標互斥，要看當下的狀況選。' })
.code({ file: IN, fn: 'static void __tcp_ack_snd_check(struct sock *sk, int ofo_possible)', from: 'if (((tp->rcv_nxt - tp->rcv_wup) > inet_csk(sk)->icsk_ack.rcv_mss &&', to: 'tcp_send_delayed_ack(sk);', title: '__tcp_ack_snd_check()（節錄）', focus: {
    two: 'if (((tp->rcv_nxt - tp->rcv_wup) > inet_csk(sk)->icsk_ack.rcv_mss &&', q: 'tcp_in_quickack_mode(sk) ||', now: 'inet_csk(sk)->icsk_ack.pending & ICSK_ACK_NOW) {', def: 'set_bit(TCP_ACK_DEFERRED, &sk->sk_tsq_flags);', del: 'tcp_send_delayed_ack(sk);' } })
.fig({ type: 'table', id: 'ack', title: '這次要怎麼 ACK', cols: ['情況', '行為'], rows: [
    { cells: ['超過一個 MSS 沒確認（且視窗條件成立）、quickack 模式、必須立刻（例如缺口剛補完）', '立刻送；處理 backlog 中則延到 <code>release_sock()</code>（亂序時的重複 ACK 不延）'] },
    { cells: ['沒有亂序資料的其他情況', '排 delayed ACK'] },
    { cells: ['有亂序資料、有 SACK', '前幾個重複 ACK 立刻送，之後用 hrtimer 壓縮'] },
    { cells: ['有亂序資料、沒有 SACK', '立刻送'] } ] })
.p('亂序時立刻送重複 ACK 是刻意的：送端靠它偵測丟包。SACK 已經帶了完整資訊，之後的就可以壓縮。')
.aside('<p>quickack 模式在連線剛開始、或偵測到對端重傳時開啟（<code>tcp_enter_quickack_mode()</code>），讓慢啟動的對端拿到較多 ACK。delayed ACK 的計時器碰到 socket 被持有時，走第 2 回的 <code>DELACK_TIMER_DEFERRED</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：預設延後、遇到「對端正在等資訊」的訊號就立刻。</b>',
  { proof: '第 2 回的量測抓到一個延到 <code>tcp_release_cb</code> 才送的 ACK。', cite: [IN, 'tp->compressed_ack >= READ_ONCE(net->ipv4.sysctl_tcp_comp_sack_nr))'] })

.section('讓讀走的資料換回接收空間', {
  goal: '<code>recv()</code> 依序複製 bytes、釋放 skb，必要時告訴對端視窗變大了。',
  problem: '讀的一方和收封包的一方同時碰 receive queue。讀的一方還要處理：不夠讀時睡覺、睡的時候封包怎麼進來、讀完後對端不知道有空位。' })
.p('<code>tcp_recvmsg()</code> 只做 <code>lock_sock()</code>、呼叫 <code>tcp_recvmsg_locked()</code>、<code>release_sock()</code>。所以<b>整個複製迴圈期間 <code>owned = 1</code></b>，softirq 新收的封包都在 backlog。佇列裡沒東西時：')
.code({ file: 'net/ipv4/tcp.c', fn: 'static int tcp_recvmsg_locked(struct sock *sk, struct msghdr *msg, size_t len,', near: 2677, from: 'if (copied >= target) {', to: 'err = sk_wait_data(sk, &timeo, last);', title: 'tcp_recvmsg_locked()（節錄）', focus: { fl: '__sk_flush_backlog(sk);', cl: 'tcp_cleanup_rbuf(sk, copied);', wt: 'err = sk_wait_data(sk, &timeo, last);' } })
.p('已經讀到 <code>target</code> 就只清 backlog、不睡。還不夠才睡。睡之前先 <code>tcp_cleanup_rbuf()</code>，因為自己要等對端送資料，得先讓對端知道有空位。<code>target</code> 來自 <code>SO_RCVLOWAT</code> 或 <code>MSG_WAITALL</code>。')
.code({ file: 'net/ipv4/tcp.c', fn: 'void __tcp_cleanup_rbuf(struct sock *sk, int copied)', from: 'if (copied > 0 && !time_to_ack && !(sk->sk_shutdown & RCV_SHUTDOWN)) {', to: 'tcp_send_ack(sk);', title: '__tcp_cleanup_rbuf()（節錄）', focus: { half: 'if (2*rcv_window_now <= tp->window_clamp) {', dbl: 'if (new_window && new_window >= 2 * rcv_window_now)' } })
.p('不是每次讀完都送 window update。新視窗至少是舊的兩倍才值得多送一個 ACK。這避免一次讀幾個 bytes、就回一個小視窗的浪費。')
.fig({ type: 'chain', id: 'rc', items: [ { id: 'c1', fn: 'tcp_recvmsg()', depth: 0, note: 'lock_sock / release_sock' }, { id: 'c2', fn: 'tcp_recvmsg_locked()', depth: 1, cls: 'hot' }, { id: 'c3', fn: 'skb_copy_datagram_msg()', depth: 2, note: '複製到 user，可能缺頁' }, { id: 'c4', fn: 'tcp_rcv_space_adjust()', depth: 2, note: '自動調大接收緩衝' }, { id: 'c5', fn: 'tcp_cleanup_rbuf()', depth: 2, note: 'ACK / window update' } ] })
.aside('<p><code>tcp_rcv_space_adjust()</code> 看 app 在一個 RTT 內讀走多少，需要時調大 <code>sk_rcvbuf</code>，上限是 <code>tcp_rmem[2]</code>。自己用 <code>SO_RCVBUF</code> 設過大小的 socket 不再自動調。</p>', { kind: 'deep' })
.conclude('<b>手法：讀的一方持有整個 socket，簡單；長操作中主動清 backlog、睡前先回報，避免自己卡住自己。</b>',
  { proof: '第 2 回的量測有時看到 <code>tcp_recvmsg_locked → __sk_flush_backlog</code>；有時延後的工作改在 <code>release_sock()</code> 尾端做，看時序。', cite: ['net/ipv4/tcp.c', 'target = sock_rcvlowat(sk, flags & MSG_WAITALL, len);'] })

.verify('<p>跑 <code>verify/run.sh ch19-rxtx-b3</code> 的接收部分：</p><pre>ch19 rcv_established len=16416 pred_set=1 seq_is_rcv_nxt=1 rx_dst_cached=1\nch19 rcv_established truesize_gt_forward_alloc=1 forward_alloc=0\nch19 tcp_queue_rcv bt tcp_queue_rcv &lt;- tcp_data_queue &lt;- tcp_rcv_established</pre><p>計數器看整體：<code>apps/ch19-lab/lab.sh</code> 一次無 netem 的傳輸是 <code>TCPHPHits=2342 TCPBacklogCoalesce=2159</code>；25% 重排時是 <code>TCPOFOQueue=494 RetransSegs=337</code>。重排讓送端誤判丟包，重傳很多。</p>')
.next('資料收得進來了。下一回反過來：<code>write()</code> 之後，哪幾道關卡決定一個封包現在能不能走。')
.emit();
