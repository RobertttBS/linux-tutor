'use strict';
const path = require('path');
const { trace, code, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: 'AF_XDP copy 模式收一個封包',
  gist: '封包進了 driver 的頁，程式把它轉給 socket，kernel 抄進共用記憶體再通知 user。',
  variant: VARIANT, scale: '一個封包。畫面上的值是示意。', notes: ['zero-copy 路徑見 code-story 第 5 回。', 'mlx5 見第 6 回，未在硬體上執行。'] });
code(T, {
  umain: ['apps/ch20-lab/xsklab.c', 'int main(', 'xsklab 的 main()（使用者空間）'],
  pool: ['net/xdp/xsk_buff_pool.c', 'int xp_assign_dev(struct xsk_buff_pool *pool,', 'xp_assign_dev()'],
  handler: ['drivers/net/virtio_net.c', 'static int virtnet_xdp_handler(struct bpf_prog *xdp_prog, struct xdp_buff *xdp,', 'virtnet_xdp_handler()', 1600],
  xsk: ['net/core/filter.c', 'static inline int __xdp_do_redirect_xsk(struct bpf_redirect_info *ri,', '__xdp_do_redirect_xsk()'],
  rcv: ['net/xdp/xsk.c', 'static int __xsk_rcv(struct xdp_sock *xs, struct xdp_buff *xdp, u32 len)', '__xsk_rcv()'],
  flush: ['net/xdp/xsk.c', 'static void xsk_flush(struct xdp_sock *xs)', 'xsk_flush()'],
}, {
  ufill: ['umain', 'store(fq.prod, NRX);'],
  uread: ['umain', 'struct xdp_desc r = ((struct xdp_desc *)rx.desc)[rc % RING];'],
  bind: ['pool', 'if (force_copy)'],
  run: ['handler', 'act = bpf_prog_run_xdp(xdp_prog, xdp);'],
  redir: ['xsk', 'err = __xsk_map_redirect(fwd, xdp);'],
  alloc: ['rcv', 'xsk_xdp = xsk_buff_alloc(xs->pool);'],
  wake: ['flush', 'sock_def_readable(&xs->sk);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: require('./layout') });
const P = (focus, active = [], values = {}) => ({ map: { focus, active, values } });
const s = (a, short, simple, text, P_, extra) => T.step(a, text, Object.assign({ exec: 'narr', short, simple, P: P_ }, extra));
s('bind', 'bind', '把一個接收佇列指給 socket。', '<code>bind()</code> 走到 <code>xp_assign_dev()</code>。copy 模式到這裡就返回，driver 不換 buffer 來源。', P(['xsk']));
s('ufill', '交出空位', 'user 先放幾塊空位給 kernel。', '使用者空間把 chunk 偏移放進 fill ring。kernel 收包時才會取。', P(['fq', 'umem'], ['appf']));
s('run', '跑程式', '網卡寫好封包，driver 跑程式。', '網卡把封包 DMA 進 page pool 的頁。<code>virtnet_xdp_handler()</code> 執行 XDP 程式，它回傳 <code>XDP_REDIRECT</code>。', P(['page', 'xdp'], ['dma', 'run']));
s('redir', 'redirect', '依程式指定的目標分派。', 'driver 呼叫 <code>xdp_do_redirect()</code>。目標是 xskmap，直接呼叫 <code>__xsk_map_redirect()</code>，不經 bulk queue。', P(['xsk'], ['redir']));
s('alloc', '複製', '拿一塊空位，把封包抄進去。', '<code>__xsk_rcv()</code> 從 fill ring 取位址、<code>memcpy</code>、寫 RX descriptor，再歸還原本的頁。', P(['umem', 'fq'], ['fqr', 'copy']), { drill: { page: 'rx.html', short: '取 chunk', label: '三個封包與 ring 索引' } });
s('wake', '公布', '整批做完才通知。', 'NAPI 結束前 <code>xdp_do_flush()</code> 走到 <code>xsk_flush()</code>：公布 RX 的 producer，喚醒 socket。', P(['rx', 'app'], ['rxw']));
s('uread', 'user 收', 'user 醒來，直接讀共用記憶體。', '<code>poll()</code> 回報可讀。user 讀 RX ring，拿偏移和長度去 UMEM 讀封包，之後把 chunk 放回 fill ring。', P(['app'], ['appr', 'appu', 'appf']));
T.emit(path.join(__dirname, 'overview.html'));
