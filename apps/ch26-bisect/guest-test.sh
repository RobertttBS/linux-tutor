#!/bin/sh
# initramfs 裡執行。契約：dump 印出最新的幾則訊息，舊到新、不重複、不跳號，至少 6 則。
dmesg -n 7
mount -t debugfs none /sys/kernel/debug
D=/sys/kernel/debug/ringlog
insmod /ringlog.ko || { echo "ringlog-test: done"; echo "ringlog-test: FAIL insmod"; exit; }
for i in 1 2 3 4 5 6 7 8 9 10; do echo "m$i" > $D/push; done
got=$(cat $D/dump)
n=$(echo "$got" | wc -l)
want=$(seq $((11 - n)) 10 | sed 's/^/m/')
echo "ringlog-test: dump = $(echo $got)"
if [ "$n" -ge 6 ] && [ "$got" = "$want" ]; then
	echo "ringlog-test: PASS"
else
	echo "ringlog-test: FAIL"
fi
echo "ringlog-test: done"
