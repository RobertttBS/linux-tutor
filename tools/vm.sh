#!/bin/sh
# 掛載原始碼磁碟映像並啟動 VM。重開機後先跑一次。用法：tools/vm.sh [--mount | VM 裡要執行的指令…]
# --mount：只掛載原始碼，不啟動 VM。
IMG=$HOME/LinuxStudy/linux-src.sparseimage
[ -d /Volumes/LinuxSrc/linux ] || hdiutil attach "$IMG" >/dev/null || exit 1
[ "${1:-}" != --mount ] || exit 0
[ "$(limactl list linux-tutor --format '{{.Status}}')" = Running ] || limactl start linux-tutor >/dev/null 2>&1 || exit 1
[ $# -eq 0 ] || exec limactl shell --workdir "$(cd "$(dirname "$0")/.." && pwd -P)" linux-tutor "$@"
