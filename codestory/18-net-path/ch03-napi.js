'use strict';
const W = { href: '../../codeviz/18-net-path/packet.html', label: '逐步看：一個封包從中斷到 IP 層，每步的執行脈絡和 skb->data' };
const { P, r, series } = require('./_common.js');
const D = 'net/core/dev.c';
const V = 'drivers/net/virtio_net.c';
// 圖的座標小工具
const T = (x, y, label, o = {}) => ({ shape: 'text', x, y, label, size: 14, ...o });
const L = (x, y, label, o = {}) => T(x, y, label, { anchor: 'start', ...o });
const B = (x, y, w, h, label, o = {}) => ({ shape: 'box', x, y, w, h, label, ...o });
const VL = (x, y, h) => ({ shape: 'vline', x, y, h });
const C = (x, y, tone) => ({ shape: 'circle', x, y, r: 8, tone });
const bar = (x1, x2, y, label, tone) => ({ shape: 'bar', x: x1, y, w: x2 - x1, h: 28, ...(label ? { label } : {}), tone });

P.chapter({ series, n: 3 })
.recall('前兩回看的是封包在記憶體裡的樣子。現在看它怎麼進來。<code>virtio_net</code> 的收包緩衝區由 driver 事先放進一個 ring，裝置填好之後用中斷通知。')

.section('讓中斷只負責叫人', {
  goal: '收包中斷的處理只做兩件事：關掉這個佇列的中斷，排定之後來輪詢。',
  problem: '每個封包一次中斷，高流量時 CPU 一直在進出中斷，沒空處理封包。更糟的是處理不完時中斷還在來，做到一半的工作一直被打斷。' })
.p('Linux 的做法叫 <b>NAPI</b>。每個佇列有一個 <code>struct napi_struct</code>，裡面有 driver 的 <code>poll</code> 函式。中斷來時 driver 只呼叫排程：')
.code({ walk: W, file: V, fn: 'static void skb_recv_done(struct virtqueue *rvq)', focus: { s: { has: 'virtqueue_napi_schedule(&rq->napi, rvq);', refs: ['np-sched'] } } })
.code({ file: V, fn: 'static void virtqueue_napi_schedule(struct napi_struct *napi,', focus: { prep: { has: 'if (napi_schedule_prep(napi)) {', refs: ['np-sched'] }, off: 'virtqueue_disable_cb(vq);', go: '__napi_schedule(napi);' } })
.p('順序有意義。<code>napi_schedule_prep()</code> 先搶到這個 napi 的所有權，搶到的人才關中斷、才把它掛上清單：')
.code({ file: D, fn: 'bool napi_schedule_prep(struct napi_struct *n)', focus: { dis: 'if (unlikely(val & NAPIF_STATE_DISABLE))', sched: 'new = val | NAPIF_STATE_SCHED;', miss: 'new |= (val & NAPIF_STATE_SCHED) / NAPIF_STATE_SCHED *', ret: 'return !(val & NAPIF_STATE_SCHED);' } })
.p('<code>NAPI_STATE_SCHED</code> 這個 bit 就是所有權。一個 <code>cmpxchg</code> 迴圈保證只有一個人搶到。已經有人擁有時，順手記一個 <code>MISSED</code>：「我來過，請再看一次」。')
.p('掛上清單那一步，選的是<b>目前這顆 CPU</b>：')
.code({ file: D, fn: 'static inline void ____napi_schedule(struct softnet_data *sd,', from: 'lockdep_assert_irqs_disabled();', to: 'raise_softirq_irqoff(NET_RX_SOFTIRQ);', title: '____napi_schedule()（節錄）',
  skip: [['/* Paired with smp_mb__before_atomic() in', '*/']],
  focus: { th: 'if (test_bit(NAPI_STATE_THREADED, &napi->state)) {', wake: 'wake_up_process(thread);', add: 'list_add_tail(&napi->poll_list, &sd->poll_list);', raise: 'raise_softirq_irqoff(NET_RX_SOFTIRQ);' } })
