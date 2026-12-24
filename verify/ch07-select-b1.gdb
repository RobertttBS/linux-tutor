# build: b1
# qemu: -smp 4
# 開完機後的前三次喚醒放置：select_task_rq_fair() 回傳哪顆 CPU
tbreak kernel_execve
continue
set $i = 0
while $i < 3
  tbreak select_task_rq_fair if ($x2 & 8)
  continue
  set $p = (struct task_struct *)$x0
  set $prev = (int)$x1
  set $flags = (int)$x2
  set $this = $_thread - 1
  finish
  set $ret = (int)$
  printf "wake %s: prev=cpu%d waker=cpu%d flags=0x%x -> cpu%d\n", $p->comm, $prev, $this, $flags, $ret
  printf "ch07 chosen cpu is in p->cpus_ptr: %lu\n", ($p->cpus_ptr->bits[0] >> $ret) & 1
  set $i = $i + 1
end
