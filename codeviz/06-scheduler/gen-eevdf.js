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

const T = trace({ kind: 'detail', title: '三個 nice 值不同的 task：連續 7 次挑選',
  gist: '每次都在「還沒拿夠」的 task 裡，挑到期日最早的那一個。',
  variant: VARIANT, scale: '數值是 B1（QEMU）上 GDB 實際記下的。時間單位 ms，以第一次快照中最小的 vruntime 為 0。',
  notes: ['CPU 1 上只有 hog-a（nice 0）、hog-b（nice 5）、hog-c（nice -5），全都一直想跑。', '記錄從開跑後第 101 次挑選開始；QEMU 的實際間隔不代表實機。', '不含 cgroup、喚醒和其他 CPU。'],
  up: { href: 'overview.html', label: '回完整路徑' } });
T.fn('pick', { file: FILE, name: 'pick_eevdf()', start: starts.pick });
T.fn('cur', { file: FILE, name: 'update_curr()', start: starts.cur });
T.fn('dl', { file: FILE, name: 'update_deadline()', start: starts.dl });
T.fn('set', { file: FILE, name: 'set_next_task_fair()', start: starts.set });
T.fn('put', { file: FILE, name: 'put_prev_task_fair()', start: starts.put });
T.anchors({
  acct: A('cur', 'curr->vruntime += calc_delta_fair(delta_exec, curr);'),
  newdl: A('dl', 'se->deadline = se->vruntime + calc_delta_fair(se->slice, se);'),
  first: A('pick', 'if (se && entity_eligible(cfs_rq, se)) {'),
  left: A('pick', 'if (left && vruntime_eligible(cfs_rq,'),
  self: A('pick', 'if (entity_eligible(cfs_rq, se)) {'),
  right: A('pick', 'node = node->rb_right;'),
  cmpcurr: A('pick', 'if (!best || (curr && entity_before(curr, best)))'),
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
/* 放回樹之前的狀態：ran 還是 curr，樹是上次拿走 ran 之後的樣子（最多兩個節點，形狀唯一） */
function beforePut(s, prev, ran, dl) {
  let rest = prev.rows.filter(r => r.name !== ran);
  const gone = byName(prev, ran);
  if (!gone.curr && gone.depth === 0) {
    const up = rest.find(r => r.depth === 1 && r.side === 'R') || rest.find(r => r.depth === 1);
    rest = rest.map(r => (r === up ? { ...r, depth: 0, side: null } : r));
  }
  if (rest.some(r => r.curr) || rest.some(r => r.depth > 1)) throw new Error('unexpected tree before put');
  const rows = rest.map(r => ({ ...byName(s, r.name), depth: r.depth, side: r.side, curr: false }));
  for (const r of rows) r.minv = r.depth === 0 ? Math.min(...rows.map(x => x.v)) : r.v;
  return { ...s, rows: [...rows, { ...byName(s, ran), curr: true, dl }] };
}
const st = (a, text, o, S) => T.step(a, text, { exec: 'run', ...o, P: S });

let prev = null;
DATA.slice(0, 7).forEach((s, i) => {
  const n = i + 1;
  const V = f(Vof(s));
  T.phase(`第 ${n} 次挑選`);
  if (prev) {
    const ran = prev.chosen;
    const a = byName(prev, ran), b = byName(s, ran);
    const real = (b.sum - a.sum) / 1e6, virt = (b.v - a.v) / 1e6;
    const still = !!s.rows.find(r => r.curr && r.name === ran);
    const during = dl => (still ? { ...s, rows: s.rows.map(r => (r.name === ran ? { ...r, dl } : r)) } : beforePut(s, prev, ran, dl));
    st('acct', `上次挑中的 <code>${ran}</code> 跑了 ${f(real)} ms。<code>update_curr()</code> 把 vruntime 加 ${f(virt)} ms（× 1024 / ${b.w / 1024}），V 變成 ${V}。`,
      { short: `記帳 ${ran.slice(-1)}`, simple: '跑過的人，虛擬時間往前走。' }, snap(during(a.dl), { active: ['acct'], focus: ['curr', 'cfs'], gmark: { [ran]: 'need' }, cpu: ran }));
    if (a.dl !== b.dl) st('newdl', `<code>${ran}</code> 的 vruntime 超過了原本的 deadline ${f(ms(a.dl))}，<code>update_deadline()</code> 發新的到期日 ${f(ms(b.dl))}。`,
      { short: '新期限', simple: '這張做完了，發下一張。' }, snap(during(b.dl), { focus: ['curr'], gmark: { [ran]: 'moved' }, cpu: ran }));
    if (!still && byName(s, ran)) st('back', `<code>${ran}</code> 放回樹裡。累加器、<code>min_vruntime</code> 一起更新。`,
      { short: '放回', simple: '下場的人回到隊伍裡。' }, snap(s, { active: ['take'], focus: ['tree'], treeFocus: ['rb/' + ran.replace('-', '_')] }));
  }
  const tree = s.rows.filter(r => !r.curr);
  const root = tree.find(r => r.depth === 0);
  const left = tree.find(r => r.depth === 1 && r.side === 'L');
  const right = tree.find(r => r.depth === 1 && r.side === 'R');
  const first = left || root;
  const curr = s.rows.find(r => r.curr);
  let best = null;
  const tf = r => ['rb/' + r.name.replace('-', '_')];
  const look = (r, ok) => ({ mark: { [r.name]: ok ? 'good' : 'bad' }, treeFocus: tf(r), active: ['readT', 'readV'], focus: ['tree', 'cfs'] });
  st('first', `先看最左節點 <code>${first.name}</code>（deadline ${f(ms(first.dl))}）：v=${f(ms(first.v))} ${first.eligible ? '≤' : '&gt;'} V=${V}，${first.eligible ? '合格，它就是樹上的最佳者。' : '不合格，進入搜尋迴圈。'}`,
    { short: '看最左', simple: '最早到期的人有資格嗎？', ...(n === 5 ? { ask: `hog-c 的 deadline 最早，V=${V}、它的 v=${f(ms(first.v))}。會挑它嗎？`, answer: '不會。它的 v 大於 V，代表已經多拿了，要等別人追上。' } : {}) }, snap(s, look(first, first.eligible)));
  if (first.eligible) best = first;
  else {
    let node = root;
    if (left && node === root) {
      const goLeft = elig(s, left.minv);
      if (goLeft) throw new Error('unexpected descent');
      st('left', `在根 <code>${root.name}</code>：左子樹的 <code>min_vruntime</code>=${f(ms(left.minv))} &gt; V，裡面沒有合格者，整棵跳過。`,
        { short: '剪左', simple: '左邊整群都沒資格，不用進去。' }, snap(s, look(left, false)));
    }
    if (left || root.eligible) st('self', `看 <code>${root.name}</code> 自己：v=${f(ms(root.v))} ${root.eligible ? '≤' : '&gt;'} V=${V}，${root.eligible ? '合格，搜尋結束。' : '不合格。'}`,
      { short: '看自己', simple: '這個節點有資格嗎？' }, snap(s, look(root, root.eligible)));
    if (root.eligible) best = root;
    else if (right) {
      st('right', `往右走到 <code>${right.name}</code>。`, { short: '往右', simple: '只剩右邊可找。' }, snap(s, look(right, right.eligible)));
      if (right.eligible) best = right;
    }
  }
  if (curr) {
    const curOk = curr.eligible;
    const wins = curOk && (!best || curr.dl < best.dl);
    st('cmpcurr', `跟不在樹裡的 <code>curr</code>（<code>${curr.name}</code>）比：${!curOk ? '它不合格，退出。' : `它合格，deadline ${f(ms(curr.dl))}${best ? (wins ? ' 比 ' : ' 不比 ') + best.name + ' 的 ' + f(ms(best.dl)) + (wins ? ' 早。' : ' 早。') : '，樹上沒有合格者。'}`}`,
      { short: '比 curr', simple: '場上的人也要一起比。' }, snap(s, { active: ['readV'], focus: ['curr'], chosen: s.chosen }));
    if (wins) best = curr;
  }
  if (!best || best.name !== s.chosen) throw new Error(`walk ${n}: ${best && best.name} != ${s.chosen}`);
  if (s.type === 2 || (curr && curr.name === s.chosen)) {
    st('cmpcurr', `結果是 <code>${s.chosen}</code>，就是原本在跑的那個。CPU 不用切換。`,
      { short: `續跑 ${s.chosen.slice(-1)}`, simple: '同一個人繼續。' }, snap(s, { focus: ['cpu'], chosen: s.chosen, cpu: s.chosen }));
  } else {
    st('take', `挑中 <code>${s.chosen}</code>（圖上是拿下來之前的樹）。<code>set_next_task_fair()</code> 把它從樹上拿下來，設成 <code>curr</code>。`,
      { short: `上 ${s.chosen.slice(-1)}`, simple: '被挑中的人離開隊伍上場。' }, snap(s, { active: ['take', 'setc', 'run'], focus: ['cpu'], chosen: s.chosen, cpu: s.chosen }));
  }
  prev = s;
});
T.emit(path.join(__dirname, 'eevdf.html'));
