# build: b3
# 開機時內建的 KUnit suite 怎麼跑：誰呼叫、每個 test case 在哪個 thread 執行
set pagination off
set print thread-events off
set $n = 0
break kunit_run_tests
commands
  silent
  set $t = (struct task_struct *)$SP_EL0
  printf "ch25 run_tests suite=%s by pid=%d comm=%s\n", suite->name, $t->pid, $t->comm
  continue
end
break kunit_generic_run_threadfn_adapter
commands
  silent
  set $n = $n + 1
  set $t = (struct task_struct *)$SP_EL0
  if $n <= 2
    printf "ch25 case thread#%d comm=%s pid_is_1=%d\n", $n, $t->comm, $t->pid == 1
  end
  continue
end
tbreak run_init_process
continue
printf "ch25 threads created before init=%d\n", $n
