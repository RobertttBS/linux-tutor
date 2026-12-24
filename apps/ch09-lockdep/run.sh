#!/bin/sh
# 在 QEMU 裡執行。一次開機只跑一個情境：lockdep 回報第一個問題後就把自己關掉。
# 情境用 kernel 命令列的 ch09= 選（abba irq hardirq wait sleep），預設 abba。
S=$(tr ' ' '\n' </proc/cmdline | sed -n 's/^ch09=//p')
dmesg -n 1
grep -E "lock-classes|direct dependencies|debug_locks" /proc/lockdep_stats
insmod /ld.ko scenario=${S:-abba}
dmesg | sed 's/^\[[^]]*\] //' | sed -n '/ch09 lockdep scenario/,/ch09 lockdep end/p'
grep -E "lock-classes|debug_locks" /proc/lockdep_stats
