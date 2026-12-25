# build: b2
# qemu: -initrd /var/tmp/linux-tutor-ch26-oops-b2.cpio
# 案例一：第一次異常的位址、die 之後的狀態，以及後面那份 KASAN 回報從哪裡來
set print address off
tbreak die_kernel_fault
continue
printf "ch26 fault msg='%s' addr=%lx comm=%s\n", (char *)$x0, $x1, ((struct task_struct *)$SP_EL0)->comm
printf "ch26 before die: tainted=%lu debug_locks=%d\n", tainted_mask, debug_locks
tbreak make_task_dead
continue
printf "ch26 make_task_dead comm=%s debug_locks=%d tainted_DIE=%d in_interrupt=%d\n", ((struct task_struct *)$SP_EL0)->comm, debug_locks, (tainted_mask >> 7) & 1, (((struct task_struct *)$SP_EL0)->thread_info.preempt.count & 0xfff0f00) != 0
set $dead = (struct task_struct *)$SP_EL0
tbreak kasan_report
continue
set $ip = $x3
printf "ch26 second report: size=%lu write=%d owner_is_dead_task=%d\n", $x1, $x2 & 1, ($x0 - (unsigned long)$dead) < sizeof(struct task_struct)
printf "ch26 second report ip in mutex_can_spin_on_owner=%d\n", $ip - (unsigned long)&mutex_can_spin_on_owner < 0x400
