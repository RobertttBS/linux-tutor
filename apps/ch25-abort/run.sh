#!/bin/sh
# 在 QEMU 裡執行：第三個 case 故意 oops，dmesg 會很長，只留 KUnit 的輸出和 oops 的前幾行
dmesg -n 1
insmod /ch25_abort.ko
dmesg | sed 's/^\[[ 0-9.]*\] //' | sed -n '/ch25_abort: loading/,$p' | grep -E 'KTAP|Subtest|^ +1\.\.|# |^ +ok|not ok|^ok|Expected|ch25_abort|Unable to handle|Internal error|try faulted|WARNING'
echo "tainted=$(cat /proc/sys/kernel/tainted)"
