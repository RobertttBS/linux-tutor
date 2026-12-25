#!/bin/sh
# 在 Mac 上執行：apps/ch23-lab/uidmap/lab.sh     （用 B3 開機，約 10 秒）
cd "$(dirname "$0")/../../.." || exit 1
tools/vm.sh env MODS=apps/ch23-lab/uidmap/in.sh TEST=apps/ch23-lab/uidmap/guest.sh timeout 100 tools/qemu.sh b3 </dev/null | tr -d '\r' | sed -n '/boot ok/,$p'
