#!/bin/sh
# 在 Mac 上執行：apps/ch01-lab/layout/lab.sh
# 準備一個只比 B1 多開 CONFIG_SCHEDSTATS 的 build 目錄（只做標頭，不編 kernel），
# 分別用它和 B1 編同一個 module，都載入 B1。
cd "$(dirname "$0")/../../.." || exit 1
exec tools/vm.sh bash -c '
set -e
src=/Volumes/LinuxSrc/linux; b1=$HOME/build/b1; ss=$HOME/build/b1-schedstats
if [ ! -f $ss/scripts/module.lds ]; then
	mkdir -p $ss; cp $b1/.config $ss/.config
	$src/scripts/config --file $ss/.config -e SCHEDSTATS
	make -s -C $src O=$ss olddefconfig
	make -s -C $src O=$ss -j$(nproc) modules_prepare
fi
echo "設定的差異："; diff $b1/.config $ss/.config || true
t=$(mktemp -d); trap "rm -rf $t" EXIT
for v in b1 b1-schedstats; do
	mkdir $t/$v; cp apps/ch01-lab/layout/layout.c apps/ch01-lab/layout/Makefile $t/$v/
	make -s -C $src O=$HOME/build/$v M=$t/$v KBUILD_MODPOST_WARN=1 modules >$t/$v.log 2>&1 || { cat $t/$v.log; exit 1; }
	mv $t/$v/layout.ko $t/$v.ko
	echo "$v: $(modinfo -F vermagic $t/$v.ko)"
done
cat >$t/test <<"T"
#!/bin/sh
dmesg -n 1
for v in b1 b1-schedstats; do
	echo "== 用 $v 編的 module"; dmesg -c >/dev/null
	insmod /$v.ko; echo "insmod rc=$?"; rmmod layout
	dmesg | sed "s/^\[[^]]*\] //" | grep -E "ch01|Comm:|magic"
done
T
MODS="$t/b1.ko $t/b1-schedstats.ko" TEST=$t/test timeout 200 tools/qemu.sh b1 </dev/null | tr -d "\r" | sed -n "/boot ok/,\$p"
'
