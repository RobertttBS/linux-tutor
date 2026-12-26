'use strict';
const { P, r, series } = require('./_common.js');
const D = 'net/core/dev.c';
const V = 'drivers/net/virtio_net.c';
const S = 'net/sched/sch_generic.c';
const L = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, anchor: 'start', ...o });
const bar = (x1, x2, y, label, tone = 'plain') => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, label, tone });

P.chapter({ series, n: 5 })
.recall('前面四回跟著封包從網卡走到 IP 層。反方向的起點是上層把 header 都 push 好，呼叫 <code>dev_queue_xmit()</code>。')

.section('讓 stack 不需要認識任何一張網卡', {
  goal: '協定層對所有裝置做同一件事，差異全部藏在 driver 提供的函式表後面。',
  problem: '網卡千百種：佇列數不同、有的能算 checksum、loopback 和隧道根本沒有硬體。協定層不能有任何一行「如果是 virtio」。' })
.p('每個介面是一個 <code>struct net_device</code>（GDB 量到 2752 位元組）。driver 能做的事放在 <code>net_device_ops</code> 函式表：')
.code({ file: V, fn: 'static const struct net_device_ops virtnet_netdev = {', from: '.ndo_open            = virtnet_open,', to: '.ndo_start_xmit      = start_xmit,', title: 'virtnet_netdev（節錄）', focus: { o: '.ndo_open            = virtnet_open,', x: { has: '.ndo_start_xmit      = start_xmit,', refs: ['o-x'] } } })
.p('<code>virtio_net</code> 的 probe 依裝置回報的佇列數配置 <code>net_device</code>，再掛上函式表，最後註冊：')
.code({ file: V, fn: 'static int virtnet_probe(struct virtio_device *vdev)', from: '/* Allocate ourselves a network device with room for our info */', to: 'dev->netdev_ops = &virtnet_netdev;', title: 'virtnet_probe()（節錄）',
  focus: { a: 'dev = alloc_etherdev_mq(sizeof(struct virtnet_info), max_queue_pairs);', ops: 'dev->netdev_ops = &virtnet_netdev;' } })
.p('<code>alloc_etherdev_mq()</code> 一次配好 <code>net_device</code> 加 driver 私有資料（<code>netdev_priv()</code> 取得）。一張網卡可以有多對 TX/RX 佇列，每個 TX 佇列是一個 <code>struct netdev_queue</code>，各有自己的鎖、停止旗標和 qdisc。')
.fig({ type: 'struct', id: 'nd', name: 'net_device 跟收送有關的部分', fields: [
  { id: 'o-ops', name: 'netdev_ops', note: '函式表' }, { id: 'o-x', name: '→ ndo_start_xmit', note: '送一個 skb', cls: 'hot' }, { id: 'o-txq', name: '_tx[]', note: '每個 TX 佇列：鎖、state、qdisc' }, { id: 'o-rxq', name: '_rx[]', note: '每個 RX 佇列：RPS 設定' }, { id: 'o-napi', name: 'napi_list', note: 'virtio：每對佇列兩個 napi' } ] })
.aside('<p>註冊之後，裝置立刻可能被使用者打開。所以 <code>register_netdev()</code> 之前，ops、佇列、feature 旗標都要準備好。<code>register_netdev()</code> 自己拿 rtnl 鎖；已經持有鎖時改呼叫 <code>register_netdevice()</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：一個函式表加一塊私有資料，就是 C 的虛擬介面。</b>',
  { proof: 'GDB 看到 virtio 網卡註冊時 <code>num_tx_queues=1 num_rx_queues=1</code>，開啟後 <code>napi_list</code> 上是 <code>virtnet_poll_tx</code> 和 <code>virtnet_poll</code>。' })

.section('讓控制操作彼此不打架', {
  goal: '知道改介面設定時 driver 的函式是在哪把鎖底下被呼叫。',
  problem: '開關介面、改 MTU、改佇列數會同時從多個使用者程式來。資料路徑又不能為此加鎖。' })
