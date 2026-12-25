'use strict';
const fs = require('fs');
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: '從 tick 到換人，再加一次喚醒', gist: '記帳、立旗標、挑人、換上去；喚醒的人先把帳補回再排隊。',
  variant: VARIANT, scale: '敘述用，沒有真實數值', up: { href: 'intro.html', label: '回入門' }, notes: ['只看一顆 CPU、fair class。', '不含 cgroup 的階層細節。'] });
const src = {};
const lineOf = (file, text, from = 1) => { src[file] = src[file] || fs.readFileSync('/Volumes/LinuxSrc/linux/' + file, 'utf8').split('\n'); for (let i = from - 1; i < src[file].length; i++) if (src[file][i].includes(text)) return i + 1; throw new Error('no line ' + text); };
const F = 'kernel/sched/fair.c', C = 'kernel/sched/core.c', E = 'kernel/entry/common.c';
const fns = {
  tick: [C, 'sched_tick()', 'void sched_tick(void)'], cur: [F, 'update_curr()', 'static void update_curr(struct cfs_rq *cfs_rq)'],
  exit: [E, '__exit_to_user_mode_loop()', '__exit_to_user_mode_loop(struct pt_regs *regs,'], sch: [C, '__schedule()', 'static void __sched notrace __schedule(int sched_mode)'],
  pick: [F, 'pick_eevdf()', 'static struct sched_entity *pick_eevdf('], set: [F, 'set_next_task_fair()', 'static void set_next_task_fair('],
  place: [F, 'place_entity()', 'place_entity(struct cfs_rq *cfs_rq, struct sched_entity *se, int flags)'], wk: [F, 'wakeup_preempt_fair()', 'static void wakeup_preempt_fair('],
};
for (const [k, [file, name, sig]] of Object.entries(fns)) T.fn(k, { file, name, start: lineOf(file, sig) });
const A = (k, text) => [k, lineOf(fns[k][0], text, lineOf(fns[k][0], fns[k][2])), text];
T.anchors({
  tick: A('tick', 'donor->sched_class->task_tick(rq, donor, 0);'),
  acct: A('cur', 'curr->vruntime += calc_delta_fair(delta_exec, curr);'),
  flag: A('cur', 'resched_curr_lazy(rq);'),
  exit: A('exit', 'schedule();'),
  sch: A('sch', 'next = pick_next_task(rq, &rf);'),
  pick: A('pick', 'while (node) {'),
  set: A('set', '__dequeue_entity(cfs_rq, se);'),
  place: A('place', 'se->vruntime = vruntime - lag;'),
  wk: A('wk', 'if (nse == pse)'),
});
T.panel({ id: 'map', type: 'diagram', title: '誰動了 runqueue', layout: require('./layout') });
const s = (a, text, short, simple, map, o = {}) => T.step(a, text, { exec: 'narr', short, simple, ...o, P: { map } });
T.phase('① 目前的 task 在跑');
s('tick', 'tick 中斷進 <code>sched_tick()</code>，呼叫目前類別的 <code>task_tick</code>。', 'tick', '定時鬧鐘響了。', { focus: ['tick', 'cpu'] });
s('acct', '<code>update_curr()</code> 把這段時間除以權重，加進 <code>vruntime</code>。', '記帳', '跑過的時間記到帳上。', { active: ['acct'], focus: ['curr'] }, { drill: { page: 'eevdf.html', short: '記帳 c', label: '看實際數值' } });
s('flag', '到期日走完或保護期過了：<code>resched_curr_lazy()</code> 立旗標。', '立旗標', '先記下「該換了」。', { active: ['flag'], focus: ['cpu'] });
T.phase('② 換人');
s('exit', '回 user 之前看到旗標，呼叫 <code>schedule()</code>。在 kernel 中能不能搶看 preemption 模型。', '安全點', '到安全的地方才真的換。', { focus: ['cpu'] });
s('sch', '<code>__schedule()</code> 拿 rq lock，問各類別要下一個 task。', '挑', '照類別順序問誰要跑。', { focus: ['pick'] });
s('pick', '<code>pick_eevdf()</code> 在樹上找合格且 deadline 最早者，再跟 <code>curr</code> 比。', '走樹', '找有資格的人裡最急的。', { active: ['readT', 'readV'], focus: ['pick', 'tree'] }, { drill: { page: 'eevdf.html', short: '看最左', label: '挑選過程' } });
s('set', '挑好之後，舊的先放回樹裡；被挑中的再移出樹，成為 <code>curr</code>。', '上場', '先決定換誰，下場的人回到隊伍裡，被挑中的人上場。', { active: ['take', 'setc', 'run'], focus: ['curr'] }, { drill: { page: 'eevdf.html', short: '放回 c', label: '放回與移出' } });
T.phase('③ 有人醒來');
s('place', '<code>place_entity()</code> 依睡前的 <code>vlag</code> 決定 vruntime，再給到期日，插進樹。', '歸隊', '帶著睡前的帳回到隊伍。', { active: ['ins'], focus: ['wake', 'tree'] });
s('wk', '<code>wakeup_preempt_fair()</code> 問：現在挑會挑到它嗎？會就立旗標。slice 比目前短的喚醒者，只要合格就立。', '插隊？', '醒來的人該馬上跑嗎。', { focus: ['wake', 'pick'] });
T.emit(path.join(__dirname, 'overview.html'));
