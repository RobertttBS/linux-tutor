#!/bin/sh
# 給 pcpu.sh 用的負載：兩顆 CPU 一直 fork/exec，this_cpu 操作很密
for i in 1 2 3 4; do while :; do /bin/true; cat /proc/meminfo >/dev/null; done & done
sleep 1000
