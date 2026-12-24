#!/bin/sh
# 在 QEMU（-smp 4）裡執行。
dmesg -n 1
for t in count qspin mutex; do insmod /sync.ko test=$t && rmmod sync; done
dmesg | grep ch09 | sed 's/^\[[^]]*\] //'
