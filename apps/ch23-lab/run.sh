#!/bin/sh
# 在 Mac 上執行：apps/ch23-lab/run.sh [項目…]      先跑過 build.sh。不給項目就跑全部。
# 項目：ns pidns prop user cg cpu mem rootfs seccomp；記憶體只跑一段用 mem-high、mem-max、mem-file、mem-group
cd "$(dirname "$0")/../.." || exit 1
exec tools/vm.sh bash -c '
cpio=/var/tmp/linux-tutor-ch23.cpio
if [ $# -gt 0 ]; then
	root=$(mktemp -d); echo "$*" > $root/mode
	cpio=$(mktemp /var/tmp/ch23.XXXXXX)
	cp /var/tmp/linux-tutor-ch23.cpio $cpio
	(cd $root && echo mode | cpio -o -H newc --quiet) >> $cpio
	rm -rf $root
fi
tools/qemu.sh b3 -initrd $cpio -device virtio-blk-device,drive=d0 \
	-drive file=/var/tmp/linux-tutor-ch23.img,if=none,id=d0,format=raw,snapshot=on </dev/null
[ $# -gt 0 ] && rm -f $cpio
' sh "$@"
