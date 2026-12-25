#!/bin/sh
# 在 Mac 上執行：apps/ch24-lab/build.sh
# 在 VM 裡靜態編譯，做出 virtio 用的磁碟和 initramfs：
#   /var/tmp/linux-tutor-ch24.cpio         跑 KVM 全部情境
#   /var/tmp/linux-tutor-ch24-<名稱>.cpio  只跑一個情境（GDB 量測用）
#   /var/tmp/linux-tutor-ch24.img          virtio-blk 的磁碟
cd "$(dirname "$0")/../.." || exit 1
run=tools/vm.sh; [ -z "$IN_VM" ] || run=env
exec $run bash -c '
set -e
src=apps/ch24-lab; out=$HOME/build/ch24-lab; mkdir -p $out
gcc -static -O2 -Wall $src/kvmlab.c -o $out/kvmlab
gcc -static -O2 -Wall $src/vblk.c -o $out/vblk
rm -f /var/tmp/linux-tutor-ch24.img; truncate -s 16M /var/tmp/linux-tutor-ch24.img
root=$(mktemp -d); mkdir -p $root/bin $root/proc $root/sys $root/dev
cp /usr/bin/busybox $root/bin/; ln -s busybox $root/bin/sh
cp apps/init $root/init; cp $src/guest.sh $root/test; cp $out/kvmlab $out/vblk $root/
chmod +x $root/init $root/test
pack() { echo "$1" > $root/mode; (cd $root && find . | cpio -o -H newc --quiet) > /var/tmp/linux-tutor-ch24$2.cpio; }
pack kvm ""
for t in mmio fault huge ioevent irqfd timer; do pack "kvm $t" -$t; done
pack virtio -virtio
rm -rf $root
ls -l $out/kvmlab $out/vblk /var/tmp/linux-tutor-ch24*.cpio | awk "{print \$5, \$NF}"
'
