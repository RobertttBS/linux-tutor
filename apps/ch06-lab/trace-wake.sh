#!/bin/sh
# 在 VM 的 /test 裡：CPU 1 上一個空轉行程，再喚醒一個睡覺的行程，用 ftrace 看事件
mount -t tracefs none /sys/kernel/tracing
cd /sys/kernel/tracing
taskset 2 sh -c 'while :; do :; done' &
hog=$!
taskset 2 sleep 1 &
s=$!
usleep 300000
echo 1 > events/sched/sched_waking/enable
echo 1 > events/sched/sched_switch/enable
wait $s
echo 0 > tracing_on
kill $hog
grep -E "comm=sleep|next_comm=sleep|prev_comm=sleep" trace | head -8
