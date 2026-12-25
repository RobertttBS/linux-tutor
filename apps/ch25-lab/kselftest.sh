#!/bin/sh
# 在 QEMU 裡執行 tools/testing/selftests/core 的兩支測試（執行檔由 MODS= 帶進根目錄）
dmesg -n 1
for t in close_range_test unshare_test; do
	/$t
	echo "== $t exit=$?"
done
echo "== 只跑一個 test case"
/close_range_test -t core_close_range
echo "== exit=$?"
