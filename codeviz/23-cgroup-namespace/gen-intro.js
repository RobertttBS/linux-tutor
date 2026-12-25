'use strict';
const path = require('path');
const { trace, stepOf, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'cgroup 記憶體上限：先建立畫面',
  gist: '每一組行程有一本帳，寫著用了多少和最多能用多少。', variant: VARIANT, scale: '概念頁，沒有實測數值。', notes: ['細節與實測在 code-story Ch23 第 5 回。'] });
T.panel({ id: 'map', type: 'diagram', title: '角色', layout: require('./layout') });
const P = (focus, active = []) => ({ map: { focus, active, values: {} } });
const st = (short, simple, text, P_, extra) => T.step(null, text, Object.assign({ exec: 'concept', short, simple, P: P_ }, extra));
st('帳本', '每一組有自己的帳本，帳本之間有父子關係。', '<code>page_counter</code> 記 <code>usage</code> 和 <code>max</code>，用父指標串起來。子組用的也算在父組上。', P(['cg', 'top'], ['up']));
st('預支', '為了不讓大家搶同一本帳，每顆 CPU 先多記一些放手邊。', '每顆 CPU 有一個 stock。所以帳面用量可能比實際多一點。', P(['stock'], ['take']));
st('超限', '帳記不下時，先想辦法丟掉丟得掉的東西。', '回收的範圍是超限的那一組。乾淨的檔案內容丟得掉；沒有 swap 時匿名資料丟不掉。', P(['rc'], ['reclaim']),
  { ask: '一組只讀一個很大的檔案，超過上限很多倍。會有行程被終止嗎？', answer: '一般不會。讀過的檔案頁是乾淨的，回收掉就有空位。' });
st('OOM', '丟不掉時，才在這一組裡挑一個行程終止。', '這叫 memcg OOM。挑選和終止都不出這一組。', P(['oom', 'victim'], ['ask', 'kill']),
  { ask: '子組沒超過自己的上限，父組超過了。子組裡的行程可能被選中嗎？', answer: '可能。超限的是父組，掃描範圍是父組整棵子樹。', link: { href: stepOf(path.join(__dirname, 'overview.html'), '缺頁'), label: '下一頁：整條路徑' } });
T.emit(path.join(__dirname, 'intro.html'));