.p('每顆 CPU 有一個 <code>softnet_data</code>，裡面有一條 <code>poll_list</code>。一般模式是掛上去、舉起 <code>NET_RX_SOFTIRQ</code>（Ch8 的 softirq）。threaded 模式改成叫醒一條 kernel thread，下面再看。')
.p('看下圖右邊的迴圈：什麼時候才會回去等中斷。')
.fig({ type: 'tree', id: 'np', title: '收完才回去等中斷，用滿就再輪一次',
  alt: '硬中斷搶到 SCHED、關中斷、掛上清單，net_rx_action 呼叫 virtnet_poll；收不到 64 個就開中斷並放掉 SCHED，收滿 64 個就放回清單再輪一次',
  width: 390, height: 392, legend: '只畫一個佇列。整輪上限和 threaded 模式後面再說。',
  items: { irq: B(125, 32, 190, 48, '硬中斷', { sub: 'skb_recv_done' }), sched: B(125, 112, 190, 52, '搶到 SCHED，關中斷', { sub: '掛上 poll_list' }), soft: B(125, 194, 190, 48, 'net_rx_action', { sub: 'softirq' }), poll: B(125, 276, 190, 48, 'virtnet_poll', { sub: '最多收 64 個', tone: 'accent' }),
    again: B(322, 235, 116, 48, '放回清單', { sub: 'SCHED 不放', tone: 'warn' }), done: B(125, 362, 190, 48, '開中斷，放掉 SCHED', { sub: '等下一次中斷', tone: 'ok' }) },
  edges: { a: { from: 'irq', to: 'sched' }, b: { from: 'sched', to: 'soft' }, c: { from: 'soft', to: 'poll' }, d: { from: 'poll', to: 'done', label: '不到 64' }, e: { from: 'poll', to: 'again', label: '64 個' }, f: { from: 'again', to: 'soft' } }, hot: ['poll'] })
.p('一次最多收 64 個。用滿時不走最後一步：napi 帶著 <code>SCHED</code> 放回清單，下一輪再 poll，中斷一直關著。')
.conclude('中斷處理很短：搶所有權、關中斷、排隊。<b>手法：用一個 bit 當所有權，讓「誰可以碰這個佇列」不需要鎖。</b>',
  { proof: 'GDB 停在 <code>skb_recv_done</code> 時 <code>in_hardirq=1</code>；停在 <code>virtnet_poll</code> 時 <code>in_hardirq=0 in_serving_softirq=1</code>。' })

.section('讓輪詢有上限', {
  goal: '一個很忙的網卡不能霸占整顆 CPU，其他裝置和使用者程式也要輪得到。',
  problem: '輪詢迴圈「有封包就繼續收」的話，流量夠大就永遠不會結束。softirq 又不受排程器管，使用者 thread 會餓死。' })
.p('有兩層上限。第一層是單一 napi 的 <b>weight</b>（一般是 64）：呼叫 <code>poll</code> 時傳進去叫 budget。第二層是整輪 <code>net_rx_action</code> 的上限：')
.code({ file: D, fn: 'static __latent_entropy void net_rx_action(void)', from: 'unsigned long time_limit = jiffies +', to: 'int budget = READ_ONCE(net_hotdata.netdev_budget);', title: 'net_rx_action()：兩個上限',
  focus: { t: 'usecs_to_jiffies(READ_ONCE(net_hotdata.netdev_budget_usecs));', b: 'int budget = READ_ONCE(net_hotdata.netdev_budget);' } })
.p('預設值在 <code>net_hotdata</code>：<code>netdev_budget = 300</code> 個封包，<code>netdev_budget_usecs</code> 是 2 個 jiffy（HZ=250 時 8 ms）。兩個都能用 sysctl 改。', { cite: ['net/core/hotdata.c', '.netdev_budget_usecs = 2 * USEC_PER_SEC / HZ,'] })
.code({ file: D, fn: 'static __latent_entropy void net_rx_action(void)', from: 'n = list_first_entry(&list, struct napi_struct, poll_list);', to: 'break;', toNear: 8250, title: 'net_rx_action()：主迴圈（節錄）',
  focus: { p: 'budget -= napi_poll(n, &repoll);', lim: 'if (unlikely(budget <= 0 ||', sq: 'WRITE_ONCE(sd->time_squeeze, sd->time_squeeze + 1);' } })
