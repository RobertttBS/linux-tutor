# build: b1
# qemu: -smp 4,sockets=2,cores=2 -numa node,cpus=0-1,memdev=m0 -numa node,cpus=2-3,memdev=m1 -object memory-backend-ram,id=m0,size=512M -object memory-backend-ram,id=m1,size=512M
# 兩個 socket、兩個 NUMA node：domain 多一層，cache aware 的 static key 打開
tbreak kernel_execve
continue
set $sd = ((struct rq *)((unsigned long)&runqueues + __per_cpu_offset[0]))->sd
while $sd != 0
  printf "ch07 cpu0 domain name=%s span_weight=%u serialize=%d\n", $sd->name, $sd->span_weight, ($sd->flags & SD_SERIALIZE) != 0
  set $sd = $sd->parent
end
printf "ch07 sched_cache_present=%d sched_cache_active=%d\n", sched_cache_present.key.enabled.counter, sched_cache_active.key.enabled.counter
