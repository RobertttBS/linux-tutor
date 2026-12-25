#!/bin/sh
# 不改任何東西，看核心目前用什麼時間硬體。用法：TEST=apps/ch16-lab/observe.sh tools/qemu.sh b1
dmesg -n 4
d=/sys/devices/system
echo "current_clocksource: $(cat $d/clocksource/clocksource0/current_clocksource)"
echo "available_clocksource: $(cat $d/clocksource/clocksource0/available_clocksource)"
echo "clockevent0: $(cat $d/clockevents/clockevent0/current_device)"
echo "broadcast: $(cat $d/clockevents/broadcast/current_device)"
dmesg | sed 's/^\[[^]]*\] //' | grep -iE 'arch_timer|clocksource|sched_clock|Timer migration'
awk '/^cpu: 0/{f=1} /^cpu: 1/{f=0} f' /proc/timer_list | head -60
awk '/Per CPU device: 0/{f=1} /Per CPU device: 1/{f=0} f' /proc/timer_list
