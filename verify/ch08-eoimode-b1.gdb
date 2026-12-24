# build: b1
# qemu: -M virt,gic-version=3,virtualization=on
# 有 EL2（virtualization=on）時的 GICv3：EOI 分成兩步
hbreak *handle_percpu_devid_irq if ((struct irq_desc *)$x0)->irq_data.hwirq >= 16
continue
set $d = (struct irq_desc *)$x0
printf "ch08 EL2: hwirq=%lu chip=%s\n", $d->irq_data.hwirq, $d->irq_data.chip->name
printf "ch08 EL2 deactivate key (EOImode 1): %d\n", supports_deactivate_key.key.enabled.counter
echo ch08 EL2 chip eoi:
output/a $d->irq_data.chip->irq_eoi
echo \n
