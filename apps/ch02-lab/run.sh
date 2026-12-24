#!/bin/sh
for args in "n=1024 stride=1" "n=1024 stride=4096"; do
	insmod /lab.ko $args && rmmod lab
done
dmesg | grep -E "ch02|Unable|Internal error|Unknown symbol"
