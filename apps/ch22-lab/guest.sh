#!/bin/sh
# 在 QEMU 裡執行（initramfs 的 /test）。/mode 有內容就只跑那些項目。
mount -t tracefs none /sys/kernel/tracing 2>/dev/null
mkdir -p /mnt && mount -t ext4 /dev/vda /mnt || exit 1
ip link set lo up
dmesg -n 1
items="rings aio paths defer overflow cancel sqpoll link mshot mshot-tcp fixed zc disabled seccomp iopoll"
[ -f /mode ] && items=$(cat /mode)
for m in $items; do
	echo "######## $m"
	/uring $m
done
