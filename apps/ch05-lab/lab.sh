#!/bin/sh
# 在 Mac 上執行：apps/ch05-lab/lab.sh
# 在 VM 裡靜態編譯三個程式，用 B1 開機執行 run.sh，然後關機。
cd "$(dirname "$0")/../.." || exit 1
tools/vm.sh sh -c 'mkdir -p /tmp/ch05-lab && for p in ptr sig vdso; do gcc -static -O2 -Wall -o /tmp/ch05-lab/$p apps/ch05-lab/$p.c || exit 1; done' || exit 1
exec tools/vm.sh env MODS="/tmp/ch05-lab/ptr /tmp/ch05-lab/sig /tmp/ch05-lab/vdso" TEST=apps/ch05-lab/run.sh tools/qemu.sh b1
