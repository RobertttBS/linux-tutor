'use strict';
const { P, r, series } = require('./_common.js');
const D = 'net/core/dev.c';
const V = 'drivers/net/virtio_net.c';
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, ...(label ? { label } : {}), ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, label, tone });

P.chapter({ series, n: 6 })
.recall('收包路徑是中斷 → NAPI → GRO → IP。中斷打在哪顆 CPU，這一整串就在哪顆 CPU 上跑。')

.section('讓硬體先把流量分成很多佇列', {
  goal: '不同連線的封包進不同 RX 佇列，各佇列的中斷打在不同 CPU。',
  problem: '一顆 CPU 處理不完 10 Gbps 以上的小封包。多顆 CPU 搶同一個佇列又需要鎖。' })
.p('<b>RSS</b>（Receive Side Scaling）是網卡硬體做的：對位址和埠算 hash，查間接表選 RX 佇列。每個佇列有自己的 ring、中斷和 NAPI，彼此不共享東西。', { cite: ['Documentation/networking/scaling.rst', 'mechanism is', 33] })
.p('driver 要做的是設好佇列數和中斷親和性。<code>virtio_net</code> 把每對佇列綁到一組 CPU，送出端同時設好 XPS：')
.code({ file: V, fn: 'static void virtnet_set_affinity(struct virtnet_info *vi)', from: 'for (i = 0; i < vi->curr_queue_pairs; i++) {', to: '__netif_set_xps_queue(vi->dev, cpumask_bits(mask), i, XPS_CPUS);', title: 'virtnet_set_affinity()（節錄）',
  focus: { rx: 'virtqueue_set_affinity(vi->rq[i].vq, mask);', tx: 'virtqueue_set_affinity(vi->sq[i].vq, mask);', xps: '__netif_set_xps_queue(vi->dev, cpumask_bits(mask), i, XPS_CPUS);' } })
.p('<b>XPS</b> 是送出方向的對應物：依送的 CPU 選 TX 佇列，讓完成中斷回到同一顆 CPU。')
.conclude('<b>手法：分流的最好位置是最上游，分開之後就不必同步。</b>',
  { proof: '本章的 VM 只有一個佇列（<code>/sys/class/net/eth0/queues</code> 是 <code>rx-0 tx-0</code>），看不到 RSS。多佇列的行為依原始碼和 <code>scaling.rst</code>，未在本機實測。' })

.section('在只有一個佇列時用軟體分流', {
  goal: '中斷仍在 CPU0，協定處理搬到別的 CPU。',
  problem: '網卡佇列比 CPU 少。CPU0 忙著跑整個 stack，其他 CPU 閒著。' })
.p('<b>RPS</b>（Receive Packet Steering）是軟體版的 RSS。GRO 把封包交給協定層之前，查一下該去哪顆 CPU：')
.code({ file: D, fn: 'void netif_receive_skb_list_internal(struct list_head *head)', from: 'if (static_branch_unlikely(&rps_needed)) {', to: '__netif_receive_skb_list(head);', title: 'netif_receive_skb_list_internal()（節錄）',
  focus: { sw: 'if (static_branch_unlikely(&rps_needed)) {', get: 'int cpu = get_rps_cpu(skb->dev, skb, &rflow);', q: 'enqueue_to_backlog(skb, cpu, &rflow->last_qtail);', rest: '__netif_receive_skb_list(head);' } })
