#!/bin/sh
# 在 QEMU 裡執行：載入測試模組，KUnit 在載入時自動跑
dmesg -n 1
insmod /ch25_ring.ko
dmesg | sed -n 's/^\[[ 0-9.]*\] //; /KTAP\|1\.\.\|ch25_ring\|EXPECTATION\|Expected\|^ *ch25_ring_space\|but$\|==\|^ *ok\|not ok\|# /p' | grep -v '^random' | sed -n '/ch25_ring\|Subtest/,$p'
