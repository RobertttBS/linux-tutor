'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: 'qspinlock 的三條路',
  gist: '沒人搶就直接拿，只有一人等就留記號，更多人就排隊各等各的。',
  lanes: ['第 1 位', '第 2 位', '第 3 位以後'], variant: VARIANT, scale: '敘述用，box 上的值是示意', up: { href: 'intro.html', label: '回入門' },
  notes: ['只畫非 paravirt、非 PREEMPT_RT。'] });
const Q = 'kernel/locking/qspinlock.c', G = 'include/asm-generic/qspinlock.h';
T.fn('fast', { file: G, name: 'queued_spin_lock()', start: 108 });
T.fn('rel', { file: G, name: 'queued_spin_release()', start: 124 });
T.fn('slow', { file: Q, name: 'queued_spin_lock_slowpath()', start: 152 });
T.anchors({
  fast: ['fast', 112, 'atomic_try_cmpxchg_acquire'],
  setp: ['slow', 189, 'val = queued_fetch_set_pending_acquire(lock);'],
  xchg: ['slow', 299, 'old = xchg_tail(lock, tail);'],
  nwait: ['slow', 313, 'arch_mcs_spin_lock_contended(&node->locked);'],
  hand: ['slow', 392, 'arch_mcs_spin_unlock_contended(&next->locked);'],
  rel: ['rel', 129, 'smp_store_release(&lock->locked, 0);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在改什麼', layout: require('./layout') });
const v = { c0: '—', c1: '—', c2: '—', c3: '—', 'lk.tail': '0', 'lk.pend': '0', 'lk.locked': '0' };
const s = (a, lane, short, simple, text, hl, o = {}) => T.step(a, text, { exec: 'narr', lane, short, simple, ...o, P: { map: { values: { ...v }, ...hl } } });
T.phase('① 加鎖');
v.c0 = '持有'; v['lk.locked'] = '1';
s('fast', 0, '快路徑', '鎖是空的，一次原子操作就拿到。', '<code>cmpxchg_acquire</code> 0 → 1。失敗才進 slowpath。', { active: ['w0'], focus: ['lk.locked'] });
v.c1 = '等'; v['lk.pend'] = '1';
s('setp', 1, 'pending', '第二個人只在鎖上留記號。', '設 pending，用 <code>smp_cond_load_acquire()</code> 等 <code>locked</code> 歸零。不用節點。', { active: ['w1'], focus: ['lk.pend'] });
v.c2 = '隊首'; v['lk.tail'] = 'CPU2';
s('xchg', 2, '入隊', '再來的人用自己的節點排隊。', '<code>xchg_tail()</code> 換掉隊尾，拿回前一位。', { active: ['w2'], focus: ['lk.tail'] }, { drill: { page: 'qspinlock.html', short: 'CPU2 成隊尾', label: '逐步看三欄與節點' } });
v.c3 = '排第二'; v['lk.tail'] = 'CPU3';
s('nwait', 2, '各等各的', '後面的人只盯自己的節點。', '接到前一位的 <code>next</code>，在自己的 <code>node-&gt;locked</code> 上等。', { active: ['spin3'], focus: ['n3'] });
T.phase('② 放鎖與交接');
v.c0 = '已放鎖'; v['lk.locked'] = '0';
s('rel', 0, '放鎖', '放鎖只是把一個位元組寫成零。', '<code>smp_store_release(&amp;lock-&gt;locked, 0)</code>。不知道也不管有沒有人排隊。', { active: ['w0'], focus: ['lk.locked'] });
v.c1 = '已放鎖'; v.c2 = '持有'; v['lk.pend'] = '0'; v['lk.locked'] = '1';
v.c3 = '隊首';
s('hand', 2, '交棒', '隊首拿到鎖時，順手把隊首身分交給下一位。', '寫 <code>next-&gt;locked</code>。', { active: ['hand'], focus: ['n3.l'] });
T.emit(path.join(__dirname, 'overview.html'));
