'use strict';
const { trace, VARIANT } = require('./project');
const V = 'drivers/net/virtio_net.c', D = 'net/core/dev.c', G = 'net/core/gro.c';
const T = trace({ kind: 'overview', title: '收包路徑總覽',
  gist: '中斷只叫人，輪詢時成批收包，併過再交給網路層。',
  lanes: ['硬中斷', 'softirq（NAPI）'], variant: VARIANT, scale: '敘述用，沒有真實數值',
  up: { href: 'intro.html', label: '回入門' }, notes: ['只走接收方向；送出和多 CPU 分流見第五、六回。'] });
T.fn('done', { file: V, name: 'skb_recv_done()', start: 2833 });
T.fn('poll', { file: V, name: 'virtnet_poll()', start: 3048 });
T.fn('rdone', { file: V, name: 'virtnet_receive_done()', start: 2529 });
T.fn('grs', { file: G, name: 'gro_receive_skb()', start: 664 });
T.fn('comp', { file: D, name: 'napi_complete_done()', start: 7038 });
T.fn('core', { file: D, name: '__netif_receive_skb_core()', start: 6215 });
T.anchors({
  done: ['done', 2839, 'virtqueue_napi_schedule(&rq->napi, rvq);'],
  poll: ['poll', 3063, 'received = virtnet_receive(rq, budget, &xdp_xmit);'],
  eth: ['rdone', 2567, 'skb->protocol = eth_type_trans(skb, dev);'],
  grs: ['grs', 673, 'ret = gro_skb_finish(gro, skb, dev_gro_receive(gro, skb));'],
  comp: ['comp', 7071, 'gro_flush_normal(&n->gro, !!timeout);'],
  core: ['core', 6237, 'skb_reset_network_header(skb);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: require('./layout') });
const s = (a, text, o) => T.step(a, text, { exec: 'narr', ...o });
const d = (short, label) => ({ page: 'packet.html', short, label });
s('done', '網卡寫好緩衝區後發中斷。handler 只排程 NAPI。', { lane: 0, short: '中斷', simple: '網卡寫好資料，敲一下 CPU。', drill: d('中斷', '跟一個封包走完全程'), P: { map: { active: ['dma', 'int'], focus: ['irq'] } } });
s('poll', 'softirq 裡呼叫 <code>virtnet_poll()</code>，一次最多收 <code>budget</code> 個。', { lane: 1, short: 'poll', simple: '稍後在軟中斷裡一次收一批。', drill: d('poll', '建立 skb'), P: { map: { active: ['sched'], focus: ['poll'] } } });
s('eth', '每個緩衝區包成 skb，剝掉 Ethernet 層，交給 GRO。', { lane: 1, short: 'eth', simple: '看完第一層標頭，指標往後挪。', drill: d('eth', 'data 指標怎麼移'), P: { map: { active: ['read', 'togro'], focus: ['buf'] } } });
s('grs', '能併的併成大 skb，不能併的掛上 <code>rx_list</code>。', { lane: 1, short: 'GRO', simple: '問各層能不能併，不能併就先放籃子。', drill: d('不併', 'GRO 怎麼決定'), P: { map: { active: ['put'], focus: ['gro'] } } });
s('comp', '收尾時把清單整串交給協定層。', { lane: 1, short: '沖清單', simple: '沒有下一個了，籃子裡的先送走。', drill: d('沖清單', '清單何時送出'), P: { map: { active: ['flush'], focus: ['list'] } } });
s('core', '依 <code>protocol</code> 分派給 IPv4。', { lane: 1, short: '分派', simple: '依封包種類決定交給誰。', drill: d('分派', '進 IP 層'), P: { map: { active: ['toip'], focus: ['ip'] } } });
T.emit(require('path').join(__dirname, 'overview.html'));
