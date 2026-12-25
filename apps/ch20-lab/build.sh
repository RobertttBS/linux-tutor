#!/bin/sh
# 在 Mac 上執行：apps/ch20-lab/build.sh
# 在 VM 裡編 BPF 物件和兩個靜態程式，輸出到 VM 的 ~/build/ch20-lab，
# 再做出各實驗用的 initramfs：/var/tmp/linux-tutor-ch20-<模式>.cpio
# VM 缺工具時：sudo apt-get install -y clang libbpf-dev libelf-dev zlib1g-dev libzstd-dev
cd "$(dirname "$0")/../.." || exit 1
run=tools/vm.sh; [ -z "$IN_VM" ] || run=env
exec $run bash -c '
set -e
src=apps/ch20-lab; out=$HOME/build/ch20-lab; mkdir -p $out
clang -g -O2 -target bpf -I/usr/include/$(uname -m)-linux-gnu -c $src/xdp.bpf.c -o $out/xdp.bpf.o
/usr/sbin/bpftool gen skeleton $out/xdp.bpf.o name xdp_bpf > $out/xdp.skel.h
for p in vethlab xsklab; do
  gcc -static -O2 -Wall -I$out $src/$p.c -o $out/$p -lbpf -lelf -lz -lzstd
done
gcc -static -O2 -Wall -o $out/nettool apps/ch18-lab/nettool.c
for m in veth copy zc auto norefill drops; do
  root=$(mktemp -d); mkdir -p $root/bin $root/proc $root/sys $root/dev
  cp /usr/bin/busybox $root/bin/; ln -s busybox $root/bin/sh
  cp apps/init $root/init; cp $src/guest.sh $root/test; cp $out/vethlab $out/xsklab $out/nettool $root/
  echo $m > $root/mode; chmod +x $root/init $root/test
  (cd $root && find . | cpio -o -H newc --quiet) > /var/tmp/linux-tutor-ch20-$m.cpio
  rm -rf $root
done
ls -l $out/vethlab $out/xsklab /var/tmp/linux-tutor-ch20-*.cpio | awk "{print \$5, \$NF}"
'
