#!/bin/sh
# VM 開機後在 initramfs 裡跑。沒有參數：跑 B1 的全部 mode。
dmesg -n 1
run() {
	echo "== mode=$@"
	dmesg -c >/dev/null
	insmod /mm11.ko mode=$@ || return
	dmesg | sed -n 's/^\[[^]]*\] //;/^ch11/p'
	if [ $1 = slub ]; then
		cd /sys/kernel/slab/ch11_obj
		for f in object_size slab_size objs_per_slab order sheaf_capacity; do
			echo "  /sys/kernel/slab/ch11_obj/$f: $(cat $f)"
		done
		cd /
	fi
	rmmod mm11
}
echo "== /proc/buddyinfo"; cat /proc/buddyinfo
for m in zones buddy pcp slub api reserve; do run $m; done
run reserve nopcp=1
