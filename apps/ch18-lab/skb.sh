#!/bin/sh
for args in "pull=50" "pull=200" "pull=50 release=1"; do
	dmesg -c >/dev/null
	insmod /skbdemo.ko $args
	echo "--- $args"; dmesg | grep skbdemo | sed 's/^\[[^]]*\] *//'
	rmmod skbdemo
done
