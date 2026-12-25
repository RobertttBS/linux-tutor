'use strict';
const { trace, VARIANT } = require('./project');
const V = 'drivers/net/virtio_net.c', D = 'net/core/dev.c', G = 'net/core/gro.c', I = 'net/ipv4/ip_input.c';
const T = trace({ kind: 'detail', title: '一個封包從中斷到 IP 層', variant: VARIANT,
  gist: '封包資料從頭到尾沒搬動，換的是執行它的人和指著它的指標。',
  scale: '一個真實大小的封包：DHCP 回覆，frame 590 B（verify/ch18-skb-b3 量到的值）。緩衝區位移從 head 起算。',
  lanes: ['硬中斷', 'softirq（NAPI）'],
  up: { href: 'overview.html', label: '回總覽' },
  notes: ['只走「不併包、不分流」的路：UDP 封包、單一 CPU、沒有 XDP、沒有 threaded NAPI。', '指標位移由產生器照 skb_put、skb_pull 的規則算；執行脈絡是 GDB 量到的。'] });
T.fn('done', { file: V, name: 'skb_recv_done()', start: 2833 });
T.fn('sched', { file: V, name: 'virtqueue_napi_schedule()', start: 721 });
T.fn('poll', { file: V, name: 'virtnet_poll()', start: 3048 });
T.fn('p2s', { file: V, name: 'page_to_skb()', start: 845 });
T.fn('rdone', { file: V, name: 'virtnet_receive_done()', start: 2529 });
T.fn('grs', { file: G, name: 'gro_receive_skb()', start: 664 });
T.fn('dgr', { file: G, name: 'dev_gro_receive()', start: 497 });
T.fn('one', { file: 'include/net/gro.h', name: 'gro_normal_one()', start: 553 });
T.fn('comp', { file: D, name: 'napi_complete_done()', start: 7038 });
T.fn('core', { file: D, name: '__netif_receive_skb_core()', start: 6215 });
T.fn('ipc', { file: I, name: 'ip_rcv_core()', start: 510 });
T.anchors({
  done: ['done', 2839, 'virtqueue_napi_schedule(&rq->napi, rvq);'],
  off: ['sched', 725, 'virtqueue_disable_cb(vq);'],
  poll: ['poll', 3063, 'received = virtnet_receive(rq, budget, &xdp_xmit);'],
  p2s: ['p2s', 883, 'skb = virtnet_build_skb(buf, truesize, p - buf, len);'],
  eth: ['rdone', 2567, 'skb->protocol = eth_type_trans(skb, dev);'],
  grs: ['grs', 671, 'skb_gro_reset_offset(skb, 0);'],
  dgr: ['dgr', 515, 'list_for_each_entry_rcu(ptype, head, list)'],
  one: ['one', 556, 'list_add_tail(&skb->list, &gro->rx_list);'],
  comp: ['comp', 7071, 'gro_flush_normal(&n->gro, !!timeout);'],
  core: ['core', 6237, 'skb_reset_network_header(skb);'],
  ipc: ['ipc', 586, 'skb->transport_header = skb->network_header + iph->ihl*4;'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: require('./layout') });
T.panel({ id: 'mem', type: 'ds', title: '緩衝區和 skb 指標' });
T.panel({ id: 'skb', type: 'kv', title: '這一步的狀態' });

// ---- port ----
const END = 1216;
const s = { skb: null, ctx: '—' };
const skb_put = (n) => { s.skb.tail += n; s.skb.len += n; };
const skb_pull = (n) => { s.skb.data += n; s.skb.len -= n; };
const snap = (map) => {
  const k = s.skb;
  const ptrs = k ? { head: 0, data: k.data, tail: k.tail } : {};
  if (k && k.mac !== null) ptrs.mac = k.mac;
  if (k && k.net !== null) ptrs.net = k.net;
  if (k && k.trans !== null) ptrs.transport = k.trans;
  const byAt = {};
  for (const [n, at] of Object.entries(ptrs)) (byAt[at] ||= []).push(n);
  const merged = Object.fromEntries(Object.entries(byAt).map(([at, n]) => [n.join(', '), Number(at)]));
  // 大小已由 size 顯示，label 不重複；名稱要短，390px 才看得到右邊的指標
  return {
    map,
    mem: { items: [ { id: 'b', shape: 'memory', label: '緩衝區（位移）', base: 0, rows: [
      { id: 'vh', at: 0, size: 12, label: 'virtio header', cls: 'pool' },
      { id: 'eth', at: 12, size: 14, label: 'Ethernet', cls: 'good' },
      { id: 'iph', at: 26, size: 20, label: 'IP', cls: 'moved' },
      { id: 'udp', at: 46, size: 8, label: 'UDP', cls: 'need' },
      { id: 'pl', at: 54, size: 548, label: 'DHCP', cls: 'home' },
      { id: 'tr', at: 602, size: END - 602, label: 'tailroom', cls: 'ff' },
      { id: 'si', at: END, size: 320, label: 'shared_info', cls: 'ff' } ], ptrs: merged } ] },
    skb: { '執行脈絡': s.ctx, 'data（距 head）': k ? k.data : '還沒有 skb', 'len': k ? k.len : '—', 'network_header': k && k.net !== null ? k.net : '—', 'transport_header': k && k.trans !== null ? k.trans : '—' },
  };
};
const st = (a, text, o, map) => T.step(a, text, { exec: 'run', ...o, P: snap(map) });

T.phase('① 硬中斷');
s.ctx = '硬中斷（in_hardirq=1）';
st('done', '裝置已經用 DMA 把 virtio header 和 frame 寫進事先給它的緩衝區，然後發中斷。handler <code>skb_recv_done()</code> 只做一件事：排程這個佇列的 NAPI。此時還沒有 <code>sk_buff</code>。',
  { lane: 0, short: '中斷', simple: '網卡寫好資料，敲一下 CPU。', deep: '裝置寫的起點是緩衝區開頭：前 12 B 是 virtio 的 header，Ethernet frame 從第 12 B 開始。' },
  { active: ['dma', 'int'], focus: ['irq'], values: { buf: 'header + frame 590 B' } });
st('off', '<code>napi_schedule_prep()</code> 搶到 <code>SCHED</code> 之後，關掉這個佇列的 callback，掛上本 CPU 的 <code>poll_list</code>，舉起 <code>NET_RX_SOFTIRQ</code>。',
  { lane: 0, short: '關中斷', simple: '暫時叫網卡別再敲，工作排隊。', ask: '這時 skb 的 data 指到哪裡？', answer: '還沒有 skb。中斷處理完全不碰封包內容，所以畫面上只有緩衝區。' },
  { active: ['sched'], focus: ['irq'], values: { buf: 'header + frame 590 B', irq: 'SCHED 已設' } });

T.phase('② virtnet_poll');
s.ctx = 'softirq，budget=64（in_serving_softirq=1）';
st('poll', '<code>net_rx_action()</code> 呼叫 <code>virtnet_poll()</code>，最多收 <code>budget</code> 個。',
  { lane: 1, short: 'poll', simple: '稍後在軟中斷裡一次收一批。' },
  { active: ['sched'], focus: ['poll'], values: { buf: 'header + frame 590 B', poll: 'budget=64' } });
s.skb = { data: 0, tail: 0, len: 0, mac: null, net: null, trans: null };
s.skb.data += 12; s.skb.tail += 12; skb_put(590);
st('p2s', '封包大於 128 B 而且尾端放得下 <code>skb_shared_info</code>，所以不複製：直接拿緩衝區當 <code>head</code> 建 skb。<code>data</code> 跳過 12 B 的 virtio header。',
  { lane: 1, short: '建 skb', simple: '替現成的資料套上一個描述物件。', deep: '<code>skb-&gt;len=590</code>，<code>tail=602</code>，<code>end=1216</code>；<code>end</code> 之後是 320 B 的 <code>skb_shared_info</code>。小封包走另一條：<code>napi_alloc_skb()</code> 再複製。', cite: [V, 'if (!NET_IP_ALIGN && len > GOOD_COPY_LEN && tailroom >= shinfo_size) {'] },
  { active: ['read'], focus: ['buf'], values: { buf: 'skb->head', poll: '1 個 skb' } });
s.skb.mac = s.skb.data; skb_pull(14); s.skb.net = 26;
st('eth', '<code>eth_type_trans()</code> 記下 <code>mac_header</code>，把 <code>data</code> 往後移 14 B，回傳 <code>protocol=0x0800</code>。driver 再呼叫 <code>napi_gro_receive()</code>。',
  { lane: 1, short: 'eth', simple: '看完第一層標頭，指標往後挪。', ask: 'data 移了之後，Ethernet header 的內容還在嗎？', answer: '在。只有指標移動：<code>mac</code> 仍指著位移 12，之後可以用 <code>skb_mac_header()</code> 讀回來。' },
  { active: ['togro'], focus: ['buf'], values: { buf: 'data → IP', poll: '1 個 skb' } });

T.phase('③ GRO');
st('grs', '<code>gro_receive_skb()</code> 把 GRO 的暫存欄位歸零。GRO 用自己的位移往後解析，不移動 <code>data</code>。',
  { lane: 1, short: 'GRO 入口', simple: '併包程式偷看內容，不動指標。' },
  { active: ['togro'], focus: ['gro'], values: { gro: 'data_offset=0' } });
s.skb.trans = s.skb.data + 20;
st('dgr', '<code>dev_gro_receive()</code> 依 <code>protocol</code> 找到 IPv4 的 <code>gro_receive</code>，再往上到 UDP。這個埠沒有 socket 開啟 UDP GRO，所以不併，走 <code>GRO_NORMAL</code>。',
  { lane: 1, short: '不併', simple: '問各層能不能併，這次不能。', deep: '<code>inet_gro_receive()</code> 在這裡就把 <code>transport_header</code> 設成 IP header 之後（位移 46）。',  cite: [['net/ipv4/udp_offload.c', 'struct sk_buff *udp4_gro_receive(struct list_head *head, struct sk_buff *skb)'], ['net/ipv4/af_inet.c', 'skb_set_transport_header(skb, skb_gro_offset(skb));']] },
  { focus: ['gro'], values: { gro: 'UDP：不併' } });
st('one', '不併的封包掛上 <code>gro-&gt;rx_list</code>。累積到 <code>gro_normal_batch</code>（預設 8）個，或這一輪 poll 結束時，整串往上送。',
  { lane: 1, short: '掛清單', simple: '先放進籃子，湊一批再送。', cite: ['net/core/hotdata.c', '.gro_normal_batch = 8,'] },
  { active: ['put'], focus: ['list'], values: { list: '1 個 skb', gro: 'UDP：不併' } });
st('comp', '收到的數量少於 <code>budget</code>，driver 走收尾，<code>napi_complete_done()</code> 先把清單沖出去。',
  { lane: 1, short: '沖清單', simple: '沒有下一個了，籃子裡的先送走。' },
  { active: ['flush'], focus: ['list', 'core'], values: { list: '清空' } });

T.phase('④ 進協定層');
s.skb.net = s.skb.data;
st('core', '<code>__netif_receive_skb_core()</code> 依目前的 <code>data</code> 重設 <code>network_header</code>，讓 tap（tcpdump）看過，再依 <code>protocol</code> 找到 IPv4 的 handler。',
  { lane: 1, short: '分派', simple: '依封包種類決定交給誰。', deep: '<code>transport_header</code> 在 GRO 時已經設好（46），所以這裡不重設：只有沒設過才會設到 <code>data</code>。', cite: [D, 'if (!skb_transport_header_was_set(skb))', 6243] },
  { active: ['toip'], focus: ['core'], values: { core: '0x0800' } });
st('ipc', '整串封包走的是 <code>ip_list_rcv()</code>（單一封包版是 <code>ip_rcv()</code>），兩者都呼叫 <code>ip_rcv_core()</code> 檢查 header，並依 <code>ihl</code> 再算一次 <code>transport_header</code>（仍是 46）。<code>data</code> 仍指著 IP header。',
  { lane: 1, short: 'IP 層', simple: '網路層驗過標頭，記下下一層位置。', deep: '剝掉 IP header 要到 <code>ip_local_deliver_finish()</code> 的 <code>__skb_pull()</code>，在 netfilter 和路由之後。', cite: [I, '__skb_pull(skb, skb_network_header_len(skb));'],
    ask: '到這裡，封包資料一共被複製了幾次（guest kernel 裡）？', answer: '0 次。data 從 12 移到 26，位元組一直在原來的緩衝區。' },
  { active: ['toip'], focus: ['ip'], values: { ip: 'data=net=26' } });
T.emit(require('path').join(__dirname, 'packet.html'));
