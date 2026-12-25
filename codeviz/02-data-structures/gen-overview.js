'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const FAIR = 'kernel/sched/fair.c', AUG = 'include/linux/rbtree_augmented.h', RB = 'lib/rbtree.c';
const T = trace({ kind: 'overview', title: '一個 task 排進 augmented rbtree',
  gist: '插入時更新經過的祖先，旋轉時修正兩個節點，挑任務時用摘要剪枝。',
  lanes: ['fair 排程器', 'rbtree'], variant: VARIANT, scale: '敘述用，沒有真實數值',
  up: { href: 'intro.html', label: '回入門' }, notes: ['只走插入和查詢；刪除的摘要更新不在本頁。'] });
T.fn('enq', { file: FAIR, name: '__enqueue_entity()', start: 1018 });
T.fn('add', { file: AUG, name: 'rb_add_augmented_cached()', start: 73 });
T.fn('ins', { file: RB, name: '__rb_insert()', start: 85 });
T.fn('rot', { file: AUG, name: 'RBNAME ## _rotate', start: 237, end: 243 });
T.fn('pick', { file: FAIR, name: 'pick_eevdf()', start: 1132 });
T.anchors({
  init: ['enq', 1024, 'se->min_vruntime = se->vruntime;'],
  call: ['enq', 1028, 'rb_add_augmented_cached'],
  merge: ['add', 83, 'augment->merge(parent, node);'],
  link: ['add', 92, 'rb_link_node(node, parent, link);'],
  bal: ['ins', 110, 'if(rb_is_black(parent))'],
  r3: ['ins', 181, 'augment_rotate(gparent, parent);'],
  cpy: ['rot', 242, '__compute(old, false);'],
  prune: ['pick', 1176, 'if (left && vruntime_eligible(cfs_rq,'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: require('./layout') });
const s = (a, text, o) => T.step(a, text, { exec: 'narr', ...o });
T.phase('① 插入');
s('init', '還沒插入前，節點的摘要只描述自己：<code>min_vruntime = vruntime</code>。', { lane: 0, short: '初始化', simple: '新節點先把摘要設成自己的值。', P: { map: { focus: ['fair'] } } });
s('call', '交給 <code>rb_add_augmented_cached()</code>，帶著比較函式和 callback 表。', { lane: 0, short: '呼叫', simple: '把節點和合併規則交給樹的程式。', P: { map: { active: ['enq'], focus: ['helper'] } } });
s('merge', '往下找位置時，每經過一個節點就把新節點的值併進它。這個節點之後一定是新節點的祖先。', { lane: 1, short: '併摘要', simple: '往下走時順手更新每個經過的祖先。', drill: { page: 'augmented-insert.html', short: '併 30', label: '併摘要與旋轉' }, P: { map: { active: ['merge'], focus: ['tree'] } } });
s('link', '掛到空位，之後交給平衡程式。', { lane: 1, short: '掛上', simple: '把節點掛到空位上。', P: { map: { active: ['merge'], values: { tree: '新節點是紅色' } } } });
T.phase('② 平衡');
s('bal', 'parent 是黑色就結束。否則看 uncle：紅色就變色往上，黑色就旋轉。', { lane: 1, short: '檢查顏色', simple: '只有出現連續兩個紅節點時才需要修。', P: { map: { active: ['fix'], focus: ['helper', 'core'] } } });
s('r3', '旋轉後呼叫使用者的 rotate callback，參數是舊的子樹根和新的子樹根。', { lane: 1, short: '旋轉', simple: '旋轉一次讓高的那邊降下來。', drill: { page: 'augmented-insert.html', short: '旋轉 40', label: '旋轉時的摘要' }, P: { map: { active: ['rot', 'aug'], focus: ['core', 'cb'] } } });
s('cpy', '新根抄舊根的摘要（子樹內容相同），舊根用它的新子節點重算。', { lane: 1, short: '修兩個', simple: '新的子樹根抄舊值，降下去的節點重算。', P: { map: { active: ['cbw'], focus: ['cb'] } } });
T.phase('③ 查詢');
s('prune', '左子樹的 <code>min_vruntime</code> 有資格就進去；沒有就不用看整棵左子樹。', { lane: 0, short: '剪枝', simple: '看一個摘要就能跳過整棵子樹。', P: { map: { active: ['read'], focus: ['pick'] } } });
T.emit(path.join(__dirname, 'overview.html'));
