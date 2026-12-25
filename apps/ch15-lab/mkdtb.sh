#!/bin/sh
# 在 VM 裡執行：mkdtb.sh <build> <輸出.dtb>  —— 取出 virt 的 device tree，接上 tutor.dtsi
set -e
here=$(dirname "$0"); t=$(mktemp -d)
qemu-system-aarch64 -M virt,dumpdtb="$t/virt.dtb" -cpu cortex-a57 -smp 2 -m 1G -nographic >/dev/null 2>&1
dtc -q -I dtb -O dts "$t/virt.dtb" >"$t/virt.dts"
cat "$here/tutor.dtsi" >>"$t/virt.dts"
dtc -q -I dts -O dtb "$t/virt.dts" -o "$2"
rm -rf "$t"
