# build: b1
define show
  printf "ch03 %-12s IRQ_masked=%d slab_state=%d system_state=%d\n", $arg0, ($cpsr>>7)&1, slab_state, system_state
end
thbreak setup_arch
continue
show "setup_arch"
printf "ch03 memblock.memory.cnt=%lu reserved.cnt=%lu\n", memblock.memory.cnt, memblock.reserved.cnt
thbreak mm_core_init
continue
show "mm_core_init"
printf "ch03 memblock.memory.cnt=%lu base=0x%llx size=0x%llx reserved.cnt=%lu\n", memblock.memory.cnt, memblock.memory.regions[0].base, memblock.memory.regions[0].size, memblock.reserved.cnt
thbreak sched_init
continue
show "sched_init"
thbreak init_IRQ
continue
show "init_IRQ"
thbreak console_init
continue
show "console_init"
thbreak rest_init
continue
show "rest_init"
printf "ch03 current=%s pid=%d\n", ((struct task_struct *)$SP_EL0)->comm, ((struct task_struct *)$SP_EL0)->pid
printf "ch03 rest_init gfp_allowed_mask=0x%x __GFP_DIRECT_RECLAIM=%d\n", (unsigned)gfp_allowed_mask, (gfp_allowed_mask & 0x400) != 0
thbreak do_pre_smp_initcalls
continue
printf "ch03 early initcalls: pid=%d system_state=%d gfp_allowed_mask=0x%x\n", ((struct task_struct *)$SP_EL0)->pid, system_state, (unsigned)gfp_allowed_mask
