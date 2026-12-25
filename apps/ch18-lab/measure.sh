#!/bin/sh
# 在 Mac 上執行：apps/ch18-lab/measure.sh rx|tx|steer [skb]
# 用 build B3 開機，加一張 virtio 網卡。10.0.2.100:1234 送 16 MiB 的 0，:1235 收下丟掉。
cd "$(dirname "$0")/../.." || exit 1
[ "$1" = rx ] && { tools/module.sh apps/ch18-lab b3 >/dev/null || exit 1; KO=apps/ch18-lab/grostat.ko; }
tools/vm.sh env KO="$KO" bash -c '
set -e
mkdir -p $HOME/ch18tmp; export TMPDIR=$HOME/ch18tmp   # VM 的 /tmp 是 tmpfs，容易滿
d=$(mktemp -d); gcc -static -O2 -o $d/nettool apps/ch18-lab/nettool.c; cp apps/ch18-lab/common.sh $d/
MODS="$d/nettool $d/common.sh $KO" TEST=apps/ch18-lab/$1.sh timeout 300 tools/qemu.sh b3 \
  -netdev "user,id=n0,guestfwd=tcp:10.0.2.100:1234-cmd:head -c 16777216 /dev/zero,guestfwd=tcp:10.0.2.100:1235-cmd:dd of=/dev/null status=none" \
  -device virtio-net-pci,netdev=n0,romfile= </dev/null
' _ "$1"
rm -f apps/ch18-lab/*.ko
