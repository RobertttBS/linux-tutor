'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b3/.config') });
const r = (id, t) => `<span data-ref="${id}">${t}</span>`;
const VR = 'drivers/virtio/virtio_ring.c', VM = 'drivers/virtio/virtio_mmio.c', BL = 'drivers/block/virtio_blk.c',
  VH = 'drivers/vhost/vhost.c', NET = 'drivers/vhost/net.c', UH = 'include/uapi/linux/virtio_ring.h', KH = 'include/linux/virtio_ring.h';

P.chapter({ series: __dirname + '/series.json', n: 6 })
.recall('<p>工具齊了：MMIO 會退出；<code>ioeventfd</code> 讓寫入在 kernel 裡變成敲門；<code>irqfd</code> 把敲門變成 guest 中斷；guest 記憶體在 host 行程裡直接讀得到。</p><p>這回把它們組成一個 I/O 裝置。</p>')

.section('用共享記憶體取代暫存器對話', {
  goal: '一個 I/O 要求只需要少數幾次退出，和要求的大小、數量脫鉤。',
  problem: '模擬真實硬體時，driver 對暫存器一步一步讀寫。每一步都是一次 MMIO 退出。送一個封包可能退出十次。' })
.p('<b>virtio</b> 換一種介面：要求寫在 guest 記憶體裡的環（<b>virtqueue</b>），host 直接讀。暫存器只剩「敲一下」。guest 明知自己在虛擬機裡，這叫 paravirtualization。')
.p('split virtqueue 有三塊，guest 配置，位址告訴裝置一次（virtio-mmio 是寫 <code>QUEUE_DESC</code>、<code>QUEUE_AVAIL</code>、<code>QUEUE_USED</code> 這組暫存器）：')
.fig({ type: 'table', id: 'three', title: '三塊區域各由誰寫', cols: ['區域', '內容', '寫的人', '讀的人'], rows: [
    { cells: ['descriptor table', '每格：位址、長度、flags、next', 'guest', 'host'] },
    { cells: ['available ring', '「這些 head 可以處理了」＋ <code>idx</code>', 'guest', 'host'] },
    { cells: ['used ring', '「這些 head 做完了」＋長度＋ <code>idx</code>', 'host', 'guest'] } ] })
.p('每塊只有一邊寫。兩邊不需要鎖，只需要順序保證。')
.conclude('<b>手法：單一生產者的環，每個欄位只有一個寫者</b>。',
  { proof: 'lab 的 virtio 情境印出 <code>VERSION_1=1 INDIRECT_DESC=1 EVENT_IDX=1 RING_PACKED=0</code>，用的是 split ring。', cite: [[UH, 'struct vring_desc {'], [VM, 'VIRTIO_MMIO_QUEUE_DESC_LOW']] })

.section('先談好雙方會什麼', {
  goal: '新 driver 配舊裝置、舊 driver 配新裝置，都能動。',
  problem: '上面的間接表、通知門檻都是後來加的。guest kernel 和裝置實作各自升級。寫死「對方一定支援」會壞掉。' })
.p('每個功能是一個 <b>feature bit</b>。probe 時取交集：')
.code({ file: 'drivers/virtio/virtio.c', fn: 'static int virtio_dev_probe(struct device *_d)', from: '/* Figure out what features the device supports. */', to: 'virtio_features_set_bit(driver_features, f);', title: 'virtio_dev_probe()（節錄：兩邊各自的清單）', focus: { d: 'virtio_get_features(dev, device_features);', w: 'virtio_features_set_bit(driver_features, f);' } })
.code({ file: 'drivers/virtio/virtio.c', fn: 'static int virtio_dev_probe(struct device *_d)', from: 'if (virtio_features_test_bit(device_features, VIRTIO_F_VERSION_1)) {', to: 'driver_features[i] &', title: 'virtio_dev_probe()（節錄：取交集）', focus: { a: 'dev->features_array[i] = driver_features[i] &' } })
.p('寫回去之後，裝置要在 status 裡保留 <code>FEATURES_OK</code> 才算同意（<code>virtio_features_ok()</code>，1.0 以上的裝置）。任何一步失敗就設 <code>FAILED</code>。')
.fig({ type: 'chain', id: 'status', title: 'status 依序加上的位元', items: [
    { id: 's-a', fn: 'ACKNOWLEDGE', depth: 0, note: '看到裝置了' }, { id: 's-d', fn: 'DRIVER', depth: 1, note: '有 driver' },
    { id: 's-f', fn: 'FEATURES_OK', depth: 2, note: '功能談好' }, { id: 's-o', fn: 'DRIVER_OK', depth: 3, note: '佇列建好，可以用' } ] })
