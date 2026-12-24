# build: b1
hbreak *(vectors+0x400) if $x8 == 64
continue
set $top = (unsigned long)$sp
set $upc = (unsigned long)$ELR_EL1
set $usp = (unsigned long)$SP_EL0
printf "ch05 vector entry: VBAR_EL1==vectors %d, offset 0x%lx\n", $VBAR_EL1 == (unsigned long)&vectors, (unsigned long)$pc - (unsigned long)&vectors
printf "ch05 ESR_EL1=0x%lx EC=0x%lx  ELR_EL1=0x%lx  SPSR_EL1=0x%lx\n", $ESR_EL1, ($ESR_EL1 >> 26) & 0x3f, $upc, $SPSR_EL1 & ~0x1000UL
printf "ch05 PSTATE now=0x%lx (DAIF=0x%lx EL=%lu)\n", $cpsr, $cpsr & 0x3c0, ($cpsr >> 2) & 3
printf "ch05 SP_EL1 %% 16384 = %lu, x0=%lu x8=%lu\n", $top % 16384, $x0, $x8
hbreak el0t_64_sync_handler
continue
set $r = (struct pt_regs *)$x0
set $t = (struct task_struct *)$SP_EL0
printf "ch05 in C: SP_EL0 is current comm=%s, task stack top == SP at vector %d\n", $t->comm, (unsigned long)$t->stack + 16384 == $top
printf "ch05 pt_regs: sizeof=%lu, stack top - regs = %lu\n", sizeof(struct pt_regs), $top - (unsigned long)$r
printf "ch05 regs->sp == user sp %d, regs->pc == 0x%lx, regs->pstate=0x%lx\n", $r->sp == $usp, $r->pc, $r->pstate & ~0x1000UL
printf "ch05 regs[0]=%lu regs[8]=%lu orig_x0=%lu syscallno=%d\n", $r->regs[0], $r->regs[8], $r->orig_x0, $r->syscallno
