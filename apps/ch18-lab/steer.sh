#!/bin/sh
# loopback 走 per-CPU backlog；RPS 把 eth0 的協定處理搬到別的 CPU。
. /common.sh
echo "--- loopback"
echo function > $T/current_tracer 2>/dev/null
echo 'netif_rx_internal __netif_rx enqueue_to_backlog process_backlog loopback_xmit __netif_receive_skb' > $T/set_ftrace_filter
echo > $T/trace; echo 1 > $T/tracing_on
ping -c 1 127.0.0.1 >/dev/null
echo 0 > $T/tracing_on
grep -v '^#' $T/trace | head -20
echo nop > $T/current_tracer
echo 1 > $T/events/net/netif_receive_skb/enable
percpu() { awk '/netif_receive_skb:/ && /dev=eth0/ { c[$2]++ } END { for (i in c) printf "cpu%s=%d ", i, c[i]; print "" }' $T/trace; }
irqs() { grep -E 'virtio[0-9]+-input' /proc/interrupts; }
for mask in 0 2; do
	echo $mask > /sys/class/net/eth0/queues/rx-0/rps_cpus
	echo "--- rps_cpus=$mask"
	irqs
	echo 16384 > $T/buffer_size_kb; echo > $T/trace; echo 1 > $T/tracing_on
	nc 10.0.2.100 1234 </dev/null | wc -c
	echo 0 > $T/tracing_on
	irqs
	percpu
	cat /proc/net/softnet_stat
done
grep NET_RX /proc/softirqs
