#!/bin/sh
# 在 Mac 上執行：apps/ch04-lab/lab.sh
# 在 VM 裡靜態編譯三個程式，用 B1 開機執行 run.sh，然後關機。
cd "$(dirname "$0")/../.." || exit 1
tools/vm.sh sh -c 'mkdir -p /tmp/ch04-lab && for p in task cow fp; do gcc -static -O2 -Wall -pthread -o /tmp/ch04-lab/$p apps/ch04-lab/$p.c || exit 1; done' || exit 1
exec tools/vm.sh env MODS="/tmp/ch04-lab/task /tmp/ch04-lab/cow /tmp/ch04-lab/fp" TEST=apps/ch04-lab/run.sh tools/qemu.sh b1
