#!/bin/sh
# 先 exec shell 再從裡面寫自己的 uid_map。lab.sh 把它放成 /test。
dmesg -n 1
chmod 755 / /in.sh	# 映像的根目錄是 0700，新 user namespace 裡的行程會進不去
mkdir -p /etc; echo "u:x:1000:1000::/:/bin/sh" > /etc/passwd
echo "== A. root 執行 unshare -U sh"; unshare -U sh /in.sh 0
echo "== B. uid 1000 執行 unshare -U sh"; su u -c "unshare -U sh /in.sh 1000"
echo "== C. 對照：由外面的 root 替它寫"
unshare -U sh -c 'sleep 2; echo "寫好之後 uid=$(id -u)"' & p=$!
sleep 1; echo "0 0 1" > /proc/$p/uid_map; echo "從外面寫 rc=$?"; wait
