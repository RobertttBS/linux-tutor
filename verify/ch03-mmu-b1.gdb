# build: b1
hbreak *0x40200000
continue
printf "ch03 image@0x40200000 magic=0x%x x0=0x%lx x1=%lu x2=%lu x3=%lu\n", *(unsigned int*)0x40200038, $x0, $x1, $x2, $x3
printf "ch03 *(x0)=0x%08x EL=%d DAIF=0x%x SCTLR_EL1=0x%lx\n", *(unsigned int*)$x0, ($cpsr>>2)&3, ($cpsr>>6)&0xf, $SCTLR_EL1
delete
hbreak *((long)&__primary_switch - (long)&_text + 0x40200000)
continue
printf "ch03 __primary_switch: x19=%lu x20=0x%lx x21=0x%lx SCTLR.M=%lu TCR=0x%lx MAIR=0x%lx\n", $x19, $x20, $x21, $SCTLR_EL1 & 1, $TCR_EL1, $MAIR_EL1
x/4gx (long)&boot_args - (long)&_text + 0x40200000
delete
hbreak *((long)&__pi_early_map_kernel - (long)&_text + 0x40200000)
continue
printf "ch03 early_map_kernel: pc=0x%lx sp=0x%lx SCTLR.M=%lu TTBR0=0x%lx TTBR1=0x%lx\n", $pc, $sp, $SCTLR_EL1 & 1, $TTBR0_EL1, $TTBR1_EL1
printf "ch03 init_idmap=0x%lx reserved=0x%lx swapper=0x%lx\n", (long)&__pi_init_idmap_pg_dir - (long)&_text + 0x40200000, (long)&reserved_pg_dir - (long)&_text + 0x40200000, (long)&swapper_pg_dir - (long)&_text + 0x40200000
delete
hbreak *((long)&__pi_relocate_kernel - (long)&_text + 0x40200000)
continue
printf "ch03 relocate_kernel: TTBR1=0x%lx init_pg_dir=0x%lx\n", $TTBR1_EL1, (long)&__pi_init_pg_dir - (long)&_text + 0x40200000
delete
hbreak __primary_switched
continue
printf "ch03 __primary_switched: pc=0x%lx x0=0x%lx TTBR1=0x%lx TCR.T1SZ=%lu\n", $pc, $x0, $TTBR1_EL1, ($TCR_EL1>>16)&63
delete
hbreak start_kernel
continue
printf "ch03 start_kernel: sp=0x%lx SCTLR_EL1=0x%lx TTBR0=0x%lx VBAR=0x%lx\n", $sp, $SCTLR_EL1, $TTBR0_EL1, $VBAR_EL1
printf "ch03 kimage_voffset=0x%lx __fdt_pointer=0x%lx DAIF=0x%x\n", kimage_voffset, __fdt_pointer, ($cpsr>>6)&0xf
printf "ch03 current=%s pid=%d sp_el0==&init_task: %d\n", init_task.comm, init_task.pid, (long)$SP_EL0 == (long)&init_task
printf "ch03 __boot_cpu_mode={0x%x,0x%x}\n", __boot_cpu_mode[0], __boot_cpu_mode[1]
delete
thbreak mm_core_init
continue
printf "ch03 after setup_arch: TTBR0=0x%lx TTBR1=0x%lx\n", $TTBR0_EL1, $TTBR1_EL1
