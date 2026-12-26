'use strict';
const path = require('path');
const { trace, dsWalk, VARIANT } = require('./project');
const FAIR = 'kernel/sched/fair.c', AUG = 'include/linux/rbtree_augmented.h', RB = 'lib/rbtree.c';
const T = trace({ kind: 'detail', title: 'augmented rbtree 插入：子樹摘要怎麼跟著變',
  gist: '往下走時併進祖先；旋轉時新根抄舊值，降下去的節點重算。',
  variant: VARIANT, scale: '6 個 task；deadline 和 vruntime 是編的小數字。只維護 min_vruntime，省略 min_slice、max_slice。vruntime 不考慮繞回。',
  up: { href: 'overview.html', label: '回完整路徑' }, notes: ['不含刪除。', '不含 leftmost 指標的更新。'] });
T.fn('add', { file: AUG, name: 'rb_add_augmented_cached()', start: 73 });
T.fn('ins', { file: RB, name: '__rb_insert()', start: 85 });
T.fn('rot', { file: AUG, name: 'RBNAME ## _rotate', start: 237, end: 243 });
T.anchors({
  merge: ['add', 83, 'augment->merge(parent, node);'],
  link: ['add', 92, 'rb_link_node(node, parent, link);'],
  root: ['ins', 100, 'rb_set_parent_color(node, NULL, RB_BLACK);'],
  black: ['ins', 110, 'if(rb_is_black(parent))'],
  c1L: ['ins', 131, 'rb_set_parent_color(tmp, gparent, RB_BLACK);'],
  c1R: ['ins', 187, 'rb_set_parent_color(tmp, gparent, RB_BLACK);'],
  c2L: ['ins', 156, 'WRITE_ONCE(node->rb_left, parent);'],
  c3L: ['ins', 176, 'WRITE_ONCE(gparent->rb_left, tmp);'],
  c3R: ['ins', 211, 'WRITE_ONCE(gparent->rb_right, tmp);'],
  r2: ['ins', 161, 'augment_rotate(parent, node);'],
  cpy: ['rot', 241, '__copy(old, new);'],
});
T.panel({ id: 'tree', type: 'ds', title: '樹（D = deadline 排序鍵，vr = 自己的值，min = 子樹摘要）' });
T.panel({ id: 'v', type: 'kv', title: '這次插入' });

