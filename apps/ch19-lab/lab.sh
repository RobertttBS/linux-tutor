#!/bin/sh
# 在 Mac 上執行：apps/ch19-lab/lab.sh
# 在 VM 編 tcplab（靜態），用 build B3 開機，在 guest 裡跑 run.sh。
cd "$(dirname "$0")/../.." || exit 1
exec tools/vm.sh bash -c '
set -e
d=$(mktemp -d); trap "rm -rf $d" EXIT
gcc -static -O2 -Wall -o $d/tcplab apps/ch19-lab/tcplab.c
MODS="$d/tcplab" TEST=apps/ch19-lab/run.sh timeout 600 tools/qemu.sh b3 </dev/null
'
