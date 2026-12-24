# build: b1
hbreak kernel_execve
continue
set $cur = (struct task_struct *)$SP_EL0
printf "ch04 sizeof task_struct=%lu thread_info=%lu at offset %lu\n", sizeof(struct task_struct), sizeof(struct thread_info), (unsigned long)&((struct task_struct *)0)->thread_info
printf "ch04 sp_el0 task is not PID 1: %d; thread_info at same address: %d\n", $cur->pid > 1, (void *)&$cur->thread_info == (void *)$cur
printf "ch04 before exec: mm=0: %d  files!=0: %d  signal!=0: %d\n", $cur->mm == 0, $cur->files != 0, $cur->signal != 0
printf "ch04 stack %% 32768 = %lu, (sp - stack) < 16384: %d\n", (unsigned long)$cur->stack % 32768, (unsigned long)$sp - (unsigned long)$cur->stack < 16384