.p('<b>規則：feature 沒協商到就不能用那個行為</b>。加新功能時 driver 和裝置兩邊都要有「沒有這個 bit」的路徑。後面「只在對方需要時才敲門」一節的 <code>kick_prepare</code> 依 <code>vq-&gt;event</code> 分支，就是例子。')
.conclude('相容性靠交集和明確確認，不靠版本號。',
  { proof: 'lab 的 virtio 情境印出裝置最後協商到的位元：<code>INDIRECT_DESC=1 EVENT_IDX=1 VERSION_1=1 ACCESS_PLATFORM=0 RING_PACKED=0</code>。', cite: [['drivers/virtio/virtio.c', 'static int virtio_features_ok(struct virtio_device *dev)'], ['drivers/virtio/virtio.c', 'virtio_add_status(dev, VIRTIO_CONFIG_S_FAILED);', 365]] })

.section('把一個要求描述成一串格子', {
  goal: '一個要求由多段不連續的記憶體組成，裝置看得到每一段、知道哪些可寫。',
  problem: '一次讀磁碟要三段：要求標頭（host 讀）、資料 buffer（host 寫）、狀態 byte（host 寫）。它們不連續。' })
.code({ file: UH, fn: 'struct vring_desc {', from: 'struct vring_desc {', to: '};', title: 'struct vring_desc', focus: { f: '__virtio16 flags;', n: '__virtio16 next;' } })
.p('<code>next</code> 串成鏈，<code>WRITE</code> 表示這段由裝置寫。<code>virtqueue_add_split()</code> 依序放可讀段、再放可寫段：')
.code({ file: VR, fn: 'static inline int virtqueue_add_split(struct vring_virtqueue *vq,', from: 'for (; n < (out_sgs + in_sgs); n++) {', to: 'total_in_len += len;', toNear: 772, title: 'virtqueue_add_split()（節錄：可寫段）',
  focus: { w: 'u16 flags = VRING_DESC_F_WRITE;', a: 'total_in_len += len;' } })
.p('協商到 <code>INDIRECT_DESC</code> 時，整串放在另一張間接表，環裡只佔一格（<code>flags=4</code>）。佇列容量不會被長鏈吃掉。')
.p('<code>ch24-vq-b3</code> 量到的一個讀要求：')
.fig({ type: 'struct', id: 'chain', name: '一個 4 KiB 讀要求（head 只佔一格）', fields: [
    { id: 'h', name: 'ring 的 head 格', type: 'desc', note: 'flags=4 (INDIRECT)，len=48' },
    { id: 'i0', name: 'indirect[0]', type: '標頭', note: 'len=16，flags=1（NEXT）' },
    { id: 'i1', name: 'indirect[1]', type: '資料', note: 'len=4096，flags=3（NEXT|WRITE）' },
    { id: 'i2', name: 'indirect[2]', type: '狀態', note: 'len=1，flags=2（WRITE）' } ] })
.conclude('鏈描述 scatter-gather，<code>WRITE</code> 旗標標出方向。',
  { proof: '上圖 3 段：3 × 16 bytes = 48，就是 head 格的 <code>len</code>。', cite: [[VR, 'VRING_DESC_F_INDIRECT, false);'], [UH, '#define VRING_DESC_F_INDIRECT']] })

.section('先填好內容再讓對方看見', {
  goal: 'host 一看到新的 <code>idx</code>，前面的 descriptor 一定已經寫好。',
  problem: 'host 在另一顆 CPU 上隨時可能讀環。編譯器和 CPU 都可能讓 <code>idx</code> 的寫入比內容先被看到。' })
