#!/bin/sh
# 下載 16 MiB：中斷幾次、poll 幾次、GRO 併掉多少。
. /common.sh
irq() { awk '/virtio[0-9]+-input/ { s = 0; for (i = 2; i <= NF && $i ~ /^[0-9]+$/; i++) s += $i; print s }' /proc/interrupts; }
pkts() { awk '/eth0:/ { sub(/.*:/, ""); print $2 }' /proc/net/dev; }
run() {
	echo 0 > $T/tracing_on; echo > $T/trace
	echo 16384 > $T/buffer_size_kb
	echo 1 > $T/events/napi/napi_poll/enable
	echo 1 > $T/events/net/netif_receive_skb/enable
	insmod /grostat.ko
	i0=$(irq); p0=$(pkts); echo 1 > $T/tracing_on
	bytes=$(nc 10.0.2.100 1234 </dev/null | wc -c)
	echo 0 > $T/tracing_on; i1=$(irq); p1=$(pkts)
	rmmod grostat; dmesg -c | grep grostat | sed 's/^.*grostat /[grostat] /'
	echo "[$1] bytes=$bytes rx_packets=$((p1 - p0)) rx_irq=$((i1 - i0))"
	awk '/napi_poll:/ && /eth0/ { for (i = 1; i <= NF; i++) if ($i == "work") w = $(i+1);
		n++; s += w; if (w > max) max = w; if (w == 0) z++; else if (w < 8) a++; else if (w < 64) b++; else c++ }
		END { printf "napi_poll=%d work_sum=%d work0=%d work1-7=%d work8-63=%d work64=%d\n", n, s, z, a, b, c }' $T/trace
	sed -n 's/.*napi_poll: napi poll on napi struct \([0-9a-f]*\) for device eth0 work \([0-9]*\) .*/\1 \2/p' $T/trace |
		awk '{ n[$1]++; s[$1] += $2 } END { for (i in n) printf "  napi %s polls=%d work=%d\n", i, n[i], s[i] }' 
	awk '/netif_receive_skb:/ && /dev=eth0/ { sub(/.*len=/, ""); l = $1 + 0; n++; s += l; if (l > 1500) m++; if (l > max) max = l }
		END { printf "netif_receive_skb=%d bytes=%d merged(len>1500)=%d max_len=%d\n", n, s, m, max }' $T/trace
}
grep virtio /proc/interrupts
/nettool rxhash eth0 -
/nettool gro eth0 on; run gro-on
/nettool gro eth0 off; run gro-off
/nettool gro eth0 on
echo "--- threaded"
echo 1 > /sys/class/net/eth0/threaded
ps | grep '\[napi/' | grep -v grep
run threaded
awk '/napi_poll:/ && /eth0/ { print $1 }' $T/trace | sed 's/-[0-9]*$//' | sort | uniq -c
cat /proc/net/softnet_stat
