#!/bin/sh
# VM 開機後在 initramfs 裡跑。用法見 lab.sh；一次跑完各個 mode。
mount -t tracefs none /sys/kernel/tracing 2>/dev/null
T=/sys/kernel/tracing
dmesg -n 1			# 核心訊息只用 dmesg 看，不洗版
ev() { echo "$2" > $T/events/rcu/$1/enable; }
run() {
	echo "== $*"
	dmesg -c >/dev/null
	insmod /rcu10.ko $@ && rmmod rcu10
	dmesg | sed -n 's/^\[[^]]*\] //;/^ch10\|WARNING\|BUG:\|Voluntary\|suspicious\|^Read of\|^Freed by\|rcu10\.c\|^rcu:\|Tasks blocked\|detected stall/p' | head -40
}
run mode=gp
run mode=list
# 一次寬限期的事件（只留 rcu_preempt 這個 flavor 的前幾行）
echo > $T/trace; ev rcu_grace_period 1; ev rcu_quiescent_state_report 1
run mode=gp hold_ms=40
ev rcu_grace_period 0; ev rcu_quiescent_state_report 0
grep -E "rcu_(grace_period|quiescent_state_report): rcu_preempt" $T/trace | head -30
run mode=async
echo > $T/trace; ev rcu_preempt_task 1; ev rcu_unlock_preempted_task 1
run mode=preempt
grep -E "ch10-.*rcu_(preempt_task|unlock_preempted)" $T/trace
ev rcu_preempt_task 0; ev rcu_unlock_preempted_task 0
run mode=srcu
run mode=percpu
run mode=sleep
echo 3 > /sys/module/rcupdate/parameters/rcu_cpu_stall_timeout
run mode=stall hold_ms=5000
run mode=nocs hold_ms=5000
echo 21 > /sys/module/rcupdate/parameters/rcu_cpu_stall_timeout
run mode=nolock
run mode=gp skip_gp=1
