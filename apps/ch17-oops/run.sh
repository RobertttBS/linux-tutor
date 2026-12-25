#!/bin/sh
# initramfs 裡執行。核心命令列的 ch17=<mode> 會變成環境變數。
mode=${ch17:-log}
dmesg -n 8 2>/dev/null
echo "ch17 mode=$mode"
grep -E 'ttyAMA|tty0' /proc/consoles
ps | grep -E '\[pr/' | grep -v grep
insmod /oops.ko mode=$mode
echo "ch17 insmod rc=$? tainted=$(cat /proc/sys/kernel/tainted)"
echo "ch17 lsmod: $(lsmod | grep oops)"
if [ "$mode" = log ]; then
	echo "ch17 printk=$(cat /proc/sys/kernel/printk)"
	echo "ch17 ratelimit=$(cat /proc/sys/kernel/printk_ratelimit) burst=$(cat /proc/sys/kernel/printk_ratelimit_burst)"
	head -c 400 /dev/kmsg &
	sleep 1; kill $! 2>/dev/null
	echo
	dmesg -r | grep ch17 | head -12
fi
