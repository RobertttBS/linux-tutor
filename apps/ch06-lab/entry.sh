#!/bin/sh
# 在 Mac 上執行：apps/ch06-lab/entry.sh
# 開機跑 trio（nice 0、5、-5），在 pick_eevdf() 入口直接看 curr 和樹，記 40 次挑選。
cd "$(dirname "$0")/../.." || exit 1
tools/vm.sh sh -c 'mkdir -p /tmp/ch06-lab && gcc -static -O2 -Wall -o /tmp/ch06-lab/trio apps/ch06-lab/trio.c || exit 1
TEST=/tmp/ch06-lab/trio tools/qemu.sh b1 -S -gdb tcp:127.0.0.1:19607 </dev/null >/tmp/ch06-lab/qemu.log 2>&1 & q=$!
sleep 2
timeout 600 gdb -batch -ex "target remote 127.0.0.1:19607" -x apps/ch06-lab/entry.gdb "$HOME/build/b1/vmlinux" 2>&1 | grep -E "ch06|rror"
kill $q 2>/dev/null; true'
