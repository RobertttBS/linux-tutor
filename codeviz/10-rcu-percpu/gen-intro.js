'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'RCU：誰碰誰的資料',
  gist: '讀者直接讀，寫者做新版本，舊版本等讀者散了再丟。', variant: VARIANT, scale: '概念圖，不含真實數值' });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const c = (s, simple, text, map, o) => T.step(null, text, { exec: 'concept', short: s, simple, ...o, P: { map } });
c('串列', '讀多寫少的資料放在一條串列上。', '節點之間用指標相連，讀者只順著指標走。', { focus: ['list'] });
c('讀者', '讀者不拿鎖，直接讀。', '<code>rcu_read_lock()</code> 只標記「我在裡面」。', { active: ['rdo', 'rdn'], focus: ['old', 'new'], label: { rdo: 'CPU 讀 RAM', rdn: 'CPU 讀 RAM' } });
c('寫者', '寫者不原地改，做一份新的再換指標。', '讀者看到的不是舊版就是新版。', { active: ['upd'], focus: ['writer'] });
c('舊節點', '換下來的舊節點可能還有人在看。', '所以不能馬上 <code>kfree()</code>。', { active: ['queue'], focus: ['cb'] });
c('寬限期', '等換指標前就進場的人全部離開。', '這段等待叫 grace period。之後進場的人不用等。', { active: ['qs', 'free'], focus: ['gp'] });
c('考考你 1', '寬限期在等誰。', '寫者換完指標後，有一個新讀者一直讀很久。', { focus: ['new'] },
  { ask: '寬限期會等這個新讀者嗎？', answer: '不會。它進場時舊節點已經摘掉，拿不到指向舊節點的指標。' });
c('考考你 2', '下一頁看完整路徑。', '舊讀者停在被換掉的節點上。', { focus: ['old'] },
  { ask: '它還能走到下一個節點嗎？', answer: '能。摘掉節點時不改它的 <code>next</code>。', link: { href: 'overview.html', label: '下一頁：完整路徑' } });
T.emit(path.join(__dirname, 'intro.html'));
