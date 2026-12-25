#!/bin/sh
# guest 裡的 /test：依 /mode 的內容跑一組實驗
case "$(cat /mode)" in
veth) /vethlab ;;
copy) /xsklab copy ;;
zc) /xsklab zc ;;
auto) /xsklab auto ;;
norefill) /xsklab copy norefill ;;
drops)	# 同 norefill，另外看 tracepoint 和網卡計數器
	mount -t tracefs none /sys/kernel/tracing
	T=/sys/kernel/tracing
	echo 1 > $T/events/xdp/xdp_redirect_err/enable
	echo "ch20 before: $(/nettool stats eth0 xdp_drops | tr '\n' ' ')"
	/xsklab copy norefill
	echo "ch20 after:  $(/nettool stats eth0 xdp_drops | tr '\n' ' ')"
	echo "ch20 xdp_redirect_err: $(grep -c xdp_redirect_err: $T/trace)"
	grep -o 'err=-[0-9]*' $T/trace | sort | uniq -c
	grep -m2 xdp_redirect_err: $T/trace ;;
esac
