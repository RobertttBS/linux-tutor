#!/bin/sh
# 在 Mac 上執行：apps/ch22-lab/build.sh
# 在 VM 裡靜態編譯 uring.c（用 v7.4 的 UAPI 標頭），做一顆 ext4 測試磁碟和 initramfs：
#   /var/tmp/linux-tutor-ch22.img          測試磁碟（data 1 MiB、short 10 byte）
#   /var/tmp/linux-tutor-ch22.cpio         開機後跑全部項目
#   /var/tmp/linux-tutor-ch22-<項目>.cpio  只跑一項（GDB 量測用）
cd "$(dirname "$0")/../.." || exit 1
run=tools/vm.sh; [ -z "$IN_VM" ] || run=env
exec $run bash -c '
set -e
src=$PWD/apps/ch22-lab; out=$HOME/build/ch22-lab; ksrc=/Volumes/LinuxSrc/linux
mkdir -p $out/inc/linux $out/disk
cp -r $ksrc/include/uapi/linux/io_uring.h $ksrc/include/uapi/linux/io_uring $out/inc/linux/
gcc -static -O2 -Wall -Wno-unused-result -I$out/inc $src/uring.c -o $out/uring
dd if=/dev/urandom of=$out/disk/data bs=4096 count=256 status=none
printf 0123456789 > $out/disk/short
rm -f /var/tmp/linux-tutor-ch22.img
mkfs.ext4 -q -d $out/disk /var/tmp/linux-tutor-ch22.img 16M
root=$(mktemp -d); mkdir -p $root/bin $root/proc $root/sys $root/dev
cp /usr/bin/busybox $root/bin/; ln -s busybox $root/bin/sh
cp apps/init $root/init; cp $src/guest.sh $root/test; cp $out/uring $root/
chmod +x $root/init $root/test
(cd $root && find . | cpio -o -H newc --quiet) > /var/tmp/linux-tutor-ch22.cpio
for m in rings paths defer overflow sqpoll; do
	echo $m > $root/mode
	(cd $root && find . | cpio -o -H newc --quiet) > /var/tmp/linux-tutor-ch22-$m.cpio
done
rm -rf $root
ls -l $out/uring /var/tmp/linux-tutor-ch22.cpio /var/tmp/linux-tutor-ch22.img | awk "{print \$5, \$NF}"
'
