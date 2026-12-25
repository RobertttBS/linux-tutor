#!/bin/sh
insmod /dbg.ko scenario=${ch17:-reclaim}
if [ "$ch17" = stuck ]; then
	sleep 2
	echo w > /proc/sysrq-trigger
	sleep 1
fi
grep debug_locks /proc/lockdep_stats
echo "ch17 tainted=$(cat /proc/sys/kernel/tainted)"
