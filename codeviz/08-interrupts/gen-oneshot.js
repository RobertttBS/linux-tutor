'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const setup = require('./lines');

const T = trace({ kind: 'detail', title: 'IRQF_ONESHOT：thread 做完之前，第二次中斷停在 GIC',
  gist: '硬中斷先把線遮住並叫醒 thread，thread 做完才解開，期間的新事件在控制器裡等。',
  variant: VARIANT + '，GICv3 EOImode 0（沒有 EL2）', scale: '一條 edge SPI、一個 action、thread 忙的時候裝置再觸發一次；時間軸省略毫秒',
  model: 'GIC 的 pending／active／enabled 轉換依 Arm GICv3 架構（Arm IHI 0069）的狀態機：讀 IAR 時 pending 變 active，EOIR 解除 active，disable 期間 pending 保留',
  notes: ['情境與 apps/ch08-lab 的 test=thread oneshot=1 相同。', '不含共用線、affinity 搬移、強制 thread 化。', 'CPU 之間的競爭（INPROGRESS 等待）這條時間線沒有發生。'],
  up: { href: 'overview.html', label: '回完整路徑' } });
setup(T, setup.F, {
  iar: ['iar', 'irqnr = gic_read_iar();'],
  disp: ['gic', 'if (generic_handle_domain_irq(gic_data.domain, irqnr)) {'],
  one: ['flow', 'if (desc->istate & IRQS_ONESHOT)'],
  run: ['flow', 'handle_irq_event(desc);'],
  inp: ['ev', 'irqd_set(&desc->irq_data, IRQD_IRQ_INPROGRESS);'],
  call: ['each', 'res = action->handler(irq, action->dev_id);', '} else {'],
  rt: ['wake', 'if (test_and_set_bit(IRQTF_RUNTHREAD, &action->thread_flags))'],
  msk: ['wake', 'desc->threads_oneshot |= action->thread_mask;'],
  wk: ['wake', 'wake_up_state(action->thread, TASK_INTERRUPTIBLE);'],
  clr: ['ev', 'irqd_clear(&desc->irq_data, IRQD_IRQ_INPROGRESS);'],
  keep: ['cond', '} else if (!(chip->flags & IRQCHIP_EOI_THREADED)) {'],
  eoiw: ['eoi', 'write_gicreg(irqd_to_hwirq(d), ICC_EOIR1_EL1);'],
  take: ['wait', 'if (test_and_clear_bit(IRQTF_RUNTHREAD,', 'return -1;'],
  fn: ['tfn', 'irqreturn_t ret = action->thread_fn(action->irq, action->dev_id);'],
  chk: ['fin', 'if (test_bit(IRQTF_RUNTHREAD, &action->thread_flags))'],
  and: ['fin', 'desc->threads_oneshot &= ~action->thread_mask;'],
  um: ['fin', 'unmask_threaded_irq(desc);'],
  sleep: ['wait', 'schedule();'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在改什麼', layout: require('./layout') });
T.panel({ id: 'kv', type: 'kv', title: '狀態' });

/* state */
const s = { pending: 0, active: 0, enabled: 1, inprog: 0, masked: 0, oneshot: 0, run: 0, cpu: '被打斷的 task', thr: '睡眠', flow: '—', prim: '—', dev: '安靜', hard: 0, th: 0 };
const action = { thread_mask: 1 };
const snap = (hl = {}) => ({
  map: { active: hl.a || [], focus: hl.f || [], values: {
    dev: s.dev, cpu: s.cpu, thr: s.thr, flow: s.flow, prim: s.prim,
    'gic.pending': String(s.pending), 'gic.active': String(s.active), 'gic.enabled': String(s.enabled),
    'desc.INPROGRESS': String(s.inprog), 'desc.masked': String(s.masked), 'desc.threads_oneshot': String(s.oneshot), 'desc.RUNTHREAD': String(s.run) } },
  kv: { 'primary 次數': s.hard, 'thread_fn 次數': s.th },
});
const st = (a, text, short, simple, hl, o = {}) => T.step(a, text, { exec: 'run', short, simple, ...o, P: snap(hl) });
const hw = (a, text, short, simple, hl, o = {}) => st(a, text, short, simple, hl, { exec: 'model', ...o });

/* model: hardware */
const raise = () => { s.pending = 1; };
const irqSignal = () => s.pending && s.enabled && !s.active;
const readIAR = () => { if (!irqSignal()) throw new Error('no irq'); s.pending = 0; s.active = 1; };
const writeEOIR = () => { s.active = 0; };
/* port: genirq */
const maskIrq = () => { if (s.masked) return; s.enabled = 0; s.masked = 1; };
const unmaskIrq = () => { if (!s.masked) return; s.enabled = 1; s.masked = 0; };

function wakeThread(second) {
  if (s.run) { throw new Error('not in this scenario'); }
  s.run = 1;
  st('rt', '<code>test_and_set_bit(IRQTF_RUNTHREAD)</code>：原本是 0，這次設成 1，繼續往下。', '記一次工作', '先留下「有事要做」的記號。', { f: ['desc.RUNTHREAD'], a: ['state'] });
  s.oneshot |= action.thread_mask;
  st('msk', '<code>threads_oneshot |= thread_mask</code>。非 0 代表「有 thread 還沒做完」，稍後的 unmask 會看它。', '記誰沒做完', '記下誰還欠著。', { f: ['desc.threads_oneshot'], a: ['state'] });
  if (second) return st('wk', '<code>wake_up_state()</code> 只叫醒 <code>TASK_INTERRUPTIBLE</code> 的 task。這次 thread 本來就在跑，這一呼叫沒有作用；工作靠 <code>RUNTHREAD</code> 記著。', '喚醒 2', '叫一個醒著的人沒有效果，但記號還在。', { f: ['desc.RUNTHREAD'] });
  s.thr = '可執行';
  st('wk', '<code>wake_up_state()</code> 把 irq thread 放進 runqueue。它是 <code>SCHED_FIFO</code>，但要等硬中斷返回才輪得到。', '喚醒', '叫 thread 起床。', { f: ['thr'], a: ['wake'] });
}
function hardIrq(second) {
  s.cpu = 'hardirq';
  readIAR();
  hw('iar', 'CPU 進入中斷，<code>gic_read_iar()</code> 讀到 232。GIC 把它從 pending 改成 active。', second ? '第二次 IAR' : '讀 IAR', '收下這次中斷。', { a: ['irq'], f: ['gic.pending', 'gic.active'] });
  s.flow = '查到 virq 22';
  st('disp', '<code>generic_handle_domain_irq()</code> 把 232 翻成 <code>irq_desc</code>，呼叫它的 flow handler。', second ? '再分派' : '分派', '用號碼找到負責人。', { a: ['disp'], f: ['flow'] });
  maskIrq(); s.flow = '已 mask';
  st('one', 'desc 有 <code>IRQS_ONESHOT</code>，先 <code>mask_irq()</code>：GIC 上這條線 enabled 變 0。', second ? '再遮住' : '遮住', '先把這條線關起來。', { a: ['mmio'], f: ['gic.enabled', 'desc.masked'] });
  s.inprog = 1;
  st('inp', '<code>handle_irq_event()</code> 設 <code>INPROGRESS</code>，放掉 <code>desc-&gt;lock</code>。', second ? '再 INPROGRESS' : 'INPROGRESS', '掛上處理中的牌子。', { a: ['state'], f: ['desc.INPROGRESS'] });
  s.hard++; s.prim = '回 IRQ_WAKE_THREAD';
  st('call', 'primary handler 執行，回 <code>IRQ_WAKE_THREAD</code>。它在中斷關閉下跑，不碰慢速裝置。', second ? 'primary 2' : 'primary 1', '快速確認，剩下交給 thread。', { a: ['call'], f: ['prim'] });
  wakeThread(second);
  s.inprog = 0; s.prim = '—';
  st('clr', '所有 action 跑完，重新拿鎖，清掉 <code>INPROGRESS</code>。', second ? '清牌 2' : '清牌', '收起處理中的牌子。', { a: ['state'], f: ['desc.INPROGRESS'] });
  s.flow = 'eoi，保持 mask';
  if (!(s.masked && !s.oneshot)) {
    st('keep', '<code>threads_oneshot</code> 非 0，所以不 unmask，只走 <code>else if</code> 這支做 eoi。', second ? '不解開 2' : '不解開', '欠的工作沒做完，線保持關著。', { f: ['desc.threads_oneshot', 'desc.masked'] });
  } else throw new Error('unexpected unmask');
  writeEOIR(); s.cpu = '返回中'; s.flow = '—';
  hw('eoiw', '<code>gic_eoi_irq()</code> 寫 <code>ICC_EOIR1_EL1</code>：降優先權並解除 active。線仍是 disabled。', second ? 'eoi 2' : 'eoi', '告訴控制器這次收完了。', { a: ['mmio'], f: ['gic.active'] },
    { ask: second ? undefined : '寫了 EOIR，裝置此時再觸發，CPU 會馬上中斷嗎？', answer: second ? undefined : '不會。GIC 上 enabled=0，事件只會停在 pending。' });
}
function threadTake() {
  if (!s.run) throw new Error('no work');
  s.run = 0; s.thr = '執行中'; s.cpu = 'irq/22-ch08';
  st('take', s.th ? 'thread 回到 <code>irq_wait_for_interrupt()</code> 的迴圈。<code>RUNTHREAD</code> 已經是 1，它取走後直接做，不用睡。' : '排程器選到 irq thread。<code>irq_wait_for_interrupt()</code> 用 <code>test_and_clear_bit</code> 取走 <code>RUNTHREAD</code>。', s.th ? '不睡直接做' : 'thread 醒', '取走記號，開始做。', { a: s.th ? [] : ['wake'], f: ['thr', 'desc.RUNTHREAD'] });
  s.th++; s.thr = '在 thread_fn 裡（睡）';
  st('fn', '<code>thread_fn()</code> 執行。這裡是一般 process context，可以睡、可以拿 mutex。', `thread_fn ${s.th}`, '真正費時的工作在這裡。', { f: ['thr'] });
}
function finalize() {
  s.thr = 'finalize';
  if (s.run) throw new Error('RUNTHREAD set again: not in this scenario');
  st('chk', '回來後拿 <code>desc-&gt;lock</code>，確認沒有又被叫醒（<code>RUNTHREAD</code> 是 0）。', `檢查 ${s.th}`, '確認沒有新的工作在等。', { a: [], f: ['desc.RUNTHREAD'] });
  s.oneshot &= ~action.thread_mask;
  st('and', '清掉自己在 <code>threads_oneshot</code> 的 bit。共用線時，最後一個清完的才會 unmask。', `清 bit ${s.th}`, '自己那份做完了。', { a: ['fin'], f: ['desc.threads_oneshot'] });
  if (s.oneshot || !s.masked) throw new Error('should unmask');
  unmaskIrq(); s.thr = '準備睡';
  st('um', s.pending ? '<code>unmask_threaded_irq()</code>：enabled 變 1，停在 pending 的事件可以送出。本 CPU 此時中斷關著，放掉 <code>desc-&gt;lock</code> 才接得到。' : '<code>unmask_threaded_irq()</code>：GIC 上 enabled 變 1。這次沒有事件在等。', `解開 ${s.th}`, '把線打開。', { a: ['unmask'], f: ['gic.enabled', 'gic.pending'] });
}

T.phase('① 第一次中斷');
s.dev = '觸發'; raise();
hw('iar', '裝置觸發 edge 中斷，GIC 的 pending 設成 1。這條線 enabled、不 active，所以向 CPU 送 IRQ。', '裝置觸發', '裝置舉手。', { a: ['line', 'irq'], f: ['gic.pending'] });
s.dev = '安靜';
hardIrq(false);
T.phase('② thread 開始做');
threadTake();
T.phase('③ 做到一半又觸發');
s.dev = '再觸發'; raise();
hw('fn', 'thread_fn 還沒回來，裝置又觸發一次。GIC 記下 pending=1，但 enabled=0，CPU 完全不知道。', '第二次觸發', '事件在控制器裡排隊。', { a: ['line'], f: ['gic.pending', 'gic.enabled'] },
  { ask: '這時 primary handler 會執行嗎？看 GIC 的欄位。', answer: '不會。pending=1 但 enabled=0，不會送 IRQ。lab 量到同一刻 <code>pending=1 masked=1</code>。', cite: ['kernel/irq/chip.c', 'if (desc->istate & IRQS_ONESHOT)', 765] });
s.dev = '安靜';
T.phase('④ 收尾並解開');
finalize();
s.thr = '被打斷';
T.phase('⑤ 排隊的事件進來');
// finalize 持鎖時中斷關著；raw_spin_unlock_irq() 之後排隊的中斷立刻進來（本圖假設送到同一顆 CPU）
hardIrq(true);
s.cpu = 'irq/22-ch08';
threadTake();
finalize();
s.thr = '睡眠'; s.cpu = '—';
if (s.pending || s.active || !s.enabled || s.oneshot || s.run || s.hard !== 2 || s.th !== 2) throw new Error('bad end state');
st('sleep', '兩次事件對應兩次 primary、兩次 thread_fn，狀態全部歸零。', '結束', '回到起點。', { f: ['thr'] });
T.emit(path.join(__dirname, 'oneshot.html'));
