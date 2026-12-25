'use strict';
// 移植 drivers/virtio/virtio_ring.c 的 split ring（indirect）與 drivers/vhost/vhost.c 的裝置端，實際執行。ring 大小 4。
const path = require('path');
const { trace, code, VARIANT } = require('./project');
const T = trace({ kind: 'detail', title: '一個 4 KiB 讀要求走一趟 split virtqueue',
  gist: '把要求寫進共享記憶體、公布索引、敲門，對方做完再用同樣的方法回報。',
  variant: VARIANT, lanes: ['guest driver', '裝置端'],
  scale: 'ring 4 格（lab 實機是 1024）。一個讀要求：標頭 16、資料 4096、狀態 1 bytes。雙方都協商了 INDIRECT_DESC 和 EVENT_IDX。',
  model: '裝置端照 drivers/vhost/vhost.c 移植。lab 實際用 QEMU 的 virtio-blk，不是 vhost；它照同一份 virtio 規格操作環。磁碟 I/O 本身不模擬。',
  notes: ['不畫 DMA 映射、packed ring、IN_ORDER。', '收回路徑的索引從 0 開始。'],
  up: { href: 'overview.html', label: '回總覽' } });
const VR = 'drivers/virtio/virtio_ring.c', VH = 'drivers/vhost/vhost.c';
code(T, {
  add: [VR, 'static inline int virtqueue_add_split(struct vring_virtqueue *vq,', 'virtqueue_add_split()'],
  kp: [VR, 'static bool virtqueue_kick_prepare_split(struct vring_virtqueue *vq)', 'virtqueue_kick_prepare_split()'],
  ntf: ['drivers/virtio/virtio_mmio.c', 'static bool vm_notify(struct virtqueue *vq)', 'vm_notify()'],
  get_d: [VH, 'int vhost_get_vq_desc_n(struct vhost_virtqueue *vq,', 'vhost_get_vq_desc_n()'],
  addu: [VH, 'static int __vhost_add_used_n(struct vhost_virtqueue *vq,', '__vhost_add_used_n()'],
  addn: [VH, 'int vhost_add_used_n(struct vhost_virtqueue *vq, struct vring_used_elem *heads,', 'vhost_add_used_n()'],
  vn: [VH, 'static bool vhost_notify(struct vhost_dev *dev, struct vhost_virtqueue *vq)', 'vhost_notify()'],
  vi: ['drivers/virtio/virtio_mmio.c', 'static irqreturn_t vm_interrupt(int irq, void *opaque)', 'vm_interrupt()'],
  done: ['drivers/block/virtio_blk.c', 'static void virtblk_done(struct virtqueue *vq)', 'virtblk_done()'],
  dis: [VR, 'static void virtqueue_disable_cb_split(struct vring_virtqueue *vq)', 'virtqueue_disable_cb_split()'],
  gb: [VR, 'static void *virtqueue_get_buf_ctx_split(struct vring_virtqueue *vq,', 'virtqueue_get_buf_ctx_split()'],
  en: [VR, 'static unsigned int virtqueue_enable_cb_prepare_split(struct vring_virtqueue *vq)', 'virtqueue_enable_cb_prepare_split()'],
  encb: [VR, 'bool virtqueue_enable_cb(struct virtqueue *_vq)', 'virtqueue_enable_cb()'],
}, {
  head: ['add', 'head = vq->free_head;'],
  wflag: ['add', 'u16 flags = VRING_DESC_F_WRITE;'],
  oflag: ['add', 'flags |= VRING_DESC_F_NEXT;'],
  ind: ['add', 'VRING_DESC_F_INDIRECT, false);'],
  nfree: ['add', 'vq->vq.num_free -= descs_used;'],
  slot: ['add', 'vq->split.vring.avail->ring[avail] = cpu_to_virtio16(vq->vq.vdev, head);'],
  wmb: ['add', 'virtio_wmb(vq->weak_barriers);'],
  idx: ['add', 'vq->split.vring.avail->idx = cpu_to_virtio16(vq->vq.vdev,'],
  kmb: ['kp', 'virtio_mb(vq->weak_barriers);'],
  need: ['kp', 'needs_kick = vring_need_event(vring_read_split_avail_event(vq),'],
  wl: ['ntf', 'writel(vq->index, vm_dev->base + VIRTIO_MMIO_QUEUE_NOTIFY);'],
  gidx: ['get_d', 'ret = vhost_get_avail_idx(vq);'],
  ghead: ['get_d', 'if (unlikely(vhost_get_avail_head(vq, &ring_head,'],
  gind: ['get_d', 'ret = get_indirect(vq, iov, iov_size,'],
  ginc: ['get_d', 'vq->last_avail_idx++;'],
  uput: ['addu', 'if (vhost_put_used(vq, heads, start, count)) {'],
  uwmb: ['addn', 'smp_wmb();'],
  uidx: ['addn', 'if (vhost_put_used_idx(vq)) {'],
  nmb: ['vn', 'smp_mb();'],
  nneed: ['vn', 'if (unlikely(!v))'],
  isr: ['vi', 'ret |= vring_interrupt(irq, vq);'],
  dcb: ['done', 'virtqueue_disable_cb(vq);'],
  dcbw: ['dis', 'if (vq->event_triggered)'],
  rmb: ['gb', 'virtio_rmb(vq->weak_barriers);'],
  uid: ['gb', 'i = vring_read_split_used_id(vq, last_used);'],
  det: ['gb', 'detach_buf_split(vq, i, ctx);'],
  linc: ['gb', 'vq->last_used_idx++;'],
  ev: ['en', 'vring_used_event(&vq->split.vring) = cpu_to_virtio16(vq->vq.vdev,'],
  poll: ['encb', 'return !virtqueue_poll(_vq, last_used_idx);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰寫哪一塊', layout: require('./layout') });
T.panel({ id: 'desc', type: 'grid', title: 'descriptor（ring 的表與間接表）', wide: true, legend: '藍：這個要求用的格子。' });
T.panel({ id: 'idx', type: 'kv', title: '索引與門檻' });

// ---- 移植的狀態 ----
const N = 4, F_NEXT = 1, F_WRITE = 2, F_INDIRECT = 4;
const ring = [null, null, null, null], ind = [null, null, null];
const g = { free_head: 0, num_free: N, avail_shadow: 0, num_added: 0, last_used: 0, no_intr: 0 };
const sh = { avail_idx: 0, avail: [null, null, null, null], used_event: 0, used_idx: 0, used: [null, null, null, null], avail_event: 0 };
const d = { avail_idx: 0, last_avail: 0, last_used: 0, signalled: 0, signalled_valid: false };
let head = null, len = 0;
const box = { drv: '送出前', kvm: '—', dev: '睡著', desc: '全空', vgic: '—' };
const flagName = f => [[F_NEXT, 'NEXT'], [F_WRITE, 'WRITE'], [F_INDIRECT, 'INDIRECT']].filter(x => f & x[0]).map(x => x[1]).join('|') || '0';
const dcell = (x, cls) => x ? [`len=${x.len} ${flagName(x.flags)}${x.flags & F_NEXT ? ' →' + x.next : ''}`, cls || 'moved'] : ['—', 'home'];
const snap = (hl = {}) => ({
  map: { focus: hl.focus || [], active: hl.active || [], label: hl.label || {}, values: Object.assign({}, box),
    rings: {
      avail: { cells: sh.avail.map(v => v === null ? null : ['h' + v, 'good']), ptrs: { idx: sh.avail_idx % N, seen: d.last_avail % N } },
      used: { cells: sh.used.map(v => v === null ? null : ['h' + v.id, 'good']), ptrs: { idx: sh.used_idx % N, last: g.last_used % N } },
    } },
  desc: { cols: ['[0]', '[1]', '[2]', '[3]'], rows: [
    { h: 'ring 的表', c: ring.map((x, i) => dcell(x, hl.hw === 'ring' + i ? 'moved hw' : hl.hr === 'ring' + i ? 'moved hr' : 'moved')) },
    { h: '間接表', c: [0, 1, 2].map(i => dcell(ind[i], hl.hw === 'ind' + i ? 'moved hw' : hl.hr === 'ind' ? 'moved hr' : 'moved')).concat([null]) } ] },
  idx: { 'guest free_head / num_free': `${g.free_head} / ${g.num_free}`, 'avail->idx': sh.avail_idx, 'used_event（guest 寫）': sh.used_event,
    'used->idx': sh.used_idx, 'avail_event（裝置寫）': sh.avail_event, 'guest last_used_idx': g.last_used,
    '裝置 last_avail_idx': d.last_avail,
    '裝置 signalled_used_valid': String(d.signalled_valid) },
});
const st = (a, short, lane, simple, text, hl, extra) => T.step(a, text, Object.assign({ exec: 'run', lane, short, simple, P: snap(hl) }, extra));
const need = (ev, nw, old) => ((nw - ev - 1) & 0xffff) < ((nw - old) & 0xffff);

T.phase('① 填格子');
head = g.free_head;
box.drv = `head=${head}`;
st('head', '拿 head', 0, '先挑一個空格當這個要求的代號。', `<code>head = vq-&gt;free_head</code>，這次是 ${head}。協商到間接描述，而且要求不只一段時，整串放進另一張 <code>kmalloc</code> 的表。配不到就用環裡的格子。`, { focus: ['desc'], active: [] });
ind[0] = { len: 16, flags: F_NEXT, next: 1 }; box.desc = '間接 1 段';
st('oflag', '標頭', 0, '第一段是要求本身，裝置只能讀。', '裝置可讀段：標頭 16 bytes，<code>flags=NEXT</code>。', { focus: ['desc'], active: ['fill'], hw: 'ind0' });
ind[1] = { len: 4096, flags: F_NEXT | F_WRITE, next: 2 }; ind[2] = { len: 1, flags: F_WRITE, next: 0 }; box.desc = '間接 3 段';
st('wflag', '可寫段', 0, '後兩段留給裝置填結果。', '資料 4096 bytes 和狀態 1 byte 帶 <code>WRITE</code>。最後一段沒有 <code>NEXT</code>。', { focus: ['desc'], active: ['fill'], hw: 'ind1' },
  { deep: '寫入順序固定：先全部可讀段，再全部可寫段。' });
ring[head] = { len: 48, flags: F_INDIRECT, next: 0 };
st('ind', 'INDIRECT', 0, '環的表只用一格指向整串。', 'ring 的第 ' + head + ' 格指向間接表：<code>len = 3 × 16 = 48</code>，<code>flags=INDIRECT</code>。', { focus: ['desc'], active: ['fill'], hw: 'ring' + head });
g.num_free -= 1; g.free_head = 1;
st('nfree', 'num_free', 0, '記下這一格用掉了。', `<code>num_free</code> 只減 1，<code>free_head</code> 前進到 ${g.free_head}。這兩個是 driver 私有的，裝置看不到。`, { focus: ['drv'] });

T.phase('② 發布與敲門');
sh.avail[g.avail_shadow % N] = head;
st('slot', 'avail 格', 0, '把代號放進待辦清單。', `<code>avail-&gt;ring[${g.avail_shadow % N}] = ${head}</code>。索引還沒動，裝置看不到。`, { focus: ['avail'], active: ['pub'] });
st('wmb', 'wmb', 0, '保證內容比索引先被看到。', '<code>virtio_wmb()</code>：前面的 descriptor 和 ring 格，一定先於下面的 <code>idx</code> 可見。', { focus: ['avail', 'desc'] });
g.avail_shadow++; sh.avail_idx = g.avail_shadow; g.num_added++;
st('idx', 'avail idx', 0, '索引加一，要求正式發布。', `<code>avail-&gt;idx = ${sh.avail_idx}</code>。從這一刻起裝置可以拿走它。`, { focus: ['avail'], active: ['pub'] });
st('kmb', 'mb', 0, '先讓索引寫出去，才去看對方要不要被叫。', '<code>virtio_mb()</code> 是 full barrier：寫 <code>idx</code> 之後才讀 <code>avail_event</code>。', { focus: ['drv'] });
const nk = need(sh.avail_event, sh.avail_idx, sh.avail_idx - g.num_added); const oldk = sh.avail_idx - g.num_added; g.num_added = 0;
box.drv = 'needs_kick=' + (nk ? 1 : 0);
st('need', '要敲嗎', 0, '需要時才叫對方：這次跨過了它設的門檻。', `<code>vring_need_event(${sh.avail_event}, ${sh.avail_idx}, ${oldk})</code> = ${nk}。這裡假設裝置已經在等下一筆。實機兩種結果都可能，看裝置當下處理到哪裡；不敲時跳過下一步的寫入。<code>avail_event</code> 由裝置寫，放在 used 環的尾端。`, { focus: ['drv', 'used'], active: ['rdu'], label: { rdu: 'avail_event' } },
  { ask: '裝置還在忙、avail_event 停在舊值時，下一個要求要敲嗎？', answer: `條件是 <code>(u16)(new - event - 1) &lt; (u16)(new - old)</code>。例如 event=0、old=1、new=2：左邊 1、右邊 1，不成立，不敲。` });
box.kvm = 'MMIO 退出';
st('wl', 'writel', 0, '敲門是寫一個裝置暫存器。', '<code>writel()</code> 寫 <code>QUEUE_NOTIFY</code>。在虛擬機裡這是一次退出；KVM 的 <code>ioeventfd</code> 可以在 kernel 裡把它變成 eventfd 訊號。', { focus: ['kvm'], active: ['kick'] },
  { cite: ['virt/kvm/eventfd.c', 'eventfd_signal(p->eventfd);'] });

T.phase('③ 裝置處理');
box.kvm = 'eventfd_signal'; box.dev = '被叫醒'; d.avail_idx = sh.avail_idx;
st('gidx', '讀 idx', 1, '裝置先看有沒有新的。', `讀到 <code>avail-&gt;idx = ${d.avail_idx}</code>，自己的 <code>last_avail_idx = ${d.last_avail}</code>，有新的。`, { focus: ['dev', 'avail'], active: ['ev', 'rda'], label: { rda: '讀 idx' } },
  { deep: '讀到新索引之後要有 read barrier，才能讀 ring 格和 descriptor。' });
const got = sh.avail[d.last_avail % N]; box.dev = 'head=' + got;
st('ghead', '讀 head', 1, '裝置從共享記憶體讀出要求，先拿到代號。', `<code>avail-&gt;ring[${d.last_avail % N}]</code> = ${got}。`, { focus: ['avail'], active: ['rda'] });
len = ind[1].len + ind[2].len;
st('gind', '走間接表', 1, '順著代號找到三段記憶體。', 'descriptor 帶 <code>INDIRECT</code>，裝置把間接表讀進來，分成可讀 1 段、可寫 2 段。', { focus: ['desc'], active: ['rdd'], hr: 'ind' });
d.last_avail++;
st('ginc', '記進度', 1, '裝置自己記下做到哪裡。', `<code>last_avail_idx = ${d.last_avail}</code>。這是裝置私有的值。`, { focus: ['dev'] });
sh.used[d.last_used % N] = { id: got, len }; box.dev = 'I/O 完成';
st('uput', 'used 格', 1, '做完後寫回代號和寫了多少。', `<code>used-&gt;ring[${d.last_used % N}] = { id: ${got}, len: ${len} }</code>。${len} = 4096 資料 + 1 狀態。`, { focus: ['used'], active: ['wu'] });
d.last_used++;
st('uwmb', 'wmb', 1, '同樣先寫內容。', '<code>smp_wmb()</code> 之後才寫 <code>used-&gt;idx</code>。', { focus: ['used'] });
sh.used_idx = d.last_used;
st('uidx', 'used idx', 1, '索引加一，結果正式發布。', `<code>used-&gt;idx = ${sh.used_idx}</code>。`, { focus: ['used'], active: ['wu'] });
st('nmb', 'mb', 1, '先讓結果寫出去，才看對方要不要被叫。', '<code>smp_mb()</code> 和 guest 重開中斷時的 barrier 配對。', { focus: ['dev'] });
const v = d.signalled_valid; d.signalled = sh.used_idx; d.signalled_valid = true;
const nv = !v;
box.dev = 'signal=' + (nv ? 1 : 0); box.vgic = nv ? '中斷 pending' : '—';
st('nneed', '要中斷嗎', 1, '第一次完成，裝置不知道上次通知到哪裡，直接打斷。', `<code>signalled_used_valid</code> 是 false，<code>vhost_notify()</code> 直接回 true，沒有看 <code>used_event</code>。裝置寫 call eventfd，KVM 的 irqfd 注入中斷。`, { focus: ['vgic'], active: ['sig'] },
  { deep: '這次之後旗標變 true，下一次完成才用 <code>vring_need_event(used_event, new, old)</code> 判斷。',
    cite: ['drivers/vhost/vhost.c', 'return vring_need_event(vhost16_to_cpu(vq, event), new, old);'] });

T.phase('④ 收回');
box.drv = '中斷處理中'; box.vgic = '已送達';
st('isr', '中斷', 0, '中斷到了，檢查每個佇列。', '<code>vm_interrupt()</code> 讀並 ack <code>INTERRUPT_STATUS</code>，呼叫 <code>vring_interrupt()</code>，它發現 used 有新的就呼叫 <code>virtblk_done()</code>。', { focus: ['drv'], active: ['irq'] });
st('dcb', '關中斷', 0, '正在收，先叫對方別再打斷。', '<code>virtblk_done()</code> 進迴圈先 <code>virtqueue_disable_cb()</code>。', { focus: ['drv'] });
g.no_intr = 1;
st('dcbw', '只記下來', 0, '這次是從中斷進來的，對方不會再打斷，記在自己這邊就好。', '<code>vring_interrupt()</code> 先設了 <code>event_triggered</code>。所以只改私有的 <code>avail_flags_shadow</code>，不寫共享記憶體就返回。', { focus: ['drv'] },
  { deep: '有 <code>EVENT_IDX</code> 時，裝置要等 <code>used-&gt;idx</code> 跨過 <code>used_event</code> 才中斷。門檻停在舊值，之後的完成不會再跨過它。' });
st('rmb', 'rmb', 0, '看到索引後才讀內容。', '<code>virtio_rmb()</code> 和裝置端的 <code>smp_wmb()</code> 配對。', { focus: ['used'], active: ['rdu'] });
const u = sh.used[g.last_used % N];
st('uid', '讀結果', 0, '讀回代號和長度。', `<code>id = ${u.id}</code>，<code>len = ${u.len}</code>。driver 用 <code>id</code> 查私有的 <code>desc_state[]</code>。`, { focus: ['used'], active: ['rdu'] });
ring[u.id] = null; ind[0] = ind[1] = ind[2] = null; g.num_free++; g.free_head = u.id; box.desc = '已歸還';
st('det', '歸還', 0, '格子放回空閒清單。', `<code>detach_buf_split()</code> 解除映射、釋放間接表。<code>num_free = ${g.num_free}</code>，<code>free_head = ${g.free_head}</code>。`, { focus: ['desc'] });
g.last_used++;
st('linc', 'last_used', 0, '記下收到哪裡。', `<code>last_used_idx = ${g.last_used}</code>。中斷仍關著，不更新 <code>used_event</code>。`, { focus: ['used'] });
g.no_intr = 0; sh.used_event = g.last_used; box.drv = '重開中斷';
st('ev', '開中斷', 0, '收完了，重新設門檻。', `<code>used_event = ${sh.used_event}</code>：下一筆完成時要中斷。它由 driver 寫，放在 avail 環的尾端。`, { focus: ['drv', 'avail'], active: ['pub'], label: { pub: 'used_event' } });
box.drv = sh.used_idx !== g.last_used ? '還有，再收' : '完成';
st('poll', '再查一次', 0, 'driver 取回結果後，重開通知再查一次。', `<code>virtqueue_poll()</code> 比較 <code>used-&gt;idx</code> 和 ${g.last_used}。相同，迴圈結束。`, { focus: ['used'], active: ['rdu'], label: { rdu: '再讀 idx' } },
  { ask: '少了這次重查，什麼時序會讓要求永遠不完成？', answer: 'guest 看到環空之後、寫 <code>used_event</code> 之前，裝置發布一筆。裝置讀到舊門檻，判定不用中斷；guest 也不再看。' });
T.emit(path.join(__dirname, 'vq.html'));