.p('超過任一上限就離開，剩下的 napi 留在清單上、重新舉起 softirq。<code>time_squeeze</code> 記下「被迫中斷」的次數，在 <code>/proc/net/softnet_stat</code> 第三欄看得到。它一直增加表示收包跟不上。')
.p('重新舉起之後，softirq 會馬上再跑，所以光靠這兩層上限，使用者程式還輪不到。真正讓出 CPU 的是 softirq 自己的上限：超過期限（原始碼寫 2 ms，HZ=250 時是下一個 tick）、跑滿 10 輪，或有 thread 等著換上來，就不再重跑，改叫醒 <code>ksoftirqd</code>。它是一般 thread，和使用者程式一起由排程器分配時間（Ch8 第 3 回）。', { cite: [['kernel/softirq.c', 'if (time_before(jiffies, end) && !need_resched() &&'], ['kernel/softirq.c', '#define MAX_SOFTIRQ_RESTART 10']] })
.p('<code>__napi_poll()</code> 用回傳值判斷要不要再來：')
.code({ file: D, fn: 'static int __napi_poll(struct napi_struct *n, bool *repoll)', from: 'work = n->poll(n, weight);', to: 'if (likely(work < weight))', title: '__napi_poll()（節錄）',
  focus: { poll: 'work = n->poll(n, weight);', over: 'if (unlikely(work > weight))', less: 'if (likely(work < weight))' } })
.p('<b>這是 driver 和 kernel 之間的契約</b>。回傳值小於 budget：driver 已經自己呼叫過 <code>napi_complete_done()</code> 放掉所有權。回傳值等於 budget：所有權還在，kernel 會再叫一次，driver <b>不可以</b>開中斷。', { cite: ['Documentation/networking/napi.rst', 'the poll method should return exactly ``budget``. In that case,'] })
.conclude('<b>手法：批次處理加上限。用回傳值交代「做完了沒」。</b>常見錯法：回傳值等於 budget 卻又呼叫了 <code>napi_complete_done()</code>。',
  { proof: '下載 16 MiB：<code>rx_packets=11496</code>，RX napi 被 poll 982 次，<code>work</code> 加總正好 11496。沒有任何一次用滿 64（<code>work64=0</code>）。' })

.section('開中斷時不漏掉剛到的封包', {
  goal: '從「收完」切回「等中斷」的瞬間到達的封包，一定有人處理。',
  problem: '裝置只在「有新東西且中斷開著」時通知。driver 看到佇列空了、正要開中斷，這時封包到達。開了中斷之後裝置可能不再通知，封包就卡在那裡。' })
.p('<code>virtnet_poll()</code> 收得比 budget 少時，走這段收尾：')
.code({ file: V, fn: 'static bool virtqueue_napi_complete(struct napi_struct *napi,', focus: {
  en: 'opaque = virtqueue_enable_cb_prepare(vq);', done: 'if (napi_complete_done(napi, processed)) {', re: 'if (unlikely(virtqueue_poll(vq, opaque)))', again: 'virtqueue_napi_schedule(napi, vq);' } })
.p('四步：<b>先開中斷</b>（記下目前進度 <code>opaque</code>），<b>再放掉所有權</b>，<b>然後回頭看一次</b>有沒有新東西，<b>有就自己重新排程</b>。不管封包在哪一步到達，至少有一邊會看到。')
.p('另一個縫隙在 <code>napi_complete_done()</code> 自己：放掉 <code>SCHED</code> 之前有人呼叫過排程，留下 <code>MISSED</code>。')
.code({ file: D, fn: 'bool napi_complete_done(struct napi_struct *n, int work_done)', from: 'val = READ_ONCE(n->state);', to: 'return false;', toNear: 7100, title: 'napi_complete_done()（節錄）',
  focus: { keep: 'new |= (val & NAPIF_STATE_MISSED) / NAPIF_STATE_MISSED *', miss: 'if (unlikely(val & NAPIF_STATE_MISSED)) {', resched: '__napi_schedule(n);' } })