.code({ file: VR, fn: 'static inline int virtqueue_add_split(struct vring_virtqueue *vq,', from: 'avail = vq->split.avail_idx_shadow & (vq->split.vring.num - 1);', to: 'vq->num_added++;', title: 'virtqueue_add_split()（節錄：發布）', focus: { r: 'vq->split.vring.avail->ring[avail] = cpu_to_virtio16(vq->vq.vdev, head);', w: 'virtio_wmb(vq->weak_barriers);', i: 'vq->split.vring.avail->idx = cpu_to_virtio16(vq->vq.vdev,' } })
.p('順序：填 desc → 寫 <code>ring[]</code> 格 → <code>wmb</code> → 寫 <code>idx</code>。讀的一方反過來：讀 <code>idx</code> → <code>rmb</code> → 讀內容。')
.code({ file: KH, fn: 'static inline void virtio_wmb(bool weak_barriers)', from: 'if (weak_barriers)', to: 'dma_wmb();', title: 'virtio_wmb()', focus: { s: 'virt_wmb();', d: 'dma_wmb();' } })
.aside('<p><code>weak_barriers</code> 表示對方是另一顆 CPU（虛擬機常見），用 <code>virt_*</code>。即使 guest 編成 UP kernel，<code>virt_*</code> 仍然產生 SMP barrier，因為 host 可能在別的 CPU。真硬體裝置用 <code>dma_*</code>。</p>', { kind: 'deep' })
.conclude('<b>手法：寫內容、barrier、寫索引</b>；索引就是發布。',
  { proof: '<code>ch24-vq-b3</code>：add 之後 <code>avail: idx +1 ring[old]==head 1 num_free -1</code>。', cite: [VR, 'virtio_wmb(vq->weak_barriers);', 811] })

.section('只在對方需要時才敲門', {
  goal: '對方正在忙著處理環時，不送通知。',
  problem: '通知是這條路上最貴的一步（guest 寫 MMIO 就退出）。host 已經在掃 <code>avail</code> 了，再敲沒有用。' })
.p('<code>EVENT_IDX</code> 讓對方寫下「到這個索引才需要叫我」。guest 的 <code>virtqueue_kick_prepare()</code> 看的就是它：')
.code({ file: VR, fn: 'static bool virtqueue_kick_prepare_split(struct vring_virtqueue *vq)', from: 'virtio_mb(vq->weak_barriers);', to: 'VRING_USED_F_NO_NOTIFY));', toNear: 875, title: 'virtqueue_kick_prepare_split()（節錄）', focus: { mb: 'virtio_mb(vq->weak_barriers);', ev: 'needs_kick = vring_need_event(vring_read_split_avail_event(vq),', fl: 'VRING_USED_F_NO_NOTIFY));' } })
.code({ file: UH, fn: 'static inline int vring_need_event(__u16 event_idx, __u16 new_idx, __u16 old)', from: 'return (__u16)(new_idx - event_idx - 1) < (__u16)(new_idx - old);', to: 'return (__u16)(new_idx - event_idx - 1) < (__u16)(new_idx - old);', title: 'vring_need_event()', focus: { r: 'return (__u16)(new_idx - event_idx - 1) < (__u16)(new_idx - old);' } })
.p('意思是：對方指定的索引是否落在這次新增的範圍 <code>[old, new)</code> 裡。16 位元相減，繞回也正確。')
.p('前面那個 <code>mb</code> 不是 <code>wmb</code>：這裡要「寫 <code>idx</code>」排在「讀 <code>avail_event</code>」之前。寫後讀的順序只有 full barrier 能保證。少了它，兩邊可能同時以為對方會處理，佇列就停住。')
.p('driver 把「判斷」和「敲門」分開，敲門放在鎖外：')
.code({ file: BL, fn: 'static blk_status_t virtio_queue_rq(struct blk_mq_hw_ctx *hctx,', from: 'if (bd->last && virtqueue_kick_prepare(vblk->vqs[qid].vq))', to: 'virtqueue_notify(vblk->vqs[qid].vq);', title: 'virtio_queue_rq()（節錄）', focus: { p: 'if (bd->last && virtqueue_kick_prepare(vblk->vqs[qid].vq))', n: 'virtqueue_notify(vblk->vqs[qid].vq);' } })
.p('<code>bd-&gt;last</code> 讓一批要求只敲一次。敲門會退出到 host，拿著 spinlock 做會讓其他 vCPU 空轉更久。')
.conclude('<b>手法：雙方各自公布「我需要通知的門檻」</b>，加上批次。',
  { proof: '<code>ch24-vq-b3</code>：<code>kick_prepare: event=1</code>，判斷走 <code>avail_event</code> 那一支。要不要敲看裝置當下處理到哪裡，兩種結果都可能：<code>avail_event</code> 等於舊索引就敲；停在更舊的值就不敲。這個值和時序有關，量測不斷言它。', cite: [[VM, 'writel(vq->index, vm_dev->base + VIRTIO_MMIO_QUEUE_NOTIFY);'], [BL, 'if (notify)']] })

