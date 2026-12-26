#!/bin/sh
# 在 Mac 上執行：apps/ch24-lab/run.sh [情境…]      先跑過 build.sh。
#   情境：mmio fault huge noioevent ioevent irqfd timer（不給就全部）
#   apps/ch24-lab/run.sh virtio        在 guest 裡看 virtio-blk
#   CPU=cortex-a57 apps/ch24-lab/run.sh       走 nVHE（預設 max，走 VHE）
cd "$(dirname "$0")/../.." || exit 1
CPU=${CPU:-max} exec tools/vm.sh env CPU="${CPU:-max}" bash -c '
if [ "$1" = virtio ]; then
	tools/qemu.sh b3 -initrd /var/tmp/linux-tutor-ch24-virtio.cpio \
		-global virtio-mmio.force-legacy=false \
		-drive file=/var/tmp/linux-tutor-ch24.img,if=none,id=d0,format=raw,snapshot=on \
		-device virtio-blk-device,drive=d0 </dev/null
	exit
fi
cpio=/var/tmp/linux-tutor-ch24.cpio
if [ $# -gt 0 ]; then
	root=$(mktemp -d); echo "kvm $*" > $root/mode
	cpio=$(mktemp /var/tmp/ch24.XXXXXX); cp /var/tmp/linux-tutor-ch24.cpio $cpio
	(cd $root && echo mode | cpio -o -H newc --quiet) >> $cpio
	rm -rf $root
fi
tools/qemu.sh b3 -M virt,virtualization=on,gic-version=3 -cpu "$CPU" -initrd $cpio </dev/null
rc=$?
if [ $# -gt 0 ]; then rm -f $cpio; fi
exit $rc
' sh "$@"