.p('歷史上全部用一把全域的 <code>rtnl_lock</code>。現在不完全是了：有些 driver 是「ops locked」，改用每個裝置自己的 instance lock。kernel 用一個 helper 選：')
.code({ file: 'include/net/netdev_lock.h', fn: 'static inline bool netdev_need_ops_lock(const struct net_device *dev)', focus: { r: 'bool ret = dev->request_ops_lock || !!dev->queue_mgmt_ops;' } })
.code({ file: 'include/net/netdev_lock.h', fn: 'static inline void netdev_lock_ops_compat(struct net_device *dev)', focus: { l: 'netdev_lock(dev);', r: 'rtnl_lock();' } })
.p('driver 主動要求（<code>request_ops_lock</code>）、實作佇列管理或 shaper，就走 instance lock。其他照舊走 rtnl。<code>virtio_net</code> 三者都沒有。', { cite: ['Documentation/networking/netdevices.rst', 'For device drivers that implement shaping or queue management APIs, all control'] })
.p('另外，<code>napi_struct</code> 後半段的欄位由 instance lock 保護，跟 ops locked 無關。所以 <code>napi_enable()</code> 自己會拿它。')
.fig({ type: 'table', id: 'lk', title: '控制路徑的鎖', cols: ['driver 類型', 'ndo_open 等在哪把鎖下'], rows: [ { cells: ['一般（virtio_net）', 'rtnl_lock'] }, { cells: ['ops locked', 'netdev instance lock（多數 ndo 仍同時持 rtnl；ethtool_ops 預設只持 instance lock）'] } ] })
.conclude('<b>改 driver 前先確認它是不是 ops locked。</b>在 ops locked 路徑上假設「rtnl 一定拿著」是錯的。',
  { proof: 'GDB 停在 <code>virtnet_open</code>：<code>rtnl_held=1 instance_lock_held=0</code>；註冊時 <code>ops_locked_request=0 queue_mgmt_ops=0</code>。' })

.section('讓送出的封包先找到佇列', {
  goal: '決定走哪個 TX 佇列、要不要經過排隊規則（qdisc）。',
  problem: '多佇列裝置要分散到各佇列；同一條連線最好固定同一個佇列免得亂序。裝置忙的時候封包要有地方排。' })
.code({ file: D, fn: 'int __dev_queue_xmit(struct sk_buff *skb, struct net_device *sb_dev)', from: 'if (!txq)', to: 'if (q->enqueue) {', title: '__dev_queue_xmit()（節錄）',
  focus: { pick: 'txq = netdev_core_pick_tx(dev, skb, sb_dev);', q: 'q = rcu_dereference_bh(txq->qdisc);', has: 'if (q->enqueue) {' } })
.p('<code>netdev_core_pick_tx()</code>：只有一個佇列就是 0。多個時先問 driver 的 <code>ndo_select_queue</code>；沒有就用 socket 上次用的、XPS（依 CPU 選）或 flow hash。', { cite: ['net/core/dev.c', 'int new_index = get_xps_queue(dev, sb_dev, skb);'] })
.p('<code>qdisc</code> 是排隊規則，掛在每個 TX 佇列上。多佇列裝置預設掛 <code>mq</code>（每個佇列各一個子 qdisc），單佇列直接掛預設的 <code>pfifo_fast</code>。loopback、tunnel 這類虛擬裝置是 <code>noqueue</code>，沒有 <code>enqueue</code>，直接呼叫 driver。', { cite: ['net/sched/sch_generic.c', 'qdisc = qdisc_create_dflt(txq, &mq_qdisc_ops, TC_H_ROOT, NULL);'] })
.p('這段之前還有 egress 的 netfilter 和 tc hook。封包可能在那裡就被丟掉或轉走。')
.fig({ type: 'flow', id: 'px', title: '送出的兩條路', nodes: [
  { id: 'x', label: '__dev_queue_xmit', kind: 'code', col: 1, row: 1 }, { id: 'y', label: 'qdisc', sub: 'pfifo_fast 等', kind: 'mem', col: 2, row: 1 }, { id: 'z', label: 'ndo_start_xmit', sub: 'driver', kind: 'code', col: 3, row: 1 }, { id: 'w', label: 'noqueue', sub: 'loopback 直接送', kind: 'note', col: 2, row: 2 } ],
  edges: [ { from: 'x', to: 'y', kind: 'data' }, { from: 'y', to: 'z', kind: 'call' }, { from: 'x', to: 'w', kind: 'pass', route: 'vh' }, { from: 'w', to: 'z', kind: 'call', route: 'hv' } ] })
