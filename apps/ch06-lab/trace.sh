#!/bin/sh
# 在 Mac 上執行：apps/ch06-lab/trace.sh
# 開機跑 trio（nice 0、5、-5），用 GDB 記下 40 次連續挑選，寫到 apps/ch06-lab/pick.json。
cd "$(dirname "$0")/../.." || exit 1
tools/vm.sh sh -c 'mkdir -p /tmp/ch06-lab && gcc -static -O2 -Wall -o /tmp/ch06-lab/trio apps/ch06-lab/trio.c || exit 1
TEST=/tmp/ch06-lab/trio tools/qemu.sh b1 -S -gdb tcp:127.0.0.1:19606 </dev/null >/tmp/ch06-lab/qemu.log 2>&1 & q=$!
sleep 2
timeout 600 gdb -batch -ex "target remote 127.0.0.1:19606" -x apps/ch06-lab/pick.gdb "$HOME/build/b1/vmlinux" 2>&1 | grep -E "ch06|rror"
kill $q 2>/dev/null
cp /tmp/ch06-pick.json apps/ch06-lab/pick.json'