.p('有 <code>MISSED</code> 時 <code>SCHED</code> 不放掉，直接再排一次，回傳 <code>false</code>。driver 看到 <code>false</code> 就不能讓中斷開著：<code>virtio_net</code> 已經先開了，所以再關回去。')
.p('下面逐步看兩個 bit：收尾到一半又來一個封包時，誰記得它。')
.fig({ type: 'anim', id: 'own', title: '收尾途中到的封包，靠 MISSED 留下記號',
  alt: '動畫：中斷搶到 SCHED 並關中斷，收空後先開中斷；這時又來封包，搶不到 SCHED 就設 MISSED；放手時看到 MISSED，於是把中斷關回去，再輪一次',
  width: 390, height: 196, legend: '程式碼節錄自兩個函式，「放手了」那行是摘要。省略 threaded 模式和計時延後開中斷。灰色是 0、關、空或還沒做。',
  code: { cite: 'drivers/net/virtio_net.c',
    lines: ['/* 中斷：virtqueue_napi_schedule() */', 'if (napi_schedule_prep(napi)) {', '    virtqueue_disable_cb(vq);', '    __napi_schedule(napi);', '}', '/* 收尾：virtqueue_napi_complete() */', 'opaque = …_enable_cb_prepare(vq);', 'if (napi_complete_done(napi, …)) {', '    /* 放手了：再看一次佇列 */', '} else {', '    virtqueue_disable_cb(vq);', '}'],
    src: [[], null, null, null, null, [], 'opaque = virtqueue_enable_cb_prepare(vq);', 'if (napi_complete_done(napi, processed)) {', ['if (unlikely(virtqueue_poll(vq, opaque)))', 'virtqueue_napi_schedule(napi, vq);', 'else', 'return true;'], null, null, null] },
  items: { ir: B(68, 40, 116, 56, '開', { sub: '裝置中斷', tone: 'ok' }), sc: B(195, 40, 116, 56, '0', { sub: 'SCHED', tone: 'mute' }), mi: B(322, 40, 116, 56, '0', { sub: 'MISSED', tone: 'mute' }),
    q: B(105, 146, 190, 60, '1 個封包', { sub: '收包佇列', tone: 'warn' }), w: B(297, 146, 166, 60, '還沒輪詢', { sub: 'virtnet_poll', tone: 'mute' }) },
  edges: {},
  steps: [
    { say: '封包到，中斷進來。SCHED 是 0，中斷處理搶到它，變成 1。', line: 1, set: { sc: { label: '1', tone: 'accent' } }, hot: ['sc'] },
    { say: '搶到的人關掉裝置中斷。下一行才把 napi 掛上清單，等著被輪詢。', line: 2, set: { ir: { label: '關', tone: 'mute' } }, hot: ['ir'] },
    { say: '稍後 softirq 呼叫 virtnet_poll，把佇列收空。SCHED 還是 1。', set: { q: { label: '空', tone: 'mute' }, w: { label: '收空了', tone: 'accent' } }, hot: ['q', 'w'] },
    { say: '收尾第一件事是先開中斷。SCHED 還沒放。', line: 6, set: { ir: { label: '開', tone: 'ok' } }, hot: ['ir'] },
    { say: '剛好又到一個封包。中斷進來搶不到 SCHED，只把 MISSED 設成 1 就離開。', line: 1, set: { q: { label: '1 個封包', tone: 'warn' }, mi: { label: '1', tone: 'warn' } }, hot: ['mi', 'q'] },
    { say: '正要放手，看到 MISSED 是 1：把它清成 0，SCHED 留著，重新排程，回傳 false。', line: 7, set: { mi: { label: '0', tone: 'mute' } }, hot: ['mi'] },
    { say: 'driver 拿到 false，把剛打開的中斷再關回去。', line: 10, set: { ir: { label: '關', tone: 'mute' } }, hot: ['ir'] },
    { say: '因為重新排程了，會再輪詢一次，收走晚到的封包，然後再做一次收尾。', set: { q: { label: '空', tone: 'mute' }, w: { label: '又收空了' } }, hot: ['q', 'w'] } ] })