.conclude('送出路徑是「選佇列 → qdisc → driver」。<b>手法：排隊政策做成可抽換的物件，資料路徑只呼叫 enqueue。</b>',
  { proof: 'VM 裡 <code>tc qdisc show dev eth0</code> 是 <code>pfifo_fast 0: root</code>（單佇列所以不是 mq）。' })

.section('讓很多 CPU 同時送也不必每次搶大鎖', {
  goal: '佇列空的時候直接送；有競爭時，讓一個 CPU 幫大家把佇列清掉。',
  problem: '很多 CPU 往同一個佇列送。每個封包都「拿鎖、入隊、出隊、放鎖」的話，鎖的 cache line 在 CPU 間來回彈。多數時候佇列其實是空的。' })
.p('<code>pfifo_fast</code> 是不用 qdisc 大鎖的（<code>TCQ_F_NOLOCK</code>）。空佇列走捷徑：')
.code({ file: D, fn: 'static inline int __dev_xmit_skb(struct sk_buff *skb, struct Qdisc *q,', from: 'if (q->flags & TCQ_F_NOLOCK) {', to: 'to_free2 = qdisc_run(q);', title: '__dev_xmit_skb()：NOLOCK qdisc（節錄）',
  focus: { by: 'if (q->flags & TCQ_F_CAN_BYPASS && nolock_qdisc_is_empty(q) &&', direct: 'if (sch_direct_xmit(skb, q, dev, txq, NULL, true) &&', enq: { has: 'rc = dev_qdisc_enqueue(skb, q, &to_free, txq);', near: 4420 } } })
.p('<code>qdisc_run_begin()</code> 保證同一時間只有一個 CPU 在清這個 qdisc。其他人入隊後就能走。拿鎖型的 qdisc 則把 skb 先丟進無鎖的 <code>defer_list</code>，第一個丟的人負責拿鎖處理整串。', { cite: ['net/core/dev.c', '* If defer_list was not empty, we know the cpu which queued'] })
.p('下圖看 CPU0 還在送的時候，CPU1 和 CPU2 做了什麼：')
.fig({ type: 'timeline', id: 'help', title: '一顆 CPU 負責清佇列，其他人入隊就走',
  alt: 'CPU0 正在送自己的封包時，CPU1 和 CPU2 各把一個封包放進佇列就離開；CPU0 送完自己的，再把佇列裡的兩個也送掉',
  width: 390, height: 250, legend: '不按比例，畫的是 pfifo_fast，一開始佇列是空的。',
  items: { h: L(60, 18, '時間 →'), l0: L(12, 54, 'CPU0'), l1: L(12, 98, 'CPU1'), l2: L(12, 142, 'CPU2'), l3: L(12, 186, '佇列'),
    a: bar(60, 206, 54, '送自己的封包'), b: bar(210, 340, 54, '把 1、2 也送掉', 'ok'),
    c: bar(80, 136, 98, '放入 1', 'accent'), c2: bar(140, 340, 98, '離開，做別的事', 'mute'),
    d: bar(140, 196, 142, '放入 2', 'accent'), d2: bar(200, 340, 142, '離開，做別的事', 'mute'),
    q0: bar(60, 132, 186, '空的', 'mute'), q1: bar(136, 192, 186, '1', 'accent'), q2: bar(196, 256, 186, '1、2', 'accent'), q3: bar(260, 340, 186, '空的', 'mute'),
    r: L(12, 228, 'CPU1、CPU2 都不用等 CPU0 送完', { tone: 'ok' }) },
  edges: {}, hot: ['b', 'c', 'd'] })
.p('CPU1 搶不到時會設 <code>MISSED</code>。CPU0 放手時看到它還設著，就再排一次，和第 3 回的 <code>MISSED</code> 是同一招。', { cite: ['include/net/sch_generic.h', 'if (test_and_set_bit(__QDISC_STATE_MISSED, &qdisc->state))'] })
.p('真正交給 driver 前，拿的是<b>這個 TX 佇列</b>的鎖：')
.code({ file: S, fn: 'bool sch_direct_xmit(struct sk_buff *skb, struct Qdisc *q,', from: 'if (validate)', to: 'HARD_TX_UNLOCK(dev, txq);', title: 'sch_direct_xmit()（節錄）',
  skip: [['#ifdef CONFIG_XFRM_OFFLOAD', '#endif']],
  focus: { v: 'skb = validate_xmit_skb_list(skb, dev, &again);', l: 'HARD_TX_LOCK(dev, txq, smp_processor_id());', s: 'if (!netif_xmit_frozen_or_stopped(txq))', x: 'skb = dev_hard_start_xmit(skb, dev, txq, &ret);' } })
