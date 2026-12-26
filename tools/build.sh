#!/bin/sh
# 在 Mac 上執行：tools/build.sh [build ID，預設 b1]
# 輸出放在 VM 的 ~/build/<id>，.config 複製回 builds/<id>/.config。原始碼只讀。
cd "$(dirname "$0")/.." || exit 1
vm=${LT_VM:-linux-tutor}
id=${1:-b1}; [ -f kernel/$id.config ] || { echo "沒有 kernel/$id.config"; exit 1; }
tools/vm.sh || exit 1
mkdir -p builds/$id
limactl shell --workdir / "$vm" bash -s "$id" "$(cat kernel/$id.config)" <<'VM' || exit 1
set -eo pipefail
src=/Volumes/LinuxSrc/linux; out=$HOME/build/$1
mkdir -p "$out"; printf '%s\n' "$2" > "$out/fragment.config"
cd "$src"
make -s O="$out" defconfig
KCONFIG_CONFIG="$out/.config" scripts/kconfig/merge_config.sh -m -O "$out" "$out/.config" "$out/fragment.config" >/dev/null
make -s O="$out" olddefconfig
make -s O="$out" -j"$(nproc)" Image scripts_gdb 2>&1 | tail -30
test -s "$out/arch/arm64/boot/Image" && test -s "$out/vmlinux"
VM
limactl copy "$vm":build/$id/.config builds/$id/.config && echo "built $id"
