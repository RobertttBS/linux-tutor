# build: b1
# qemu: -smp 4
# 開完機後第一次 load balance 呼叫，和第一次真的搬走 task
tbreak kernel_execve
continue
tbreak sched_balance_rq
continue
set $sd = (struct sched_domain *)$x2
printf "cpu%d idle=%d\n", (int)$x0, (int)$x3
printf "ch07 sched_balance_rq: domain=%s span_weight=%u, this_cpu == current cpu: %d\n", $sd->name, $sd->span_weight, (int)$x0 == $_thread - 1
tbreak detach_task
continue
set $p = (struct task_struct *)$x0
set $env = (struct lb_env *)$x1
printf "detach %s: cpu%d -> cpu%d type=%d idle=%d\n", $p->comm, $env->src_cpu, $env->dst_cpu, $env->migration_type, $env->idle
printf "ch07 detach_task: p->on_cpu=%d, dst != src: %d, dst allowed: %lu\n", $p->on_cpu, $env->dst_cpu != $env->src_cpu, ($p->cpus_ptr->bits[0] >> $env->dst_cpu) & 1