.p('<code>validate_xmit_skb_list()</code> 在鎖外面做裝置做不到的事：軟體 checksum、軟體 GSO 分段、線性化。driver 收到的 skb 保證符合它宣告的 <code>features</code>。', { cite: ['net/core/dev.c', 'static struct sk_buff *validate_xmit_skb(struct sk_buff *skb, struct net_device *dev, bool *again)'] })
.p('清佇列也有上限，跟 NAPI 一樣的道理：')
.code({ file: S, fn: 'void __qdisc_run(struct Qdisc *q)', focus: { q: 'int quota = READ_ONCE(net_hotdata.dev_tx_weight);', y: '__netif_schedule(q);' } })
.p('送滿 <code>dev_tx_weight</code>（64）個就停手，剩下的由 <code>NET_TX_SOFTIRQ</code> 接手（<code>pfifo_fast</code> 走上面那支：先記下 <code>MISSED</code>，放手時才排程），不讓一個送資料的 thread 幫全世界做苦工。')
.conclude('driver 的 <code>ndo_start_xmit</code> 在 <code>__netif_tx_lock</code> 和 BH 關閉下執行。<b>同一個 TX 佇列不會並行進入。</b>（<code>dev-&gt;lltx</code> 的軟體裝置例外。）',
  { proof: '上傳 8 MiB：ftrace 的 <code>start_xmit</code> 旗標欄是 <code>b..2.</code> 或 <code>b.s3.</code>，BH 都關著。', cite: ['Documentation/networking/netdevices.rst', 'Synchronization: __netif_tx_lock spinlock.'] })

.section('讓 driver 把封包放上 ring 並通知裝置', {
  goal: 'skb 的位址交給裝置，裝置知道有新工作。',
  problem: '通知裝置（敲 doorbell／kick）在虛擬機上要離開 guest，很貴。連續送很多封包時，不該每個都敲。' })
.code({ file: V, fn: 'static netdev_tx_t start_xmit(struct sk_buff *skb, struct net_device *dev)', from: '/* Try to transmit */', to: 'err = xmit_skb(sq, skb, !use_napi);', title: 'start_xmit()：放上 ring', focus: { x: 'err = xmit_skb(sq, skb, !use_napi);' } })
.code({ file: V, fn: 'static netdev_tx_t start_xmit(struct sk_buff *skb, struct net_device *dev)', from: 'if (use_napi)', fromNear: 3432, to: 'return NETDEV_TX_OK;', toNear: 3450, title: 'start_xmit()：停佇列與 kick（節錄）',
  focus: { stop: 'tx_may_stop(vi, dev, sq);', k: 'kick = use_napi ? __netdev_tx_sent_queue(txq, skb->len, xmit_more) :', n: 'if (virtqueue_kick_prepare(sq->vq) && virtqueue_notify(sq->vq)) {' } })
.p('<code>netdev_xmit_more()</code> 為真表示後面馬上還有封包，這次不敲。<code>__netdev_tx_sent_queue()</code> 同時把位元組數記給 BQL，回傳要不要敲。')
.p('例外：<code>xmit_more</code> 為真但佇列已經停了，仍然要敲。後面不會再有封包來幫忙敲，裝置不知道有工作，就不會完成，佇列也不會被叫醒。所以條件是 <code>!xmit_more || netif_xmit_stopped(txq)</code>；BQL 版本在 <code>__netdev_tx_sent_queue()</code> 裡做同樣的事。', { cite: [['drivers/net/virtio_net.c', '!xmit_more || netif_xmit_stopped(txq);', 3435], ['include/linux/netdevice.h', 'return netif_tx_queue_stopped(dev_queue);', 3989]] })
.p('回傳值只有兩種正常意義。<code>NETDEV_TX_OK</code>：skb 歸 driver 了（即使丟掉也回這個）。<code>NETDEV_TX_BUSY</code>：沒收，kernel 重排。後者視為錯誤路徑：driver 應該在 ring 快滿時<b>事先停佇列</b>。', { cite: ['Documentation/networking/driver.rst', 'The ndo_start_xmit method must not return NETDEV_TX_BUSY under'] })
.conclude('<b>手法：能合併的通知就合併（<code>xmit_more</code>），但佇列停了一定要敲。</b>',
  { proof: '上傳量測：<code>start_xmit</code> 7302 次，<code>tx0_kicks=4593</code>。' })

