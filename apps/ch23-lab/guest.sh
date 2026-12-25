#!/bin/sh
# 在 QEMU 裡執行（initramfs 的 /test）。/mode 有內容就只跑那些項目。
dmesg -n 1
items="ns pidns prop user cg cpu mem rootfs seccomp"
[ -f /mode ] && items=$(cat /mode)
for m in $items; do
	# 每一項開一個行程；m 可以帶參數，例如 "mem-max"
	echo "######## $m"
	/box $(echo $m | tr - ' ')
done