.p('沒人設定 RPS 時，<code>static_branch_unlikely</code> 讓這段幾乎零成本。要分的從清單拿掉、丟給別人；其他照原路走。<code>get_rps_cpu()</code> 的核心部分：')
.code({ file: D, fn: 'static int get_rps_cpu(struct net_device *dev, struct sk_buff *skb,', from: 'hash = skb_get_hash(skb);', to: 'if (!hash)', title: 'get_rps_cpu()：算 flow hash（節錄）', focus: { h: 'hash = skb_get_hash(skb);' } })
.code({ file: D, fn: 'static int get_rps_cpu(struct net_device *dev, struct sk_buff *skb,', from: 'if (map) {', to: 'goto done;', toNear: 5455, title: 'get_rps_cpu()：查 CPU 表（節錄）', focus: { pick: 'tcpu = map->cpus[reciprocal_scale(hash, map->len)];', on: 'if (cpu_online(tcpu)) {' } })
.p('CPU 清單來自 <code>/sys/class/net/eth0/queues/rx-0/rps_cpus</code>（bitmap）。預設是 0，關閉。hash 優先用網卡提供的，沒有才用軟體算。')
.p('RSS 和 RPS 分開的位置不同。比較兩顆 CPU 各做了哪一段：')
.fig({ type: 'tree', id: 'split', title: 'RSS 從中斷就分開，RPS 只搬走 IP 和 TCP',
  alt: '沒有分流時全部在 CPU0。RSS 讓流 A 和流 B 從中斷開始各走一顆 CPU。RPS 的中斷、driver、GRO 仍在 CPU0，IP 和 TCP 搬到 CPU1',
  width: 390, height: 372, legend: '由左到右是時間，長度不按比例。RPS 那一格假設 rps_cpus 只選了 CPU1。',
  items: { t1: L(12, 18, '沒有分流'), l1: L(12, 50, 'CPU0'), l2: L(12, 86, 'CPU1'), a1: bar(60, 212, 50, '中斷到 GRO'), a2: bar(216, 376, 50, 'IP、TCP', 'accent'), a3: bar(60, 376, 86, '閒著', 'mute'),
    t2: L(12, 134, 'RSS：網卡有兩個佇列'), l3: L(12, 166, 'CPU0'), l4: L(12, 202, 'CPU1'), b1: bar(60, 212, 166, '流 A：中斷到 GRO'), b2: bar(216, 376, 166, '流 A：IP、TCP', 'accent'), b3: bar(60, 212, 202, '流 B：中斷到 GRO'), b4: bar(216, 376, 202, '流 B：IP、TCP', 'accent'),
    t3: L(12, 250, 'RPS：網卡只有一個佇列'), l5: L(12, 282, 'CPU0'), l6: L(12, 318, 'CPU1'), c1: bar(60, 212, 282, '中斷到 GRO'), ch: L(222, 282, '算 hash，交給 CPU1'), c2: bar(216, 376, 318, 'IP、TCP', 'accent'),
    r: L(12, 354, '中斷仍然全部打在 CPU0') },
  edges: {}, hot: ['c2'] })
.p('RPS 救得了忙在 IP 和 TCP 的 CPU，救不了忙在中斷、driver 和 GRO 的 CPU。')
.conclude('<b>手法：用 hash 做無狀態分派</b>，不需要記每條連線給了誰。',
  { proof: '下載 16 MiB：<code>rps_cpus=0</code> 時 <code>netif_receive_skb</code> 全在 <code>cpu000</code>（910 次）；寫入 <code>2</code> 之後全在 <code>cpu001</code>（943 次），中斷仍全部打在 CPU0。' })

.section('把封包安全又便宜地交給別的 CPU', {
  goal: '另一顆 CPU 收到工作並開始處理，跨 CPU 中斷的次數盡量少。',
  problem: '不能直接在別人的 CPU 上呼叫函式。需要一個佇列加一個通知。每個封包一次 IPI 又回到中斷風暴。' })
.p('每顆 CPU 的 <code>softnet_data</code> 有一條 <code>input_pkt_queue</code> 和一個假的 napi（<code>backlog</code>）：')
.code({ file: D, fn: 'static int enqueue_to_backlog(struct sk_buff *skb, int cpu,', from: 'backlog_lock_irq_save(sd, &flags);', to: 'backlog_unlock_irq_restore(sd, flags);', toNear: 5665, title: 'enqueue_to_backlog()（節錄）',
  focus: { lk: 'backlog_lock_irq_save(sd, &flags);', first: 'if (!qlen) {', ip: 'napi_schedule_rps(sd);', add: '__skb_queue_tail(&sd->input_pkt_queue, skb);' } })
