# build: b1
# 用 kernel 裡的查表重算 PELT 的兩個常數
tbreak kernel_execve
continue
set $v = (unsigned long)1000000
set $v32 = ($v >> 1)
printf "ch07 runnable_avg_yN_inv[1]=0x%x [31]=0x%x\n", runnable_avg_yN_inv[1], runnable_avg_yN_inv[31]
set $s = (unsigned long)0
set $i = 0
while $i < 600
  set $s = (($s * runnable_avg_yN_inv[1]) >> 32) + 1024
  set $i = $i + 1
end
printf "ch07 fixed point of s = s*y + 1024: %lu\n", $s
set $rq = (struct rq *)((unsigned long)&runqueues + __per_cpu_offset[0])
printf "ch07 sizeof(struct sched_avg)=%lu\n", sizeof(struct sched_avg)
printf "ch07 cpu0 cfs.avg: period_contrib<1024: %d, util_avg<=1024: %d\n", $rq->cfs.avg.period_contrib < 1024, $rq->cfs.avg.util_avg <= 1024
