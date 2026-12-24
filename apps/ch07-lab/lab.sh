#!/bin/sh
# 在 Mac 上執行：apps/ch07-lab/lab.sh [額外的 QEMU 參數…]
# 在 VM 裡靜態編譯三個程式，用 B1 開 4 顆 CPU 執行 run.sh，然後關機。
cd "$(dirname "$0")/../.." || exit 1
tools/vm.sh sh -c 'mkdir -p /tmp/ch07-lab && for p in wake duty spread; do gcc -static -O2 -Wall -o /tmp/ch07-lab/$p apps/ch07-lab/$p.c || exit 1; done' || exit 1
exec tools/vm.sh env SMP=4 MODS="/tmp/ch07-lab/wake /tmp/ch07-lab/duty /tmp/ch07-lab/spread" TEST=apps/ch07-lab/run.sh tools/qemu.sh b1 "$@"
