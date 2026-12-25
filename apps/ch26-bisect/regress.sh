#!/bin/sh
# SPDX-License-Identifier: GPL-2.0
# ringlog regression test。在 initramfs 裡執行。
# 在「還沒繞圈、剛好滿、剛繞圈、繞很多圈」四類邊界上檢查 dump。
dmesg -n 7
mount -t debugfs none /sys/kernel/debug
D=/sys/kernel/debug/ringlog
insmod /ringlog.ko || { echo "ringlog-test: done"; echo "ringlog-test: FAIL insmod"; exit; }
bad=0; cases=0
for n in 1 5 6 7 13 20; do
	echo 1 > $D/clear
	i=1; while [ $i -le $n ]; do echo "m$i" > $D/push; i=$((i + 1)); done
	got=$(cat $D/dump)
	c=$(echo "$got" | wc -l)		# 實際印幾行
	min=$n; [ $n -le 6 ] || min=6		# 約定：至少要有這麼多行
	want=$(seq $((n - c + 1)) $n | sed 's/^/m/')
	cases=$((cases + 1))
	if [ $c -lt $min ] || [ "$got" != "$want" ]; then
		bad=$((bad + 1)); echo "ringlog-test: n=$n got: $(echo $got)"
	fi
done
if ! grep -q 'debug_locks: *1' /proc/lockdep_stats; then
	bad=$((bad + 1)); echo "ringlog-test: lockdep is off"
fi
echo "ringlog-test: cases=$cases bad=$bad tainted=$(cat /proc/sys/kernel/tainted)"
[ $cases -eq 6 ] && [ $bad -eq 0 ] && echo "ringlog-test: PASS" || echo "ringlog-test: FAIL"
echo "ringlog-test: done"
