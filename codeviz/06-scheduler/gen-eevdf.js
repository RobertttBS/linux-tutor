'use strict';
const fs = require('fs');
const path = require('path');
const { trace, VARIANT } = require('./project');
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '../../apps/ch06-lab/pick.json'), 'utf8'));
const FILE = 'kernel/sched/fair.c';
const L = fs.readFileSync('/Volumes/LinuxSrc/linux/' + FILE, 'utf8').split('\n');
const lineOf = (text, from = 1) => { for (let i = from - 1; i < L.length; i++) if (L[i].includes(text)) return i + 1; throw new Error('no line ' + text); };
const starts = {
  pick: lineOf('static struct sched_entity *pick_eevdf('),
  cur: lineOf('static void update_curr(struct cfs_rq *cfs_rq)'),
  dl: lineOf('static bool update_deadline('),
  set: lineOf('static void set_next_task_fair('),
  put: lineOf('static void put_prev_task_fair('),
};
const A = (k, t) => [k, lineOf(t, starts[k]), t];

const T = trace({ kind: 'detail', title: '三個 nice 值不同的 task：一次一次看怎麼挑',
  gist: '每次都在「還沒拿夠」的 task 裡，挑到期日最早的那一個。',
  variant: VARIANT, scale: 'v、deadline、權重是 B1（QEMU）上 GDB 記下的；挑選當下的樹是由前後快照推回的。最後一段是假想。時間單位 ms，以第一次快照中最小的 vruntime 為 0。',
  notes: ['CPU 1 上只有 hog-a（nice 0）、hog-b（nice 5）、hog-c（nice -5），全都一直想跑。', '記錄從開跑後第 101 次挑選開始；QEMU 的實際間隔不代表實機。', 'GDB 停在 <code>set_next_task_fair()</code> 的入口，那時已經挑完。挑選當下的樹是由前後兩次快照推回去的。另一次開機直接停在 <code>pick_eevdf()</code> 入口看了 40 次，規律相同：curr 不在樹裡，樹上是另外兩個 hog。', '第 7 次之後直接跳到第 16 次：40 次快照的換人裡，只有它挑選時最左節點不合格。', '不含 cgroup、喚醒和其他 CPU。'],
  up: { href: 'overview.html', label: '回完整路徑' } });
T.fn('pick', { file: FILE, name: 'pick_eevdf()', start: starts.pick });
T.fn('cur', { file: FILE, name: 'update_curr()', start: starts.cur });
T.fn('dl', { file: FILE, name: 'update_deadline()', start: starts.dl });
T.fn('set', { file: FILE, name: 'set_next_task_fair()', start: starts.set });
T.fn('put', { file: FILE, name: 'put_prev_task_fair()', start: starts.put });
T.anchors({
  acct: A('cur', 'curr->vruntime += calc_delta_fair(delta_exec, curr);'),
  newdl: A('dl', 'se->deadline = se->vruntime + calc_delta_fair(se->slice, se);'),
  currout: A('pick', 'curr = NULL;'),
  currin: A('pick', 'if (curr && protect && protect_slice(curr))'),
  first: A('pick', 'if (se && entity_eligible(cfs_rq, se)) {'),
  left: A('pick', 'if (left && vruntime_eligible(cfs_rq,'),
  self: A('pick', 'if (entity_eligible(cfs_rq, se)) {'),
  right: A('pick', 'node = node->rb_right;'),
  cmpcurr: A('pick', 'if (!best || (curr && entity_before(curr, best)))'),
  repick: A('set', 'if (type == SNT_REPICK)'),
  take: A('set', '__dequeue_entity(cfs_rq, se);'),
  back: A('put', '__enqueue_entity(cfs_rq, se);'),
});
T.panel({ id: 'map', type: 'diagram', title: '誰動了 runqueue', layout: require('./layout') });
T.panel({ id: 'tree', type: 'ds', title: 'tasks_timeline（按 deadline 排序的紅黑樹）' });
T.panel({ id: 'tbl', type: 'grid', title: '三個 task 的帳', wide: true, legend: 'v：vruntime；d：virtual deadline；eligible：v 不大於 V。' });

const zero0 = DATA[0].zero;
const base = Math.min(...DATA[0].rows.map(r => r.v - zero0));
const ms = x => (x - zero0 - base) / 1e6;
const f = x => x.toFixed(2);
const Vof = s => (s.zero - zero0 - base) / 1e6 + s.S / s.W / 1e6;
const byName = (s, n) => s.rows.find(r => r.name === n);
const NAMES = ['hog-a', 'hog-b', 'hog-c'];

