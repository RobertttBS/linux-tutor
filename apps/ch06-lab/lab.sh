#!/bin/sh
# 在 Mac 上執行：apps/ch06-lab/lab.sh
# 在 VM 裡靜態編譯三個程式，用 B1 開機執行 run.sh，然後關機。
cd "$(dirname "$0")/../.." || exit 1
tools/vm.sh sh -c 'mkdir -p /tmp/ch06-lab && for p in trio starve group; do gcc -static -O2 -Wall -o /tmp/ch06-lab/$p apps/ch06-lab/$p.c || exit 1; done' || exit 1
exec tools/vm.sh env MODS="/tmp/ch06-lab/trio /tmp/ch06-lab/starve /tmp/ch06-lab/group" TEST=apps/ch06-lab/run.sh tools/qemu.sh b1
