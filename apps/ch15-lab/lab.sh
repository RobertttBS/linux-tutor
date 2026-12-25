#!/bin/sh
# 在 VM 裡執行：tools/vm.sh apps/ch15-lab/lab.sh <情境> [build]
# 情境：tree match order fail off rebind timeout sysfs life proxy uaf uaf-fixed。uaf 用 b2（KASAN）。
# 先編 module：tools/module.sh apps/ch15-lab b1（換 build 要重編）
cd "$(dirname "$0")/../.." || exit 1
s=${1:?情境}; id=${2:-b1}
tmp=$(mktemp -d)
apps/ch15-lab/mkdtb.sh "$id" "$tmp/tutor.dtb" || exit 1
printf '#!/bin/sh\necho %s > /scenario\nexec sh /guest.sh\n' "$s" >"$tmp/run"
# fw_devlink 的情境要靠參數控制；timeout 情境用預設的 10 秒，其他拉長到 300 秒
extra="deferred_probe_timeout=300"
case $s in off|rebind) false ;; esac || extra="$extra fw_devlink=off"
[ "$s" = timeout ] && extra=""
MODS="apps/ch15-lab/sup.ko apps/ch15-lab/con.ko apps/ch15-lab/life.ko apps/ch15-lab/uaf.ko apps/ch15-lab/guest.sh" \
  TEST="$tmp/run" timeout 300 tools/qemu.sh "$id" -dtb "$tmp/tutor.dtb" \
  -append "console=ttyAMA0 nokaslr panic=-1 $extra" </dev/null >"$tmp/log" 2>&1
sed -n '/linux-tutor boot ok/,$p' "$tmp/log" | tr -d '\r' | grep -v 'reboot: Power down'
rm -rf "$tmp"
