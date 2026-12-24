'use strict';
const path = require('path');
const { trace, VARIANT } = require('./project');
const setup = require('./lines');
const T = trace({ kind: 'overview', title: '一個裝置中斷的完整路徑', gist: '控制器通知 CPU，kernel 用號碼找到處理函式，快的當場做，慢的交給 thread。',
  variant: VARIANT, scale: '敘述用，沒有真實數值', up: { href: 'intro.html', label: '回入門' }, notes: ['一條 SPI、threaded IRQ、IRQF_ONESHOT。', '不畫 softirq 和 workqueue。'] });
setup(T, setup.F, {
  iar: ['iar', 'irqnr = gic_read_iar();'],
  disp: ['gic', 'if (generic_handle_domain_irq(gic_data.domain, irqnr)) {'],
  one: ['flow', 'mask_irq(desc);', 'if (desc->istate & IRQS_ONESHOT)'],
  ev: ['flow', 'handle_irq_event(desc);'],
  call: ['each', 'res = action->handler(irq, action->dev_id);', '} else {'],
  wk: ['wake', 'wake_up_state(action->thread, TASK_INTERRUPTIBLE);'],
  eoi: ['flow', 'cond_unmask_eoi_irq(desc, chip);'],
  fn: ['tfn', 'irqreturn_t ret = action->thread_fn(action->irq, action->dev_id);'],
  um: ['fin', 'unmask_threaded_irq(desc);'],
});
T.panel({ id: 'map', type: 'diagram', title: '誰在跟誰講話', layout: require('./layout') });
const s = (a, text, short, simple, map, d) => T.step(a, text, { exec: 'narr', short, simple, ...(d ? { drill: { page: 'oneshot.html', short: d[0], label: d[1] } } : {}), P: { map } });
T.phase('① 進中斷');
s('iar', 'GIC 送出 IRQ，CPU 換到 IRQ stack，<code>gic_read_iar()</code> 讀到號碼。', '讀號碼', '收下這次中斷。', { active: ['irq'], focus: ['gic', 'cpu'] }, ['讀 IAR', '看狀態怎麼變']);
s('disp', '<code>generic_handle_domain_irq()</code> 用 <code>irq_domain</code> 把硬體號碼翻成 <code>irq_desc</code>。', '翻譯', '用號碼找到負責人。', { active: ['disp'], focus: ['flow'] });
T.phase('② 硬中斷部分');
s('one', '<code>handle_fasteoi_irq()</code> 在 ONESHOT 中斷上先 mask。', '遮住', '先把這條線關起來。', { active: ['mmio'], focus: ['gic.enabled'] }, ['遮住', '看 mask 的作用']);
s('call', '走訪 action，呼叫 primary handler。它回 <code>IRQ_WAKE_THREAD</code>。', 'primary', '快速確認，剩下交給 thread。', { active: ['call'], focus: ['prim'] });
s('wk', '<code>__irq_wake_thread()</code> 設 <code>RUNTHREAD</code>、記 <code>threads_oneshot</code>，叫醒 thread。', '喚醒', '叫 thread 起床。', { active: ['wake'], focus: ['thr', 'desc.threads_oneshot'] }, ['喚醒', '旗標怎麼設']);
s('eoi', '<code>cond_unmask_eoi_irq()</code>：eoi，但因為 thread 還沒做，保持 mask。', 'eoi', '告訴控制器這次收完了。', { active: ['mmio'], focus: ['gic.active'] }, ['eoi', '為什麼不解開']);
T.phase('③ thread 部分');
s('fn', 'irq thread 被排到，呼叫 <code>thread_fn()</code>。可以睡。', 'thread_fn', '真正費時的工作在這裡。', { focus: ['thr'] }, ['thread_fn 1', '期間又觸發會怎樣']);
s('um', '<code>irq_finalize_oneshot()</code> 清掉自己的 bit，最後一個做完就 unmask。', '解開', '把線打開。', { active: ['unmask'], focus: ['gic.enabled'] }, ['解開 1', '解開的條件']);
T.emit(path.join(__dirname, 'overview.html'));
