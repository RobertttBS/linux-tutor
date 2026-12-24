#!/bin/sh
# 在 Mac 上執行：apps/ch10-lab/pcpu.sh
# 開 B1、跑 busy.sh，用 GDB 抓一次「中斷落在 PCPU GPR 臨界區裡」。
cd "$(dirname "$0")/../.." || exit 1
exec tools/vm.sh bash -c '
port=$((21000 + $$ % 1000))
TEST=apps/ch10-lab/busy.sh tools/qemu.sh b1 -S -gdb tcp:127.0.0.1:$port </dev/null >/tmp/ch10-pcpu.qemu 2>&1 & q=$!
sleep 2
timeout 150 gdb -batch -ex "set pagination off" -ex "target remote 127.0.0.1:$port" -x apps/ch10-lab/pcpu.gdb "$HOME/build/b1/vmlinux" 2>/dev/null | grep -v "^Temporary\|^Thread\|^\[\|^0x0000000040"
kill $q
'
