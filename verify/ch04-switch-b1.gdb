# build: b1
# 停在「user task 換成 kernel thread」和「kernel thread 換成 user task」各一次
tbreak cpu_switch_to if ((struct task_struct *)$x0)->mm != 0 && ((struct task_struct *)$x1)->mm == 0
continue
set $prev = (struct task_struct *)$x0
set $next = (struct task_struct *)$x1
printf "ch04 user->kernel: next->mm=0: %d, next->active_mm == prev->mm: %d\n", $next->mm == 0, $next->active_mm == $prev->mm
printf "ch04 user->kernel: mm_users=%d mm_count=%d\n", $prev->mm->mm_users.counter, $prev->mm->mm_count.counter
printf "ch04 next resumes at "
output/a $next->thread.cpu_context.pc
printf "\n"
tbreak cpu_switch_to if ((struct task_struct *)$x0)->mm == 0 && ((struct task_struct *)$x1)->mm != 0
continue
set $prev = (struct task_struct *)$x0
set $next = (struct task_struct *)$x1
printf "ch04 kernel->user: prev->active_mm=0: %d, next->active_mm == next->mm: %d\n", $prev->active_mm == 0, $next->active_mm == $next->mm
printf "ch04 sizeof cpu_context=%lu\n", sizeof(struct cpu_context)
