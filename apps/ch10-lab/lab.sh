#!/bin/sh
# 在 Mac 上執行：apps/ch10-lab/lab.sh [build ID，預設 b1]
# 編譯 rcu10.ko，開 2 顆 CPU 的 VM，跑完 run.sh 後自動關機。
cd "$(dirname "$0")/../.." || exit 1
id=${1:-b1}
tools/module.sh apps/ch10-lab "$id" || exit 1
printf 'exit\n' | tools/vm.sh env MODS=apps/ch10-lab/rcu10.ko TEST=apps/ch10-lab/run.sh tools/qemu.sh "$id"