/* port of the pick: eligibility from sum/weight, search over the recorded tree; must agree with the kernel */
const elig = (s, v) => s.S >= (v - s.zero) * s.W;
for (const s of DATA.slice(0, 7)) {
  const all = s.rows.filter(r => elig(s, r.v));
  const best = all.reduce((m, r) => (!m || r.dl < m.dl ? r : m), null);
  if (best.name !== s.chosen) throw new Error(`port picks ${best.name}, kernel picked ${s.chosen}`);
  for (const r of s.rows) if (elig(s, r.v) !== r.eligible) throw new Error('eligibility mismatch ' + r.name);
}

function treeItems(s, mark = {}) {
  const t = s.rows.filter(r => !r.curr);
  const root = t.find(r => r.depth === 0);
  const kid = side => t.find(r => r.depth === 1 && r.side === side);
  const l = kid('L'), rr = kid('R');
  const id = r => r.name.replace('-', '_');
  const node = r => ({ id: id(r), title: r.name, cls: mark[r.name] || 'home', fields: [
    ['d', f(ms(r.dl))], ['v', f(ms(r.v))], ['min_v', f(ms(r.minv))],
    ...(r === root ? [['left', { ref: l ? id(l) : null }], ['right', { ref: rr ? id(rr) : null }]] : []) ] });
  return [{ id: 'rb', shape: 'nodes', layout: 'tree', label: 'rq->cfs.tasks_timeline', children: ['left', 'right'],
    nodes: [root, l, rr].filter(Boolean).map(node), vars: { root: id(root) } }];
}
function grid(s, chosen, mark = {}) {
  return { cols: ['權重', 'v', 'd', 'eligible', '位置'], rows: NAMES.map(n => {
    const r = byName(s, n);
    const k = mark[n] || (n === chosen ? 'moved' : 'home');
    return { h: n, c: [[String(r.w / 1024), 'home'], [f(ms(r.v)), k], [f(ms(r.dl)), k],
      [r.eligible ? '是' : '否', r.eligible ? 'good' : 'ff'], [r.curr ? 'curr' : '樹上', r.curr ? 'need' : 'home']] };
  }) };
}
function snap(s, o = {}) {
  const curr = s.rows.find(r => r.curr);
  return {
    map: { active: o.active || [], focus: o.focus || [], values: {
      cfs: `V = ${f(Vof(s))}`, tree: s.rows.filter(r => !r.curr).map(r => r.name).join('、'),
      curr: curr ? curr.name : '（空）', cpu: o.cpu || (curr ? curr.name : '—') } },
    tree: { items: treeItems(s, o.mark || {}), focus: o.treeFocus || [] },
    tbl: grid(s, o.chosen, o.gmark || {}),
  };
}
const tf = r => ['rb/' + r.name.replace('-', '_')];
/* 從樹上拿走 name 之後剩下的節點（最多兩個，形狀唯一）；min_vruntime 重算 */
function without(rows, name) {
  const gone = rows.find(r => r.name === name);
  let rest = rows.filter(r => !r.curr && r.name !== name);
  if (!gone.curr && gone.depth === 0) {
    const up = rest.find(r => r.side === 'R') || rest[0];
    rest = rest.map(r => (r === up ? { ...r, depth: 0, side: 'root' } : r));
  }
  if (rest.some(r => r.depth > 1)) throw new Error('unexpected tree');
  return rest.map(r => ({ ...r, minv: r.depth === 0 ? Math.min(...rest.map(x => x.v)) : r.v }));
}
/* 挑選當下：prev 挑中的人還是 curr，樹是 prev 拿走它之後的樣子。快照是挑完、放回之後拍的 */
function atPick(s, prev, dl) {
  const ran = prev.chosen, tree = without(prev.rows, ran), now = byName(s, ran);
  if (s.clock - prev.clock !== now.sum - byName(prev, ran).sum) throw new Error('someone else ran in between');
  for (const r of tree) if (byName(s, r.name).v !== r.v || byName(s, r.name).dl !== r.dl) throw new Error('waiting task moved');
  return { ...s, rows: [...tree.map(r => ({ ...r, eligible: elig(s, r.v) })), { ...now, curr: true, dl: dl ?? now.dl }] };
}
/* 拿下來之後：chosen 是 curr */
const afterTake = s => ({ ...s, rows: [...without(s.rows, s.chosen), { ...byName(s, s.chosen), curr: true }] });

