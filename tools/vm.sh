#!/bin/sh
# 掛載原始碼磁碟映像並啟動 VM。重開機後先跑一次。用法：tools/vm.sh [--mount | VM 裡要執行的指令…]
# --mount：只掛載原始碼，不啟動 VM。
vm=${LT_VM:-linux-tutor}
IMG=$HOME/LinuxStudy/linux-src.sparseimage
[ -d /Volumes/LinuxSrc/linux ] || hdiutil attach "$IMG" >/dev/null || exit 1
[ "${1:-}" != --mount ] || exit 0
limactl list -q | grep -qx "$vm" || { echo "沒有 VM ${vm}。先跑 tools/vm-create.sh，再跑 tools/build.sh b1、b2、b3。" >&2; exit 1; }
[ "$(limactl list "$vm" --format '{{.Status}}')" = Running ] || limactl start "$vm" >/dev/null 2>&1 || exit 1
[ $# -eq 0 ] || exec limactl shell --workdir "$(cd "$(dirname "$0")/.." && pwd -P)" "$vm" "$@"
