#!/bin/sh
# 給 B2：兩種常見錯法加一個 use-after-free，看除錯選項怎麼報。
dmesg -n 1
for m in atomic_sleep reclaim_loop uaf; do
	echo "== mode=$m"
	dmesg -c >/dev/null
	insmod /mm11.ko mode=$m && rmmod mm11
	dmesg | sed -n 's/^\[[^]]*\] //;p' | grep -E "^ch11|BUG:|WARNING: possible|in_atomic|is trying to acquire|but task is already|fs_reclaim|my_mutex|my_spin|atomic_sleep|reclaim_loop|uaf|Read of size|Freed by|Allocated by|belongs to the cache" | head -30
done
