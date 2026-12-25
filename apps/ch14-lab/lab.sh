#!/bin/sh
# 在 VM 裡執行：tools/vm.sh apps/ch14-lab/lab.sh [hw queue 數，預設 1]
# 給 QEMU 一顆 64 MiB 的 virtio 磁碟（暫存檔，跑完刪掉），在 guest 裡跑 guest.sh。
cd "$(dirname "$0")/../.." || exit 1
tmp=$(mktemp -d); truncate -s 64M "$tmp/disk.img"
gcc -static -O1 -w -o "$tmp/onelookup" apps/ch14-lab/onelookup.c || exit 1
MODS="$tmp/onelookup" TEST=apps/ch14-lab/guest.sh SMP=4 timeout 120 tools/qemu.sh b1 \
  -drive file="$tmp/disk.img",format=raw,if=none,id=d0 -device virtio-blk-device,drive=d0,num-queues="${1:-1}" </dev/null >"$tmp/log" 2>&1
tr -d '\r' <"$tmp/log" | grep '^ch14'
rm -rf "$tmp"
