# 各實驗腳本共用：設定 eth0、掛 tracefs
ifconfig lo 127.0.0.1 up
ifconfig eth0 10.0.2.15 netmask 255.255.255.0 up
route add default gw 10.0.2.2
mount -t tracefs none /sys/kernel/tracing
T=/sys/kernel/tracing
sleep 1
