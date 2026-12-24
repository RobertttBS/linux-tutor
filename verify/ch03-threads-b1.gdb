# build: b1
set $sec = (long)&secondary_entry - (long)&_text + 0x40200000
define who
  set $t = (struct task_struct *)$SP_EL0
  printf "ch03 %s: comm=%s pid=%d PF_KTHREAD=%d\n", $arg0, $t->comm, $t->pid, ($t->flags & 0x00200000) != 0
end
thbreak rest_init
continue
who "rest_init"
hbreak kernel_clone
continue
printf "ch03 clone#1 flags=0x%llx fn_is_kernel_init=%d kthread=%d\n", args->flags, args->fn == &kernel_init, args->kthread
# 中斷返回時可能再停在同一個呼叫上，所以跳到下一個不同的 fn 為止
while args->fn == &kernel_init
  continue
end
printf "ch03 clone#2 flags=0x%llx fn_is_kthreadd=%d kthread=%d\n", args->flags, args->fn == &kthreadd, args->kthread
delete
thbreak kthreadd
thbreak kernel_init
# 哪一個先被排到不固定，所以先記下來，再依固定順序印
set $n = 0
while $n < 2
  continue
  set $t = (struct task_struct *)$SP_EL0
  if $t->pid == 1
    set $f1 = ($t->flags & 0x00200000) != 0
  else
    set $p2 = $t->pid
    set $f2 = ($t->flags & 0x00200000) != 0
  end
  set $n = $n + 1
end
printf "ch03 kernel_init runs as pid=1 PF_KTHREAD=%d\n", $f1
printf "ch03 kthreadd runs as pid=%d PF_KTHREAD=%d\n", $p2, $f2
hbreak *$sec
continue
printf "ch03 secondary_entry: pc=0x%lx SCTLR.M=%lu EL=%d x0(context)=0x%lx\n", $pc, $SCTLR_EL1 & 1, ($cpsr>>2)&3, $x0
set $idle = *(long *)((long)&secondary_data.task - (long)&_text + 0x40200000)
delete
thbreak secondary_start_kernel
continue
who "secondary_start_kernel"
printf "ch03 current == secondary_data.task from boot CPU: %d\n", (long)$SP_EL0 == $idle
printf "ch03 secondary pc=0x%lx SCTLR.M=%lu TTBR1=0x%lx online_cpus=%u\n", $pc, $SCTLR_EL1 & 1, $TTBR1_EL1, __num_online_cpus.counter
