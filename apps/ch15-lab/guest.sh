#!/bin/sh
# 在 QEMU 裡執行（lab.sh 把它放成 /test，情境名稱寫在 /scenario）
dmesg -n 1
mount -t debugfs none /sys/kernel/debug
D=/sys/bus/platform/devices
show() {
  for d in tutor-sup tutor-con; do
    if [ -e $D/$d/driver ]; then b=bound; else b=unbound; fi
    w=$(cat $D/$d/waiting_for_supplier 2>/dev/null || echo -)
    echo "state $d $b waiting_for_supplier=$w"
  done
  for l in /sys/class/devlink/*tutor*; do
    [ -e "$l" ] && echo "state devlink $(basename $l) status=$(cat $l/status)"
  done
  echo "state devices_deferred: $(grep tutor /sys/kernel/debug/devices_deferred | tr '\t\n' '  ')"
}
log() { echo "---- $*"; dmesg | grep -E 'ch15|tutor|deferred probe' | sed 's/^\[[^]]*\] //'; dmesg -c >/dev/null; }
run() { echo "\$ $*"; "$@" 2>&1; log "dmesg"; show; }
dmesg -c >/dev/null
case "$(cat /scenario)" in
order)
  run insmod /con.ko
  run insmod /sup.ko
  echo tutor-sup > /sys/bus/platform/drivers/tutor-sup/unbind; echo '$ echo tutor-sup > .../tutor-sup/unbind'; log dmesg; show
  echo tutor-sup > /sys/bus/platform/drivers/tutor-sup/bind; echo '$ echo tutor-sup > .../tutor-sup/bind'; sleep 1; log dmesg; show
  ;;
match)
  echo '$ cat /sys/bus/platform/devices/tutor-con/uevent'; cat $D/tutor-con/uevent
  echo "$ tr '\\0' '\\n' </con.ko | grep ^alias="; tr '\0' '\n' </con.ko | grep '^alias='
  run insmod /con.ko
  ;;
sysfs)
  insmod /sup.ko; dmesg -c >/dev/null
  echo '$ cat .../tutor-sup/slow &  (0.5 秒後) echo tutor-sup > .../tutor-sup/unbind'
  cat $D/tutor-sup/slow >/tmp.out 2>&1 &
  sleep 0.5
  echo tutor-sup > /sys/bus/platform/drivers/tutor-sup/unbind
  wait
  log dmesg
  echo "state cat 讀到：$(cat /tmp.out)"
  ;;
tree)
  r() { echo "\$ $*"; "$@" 2>&1; }
  r readlink $D/tutor-sup
  r ls /sys/devices/platform/tutor-sup
  insmod /sup.ko
  echo '---- insmod sup 之後'
  r ls /sys/devices/platform/tutor-sup
  r readlink /sys/devices/platform/tutor-sup/driver
  r readlink /sys/devices/platform/tutor-sup/subsystem
  r cat /sys/devices/platform/tutor-sup/slow
  ;;
fail)
  run insmod /sup.ko
  run insmod /con.ko fail=2
  ;;
off)
  run insmod /con.ko
  run insmod /sup.ko
  ;;
rebind)
  P=/sys/bus/platform/drivers
  w() { echo "\$ echo $1 > $2"; echo $1 > $P/$2; echo "rc=$?"; sleep 1; log dmesg; show; }
  run insmod /sup.ko
  run insmod /con.ko
  w tutor-con tutor-con/unbind
  w tutor-sup tutor-sup/unbind
  w tutor-con tutor-con/bind
  w tutor-sup tutor-sup/bind
  w tutor-con tutor-con/bind
  ;;
timeout)
  show
  sleep 15
  echo "---- 等了 15 秒"; dmesg | grep -E 'tutor|deferred probe' | sed 's/^\[[^]]*\] //'; dmesg -c >/dev/null
  show
  run insmod /con.ko
  run insmod /sup.ko
  ;;
life)
  run insmod /life.ko
  ;;
proxy)
  K=/sys/devices/platform/gpio-keys
  r() { echo "\$ $*"; "$@" 2>&1; }
  r ls /sys/class/devlink
  r readlink $K/driver
  echo '$ echo 9030000.pl061 > /sys/bus/amba/drivers/pl061_gpio/unbind'
  echo 9030000.pl061 > /sys/bus/amba/drivers/pl061_gpio/unbind; echo "rc=$?"
  r readlink /sys/bus/amba/devices/9030000.pl061/driver
  r readlink $K/driver
  ;;
uaf)
  insmod /uaf.ko
  dmesg | sed 's/^\[[^]]*\] //' | sed -n '/ch15 uaf unregister/,/ch15 uaf done/p' | sed '/^The buggy address belongs to/,/^Memory state/d' | grep -v '^ ffff\|^>ffff\|\^$' | head -100
  ;;
uaf-fixed)
  insmod /uaf.ko fixed=1; dmesg | grep -E 'ch15|BUG:' | sed 's/^\[[^]]*\] //'
  ;;
esac
