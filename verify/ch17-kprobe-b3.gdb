# build: b3
# qemu: -append kprobe_event=p,kernel_clone
# 開機參數在 kernel_clone 掛一個 kprobe。跟著第一次命中走完兩個 BRK。
set print address off
hbreak kprobe_brk_handler
continue
printf "ch17 brk1 probed_insn=%08x\n", *(unsigned int *)regs->pc
echo ch17 brk1 pc: 
output/a regs->pc
echo \n
printf "ch17 brk1 esr_comment=0x%lx x0_is_args=%d daif=0x%lx\n", esr & 0xffff, regs->regs[0] != 0, regs->pstate & 0x3c0
delete
hbreak kprobe_ss_brk_handler
continue
set $slot = (unsigned int *)(regs->pc - 4)
printf "ch17 brk2 esr_comment=0x%lx slot+0=%08x slot+4=%08x daif=0x%lx\n", esr & 0xffff, $slot[0], $slot[1], regs->pstate & 0x3c0
printf "ch17 brk2 pc_is_slot_plus4=%d\n", regs->pc == (unsigned long)($slot + 1)
