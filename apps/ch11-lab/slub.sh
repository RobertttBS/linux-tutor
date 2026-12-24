#!/bin/sh
# lab：只跑 slub 這個 mode，方便比較不同開機參數。
dmesg -n 1
insmod /mm11.ko mode=slub || exit
dmesg | sed -n 's/^\[[^]]*\] //;/^ch11/p'
cd /sys/kernel/slab/ch11_obj
for f in object_size slab_size objs_per_slab order sheaf_capacity; do echo "$f: $(cat $f)"; done
cd /; rmmod mm11