.p('<b>只有佇列從空變非空，而且 <code>SCHED</code> 是 0 時才排程</b>。對方已經排定或正在處理時，<code>SCHED</code> 是 1，不再通知。之後的封包只是接上去。IPI 也不馬上送，先記在自己 CPU 的清單：')
.code({ file: D, fn: 'static void napi_schedule_rps(struct softnet_data *sd)', from: 'sd->rps_ipi_next = mysd->rps_ipi_list;', to: 'mysd->rps_ipi_list = sd;', title: 'napi_schedule_rps()（節錄）', focus: { l: 'mysd->rps_ipi_list = sd;' } })
.p('這一輪 <code>net_rx_action</code> 結束時一次送完（<code>net_rps_action_and_irq_enable()</code>）。')
.p('對面的 CPU 跑 <code>process_backlog()</code>。它把整條佇列<b>一次搬到私有的 <code>process_queue</code></b>，再慢慢處理：')
.code({ file: D, fn: 'static int process_backlog(struct napi_struct *napi, int quota)', from: 'while ((skb = __skb_dequeue(&sd->process_queue))) {', to: 'skb_queue_splice_tail_init(&sd->input_pkt_queue,', title: 'process_backlog()（節錄）',
  focus: { d: 'while ((skb = __skb_dequeue(&sd->process_queue))) {', rx: '__netif_receive_skb(skb);', sp: 'skb_queue_splice_tail_init(&sd->input_pkt_queue,' } })
.p('把兩顆 CPU 的動作接起來看，注意 IPI 只送了幾次：')
.fig({ type: 'anim', id: 'hand', title: '一批封包只通知對方一次',
  alt: '動畫：CPU0 把三個封包放進 CPU1 的收件佇列，只在第一個時記下要通知，最後送一次 IPI。CPU1 整串搬到私有佇列處理，處理期間再到的封包不用通知',
  width: 390, height: 312, legend: '程式碼節錄自三個函式，省略加鎖和數量上限的檢查。假設 CPU0 在 net_rx_action() 裡，CPU1 原本閒著，也沒有用 backlog thread。',
  code: { cite: 'net/core/dev.c',
    lines: ['/* CPU0：enqueue_to_backlog() */', 'if (!qlen) {', '  if (!__test_and_set_bit(…SCHED, …))', '    napi_schedule_rps(sd);', '}', '__skb_queue_tail(…, skb);', '/* CPU0：net_rx_action() 結尾 */', 'net_rps_action_and_irq_enable(sd);', '/* CPU1：process_backlog() */', 'if (skb_queue_empty(…)) {', '  napi->state &= NAPIF_STATE_THREADED;', '} else skb_queue_splice_tail_init(…);'],
    src: [[], null, ['if (!__test_and_set_bit(NAPI_STATE_SCHED,', '&sd->backlog.state))'], null, null, '__skb_queue_tail(&sd->input_pkt_queue, skb);', [], null, [], 'if (skb_queue_empty(&sd->input_pkt_queue)) {', null, ['} else {', 'skb_queue_splice_tail_init(&sd->input_pkt_queue,', '&sd->process_queue);']] },
  items: { f0: B(76, 156, 140, 304), f1: B(286, 156, 192, 304), t0: T(76, 22, 'CPU0'), t1: T(286, 22, 'CPU1'),
    ip: B(76, 66, 124, 52, '空的', { sub: '待通知清單', tone: 'mute' }), w: B(76, 188, 124, 52, '第 1 個封包', { sub: '要給 CPU1', tone: 'accent' }),
    st: B(286, 66, 172, 52, '閒著', { sub: 'CPU1 在做什麼', tone: 'mute' }), sc: B(286, 126, 172, 40, 'SCHED = 0'),
    iq: B(286, 188, 172, 52, '0 個', { sub: '收件佇列（要上鎖）', tone: 'mute' }), pq: B(286, 264, 172, 52, '0 個', { sub: '私有佇列（自己用）', tone: 'mute' }) },
  edges: { ipi: { from: 'ip', to: 'st', label: 'IPI' }, q: { from: 'w', to: 'iq' }, mv: { from: 'iq', to: 'pq' } }, hidden: ['ipi', 'q', 'mv'],
  steps: [
    { say: '第 1 個封包來了。CPU1 的收件佇列是空的，SCHED 也是 0，先把 SCHED 設成 1。', line: 2, set: { sc: { label: 'SCHED = 1', tone: 'accent' } }, hot: ['sc'] },
    { say: 'SCHED 原本是 0，才要通知。CPU0 先記下「等一下通知 CPU1」，還不送。', line: 3, set: { ip: { label: 'CPU1', tone: 'warn' } }, hot: ['ip'] },
    { say: '第 1 個放進收件佇列。第 2、3 個來時佇列不是空的，跳過上面的 if，直接接在後面。', line: 5, set: { w: { label: '第 1～3 個' }, iq: { label: '3 個', tone: 'accent' } }, show: ['q'], hot: ['q', 'iq'] },
    { say: 'CPU0 這一輪結束，才送出 IPI。三個封包只通知一次。', line: 7, set: { ip: { label: '空的', tone: 'mute' }, st: { label: '處理中', tone: 'accent' }, w: { label: '沒有了', tone: 'mute' } }, show: ['ipi'], hide: ['q'], hot: ['ipi', 'st'] },
    { say: 'CPU1 把整串一次搬到私有佇列。搬的時候才要拿鎖，之後慢慢處理。', line: 11, set: { iq: { label: '0 個', tone: 'mute' }, pq: { label: '3 個', tone: 'accent' } }, show: ['mv'], hide: ['ipi'], hot: ['mv', 'pq'] },
    { say: 'CPU1 還沒做完，第 4 個來了。收件佇列是空的，但 SCHED 已經是 1：不通知，直接放進去。', line: 5, set: { w: { label: '第 4 個封包', tone: 'accent' }, iq: { label: '1 個', tone: 'accent' } }, show: ['q'], hide: ['mv'], hot: ['q', 'iq'] },
    { say: 'CPU1 做完那 3 個，再看一次收件佇列，把第 4 個也搬走。', line: 11, set: { w: { label: '沒有了', tone: 'mute' }, iq: { label: '0 個', tone: 'mute' }, pq: { label: '1 個' } }, show: ['mv'], hide: ['q'], hot: ['mv', 'pq'] },
    { say: '第 4 個也做完，收件佇列是空的，CPU1 才清 state：只留 THREADED 位元，SCHED 就變成 0。下一個封包要重新通知。', line: 10, set: { pq: { label: '0 個', tone: 'mute' }, sc: { label: 'SCHED = 0', tone: 'plain' }, st: { label: '閒著', tone: 'mute' } }, hide: ['mv'], hot: ['sc'] } ] })
