'use strict';
const fs = require('fs');
const src = {};
const lineOf = (file, text, from = 1) => {
  src[file] = src[file] || fs.readFileSync('/Volumes/LinuxSrc/linux/' + file, 'utf8').split('\n');
  for (let i = from - 1; i < src[file].length; i++) if (src[file][i].includes(text)) return i + 1;
  throw new Error('no line ' + text + ' in ' + file);
};
module.exports = (T, fns, anchors) => {
  const start = {};
  for (const [k, [file, name, sig]] of Object.entries(fns)) { start[k] = lineOf(file, sig); T.fn(k, { file, name, start: start[k] }); }
  const a = {};
  // 第三項：同一段字出現不只一次時，先找到它，再往下找
  for (const [id, [k, text, after]] of Object.entries(anchors)) a[id] = [k, lineOf(fns[k][0], text, after ? lineOf(fns[k][0], after, start[k]) : start[k]), text];
  T.anchors(a);
};
module.exports.F = {
  gic: ['drivers/irqchip/irq-gic-v3.c', '__gic_handle_irq()', 'static void __gic_handle_irq(u32 irqnr, struct pt_regs *regs)'],
  iar: ['drivers/irqchip/irq-gic-v3.c', '__gic_handle_irq_from_irqson()', 'static void __gic_handle_irq_from_irqson(struct pt_regs *regs)'],
  eoi: ['drivers/irqchip/irq-gic-v3.c', 'gic_eoi_irq()', 'static void gic_eoi_irq(struct irq_data *d)'],
  flow: ['kernel/irq/chip.c', 'handle_fasteoi_irq()', 'void handle_fasteoi_irq(struct irq_desc *desc)'],
  cond: ['kernel/irq/chip.c', 'cond_unmask_eoi_irq()', 'static void cond_unmask_eoi_irq(struct irq_desc *desc, struct irq_chip *chip)'],
  ev: ['kernel/irq/handle.c', 'handle_irq_event()', 'irqreturn_t handle_irq_event(struct irq_desc *desc)'],
  each: ['kernel/irq/handle.c', '__handle_irq_event_percpu()', 'irqreturn_t __handle_irq_event_percpu(struct irq_desc *desc)'],
  wake: ['kernel/irq/handle.c', '__irq_wake_thread()', 'void __irq_wake_thread(struct irq_desc *desc, struct irqaction *action)'],
  wait: ['kernel/irq/manage.c', 'irq_wait_for_interrupt()', 'static int irq_wait_for_interrupt(struct irq_desc *desc,'],
  tfn: ['kernel/irq/manage.c', 'irq_thread_fn()', 'static irqreturn_t irq_thread_fn(struct irq_desc *desc,'],
  fin: ['kernel/irq/manage.c', 'irq_finalize_oneshot()', 'static void irq_finalize_oneshot(struct irq_desc *desc,'],
};
