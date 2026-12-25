#!/bin/sh
# initramfs 裡執行：同一個函式入口，在開關 function tracer 前後各讀一次。
mount -t tracefs none /sys/kernel/tracing
T=/sys/kernel/tracing
S=/sys/module/patch/parameters/show
insmod /patch.ko
echo "ch17 == tracer off"; cat $S
echo patch_target > $T/set_ftrace_filter
echo function > $T/current_tracer
echo "ch17 == tracer on"; cat $S
grep patch_target $T/enabled_functions
grep 'patch_target <-' $T/trace | head -3
echo nop > $T/current_tracer
echo "ch17 == tracer off again"; cat $S
echo "ch17 == tracepoint"
ls $T/events/sched | head -5
echo 1 > $T/events/sched/sched_process_fork/enable
ls / > /dev/null
grep sched_process_fork $T/trace | head -2
echo 0 > $T/events/sched/sched_process_fork/enable
echo > $T/trace
echo "ch17 == function_graph"
echo > $T/set_ftrace_filter
echo function_graph > $T/current_tracer
echo __arm64_sys_openat > $T/set_graph_function
echo > $T/trace
cat /init > /dev/null
echo 0 > $T/tracing_on
grep -v '^#' $T/trace | head -40
echo nop > $T/current_tracer
echo 1 > $T/tracing_on
echo "ch17 == stats"
echo "available: $(wc -l < $T/available_filter_functions)"
