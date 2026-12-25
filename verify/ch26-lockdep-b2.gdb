# build: b2
# qemu: -initrd /var/tmp/linux-tutor-ch26-lockdep-b2.cpio
# 案例三：lockdep 回報的兩把鎖、只回報一次，睡眠檢查在 lockdep 關掉後仍然有效
set print address off
set $circ = 0
set $sleep = 0
break print_circular_bug
commands
  silent
  set $circ = $circ + 1
  printf "ch26 circular: acquiring=%s holding=%s debug_locks=%d\n", check_src->instance->name, check_tgt->instance->name, debug_locks
  continue
end
break add_taint if $x0 == 9
commands
  silent
  set $sleep = $sleep + 1
  printf "ch26 add_taint(TAINT_WARN): preempt_count=%d debug_locks=%d\n", ((struct task_struct *)$SP_EL0)->thread_info.preempt.count, debug_locks
  continue
end
tbreak kernel_power_off
continue
printf "ch26 circular_reports=%d warn_taints=%d\n", $circ, $sleep
printf "ch26 end: debug_locks=%d taint_W=%d\n", debug_locks, (tainted_mask >> 9) & 1
