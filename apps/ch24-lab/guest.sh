#!/bin/sh
# initramfs 的 /test。/mode 的第一個字決定跑什麼：kvm [情境…] 或 virtio。
set -- $(cat /mode 2>/dev/null)
case ${1:-kvm} in
kvm) shift 2>/dev/null; dmesg | grep -E 'kvm \[1\]: .*mode initialized' ; /kvmlab "$@" ;;
virtio) /vblk ;;
esac
