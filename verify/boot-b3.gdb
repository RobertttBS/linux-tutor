# build: b3
hbreak start_kernel
continue
printf "ch00 stopped at start_kernel\n"
hbreak kernel_clone
continue
printf "ch00 first clone flags=0x%lx\n", args->flags
