'use strict';
const path = require('path');
const { trace, stepOf, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'buddy 配置器：先建立畫面',
  gist: '空閒記憶體按二的次方大小分堆；要小塊就把大塊對半切，還回來能併就併。',
  variant: VARIANT, scale: '概念頁，沒有數值。', notes: ['細節和實測在 code-story Ch11。'] });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const P = (focus, active = []) => ({ map: { focus, active, values: {} } });
T.step(null, '實體記憶體切成 4 KiB 的 page frame。配置器只給二的次方個：1、2、4…1024 頁，次方數叫 <code>order</code>。', { exec: 'concept', short: 'order', simple: '只賣固定幾種大小。', P: P(['caller']) });
T.step(null, '每種大小有一條空閒串列 <code>free_area[order]</code>。要哪個大小，就到哪一條拿。', { exec: 'concept', short: '串列', simple: '每種大小各放一堆。', P: P(['area']) });
T.step(null, '沒貨就把更大的一塊對半切，一半繼續切，另一半放回小一號的那堆。', { exec: 'concept', short: '切', simple: '大的切小，剩的放回去。', P: P(['alloc', 'area'], ['take']) });
T.step(null, '一塊的鄰居（buddy）位址只差一個位元。兩塊都空、大小相同，就併回去。', { exec: 'concept', short: '併', simple: '鄰居空著就黏回大塊。', ask: '兩個相鄰的 16 頁塊都空，一定能併嗎？', answer: '不一定。只有從同一個 32 頁塊切出來的兩塊（位址只差 16）才是 buddy。', P: P(['free', 'page'], ['look']) });
T.step(null, '記帳寫在開頭那一頁的 <code>struct page</code>：<code>PageBuddy</code> 旗標加 <code>private</code> 裡的 order。', { exec: 'concept', short: '記帳', simple: '帳寫在塊的第一頁上。', link: { href: stepOf(path.join(__dirname, 'buddy.html'), 'A 找貨'), label: '下一頁：逐步看一次' }, P: P(['page'], ['mark']) });
T.emit(path.join(__dirname, 'intro.html'));
