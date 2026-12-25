#!/bin/sh
# 在 Mac 上執行：apps/ch23-lab/build.sh
# 在 VM 裡靜態編譯 box.c，做一顆唯讀 ext4 磁碟（一個 64 MiB 的檔案）和 initramfs：
#   /var/tmp/linux-tutor-ch23.img          測試磁碟
#   /var/tmp/linux-tutor-ch23.cpio         開機後跑全部項目
#   /var/tmp/linux-tutor-ch23-<項目>.cpio  只跑一項（GDB 量測用）
cd "$(dirname "$0")/../.." || exit 1
run=tools/vm.sh; [ -z "$IN_VM" ] || run=env
exec $run bash -c '
set -e
src=$PWD/apps/ch23-lab; out=$HOME/build/ch23-lab
mkdir -p $out/disk
gcc -static -O2 -Wall -Wno-unused-result -Wno-format-truncation $src/box.c -o $out/box
dd if=/dev/urandom of=$out/disk/big bs=1M count=64 status=none
rm -f /var/tmp/linux-tutor-ch23.img
mkfs.ext4 -q -d $out/disk /var/tmp/linux-tutor-ch23.img 96M
root=$(mktemp -d); chmod 755 $root; mkdir -p $root/bin $root/proc $root/sys $root/dev
cp /usr/bin/busybox $root/bin/; ln -s busybox $root/bin/sh
cp apps/init $root/init; cp $src/guest.sh $root/test; cp $out/box $root/
chmod +x $root/init $root/test
(cd $root && find . | cpio -o -H newc --quiet) > /var/tmp/linux-tutor-ch23.cpio
for m in ns pidns prop user cg cpu mem mem-high mem-max rootfs seccomp; do
	echo $m > $root/mode
	(cd $root && find . | cpio -o -H newc --quiet) > /var/tmp/linux-tutor-ch23-$m.cpio
done
rm -rf $root
rm -f $out/disk/big
ls -l $out/box /var/tmp/linux-tutor-ch23.cpio /var/tmp/linux-tutor-ch23.img | awk "{print \$5, \$NF}"
'
