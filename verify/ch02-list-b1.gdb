# build: b1
hbreak kernel_execve
continue
set $t = (struct task_struct *)0
printf "ch02 offsetof tasks=%ld sibling=%ld thread_node=%ld\n", (long)&$t->tasks, (long)&$t->sibling, (long)&$t->thread_node
set $p1 = (struct task_struct *)((char *)init_task.tasks.next - (long)&$t->tasks)
printf "ch02 init_task.tasks.next -> pid=%d comm=%s\n", $p1->pid, $p1->comm
set $p2 = (struct task_struct *)((char *)$p1->tasks.next - (long)&$t->tasks)
printf "ch02 next on tasks -> pid=%d comm=%s\n", $p2->pid, $p2->comm
set $c1 = (struct task_struct *)((char *)init_task.children.next - (long)&$t->sibling)
printf "ch02 init_task.children.next -> pid=%d, same object as tasks: %d\n", $c1->pid, $c1 == $p1
printf "ch02 init_task.tasks.prev->next == &init_task.tasks: %d\n", init_task.tasks.prev->next == &init_task.tasks
