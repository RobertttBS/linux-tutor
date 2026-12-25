#!/bin/sh
# 在 Mac 上執行：apps/ch20-lab/run.sh <veth|copy|zc|auto|norefill|drops> [iommu]
# 第二個參數給 iommu 時，virtio 網卡開 iommu_platform=on（裝置走 DMA API）。
# 先跑過一次 apps/ch20-lab/build.sh。
cd "$(dirname "$0")/../.." || exit 1
mode=${1:?用法: apps/ch20-lab/run.sh veth|copy|zc|auto|norefill|drops [iommu]}
dev=virtio-net-pci,netdev=n0,romfile=
[ "$2" = iommu ] && dev=$dev,disable-legacy=on,iommu_platform=on
exec tools/vm.sh timeout 200 tools/qemu.sh b3 -netdev user,id=n0 -device "$dev" \
  -initrd /var/tmp/linux-tutor-ch20-$mode.cpio </dev/null
