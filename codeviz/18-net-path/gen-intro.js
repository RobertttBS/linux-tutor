'use strict';
const path = require('path');
const { trace, stepOf, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: '收包路徑：誰在什麼時候碰封包',
  gist: '網卡寫記憶體，中斷排工作，軟中斷收包，再交給網路層。',
  variant: VARIANT, scale: '概念圖，不含真實數值' });
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: require('./layout') });
const c = (s, simple, text, map, o) => T.step(null, text, { exec: 'concept', short: s, simple, P: { map }, ...o });
c('緩衝區', '收包用的記憶體事先就準備好，網卡直接寫進去。', 'driver 先把空的緩衝區放進 RX virtqueue。封包到達時裝置用 DMA 填它。', { active: ['dma'], focus: ['buf'] });
c('中斷', '中斷只負責叫人，不處理內容。', '<code>skb_recv_done()</code> 在硬中斷裡，只排程 NAPI。', { active: ['int'], focus: ['irq'] });
c('NAPI', '真正的工作在稍後成批做。', '<code>virtnet_poll()</code> 在 softirq 裡收包，有上限 <code>budget</code>。', { active: ['sched'], focus: ['poll'] });
c('GRO', '往上送之前，能併的小封包先併起來。', 'GRO 暫存同一條流的封包；不能併的放進 <code>rx_list</code> 成批送。', { active: ['togro', 'put'], focus: ['gro'] });
c('考考你 1', '收包的內容在中斷裡不會被讀。', '想一想：高流量時中斷次數和封包數一樣多嗎？', { focus: ['irq'] }, { ask: '高流量時中斷次數和封包數一樣多嗎？', answer: '不一樣。排程 NAPI 時就關掉該佇列的 callback，收完才重開。期間到的封包由同一輪 poll 收走。' });
c('考考你 2', '下一頁看完整路徑。', '想一想：中斷處理完時，有沒有任何封包物件存在？', { focus: ['poll'] }, { ask: '中斷處理完時，這個封包有 sk_buff 了嗎？', answer: '沒有。skb 是在 <code>virtnet_poll()</code> 裡才建立的。', link: { href: stepOf(path.join(__dirname, 'overview.html'), '中斷'), label: '看完整路徑' } });
T.emit(path.join(__dirname, 'intro.html'));