.section('在裝置送完之後回收', {
  goal: '裝置讀完資料後，skb 才釋放，並且回報送完多少。',
  problem: '<code>start_xmit</code> 回傳時，裝置還沒讀資料（DMA 是非同步的）。太早釋放就送出垃圾。' })
.p('裝置用完緩衝區後發 TX 中斷。<code>skb_xmit_done()</code> 一樣只排 napi，由 <code>virtnet_poll_tx()</code> 回收。下圖看 skb 要留到什麼時候：')
.fig({ type: 'timeline', id: 'done', title: '送出函式回傳了，封包的記憶體還不能放',
  alt: 'start_xmit 很快回傳，網卡之後才讀封包資料，讀完發完成中斷，poll 回收時才釋放 skb',
  width: 390, height: 246, legend: '不按比例。完成中斷只負責排程，釋放是「回收」這一格做的事，在 virtnet_poll_tx() 裡。',
  items: { v1: { shape: 'vline', x: 142, y: 108, h: 148 }, n1: L(142, 20, '回傳 OK', { anchor: 'middle' }), v2: { shape: 'vline', x: 272, y: 108, h: 148 }, n2: L(272, 20, '完成中斷', { anchor: 'middle' }),
    l1: L(12, 60, 'CPU'), l2: L(12, 110, '網卡'), l3: L(12, 160, 'skb'),
    a: bar(56, 138, 60, '放上 ring'), a2: bar(146, 268, 60, '做別的事', 'mute'), p: bar(276, 346, 60, '回收', 'ok'),
    b: bar(168, 268, 110, '讀封包資料', 'accent'), c: bar(56, 311, 160, '還不能釋放', 'warn'),
    r: L(12, 212, '假設「回傳 OK」就釋放：網卡會讀到垃圾', { tone: 'red' }) },
  edges: {}, hot: ['c', 'b'] })
.p('所以釋放的動作放在回收這一步，不在 <code>start_xmit</code>：')
.code({ file: V, fn: 'static int virtnet_poll_tx(struct napi_struct *napi, int budget)', from: 'txq = netdev_get_tx_queue(vi->dev, index);', to: 'virtnet_tx_wake_queue(vi, sq);', title: 'virtnet_poll_tx()（節錄）',
  focus: { l: '__netif_tx_lock(txq, raw_smp_processor_id());', f: 'free_old_xmit(sq, txq, !!budget);', w: 'virtnet_tx_wake_queue(vi, sq);' } })
.code({ file: V, fn: 'static void __free_old_xmit(struct send_queue *sq, struct netdev_queue *txq,', from: 'while ((ptr = virtqueue_get_buf(sq->vq, &len)) != NULL) {', to: 'napi_consume_skb(skb, in_napi);', title: '__free_old_xmit()（節錄）',
  focus: { get: 'while ((ptr = virtqueue_get_buf(sq->vq, &len)) != NULL) {', free: 'napi_consume_skb(skb, in_napi);' } })
.p('回收不只走這條。收包的 <code>virtnet_poll()</code> 開頭也呼叫 <code>virtnet_poll_cleantx()</code>：拿得到 tx lock 就順手回收同一對佇列的 TX，空間夠了也叫醒。', { cite: ['drivers/net/virtio_net.c', 'if (__netif_tx_trylock(txq)) {', 3012] })
.p('迴圈結束後呼叫一次 <code>netdev_tx_completed_queue()</code> 回報總數。<code>napi_consume_skb()</code> 的第二個參數告訴它在不在 NAPI 裡，在的話可以走更快的回收路徑。', { cite: ['drivers/net/virtio_net.c', 'netdev_tx_completed_queue(txq, stats->napi_packets, stats->napi_bytes);'] })
.p('送完回收也影響 socket：skb 釋放時 destructor 才把 <code>sk_wmem_alloc</code> 扣掉。driver 遲遲不回收，送端 socket 就卡住。', { cite: ['Documentation/networking/driver.rst', 'This error can deadlock sockets waiting for send buffer room'] })
.conclude('<b>手法：非同步硬體的物件，壽命結束點是「完成通知」，不是「提交成功」。</b>',
  { proof: '上傳量測：<code>skb_xmit_done</code> 3993 次、<code>virtnet_poll_tx</code> 3826 次，結束時 BQL <code>inflight=0</code>。' })

