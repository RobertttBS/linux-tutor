#!/bin/sh
# 在 VM 裡執行：tools/vm.sh tools/qemu.sh [build ID] [額外的 QEMU 參數…]
# 例：tools/vm.sh tools/qemu.sh b1 -S -gdb tcp::1234     （停在第一條指令等 GDB）
# 離開 QEMU：Ctrl-A 再按 X。SMP=1 可改核心數。
id=${1:-b1}; [ $# -gt 0 ] && shift
cd "$(dirname "$0")/.." || exit 1
root=$(mktemp -d)
mkdir -p "$root/bin" "$root/proc" "$root/sys" "$root/dev"
cp /usr/bin/busybox "$root/bin/"; ln -s busybox "$root/bin/sh"
cp apps/init "$root/init"; [ -n "$TEST" ] && cp "$TEST" "$root/test"
chmod +x "$root/init"; [ -e "$root/test" ] && chmod +x "$root/test"
# MODS="a.ko b.ko"：複製到 initramfs 的根目錄（用 tools/module.sh 編）
for m in $MODS; do cp "$m" "$root/" || exit 1; done
(cd "$root" && find . | cpio -o -H newc --quiet) > "$root.cpio"
# 開成 fd 再刪掉：QEMU 照樣讀得到，/tmp（tmpfs）不會被每次開機的 initramfs 塞滿
exec 3<"$root.cpio"; rm -rf "$root" "$root.cpio"
exec qemu-system-aarch64 -M virt -cpu cortex-a57 -smp "${SMP:-2}" -m 1G -nographic -no-reboot \
  -kernel "$HOME/build/$id/arch/arm64/boot/Image" -initrd /proc/self/fd/3 \
  -append "console=ttyAMA0 nokaslr panic=-1" "$@"
