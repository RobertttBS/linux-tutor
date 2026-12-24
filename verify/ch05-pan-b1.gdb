# build: b1
# qemu: -cpu max
hbreak __arm64_sys_write
continue
printf "ch05 -cpu max: PSTATE.PAN in syscall = %lu\n", ($cpsr >> 22) & 1
set $r = (struct pt_regs *)$x0
set var $r->regs[1] = 0x10
delete
hbreak fixup_exception
continue
set $k = (struct pt_regs *)$x0
printf "ch05 -cpu max: faulting opcode=0x%x ESR=0x%lx saved PAN=%lu\n", *(unsigned int *)$k->pc, $x1, ($k->pstate >> 22) & 1
