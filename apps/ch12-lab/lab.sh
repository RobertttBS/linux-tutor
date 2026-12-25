#!/bin/sh
# 在 VM 裡執行：tools/vm.sh apps/ch12-lab/lab.sh
cd "$(dirname "$0")/../.." || exit 1
tmp=$(mktemp -d)
gcc -static -O1 -o "$tmp/lab" apps/ch12-lab/lab.c || exit 1
printf '#!/bin/sh\ndmesg -n 1\n/lab\n' >"$tmp/run"
MODS="$tmp/lab" TEST="$tmp/run" timeout 180 tools/qemu.sh b1 </dev/null 2>&1 | grep '^ch12'
rm -rf "$tmp"
