# build: b1
hbreak wake_up_new_task
continue
set $p = (struct task_struct *)$x0
set $regs = (struct pt_regs *)$p->thread.cpu_context.sp
printf "ch04 new task: kthread=%d mm=0: %d\n", ($p->flags & 0x00200000) != 0, $p->mm == 0
printf "ch04 cpu_context.pc == ret_from_fork: %d\n", $p->thread.cpu_context.pc == (unsigned long)&ret_from_fork
printf "ch04 cpu_context.x19 = "
output/a $p->thread.cpu_context.x19
printf "\n"
printf "ch04 sp == stack + 16384 - sizeof(pt_regs): %d (sizeof pt_regs=%lu)\n", (unsigned long)$regs == (unsigned long)$p->stack + 16384 - sizeof(struct pt_regs), sizeof(struct pt_regs)
delete
tbreak wake_up_new_task if ((struct task_struct *)$x0)->mm != 0 && ((struct task_struct *)$SP_EL0)->mm != 0
continue
set $p = (struct task_struct *)$x0
set $par = (struct task_struct *)$SP_EL0
set $regs = (struct pt_regs *)$p->thread.cpu_context.sp
set $pregs = (struct pt_regs *)((unsigned long)$par->stack + 16384 - sizeof(struct pt_regs))
printf "ch04 user fork: child x0=%lu, child pc == parent pc: %d, child sp == parent sp: %d\n", $regs->regs[0], $regs->pc == $pregs->pc, $regs->sp == $pregs->sp
printf "ch04 user fork: same mm: %d, same files: %d, child->tgid==child->pid: %d\n", $p->mm == $par->mm, $p->files == $par->files, $p->tgid == $p->pid
