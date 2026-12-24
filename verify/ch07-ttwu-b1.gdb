# build: b1
# 開機中第一次遠端喚醒佇列：目標 CPU 上的 sched_ttwu_pending()
tbreak sched_ttwu_pending if $x0 != 0
continue
set $off = (unsigned long)&((struct task_struct *)0)->wake_entry.llist
set $p = (struct task_struct *)($x0 - $off)
set $cpu = $_thread - 1
set $rq = (struct rq *)((unsigned long)&runqueues + __per_cpu_offset[$cpu])
printf "waker side queued %s (pid %d) for cpu%d\n", $p->comm, $p->pid, $cpu
printf "ch07 runs on the wakee's cpu: %d\n", ((struct thread_info *)$p)->cpu == $cpu
printf "ch07 before: __state=0x%x on_rq=%d rq->ttwu_pending=%u\n", $p->__state, $p->on_rq, $rq->ttwu_pending
tbreak ttwu_do_activate if $x1 == $p
continue
finish
printf "ch07 after ttwu_do_activate: __state=0x%x on_rq=%d\n", $p->__state, $p->on_rq
