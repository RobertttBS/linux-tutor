'use strict';
const path = require('path');
const { trace, stepOf, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'TCP 收送：誰持有資料',
  gist: '送端保留資料直到對方確認，收端用一把鎖分清誰能動連線。',
  variant: VARIANT, scale: '概念圖，不含真實數值' });
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: require('./layout') });
const c = (s, simple, text, map, o) => T.step(null, text, { exec: 'concept', short: s, simple, P: { map }, ...o });
c('送出佇列', '寫入的資料先排隊，確認前不丟。', '<code>write()</code> 只把資料放進 <code>sk_write_queue</code>；送出後搬到重傳樹。', { active: ['wr'], focus: ['wapp', 'sq'] });
c('放行', '能不能送由視窗決定。', '<code>tcp_write_xmit()</code> 受 cwnd、對端視窗和佇列上限限制。', { active: ['pull', 'ask'], focus: ['tx', 'cc'] });
c('軟中斷', '收包的人不能睡覺。', '收到的 segment 在 softirq 裡進 <code>tcp_v4_rcv()</code>。', { active: ['arrive'], focus: ['sirq'] });
c('兩層鎖', '一把短鎖保護「使用中」旗標。', '<code>slock</code> 是 spinlock；<code>owned</code> 表示有 process 正在用這個 socket。', { active: ['lk'], focus: ['lock'] });
c('backlog', '鎖被占用時，新資料先記在待辦清單。', '持有者在放手前處理 <code>sk_backlog</code>。', { active: ['enq', 'take'], focus: ['bl'] });
c('考考你 1', '收包端不能等。', '想一想：process 正在複製資料時，新封包會被丟掉嗎？', { focus: ['sirq', 'bl'] }, { ask: 'process 正在複製資料時，新到的 segment 會被丟掉嗎？', answer: '不會，只要 backlog 沒超過上限。它掛在 <code>sk_backlog</code>，由持有者處理。' });
c('考考你 2', '下一頁看整條路。', '想一想：送端的資料什麼時候才能釋放？', { focus: ['sq'] }, { ask: '送出後，送端的資料什麼時候才能釋放？', answer: '收到涵蓋它的累積 ACK 之後。在那之前它在重傳樹裡。', link: { href: stepOf(path.join(__dirname, 'overview.html'), '寫入'), label: '看完整路徑' } });
T.emit(path.join(__dirname, 'intro.html'));