.p('第 5 步沒發生時，<code>MISSED</code> 是 0，第 6 步就把 <code>SCHED</code> 清成 0、回傳 <code>true</code>，driver 再看一次佇列。')
.p('把收尾切成三段空檔，看封包在每一段到達時由誰發現：')
.fig({ type: 'timeline', id: 'who', title: '收尾時封包不管何時到，都有人看見',
  alt: '收尾依序是收空、開中斷、放掉 SCHED、再看一次。開中斷前到的靠最後再看一次，放手前到的靠 MISSED，放手後到的由中斷正常排程',
  width: 390, height: 306, legend: '三列是三種情況，圓點是封包到達。由左到右是時間，間隔不按比例。',
  items: { h1: T(50, 14, '收空了'), h2: T(150, 14, '開中斷'), h3: T(250, 14, '放 SCHED'), h4: T(345, 14, '再看一次'),
    ...Object.fromEntries([54, 148, 256].flatMap((y, i) => [50, 150, 250, 345].map((x, j) => ['v' + i + j, VL(x, y, 44)]))),
    d1: C(100, 54, 'warn'), b1: bar(112, 341, 54, '沒有中斷，在佇列裡等', 'warn'), r1: L(56, 90, '最後再看一次時，發現它', { tone: 'ok' }),
    d2: C(200, 148, 'accent'), b2: bar(212, 246, 148, '記著', 'accent'), r2: L(56, 184, '中斷搶不到 SCHED，設 MISSED', { tone: 'ok' }), r2b: L(56, 206, '放手時看到，再輪一次', { tone: 'ok' }),
    d3: C(296, 256, 'ok'), r3: L(56, 290, '中斷搶得到 SCHED，照常排程', { tone: 'ok' }) },
  edges: {}, hot: ['d1', 'd2', 'd3'] })
.p('三段各有人接手：最後再看一次、<code>MISSED</code>、正常的中斷。')
.aside('<p><code>napi_disable()</code> 是反方向：關介面或重設佇列時，設 <code>DISABLE</code> 讓排程失敗，再等現在的擁有者放手。寫 driver 時順序是 enable napi 之後才開裝置中斷，關的時候先停裝置中斷再 disable。<code>virtnet_napi_do_enable()</code> 在 <code>napi_enable()</code> 之後主動排一次，原因同上：enable 之前就填好的封包不會再有中斷。</p>', { kind: 'deep' })
.conclude('<b>手法：先開通知，再檢查一次。</b>任何「睡下去等通知」的程式都需要這個順序。',
  { proof: '原始碼的 <code>virtqueue_napi_complete()</code> 在 <code>napi_complete_done()</code> 之後呼叫 <code>virtqueue_poll()</code> 再查一次。', cite: ['drivers/net/virtio_net.c', 'if (unlikely(virtqueue_poll(vq, opaque)))'] })

.section('讓開關佇列時不和輪詢打架', {
  goal: '介面關閉、改佇列數、掛 XDP 程式時，能確定沒有任何 CPU 正在或即將呼叫 poll。',
  problem: 'poll 可能正在另一顆 CPU 上跑，softirq 也可能才剛把它排上。直接釋放 ring 就是 use-after-free。poll 又在熱路徑上，不想為此加鎖。' })
.p('答案是重用那個所有權 bit。一個 napi 剛註冊時，<code>SCHED</code> 就是設著的，所以沒有人排得上它：')
.code({ file: D, fn: 'void netif_napi_add_weight_locked(struct net_device *dev,', from: 'set_bit(NAPI_STATE_SCHED, &napi->state);', to: 'netif_napi_dev_list_add(dev, napi);', title: 'netif_napi_add_weight_locked()（節錄）',
  focus: { s: 'set_bit(NAPI_STATE_SCHED, &napi->state);', d: 'set_bit(NAPI_STATE_DISABLED, &napi->state);' } })
