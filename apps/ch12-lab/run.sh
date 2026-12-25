#!/bin/sh
# 在 VM 裡執行：tools/vm.sh apps/ch12-lab/run.sh [測試…]
# 編譯 vm.c，每個測試開一次 QEMU（B1、2 顆 CPU、一顆 128 MiB 的 swap 磁碟）。
set -e
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
gcc -static -O1 -pthread -o "$tmp/vm" apps/ch12-lab/vm.c
[ $# -gt 0 ] || set -- vma fault path segv cow cow-cpu0 swap rmap tlb
for t in "$@"; do
  printf '#!/bin/sh\ndmesg -n 1\n/vm %s\n' "$t" >"$tmp/run"
  truncate -s 128M "$tmp/swap.img"
  echo "== $t"
  MODS="$tmp/vm" TEST="$tmp/run" timeout 180 tools/qemu.sh b1 \
    -drive file="$tmp/swap.img",format=raw,if=none,id=sw -device virtio-blk-device,drive=sw </dev/null 2>&1 | tee "$tmp/log" | grep -E "^ch12" || tail -20 "$tmp/log"
done
rm -rf "$tmp"
