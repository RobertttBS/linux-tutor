#!/bin/sh
insmod /stk.ko
dmesg | grep ch04
rmmod stk
# atomic=1：關掉搶佔後睡覺
insmod /stk.ko atomic=1
dmesg | grep -A3 "scheduling while atomic" | head -4
rmmod stk
# 加參數 overflow=1：故意把 kernel stack 用爆，kernel 會 panic
insmod /stk.ko overflow=1
