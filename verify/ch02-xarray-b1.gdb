# build: b1
hbreak kernel_execve
continue
set $head = (unsigned long)init_pid_ns.idr.idr_rt.xa_head
printf "ch02 idr_base=%u xa_head low bits=%lu\n", init_pid_ns.idr.idr_base, $head & 3
set $node = (struct xa_node *)($head - 2)
printf "ch02 root shift=%d count<64: %d\n", $node->shift, $node->count < 64
set $idx = 1
set $off = ($idx >> $node->shift) & 63
set $e = (unsigned long)$node->slots[$off]
printf "ch02 index 1: offset=%d entry low bits=%lu\n", $off, $e & 3
while ($e & 3) == 2
  set $node = (struct xa_node *)($e - 2)
  set $off = ($idx >> $node->shift) & 63
  set $e = (unsigned long)$node->slots[$off]
end
set $pid = (struct pid *)$e
printf "ch02 index 1 -> struct pid nr=%d, comm of that task: %s\n", $pid->numbers[0].nr, ((struct task_struct *)((char *)$pid->tasks[0].first - (long)&((struct task_struct *)0)->pid_links[0]))->comm
