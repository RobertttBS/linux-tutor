#!/bin/sh
# 在 QEMU 裡執行。kernel 命令列的 ch16= 選實驗，預設全部。
sel=$(tr ' ' '\n' </proc/cmdline | sed -n 's/^ch16=//p' | tr ',' ' ')
dmesg -n 4
show() { dmesg | sed 's/^\[[^]]*\] //' | grep -E '^ch16|WARNING|BUG'; dmesg -c >/dev/null; }
ticks() { grep arch_timer /proc/interrupts | awk '{print $2, $3}'; }
window() {	# 5 秒內兩顆 CPU 各收到幾次 timer 中斷
	set -- $(ticks) "$1"
	a0=$1 a1=$2 label=$3
	sleep 5
	set -- $(ticks)
	echo "ch16 ticks in 5s, $label: cpu0=$(($1 - a0)) cpu1=$(($2 - a1))"
}
dmesg -c >/dev/null
for t in ${sel:-ticks wheel hr remote}; do
	echo "== $t"
	case $t in
	ticks)
		sleep 2
		window idle
		taskset 2 sh -c 'while :; do :; done' & p=$!
		window busy-cpu1
		kill $p; wait $p 2>/dev/null
		grep -E '^cpu:|hres_active|\.nohz |tick_stopped|idle_calls|idle_sleeps' /proc/timer_list ;;
	wheel) taskset 1 insmod /lab.ko test=wheel; rmmod lab; show ;;
	hr) taskset 2 insmod /lab.ko test=hr; rmmod lab; show ;;
	remote)	# cpu0 一直忙，arm timer 的 cpu1 睡著
		taskset 1 sh -c 'while :; do :; done' & p=$!
		taskset 2 insmod /lab.ko test=remote; rmmod lab; show
		kill $p; wait $p 2>/dev/null ;;
	esac
done
