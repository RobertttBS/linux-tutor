#!/bin/sh
# 用 ftrace 看 hr 和 remote 兩個實驗背後發生什麼事。用法同 run.sh。
dmesg -n 4
T=/sys/kernel/tracing
mount -t tracefs none $T
show() { dmesg | sed 's/^\[[^]]*\] //' | grep '^ch16'; dmesg -c >/dev/null; }
dmesg -c >/dev/null

echo "== hr"
echo 1 >$T/events/timer/hrtimer_start/enable
echo 1 >$T/events/timer/hrtimer_expire_entry/enable
echo >$T/trace
taskset 2 insmod /lab.ko test=hr; rmmod lab; show
# 只留 CPU 1 上、第一個實驗 timer 出現之後的 20 行
grep '\[001\]' $T/trace | grep -A20 -m1 'PINNED was_armed' 
echo 0 >$T/events/enable

echo "== remote"
taskset 1 sh -c 'while :; do :; done' & p=$!
echo >$T/trace
echo 1 >$T/events/timer_migration/tmigr_cpu_idle/enable
echo 1 >$T/events/timer_migration/tmigr_handle_remote_cpu/enable
echo 1 >$T/events/timer/timer_expire_entry/enable
taskset 2 insmod /lab.ko test=remote; rmmod lab; show
grep -E 'tmigr' $T/trace | head -12
kill $p
