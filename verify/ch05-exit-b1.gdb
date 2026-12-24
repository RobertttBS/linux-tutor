# build: b1
hbreak exit_to_user_mode_loop
continue
printf "ch05 exit work: ti_work=0x%lx comm=%s\n", $x1, ((struct task_struct *)$SP_EL0)->comm
continue
printf "ch05 exit work: ti_work=0x%lx comm=%s\n", $x1, ((struct task_struct *)$SP_EL0)->comm