.p('圖中的收件佇列就是 <code>input_pkt_queue</code>，私有佇列就是 <code>process_queue</code>，待通知清單就是 <code>rps_ipi_list</code>。')
.conclude('<b>手法：生產者和消費者各有一條佇列，消費者一次搬整串</b>，鎖的持有時間跟封包數無關。',
  { proof: 'CPU1 的 <code>softnet_stat</code> 第 10 欄（<code>received_rps</code>，收到 IPI 的次數）是 <code>0x3a7</code> = 935，處理了 943 個 skb。這次看不到「一批只通知一次」：CPU0 收到 937 次裝置中斷，每次來的封包先被 GRO 併成大約一個 skb，交給 CPU1 時沒有東西可以攢。一輪交出多個 skb 時的次數沒有量。' })

.section('讓分流之後的封包不亂序', {
  goal: '同一條 TCP 連線的封包依到達順序進協定層。',
  problem: '兩顆 CPU 同時處理同一條連線，後到的可能先做完。TCP 會以為掉包，觸發重傳和降速。' })
.p('RPS 靠 hash 固定：同一條連線的位址和埠不變，hash 不變，目標 CPU 不變；目標佇列是 FIFO。', { cite: ['Documentation/networking/scaling.rst', 'the flow hash modulo the size'] })
.p('<b>RFS</b> 更進一步：讓封包跟著<b>讀資料的那個 thread</b>走，cache 比較熱。thread 會換 CPU，這時不能立刻改道：')
.code({ file: D, fn: 'static int get_rps_cpu(struct net_device *dev, struct sk_buff *skb,', from: 'if (unlikely(tcpu != next_cpu) &&', to: 'rflow = set_rps_cpu(dev, skb, rflow, next_cpu, hash);', title: 'RFS：換 CPU 的條件（節錄）',
  focus: { diff: 'if (unlikely(tcpu != next_cpu) &&', drain: '((int)(READ_ONCE(per_cpu(softnet_data, tcpu).input_queue_head) -' } })