.p('<code>napi_enable()</code> 清掉它，佇列才開始運作。<code>napi_disable()</code> 反過來，<b>把所有權搶回來</b>：')
.code({ file: D, fn: 'void napi_disable_locked(struct napi_struct *n)', from: 'might_sleep();', to: 'new &= ~(NAPIF_STATE_THREADED |', title: 'napi_disable_locked()（節錄）',
  focus: { sl: 'might_sleep();', d: 'set_bit(NAPI_STATE_DISABLE, &n->state);', wait: 'while (val & (NAPIF_STATE_SCHED | NAPIF_STATE_NPSVC)) {', own: 'new = val | NAPIF_STATE_SCHED | NAPIF_STATE_NPSVC |' } })
.p('先設 <code>DISABLE</code>，讓之後的 <code>napi_schedule_prep()</code> 失敗。再睡著等現在的擁有者放手，然後自己把 <code>SCHED</code> 占住。回來時保證 poll 沒在跑、也不會再跑。因為會睡，<b>不能在中斷或持有 spinlock 時呼叫</b>。')
.p('<code>virtnet_open()</code> 的順序正好示範開的方向：先把收包緩衝區填好，再啟用 napi。')
.code({ file: V, fn: 'static int virtnet_open(struct net_device *dev)', from: 'for (i = 0; i < vi->max_queue_pairs; i++) {', to: 'err = virtnet_enable_queue_pair(vi, i);', title: 'virtnet_open()（節錄）',
  focus: { fill: 'try_fill_recv(vi, &vi->rq[i], GFP_KERNEL);', en: 'err = virtnet_enable_queue_pair(vi, i);' } })
.fig({ type: 'table', id: 'life', title: 'napi 的生命週期', cols: ['呼叫', 'SCHED 在誰手上', 'poll 會被叫嗎'], rows: [
  { cells: ['netif_napi_add', '沒人能搶（註冊時就設著）', '不會'] }, { cells: ['napi_enable', '放開', '排程後會'] }, { cells: ['napi_schedule', '排程者取得', '會'] }, { cells: ['napi_disable', 'disable 的呼叫者占住', '不會'] } ] })
.conclude('<b>手法：停用一個非同步工作，就是搶走它的所有權並占著不放。</b>常見錯法：關裝置中斷前就釋放 ring，或在 atomic context 呼叫 <code>napi_disable()</code>。',
  { proof: '原始碼：<code>napi_disable_locked()</code> 開頭是 <code>might_sleep()</code>，並在迴圈裡 <code>usleep_range(20, 200)</code> 等 <code>SCHED</code> 清掉。', cite: ['net/core/dev.c', 'usleep_range(20, 200);', 7903] })

.section('讓高流量時中斷自然變少', {
  goal: '看到 NAPI 的效果：封包越密，一次中斷收越多。',
  problem: '上面沒有任何地方「計時合併中斷」。批次從哪裡來？' })
.p('批次來自時間差。中斷關著的那段時間到達的封包，由接下來的 poll 收走，不用再發中斷。流量低時，每次只收到一個，立刻開中斷，延遲不增加。流量高時，poll 還沒收完新的又到，一直留在輪詢模式。')
.fig({ type: 'table', id: 'm', title: '下載 16 MiB 的量測（量級；每次開機不同）', cols: ['設定', '收到封包', 'RX 中斷', 'RX poll 次數'], rows: [
  { cells: ['GRO on', '11496', '982', '982'] }, { cells: ['GRO off', '11494', '958', '958'] }, { cells: ['threaded NAPI', '11494', '732', '732'] } ],
  caption: 'QEMU TCG，virtio-net-pci。平均一次中斷約 12～16 個封包。不代表實機效能。' })
.p('另外 TX 佇列有自己的 napi，只回收送完的緩衝區，<code>work</code> 永遠是 0。所以 <code>napi:napi_poll</code> tracepoint 的次數會比中斷多：', { cite: ['drivers/net/virtio_net.c', 'netif_napi_add_tx_weight(vi->dev, &vi->sq[i].napi,'] })
.code({ file: V, fn: 'static int virtnet_poll(struct napi_struct *napi, int budget)', from: 'virtnet_poll_cleantx(rq, budget);', to: 'napi_complete = virtqueue_napi_complete(napi, rq->vq, received);', title: 'virtnet_poll()（節錄）',
  focus: { tx: 'virtnet_poll_cleantx(rq, budget);', rx: 'received = virtnet_receive(rq, budget, &xdp_xmit);', done: 'if (received < budget) {' } })
