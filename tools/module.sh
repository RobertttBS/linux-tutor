#!/bin/sh
# 在 Mac 上執行：tools/module.sh <apps/子目錄> [build ID，預設 b1]
# 子目錄放 Makefile（obj-m := xxx.o）和原始碼。在 VM 裡編成 .ko，複製回同一個子目錄。
# 開機時帶進去：tools/vm.sh env MODS="apps/x/x.ko" TEST=apps/x/run.sh tools/qemu.sh b1
cd "$(dirname "$0")/.." || exit 1
dir=${1:?用法: tools/module.sh apps/子目錄 [build ID]}; id=${2:-b1}
exec tools/vm.sh bash -c '
set -e
out=$HOME/build/$2; src=/Volumes/LinuxSrc/linux; tmp=$(mktemp -d)
cp -r "$1"/. "$tmp"/; rm -f "$tmp"/*.ko
[ -f "$out/scripts/module.lds" ] || make -s -C "$src" O="$out" -j"$(nproc)" modules_prepare
make -C "$src" O="$out" M="$tmp" KBUILD_MODPOST_WARN=1 -j"$(nproc)" modules 2>&1 | tail -20
ls "$tmp"/*.ko >/dev/null
for k in "$tmp"/*.ko; do cp "$k" "$1"/ 2>/dev/null || echo "KO=$k"; done
' _ "$dir" "$id"
