'use strict';
const path = require('path');
const { trace, dsWalk, VARIANT } = require('./project');
const T = trace({ kind: 'detail', title: 'RCU 換掉串列裡的一個節點',
  gist: '寫者準備好新節點，換一個指標，等舊讀者走完才丟掉舊節點。',
  lanes: ['寫者', '舊讀者', '新讀者', 'RCU'], variant: VARIANT,
  scale: '串列只有 A、B、C 三個節點；B2 取代 B。節點名字是示意。',
  model: 'Documentation/RCU 的寬限期保證：寬限期開始前就存在的讀端臨界區全部結束後，寬限期才結束。',
  notes: ['真實程式是 security/yama 的 yama_ptracer_add()。B1 沒開 CONFIG_SECURITY_YAMA，這裡用移植的串列操作逐步執行。', '同樣的行為在 apps/ch10-lab 的 mode=list 有實測。', '不含新增（找不到同一個 tracee）和 invalid 節點的清理。'],
  up: { href: 'overview.html', label: '回總覽' } });
const RL = 'include/linux/rculist.h';
const Y = 'security/yama/yama_lsm.c';
T.fn('rep', { file: RL, name: 'list_replace_rcu()', start: 254 });
T.fn('each', { file: RL, name: 'list_for_each_entry_rcu()', start: 475, end: 479 });
T.fn('add', { file: Y, name: 'yama_ptracer_add()', start: 143 });
T.fn('find', { file: Y, name: 'ptracer_exception_found()', start: 300 });
T.fn('unl', { file: 'kernel/rcu/tree_plugin.h', name: '__rcu_read_unlock()', start: 428 });
T.fn('sheaf', { file: 'mm/slub.c', name: 'rcu_free_sheaf()', start: 6161 });
T.anchors({
  olock: ['find', 308, 'rcu_read_lock();'],
  ostep: ['each', 477, 'pos = list_entry_rcu((head)->next'],
  free: ['sheaf', 6182, 'if (__rcu_free_sheaf_prepare(s, sheaf))'],
  match: ['add', 165, 'if (relation->tracee == tracee) {'],
  next: ['rep', 257, 'new->next = old->next;'],
  prev: ['rep', 258, 'new->prev = old->prev;'],
  pub: ['rep', 259, 'rcu_assign_pointer(list_next_rcu(new->prev), new);'],
  back: ['rep', 260, 'new->next->prev = new;'],
  poison: ['rep', 261, 'old->prev = LIST_POISON2;'],
  queue: ['add', 167, 'kfree_rcu(relation, rcu);'],
  adv: ['each', 479, 'pos = list_entry_rcu(pos->member.next'],
  unlock: ['unl', 433, 'if (rcu_preempt_read_exit() == 0) {'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在做什麼', layout: require('./layout') });
T.panel({ id: 'heap', type: 'ds', title: '記憶體裡的串列' });

const W = dsWalk();
const node = () => ({ next: null, prev: null });
const H = { _id: 'H', _t: 'ptracer_relations', next: null, prev: null };
const mk = (id, t) => ({ _id: id, _t: t, node: node() });
const A = mk('A', 'relation A'), B = mk('B', 'relation B 舊'), C = mk('C', 'relation C'), B2 = mk('B2', 'relation B2 新');
H.next = A.node; A.node.prev = H; A.node.next = B.node; B.node.prev = A.node; B.node.next = C.node; C.node.prev = B.node; C.node.next = H;
// 表頭的 prev 一路不變，畫成線會橫越 A、B 的欄位，所以只寫字。
H.prev = 'C';
const m = { values: { list: 'A → B → C', old: '還沒進場', new: '還沒進場', cb: '空', 'gp.st': '沒有在等' } };
let objs = [H, A, B, C], vars = {};
const st = (a, lane, simple, text, o = {}, hl = {}) => T.step(a, text, { lane, simple, exec: 'run', ...o, P: {
  map: { values: { ...m.values }, ...(({ mark, ...rest }) => rest)(hl) },
  heap: { items: [W.nodes({ id: 'l', layout: 'list', start: 'H', label: 'list_head 串列（表頭的 prev 指向 C，只寫字不畫線）', objects: objs, embed: ['node'], vars: { ...vars }, mark: hl.mark || {} })] } } });

T.phase('① 更新前');
m.values.old = 'rcu_read_lock()';
st('olock', 1, '一個讀者先進場。', '舊讀者呼叫 <code>rcu_read_lock()</code>。它只在自己的 <code>task_struct</code> 上加一，沒有碰串列。', { short: '舊讀者進場' }, { focus: ['old'] });
vars = { old: B.node }; m.values.old = '停在 B';
st('adv', 1, '讀者一步一步走，現在停在中間那個。', '<code>list_for_each_entry_rcu()</code> 用 <code>next</code> 走到 B。假設它在這裡被搶佔。', { short: '停在 B' }, { active: ['rdo'], focus: ['old'], mark: { B: 'need' } });
objs = [H, A, B, C, B2];
st('match', 0, '寫者找到要換掉的那個，另外備好一個新的。', '寫者拿著 <code>ptracer_relations_lock</code> 找到同一個 <code>tracee</code>。<code>B2</code> 已經配置並填好，還沒有任何指標指向它。', { short: '找到 B', deep: 'spinlock 只擋其他寫者。讀者不拿它。', cite: [Y, 'spin_lock(&ptracer_relations_lock);', 158] }, { focus: ['writer'], mark: { B2: 'good' } });
T.phase('② 準備新節點');
B2.node.next = B.node.next;
st('next', 0, '新的先接上後面的鄰居。', '<code>new-&gt;next = old-&gt;next</code>：B2 指向 C。讀者還看不到 B2，所以普通寫入就好。', { short: '填 next' }, { active: ['upd'], mark: { 'B2.node.next': 'hw' } });
B2.node.prev = B.node.prev;
st('prev', 0, '再接上前面的鄰居。', '<code>new-&gt;prev = old-&gt;prev</code>：B2 指向 A。到這裡串列本身一點都沒變。', { short: '填 prev' }, { active: ['upd'], mark: { 'B2.node.prev': 'hw' } });
T.phase('③ 發布');
A.node.next = B2.node; m.values.list = 'A → B2 → C';
st('pub', 0, '改一個指標，新讀者從此走新的那條路。', '<code>rcu_assign_pointer()</code> 用 release store 把 A 的 <code>next</code> 指到 B2。讀者看到 B2 時，一定也看到它已填好的 <code>next</code>。', { short: '換指標',
  deep: 'arm64 上是一個 <code>stlr</code>。讀端的 <code>rcu_dereference()</code> 是普通 <code>ldr</code>，靠位址相依保證順序。', cite: ['include/linux/rcupdate.h', '#define rcu_assign_pointer(p, v)'],
  ask: '舊讀者停在 B。這個寫入之後，它往下走會到哪裡？', answer: 'C。B 的 <code>next</code> 沒有被改，圖上 B 仍然指向 C。' }, { active: ['upd'], focus: ['list'], mark: { 'A.node.next': 'hw' } });
m.values.new = 'A → B2 → C';
st('ostep', 2, '新讀者進來，看到的是新版本。', '新讀者從頭走：A、B2、C。舊讀者仍站在 B。兩個版本同時存在。', { short: '新讀者' }, { active: ['rdn'], focus: ['new'], mark: { B2: 'good', B: 'need' } });
C.node.prev = B2.node;
st('back', 0, '回頭的指標也改過去。', '<code>new-&gt;next-&gt;prev = new</code>。<code>prev</code> 只給寫者用，RCU 讀者只走 <code>next</code>，所以不需要 release。', { short: '改 prev' }, { active: ['upd'], mark: { 'C.node.prev': 'hw' } });
B.node.prev = 'LIST_POISON2';
st('poison', 0, '把舊的回頭指標弄壞，誰誤用就當場出錯。', '<code>old-&gt;prev = LIST_POISON2</code>。<code>next</code> 刻意保留，停在 B 的讀者還要靠它走出去。', { short: '毒化 prev', cite: ['include/linux/poison.h', '#define LIST_POISON2'] }, { mark: { 'B.node.prev': 'bad', 'B.node.next': 'need' } });
T.phase('④ 等舊讀者');
m.values.cb = 'B'; m.values['gp.st'] = '等舊讀者';
st('queue', 0, '舊的先不丟，登記「等大家走完再丟」。', '<code>kfree_rcu()</code> 只登記，立刻返回。寫者不等；B 的記憶體原封不動。', { short: '登記回收', exec: 'model',
  ask: '這時直接 kfree(B) 會怎樣？', answer: '舊讀者的游標還指著 B。下一步要讀 <code>B-&gt;next</code>，就是 use-after-free。' }, { active: ['queue'], focus: ['cb', 'gp.st'] });
vars = { old: C.node }; m.values.old = '走到 C';
st('adv', 1, '舊讀者從舊節點走出去，一切正常。', '舊讀者醒來讀 <code>B-&gt;next</code>，走到 C。它看到的是舊版的路，但每個指標都有效。', { short: '走到 C' }, { active: ['rdo'], focus: ['old'], mark: { 'B.node.next': 'hr' } });
vars = {}; m.values.old = '已離開'; m.values['gp.st'] = '沒有人擋了';
st('unlock', 1, '舊讀者離場。', '<code>rcu_read_unlock()</code> 把計數減回 0。它被搶佔過，所以走慢路把自己從 <code>rcu_node</code> 的串列拿掉。', { short: '舊讀者離場', exec: 'model', cite: ['kernel/rcu/tree_plugin.h', 'rcu_read_unlock_special(t);', 436] }, { active: ['qs'], focus: ['gp.st'] });
objs = [H, A, C, B2]; m.values.cb = '空'; m.values['gp.st'] = '結束';
st('free', 3, '寬限期結束，舊節點這時才真正釋放。', '所有在換指標前進場的讀者都離開了。RCU 釋放 B。新讀者一直在用 B2，不受影響。', { short: '釋放 B', exec: 'model', deep: '寬限期不等新讀者。新讀者拿不到指向 B 的指標，所以不用等。一般的 slab 物件，<code>kfree_rcu()</code> 把它收進一個 sheaf，sheaf 滿了才 <code>call_rcu()</code>；寬限期過後，<code>rcu_free_sheaf()</code> 通常把整個 sheaf 放回節點的快取（barn），等著再配置；放不下才還給 slab。收不進 sheaf 時走 <code>kvfree_rcu</code> 的批次路徑。', cite: ['mm/slub.c', 'call_rcu(&rcu_sheaf->rcu_head, rcu_free_sheaf);'] }, { active: ['free'], focus: ['cb'] });
T.emit(path.join(__dirname, 'detail.html'));