.p('順手一提：<code>budget</code> 可能是 0（netpoll 只想回收 TX）。這時不能收包、不能呼叫 <code>napi_complete_done()</code>。', { cite: ['Documentation/networking/napi.rst', 'The ``budget`` argument may be 0 if core tries to only process'] })
.aside('<p>想用延遲換更少中斷，sysfs 有 <code>napi_defer_hard_irqs</code> 和 <code>gro_flush_timeout</code>：收空之後不開中斷，改掛一個 hrtimer 過一會兒再 poll。要更低延遲則走反方向的 busy polling。見 <code>Documentation/networking/napi.rst</code>。</p>', { kind: 'deep' })
.conclude('NAPI 在低流量時像中斷，高流量時像輪詢，<b>不用設任何門檻</b>。',
  { proof: '上表：11496 個封包只有 982 次 RX 中斷（<code>/proc/interrupts</code> 的 <code>virtio0-input.0</code>）。' })

.section('讓輪詢改由排程器管理', {
  goal: '可以把某張網卡的收包工作變成一般 thread：能設優先權、能綁 CPU、時間算在它頭上。',
  problem: 'softirq 多半在誰被中斷就在誰身上跑，排程器看不見（忙到交給 <code>ksoftirqd</code> 時才例外）。即時任務會被它插隊，多個忙碌佇列又可能全擠在同一顆 CPU。' })
.p('所以「poll 一定在 softirq 跑」已經不對。寫 1 到 <code>/sys/class/net/eth0/threaded</code>，每個 napi 得到自己的 kthread：')
.code({ file: D, fn: 'static int napi_threaded_poll(void *data)', near: 8176, from: 'while (!napi_thread_wait(napi)) {', to: 'napi_threaded_poll_loop(napi, want_busy_poll ? &last_qs : NULL);', title: 'napi_threaded_poll()（節錄）',
  focus: { wait: 'while (!napi_thread_wait(napi)) {', loop: 'napi_threaded_poll_loop(napi, want_busy_poll ? &last_qs : NULL);' } })
.code({ file: D, fn: 'static void napi_threaded_poll_loop(struct napi_struct *napi,', from: 'local_bh_disable();', to: '__napi_poll(napi, &repoll);', title: 'napi_threaded_poll_loop()（節錄）',
  focus: { bh: 'local_bh_disable();', p: '__napi_poll(napi, &repoll);' } })
.p('呼叫的還是同一個 <code>__napi_poll()</code>。外面包 <code>local_bh_disable()</code>，所以 driver 的 poll 看到的環境仍然是「BH 關閉」，不用改。部分 driver 在註冊前呼叫 <code>netif_threaded_enable()</code> 直接啟用，例如 wireguard。', { cite: ['drivers/net/wireguard/device.c', 'netif_threaded_enable(dev);'] })
.conclude('<b>手法：把工作單位（napi）和執行它的脈絡分開，脈絡就能換。</b>寫 driver 的 poll 時不要假設自己在哪條 thread。',
  { proof: '開啟後 <code>ps</code> 出現 <code>[napi/eth0-0]</code>（TX）和 <code>[napi/eth0-513]</code>（RX），<code>napi_poll</code> 事件的 comm 就是這兩條。' })

.verify('<p>跑 <code>apps/ch18-lab/measure.sh rx</code>（下載 16 MiB）。節錄：</p>' +
 '<pre>[gro-on] bytes=16777216 rx_packets=11496 rx_irq=982\n  napi ... polls=1954 work=0        （TX napi）\n  napi ... polls=982 work=11496     （RX napi）\n[threaded] ... rx_packets=11494 rx_irq=732\n   1392 napi/eth0-0\n    732 napi/eth0-513</pre>' +
 '<p>對照目標：中斷次數不到封包數的十分之一，<code>work</code> 加總等於封包數，一個都沒漏。</p>')
.next('封包從 ring 拿出來了，一次中斷拿十幾個。如果每個都單獨走一遍 IP 和 TCP，成本還是很高。下回看 GRO。')
.emit();
