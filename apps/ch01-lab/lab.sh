#!/bin/sh
# 在 Mac 上執行：apps/ch01-lab/lab.sh [QEMU 參數…]
# 編 module、用 B1 開機、載入三個 module、印出結果後關機。
cd "$(dirname "$0")/../.." || exit 1
tools/module.sh apps/ch01-lab b1 >/dev/null || exit 1
exec tools/vm.sh env MODS="apps/ch01-lab/ch01who.ko apps/ch01-lab/ch01fops.ko apps/ch01-lab/ch01key.ko apps/ch01-lab/ch01fail.ko" \
  TEST=apps/ch01-lab/run.sh tools/qemu.sh b1 "$@"
