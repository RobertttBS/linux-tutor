#!/bin/sh
# 在 Mac 上執行：apps/ch21-lab/run.sh [項目…]
# 項目：verify loop stack ref jit maps core life linked tnum（不給就全部）。先跑過一次 apps/ch21-lab/build.sh。
cd "$(dirname "$0")/../.." || exit 1
exec tools/vm.sh timeout 300 tools/qemu.sh b3 -initrd /var/tmp/linux-tutor-ch21.cpio \
  -append "console=ttyAMA0 nokaslr panic=-1 ch21=$(echo "${*:-all}" | tr ' ' ',')" </dev/null
