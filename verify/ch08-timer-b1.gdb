# build: b1
# qemu: -M virt,gic-version=3
# 第一次 timer 中斷（PPI，GIC INTID 27）：看 irq_desc、IRQ stack、preempt_count
hbreak *handle_percpu_devid_irq if ((struct irq_desc *)$x0)->irq_data.hwirq == 27
continue
set $d = (struct irq_desc *)$x0
set $cpu = $_thread - 1
set $stk = *(unsigned long *)((unsigned long)&irq_stack_ptr + __per_cpu_offset[$cpu])
set $t = (struct task_struct *)$SP_EL0
printf "ch08 desc: hwirq=%lu virq=%u chip=%s\n", $d->irq_data.hwirq, $d->irq_data.irq, $d->irq_data.chip->name
printf "ch08 action: name=%s\n", $d->action->name
echo ch08 flow handler:
output/a $d->handle_irq
echo \nch08 hard handler:
output/a $d->action->handler
echo \nch08 chip eoi:
output/a $d->irq_data.chip->irq_eoi
echo \nch08 root handler:
output/a handle_arch_irq
echo \n
printf "ch08 EL2 deactivate key (EOImode 1): %d\n", supports_deactivate_key.key.enabled.counter
printf "ch08 sp on irq stack: %d\n", $sp > $stk && $sp <= $stk + 16384
printf "ch08 preempt_count hardirq nesting=%u\n", ($t->thread_info.preempt.count >> 24) & 0xf
bt 9