.section('在裝置忙不過來時停住又不會卡死', {
  goal: 'ring 快滿時 stack 停止往下送，空出來後一定有人叫醒它。',
  problem: '停和叫醒在不同 CPU 上跑（送的路徑和完成中斷）。順序稍有不對，就會「停了之後沒人叫醒」，佇列永遠停住。' })
.p('佇列的 state 有兩個獨立的停止位：')
.code({ file: 'include/linux/netdevice.h', fn: 'enum netdev_queue_state_t {', focus: { d: '__QUEUE_STATE_DRV_XOFF,', s: '__QUEUE_STATE_STACK_XOFF,' } })
.p('<code>DRV_XOFF</code> 是 driver 停的（ring 滿）。<code>STACK_XOFF</code> 是 BQL 停的（在飛的位元組太多）。任一個設著就不送。先看誰停、誰叫醒，再看各自的程式碼：')
.fig({ type: 'table', id: 'xoff', title: '誰停、誰叫醒', cols: ['位元', '停的地方', '叫醒的地方'], rows: [
  { cells: ['DRV_XOFF', 'ndo_start_xmit：ring 快滿', 'TX 完成：netif_tx_<wbr>wake_queue'] }, { cells: ['STACK_XOFF', 'netdev_tx_<wbr>sent_queue：超過 BQL limit', 'TX 完成：netdev_tx_<wbr>completed_queue'] } ] })
.p('先看 <code>DRV_XOFF</code>。driver 發現空位不夠就停：')
.code({ file: V, fn: 'static bool tx_may_stop(struct virtnet_info *vi,', from: 'if (sq->vq->num_free < MAX_SKB_FRAGS + 2) {', to: 'netif_tx_stop_queue(txq);', title: 'tx_may_stop()（節錄）', focus: { c: 'if (sq->vq->num_free < MAX_SKB_FRAGS + 2) {', s: 'netif_tx_stop_queue(txq);' } })
.p('留 <code>MAX_SKB_FRAGS + 2</code> 格，保證下一個最多 frag 的 skb 放得下。停完之後 driver 重新開 TX 中斷並再檢查一次，原因和第 3 回「開中斷後再看一次」相同。新 driver 不用手寫，用 <code>netif_txq_maybe_stop()</code>，它內建「停、barrier、再查」。完成端要配 <code>netif_txq_completed_wake()</code>，兩個 barrier 才成對。', { cite: ['include/net/netdev_queues.h', '* The netif_txq_maybe_stop() and __netif_txq_completed_wake()'] })
.p('<code>virtio_net</code> 沒用這組 helper。它的停和叫醒都在 <code>__netif_tx_lock</code> 下：<code>start_xmit</code> 本來就持有，<code>virtnet_poll_tx()</code> 自己拿，<code>virtnet_poll_cleantx()</code> 用 trylock。兩邊不會同時執行。helper 是給完成端不拿鎖的 driver。下圖比較回收得早和回收得晚：')
.fig({ type: 'timeline', id: 'race', title: '停下來之後再看一次，就不會停了沒人叫醒',
  alt: '第一種情形：完成端先回收完，看到佇列沒停就離開，送出端停下後再看一次，看到空位就自己重開。第二種情形：送出端先停，再看仍沒空位就離開，完成端回收後看到停止位，叫醒佇列',
  width: 390, height: 352, legend: '「停」是停佇列，不按比例。畫的是完成端不拿鎖的 helper，virtio_net 兩邊都拿鎖，不會這樣交錯。「全回收」表示 ring 裡沒有還在送的封包，之後不會再有完成中斷。',
  items: { t1: L(12, 18, '回收得早：送出端自己發現', { tone: 'ok' }), h: L(330, 18, '時間 →'), l1: L(12, 54, '送出'), l2: L(12, 98, '完成'),
    a1: bar(52, 122, 54, 'ring 快滿'), b1: bar(126, 173, 98, '全回收', 'ok'), b2: bar(177, 243, 98, '看：沒停', 'mute'), a2: bar(247, 280, 54, '停', 'warn'), a3: bar(284, 384, 54, '再看：有空位', 'ok'),
    r1: L(12, 136, '送出端自己重開佇列'), r0: L(12, 162, '假設不再看：完成端已看過，沒人會叫醒', { tone: 'red' }),
    t2: L(12, 214, '回收得晚：完成端來叫醒', { tone: 'ok' }), l3: L(12, 250, '送出'), l4: L(12, 294, '完成'),
    c1: bar(52, 122, 250, 'ring 快滿'), c2: bar(126, 158, 250, '停', 'warn'), c3: bar(162, 240, 250, '再看：還滿', 'mute'), d1: bar(244, 298, 294, '全回收', 'ok'), d2: bar(302, 384, 294, '停著：叫醒', 'ok'),
    r2: L(12, 332, '送出端停著離開，由完成端重開佇列') },
  edges: {}, hot: ['a3', 'd2'] })