/* ---- port ---- */
const W = dsWalk();
const all = [];
let root = null, cur = null, last = '';
const snap = (hl = {}) => {
  const vars = {}; for (const [k, v] of Object.entries(hl.vars || {})) vars[k] = v;
  const objs = all.filter(n => n._in);
  for (const n of all) {
    n._t = `D${n._d} ${n._red ? '紅' : '黑'}`;
    n._cls = n._red ? 'need' : 'home';
    n.vr = n._vr; n.min = n._min;
  }
  return {
    tree: { items: [objs.length ? W.nodes({ id: 't', layout: 'tree', label: root ? `根 = D${root._d}` : '空樹', objects: objs, children: ['left', 'right'], vars: { root, ...vars }, mark: hl.mark || {} })
      : { id: 't', shape: 'array', label: '空樹', cells: [null], index: false }] },
    v: { '插入': cur ? `D${cur._d} vr=${cur._vr}` : '—', '情況': last || '—' },
  };
};
const mk = (d, vr) => ({ _id: 'n' + d, _d: d, _vr: vr, _min: vr, _red: true, _p: null, _in: false, vr, min: vr, left: null, right: null });
const compute = n => { n._min = Math.min(n._vr, n.left ? n.left._min : Infinity, n.right ? n.right._min : Infinity); };
const st = (a, text, o, hl) => T.step(a, text, { exec: 'run', ...o, P: snap(hl) });
const replaceChild = (old, nu, parent) => { if (!parent) root = nu; else if (parent.left === old) parent.left = nu; else parent.right = nu; };
const rotateCb = (old, nu) => {
  const before = old._min;
  nu._min = old._min; compute(old);
  st('cpy', `<code>_rotate(D${old._d}, D${nu._d})</code>：D${nu._d} 抄 D${old._d} 原本的 <code>min=${before}</code>；D${old._d} 用新的子節點重算得 <code>${old._min}</code>。`,
    { short: `修 ${old._d}`, simple: '新的子樹根抄舊值，降下去的節點重算。',
      deep: '順序不能反：<code>__copy</code> 先讀舊根的值，<code>__compute</code> 才覆寫它。子樹整體的節點沒變，所以上面的祖先不用動。', cite: [AUG, 'RBNAME ## __compute(old, false);'] },
    { mark: { ['n' + nu._d]: 'hw', ['n' + old._d]: 'hw' } });
};
/* rb_left(x) 在左右鏡像時互換 */
function insertFix(node) {
  let parent = node._p;
  for (;;) {
    if (!parent) {
      node._red = false; last = '根：塗黑';
      st('root', `D${node._d} 是根，塗黑。`, { short: `根 ${node._d}`, simple: '最上面的節點永遠是黑色。' }, { mark: { ['n' + node._d]: 'hw' } });
      return;
    }
    if (!parent._red) {
      last = 'parent 是黑：完成';
      st('black', `parent D${parent._d} 是黑色，沒有連續紅節點，結束。`, { short: `完成 ${node._d}`, simple: '父節點是黑色，不用修。' }, { vars: { node, parent } });
      return;
    }
    const g = parent._p;
    const L = g.left === parent;
    const A = L ? 'left' : 'right', B = L ? 'right' : 'left';
    const uncle = g[B];
    if (uncle && uncle._red) {
      uncle._red = false; parent._red = false; g._red = true; last = 'Case 1：uncle 紅，只變色';
      const n = node; node = g; parent = node._p;
      st(L ? 'c1L' : 'c1R', `Case 1：uncle D${uncle._d} 是紅色。parent 和 uncle 塗黑，D${g._d} 塗紅，再從 D${g._d} 往上檢查。`,
        { short: `變色 ${n._d}`, simple: '只改顏色，沒有節點移動，所以摘要不變。',
          ask: `插入 D${n._d} 後有兩個連續紅節點。這次要改摘要嗎？`, answer: `不用。uncle D${uncle._d} 是紅色，只變色。每個節點的子樹內容沒變，所有 <code>min</code> 保持原值。` },
        { mark: { ['n' + g._d]: 'hw', ['n' + uncle._d]: 'hw' }, vars: { node } });
      continue;
    }
    if (node === parent[B]) {
      const tmp = node[A];
      parent[B] = tmp; node[A] = parent; if (tmp) tmp._p = parent;
      node._p = g; g[A] = node; parent._p = node;
      last = 'Case 2：內側，先轉 parent';
      st('c2L', `Case 2：D${node._d} 在內側。先在 D${parent._d} 旋轉，D${node._d} 升上去。此刻摘要還是舊的。圖照 kernel 註解畫：<code>gparent->${L ? 'rb_left' : 'rb_right'}</code> 此刻仍指向 D${parent._d}，到 Case 3 才改。`,
        { short: `內轉 ${node._d}`, simple: '新節點在內側時，先轉一次變成外側。', deep: '鏡像方向的程式在同一函式的下半段。本次是左子樹的情況。' },
        { mark: { ['n' + node._d]: 'hw', ['n' + parent._d]: 'hw' }, vars: { node, parent } });
      const old = parent;
      st('r2', `呼叫 rotate callback，舊根 D${old._d}、新根 D${node._d}。`, { short: `通知 ${old._d}`, simple: '轉完就通知使用者修摘要。' }, { vars: { node, parent } });
      rotateCb(old, node);
      parent = node;
    }
    const t2 = parent[B];
    g[A] = t2; parent[B] = g; if (t2) t2._p = g;
    const gp = g._p;
    parent._p = gp; parent._red = false; g._p = parent; g._red = true;
    replaceChild(g, parent, gp);
    last = 'Case 3：外側，轉 gparent';
    st(L ? 'c3L' : 'c3R', `Case 3：在 D${g._d} 旋轉。D${parent._d} 接手它的位置和顏色，D${g._d} 降下去塗紅。`,
      { short: `旋轉 ${g._d}`, simple: '旋轉一次讓高的那邊降下來。', deep: '旋轉之後、callback 之前，兩個節點的摘要暫時是錯的。rbtree 本身不上鎖，要靠使用者的鎖擋住讀者，讀者才看不到這個中間狀態。', cite: ['Documentation/core-api/rbtree.rst', 'user of the rbtree code.'] },
      { mark: { ['n' + g._d]: 'hw', ['n' + parent._d]: 'hw' } });
    rotateCb(g, parent);
    return;
  }
}
function add(node) {
  cur = node; all.push(node); last = '';
  let link = null, parent = null, x = root;
  while (x) {
    parent = x;
    const before = x._min;
    x._min = Math.min(x._min, node._min);
    link = node._d < x._d ? 'left' : 'right';
    st('merge', `經過 D${x._d}：<code>min = min(${before}, ${node._min}) = ${x._min}</code>，往${link === 'left' ? '左' : '右'}。`,
      { short: `併 ${node._d}${x === root ? '' : '·' + x._d}`, simple: '往下走時，把新值併進經過的節點。',
        deep: 'D' + x._d + ' 一定會成為新節點的祖先，所以現在併就對了。' }, { mark: { ['n' + x._d]: 'hw' } });
    x = x[link];
  }
  node._p = parent; node._in = true;
  if (!parent) root = node; else parent[link] = node;
  st('link', `D${node._d}（<code>vr=${node._vr}</code>）掛上去，紅色。`, { short: `掛 ${node._d}`, simple: '新節點掛在空位上，先當紅色。' }, { mark: { ['n' + node._d]: 'hw' }, vars: { node } });
  insertFix(node);
}
const P = [[40, 7], [60, 9], [80, 5], [20, 8], [30, 3], [10, 6]];
P.forEach(([d, v], i) => { T.phase(`插入 D${d}`); add(mk(d, v)); });
/* 檢查 port：摘要、順序、黑高 */
const check = n => {
  if (!n) return [1, Infinity];
  if (n._red && ((n.left && n.left._red) || (n.right && n.right._red))) throw new Error('red-red');
  const [hl, ml] = check(n.left), [hr, mr] = check(n.right);
  if (hl !== hr) throw new Error('black height');
  const m = Math.min(n._vr, ml, mr);
  if (m !== n._min) throw new Error('augment ' + n._d);
  return [hl + (n._red ? 0 : 1), m];
};
check(root);
T.emit(path.join(__dirname, 'augmented-insert.html'));
