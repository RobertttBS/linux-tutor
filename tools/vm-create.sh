#!/bin/sh
# 重建 VM。用法：tools/vm-create.sh，之後 tools/build.sh b1、b2、b3。
# 環境變數 LT_VM 可換 VM 名稱（預設 linux-tutor）。
# repo 要放在 ~/Desktop/linux-tutor，否則改 tools/lima.yaml 的掛載路徑。
cd "$(dirname "$0")/.." || exit 1
vm=${LT_VM:-linux-tutor}
tools/vm.sh --mount || exit 1
limactl start --tty=false --name="$vm" tools/lima.yaml || exit 1
limactl shell --workdir / "$vm" sudo sh -c 'apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq \
  build-essential flex bison bc libssl-dev libelf-dev dwarves rsync cpio busybox-static qemu-system-arm gdb \
  herdtools7 clang llvm libbpf-dev zlib1g-dev libzstd-dev libjitterentropy3-dev git-email sparse b4'
