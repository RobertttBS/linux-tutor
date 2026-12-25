#!/bin/sh
# 在 VM 裡執行：tools/vm.sh apps/ch12-lab/gdb.sh
# 開 QEMU 跑 `vm rmap`，同時用 GDB 在 try_to_unmap_one() 上看每個映射。
cd "$(dirname "$0")/../.." || exit 1
tmp=$(mktemp -d); port=$((30000 + $$ % 10000))
gcc -static -O1 -pthread -w -o "$tmp/vm" apps/ch12-lab/vm.c || exit 1
printf '#!/bin/sh\ndmesg -n 1\n/vm rmap\n' >"$tmp/run"
truncate -s 128M "$tmp/swap.img"
MODS="$tmp/vm" TEST="$tmp/run" tools/qemu.sh b1 -S -gdb tcp:127.0.0.1:$port \
  -drive file="$tmp/swap.img",format=raw,if=none,id=sw -device virtio-blk-device,drive=sw </dev/null >"$tmp/qemu.log" 2>&1 & q=$!
sleep 2
timeout 150 gdb -batch -ex 'set pagination off' -ex "target remote 127.0.0.1:$port" -x apps/ch12-lab/rmap.gdb "$HOME/build/b1/vmlinux" 2>&1 | grep -E '^ch12|rror'
kill $q; rm -rf "$tmp"
