#!/bin/sh
# 掛載原始碼磁碟映像並啟動 VM。重開機後先跑一次。用法：tools/vm.sh [VM 裡要執行的指令…]
IMG=$HOME/LinuxStudy/linux-src.sparseimage
[ -d /Volumes/LinuxSrc/linux ] || hdiutil attach "$IMG" >/dev/null || exit 1
[ "$(limactl list linux-tutor --format '{{.Status}}')" = Running ] || limactl start linux-tutor >/dev/null 2>&1 || exit 1
[ $# -eq 0 ] || exec limactl shell --workdir "$(cd "$(dirname "$0")/.." && pwd -P)" linux-tutor "$@"