/* port of pick_eevdf()：每走一個分支就記一步，回傳挑中的人 */
function walk(s, step) {
  const V = f(Vof(s));
  const tree = s.rows.filter(r => !r.curr);
  const root = tree.find(r => r.depth === 0);
  const left = tree.find(r => r.side === 'L'), right = tree.find(r => r.side === 'R');
  const look = (r, ok) => ({ mark: { [r.name]: ok ? 'good' : 'bad' }, treeFocus: tf(r), active: ['readT', 'readV'], focus: ['tree', 'cfs'] });
  const cmp = r => `v=${f(ms(r.v))} ${elig(s, r.v) ? '≤' : '&gt;'} V=${V}`;
  const running = s.rows.find(r => r.curr);
  let curr = running || null, best = null;
  if (curr && !elig(s, curr.v)) {
    step('currout', `先看樹外的 <code>curr</code>（<code>${curr.name}</code>）：${cmp(curr)}，不合格，退出這次挑選。`,
      { short: 'curr 退出', simple: '場上的人已經多拿了，這次不能選它。' }, snap(s, { active: ['readV'], focus: ['curr', 'cfs'], gmark: { [curr.name]: 'bad' } }));
    curr = null;
  } else if (curr) {
    if (curr.v < curr.vprot) throw new Error('curr is still protected');
    step('currin', `先看樹外的 <code>curr</code>（<code>${curr.name}</code>）：${cmp(curr)}，合格。但它已經走過保護界線 <code>vprot</code>=${f(ms(curr.vprot))}，不能直接續跑，要和樹上的人比。`,
      { short: 'curr 留下', simple: '場上的人還有資格，但要重新比一次。' }, snap(s, { active: ['readV'], focus: ['curr', 'cfs'], gmark: { [curr.name]: 'good' } }));
  }
  const first = left || root, ok = elig(s, first.v);
  step('first', `看樹上最左的 <code>${first.name}</code>（deadline ${f(ms(first.dl))}）：${cmp(first)}，${ok ? '合格，它就是樹上的最佳者，不必搜尋。' : '不合格，進入搜尋迴圈。'}`,
    { short: '看最左', simple: '樹上最早到期的人有資格嗎？' }, snap(s, look(first, ok)));
  if (ok) best = first;
  for (let node = ok ? null : root; node;) {
    const l = node === root ? left : null;
    if (l) {
      if (elig(s, l.minv)) throw new Error('unexpected descent');
      step('left', `在根 <code>${node.name}</code>：左子樹的 <code>min_vruntime</code>=${f(ms(l.minv))} &gt; V，裡面沒有合格者，整棵跳過。`,
        { short: '剪左', simple: '左邊整群都沒資格，不用進去。' }, snap(s, look(l, false)));
    }
    const good = elig(s, node.v);
    step('self', `${l ? '' : '沒有左子樹。'}看 <code>${node.name}</code> 自己：${cmp(node)}，${good ? '合格，搜尋結束。' : '不合格。'}`,
      { short: '看自己', simple: '這個節點有資格嗎？' }, snap(s, look(node, good)));
    if (good) { best = node; break; }
    node = node === root ? right : null;
    if (node) step('right', `往右走到 <code>${node.name}</code>。`, { short: '往右', simple: '只剩右邊可找。' }, snap(s, { ...look(node, true), mark: {} }));
  }
  if (curr) {
    const wins = !best || curr.dl < best.dl;
    step('cmpcurr', `樹上的最佳者${best ? `是 <code>${best.name}</code>，deadline ${f(ms(best.dl))}` : '不存在'}。<code>curr</code>（<code>${curr.name}</code>）的 deadline 是 ${f(ms(curr.dl))}，${wins ? '比較早，挑它' : '沒有比較早，挑樹上的'}。`,
      { short: '比 curr', simple: '場上的人也要一起比。' }, snap(s, { focus: ['curr'], gmark: { [(wins ? curr : best).name]: 'good' } }));
    if (wins) best = curr;
  }
  return best && best.name;
}
const stepAs = exec => (a, text, o, S) => T.step(a, text, { exec, ...o, P: S });
const st = stepAs('run');

/* 全部 40 次快照都要能這樣重建，而且重走的結果和 kernel 相同 */
DATA.slice(1).forEach((s, i) => {
  const got = walk(atPick(s, DATA[i]), () => {});
  if (got !== s.chosen) throw new Error(`pick ${i + 2}: ${got} != ${s.chosen}`);
});

/* 第 16 次是唯一一次「換人，而且最左節點不合格」 */
const odd = DATA.map((s, i) => i + 1).slice(1).filter(n => {
  const s = DATA[n - 1], w = atPick(s, DATA[n - 2]), t = w.rows.filter(r => !r.curr);
  return s.chosen !== DATA[n - 2].chosen && !elig(s, (t.find(r => r.side === 'L') || t.find(r => r.depth === 0)).v);
});
if (String(odd) !== '16') throw new Error('leftmost ineligible on switches: ' + odd);

