'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: '排隊的 spinlock：誰、什麼資料、怎麼通知',
  gist: '鎖本身很小，只記誰拿著和隊尾；排隊的人把節點放在自己那顆處理器上。', variant: VARIANT, scale: '4 顆 CPU' });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const v = {};
const s = (short, simple, text, hl, o = {}) => T.step(null, text, { exec: 'concept', short, simple, ...o, P: { map: { values: { ...v }, ...hl } } });
s('四顆 CPU', '有幾顆處理器要用同一份資料。', '四顆 CPU 搶同一把 <code>spinlock_t</code>。等的人不睡，一直佔著 CPU。', { focus: ['c0', 'c1', 'c2', 'c3'] });
s('鎖字', '鎖只有四個位元組，分三欄。', '<code>locked</code>：有人持有。<code>pending</code>：下一位已經在等。<code>tail</code>：隊伍最後一個是誰。', { focus: ['lk'] });
s('節點', '每顆處理器預先有自己的排隊牌。', 'per-CPU 的 <code>qnodes[4]</code>：task、softirq、hardirq、NMI 各一層。拿鎖時不配置記憶體。', { focus: ['n2', 'n3'] });
s('通知', '沒有中斷、沒有喚醒，全靠寫記憶體讓對方看見。', '放鎖者寫鎖字；隊首寫下一位節點的 <code>locked</code>。寫方用 release，讀方用 acquire。', { active: ['hand'], focus: ['n3'] });
s('問題一', '想一想：排第三的人放鎖時要通知誰。', '先猜再往下。', { focus: ['lk'] }, { ask: '持有者放鎖時，需要知道誰在排隊嗎？', answer: '不需要。它只把 <code>locked</code> 寫 0。等的人自己在看。' });
s('問題二', '想一想：第二個人為什麼不用排隊牌。', '接著看總覽。', { focus: ['lk.pend'] }, { ask: '只有一個持有者、一個等待者時，會碰幾個節點？', answer: '0 個。只用鎖字的 pending 欄。', link: { href: 'overview.html', label: '下一頁：三條路' } });
T.emit(path.join(__dirname, 'intro.html'));
