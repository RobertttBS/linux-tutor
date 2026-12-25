#!/bin/sh
# 上傳 8 MiB TCP：qdisc、ndo_start_xmit、完成回收、BQL、queue stop/wake。
. /common.sh
ls /sys/class/net/eth0/queues
echo "qdisc:"; tc qdisc show dev eth0
Q=/sys/class/net/eth0/queues/tx-0/byte_queue_limits
echo "bql limit_before=$(cat $Q/limit)"
echo function > $T/current_tracer
echo 'start_xmit netif_tx_wake_queue virtnet_poll_tx skb_xmit_done' > $T/set_ftrace_filter
echo 16384 > $T/buffer_size_kb
echo 1 > $T/events/net/net_dev_start_xmit/enable
echo > $T/trace; echo 1 > $T/tracing_on
dd if=/dev/zero bs=64k count=128 2>/dev/null | nc 10.0.2.100 1235
echo 0 > $T/tracing_on
for f in start_xmit skb_xmit_done virtnet_poll_tx netif_tx_wake_queue; do
	echo "$f=$(grep -c ": $f <-" $T/trace)"
done
awk '/net_dev_start_xmit:/ && /dev=eth0/ { n++; l = $0; sub(/.* len=/, "", l); l += 0; if (l > max) max = l; g = $0; sub(/.* gso_size=/, "", g); if (g + 0) gso++; s = $0; sub(/.*ip_summed=/, "", s); sum[s + 0]++ }
	END { printf "net_dev_start_xmit=%d max_len=%d gso=%d", n, max, gso; for (i in sum) printf " ip_summed%d=%d", i, sum[i]; print "" }' $T/trace
grep -m 12 -E ': (start_xmit|skb_xmit_done|virtnet_poll_tx|netif_tx_wake_queue) <-' $T/trace
echo "bql limit_after=$(cat $Q/limit) inflight=$(cat $Q/inflight)"
/nettool stats eth0 tx0_
