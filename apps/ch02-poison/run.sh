#!/bin/sh
insmod /poison.ko
dmesg | grep -E "ch02|Unable|pc :|Internal error" 
