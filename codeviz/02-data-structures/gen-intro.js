'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'intro', title: 'augmented rbtree：誰在維護摘要',
  gist: '樹上每個節點多記一句「我這棵子樹裡最小的值」，插入和旋轉時跟著修。',
  variant: VARIANT, scale: '概念圖，不含真實數值' });
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: require('./layout') });
const c = (s, simple, text, map) => T.step(null, text, { exec: 'concept', short: s, simple, P: { map } });
c('樹', '要排序的任務放在一棵平衡樹裡。', '<code>tasks_timeline</code> 是一棵紅黑樹，排序鍵是 deadline。節點嵌在 <code>sched_entity</code> 裡。', { focus: ['tree'] });
c('摘要', '每個節點多記整棵子樹裡的最小值。', '<code>min_vruntime</code> = 自己的 <code>vruntime</code> 和兩個子節點 <code>min_vruntime</code> 的最小值。', { focus: ['tree'], values: { tree: '節點：鍵、值、子樹最小值' } });
c('使用者', '使用者只負責說怎麼合併摘要。', '<code>RB_DECLARE_CALLBACKS</code> 產生 merge、rotate、copy、propagate 四個 callback。', { focus: ['cb'] });
c('插入', '插入時一路往下，順手更新經過的每個祖先。', '<code>rb_add_augmented_cached()</code> 邊找位置邊呼叫 merge。', { active: ['enq', 'merge'], focus: ['helper'] });
c('旋轉', '旋轉只改變兩個節點的子樹，所以只修這兩個。', '<code>lib/rbtree.c</code> 旋轉後呼叫 rotate callback。其他節點的子樹內容沒變。', { active: ['rot', 'aug'], focus: ['core', 'cb'] });
c('查詢', '找任務時看摘要，整棵沒希望的子樹直接跳過。', '<code>pick_eevdf()</code> 看左子樹的 <code>min_vruntime</code> 決定要不要進去。', { active: ['read'], focus: ['pick'] });
T.step(null, '想一想：旋轉之後，旋轉點上面的祖先要不要重算摘要？', { exec: 'concept', short: '考考你 1', simple: '旋轉只在子樹內部搬動節點。',
  ask: '旋轉之後，上面祖先的摘要要重算嗎？', answer: '不用。旋轉後同一棵子樹包含的節點沒有變，所以它的最小值沒變。新的子樹根直接抄舊根的值（rotate callback 的第一步）。', P: { map: { focus: ['cb'] } } });
T.step(null, '下一頁看完整路徑。', { exec: 'concept', short: '考考你 2', simple: '摘要只能由自己和子節點算出。',
  ask: '「子樹裡第 k 小的值」能不能當 augmented 摘要？', answer: '單一數字不行。摘要必須能只用自己和兩個子節點的摘要算出。最小值、最大值、總和、節點數可以。', link: { href: 'overview.html', label: '下一頁：完整路徑' }, P: { map: {} } });
T.emit(path.join(__dirname, 'intro.html'));
