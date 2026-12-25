'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'AF_XDP：先建立畫面',
  gist: 'kernel 和使用者空間共用一塊記憶體，用幾個環形佇列傳遞「哪一塊給誰」。',
  variant: VARIANT, scale: '概念頁，沒有數值。', notes: ['送出方向（TX、completion ring）見 code-story 第 4 回。'] });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const P = (focus, active = []) => ({ map: { focus, active, values: {} } });
const s = (short, simple, text, P_, extra) => T.step(null, text, Object.assign({ exec: 'concept', short, simple, P: P_ }, extra));
s('兩塊記憶體', '網卡寫的地方和 user 讀的地方是兩塊。', '網卡 DMA 寫進 driver 的 page pool。使用者空間讀的是 <b>UMEM</b>：自己配置、切成 chunk、交給 kernel 釘住的記憶體。', P(['page', 'umem'], ['dma']));
s('守門的程式', '哪些封包走這條路，由一段小程式決定。', 'XDP 程式在 driver 收包迴圈裡執行。回 <code>XDP_REDIRECT</code> 到 xskmap 的封包才給 socket，其他照常走 stack。', P(['xdp', 'drv'], ['run']));
s('交空位', '先給空位，才收得到。', '<b>fill ring</b>：user 生產、kernel 消費。裡面只放 chunk 的偏移。', P(['fq'], ['appf']));
s('收件單', '收到的東西用一張單子通知。', '<b>RX ring</b>：kernel 生產、user 消費。每格是偏移和長度，資料本身留在 UMEM。', P(['rx'], ['rxw']), { ask: '每個 ring 為什麼不用鎖？', answer: '只有一個生產者和一個消費者，各自只寫自己的索引，靠 release/acquire 排順序。' });
s('循環', '讀完的空位要還回去。', 'user 讀完後把 chunk 放回 fill ring。不還的話很快就沒空位，封包被丟掉。', P(['app', 'fq'], ['appf']), { ask: 'copy 模式比 zero-copy 多做什麼？', answer: '多一次從收包頁到 UMEM 的 memcpy。', link: { href: 'overview.html', label: '下一頁：跟著一個封包走' } });
T.emit(path.join(__dirname, 'intro.html'));
