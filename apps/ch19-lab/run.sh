#!/bin/sh
# guest 裡執行的腳本。改下面三行就能換實驗。
CCS="reno cubic bbr"   # 要比較的擁塞控制
DELAY=20               # lo 單向延遲（ms）
LOSSES="0 1"           # 丟包率（%）

mount -t debugfs none /sys/kernel/debug 2>/dev/null
/tcplab lo 1500
echo 1 > /proc/sys/net/ipv4/tcp_no_metrics_save   # 不讓上一條連線的 ssthresh 影響下一條
echo "== bulk transfer, no netem"
/tcplab xfer cubic 16
for loss in $LOSSES; do
	/tcplab netem $DELAY $loss
	for cc in $CCS; do
		echo "== delay=${DELAY}ms loss=${loss}% cc=$cc"
		/tcplab xfer $cc 4
	done
done
echo "== reorder 25%, delay=${DELAY}ms"
/tcplab netem $DELAY 0 25
/tcplab xfer cubic 4
/tcplab netem 0 0
echo "== tcp_mem default: $(cat /proc/sys/net/ipv4/tcp_mem)"
/tcplab mem 64
sleep 2
echo "768 1024 1536" > /proc/sys/net/ipv4/tcp_mem
echo "== tcp_mem small: $(cat /proc/sys/net/ipv4/tcp_mem)"
/tcplab mem 64