.section('決定裝置端放在哪裡', {
  goal: '敲門之後由誰處理環：VMM 行程，或直接在 host kernel。',
  problem: '裝置邏輯放在 QEMU 裡最有彈性。但每個封包要退出、切到 QEMU、QEMU 再呼叫系統呼叫回 kernel。' })
.p('同一套環，兩個實作點：')
.fig({ type: 'flow', id: 'where', title: '敲門送到哪裡', nodes: [
    { id: 'g', label: 'guest driver', sub: '寫 QUEUE_NOTIFY', col: 1, row: 1 },
    { id: 'k', label: 'KVM', sub: 'KVM_MMIO_BUS', col: 2, row: 1 },
    { id: 'q', label: 'QEMU', sub: '裝置模型', col: 3, row: 1 },
    { id: 'v', label: 'vhost thread', sub: 'kernel 內讀環', col: 3, row: 2 } ],
  edges: [ { from: 'g', to: 'k', kind: 'call', label: '退出' }, { from: 'k', to: 'q', kind: 'data', label: 'eventfd' }, { from: 'k', to: 'v', kind: 'data', label: 'eventfd' } ] })
.p('<b>vhost</b> 把 data path 搬進 kernel。VMM 只做設定：<code>VHOST_SET_VRING_KICK</code> 給一個 eventfd（接 <code>ioeventfd</code>），<code>VHOST_SET_VRING_CALL</code> 給另一個（接 <code>irqfd</code>）。之後 guest 敲門、vhost 處理、送中斷，都不經過 QEMU。')
.p('本章的 lab 只跑 QEMU 版的 virtio-blk。B3 的 <code>CONFIG_VHOST_NET=m</code> 但沒有建 module，vhost 這節是讀原始碼，未實測。')
.code({ file: NET, fn: 'static void handle_tx(struct vhost_net *net)', from: 'vhost_disable_notify(&net->dev, vq);', to: 'handle_tx_copy(net, sock);', title: 'handle_tx()（節錄）', focus: { d: 'vhost_disable_notify(&net->dev, vq);', h: 'handle_tx_copy(net, sock);' } })
.p('收工前重新開通知，再看一次有沒有漏掉的：')
.code({ file: NET, fn: 'static void handle_tx_copy(struct vhost_net *net, struct socket *sock)', from: 'if (head == vq->num) {', to: 'break;', near: 802, toNear: 815, title: 'handle_tx_copy()（節錄：環空了）', focus: { e: '} else if (unlikely(vhost_enable_notify(&net->dev,', c: 'continue;' } })
.conclude('環的格式是介面；誰在另一端讀它可以換，guest 不用改。',
  { proof: '未確認：建 <code>vhost_net</code> module，用 <code>-netdev tap,vhost=on</code> 開機，對 <code>handle_tx</code> 下斷點。', cite: [[VH, 'case VHOST_SET_VRING_KICK:'], [VH, 'case VHOST_SET_VRING_CALL:']] })

.section('收回做完的格子', {
  goal: 'guest 在中斷裡取回完成的要求，不讀到半成品，也不被壞掉的裝置弄當機。',
  problem: 'host 寫 <code>used</code> 環和 <code>used-&gt;idx</code>。guest 從中斷進來時要照順序讀，還要防對方給亂七八糟的值。' })
.code({ file: VR, fn: 'static void *virtqueue_get_buf_ctx_split(struct vring_virtqueue *vq,', from: 'virtio_rmb(vq->weak_barriers);', to: 'vq->last_used_idx++;', title: 'virtqueue_get_buf_ctx_split()（節錄）', focus: { r: 'virtio_rmb(vq->weak_barriers);', id: 'i = vring_read_split_used_id(vq, last_used);', chk: 'if (unlikely(i >= vq->split.vring.num)) {', d: 'detach_buf_split(vq, i, ctx);' } })
.p('<code>used</code> 的 <code>id</code> 是 head。driver 用它查自己的 <code>desc_state[]</code> 拿回當初的指標。指標<b>不放在共享記憶體</b>，裝置改不到。超出範圍或不是 head 就 <code>BAD_RING</code>，整個佇列標成壞掉。')
.p('中斷這端的鏈是：virtio-mmio 的 <code>vm_interrupt()</code> 讀並 ack 狀態，對每個佇列呼叫 <code>vring_interrupt()</code>，有新的 used 才呼叫 driver 的 callback。')
.conclude('<b>手法：共享區只放索引和位址，信任的狀態留在自己這邊</b>。',
  { proof: '<code>ch24-vq-b3</code>：<code>used.id==head 1, used.len=4097</code>，4096 資料加 1 byte 狀態；之後 <code>num_free</code> 回原值。', cite: [VR, 'BAD_RING(vq, "id %u is not a head!\\n", i);'] })

