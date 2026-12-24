#!/bin/sh
# 在 QEMU 裡執行。TESTS 用 kernel 命令列的 ch08= 選，預設全部跑。
# 例：ch08=thread,wq
sel=$(tr ' ' '\n' </proc/cmdline | sed -n 's/^ch08=//p' | tr ',' ' ')
dmesg -n 4	# 只留警告以上直接印到 console，實驗輸出最後統一用 dmesg 看
run() { echo "== $*"; dmesg -c >/dev/null; insmod /lab.ko "$@" && rmmod lab; dmesg | sed 's/^\[[^]]*\] //' | grep -E 'ch08|BUG|WARNING|sleeping|in_atomic|irqs_disabled|preempt_count|Call trace|^ [a-z_]' ; }
for t in ${sel:-hard thread softirq bh wq bhwq}; do
	case $t in
	thread) run test=thread oneshot=1; run test=thread oneshot=0 ;;
	wq)
		p=/sys/module/workqueue/parameters/cpu_intensive_thresh_us
		echo "== cpu_intensive_thresh_us=$(cat $p)"
		run test=wq
		echo 10000 >$p; echo "== cpu_intensive_thresh_us=$(cat $p)"
		run test=wq ;;
	*) run test=$t ;;
	esac
done
if [ -z "$sel" ]; then
	echo "== interrupts"; cat /proc/interrupts
	echo "== softirqs"; cat /proc/softirqs
fi
