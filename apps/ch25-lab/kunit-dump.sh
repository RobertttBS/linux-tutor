#!/bin/sh
# 在 QEMU 裡執行：B3 內建的 list KUnit suite 開機時已經跑過，從 debugfs 讀結果
dmesg -n 1
mount -t debugfs none /sys/kernel/debug
ls /sys/kernel/debug/kunit
ls /sys/kernel/debug/kunit/list-kunit-test
head -12 /sys/kernel/debug/kunit/list-kunit-test/results
