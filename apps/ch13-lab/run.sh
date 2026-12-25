#!/bin/sh
# 在 VM 裡執行：tools/vm.sh apps/ch13-lab/run.sh [build] [測試…]
# 每個測試開一次 QEMU：一顆新的 ext4 磁碟（/dev/vda）和一顆 128 MiB 的 swap（/dev/vdb）。
# virt 機器上 virtio-mmio 的編號順序和命令列相反，所以 swap 那顆寫在前面。
# journey 需要 mm13probe.ko：先在 Mac 上跑 tools/module.sh apps/ch13-lab <build>。
set -e
cd "$(dirname "$0")/../.."
id=b1
case "${1:-}" in b[0-9]) id=$1; shift ;; esac
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
gcc -static -O1 -Wall -o "$tmp/mm13" apps/ch13-lab/mm13.c

mkdir "$tmp/root"
dd if=/dev/urandom of="$tmp/root/big" bs=1M count=256 status=none
dd if=/dev/urandom of="$tmp/root/mid" bs=1M count=80 status=none
dd if=/dev/urandom of="$tmp/root/loop" bs=1M count=56 status=none
dd if=/dev/urandom of="$tmp/root/hot" bs=1M count=16 status=none
dd if=/dev/urandom of="$tmp/root/j" bs=4096 count=1 status=none
truncate -s 768M "$tmp/fs.img"
mkfs.ext4 -q -F -d "$tmp/root" "$tmp/fs.img"

[ $# -gt 0 ] || set -- cache fault wpath dirty throttle memcg global lru refault journey swap oom oomadj oomadj100 goom
for t in "$@"; do
	mem=; mods="$tmp/mm13"; slow=
	[ "$t" = throttle ] && slow=",throttling.bps-write=8388608"	# 寫入限速 8 MiB/s
	case $t in global|goom) mem="-m 256M" ;; esac
	[ "$t" = journey ] && mods="$mods apps/ch13-lab/mm13probe.ko"
	cat >"$tmp/test" <<T
#!/bin/sh
dmesg -n 1
mkdir -p /mnt /sys/kernel/debug
mount -t debugfs none /sys/kernel/debug
mount -t ext4 /dev/vda /mnt
/mm13 $t
T
	cp --sparse=always "$tmp/fs.img" "$tmp/disk.img"
	rm -f "$tmp/swap.img"; truncate -s 128M "$tmp/swap.img"
	echo "== $id $t"
	# shellcheck disable=SC2086
	MODS="$mods" TEST="$tmp/test" timeout 600 tools/qemu.sh "$id" $mem \
		-drive file="$tmp/swap.img",format=raw,if=none,id=d1 -device virtio-blk-device,drive=d1 \
		-drive file="$tmp/disk.img",format=raw,if=none,id=d0$slow -device virtio-blk-device,drive=d0 \
		</dev/null >"$tmp/log" 2>&1 || true
	grep -aE "^mount:|ch13|invoked oom-killer|oom-kill|oom_reaper|Killed process|active_anon:|Node 0 .*free:|^.{15}[0-9]+ total pagecache" "$tmp/log" || tail -30 "$tmp/log"
done
