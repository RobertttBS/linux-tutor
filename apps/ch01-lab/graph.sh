#!/bin/sh
# 在 QEMU 裡執行：用 function_graph tracer 看一次 read() 實際呼叫了哪些函式。
mount -t tracefs none /sys/kernel/tracing
cd /sys/kernel/tracing
echo 0 > tracing_on
echo vfs_read > set_graph_function
echo $$ > set_ftrace_pid
echo function_graph > current_tracer
echo 1 > tracing_on
read -r line < /proc/version
echo 0 > tracing_on
grep -E "vfs_read|_read_iter|version_proc|seq_read|seq_printf" trace | head -20
