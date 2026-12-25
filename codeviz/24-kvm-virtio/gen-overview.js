'use strict';
const path = require('path');
const { trace, code, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: '一個 virtio 要求：從 driver 到裝置再回來',
  gist: '資料放在共享記憶體裡，兩邊只用一次敲門和一次中斷通知對方。',
  variant: VARIANT, scale: '一個要求。畫面上的值是示意。', notes: ['裝置端以 vhost 的程式當錨點；lab 實際跑的是 QEMU 的 virtio-blk。', 'KVM 的 ioeventfd、irqfd 路徑見 code-story 第 3、5 回。'] });
code(T, {
  add: ['drivers/virtio/virtio_ring.c', 'static inline int virtqueue_add_split(struct vring_virtqueue *vq,', 'virtqueue_add_split()'],
  qrq: ['drivers/block/virtio_blk.c', 'static blk_status_t virtio_queue_rq(struct blk_mq_hw_ctx *hctx,', 'virtio_queue_rq()'],
  io: ['virt/kvm/eventfd.c', 'ioeventfd_write(struct kvm_vcpu *vcpu, struct kvm_io_device *this, gpa_t addr,', 'ioeventfd_write()'],
  get: ['drivers/vhost/vhost.c', 'int vhost_get_vq_desc_n(struct vhost_virtqueue *vq,', 'vhost_get_vq_desc_n()'],
  used: ['drivers/vhost/vhost.c', 'int vhost_add_used_n(struct vhost_virtqueue *vq, struct vring_used_elem *heads,', 'vhost_add_used_n()'],
  irqfd: ['virt/kvm/eventfd.c', 'irqfd_wakeup(wait_queue_entry_t *wait, unsigned mode, int sync, void *key)', 'irqfd_wakeup()'],
  done: ['drivers/block/virtio_blk.c', 'static void virtblk_done(struct virtqueue *vq)', 'virtblk_done()'],
}, {
  add: ['add', 'vq->split.vring.avail->idx = cpu_to_virtio16(vq->vq.vdev,'],
  kick: ['qrq', 'virtqueue_notify(vblk->vqs[qid].vq);'],
  io: ['io', 'eventfd_signal(p->eventfd);'],
  get: ['get', 'if (unlikely(vhost_get_avail_head(vq, &ring_head,'],
  used: ['used', 'if (vhost_put_used_idx(vq)) {'],
  irq: ['irqfd', 'kvm_arch_set_irq_inatomic(&irq, kvm,'],
  done: ['done', 'blk_mq_complete_request(req);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: require('./layout') });
const v = {};
const s = (a, short, simple, text, focus, active, extra) => T.step(a, text, Object.assign({ exec: 'narr', short, simple, P: { map: { focus, active, values: Object.assign({}, v) } } }, extra));
v.drv = '填好要求';
s('add', '發布', '把要求寫進共享記憶體，索引加一。', 'driver 填 descriptor，把 head 放進 available ring，再更新 <code>avail-&gt;idx</code>。', ['desc', 'avail'], ['fill', 'pub'], { drill: { page: 'vq.html', short: 'avail idx', label: '逐步看環怎麼改' } });
v.drv = '敲門';
s('kick', '敲門', '需要時才叫對方。', '<code>virtqueue_kick_prepare()</code> 回傳要敲，鎖外呼叫 <code>virtqueue_notify()</code>，寫 MMIO。', ['drv', 'kvm'], ['kick'], { drill: { page: 'vq.html', short: '要敲嗎', label: '通知門檻怎麼算' } });
v.kvm = 'eventfd';
s('io', '收下', 'kernel 收下敲門，guest 立刻繼續跑。', '有掛 <code>ioeventfd</code> 時，KVM 只做 <code>eventfd_signal</code>，不回使用者空間。', ['kvm'], ['ev']);
v.dev = '處理中';
s('get', '取要求', '裝置從共享記憶體讀出要求。', '裝置端讀 available ring 拿 head，再順著 descriptor 找到資料位置。', ['dev', 'avail', 'desc'], ['rda', 'rdd'], { drill: { page: 'vq.html', short: '讀 head', label: '裝置端的步驟' } });
v.dev = '完成';
s('used', '回報', '結果寫進另一個環。', '裝置寫 used ring 的 <code>id</code> 和 <code>len</code>，再更新 <code>used-&gt;idx</code>。', ['used'], ['wu']);
v.vgic = 'pending';
s('irq', '中斷', '需要時把中斷送進 guest。', '裝置寫 call eventfd。<code>irqfd_wakeup()</code> 直接注入虛擬中斷，不經 vCPU thread。', ['vgic'], ['sig', 'irq']);
v.drv = '收回'; v.vgic = '已送達';
s('done', '收回', 'driver 取回結果，歸還格子。', '<code>virtblk_done()</code> 關掉通知、逐筆收、重開通知再查一次。', ['drv', 'used'], ['rdu'], { drill: { page: 'vq.html', short: '再查一次', label: '為什麼要再查' } });
T.emit(path.join(__dirname, 'overview.html'));
