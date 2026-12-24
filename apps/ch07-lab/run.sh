#!/bin/sh
# 在 VM 開出的 QEMU 裡執行（由 lab.sh 帶進 initramfs）。
mount -t debugfs none /sys/kernel/debug
S=/sys/kernel/debug/sched
T=/sys/kernel/debug/tracing
echo "== domains (cpu0)"
echo Y > $S/verbose
for d in $S/domains/cpu0/domain*; do
	echo "${d##*/} name=$(cat $d/name) flags=$(cat $d/flags)"
done
echo "== TTWU_QUEUE (default)"
/wake
echo "== NO_TTWU_QUEUE"
echo NO_TTWU_QUEUE > $S/features
/wake
for f in NO_TTWU_QUEUE TTWU_QUEUE; do
	echo $f > $S/features
	echo "== trace, $f"
	echo 0 > $T/tracing_on; echo > $T/trace
	echo 'comm == "wake"' > $T/events/sched/sched_waking/filter
	echo 'comm == "wake"' > $T/events/sched/sched_wakeup/filter
	echo 1 > $T/events/sched/sched_waking/enable
	echo 1 > $T/events/sched/sched_wakeup/enable
	echo 1 > $T/tracing_on
	/wake > /dev/null
	echo 0 > $T/tracing_on
	grep -E 'sched_wak.*target_cpu=001' $T/trace | head -n 4
done
echo 0 > $T/events/sched/enable
echo "== PELT"
/duty 25
/duty 50
/duty 100
echo "== spread"
/spread
