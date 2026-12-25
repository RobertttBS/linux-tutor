#!/bin/sh
# 在 Mac 上執行：apps/ch18-lab/lab.sh  （編 module、用 B3 開機、跑 skb.sh、刪掉 .ko）
cd "$(dirname "$0")/../.." || exit 1
tools/module.sh apps/ch18-lab b3 || exit 1
tools/vm.sh env MODS=apps/ch18-lab/skbdemo.ko TEST=apps/ch18-lab/skb.sh tools/qemu.sh b3 </dev/null
rm -f apps/ch18-lab/*.ko
