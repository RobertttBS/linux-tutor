# build: b1
hbreak __arm64_sys_write
continue
set $r = (struct pt_regs *)$x0
set $upc = $r->pc
printf "ch05 write(fd=%lu, buf, len=%lu) from comm=%s\n", $r->orig_x0, $r->regs[2], ((struct task_struct *)$SP_EL0)->comm
printf "ch05 TCR_EL1.T0SZ=%lu\n", $TCR_EL1 & 0x3f
set var $r->regs[1] = 0x10
delete
hbreak fixup_exception
continue
set $k = (struct pt_regs *)$x0
printf "ch05 fault FAR_EL1=0x%lx ESR=0x%lx EC=0x%lx FSC=0x%lx\n", $FAR_EL1, $x1, ($x1 >> 26) & 0x3f, $x1 & 0x3f
echo ch05 faulting insn at 
output (void *)$k->pc
echo \n
printf "ch05 opcode is ldtr (0xb8400823): %d\n", *(unsigned int *)$k->pc == 0xb8400823
finish
echo ch05 pc rewritten to 
output (void *)$k->pc
echo \n
delete
hbreak *(ret_to_user+280) if $ELR_EL1 == $upc
continue
printf "ch05 at eret: x0=%ld ELR_EL1=0x%lx SPSR_EL1=0x%lx\n", (long)$x0, $ELR_EL1, $SPSR_EL1 & ~0x1000UL
echo ch05 insn there: 
x/i $pc
si
printf "ch05 after eret: pc=0x%lx PSTATE=0x%lx\n", $pc, $cpsr & ~0x1000
