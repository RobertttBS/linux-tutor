#!/bin/sh
for m in ch01who ch01fops ch01key; do insmod /$m.ko; done
insmod /ch01fail.ko || echo "ch01 insmod ch01fail exit status=$?"
echo "ch01 ch01fail in /proc/modules: $(grep -c ch01fail /proc/modules)"
# 把 version magic 的版本字串改掉一個字（長度不變），模擬別的版本編出來的 module
rmmod ch01who
sed 's/vermagic=7\.4\.0/vermagic=7.4.9/' /ch01who.ko > /badmagic.ko
insmod /badmagic.ko || echo "ch01 insmod badmagic exit status=$?"
dmesg | grep -E "ch01|version magic|not supported|do_one_initcall|do_init_module|load_module|finit_module|Call trace"