.p('兩邊的相對快慢不固定，但都是「先寫自己的、barrier、再讀對方的」，所以至少一邊看得到對方。送出端的 barrier 是 <code>smp_mb__after_atomic()</code>，完成端的在 <code>netdev_txq_completed_mb()</code> 裡。barrier 為什麼要兩邊都有見 Ch9 第 2 回，拿同一把鎖的做法見 Ch14 第 5 回。', { cite: [['include/net/netdev_queues.h', '* Pairs with a barrier in __netif_txq_completed_wake(). '], ['include/net/netdev_queues.h', 'netdev_txq_completed_mb(txq, pkts, bytes);']] })
.p('叫醒要清位元，還要讓 qdisc 再跑一次：')
.code({ file: D, fn: 'void netif_tx_wake_queue(struct netdev_queue *dev_queue)', focus: { c: 'if (test_and_clear_bit(__QUEUE_STATE_DRV_XOFF, &dev_queue->state)) {', s: '__netif_schedule(q);' } })
.p('BQL 的對應部分：送出時超過上限就設 <code>STACK_XOFF</code>，設完用 barrier 再查一次；完成時算出有餘裕才清掉並排程。上限由 <code>dql</code> 依實際完成速度自動調整。')
.code({ file: 'include/linux/netdevice.h', fn: 'static inline void netdev_tx_sent_queue(struct netdev_queue *dev_queue,', from: 'set_bit(__QUEUE_STATE_STACK_XOFF, &dev_queue->state);', to: 'clear_bit(__QUEUE_STATE_STACK_XOFF, &dev_queue->state);', title: 'netdev_tx_sent_queue()（節錄）',
  focus: { s: 'set_bit(__QUEUE_STATE_STACK_XOFF, &dev_queue->state);', b: 'smp_mb__after_atomic();', re: 'if (unlikely(dql_avail(&dev_queue->dql) >= 0))' } })
.conclude('<b>手法：沒有共同的鎖時，設「我停了」的旗標，memory barrier，再查一次條件。</b>常見錯法：停佇列後不重查，偶發性整個佇列不動。',
  { proof: 'BQL 的 <code>limit</code> 在上傳前是 90，上傳後是 49210，<code>inflight=0</code>。這次實驗沒有觸發 <code>DRV_XOFF</code>（<code>netif_tx_wake_queue</code> 0 次）。' })

.verify('<p>跑 <code>apps/ch18-lab/measure.sh tx</code>（上傳 8 MiB）：</p>' +
 '<pre>start_xmit=7302\nskb_xmit_done=3993\nvirtnet_poll_tx=3826\nnetif_tx_wake_queue=0\nnet_dev_start_xmit=7302 max_len=1514 gso=0 ip_summed0=7302\nbql limit_after=49210 inflight=0\ntx0_kicks=4593</pre>' +
 '<p>這台的 user 模式網路不提供 checksum 和分段 offload（<code>features_sg=0 features_hwcsum=0</code>），所以每個 skb 不超過 1514 位元組，checksum 在送進 driver 前已經算好。有 TSO 的實機上，driver 會直接收到幾十 KB 的 GSO skb。</p>')
.next('目前所有事都發生在收到中斷的那顆 CPU。下回看怎麼分給別的 CPU。')
.emit();
