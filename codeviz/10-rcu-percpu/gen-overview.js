'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: '一次 RCU 更新：發布、等待、回收',
  gist: '寫者換指標讓新讀者走新版本，等舊讀者離開後才回收舊版本。',
  lanes: ['寫者', '讀者', 'RCU'], variant: VARIANT, scale: '敘述用，box 上的值是示意', up: { href: 'intro.html', label: '回入門' },
  notes: ['走 security/yama 的 yama_ptracer_add()（B1 沒開 YAMA，只讀原始碼）。', '寬限期內部的 rcu_node 樹與 kthread 見 code-story 第 2、3 回。'] });
const Y = 'security/yama/yama_lsm.c';
T.fn('add', { file: Y, name: 'yama_ptracer_add()', start: 143 });
T.fn('find', { file: Y, name: 'ptracer_exception_found()', start: 300 });
T.fn('rep', { file: 'include/linux/rculist.h', name: 'list_replace_rcu()', start: 254 });
T.fn('gp', { file: 'kernel/rcu/tree.c', name: 'rcu_gp_cleanup()', start: 2177 });
T.fn('sheaf', { file: 'mm/slub.c', name: 'rcu_free_sheaf()', start: 6161 });
T.anchors({
  free: ['sheaf', 6182, 'if (__rcu_free_sheaf_prepare(s, sheaf))'],
  lock: ['find', 308, 'rcu_read_lock();'],
  take: ['add', 158, 'spin_lock(&ptracer_relations_lock);'],
  pub: ['rep', 259, 'rcu_assign_pointer(list_next_rcu(new->prev), new);'],
  queue: ['add', 167, 'kfree_rcu(relation, rcu);'],
  unlock: ['find', 337, 'rcu_read_unlock();'],
  end: ['gp', 2261, 'rcu_seq_end(&rcu_state.gp_seq);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在做什麼', layout: require('./layout') });
const v = { list: 'A → B → C', old: '還沒進場', new: '還沒進場', cb: '空', 'gp.st': '沒有在等' };
const s = (a, lane, short, simple, text, hl = {}, o = {}) => T.step(a, text, { lane, short, simple, exec: 'narr', ...o, P: { map: { values: { ...v }, ...hl } } });
T.phase('① 讀');
v.old = '走訪中';
s('lock', 1, '舊讀者', '讀者進場時不寫任何共享資料。', '<code>rcu_read_lock()</code> 後走訪串列。', { active: ['rdo'], focus: ['old'] });
T.phase('② 更新');
s('take', 0, '寫者互斥', '寫者之間仍然要自己互斥。', '<code>spin_lock()</code> 只管寫者和寫者；讀者不受影響。', { focus: ['writer'] });
v.list = 'A → B2 → C';
s('pub', 0, '換指標', '寫者準備好新節點，換一個指標。', '<code>list_replace_rcu()</code> 先填新節點，再 <code>rcu_assign_pointer()</code> 發布。', { active: ['upd'], focus: ['list'] },
  { drill: { page: 'detail.html', short: '換指標', label: '一步一步看指標怎麼改' } });
v.cb = 'B';
v['gp.st'] = '進行中';
s('queue', 0, '登記回收', '舊節點先放著，等大家走完。', '<code>kfree_rcu()</code> 登記後立刻返回，之後由一個寬限期放行。', { active: ['queue'], focus: ['cb'] });
T.phase('③ 寬限期與回收');
v.old = '已離開';
s('unlock', 1, '舊讀者離開', '舊讀者走完就離開。', '<code>rcu_read_unlock()</code>。CPU 之後回報 quiescent state；被搶佔過的讀者自己從清單移除。', { active: ['qs'], focus: ['old'] });
v['gp.st'] = '結束';
s('end', 2, '寬限期結束', '等到最後一個舊讀者離開，這一輪就結束。', '<code>rcu_gp_cleanup()</code> 推進 <code>gp_seq</code>，各 CPU 的 callback 變成可執行。', { active: ['free'], focus: ['gp.st'] });
v.cb = '空';
s('free', 2, '釋放', '舊節點現在才真正釋放。', '寬限期過後，RCU callback <code>rcu_free_sheaf()</code> 處理整批物件。這批通常放回 slab 的快取，B 可以再被配置；放不下才還給 slab。', { focus: ['cb'] });
T.emit(path.join(__dirname, 'overview.html'));
