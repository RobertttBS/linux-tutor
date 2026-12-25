'use strict';
const path = require('path');
const { trace, VARIANT, finder } = require('./project');
const F = 'kernel/time/timer.c';
const find = finder(F);
const s = {
  mod: find('__mod_timer(struct timer_list *timer, unsigned long expires, unsigned int options)') - 1,
  calc: find('static int calc_wheel_index(unsigned long expires, unsigned long clk,'),
  enq: find('static void enqueue_timer(struct timer_base *base, struct timer_list *timer,'),
  local: find('static void run_local_timers(void)'),
  run: find('static inline void __run_timers(struct timer_base *base)'),
  col: find('static int collect_expired_timers(struct timer_base *base,'),
  exp: find('static void expire_timers(struct timer_base *base, struct hlist_head *head)'),
};
const T = trace({ kind: 'overview', title: '一支逾時從排入到執行',
  gist: '排入時算好放哪一格，到期時整格拿出來執行。',
  variant: VARIANT, scale: '只畫主線，數值是示意。',
  notes: ['不含 idle CPU 的代跑（code-story Ch16 第 6 回）。', '不含 PREEMPT_RT 的 expiry lock。'] });
T.fn('mod', { file: F, name: '__mod_timer()', start: s.mod });
T.fn('calc', { file: F, name: 'calc_wheel_index()', start: s.calc });
T.fn('enq', { file: F, name: 'enqueue_timer()', start: s.enq });
T.fn('local', { file: F, name: 'run_local_timers()', start: s.local });
T.fn('run', { file: F, name: '__run_timers()', start: s.run });
T.fn('col', { file: F, name: 'collect_expired_timers()', start: s.col });
T.fn('exp', { file: F, name: 'expire_timers()', start: s.exp });
const A = (fn, t) => [fn, find(t, s[fn]), t];
T.anchors({
  lock: A('mod', 'base = lock_timer_base(timer, &flags);'),
  delta: A('calc', 'unsigned long delta = expires - clk;'),
  add: A('enq', 'hlist_add_head(&timer->entry, base->vectors + idx);'),
  raise: A('local', 'raise_timer_softirq(TIMER_SOFTIRQ);'),
  coll: A('run', 'levels = collect_expired_timers(base, heads);'),
  move: A('col', 'hlist_move_list(vec, heads++);'),
  call: A('exp', 'call_timer_fn(timer, fn, baseclk);'),
});
T.panel({ id: 'map', type: 'diagram', title: '誰動了什麼', layout: require('./layout') });
const P = (focus, active, values = {}) => ({ map: { focus, active, values } });
const st = (a, simple, text, opt, p) => T.step(a, text, { simple, exec: 'narr', ...opt, P: p });
st('lock', '先鎖住這支計時器所在的那一組。', '<code>__mod_timer()</code> 拿 <code>timer_base</code> 的鎖。需要換 CPU 時先設 <code>TIMER_MIGRATING</code>。', { short: '上鎖' }, P(['caller', 'wheel'], []));
st('delta', '看它離現在多遠，決定放哪一層。', '<code>delta = expires - clk</code> 決定層，再由 <code>calc_index()</code> 算格號（往後進位，不會提早）。', { short: '選格', drill: { page: 'wheel.html', short: '排 A', label: '逐步看幾支 timer' } }, P(['idx'], ['add']));
st('add', '掛到那一格，並記下這一格有東西。', '<code>hlist_add_head()</code> 掛上串列，<code>__set_bit()</code> 設 <code>pending_map</code>。若比 <code>next_expiry</code> 早就更新。', { short: '掛上' }, P(['wheel'], ['put'], { wheel: '第 k 格的 bit = 1' }));
st('raise', '每次時鐘中斷只比一下時間到了沒。', '<code>jiffies &gt;= next_expiry</code> 才舉起 <code>TIMER_SOFTIRQ</code>。', { short: '舉起' }, P(['tick'], ['raise']));
st('coll', '到期的工作移到中斷之後做。', 'softirq 裡 <code>__run_timers()</code> 在 <code>clk</code> 追上 <code>jiffies</code> 前重複收集、執行。', { short: '收集' }, P(['run'], ['take']));
st('move', '整格一次拿走，只改兩個指標。', '<code>collect_expired_timers()</code> 清掉 bit，<code>hlist_move_list()</code> 搬到暫存串列頭。', { short: '摘下', drill: { page: 'wheel.html', short: '摘第0層 4107', label: '逐步看到期' } }, P(['wheel'], ['take'], { wheel: '到期格清空' }));
st('call', '一支一支做，做的時候不上鎖。', '<code>expire_timers()</code> 設 <code>running_timer</code>、摘下、放鎖，再呼叫 callback。', { short: '呼叫' }, P(['cb'], ['fire'], { cb: 'callback(timer)' }));
T.emit(path.join(__dirname, 'overview.html'));