.section('關掉通知再重開不漏掉任何一筆', {
  goal: '處理完成佇列時不被重複打斷，結束後也沒有東西留在環裡沒人管。',
  problem: '「環看起來空了」和「重新開中斷」之間，host 剛好又放一筆。它看到中斷是關的，不送。這筆就卡住了。' })
.code({ file: BL, fn: 'static void virtblk_done(struct virtqueue *vq)', from: 'do {', to: '} while (!virtqueue_enable_cb(vq));', title: 'virtblk_done()（節錄）', focus: { d: 'virtqueue_disable_cb(vq);', g: 'while ((vbr = virtqueue_get_buf(vblk->vqs[qid].vq, &len)) != NULL) {', e: '} while (!virtqueue_enable_cb(vq));' } })
.p('<code>virtqueue_enable_cb()</code> 先公布門檻，再查一次環。查到新的就回傳 false，繞回去收：')
.code({ file: VR, fn: 'bool virtqueue_enable_cb(struct virtqueue *_vq)', from: 'unsigned int last_used_idx = virtqueue_enable_cb_prepare(_vq);', to: 'return !virtqueue_poll(_vq, last_used_idx);', title: 'virtqueue_enable_cb()', focus: { p: 'unsigned int last_used_idx = virtqueue_enable_cb_prepare(_vq);', c: 'return !virtqueue_poll(_vq, last_used_idx);' } })
.p('這和「決定裝置端放在哪裡」那一節 vhost 的 <code>enable_notify</code> 後重查是同一個招式，兩個方向都要。和 kernel 裡「設定 <code>TASK_INTERRUPTIBLE</code> 後再查條件」也是同一類。')
.fig({ type: 'table', id: 'lost', title: '少了重查會怎樣', cols: ['guest', 'host'], rows: [
    { cells: ['讀到環空了', ''] },
    { cells: ['', '放一筆 used；看到通知關著，不送'] },
    { cells: ['開通知，回傳', ''], cls: 'bad' },
    { cells: ['沒有人會再叫它', ''], cls: 'bad' } ] })
.conclude('<b>手法：開通知之後一定要再查一次</b>。寫任何 virtio driver 都照這個迴圈。',
  { proof: '<code>ch24-vq-b3</code>：收完後 <code>used_event==last_used_idx 0</code>、<code>avail.flags=0</code>。lab 100 次 <code>O_DIRECT</code> 讀收到 100 個中斷：逐筆讀時沒有可以合併的。', cite: [[VR, 'return !virtqueue_poll(_vq, last_used_idx);'], [BL, 'blk_mq_complete_request(req);']] })

.verify('<p><code>verify/run.sh ch24-vq-b3</code> 與 <code>apps/ch24-lab/run.sh virtio</code>：</p>' +
  '<pre>ch24 vq add: ring num=1024 total_sg=3 out_sgs=1 in_sgs=2\nch24 vq head desc: flags=4 len=48 (indirect=1)\nch24 vq   indirect[0]: len=16 flags=1 next=1\nch24 vq   indirect[1]: len=4096 flags=3 next=2\nch24 vq   indirect[2]: len=1 flags=2 next=-\nch24 vq avail: idx +1 ring[old]==head 1 num_free -1\nch24 vq kick_prepare: event=1\nch24 vq vring_interrupt: used-&gt;idx - last_used_idx = 1, used.id==head 1, used.len=4097\nch24 vq get_buf: num_free back 1, free_head==head 1, used_event==last_used_idx 0, avail.flags=0, shadow.NO_INTERRUPT=1</pre>' +
  '<p>對照目標：填格子、發布、敲門、完成、收回，每一步都在共享記憶體上看得到。</p>')
.next('本章結束。你現在能順著一次 <code>KVM_RUN</code> 和一次 virtio 要求，走到每一個改狀態的地方。')
.emit();
