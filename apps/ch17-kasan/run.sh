#!/bin/sh
echo "ch17 scenario=${ch17:-shadow}"
if [ "${ch17}" = kfence ]; then
	mount -t debugfs none /sys/kernel/debug
	echo "ch17 kfence stats before:"; cat /sys/kernel/debug/kfence/stats
fi
insmod /ks.ko scenario=${ch17:-shadow}
echo "ch17 tainted=$(cat /proc/sys/kernel/tainted)"
dmesg | grep -E 'ch17 |BUG: ' | tail -30
[ "${ch17}" = kfence ] && { echo "ch17 kfence stats after:"; cat /sys/kernel/debug/kfence/stats; }
