#!/bin/sh
# 開機後看 PID 1、2 和 CPU 數。用法：tools/vm.sh env TEST=apps/ch03-boot/ps.sh tools/qemu.sh b1
cat /proc/1/comm /proc/2/comm
ps -o pid,ppid,comm | head -20
grep -E "^(Name|Pid|PPid)" /proc/1/status
grep -c ^processor /proc/cpuinfo
