#!/bin/sh
# 在 Mac 上執行：apps/ch22-lab/run.sh [項目…]      先跑過 build.sh。不給項目就跑全部。
# 項目：rings aio paths defer overflow cancel sqpoll link mshot mshot-tcp fixed zc disabled seccomp iopoll
# 磁碟預設限速 20 IOPS，讓「還沒讀回來」的狀態看得到（IOPS=0 不限速）。
# POLLQ=1 apps/ch22-lab/run.sh iopoll    給 virtio-blk 一條 poll queue
cd "$(dirname "$0")/../.." || exit 1
exec tools/vm.sh bash -c '
cpio=/var/tmp/linux-tutor-ch22.cpio
if [ $# -gt 0 ]; then
	root=$(mktemp -d); echo "$*" > $root/mode
	cpio=$(mktemp /var/tmp/ch22.XXXXXX)
	cp /var/tmp/linux-tutor-ch22.cpio $cpio
	(cd $root && echo mode | cpio -o -H newc --quiet) >> $cpio
	rm -rf $root
fi
dev="-device virtio-blk-device,drive=d0"
extra=""
if [ -n "'"$POLLQ"'" ]; then
	dev="-device virtio-blk-device,drive=d0,num-queues=2"
	extra="virtio_blk.poll_queues=1"
fi
tools/qemu.sh b3 -initrd $cpio -drive file=/var/tmp/linux-tutor-ch22.img,if=none,id=d0,format=raw,snapshot=on,throttling.iops-total='"${IOPS:-20}"' $dev \
	-append "console=ttyAMA0 nokaslr panic=-1 quiet $extra" </dev/null
rc=$?; if [ $# -gt 0 ]; then rm -f $cpio; fi; exit $rc
' sh "$@"
