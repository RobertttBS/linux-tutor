#!/bin/sh
# initramfs 裡執行。/scenario 決定跑哪一個案例。
s=$(cat /scenario)
dmesg -n 7
D=/sys/kernel/debug
mount -t debugfs none $D
T=/sys/kernel/tracing
mount -t tracefs none $T 2>/dev/null
say() { echo "== $*"; }
locks() { grep debug_locks /proc/lockdep_stats 2>/dev/null; }

case $s in
oops)
	insmod /tally.ko
	C=$D/tally/cmd
	for op in "add rx" "add tx" "hit rx" "hit rx" "hit tx"; do echo "$op" > $C; done
	say "show"; cat $D/tally/show
	say "reset rx"; echo "reset rx" > $C
	say "show again"; cat $D/tally/show; say "cat exit=$?"
	say "tainted=$(cat /proc/sys/kernel/tainted)"; locks
	say "next command (10 s limit)"
	(echo "hit tx" > $C; say "hit tx returned") &
	p=$!
	sleep 10
	if [ -d /proc/$p ]; then
		say "pid $p state: $(grep State /proc/$p/status)"
		cat /proc/$p/stack
	fi
	;;
kasan)
	insmod /notes.ko
	N=$D/notes/cmd
	say "add alice (13 bytes of text)"
	echo "add alice meet-at-three" > $N
	say "add bob, open alice"
	echo "add bob buy-milk" > $N
	echo "open alice" > $N
	cat $D/notes/last
	say "del alice, add carol"
	echo "del alice" > $N
	echo "add carol secret-pin-4711" > $N
	say "cat last"
	cat -v $D/notes/last
	say "tainted=$(cat /proc/sys/kernel/tainted)"; locks
	say "KASAN reports: $(dmesg | grep -c 'BUG: KASAN')"
	;;
lockdep)
	insmod /ledger.ko
	L=$D/ledger/cmd
	locks
	say "deposit"; echo deposit > $L
	say "audit"; echo audit > $L
	say "after audit"; locks
	say "reload, rotate"; echo reload > $L; echo rotate > $L
	sleep 2
	say "queue, flush"; echo queue > $L; echo flush > $L
	say "tainted=$(cat /proc/sys/kernel/tainted)"; locks
	say "possible circular reports: $(dmesg | grep -c 'possible circular')"
	if [ ! -e /proc/lockdep_stats ]; then
		say "now run deposit and audit at the same time"
		echo 200 > /sys/module/ledger/parameters/delay_ms
		(echo deposit > $L; say "deposit returned") & a=$!
		(echo audit > $L; say "audit returned") & b=$!
		sleep 5
		for p in $a $b; do
			[ -d /proc/$p ] || continue
			say "pid $p $(grep State /proc/$p/status)"; cat /proc/$p/stack
		done
	fi
	;;
race)
	# 4 個 shell 迴圈同時 queue、flush：測 last_line 在併發下有沒有被釋放兩次
	insmod /ledger.ko; L=$D/ledger/cmd
	for w in 1 2 3 4; do
		(i=0; while [ $i -lt 500 ]; do echo queue > $L; echo flush > $L; i=$((i+1)); done) &
	done
	wait
	say "workers done"
	say "KASAN reports: $(dmesg | grep -c 'BUG: KASAN')"
	say "double-free reports: $(dmesg | grep -c 'KASAN: double-free')"
	say "BUG lines: $(dmesg | grep -c 'BUG:')"
	locks
	;;
ftrace-s0)
	# 長度 0 的同步寫入
	insmod /batch.ko; B=$D/batch/req
	for i in 1 2; do echo "s 0" > $B; done
	cat $D/batch/stats
	;;
lockdep2)
	# 只跑另一組鎖：第一個報告修掉（或沒觸發）之後，第二個錯誤才看得到
	insmod /ledger.ko; L=$D/ledger/cmd
	say "reload, rotate"; echo reload > $L; echo rotate > $L
	say "possible circular reports: $(dmesg | grep -c 'possible circular')"
	;;
atomic)
	# 只跑 queue、flush：lockdep 還開著時，睡眠檢查會多列出手上的鎖
	insmod /ledger.ko; L=$D/ledger/cmd
	echo queue > $L; echo flush > $L
	locks
	;;
oops-lockdep)
	# 先 oops，再跑有鎖順序錯誤的 module：lockdep 還會不會講話？
	insmod /tally.ko; C=$D/tally/cmd
	echo "add rx" > $C; echo "reset rx" > $C
	cat $D/tally/show >/dev/null
	locks
	insmod /ledger.ko; L=$D/ledger/cmd
	echo deposit > $L; echo audit > $L
	say "possible circular reports: $(dmesg | grep -c 'possible circular')"
	;;
ftrace)
	insmod /batch.ko
	B=$D/batch/req
	say "workload: 5 x 'w 64', 3 x 's 64', 2 x 'w 0'"
	for i in 1 2 3 4 5; do echo "w 64" > $B; done
	for i in 1 2 3; do echo "s 64" > $B; done
	for i in 1 2; do echo "w 0" > $B; done
	cat $D/batch/stats
	say "tainted=$(cat /proc/sys/kernel/tainted)"

	say "which batch functions can be traced"
	grep '\[batch\]' $T/available_filter_functions

	say "function_graph: one request of each kind"
	echo ':mod:batch' > $T/set_ftrace_filter
	echo function_graph > $T/current_tracer
	echo 0 > $T/options/funcgraph-duration
	echo "w 64" > $B; echo "s 64" > $B; echo "w 0" > $B
	grep -v '^#' $T/trace
	echo nop > $T/current_tracer; echo > $T/trace

	say "who calls batch_flush"
	echo batch_flush > $T/set_ftrace_filter
	echo function > $T/current_tracer
	echo 1 > $T/options/func_stack_trace
	echo "s 64" > $B
	grep -v '^#' $T/trace
	echo 0 > $T/options/func_stack_trace
	echo nop > $T/current_tracer; echo > $T/trace
	echo > $T/set_ftrace_filter

	say "tracepoints: kmalloc from batch_get, every kfree"
	echo 'call_site.function == batch_get' > $T/events/kmem/kmalloc/filter
	echo 'call_site.function == batch_put' > $T/events/kmem/kfree/filter
	echo 1 > $T/events/kmem/kmalloc/enable
	echo 1 > $T/events/kmem/kfree/enable
	for op in "w 64" "w 0" "s 64" "w 0"; do echo "$op" > $B; done
	grep -v '^#' $T/trace
	echo 0 > $T/events/kmem/enable

	if [ -e $T/kprobe_events ]; then
		say "kprobe: arguments of batch_handle"
		echo > $T/trace
		echo 'p:handle batch:batch_handle op=$arg1:u8 len=$arg2:u32' >> $T/kprobe_events
		echo 'p:flush batch:batch_flush' >> $T/kprobe_events
		echo 1 > $T/events/kprobes/enable
		for op in "w 64" "s 64" "w 0"; do echo "$op" > $B; done
		grep -v '^#' $T/trace
		echo 0 > $T/events/kprobes/enable
		echo > $T/kprobe_events
	fi
	cat $D/batch/stats
	if [ -e $D/kmemleak ]; then
		say "kmemleak"
		for i in 1 2 3 4; do sleep 6; echo scan > $D/kmemleak; say "scan $i suspects: $(grep -c ^unreferenced $D/kmemleak)"; done
		say "suspects: $(grep -c '^unreferenced object' $D/kmemleak)"
		head -n 20 $D/kmemleak
	fi
	;;
esac