.p('舊 CPU 的佇列已經處理過這條流最後一個入隊的位置（<code>input_queue_head</code> 追到或超過 <code>last_qtail</code>），才換。這樣舊的一定先做完。舊 CPU 沒設定過或已離線時直接換。RFS 要同時設 <code>rps_sock_flow_entries</code> 和該佇列的 <code>rps_flow_cnt</code> 才會啟用。')
.p('比較同一條流的封包在兩種做法下的完成順序：')
.fig({ type: 'timeline', id: 'rfs', title: '舊 CPU 做完這條流，才換到新 CPU',
  alt: '假設立刻改道，第 3 個封包在新 CPU 先做完，第 1、2 個還在舊 CPU 排隊。實際上第 3 個仍排進舊 CPU，等前三個都做完，第 4 個才換到新 CPU',
  width: 390, height: 376, legend: '不按比例，數字是同一條流的封包順序。依原始碼畫，沒有實測。',
  items: { t0: L(12, 18, '2 到達之後，讀資料的 thread 換到新 CPU'),
    t1: L(12, 56, '假設立刻改道', { tone: 'red' }), l0: L(12, 86, '到達'), l1: L(12, 118, '舊 CPU'), l2: L(12, 154, '新 CPU'),
    e1: T(84, 86, '1'), e2: T(108, 86, '2'), e3: T(152, 86, '3', { tone: 'red' }),
    a0: bar(70, 196, 118, '別條流的封包', 'mute'), a1: bar(200, 240, 118, '1'), a2: bar(244, 284, 118, '2'), a3: bar(156, 196, 154, '3', 'red'), r1: L(206, 154, '3 先做完，亂序', { tone: 'red' }),
    t2: L(12, 206, '實際：先確認舊 CPU 做完了'), l3: L(12, 236, '到達'), l4: L(12, 268, '舊 CPU'), l5: L(12, 304, '新 CPU'),
    g1: T(84, 236, '1'), g2: T(108, 236, '2'), g3: T(152, 236, '3'), g4: T(338, 236, '4', { tone: 'ok' }),
    b0: bar(70, 196, 268, '別條流的封包', 'mute'), b1: bar(200, 240, 268, '1'), b2: bar(244, 284, 268, '2'), b3: bar(288, 328, 268, '3'), b4: bar(342, 380, 304, '4', 'ok'),
    r2: L(12, 338, '3 到達時：1、2 還沒做完，留在舊 CPU'), r3: L(12, 362, '4 到達時：1、2、3 都做完了，換到新 CPU', { tone: 'ok' }) },
  edges: {}, hot: ['a3', 'b4'] })
.p('圖裡的「做完了」，就是舊 CPU 的 <code>input_queue_head</code> 追到或超過 <code>last_qtail</code>。')
.conclude('<b>手法：搬家之前先確認舊位置的工作做完了</b>，用單調遞增的序號就能判斷，不用停下任何人。',
  { proof: '未確認：本章沒有做 RFS 實驗。確認方法是設 <code>/proc/sys/net/core/rps_sock_flow_entries</code> 和 <code>rps_flow_cnt</code>，用 <code>taskset</code> 移動接收程式，再看 <code>netif_receive_skb</code> 的 CPU。', cite: ['net/core/dev.c', 'This guarantees that all previous packets for the flow'] })

.section('讓記憶體回到配置它的地方釋放', {
  goal: '分流之後，跨 CPU 的 cache 和配置器爭用不會吃掉分流省下的時間。',
  problem: 'skb 在 CPU0（中斷那顆）配置，在 CPU1 或使用者 thread 所在的 CPU 用完。就地釋放會把物件還給別人的 slab，兩顆 CPU 搶同一批 cache line 和鎖。' })
.p('<code>sk_buff</code> 記著 <code>alloc_cpu</code>。TCP、UDP 的接收路徑用完 skb 時呼叫 <code>skb_attempt_defer_free()</code>，不是直接釋放：')
.code({ file: 'net/core/skbuff.c', fn: 'void skb_attempt_defer_free(struct sk_buff *skb)', from: 'cpu = skb->alloc_cpu;', to: 'llist_add(&skb->ll_node, &sdn->defer_list);', title: 'skb_attempt_defer_free()（節錄）',
  focus: { c: 'cpu = skb->alloc_cpu;', same: 'if (cpu == my_cpu ||', max: 'if (defer_count > defer_max) {', add: 'llist_add(&skb->ll_node, &sdn->defer_list);' } })
