'use strict';
const path = require('path');
const S = require('../../tools/code-story/scripts/story-lib.js');
const P = S.project({ root: '/Volumes/LinuxSrc/linux', config: path.resolve(__dirname, '../../builds/b3/.config') });
module.exports = {
  chapter: n => P.chapter({ series: __dirname + '/series.json', n }),
  r: (id, t) => `<span data-ref="${id}">${t}</span>`,
  XDP_H: 'include/net/xdp.h', XDPC: 'net/core/xdp.c', FILTER: 'net/core/filter.c', DEV: 'net/core/dev.c',
  VIO: 'drivers/net/virtio_net.c', VETH: 'drivers/net/veth.c', XSK: 'net/xdp/xsk.c', POOL: 'net/xdp/xsk_buff_pool.c',
  Q: 'net/xdp/xsk_queue.h', MLX: 'drivers/net/ethernet/mellanox/mlx5/core/',
};
