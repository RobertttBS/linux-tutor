#!/bin/sh
# 在 QEMU 裡執行：timer_migration=0 之後再跑 remote 實驗
echo 0 > /proc/sys/kernel/timer_migration
echo "ch16 timer_migration=$(cat /proc/sys/kernel/timer_migration)"
dmesg -n 4; dmesg -c >/dev/null
taskset 1 sh -c 'while :; do :; done' & p=$!
taskset 2 insmod /lab.ko test=remote; rmmod lab
dmesg | sed 's/^\[[^]]*\] //' | grep -E '^ch16|WARNING|BUG'
kill $p; wait $p 2>/dev/null