.p('掛到配置它那顆 CPU 的清單上（用 <code>llist</code>，無鎖）。那顆 CPU 在下一輪 <code>net_rx_action</code> 裡順手清掉（清單過半時會另外踢它一下）。清單有上限（預設 128），滿了就就地釋放。', { cite: ['net/core/hotdata.c', '.sysctl_skb_defer_max = 128,'] })
.fig({ type: 'flow', id: 'df', title: '配置和釋放回到同一顆 CPU', nodes: [
  { id: 'a', label: 'CPU0 配置 skb', sub: 'alloc_cpu=0', kind: 'code', col: 1, row: 1 }, { id: 'b', label: 'CPU1 用完', kind: 'code', col: 2, row: 1 }, { id: 'c', label: 'CPU0 的 defer_list', kind: 'mem', col: 2, row: 2 }, { id: 'd', label: 'CPU0 net_rx_action 釋放', kind: 'code', col: 1, row: 2 } ],
  edges: [ { from: 'a', to: 'b', kind: 'data' }, { from: 'b', to: 'c', kind: 'data', label: 'llist_add' }, { from: 'c', to: 'd', kind: 'call' } ] })
.conclude('<b>手法：跨 CPU 的釋放攢起來，交回原主人。</b>這跟 RPS 攢 IPI 是同一招。',
  { proof: '原始碼：<code>net_rx_action()</code> 迴圈每一輪呼叫 <code>skb_defer_free_flush()</code>。本章未量它的效果。', cite: ['net/core/dev.c', 'skb_defer_free_flush();', 8231] })

.section('讓軟體裝置也能安全地往上送', {
  goal: 'loopback、veth 這類沒有中斷的裝置，封包仍由 softirq 依序處理。',
  problem: '<code>lo</code> 的「傳送」就是另一邊的「接收」。如果在送的呼叫 stack 裡直接往上跑協定層，回覆又送出、又收到，stack 會越疊越深。' })
.p('<code>loopback_xmit()</code> 不直接上送，而是丟進目前 CPU 的 backlog：')
.code({ file: 'drivers/net/loopback.c', fn: 'static netdev_tx_t loopback_xmit(struct sk_buff *skb,', from: 'skb_orphan(skb);', to: 'if (likely(__netif_rx(skb) == NET_RX_SUCCESS))',
  focus: { o: 'skb_orphan(skb);', t: 'reason = eth_type_trans_careful(skb, dev);', rx: 'if (likely(__netif_rx(skb) == NET_RX_SUCCESS))' } })
.p('<code>netif_rx()</code> 和 <code>__netif_rx()</code> 走的就是上一節的 <code>enqueue_to_backlog()</code>。兩者差別：<code>__netif_rx()</code> 要求呼叫者已經在中斷或 softirq 裡，<code>netif_rx()</code> 自己處理 BH。', { cite: ['net/core/dev.c', 'bool need_bh_off = !(hardirq_count() | softirq_count());'] })
.fig({ type: 'table', id: 'which', title: '往上送 skb 要用哪個函式', cols: ['你是', '用'], rows: [
  { cells: ['NAPI poll 裡的網卡 driver', 'napi_gro_receive()'] }, { cells: ['softirq 裡、不要 GRO', 'netif_receive_skb()'] }, { cells: ['軟體裝置、非 NAPI 的脈絡', 'netif_rx()（經 backlog，多一次排隊）'] } ] })
.conclude('<b>手法：用佇列切斷遞迴。</b>新的網卡 driver 用 NAPI，不用 <code>netif_rx()</code>。',
  { proof: 'ftrace 一個 <code>ping 127.0.0.1</code>：<code>loopback_xmit → __netif_rx → enqueue_to_backlog → process_backlog → __netif_receive_skb</code>。', cite: ['net/core/dev.c', 'Modern NIC'] })

.section('選對分流手段', {
  goal: '遇到「單一 CPU 滿載」時知道先看什麼、能調什麼。',
  problem: 'RSS、RPS、RFS、threaded NAPI 解的不是同一個問題。開錯了只會多付跨 CPU 的成本。' })
