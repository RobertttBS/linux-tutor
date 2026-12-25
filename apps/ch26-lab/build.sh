#!/bin/sh
# 在 Mac 上執行：apps/ch26-lab/build.sh
# 在 VM 裡把四個案例的 module 編給 B1、B2、B3（原版和 FIX=y 版），
# 再做出各情境的 initramfs：/var/tmp/linux-tutor-ch26-<情境>-<build>.cpio
# .ko 放在 VM 的 ~/build/ch26-lab/<build>/{bug,fix}/，給 faddr2line 和 GDB 用。
cd "$(dirname "$0")/../.." || exit 1
run=tools/vm.sh; [ -z "$IN_VM" ] || run=env
exec $run bash -c '
set -e
src=/Volumes/LinuxSrc/linux; out=$HOME/build/ch26-lab
for id in b1 b2 b3; do
  kb=$HOME/build/$id
  [ -f $kb/scripts/module.lds ] || make -s -C $src O=$kb -j$(nproc) modules_prepare
  for c in oops kasan lockdep ftrace; do
    for v in bug fix; do
      d=$out/$id/$v/$c; rm -rf $d; mkdir -p $d
      cp apps/ch26-$c/Makefile apps/ch26-$c/*.c $d/
      fix=; [ $v = fix ] && fix=FIX=y
      make -C $kb M=$d KBUILD_MODPOST_WARN=1 $fix modules >$d/make.log 2>&1 || { tail -20 $d/make.log; exit 1; }
      cp $d/*.ko $out/$id/$v/
    done
  done
  d=$out/$id/naive/lockdep; rm -rf $d; mkdir -p $d
  cp apps/ch26-lockdep/Makefile apps/ch26-lockdep/*.c $d/
  make -C $kb M=$d KBUILD_MODPOST_WARN=1 FIX=y NAIVE=y modules >$d/make.log 2>&1 || { tail -20 $d/make.log; exit 1; }
  cp $d/*.ko $out/$id/naive/
done
img() { # <情境> <build> <bug|fix|naive>
  root=$(mktemp -d); mkdir -p $root/bin $root/proc $root/sys $root/dev
  cp /usr/bin/busybox $root/bin/; ln -s busybox $root/bin/sh
  cp apps/init $root/init; chmod +x $root/init
  cp $out/$2/$3/*.ko $root/
  if [ $1 != shell ]; then
    cp apps/ch26-lab/guest.sh $root/test; chmod +x $root/test; echo $1 > $root/scenario
  fi
  name=$1-$2; [ $3 = bug ] || name=$1-$3-$2
  (cd $root && find . | cpio -o -H newc --quiet) > /var/tmp/linux-tutor-ch26-$name.cpio
  rm -rf $root
}
for s in oops kasan lockdep; do img $s b1 bug; img $s b2 bug; img $s b2 fix; done
img oops-lockdep b2 bug
img lockdep2 b2 bug
img atomic b2 bug
img ftrace b2 bug; img ftrace b2 fix; img ftrace b3 bug
img race b2 fix; img race b2 naive
img ftrace-s0 b2 bug; img ftrace-s0 b2 fix
img shell b2 bug
ls /var/tmp/linux-tutor-ch26-*.cpio | wc -l
'
