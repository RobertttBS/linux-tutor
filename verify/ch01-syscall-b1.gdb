# build: b1
hbreak __arm64_sys_read
continue
printf "ch01 __arm64_sys_read EL=%d x8=%ld x0=%ld x2=%ld\n", ($cpsr >> 2) & 3, regs->regs[8], regs->regs[0], regs->regs[2]
printf "ch01 user buffer below TASK_SIZE: %d\n", regs->regs[1] < (1UL << 48)
printf "ch01 regs on kernel stack: %d\n", (unsigned long)regs >= 0xffff800000000000UL
