# build: b1
thbreak do_pre_smp_initcalls
continue
printf "ch03 early=%ld pure=%ld core=%ld postcore=%ld arch=%ld subsys=%ld fs=%ld rootfs=%ld device=%ld late=%ld\n", ((long)&__initcall0_start-(long)&__initcall_start)/4, ((long)&__initcall1_start-(long)&__initcall0_start)/4, ((long)&__initcall2_start-(long)&__initcall1_start)/4, ((long)&__initcall3_start-(long)&__initcall2_start)/4, ((long)&__initcall4_start-(long)&__initcall3_start)/4, ((long)&__initcall5_start-(long)&__initcall4_start)/4, ((long)&__initcallrootfs_start-(long)&__initcall5_start)/4, ((long)&__initcall6_start-(long)&__initcallrootfs_start)/4, ((long)&__initcall7_start-(long)&__initcall6_start)/4, ((long)&__initcall_end-(long)&__initcall7_start)/4
printf "ch03 first early entry=%d (PREL32 offset)\n", *(int*)&__initcall_start
x/i (long)&__initcall_start + *(int*)&__initcall_start
printf "ch03 first early initcall addr=0x%lx\n", (long)&__initcall_start + *(int*)&__initcall_start
thbreak free_initmem
continue
printf "ch03 free_initmem: pid=%d system_state=%d init_size=%ldK\n", ((struct task_struct *)$SP_EL0)->pid, system_state, ((long)&__init_end - (long)&__init_begin)/1024
printf "ch03 __init addresses: start_kernel=%d kernel_init=%d rest_init=%d\n", (char*)&start_kernel >= __init_begin && (char*)&start_kernel < __init_end, (char*)&kernel_init >= __init_begin && (char*)&kernel_init < __init_end, (char*)&rest_init >= __init_begin && (char*)&rest_init < __init_end
hbreak kernel_execve
continue
# usermode helper 也會呼叫 kernel_execve，只取 PID 1 那一次
while ((struct task_struct *)$SP_EL0)->pid != 1
  continue
end
printf "ch03 kernel_execve(%s) pid=%d comm=%s system_state=%d\n", kernel_filename, ((struct task_struct *)$SP_EL0)->pid, ((struct task_struct *)$SP_EL0)->comm, system_state
