# build: b1
# qemu: -smp 4
# 4 顆 CPU 開完機後，看 per-CPU 的 struct rq 和 cpu0 的 sched domain
tbreak kernel_execve
continue
printf "ch07 sizeof(struct rq)=%lu\n", sizeof(struct rq)
printf "ch07 offsetof nr_running=%lu curr=%lu donor=%lu __lock=%lu cfs=%lu\n", (unsigned long)&((struct rq *)0)->nr_running, (unsigned long)&((struct rq *)0)->curr, (unsigned long)&((struct rq *)0)->donor, (unsigned long)&((struct rq *)0)->__lock, (unsigned long)&((struct rq *)0)->cfs
set $i = 0
while $i < 4
  set $rq = (struct rq *)((unsigned long)&runqueues + __per_cpu_offset[$i])
  printf "ch07 cpu%d: rq->cpu=%d rq->idle->comm=%s\n", $i, $rq->cpu, $rq->idle->comm
  set $i = $i + 1
end
set $sd = ((struct rq *)((unsigned long)&runqueues + __per_cpu_offset[0]))->sd
while $sd != 0
  printf "ch07 cpu0 domain name=%s span_weight=%u flags=0x%x imbalance_pct=%u parent=%d\n", $sd->name, $sd->span_weight, $sd->flags, $sd->imbalance_pct, $sd->parent != 0
  set $sd = $sd->parent
end
printf "ch07 sched_cache_present=%d sched_cache_active=%d\n", sched_cache_present.key.enabled.counter, sched_cache_active.key.enabled.counter
