#!/bin/sh
# 在 Mac 上執行：apps/ch21-lab/build.sh
# 在 VM 裡編 bpftool、libbpf（來自同一棵 v7.4 原始碼）、BPF 物件和靜態的載入器，
# 輸出到 VM 的 ~/build/ch21-lab，再做出 /var/tmp/linux-tutor-ch21[-項目].cpio。
# VM 缺工具時：sudo apt-get install -y clang libbpf-dev libelf-dev zlib1g-dev libzstd-dev libssl-dev libjitterentropy3-dev
cd "$(dirname "$0")/../.." || exit 1
run=tools/vm.sh; [ -z "$IN_VM" ] || run=env
exec $run bash -c '
set -e
src=$PWD/apps/ch21-lab; out=$HOME/build/ch21-lab; ksrc=/Volumes/LinuxSrc/linux
mkdir -p $out/bpftool
make -s -j8 -C $ksrc/tools/bpf/bpftool OUTPUT=$out/bpftool/ EXTRA_LDFLAGS=-static \
     CRYPTO_LIBS="-lcrypto -ljitterentropy -lz -lzstd" >$out/bpftool.log 2>&1 || { tail -20 $out/bpftool.log; exit 1; }
bt=$out/bpftool/bpftool; inc=$out/bpftool/libbpf/include
$bt btf dump file $HOME/build/b3/vmlinux format c > $out/vmlinux.h
cflags="-Wno-missing-declarations -g -O2 -target bpf -mcpu=v3 -I$out -I$inc -I/usr/include/$(uname -m)-linux-gnu -D__TARGET_ARCH_arm64"
for p in verif loop ref core rb; do clang $cflags -c $src/$p.bpf.c -o $out/$p.bpf.o; done
clang $cflags -mllvm -bpf-stack-size=1024 -c $src/stack.bpf.c -o $out/stack.bpf.o
clang $cflags -DBOUND=1000000 -c $src/loop.bpf.c -o $out/loopbig.bpf.o
gcc -static -O2 -Wall -I$inc $src/lab.c -o $out/lab $out/bpftool/libbpf/libbpf.a -lelf -lz -lzstd
root=$(mktemp -d); mkdir -p $root/bin $root/proc $root/sys $root/dev
cp /usr/bin/busybox $root/bin/; ln -s busybox $root/bin/sh
cp apps/init $root/init; cp $src/guest.sh $root/test
cp $out/lab $out/*.bpf.o $root/; cp $bt $root/bin/bpftool
chmod +x $root/init $root/test
(cd $root && find . | cpio -o -H newc --quiet) > /var/tmp/linux-tutor-ch21.cpio
# GDB 量測（verify/ch21-*.gdb）用的映像：開機後只跑一個項目
for m in okv jit maps life linear; do
	echo $m > $root/mode
	(cd $root && find . | cpio -o -H newc --quiet) > /var/tmp/linux-tutor-ch21-$m.cpio
done
rm -rf $root
ls -l $out/*.bpf.o $out/lab /var/tmp/linux-tutor-ch21.cpio | awk "{print \$5, \$NF}"
'
