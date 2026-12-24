# build: b1
# qemu: -M virt,virtualization=on -cpu max
hbreak start_kernel
continue
printf "ch01 el-vhe start_kernel EL=%d\n", ($cpsr >> 2) & 3
delete
hbreak vfs_read
continue
printf "ch01 el-vhe vfs_read EL=%d boot_cpu_mode=0x%x,0x%x\n", ($cpsr >> 2) & 3, __boot_cpu_mode[0], __boot_cpu_mode[1]
