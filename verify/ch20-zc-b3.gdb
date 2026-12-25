# build: b3
# qemu: -netdev user,id=n0 -device virtio-net-pci,netdev=n0,romfile=,disable-legacy=on,iommu_platform=on -initrd /var/tmp/linux-tutor-ch20-zc.cpio
# 先跑 apps/ch20-lab/build.sh。virtio 走 DMA API 時，zero-copy bind 停在哪裡。
set print address off
tbreak xp_assign_dev
continue
printf "ch20 flags=0x%x (XDP_ZEROCOPY=0x4) xdp_features=0x%x\n", flags, netdev->xdp_features
tbreak virtqueue_map_single_attrs
continue
printf "ch20 map_single use_map_api=%d ptr 在 kernel image 裡=%d\n", ((struct vring_virtqueue *)((char *)_vq - (long)&((struct vring_virtqueue *)0)->vq))->use_map_api, (char *)ptr >= _text && (char *)ptr < _end
output/a ptr
echo \n
finish
printf "ch20 回傳 dma_addr=0x%llx (DMA_MAPPING_ERROR=~0)\n", $
