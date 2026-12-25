'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const T = trace({ kind: 'overview', title: '一次跨 CPU 喚醒，從 try_to_wake_up 到換人',
  gist: '喚醒者挑好目標，把任務交過去再敲門，目標自己放進隊伍並換人。',
  lanes: ['CPU0（喚醒者）', 'CPU1（目標）'], variant: VARIANT, scale: '敘述用，box 上的值是示意', up: { href: 'intro.html', label: '回入門' },
  notes: ['只走「task 已經出隊、目標 CPU 閒著、走 wakelist」這一條。', '有些架構的 idle 會輪詢旗標，這時只設旗標、不送 IPI。arm64 沒有這條路，所以會送 IPI。', '不含 ttwu_runnable 捷徑、直接拿鎖入隊和 reschedule IPI（見 code-story 第 2、4 回）。'] });
const C = 'kernel/sched/core.c';
T.fn('ttwu', { file: C, name: 'try_to_wake_up()', start: 4354 });
T.fn('wl', { file: C, name: '__ttwu_queue_wakelist()', start: 4053 });
T.fn('smp', { file: 'kernel/smp.c', name: '__smp_call_single_queue()', start: 461 });
T.fn('pend', { file: C, name: 'sched_ttwu_pending()', start: 3994 });
T.fn('act', { file: C, name: 'ttwu_do_activate()', start: 3912 });
T.fn('resched', { file: C, name: '__resched_curr()', start: 1223 });
T.fn('idle', { file: 'kernel/sched/idle.c', name: 'do_idle()', start: 278 });
T.anchors({
  match: ['ttwu', 4398, 'if (!ttwu_state_match(p, state, &success))'],
  onrq: ['ttwu', 4426, 'if (READ_ONCE(p->on_rq) && ttwu_runnable(p, wake_flags))'],
  waking: ['ttwu', 4460, 'WRITE_ONCE(p->__state, TASK_WAKING);'],
  oncpu: ['ttwu', 4492, 'smp_cond_load_acquire(&p->on_cpu, !VAL);'],
  sel: ['ttwu', 4496, 'cpu = select_task_rq(p, p->wake_cpu, &wake_flags);'],
  set: ['ttwu', 4500, 'set_task_cpu(p, cpu);'],
  pend: ['wl', 4059, 'WRITE_ONCE(rq->ttwu_pending, 1);'],
  add: ['smp', 493, 'if (llist_add(node, &per_cpu(call_single_queue, cpu)))'],
  ipi: ['smp', 494, 'send_call_function_single_ipi(cpu);'],
  lock: ['pend', 4004, 'rq_lock_irqsave(rq, &rf);'],
  clr: ['pend', 4027, 'WRITE_ONCE(rq->ttwu_pending, 0);'],
  activate: ['act', 3927, 'activate_task(rq, p, en_flags);'],
  run: ['act', 3930, 'ttwu_do_wakeup(p);'],
  flag: ['resched', 1245, 'set_ti_thread_flag(cti, tif);'],
  sched: ['idle', 384, 'schedule_idle();'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在改什麼', layout: require('./layout') });
const v = { 'task.st': 'TASK_INTERRUPTIBLE', 'task.cpu': '0', 'task.onrq': '0', 'rq.pend': '0', 'rq.nr': '0', 'rq.curr': 'idle', list: '空' };
const s = (a, text, o, hl = {}) => T.step(a, text, { exec: 'narr', ...o, P: { map: { values: { ...v }, ...hl } } });
T.phase('① 確認該不該叫');
s('match', '<code>try_to_wake_up()</code> 拿 <code>p-&gt;pi_lock</code>，比 <code>__state</code> 是否在呼叫者給的 mask 裡。', { short: '比狀態', simple: '先確認對方真的在睡這一種覺。', deep: '拿鎖後有 <code>smp_mb__after_spinlock()</code>，和睡覺端 <code>set_current_state()</code> 配對。' }, { focus: ['waker', 'task.st'] });
s('onrq', '讀 <code>on_rq</code>。這次是 0，代表它已經出隊，要走完整路徑。', { short: '在隊上嗎', simple: '對方已經離開隊伍，得重新放回去。', ask: '如果這裡讀到 1，還需要挑 CPU 嗎？', answer: '不需要。<code>ttwu_runnable()</code> 只把狀態改回 <code>TASK_RUNNING</code>。' }, { focus: ['task.onrq'] });
v['task.st'] = 'TASK_WAKING';
s('waking', '狀態改成 <code>TASK_WAKING</code>。其他喚醒者之後比不中，只剩我繼續。', { short: '宣告接手', simple: '先掛上「我在處理」的牌子。' }, { active: ['mark'], focus: ['task.st'] });
s('oncpu', '等舊 CPU 清掉 <code>on_cpu</code>，確定它不再用這個 task。', { short: '等放手', simple: '確定原本那顆 CPU 已經完全放手。', deep: '和 <code>finish_task()</code> 的 <code>smp_store_release()</code> 配對。等之前還會先試著把 task 交給舊 CPU。' }, { focus: ['waker'] });
T.phase('② 挑 CPU 並交接');
s('sel', '<code>select_task_rq()</code> 依排程類別挑 CPU。這次挑到 CPU1。', { short: '挑 CPU', simple: '決定要放到哪顆 CPU。' }, { active: ['ask'], focus: ['sel'] });
v['task.cpu'] = '1';
s('set', '和原本不同，<code>set_task_cpu()</code> 把歸屬改到 CPU1。', { short: '改歸屬', simple: '把任務登記到新的 CPU。', deep: 'callback <code>migrate_task_rq</code> 先讓舊 <code>cfs_rq</code> 記下要扣掉的負載。', cite: [C, 'p->sched_class->migrate_task_rq(p, new_cpu);'] }, { focus: ['task.cpu'] });
v['rq.pend'] = '1';
s('pend', 'CPU1 閒著，走 wakelist。先設 <code>ttwu_pending</code>。', { short: '標記待收', simple: '先在對方那裡插旗：有東西要來了。' }, { focus: ['rq.pend'] });
v.list = 'task.wake_entry';
s('add', '<code>llist_add()</code> 把 task 的節點推上 CPU1 的無鎖串列。', { short: '掛串列', simple: '把任務放進對方的收件匣。' }, { active: ['push'], focus: ['list'] });
s('ipi', '串列原本是空的，所以由我送 IPI。', { short: '送 IPI', simple: '收件匣原本是空的，所以敲一下門。', ask: '串列原本不是空的時，還要再敲門嗎？', answer: '不用。第一個放的人已經送過 IPI。' }, { active: ['send'], focus: ['ipi'] });
T.phase('③ 目標 CPU 接手');
v.list = '空';
s('lock', 'CPU1 在中斷裡先把整條串列取下來，再進 <code>sched_ttwu_pending()</code>，拿自己的 rq 鎖。', { lane: 1, short: '收件', simple: '目標自己打開收件匣。' }, { active: ['irq', 'drain'], focus: ['target'] });
v['task.onrq'] = '1'; v['rq.nr'] = '1';
s('activate', '<code>activate_task()</code> 把 task 放進 CPU1 的隊伍。', { lane: 1, short: '入隊', simple: '目標自己把任務排進隊伍。' }, { active: ['enq'], focus: ['rq.nr'] });
s('flag', '<code>wakeup_preempt()</code> 發現該搶 idle，走到 <code>__resched_curr()</code>，在本地設 <code>TIF_NEED_RESCHED</code>。', { lane: 1, short: '要換人', simple: '立一個旗子：該換人了。', deep: '<code>ttwu_do_activate()</code> 裡 <code>wakeup_preempt()</code> 在這裡已經跑過。因為在目標 CPU 上，走本地分支，不送第二個 IPI。', cite: [C, 'wakeup_preempt(rq, p, wake_flags);', 3928] }, { focus: ['rq.curr'] });
v['task.st'] = 'TASK_RUNNING';
s('run', '狀態改成 <code>TASK_RUNNING</code>。', { lane: 1, short: '可執行', simple: '任務正式變成可執行。' }, { focus: ['task.st'] });
v['rq.pend'] = '0';
s('clr', '全部放進隊伍後，才把 <code>ttwu_pending</code> 清回 0，再放掉 rq 鎖。', { lane: 1, short: '拔旗子', simple: '東西都收好了，拔掉「有東西要來」的旗子。' }, { focus: ['rq.pend'] });
v['rq.curr'] = 'task';
s('sched', 'idle 迴圈看到旗標後離開，呼叫 <code>schedule_idle()</code>，CPU1 換到這個 task。', { lane: 1, short: '換人', simple: '閒著的 CPU 放下空轉，開始跑它。' }, { focus: ['target', 'rq.curr'] });
T.emit(path.join(__dirname, 'overview.html'));