function pick(n) {
  const s = DATA[n - 1], prev = DATA[n - 2], ran = prev.chosen, V = f(Vof(s));
  const a = byName(prev, ran), b = byName(s, ran);
  const real = (b.sum - a.sum) / 1e6, virt = (b.v - a.v) / 1e6;
  st('acct', `上次挑中的 <code>${ran}</code> 跑了 ${f(real)} ms。<code>update_curr()</code> 把 vruntime 加 ${f(virt)} ms（× 1024 / ${b.w / 1024}），V 變成 ${V}。`,
    { short: `記帳 ${ran.slice(-1)}`, simple: '跑過的人，虛擬時間往前走。' }, snap(atPick(s, prev, a.dl), { active: ['acct'], focus: ['curr', 'cfs'], gmark: { [ran]: 'need' }, cpu: ran }));
  if (a.dl !== b.dl) st('newdl', `<code>${ran}</code> 的 vruntime 超過了原本的 deadline ${f(ms(a.dl))}，<code>update_deadline()</code> 發新的到期日 ${f(ms(b.dl))}。`,
    { short: '新期限', simple: '這張做完了，發下一張。', ...(n === 5 ? { ask: `三個人裡 hog-c 的 deadline 最早。V=${V}，它的 v=${f(ms(b.v))}。會繼續跑它嗎？`, answer: '不會。它的 v 大於 V，代表已經多拿了，要等別人追上。' } : {}) }, snap(atPick(s, prev), { focus: ['curr'], gmark: { [ran]: 'moved' }, cpu: ran }));
  walk(atPick(s, prev), st);
  if (s.chosen === ran) {
    st('repick', `結果還是 <code>${ran}</code>（<code>SNT_REPICK</code>）。沒有放回，也沒有拿下來，樹不動，CPU 不用切換。`,
      { short: `續跑 ${ran.slice(-1)}`, simple: '同一個人繼續。' }, snap(atPick(s, prev), { focus: ['cpu'], chosen: ran, cpu: ran }));
    return;
  }
  st('back', `已經決定換成 <code>${s.chosen}</code>。現在才把 <code>${ran}</code> 放回樹裡，累加器、<code>min_vruntime</code> 一起更新。`,
    { short: `放回 ${ran.slice(-1)}`, simple: '先決定換誰，下場的人才回到隊伍裡。' }, snap(s, { active: ['take'], focus: ['tree'], treeFocus: tf(b), gmark: { [ran]: 'moved' }, cpu: ran }));
  st('take', `<code>set_next_task_fair()</code> 把 <code>${s.chosen}</code> 從樹上拿下來，設成 <code>curr</code>。`,
    { short: `上 ${s.chosen.slice(-1)}`, simple: '被挑中的人離開隊伍上場。' }, snap(afterTake(s), { active: ['take', 'setc', 'run'], focus: ['cpu'], chosen: s.chosen, cpu: s.chosen }));
}

T.phase('起點：第 1 次快照');
st('repick', `記錄從這裡開始。kernel 剛挑中 <code>${DATA[0].chosen}</code>，還沒把它拿下來，所以三個 task 都在樹裡。上一個在跑的是誰，快照沒有記。`,
  { short: '起點', simple: '挑完了，還沒上場。' }, snap(DATA[0], { focus: ['tree'], chosen: DATA[0].chosen }));
st('take', `<code>set_next_task_fair()</code> 把 <code>${DATA[0].chosen}</code> 從樹上拿下來，設成 <code>curr</code>。`,
  { short: `上 ${DATA[0].chosen.slice(-1)}`, simple: '被挑中的人離開隊伍上場。' }, snap(afterTake(DATA[0]), { active: ['take', 'setc', 'run'], focus: ['cpu'], chosen: DATA[0].chosen, cpu: DATA[0].chosen }));
for (const n of [2, 3, 4, 5, 6, 7]) { T.phase(`第 ${n} 次挑選`); pick(n); }
T.phase('第 16 次挑選：最左的不合格');
pick(16);

/* 假想：第 5 次快照的數字，但三個 task 都在樹裡、沒有 curr */
T.phase('假想：左子樹整棵跳過');
const HYP = DATA[4];
if (HYP.rows.some(r => r.curr)) throw new Error('hypothetical case must have no curr');
let nth = 0;
walk(HYP, (a, text, o, S) => stepAs('narr')(a, (nth++ ? '（假想）' : '（假想）借第 5 次的數字，但假設三個 task 都在樹裡、沒有人正在跑。') + text, o, S));
T.emit(path.join(__dirname, 'eevdf.html'));
