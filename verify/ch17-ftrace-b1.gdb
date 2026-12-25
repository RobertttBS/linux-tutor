# build: b1
# 追蹤沒開時：函式入口的指令、ops 指標、可追蹤函式數、fork tracepoint 的分支點
set print address off
tbreak run_init_process
continue
printf "ch17 kernel_clone +0=%08x +4=%08x +8=%08x\n", *(unsigned int *)kernel_clone, *((unsigned int *)kernel_clone + 1), *((unsigned int *)kernel_clone + 2)
printf "ch17 kernel_clone literal==&ftrace_nop_ops %d\n", *((unsigned long *)kernel_clone - 1) == (unsigned long)&ftrace_nop_ops
printf "ch17 ftrace records=%lu\n", ftrace_update_tot_cnt
set $e = (struct jump_entry *)&__start___jump_table
set $key = (unsigned long)&__tracepoint_sched_process_fork.key
set $n = 0
while $e < (struct jump_entry *)&__stop___jump_table
  if ((unsigned long)&$e->key + ($e->key & ~3L)) == $key
    set $code = (unsigned long)&$e->code + $e->code
    printf "ch17 fork tracepoint site insn=%08x\n", *(unsigned int *)$code
    echo ch17 site: 
    output/a $code
    echo \n
    set $n = $n + 1
  end
  set $e = $e + 1
end
printf "ch17 fork tracepoint sites=%d key.enabled=%d\n", $n, __tracepoint_sched_process_fork.key.enabled.counter
