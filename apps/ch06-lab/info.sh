#!/bin/sh
# 在 VM 的 /test 裡看排程器的 debugfs 開關
mount -t debugfs none /sys/kernel/debug
cd /sys/kernel/debug/sched
echo "info preempt=$(cat preempt)"
echo "info base_slice_ns=$(cat base_slice_ns)"
echo "info features=$(cat features)"
