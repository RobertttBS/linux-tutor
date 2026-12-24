#!/bin/sh
insmod /stk.ko
dmesg | grep ch04
rmmod stk
# 加參數 overflow=1：故意把 kernel stack 用爆，kernel 會 panic
insmod /stk.ko overflow=1