.p('先找瓶頸在哪一段。<code>/proc/interrupts</code> 看中斷落在哪顆 CPU。<code>/proc/softirqs</code> 的 <code>NET_RX</code> 看 softirq 在哪跑。<code>softnet_stat</code> 看有沒有丟包或用完 budget。')
.fig({ type: 'table', id: 'pick', title: '各手段做了什麼', cols: ['手段', '分的是什麼', '限制'], rows: [
  { cells: ['RSS', '硬體把流分到多個佇列', '要網卡支援；一條流仍在一個佇列'] }, { cells: ['RPS', '軟體把協定處理分到其他 CPU', 'GRO 和 driver 仍在中斷 CPU；要付 IPI'] }, { cells: ['RFS', '讓協定處理跟著應用程式', '多一張表；換 CPU 有條件'] }, { cells: ['threaded NAPI', 'poll 本身變 thread，可綁 CPU', '多排程成本'] } ] })
.p('<code>scaling.rst</code> 的建議：多佇列裝置若 RSS 已讓每顆 CPU 一個佇列，RPS 多半多餘。', { cite: ['Documentation/networking/scaling.rst', 'For a multi-queue system, if RSS is configured so that a hardware'] })
.conclude('<b>同一條流的協定處理不會同時分到多顆 CPU。</b>上面這些手段以「流」為單位（RPS 最多把 driver 和協定處理拆到兩顆）。單一大流量要靠 GRO 和 offload 降低每位元組成本。',
  { proof: '本章的 RPS 實驗：一條下載連線的 943 次傳遞全部到同一顆 <code>cpu001</code>。' })

.section('在處理不完時知道丟在哪', {
  goal: '掉包時能從計數器指出是哪一層丟的。',
  problem: '收得比處理快時一定要丟。丟得不明不白就沒辦法調。' })
.p('backlog 有上限 <code>netdev_max_backlog</code>（預設 1000）。佇列過半時，<b>flow limit</b>（要另外開）會先丟大流量那幾條，保護小流量。', { cite: ['net/core/hotdata.c', '.max_backlog = 1000,'] })
.code({ file: D, fn: 'static int enqueue_to_backlog(struct sk_buff *skb, int cpu,', from: 'cpu_backlog_drop:', to: 'return NET_RX_DROP;', title: 'enqueue_to_backlog()：丟棄路徑', focus: { r: 'reason = SKB_DROP_REASON_CPU_BACKLOG;', c: 'numa_drop_add(&sd->drop_counters, 1);', f: 'kfree_skb_reason(skb, reason);' } })
.fig({ type: 'table', id: 'where', title: '收包路徑上的計數器', cols: ['看哪裡', '表示'], rows: [
  { cells: ['ethtool -S 的 drops', '裝置或 driver 丟'] }, { cells: ['/proc/net/dev 的 drop', 'driver 丟的，加上 kernel 丟的（backlog 滿、沒有協定接手）'] }, { cells: ['softnet_stat 第 2 欄', 'backlog 滿'] }, { cells: ['softnet_stat 第 3 欄', 'net_rx_action 用完 budget 或時間（不是丟包）'] }, { cells: ['skb:kfree_skb 的 reason', '協定層丟的原因'] } ] })
.p('<code>softnet_stat</code> 一行一顆 CPU，欄位是十六進位。第 1 欄是處理過的數量。', { cite: [['net/core/net-procfs.c', 'READ_ONCE(sd->time_squeeze), 0,'], ['net/core/dev.c', 'dev_core_stats_rx_dropped_inc(skb->dev);', 5659], ['net/core/dev.c', 'dev_core_stats_rx_dropped_inc(skb->dev);', 6427]] })
.conclude('<b>手法：每個丟棄點都有自己的計數器和原因碼。</b>自己加丟棄路徑時照做。',
  { proof: '本章所有量測中，兩顆 CPU 的 <code>softnet_stat</code> 第 2 欄都是 <code>00000000</code>。' })

.verify('<p>跑 <code>apps/ch18-lab/measure.sh steer</code>：</p>' +
 '<pre>--- loopback\nloopback_xmit &lt;-dev_hard_start_xmit\n__netif_rx &lt;-loopback_xmit\nenqueue_to_backlog &lt;-netif_rx_internal\nprocess_backlog &lt;-__napi_poll\n--- rps_cpus=0\n  virtio0-input.0 中斷 1 → 910（全在 CPU0）\ncpu[000]=910\n--- rps_cpus=2\n  virtio0-input.0 中斷 910 → 1847（全在 CPU0）\ncpu[001]=943</pre>' +
 '<p>（輸出經過精簡。）對照目標：中斷沒有動，協定處理整批搬到 CPU1。這是一條連線，RPS 只能搬它，不能拆它。</p>')
.emit();
